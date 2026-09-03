import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScanCheckpoint } from '../domain/types';
import { clearLocalDatabase, getAllMessages, getScan } from '../storage/database';
import * as api from './api';
import type { GmailMessageResource } from './api';
import { createScanCheckpoint, runMetadataScan } from './scanner';

vi.mock('./api', () => ({
  listMessages: vi.fn(),
  getMessageMetadata: vi.fn(),
  GmailApiError: class GmailApiError extends Error {
    constructor(message: string, readonly status: number, readonly retryable: boolean) {
      super(message);
      this.name = 'GmailApiError';
    }
  },
}));

const listMessages = vi.mocked(api.listMessages);
const getMessageMetadata = vi.mocked(api.getMessageMetadata);
const { GmailApiError } = api;

function resource(id: string, overrides: Partial<GmailMessageResource> = {}): GmailMessageResource {
  return {
    id,
    threadId: `t-${id}`,
    labelIds: ['INBOX'],
    sizeEstimate: 1024,
    internalDate: '1750000000000',
    payload: {
      headers: [
        { name: 'From', value: 'News <news@example.com>' },
        { name: 'Subject', value: `Subject ${id}` },
      ],
    },
    ...overrides,
  };
}

function page(ids: string[], nextPageToken?: string, resultSizeEstimate = 10) {
  return {
    messages: ids.map((id) => ({ id, threadId: `t-${id}` })),
    nextPageToken,
    resultSizeEstimate,
  };
}

