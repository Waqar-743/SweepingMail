import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UnsubscribeCandidate } from './detector';
import { executeUnsubscribe } from './actions';

const oneClickCandidate: UnsubscribeCandidate = {
  groupKey: 'list.example.test',
  listName: 'Example List',
  senderAddress: 'news@example.test',
  method: 'one_click',
  target: 'https://unsubscribe.example.test/u/opaque',
  oneClickEligible: true,
  eligibilityReasons: [],
};

afterEach(() => vi.unstubAllGlobals());

describe('unsubscribe actions', () => {
  it('requests only the target origin and performs the RFC one-click POST', async () => {
    const request = vi.fn().mockResolvedValue(true);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('chrome', { permissions: { request }, tabs: { create: vi.fn() } });
    vi.stubGlobal('fetch', fetchMock);

    await expect(executeUnsubscribe(oneClickCandidate)).resolves.toBe('completed');
    expect(request).toHaveBeenCalledWith({ origins: ['https://unsubscribe.example.test/*'] });
    expect(fetchMock).toHaveBeenCalledWith(oneClickCandidate.target, expect.objectContaining({
      method: 'POST',
      body: 'List-Unsubscribe=One-Click',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    }));
  });

  it('does not contact the endpoint when optional origin permission is denied', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('chrome', { permissions: { request: vi.fn().mockResolvedValue(false) }, tabs: { create: vi.fn() } });
    vi.stubGlobal('fetch', fetchMock);

    await expect(executeUnsubscribe(oneClickCandidate)).rejects.toThrow('not granted');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('opens a non-one-click HTTPS destination without sending a request', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('chrome', { permissions: { request: vi.fn() }, tabs: { create } });
    vi.stubGlobal('fetch', fetchMock);
    const candidate = { ...oneClickCandidate, method: 'open_https_page' as const, oneClickEligible: false };

    await expect(executeUnsubscribe(candidate)).resolves.toBe('opened');
    expect(create).toHaveBeenCalledWith({ url: candidate.target });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('opens the manual HTTPS destination when a one-click server returns 403', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('chrome', {
      permissions: { request: vi.fn().mockResolvedValue(true) },
      tabs: { create },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })));

    await expect(executeUnsubscribe(oneClickCandidate)).resolves.toBe('opened');
    expect(create).toHaveBeenCalledWith({ url: oneClickCandidate.target });
  });

  it('opens the manual HTTPS destination when the one-click request is blocked by the network', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('chrome', {
      permissions: { request: vi.fn().mockResolvedValue(true) },
      tabs: { create },
    });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(executeUnsubscribe(oneClickCandidate)).resolves.toBe('opened');
    expect(create).toHaveBeenCalledWith({ url: oneClickCandidate.target });
  });
});
