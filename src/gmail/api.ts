import { getAccessToken, refreshAccessToken } from './auth';

const API_ROOT = 'https://gmail.googleapis.com/gmail/v1/users/me';
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const MAX_RETRIES = 5;

export interface GmailListResponse {
  messages?: Array<{ id: string; threadId: string }>;
  nextPageToken?: string;
  resultSizeEstimate?: number;
}

export interface GmailMessageResource {
  id: string;
  threadId: string;
  labelIds?: string[];
  sizeEstimate?: number;
  internalDate?: string;
  payload?: {
    mimeType?: string;
    filename?: string;
    headers?: Array<{ name: string; value: string }>;
    parts?: Array<{ filename?: string; mimeType?: string }>;
  };
}

export class GmailApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'GmailApiError';
  }
}

export async function listMessages(
  query: string,
  pageToken?: string,
  signal?: AbortSignal,
): Promise<GmailListResponse> {
  const params = new URLSearchParams({ q: query, maxResults: '100', includeSpamTrash: 'false' });
  if (pageToken) params.set('pageToken', pageToken);
  return gmailFetch<GmailListResponse>(`/messages?${params}`, { signal });
}

const METADATA_HEADERS = [
  'From',
  'Subject',
  'Date',
  'List-ID',
  'List-Unsubscribe',
  'List-Unsubscribe-Post',
  'Precedence',
  'Auto-Submitted',
  'Authentication-Results',
  'DKIM-Signature',
];

export async function getMessageMetadata(id: string, signal?: AbortSignal): Promise<GmailMessageResource> {
  const params = new URLSearchParams({ format: 'metadata' });
  for (const header of METADATA_HEADERS) params.append('metadataHeaders', header);
  return gmailFetch<GmailMessageResource>(`/messages/${encodeURIComponent(id)}?${params}`, { signal });
}

export async function modifyMessageLabels(
  id: string,
  addLabelIds: string[],
  removeLabelIds: string[],
  signal?: AbortSignal,
): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(id)}/modify`, {
    method: 'POST',
    body: JSON.stringify({ addLabelIds, removeLabelIds }),
    signal,
  });
}

export async function moveMessageToTrash(id: string, signal?: AbortSignal): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(id)}/trash`, { method: 'POST', signal });
}

export async function restoreMessageFromTrash(id: string, signal?: AbortSignal): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(id)}/untrash`, { method: 'POST', signal });
}

export async function listLabels(): Promise<Array<{ id: string; name: string }>> {
  const response = await gmailFetch<{ labels?: Array<{ id: string; name: string }> }>('/labels');
  return response.labels ?? [];
}

export async function createLabel(name: string): Promise<{ id: string; name: string }> {
  return gmailFetch('/labels', {
    method: 'POST',
    body: JSON.stringify({ name, labelListVisibility: 'labelShow', messageListVisibility: 'show' }),
  });
}

async function gmailFetch<T = void>(path: string, init: RequestInit = {}): Promise<T> {
  let token = await getAccessToken(false);
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const response = await fetch(`${API_ROOT}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });

    if (response.status === 401 && attempt === 0) {
      token = await refreshAccessToken(token);
      continue;
    }
    if (response.ok) {
      if (response.status === 204 || response.headers.get('content-length') === '0') return undefined as T;
      return response.json() as Promise<T>;
    }

    const retryable = RETRYABLE_STATUS.has(response.status);
    if (!retryable || attempt === MAX_RETRIES) {
      throw new GmailApiError(`Gmail request failed (${response.status}).`, response.status, retryable);
    }
    await delayWithJitter(attempt, init.signal);
  }
  throw new GmailApiError('Gmail request exhausted retries.', 0, true);
}

function delayWithJitter(attempt: number, signal?: AbortSignal | null): Promise<void> {
  const duration = Math.min(30_000, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, duration);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Operation cancelled.', 'AbortError'));
    }, { once: true });
  });
}
