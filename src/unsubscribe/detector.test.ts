import { describe, expect, it } from 'vitest';
import type { MessageMetadata } from '../domain/types';
import { detectUnsubscribe, groupSubscriptions } from './detector';

function message(headers: MessageMetadata['headers'], overrides: Partial<MessageMetadata> = {}): MessageMetadata {
  return {
    id: 'm1', threadId: 't1', senderName: 'Field Notes Weekly', senderAddress: 'dispatch@fieldnotes.example',
    subject: 'Dispatch', receivedAt: '2025-01-01T00:00:00Z', labelIds: ['CATEGORY_PROMOTIONS'],
    estimatedSize: 1000, hasAttachment: false, headers, ...overrides,
  };
}

describe('unsubscribe detection', () => {
  it('recognizes eligible RFC one-click without performing a request', () => {
    const result = detectUnsubscribe(message({
      listId: 'Field Notes <weekly.fieldnotes.example>',
      listUnsubscribe: '<https://fieldnotes.example/leave/a7d>',
      listUnsubscribePost: 'List-Unsubscribe=One-Click',
      authenticationResults: 'mx.google; dkim=pass header.d=fieldnotes.example',
      dkimSignature: 'v=1; h=from:subject:list-unsubscribe:list-unsubscribe-post; d=fieldnotes.example',
    }));
    expect(result.method).toBe('one_click');
    expect(result.oneClickEligible).toBe(true);
  });

  it('opens an HTTPS page when one-click authentication evidence is incomplete', () => {
    const result = detectUnsubscribe(message({ listUnsubscribe: '<https://fieldnotes.example/leave/a7d>' }));
    expect(result.method).toBe('open_https_page');
    expect(result.oneClickEligible).toBe(false);
  });

  it('rejects credential-bearing HTTPS URLs', () => {
    const result = detectUnsubscribe(message({ listUnsubscribe: '<https://user:secret@fieldnotes.example/leave>' }));
    expect(result.method).toBe('none');
  });

  it('recognizes mailto as a user-reviewed draft only', () => {
    const result = detectUnsubscribe(message({ listUnsubscribe: '<mailto:leave@fieldnotes.example?subject=unsubscribe>' }));
    expect(result.method).toBe('mailto_draft');
  });

  it('groups by List-ID instead of sender when available', () => {
    const messages = [
      message({ listId: 'Field Notes <weekly.fieldnotes.example>' }),
      message({ listId: 'Field Notes <weekly.fieldnotes.example>' }, { id: 'm2', senderAddress: 'editor@fieldnotes.example' }),
    ];
    expect(groupSubscriptions(messages).get('weekly.fieldnotes.example')).toHaveLength(2);
  });
});
