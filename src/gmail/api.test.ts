import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GMAIL_SETTINGS_SCOPE } from './auth';
import { createBlockedSenderFilter, listMessages } from './api';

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

describe('Gmail REST adapter retries and token refresh', () => {
  it('retries a retryable server error before succeeding', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response('busy', { status: 429 }))
        .mockResolvedValueOnce(response({ messages: [] }));
      vi.stubGlobal('fetch', fetchMock);

      const promise = listMessages('is:unread');
      await vi.advanceTimersByTimeAsync(100_000);

      await expect(promise).resolves.toEqual({ messages: [] });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(chrome.identity.getAuthToken).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up after bounded retries for a persistent retryable error', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn().mockResolvedValue(new Response('busy', { status: 503 }));
      vi.stubGlobal('fetch', fetchMock);

      const promise = listMessages('is:unread');
      const assertion = expect(promise).rejects.toMatchObject({ name: 'GmailApiError', status: 503, retryable: true });
      await vi.advanceTimersByTimeAsync(600_000);
      await assertion;

      expect(fetchMock).toHaveBeenCalledTimes(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops waiting for a retry when the caller aborts', async () => {
    let releaseFirstFetch: ((response: Response) => void) | undefined;
    const firstFetch = new Promise<Response>((resolve) => {
      releaseFirstFetch = resolve;
    });
    const fetchMock = vi.fn()
      .mockReturnValueOnce(firstFetch)
      .mockResolvedValue(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const promise = listMessages('is:unread', undefined, controller.signal);
    const assertion = expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    releaseFirstFetch!(new Response('busy', { status: 503 }));
    // Drain microtasks so the retry backoff is scheduled, then abort while it waits.
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();
    await assertion;

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refreshes a rejected access token once and retries with the new token', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('unauthorized', { status: 401 }))
      .mockResolvedValueOnce(response({ messages: [{ id: 'm1', threadId: 't1' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const authToken = chrome.identity.getAuthToken as unknown as ReturnType<typeof vi.fn>;
    authToken
      .mockResolvedValueOnce({ token: 'stale-token' })
      .mockResolvedValueOnce({ token: 'fresh-token' });

    await expect(listMessages('query:start')).resolves.toEqual({ messages: [{ id: 'm1', threadId: 't1' }] });

    expect(chrome.identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: 'stale-token' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[1][1]?.headers as Record<string, string>).Authorization).toBe('Bearer fresh-token');
  });

  it('throws without retrying on a non-retryable client error', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('bad request', { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(listMessages('query:start')).rejects.toMatchObject({ name: 'GmailApiError', status: 400, retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects an unreadable success response instead of guessing at the result', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{not json', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(listMessages('query:start')).rejects.toMatchObject({ retryable: false });
  });
});
