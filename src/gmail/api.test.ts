import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GMAIL_SETTINGS_SCOPE } from './auth';
import { createBlockedSenderFilter } from './api';

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  vi.stubGlobal('chrome', {
    identity: {
      getAuthToken: vi.fn().mockResolvedValue({ token: 'test-token' }),
      removeCachedAuthToken: vi.fn(),
    },
    runtime: { getManifest: () => ({ oauth2: { client_id: '123-test.apps.googleusercontent.com' } }) },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('blocked sender filter', () => {
  it('creates an exact-sender filter that moves future messages to Trash', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ filter: [] }))
      .mockResolvedValueOnce(response({ id: 'filter-1' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(createBlockedSenderFilter('News@Example.com')).resolves.toEqual({ id: 'filter-1' });
    expect(chrome.identity.getAuthToken).toHaveBeenCalledWith({
      interactive: true,
      scopes: [GMAIL_SETTINGS_SCOPE],
    });
    const createRequest = fetchMock.mock.calls[1];
    expect(createRequest[0]).toContain('/settings/filters');
    expect(JSON.parse(createRequest[1].body as string)).toEqual({
      criteria: { from: 'news@example.com', excludeChats: true },
      action: { addLabelIds: ['TRASH'] },
    });
  });

  it('reuses an existing equivalent filter instead of creating a duplicate', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({
      filter: [{ id: 'existing', criteria: { from: 'news@example.com' }, action: { addLabelIds: ['TRASH'] } }],
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(createBlockedSenderFilter('news@example.com')).resolves.toEqual({ id: 'existing' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('treats an empty filter-list response as no existing filters', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(response({ id: 'filter-from-empty-list' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(createBlockedSenderFilter('news@example.com')).resolves.toEqual({ id: 'filter-from-empty-list' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
