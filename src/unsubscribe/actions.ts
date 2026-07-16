import type { UnsubscribeCandidate } from './detector';

export async function executeUnsubscribe(candidate: UnsubscribeCandidate): Promise<'completed' | 'opened'> {
  if (!candidate.target || candidate.method === 'none') {
    throw new Error('This sender did not provide a supported unsubscribe method.');
  }

  if (candidate.method === 'open_https_page' || candidate.method === 'mailto_draft') {
    await chrome.tabs.create({ url: candidate.target });
    return 'opened';
  }

  const target = new URL(candidate.target);
  const originPattern = `${target.origin}/*`;
  const granted = await chrome.permissions.request({ origins: [originPattern] });
  if (!granted) throw new Error('Permission to contact this sender’s unsubscribe service was not granted.');

  try {
    const response = await fetch(target.href, {
      method: 'POST',
      body: 'List-Unsubscribe=One-Click',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (response.ok) return 'completed';
  } catch {
    // Some legitimate list services reject extension-origin requests or do not allow CORS.
  }

  await chrome.tabs.create({ url: target.href });
  return 'opened';
}
