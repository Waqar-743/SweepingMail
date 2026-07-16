import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../domain/defaults';
import type { MessageMetadata } from '../domain/types';
import { evaluateMessage } from './engine';

const now = new Date('2026-07-16T12:00:00Z');

function message(overrides: Partial<MessageMetadata> = {}): MessageMetadata {
  return {
    id: 'm1',
    threadId: 't1',
    senderName: 'Field Notes Weekly',
    senderAddress: 'dispatch@fieldnotes.example',
    subject: 'June field dispatch',
    receivedAt: '2025-10-01T12:00:00Z',
    labelIds: ['CATEGORY_PROMOTIONS', 'UNREAD'],
    estimatedSize: 84_200,
    hasAttachment: false,
    headers: { listId: 'Field Notes <weekly.fieldnotes.example>', listUnsubscribe: '<https://fieldnotes.example/u/abc>' },
    interaction: { senderMessageCount: 22, senderUnreadRatio: 0.91, userReplied: false, frequentlyOpened: false },
    ...overrides,
  };
}

describe('deterministic rule engine', () => {
  it('recommends an old promotion using multiple positive signals', () => {
    const result = evaluateMessage(message(), DEFAULT_SETTINGS.protection, undefined, now);
    expect(result.status).toBe('recommended');
    expect(result.positiveSignals.length).toBeGreaterThanOrEqual(2);
    expect(result.explanation).toContain('Recommended because');
  });

  it('lets protection override a strong cleanup match', () => {
    const result = evaluateMessage(message({ labelIds: ['CATEGORY_PROMOTIONS', 'UNREAD', 'STARRED'] }), DEFAULT_SETTINGS.protection, undefined, now);
    expect(result.status).toBe('protected');
    expect(result.protectionReasons).toContain('starred');
  });

  it('uses sensitive keywords only to protect', () => {
    const result = evaluateMessage(message({ subject: 'Payment receipt for your order' }), DEFAULT_SETTINGS.protection, undefined, now);
    expect(result.status).toBe('protected');
    expect(result.protectionReasons).toContain('sensitive_subject');
  });

  it('protects personal replies regardless of category', () => {
    const result = evaluateMessage(
      message({ interaction: { senderMessageCount: 40, senderUnreadRatio: 0.9, userReplied: true, frequentlyOpened: false } }),
      DEFAULT_SETTINGS.protection,
      undefined,
      now,
    );
    expect(result.status).toBe('protected');
    expect(result.protectionReasons).toContain('personal_reply');
  });

  it('places weak single-signal messages in Needs Review', () => {
    const result = evaluateMessage(message({ labelIds: ['UNREAD'], headers: {}, interaction: undefined }), DEFAULT_SETTINGS.protection, undefined, now);
    expect(result.status).toBe('needs_review');
  });
});
