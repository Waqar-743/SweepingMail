import type { ActionBatch, JournalAction } from '../domain/types';
import { assertSafetyIntent, type SafetyIntent } from '../safety/policy';
import { getAction, putAction } from '../storage/database';
import {
  createLabel,
  listLabels,
  modifyMessageLabels,
  moveMessageToTrash,
  restoreMessageFromTrash,
} from './api';

const OPERATION_BATCH_SIZE = 20;
const REVIEW_LABEL_NAME = 'SweepingMail/Review';

export async function executeSafeWrite(
  intent: SafetyIntent,
  signal?: AbortSignal,
): Promise<ActionBatch> {
  assertSafetyIntent(intent);
  const batch = await getAction(intent.journalCheckpointId!);
  if (!batch) throw new Error('The required action-journal checkpoint does not exist.');
  assertBatchMatchesIntent(batch, intent);

  let current: ActionBatch = { ...batch, status: 'running', updatedAt: new Date().toISOString() };
  await putAction(current);
  const reviewLabelId = intent.action === 'apply_review' ? await ensureReviewLabel() : null;

  for (let offset = 0; offset < current.items.length; offset += OPERATION_BATCH_SIZE) {
    if (signal?.aborted || current.cancellationRequested) {
      current = { ...current, status: 'cancelled', updatedAt: new Date().toISOString() };
      await putAction(current);
      return current;
    }

    const pending = current.items.slice(offset, offset + OPERATION_BATCH_SIZE).filter((item) => item.status === 'pending');
    for (const item of pending) {
      try {
        await performAllowedAction(intent.action, item.messageId, item.originalLabelIds, reviewLabelId, signal);
        item.status = 'succeeded';
        current.processedCount += 1;
      } catch (error) {
        item.status = 'failed';
        item.errorCode = classifyWriteError(error);
        current.failureCount += 1;
      }
    }
    current = { ...current, updatedAt: new Date().toISOString(), items: [...current.items] };
    await putAction(current);
  }

  current = {
    ...current,
    status: current.failureCount > 0 ? 'partial_failure' : 'completed',
    updatedAt: new Date().toISOString(),
  };
  await putAction(current);
  return current;
}

export async function requestCancellation(batchId: string): Promise<void> {
  const action = await getAction(batchId);
  if (!action) return;
  await putAction({ ...action, cancellationRequested: true, updatedAt: new Date().toISOString() });
}

async function performAllowedAction(
  action: JournalAction,
  messageId: string,
  originalLabelIds: string[],
  reviewLabelId: string | null,
  signal?: AbortSignal,
): Promise<void> {
  switch (action) {
    case 'apply_review':
      await modifyMessageLabels(messageId, [reviewLabelId!], [], signal);
      return;
    case 'archive':
      await modifyMessageLabels(messageId, [], ['INBOX'], signal);
      return;
    case 'mark_read':
      await modifyMessageLabels(messageId, [], ['UNREAD'], signal);
      return;
    case 'trash':
      await moveMessageToTrash(messageId, signal);
      return;
    case 'restore_trash':
      await restoreMessageFromTrash(messageId, signal);
      return;
    case 'restore_labels':
      await modifyMessageLabels(messageId, originalLabelIds, [], signal);
      return;
    case 'apply_label':
      throw new Error('A target label is required for apply-label operations.');
  }
}

async function ensureReviewLabel(): Promise<string> {
  const labels = await listLabels();
  const existing = labels.find((label) => label.name === REVIEW_LABEL_NAME);
  return existing?.id ?? (await createLabel(REVIEW_LABEL_NAME)).id;
}

function assertBatchMatchesIntent(batch: ActionBatch, intent: SafetyIntent): void {
  const batchIds = batch.items.map((item) => item.messageId).sort();
  const intentIds = [...new Set(intent.messageIds)].sort();
  if (batch.action !== intent.action || batch.previewProof !== intent.preview?.proof ||
      batchIds.length !== intentIds.length || batchIds.some((id, index) => id !== intentIds[index])) {
    throw new Error('The journal checkpoint does not match the approved action and selection.');
  }
}

function classifyWriteError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
  return error instanceof Error ? error.name : 'unknown_error';
}
