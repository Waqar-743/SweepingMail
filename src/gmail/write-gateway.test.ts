import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionBatch, JournalAction, MessageMetadata } from '../domain/types';
import * as database from '../storage/database';
import { checkpointAction } from '../actions/journal';
import { createPreviewProof, SafetyPolicyError, type SafetyIntent } from '../safety/policy';
import { clearLocalDatabase, getAction } from '../storage/database';
import * as api from './api';
import { executeSafeWrite, requestCancellation } from './write-gateway';

vi.mock('./api', () => ({
  listLabels: vi.fn(),
  createLabel: vi.fn(),
  modifyMessageLabels: vi.fn(),
  moveMessageToTrash: vi.fn(),
  restoreMessageFromTrash: vi.fn(),
}));

const listLabels = vi.mocked(api.listLabels);
const createLabel = vi.mocked(api.createLabel);
const modifyMessageLabels = vi.mocked(api.modifyMessageLabels);
const moveMessageToTrash = vi.mocked(api.moveMessageToTrash);
const restoreMessageFromTrash = vi.mocked(api.restoreMessageFromTrash);

function message(id: string, labelIds: string[] = []): MessageMetadata {
  return {
    id,
    threadId: `t-${id}`,
    senderName: 'Dispatch Sender',
    senderAddress: 'dispatch@example.com',
    subject: 'Subject',
    receivedAt: '2026-01-01T00:00:00Z',
    labelIds,
    estimatedSize: 1000,
    hasAttachment: false,
    headers: {},
  };
}

async function createValidBatch(
  action: JournalAction,
  ids: string[],
  options: { labels?: Record<string, string[]> } = {},
): Promise<{ batchId: string; intent: SafetyIntent; userGestureAt: number }> {
  const userGestureAt = Date.now() - 1_000;
  const { batch } = await checkpointAction(
    action,
    ids.map((id) => message(id, options.labels?.[id] ?? [])),
    userGestureAt,
  );
  return {
    batchId: batch.id,
    userGestureAt,
    intent: {
      action,
      source: 'user_action',
      messageIds: [...ids],
      protectedMessageIds: [],
      preview: createPreviewProof(ids, userGestureAt),
      journalCheckpointId: batch.id,
      userGestureAt,
      ...(action === 'trash' ? { trashConfirmationAt: Date.now() - 500 } : {}),
    },
  };
}