describe('metadata scanner durability', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(async () => {
    await clearLocalDatabase();
  });

  it('scans every page, stores parsed metadata, and completes', async () => {
    const resources = new Map([
      ['m-1', resource('m-1')],
      ['m-2', resource('m-2')],
      ['m-3', resource('m-3')],
      ['m-4', resource('m-4')],
    ]);
    listMessages.mockImplementation((query, token) =>
      Promise.resolve(token === 'p2' ? page(['m-4']) : page(['m-1', 'm-2', 'm-3'], 'p2', 42)),
    );
    getMessageMetadata.mockImplementation((id) => Promise.resolve(resources.get(id)!));

    const checkpoint = createScanCheckpoint();
    const result = await runMetadataScan(checkpoint);

    expect(result.status).toBe('completed');
    expect(result.analyzedCount).toBe(4);
    expect(result.estimatedTotal).toBe(42);
    expect(listMessages).toHaveBeenCalledTimes(2);
    expect(listMessages).toHaveBeenNthCalledWith(1, checkpoint.query, undefined, undefined);
    expect(listMessages).toHaveBeenNthCalledWith(2, checkpoint.query, 'p2', undefined);

    const stored = await getAllMessages();
    expect(stored).toHaveLength(4);
    expect(stored.find((item) => item.id === 'm-1')).toMatchObject({
      senderAddress: 'news@example.com',
      subject: 'Subject m-1',
      labelIds: ['INBOX'],
      threadId: 't-m-1',
    });
    expect((await getScan(checkpoint.id))?.status).toBe('completed');
  });

  it('skips messages that no longer exist and records them so they are never retried', async () => {
    listMessages.mockResolvedValue(page(['m-1', 'gone']));
    getMessageMetadata
      .mockResolvedValueOnce(resource('m-1'))
      .mockRejectedValueOnce(new GmailApiError('not found', 404, false));

    const checkpoint = createScanCheckpoint();
    const result = await runMetadataScan(checkpoint);

    expect(result.status).toBe('completed');
    expect(result.analyzedCount).toBe(1);
    expect(result.skippedMessageIds).toEqual(['gone']);
    expect((await getAllMessages()).map((item) => item.id)).toEqual(['m-1']);
  });

  it('pauses durably between pages when the scan is aborted', async () => {
    const controller = new AbortController();
    listMessages
      .mockResolvedValueOnce(page(['m-1', 'm-2'], 'p2'))
      .mockImplementationOnce(() => {
        controller.abort();
        return Promise.resolve(page(['m-3'], 'p3'));
      });
    getMessageMetadata.mockImplementation((id) => Promise.resolve(resource(id)));

    const checkpoint = createScanCheckpoint();
    await expect(runMetadataScan(checkpoint, { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });

    const paused = await getScan(checkpoint.id);
    expect(paused?.status).toBe('paused');
    expect(paused?.nextPageToken).toBe('p2');
    expect(paused?.uniqueMessageIds).toEqual(['m-1', 'm-2']);
    expect(paused?.analyzedCount).toBe(2);
  });

  it('resumes a paused checkpoint without reprocessing or refetching known messages', async () => {
    const resources = new Map([
      ['m-2', resource('m-2')],
      ['m-3', resource('m-3')],
    ]);
    listMessages.mockResolvedValue(page(['m-2', 'gone', 'm-3']));
    getMessageMetadata.mockImplementation((id) => Promise.resolve(resources.get(id)!));

    const checkpoint: ScanCheckpoint = {
      ...createScanCheckpoint('q:custom'),
      id: 'resume-1',
      status: 'paused',
      uniqueMessageIds: ['m-1'],
      skippedMessageIds: ['gone'],
      nextPageToken: 'p2',
    };
    const result = await runMetadataScan(checkpoint);

    expect(result.status).toBe('completed');
    expect(listMessages).toHaveBeenCalledTimes(1);
    expect(listMessages).toHaveBeenCalledWith('q:custom', 'p2', undefined);
    expect(getMessageMetadata.mock.calls.map((call) => call[0]).sort()).toEqual(['m-2', 'm-3']);
    expect(result.uniqueMessageIds).toEqual(['m-1', 'm-2', 'm-3']);
  });

  it('stops at maxPages and pauses while a page token remains', async () => {
    listMessages.mockResolvedValue(page(['m-1'], 'p2'));
    getMessageMetadata.mockResolvedValue(resource('m-1'));

    const result = await runMetadataScan(createScanCheckpoint(), { maxPages: 1 });

    expect(result.status).toBe('paused');
    expect(result.nextPageToken).toBe('p2');
    expect(listMessages).toHaveBeenCalledTimes(1);
  });

  it('marks the checkpoint failed and rethrows an unexpected listing error', async () => {
    listMessages.mockRejectedValue(new Error('network is down'));

    const checkpoint = createScanCheckpoint();
    await expect(runMetadataScan(checkpoint)).rejects.toThrow('network is down');

    expect((await getScan(checkpoint.id))?.status).toBe('failed');
  });

  it('marks the checkpoint failed when a single metadata fetch fails', async () => {
    listMessages.mockResolvedValue(page(['m-1', 'm-2']));
    getMessageMetadata
      .mockResolvedValueOnce(resource('m-1'))
      .mockRejectedValueOnce(new Error('temporary outage'));

    const checkpoint = createScanCheckpoint();
    await expect(runMetadataScan(checkpoint)).rejects.toThrow('temporary outage');

    expect((await getScan(checkpoint.id))?.status).toBe('failed');
  });

  it('enriches interaction signals from the stored messages after the scan', async () => {
    listMessages.mockResolvedValue(page(['m-1', 'm-2', 'm-3', 'm-4']));
    getMessageMetadata.mockImplementation((id) =>
      Promise.resolve({
        ...resource(id),
        threadId: id === 'm-3' || id === 'm-4' ? 't-shared' : `t-${id}`,
        labelIds: id === 'm-1' ? ['INBOX', 'UNREAD'] : id === 'm-2' ? ['INBOX'] : id === 'm-3' ? ['SENT'] : ['INBOX'],
        payload: {
          headers: [
            { name: 'From', value: id === 'm-1' || id === 'm-2' ? 'News <news@example.com>' : `Other <other-${id}@example.com>` },
            { name: 'Subject', value: `Subject ${id}` },
          ],
        },
      }),
    );

    const checkpoint = createScanCheckpoint();
    await runMetadataScan(checkpoint);

    const stored = new Map((await getAllMessages()).map((item) => [item.id, item]));
    expect(stored.get('m-1')?.interaction).toEqual({
      senderMessageCount: 2,
      senderUnreadRatio: 0.5,
      userReplied: false,
      frequentlyOpened: false,
    });
    expect(stored.get('m-4')?.interaction?.userReplied).toBe(true);
  });

  it('creates a fresh checkpoint that excludes trash, spam, and the Review label', () => {
    const checkpoint = createScanCheckpoint();
    expect(checkpoint).toMatchObject({
      status: 'running',
      analyzedCount: 0,
      estimatedTotal: 0,
      uniqueMessageIds: [],
      skippedMessageIds: [],
      query: '-in:trash -in:spam -label:SweepingMail/Review',
    });
  });
});
