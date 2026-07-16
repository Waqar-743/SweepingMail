import type { MessageMetadata, ScanCheckpoint } from '../domain/types';
import { putMessages, putScan } from '../storage/database';
import { getMessageMetadata, listMessages, type GmailMessageResource } from './api';

export interface ScanProgress {
  analyzed: number;
  discovered: number;
  phase: 'listing' | 'fetching_metadata' | 'complete';
}

export async function runMetadataScan(
  checkpoint: ScanCheckpoint,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: ScanProgress) => void;
    maxPages?: number;
  } = {},
): Promise<ScanCheckpoint> {
  const seen = new Set(checkpoint.uniqueMessageIds);
  let current: ScanCheckpoint = { ...checkpoint, status: 'running' };
  let pages = 0;

  try {
    do {
      options.signal?.throwIfAborted();
      const page = await listMessages(current.query, current.nextPageToken, options.signal);
      const ids = (page.messages ?? []).map((item) => item.id).filter((id) => !seen.has(id));
      ids.forEach((id) => seen.add(id));
      options.onProgress?.({ analyzed: current.analyzedCount, discovered: seen.size, phase: 'listing' });

      for (let index = 0; index < ids.length; index += 5) {
        options.signal?.throwIfAborted();
        const group = ids.slice(index, index + 5);
        const resources = await Promise.all(group.map((id) => getMessageMetadata(id, options.signal)));
        await putMessages(resources.map(toMessageMetadata));
        current = {
          ...current,
          analyzedCount: current.analyzedCount + resources.length,
          uniqueMessageIds: [...seen],
          updatedAt: new Date().toISOString(),
        };
        await putScan(current);
        options.onProgress?.({ analyzed: current.analyzedCount, discovered: seen.size, phase: 'fetching_metadata' });
      }

      current = {
        ...current,
        nextPageToken: page.nextPageToken,
        uniqueMessageIds: [...seen],
        updatedAt: new Date().toISOString(),
      };
      await putScan(current);
      pages += 1;
    } while (current.nextPageToken && pages < (options.maxPages ?? Number.POSITIVE_INFINITY));

    if (!current.nextPageToken) current = { ...current, status: 'completed' };
    else current = { ...current, status: 'paused' };
    await putScan(current);
    options.onProgress?.({ analyzed: current.analyzedCount, discovered: seen.size, phase: 'complete' });
    return current;
  } catch (error) {
    const cancelled = error instanceof DOMException && error.name === 'AbortError';
    current = { ...current, status: cancelled ? 'cancelled' : 'failed', updatedAt: new Date().toISOString() };
    await putScan(current);
    throw error;
  }
}

export function createScanCheckpoint(query = '-in:trash -in:spam'): ScanCheckpoint {
  const timestamp = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    startedAt: timestamp,
    updatedAt: timestamp,
    status: 'running',
    query,
    analyzedCount: 0,
    uniqueMessageIds: [],
    retryCount: 0,
  };
}

function toMessageMetadata(resource: GmailMessageResource): MessageMetadata {
  const headers = new Map(
    (resource.payload?.headers ?? []).map((header) => [header.name.toLowerCase(), header.value]),
  );
  const sender = parseSender(headers.get('from') ?? '');
  const filenames = resource.payload?.parts?.map((part) => part.filename).filter(Boolean) ?? [];
  return {
    id: resource.id,
    threadId: resource.threadId,
    senderName: sender.name,
    senderAddress: sender.address,
    subject: headers.get('subject') ?? '(No subject)',
    receivedAt: new Date(Number(resource.internalDate ?? Date.now())).toISOString(),
    labelIds: resource.labelIds ?? [],
    estimatedSize: resource.sizeEstimate ?? 0,
    hasAttachment: filenames.length > 0,
    headers: {
      listId: headers.get('list-id'),
      listUnsubscribe: headers.get('list-unsubscribe'),
      listUnsubscribePost: headers.get('list-unsubscribe-post'),
      precedence: headers.get('precedence'),
      autoSubmitted: headers.get('auto-submitted'),
      authenticationResults: headers.get('authentication-results'),
      dkimSignature: headers.get('dkim-signature'),
    },
  };
}

function parseSender(value: string): { name: string; address: string } {
  const match = value.match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
  if (match) return { name: match[1]?.trim() || match[2], address: match[2].trim().toLowerCase() };
  const address = value.trim().toLowerCase();
  return { name: address.split('@')[0] || 'Unknown sender', address };
}
