import { describe, expect, it } from 'vitest';
import { createPreviewProof, evaluateSafetyIntent, FORBIDDEN_GMAIL_METHODS } from './policy';

const now = 1_750_000_000_000;

function validIntent() {
  const messageIds = ['m-2', 'm-1'];
  return {
    action: 'apply_review' as const,
    source: 'user_action' as const,
    messageIds,
    protectedMessageIds: [],
    preview: createPreviewProof(messageIds, now - 1_000),
    journalCheckpointId: 'batch-1',
    userGestureAt: now - 500,
  };
}

describe('safety policy', () => {
  it('allows an exact, journaled, user-confirmed Review action', () => {
    expect(evaluateSafetyIntent(validIntent(), now)).toEqual({ allowed: true, reasons: [] });
  });

  it('blocks every Gmail modification from a scan', () => {
    const result = evaluateSafetyIntent({ ...validIntent(), source: 'scan' }, now);
    expect(result.allowed).toBe(false);
    expect(result.reasons.join(' ')).toContain('Scanning');
  });

  it('blocks protected messages even when selected by the user', () => {
    const result = evaluateSafetyIntent({ ...validIntent(), protectedMessageIds: ['m-1'] }, now);
    expect(result.allowed).toBe(false);
    expect(result.reasons.join(' ')).toContain('protected');
  });

  it('blocks a changed selection after preview', () => {
    const result = evaluateSafetyIntent({ ...validIntent(), messageIds: ['m-1'] }, now);
    expect(result.allowed).toBe(false);
    expect(result.reasons.join(' ')).toContain('exact message selection');
  });

  it('allows automatic rules to use Review Queue only', () => {
    const result = evaluateSafetyIntent(
      { ...validIntent(), source: 'automatic_rule', action: 'trash', trashConfirmationAt: now },
      now,
    );
    expect(result.allowed).toBe(false);
    expect(result.reasons.join(' ')).toContain('Automatic rules');
  });

  it('requires a separate Trash confirmation', () => {
    const result = evaluateSafetyIntent({ ...validIntent(), action: 'trash' }, now);
    expect(result.allowed).toBe(false);
    expect(result.reasons.join(' ')).toContain('separate recent confirmation');
  });

  it('explicitly lists all permanent-delete methods as forbidden', () => {
    expect(FORBIDDEN_GMAIL_METHODS).toContain('users.messages.delete');
    expect(FORBIDDEN_GMAIL_METHODS).toContain('users.messages.batchDelete');
    expect(FORBIDDEN_GMAIL_METHODS).toContain('users.threads.delete');
  });
});
