import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAILBOX_LABEL_IDS } from './auth';
import { connectGmail, disconnectGmail, getConnectedAccount } from './auth';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function gmailFetchMock(profile: () => Response): ReturnType<typeof vi.fn> {
  return vi.fn((url: string) => {
    if (url.includes('/profile')) return Promise.resolve(profile());
    return Promise.resolve(jsonResponse({ messagesTotal: 1, messagesUnread: 1, threadsTotal: 1, threadsUnread: 1 }));
  });
}

beforeEach(() => {
  vi.stubGlobal('chrome', {
    identity: {
      getAuthToken: vi.fn().mockResolvedValue({ token: 'test-token' }),
      removeCachedAuthToken: vi.fn().mockResolvedValue(undefined),
    },
    runtime: {
      id: 'ext-id',
      getManifest: () => ({ oauth2: { client_id: '123-test.apps.googleusercontent.com' } }),
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('Gmail OAuth connection', () => {
  it('connects and reads every mailbox system label', async () => {
    vi.stubGlobal('fetch', gmailFetchMock(() => jsonResponse({ emailAddress: 'me@gmail.com', messagesTotal: 5, threadsTotal: 3 })));

    const account = await connectGmail();

    expect(account.emailAddress).toBe('me@gmail.com');
    expect(account.messagesTotal).toBe(5);
    expect(Object.keys(account.labels)).toHaveLength(MAILBOX_LABEL_IDS.length);
    expect(account.labels.INBOX.available).toBe(true);
    expect(account.labels.SPAM.available).toBe(true);
  });

  it('refreshes a rejected token exactly once and retries the snapshot', async () => {
    let profileCalls = 0;
    const fetchMock = vi.fn((url: string) => {
      if (!url.includes('/profile')) {
        return Promise.resolve(jsonResponse({ messagesTotal: 1, messagesUnread: 1, threadsTotal: 1, threadsUnread: 1 }));
      }
      profileCalls += 1;
      if (profileCalls === 1) return Promise.resolve(new Response('unauthorized', { status: 401 }));
      return Promise.resolve(jsonResponse({ emailAddress: 'me@gmail.com', messagesTotal: 2, threadsTotal: 1 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const authToken = chrome.identity.getAuthToken as unknown as ReturnType<typeof vi.fn>;
    authToken
      .mockResolvedValueOnce({ token: 'stale-token' })
      .mockResolvedValueOnce({ token: 'fresh-token' });

    const account = await connectGmail();

    expect(authToken).toHaveBeenCalledTimes(2);
    expect(chrome.identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: 'stale-token' });
    expect(account.emailAddress).toBe('me@gmail.com');
    expect(fetchMock.mock.calls[0][0]).toContain('/profile');
  });

  it('returns null when the account cannot be read even after reconnect', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('network is down'))));

    await expect(getConnectedAccount()).resolves.toBeNull();
  });

  it('removes cached tokens for both granted scopes on disconnect', async () => {
    const authToken = chrome.identity.getAuthToken as unknown as ReturnType<typeof vi.fn>;
    authToken
      .mockResolvedValueOnce({ token: 'modify-token' })
      .mockResolvedValueOnce({ token: 'settings-token' });

    await disconnectGmail();

    expect(chrome.identity.getAuthToken).toHaveBeenCalledTimes(2);
    expect(chrome.identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: 'modify-token' });
    expect(chrome.identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: 'settings-token' });
  });
});