describe('safe Gmail write gateway', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    listLabels.mockResolvedValue([]);
    createLabel.mockResolvedValue({ id: 'label-review', name: 'SweepingMail/Review' });
    modifyMessageLabels.mockResolvedValue(undefined);
    moveMessageToTrash.mockResolvedValue(undefined);
    restoreMessageFromTrash.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await clearLocalDatabase();
  });

  it('applies the Review label to every selected message after creating the label once', async () => {
    const { intent } = await createValidBatch('apply_review', ['m-1', 'm-2', 'm-3']);
    const result = await executeSafeWrite(intent);

    expect(result.status).toBe('completed');
    expect(result.processedCount).toBe(3);
    expect(createLabel).toHaveBeenCalledWith('SweepingMail/Review');
    expect(modifyMessageLabels.mock.calls.map((call) => call[0])).toEqual(['m-1', 'm-2', 'm-3']);
    expect(modifyMessageLabels.mock.calls[0]).toEqual(['m-1', ['label-review'], [], undefined]);
  });

  it('reuses an existing Review label instead of creating a duplicate', async () => {
    listLabels.mockResolvedValue([{ id: 'label-review', name: 'SweepingMail/Review' }]);
    const { intent } = await createValidBatch('apply_review', ['m-1']);
    const result = await executeSafeWrite(intent);

    expect(result.status).toBe('completed');
    expect(createLabel).not.toHaveBeenCalled();
    expect(modifyMessageLabels).toHaveBeenCalledWith('m-1', ['label-review'], [], undefined);
  });

  it('processes twenty messages per batch and persists progress between batches', async () => {
    const ids = Array.from({ length: 25 }, (_, index) => `b-${index}`);
    const { intent } = await createValidBatch('archive', ids);
    const putAction = vi.spyOn(database, 'putAction').mockClear();

    const result = await executeSafeWrite(intent);

    expect(result.status).toBe('completed');
    expect(result.processedCount).toBe(25);
    expect(modifyMessageLabels).toHaveBeenCalledTimes(25);
    const snapshots = putAction.mock.calls.map((call) => call[0] as ActionBatch);
    expect(snapshots.some((snapshot) => snapshot.status === 'running' && snapshot.processedCount === 20)).toBe(true);
    const persisted = await getAction(result.id);
    expect(persisted?.status).toBe('completed');
    expect(persisted?.items.every((item) => item.status === 'succeeded')).toBe(true);
  });

  it('stops before any write when a cancellation is already requested', async () => {
    const { batchId, intent } = await createValidBatch('archive', ['m-1', 'm-2']);
    const stored = await getAction(batchId);
    await (await import('../storage/database')).putAction({ ...stored!, cancellationRequested: true });

    const result = await executeSafeWrite(intent);

    expect(result.status).toBe('cancelled');
    expect(result.processedCount).toBe(0);
    expect(modifyMessageLabels).not.toHaveBeenCalled();
    expect(moveMessageToTrash).not.toHaveBeenCalled();
  });

  it('stops without writing when the caller aborts the signal', async () => {
    const { intent } = await createValidBatch('archive', ['m-1']);
    const controller = new AbortController();
    controller.abort();

    const result = await executeSafeWrite(intent, controller.signal);

    expect(result.status).toBe('cancelled');
    expect(modifyMessageLabels).not.toHaveBeenCalled();
  });

  it('records failed messages as a partial failure with classified error codes', async () => {
    modifyMessageLabels
      .mockRejectedValueOnce(Object.assign(new Error('rate limited'), { name: 'RateLimitError' }))
      .mockRejectedValueOnce(new DOMException('cancelled by Gmail', 'AbortError'))
      .mockResolvedValue(undefined);
    const { batchId, intent } = await createValidBatch('archive', ['m-1', 'm-2', 'm-3']);

    const result = await executeSafeWrite(intent);

    expect(result.status).toBe('partial_failure');
    expect(result.failureCount).toBe(2);
    expect(result.processedCount).toBe(1);
    expect(result.items.map((item) => item.errorCode)).toEqual(['RateLimitError', 'cancelled', undefined]);
    const persisted = await getAction(batchId);
    expect(persisted?.status).toBe('partial_failure');
    expect(persisted?.items.filter((item) => item.status === 'failed')).toHaveLength(2);
  });

  it('routes each journal action to the exact Gmail endpoint', async () => {
    const archive = await createValidBatch('archive', ['a-1']);
    await executeSafeWrite(archive.intent);
    expect(modifyMessageLabels).toHaveBeenLastCalledWith('a-1', [], ['INBOX'], undefined);

    const read = await createValidBatch('mark_read', ['a-2']);
    await executeSafeWrite(read.intent);
    expect(modifyMessageLabels).toHaveBeenLastCalledWith('a-2', [], ['UNREAD'], undefined);

    const restore = await createValidBatch('restore_trash', ['a-3']);
    await executeSafeWrite(restore.intent);
    expect(restoreMessageFromTrash).toHaveBeenCalledWith('a-3', undefined);

    const trash = await createValidBatch('trash', ['a-4']);
    await executeSafeWrite(trash.intent);
    expect(moveMessageToTrash).toHaveBeenCalledWith('a-4', undefined);

    const labels = await createValidBatch('restore_labels', ['a-5'], { labels: { 'a-5': ['L-1', 'L-2'] } });
    await executeSafeWrite(labels.intent);
    expect(modifyMessageLabels).toHaveBeenLastCalledWith('a-5', ['L-1', 'L-2'], [], undefined);
  });

  it('rejects an intent whose journal checkpoint does not exist', async () => {
    const { intent } = await createValidBatch('archive', ['m-1'],);
    await expect(executeSafeWrite({ ...intent, journalCheckpointId: 'missing-batch' })).rejects.toThrow(
      'The required action-journal checkpoint does not exist.',
    );
    expect(modifyMessageLabels).not.toHaveBeenCalled();
  });

  it('rejects an intent that never passed the safety policy', async () => {
    const { intent } = await createValidBatch('archive', ['m-1']);
    const unjournaled: SafetyIntent = { ...intent, journalCheckpointId: null };

    await expect(executeSafeWrite(unjournaled)).rejects.toThrow(SafetyPolicyError);
    expect(modifyMessageLabels).not.toHaveBeenCalled();
  });

  it('rejects a checkpoint that does not match the approved selection', async () => {
    const { intent } = await createValidBatch('archive', ['m-1', 'm-2']);
    const changed: SafetyIntent = { ...intent, messageIds: ['m-1'] };

    await expect(executeSafeWrite({ ...changed, preview: createPreviewProof(['m-1'], Date.now() - 1_000) })).rejects.toThrow(
      'does not match the approved action and selection',
    );
    expect(modifyMessageLabels).not.toHaveBeenCalled();
  });

  it('marks a batch for cancellation without executing anything', async () => {
    await expect(requestCancellation('missing-batch')).resolves.toBeUndefined();
    const { batchId } = await createValidBatch('archive', ['m-1']);

    await requestCancellation(batchId);

    expect((await getAction(batchId))?.cancellationRequested).toBe(true);
  });
});
