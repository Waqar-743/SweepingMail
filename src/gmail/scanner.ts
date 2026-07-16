import type { MessageMetadata, ScanCheckpoint } from '../domain/types';
import { getAllMessages, putMessages, putScan } from '../storage/database';
import { getMessageMetadata, GmailApiError, listMessages, type GmailMessagePart, type GmailMessageResource } from './api';

export interface ScanProgress {
  analyzed: number;
  discovered: number;
  estimatedTotal: number;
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
  const processed = new Set(checkpoint.uniqueMessageIds ?? []);
  const skipped = new Set(checkpoint.skippedMessageIds ?? []);
  let current: ScanCheckpoint = {
    ...checkpoint,
    estimatedTotal: checkpoint.estimatedTotal ?? checkpoint.analyzedCount,
    skippedMessageIds: [...skipped],
    status: 'running',
  };
  let pages = 0;

  try {
    do {
      options.signal?.throwIfAborted();
      const page = await listMessages(current.query, current.nextPageToken, options.signal);
      const listedIds = (page.messages ?? []).map((item) => item.id);
      const ids = listedIds.filter((id) => !processed.has(id) && !skipped.has(id));
      current = {
        ...current,
        estimatedTotal: Math.max(current.estimatedTotal, page.resultSizeEstimate ?? 0, processed.size + ids.length),
        updatedAt: new Date().toISOString(),
      };
      await putScan(current);
      options.onProgress?.({ analyzed: current.analyzedCount, discovered: processed.size + ids.length, estimatedTotal: current.estimatedTotal, phase: 'listing' });

      for (let index = 0; index < ids.length; index += 10) {
        options.signal?.throwIfAborted();
        const group = ids.slice(index, index + 10);
        const results = await Promise.allSettled(group.map((id) => getMessageMetadata(id, options.signal)));
        const resources: GmailMessageResource[] = [];
        results.forEach((result, resultIndex) => {
          if (result.status === 'fulfilled') {
            resources.push(result.value);
            processed.add(group[resultIndex]);
            return;
          }
          if (result.reason instanceof DOMException && result.reason.name === 'AbortError') throw result.reason;
          if (result.reason instanceof GmailApiError && result.reason.status === 404) {
            skipped.add(group[resultIndex]);
            return;
          }
          throw result.reason;
        });
        await putMessages(resources.map(toMessageMetadata));
        current = {
          ...current,
          analyzedCount: processed.size,
          uniqueMessageIds: [...processed],
          skippedMessageIds: [...skipped],
          updatedAt: new Date().toISOString(),
        };
        await putScan(current);
        options.onProgress?.({ analyzed: current.analyzedCount, discovered: processed.size + Math.max(0, ids.length - index - group.length), estimatedTotal: current.estimatedTotal, phase: 'fetching_metadata' });
      }

      current = {
        ...current,
        nextPageToken: page.nextPageToken,
        uniqueMessageIds: [...processed],
        skippedMessageIds: [...skipped],
        updatedAt: new Date().toISOString(),
      };
      await putScan(current);
      pages += 1;
    } while (current.nextPageToken && pages < (options.maxPages ?? Number.POSITIVE_INFINITY));

    if (!current.nextPageToken) current = { ...current, status: 'completed' };
    else current = { ...current, status: 'paused' };
    await enrichInteractionSignals();
    await putScan(current);
    options.onProgress?.({ analyzed: current.analyzedCount, discovered: processed.size, estimatedTotal: current.estimatedTotal, phase: 'complete' });
    return current;
  } catch (error) {
    const cancelled = error instanceof DOMException && error.name === 'AbortError';
    current = { ...current, status: cancelled ? 'paused' : 'failed', updatedAt: new Date().toISOString() };
    await enrichInteractionSignals();
    await putScan(current);
    throw error;
  }
}

export function createScanCheckpoint(query = '-in:trash -in:spam -label:SweepingMail/Review'): ScanCheckpoint {
  const timestamp = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    startedAt: timestamp,
    updatedAt: timestamp,
    status: 'running',
    query,
    analyzedCount: 0,
    estimatedTotal: 0,
    uniqueMessageIds: [],
    skippedMessageIds: [],
    retryCount: 0,
  };
}

async function enrichInteractionSignals(): Promise<void> {
  const messages = await getAllMessages();
  const senderTotals = new Map<string, { total: number; unread: number }>();
  const threadsWithSent = new Set(messages.filter((message) => message.labelIds.includes('SENT')).map((message) => message.threadId));

  for (const message of messages) {
    const current = senderTotals.get(message.senderAddress) ?? { total: 0, unread: 0 };
    current.total += 1;
    if (message.labelIds.includes('UNREAD')) current.unread += 1;
    senderTotals.set(message.senderAddress, current);
  }

  await putMessages(messages.map((message) => {
    const sender = senderTotals.get(message.senderAddress) ?? { total: 1, unread: 0 };
    return {
      ...message,
      interaction: {
        senderMessageCount: sender.total,
        senderUnreadRatio: sender.unread / sender.total,
        userReplied: !message.labelIds.includes('SENT') && threadsWithSent.has(message.threadId),
        frequentlyOpened: false,
      },
    };
  }));
}

function toMessageMetadata(resource: GmailMessageResource): MessageMetadata {
  const headers = new Map(
    (resource.payload?.headers ?? []).map((header) => [header.name.toLowerCase(), header.value]),
  );
  const sender = parseSender(headers.get('from') ?? '');
  const hasAttachment = containsAttachment(resource.payload?.parts ?? []);
  return {
    id: resource.id,
    threadId: resource.threadId,
    senderName: sender.name,
    senderAddress: sender.address,
    subject: headers.get('subject') ?? '(No subject)',
    receivedAt: new Date(Number(resource.internalDate ?? Date.now())).toISOString(),
    labelIds: resource.labelIds ?? [],
    estimatedSize: resource.sizeEstimate ?? 0,
    hasAttachment,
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

function containsAttachment(parts: GmailMessagePart[]): boolean {
  return parts.some((part) => Boolean(part.filename) || containsAttachment(part.parts ?? []));
}

function parseSender(value: string): { name: string; address: string } {
  const match = value.match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
  if (match) return { name: match[1]?.trim() || match[2], address: match[2].trim().toLowerCase() };
  const address = value.trim().toLowerCase();
  return { name: address.split('@')[0] || 'Unknown sender', address };
}
