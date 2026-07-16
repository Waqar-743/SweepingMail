import type { ActionBatch, JournalAction, MessageMetadata } from '../domain/types';
import { createPreviewProof } from '../safety/policy';
import { putAction } from '../storage/database';

export async function checkpointAction(
  action: JournalAction,
  messages: MessageMetadata[],
  userGestureAt: number,
  ruleId?: string,
): Promise<{ batch: ActionBatch; preview: ReturnType<typeof createPreviewProof> }> {
  const createdAt = new Date().toISOString();
  const preview = createPreviewProof(messages.map((message) => message.id), userGestureAt);
  const batch: ActionBatch = {
    id: crypto.randomUUID(),
    createdAt,
    updatedAt: createdAt,
    action,
    ruleId,
    status: 'checkpointed',
    previewProof: preview.proof,
    userGestureAt,
    items: messages.map((message) => ({
      messageId: message.id,
      threadId: message.threadId,
      originalLabelIds: [...message.labelIds],
      status: 'pending',
    })),
    processedCount: 0,
    failureCount: 0,
    cancellationRequested: false,
  };
  await putAction(batch);
  return { batch, preview };
}
