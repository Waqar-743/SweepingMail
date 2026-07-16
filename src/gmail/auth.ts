const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';

export interface ConnectedAccount {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
}

export async function getAccessToken(interactive: boolean): Promise<string> {
  ensureExtensionIdentity();
  const result = await chrome.identity.getAuthToken({ interactive, scopes: [GMAIL_SCOPE] });
  if (!result.token) throw new Error('Google authorization did not return an access token.');
  return result.token;
}

export async function connectGmail(): Promise<ConnectedAccount> {
  const token = await getAccessToken(true);
  return fetchProfile(token);
}

export async function getConnectedAccount(): Promise<ConnectedAccount | null> {
  try {
    const token = await getAccessToken(false);
    return await fetchProfile(token);
  } catch {
    return null;
  }
}

export async function disconnectGmail(): Promise<void> {
  ensureExtensionIdentity();
  let token: string | undefined;
  try {
    token = (await chrome.identity.getAuthToken({ interactive: false, scopes: [GMAIL_SCOPE] })).token;
  } catch {
    return;
  }
  if (!token) return;
  await chrome.identity.removeCachedAuthToken({ token });
}

export async function refreshAccessToken(rejectedToken: string): Promise<string> {
  ensureExtensionIdentity();
  await chrome.identity.removeCachedAuthToken({ token: rejectedToken });
  return getAccessToken(false);
}

async function fetchProfile(token: string): Promise<ConnectedAccount> {
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Gmail profile request failed (${response.status}).`);
  return response.json() as Promise<ConnectedAccount>;
}

function ensureExtensionIdentity(): void {
  if (typeof chrome === 'undefined' || !chrome.identity) {
    throw new Error('Gmail authorization is available only inside the installed Chrome extension.');
  }
}
