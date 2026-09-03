import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { MessageMetadata } from '../domain/types';
import { createPreviewProof } from '../safety/policy';
import { clearLocalDatabase, getAction } from '../storage/database';
import { checkpointAction } from './journal';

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

describe('action journal checkpoint', () => {
  afterEach(async () => {
    await clearLocalDatabase();
  });

  it('writes a checkpointed batch whose preview proof is bound to the user gesture', async () => {
    const userGestureAt = 1_750_000_000_000;
    const { batch, preview } = await checkpointAction(
      'archive',
      [message('m-2'), message('m-1')],
      userGestureAt,
      'old-promotions',
    );

    expect(batch.id).toBeTruthy();
    expect(batch.status).toBe('checkpointed');
    expect(batch.action).toBe('archive');
    expect(batch.ruleId).toBe('old-promotions');
    expect(batch.previewProof).toBe(preview.proof);
    expect(preview).toEqual(createPreviewProof(['m-1', 'm-2'], userGestureAt));
    expect(batch.items.map((item) => item.messageId)).toEqual(['m-2', 'm-1']);
    expect(batch.items.every((item) => item.status === 'pending' && item.threadId === `t-${item.messageId}`)).toBe(true);
    expect(batch.processedCount).toBe(0);
    expect(batch.failureCount).toBe(0);
    expect(batch.cancellationRequested).toBe(false);
  });

  it('persists the checkpoint before any Gmail write and keeps original labels as a snapshot', async () => {
    const source = message('m-1', ['INBOX', 'Personal']);
    const userGestureAt = Date.now() - 500;
    const { batch } = await checkpointAction('restore_labels', [source], userGestureAt);

    source.labelIds.push('Changed-After-Checkpoint');
    const persisted = await getAction(batch.id);
    expect(persisted).toBeDefined();
    expect(persisted?.items[0].originalLabelIds).toEqual(['INBOX', 'Personal']);
    expect(persisted?.userGestureAt).toBe(userGestureAt);
  });

  it('derives the same proof from a differently ordered selection', async () => {
    const at = 1_700_000_000_000;
    const first = await checkpointAction('trash', [message('a'), message('b')], at);
    const second = await checkpointAction('trash', [message('b'), message('a')], at);
    expect(first.batch.previewProof).toBe(second.batch.previewProof);
  });
});
