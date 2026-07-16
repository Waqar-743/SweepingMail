export const GMAIL_MODIFY_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
export const GMAIL_SETTINGS_SCOPE = 'https://www.googleapis.com/auth/gmail.settings.basic';
export const GMAIL_SCOPES = [GMAIL_MODIFY_SCOPE, GMAIL_SETTINGS_SCOPE] as const;

export const MAILBOX_LABEL_IDS = [
  'INBOX',
  'UNREAD',
  'STARRED',
  'IMPORTANT',
  'SENT',
  'DRAFT',
  'SPAM',
  'TRASH',
  'CATEGORY_PERSONAL',
  'CATEGORY_SOCIAL',
  'CATEGORY_PROMOTIONS',
  'CATEGORY_UPDATES',
  'CATEGORY_FORUMS',
] as const;

export type MailboxLabelId = (typeof MAILBOX_LABEL_IDS)[number];

export interface GmailLabelStats {
  messagesTotal: number;
  messagesUnread: number;
  threadsTotal: number;
  threadsUnread: number;
  available: boolean;
}

export interface ConnectedAccount {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
  labels: Record<MailboxLabelId, GmailLabelStats>;
  loadedAt: string;
}

export async function getAccessToken(
  interactive: boolean,
  scopes: readonly string[] = [GMAIL_MODIFY_SCOPE],
): Promise<string> {
  ensureExtensionIdentity();
  assertOAuthConfigured();
  const result = await chrome.identity.getAuthToken({ interactive, scopes: [...scopes] });
  if (!result.token) throw new Error('Google authorization did not return an access token.');
  return result.token;
}

export async function connectGmail(): Promise<ConnectedAccount> {
  let token = await getAccessToken(true);
  try {
    return await fetchAccountSnapshot(token);
  } catch (error) {
    if (!(error instanceof TokenRejectedError)) throw error;
    token = await refreshAccessToken(token);
    return fetchAccountSnapshot(token);
  }
}

export async function getConnectedAccount(): Promise<ConnectedAccount | null> {
  try {
    let token = await getAccessToken(false);
    try {
      return await fetchAccountSnapshot(token);
    } catch (error) {
      if (!(error instanceof TokenRejectedError)) throw error;
      token = await refreshAccessToken(token);
      return await fetchAccountSnapshot(token);
    }
  } catch {
    return null;
  }
}

export async function disconnectGmail(): Promise<void> {
  ensureExtensionIdentity();
  const tokens = new Set<string>();
  for (const scopes of [[GMAIL_MODIFY_SCOPE], [GMAIL_SETTINGS_SCOPE]]) {
    try {
      const token = (await chrome.identity.getAuthToken({ interactive: false, scopes })).token;
      if (token) tokens.add(token);
    } catch {
      // A scope that was never granted has no cached token to remove.
    }
  }
  await Promise.all([...tokens].map((token) => chrome.identity.removeCachedAuthToken({ token })));
}

export async function refreshAccessToken(
  rejectedToken: string,
  scopes: readonly string[] = [GMAIL_MODIFY_SCOPE],
): Promise<string> {
  ensureExtensionIdentity();
  await chrome.identity.removeCachedAuthToken({ token: rejectedToken });
  return getAccessToken(false, scopes);
}

async function fetchAccountSnapshot(token: string): Promise<ConnectedAccount> {
  const profileResponse = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (profileResponse.status === 401) throw new TokenRejectedError();
  if (!profileResponse.ok) throw new Error(`Gmail profile request failed (${profileResponse.status}).`);
  const profile = await profileResponse.json() as Pick<ConnectedAccount, 'emailAddress' | 'messagesTotal' | 'threadsTotal'>;

  const entries = await Promise.all(
    MAILBOX_LABEL_IDS.map(async (labelId) => [labelId, await fetchLabelStats(token, labelId)] as const),
  );

  return {
    ...profile,
    labels: Object.fromEntries(entries) as Record<MailboxLabelId, GmailLabelStats>,
    loadedAt: new Date().toISOString(),
  };
}

async function fetchLabelStats(token: string, labelId: MailboxLabelId): Promise<GmailLabelStats> {
  try {
    const response = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/labels/${encodeURIComponent(labelId)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (response.status === 401) throw new TokenRejectedError();
    if (!response.ok) return emptyLabelStats(false);
    const label = await response.json() as Partial<GmailLabelStats>;
    return {
      messagesTotal: label.messagesTotal ?? 0,
      messagesUnread: label.messagesUnread ?? 0,
      threadsTotal: label.threadsTotal ?? 0,
      threadsUnread: label.threadsUnread ?? 0,
      available: true,
    };
  } catch (error) {
    if (error instanceof TokenRejectedError) throw error;
    return emptyLabelStats(false);
  }
}

function emptyLabelStats(available: boolean): GmailLabelStats {
  return { messagesTotal: 0, messagesUnread: 0, threadsTotal: 0, threadsUnread: 0, available };
}

class TokenRejectedError extends Error {}

function ensureExtensionIdentity(): void {
  if (typeof chrome === 'undefined' || !chrome.identity) {
    throw new Error('Gmail authorization is available only inside the installed Chrome extension.');
  }
}

function assertOAuthConfigured(): void {
  const clientId = chrome.runtime.getManifest().oauth2?.client_id ?? '';
  if (!clientId || clientId.includes('REPLACE_WITH_')) {
    throw new Error(
      `Gmail connection is not configured for this build. Create a Chrome Extension OAuth client for extension ID ${chrome.runtime.id}, then rebuild with that client ID.`,
    );
  }
}
