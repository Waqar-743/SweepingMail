import type { MessageMetadata } from '../domain/types';

export type UnsubscribeMethod = 'one_click' | 'open_https_page' | 'mailto_draft' | 'none';

export interface UnsubscribeCandidate {
  groupKey: string;
  listName: string;
  senderAddress: string;
  method: UnsubscribeMethod;
  target?: string;
  oneClickEligible: boolean;
  eligibilityReasons: string[];
}

export function detectUnsubscribe(message: MessageMetadata): UnsubscribeCandidate {
  const links = parseListUnsubscribe(message.headers.listUnsubscribe);
  const httpsTarget = links.find((link) => isSafeHttpsUrl(link));
  const mailtoTarget = links.find((link) => isMailto(link));
  const oneClickReasons = getOneClickEligibility(message, httpsTarget);
  const oneClickEligible = oneClickReasons.length === 0 && Boolean(httpsTarget);
  const listName = parseListName(message.headers.listId) || message.senderName || message.senderAddress;
  const groupKey = normalizeGroupKey(message.headers.listId, message.senderAddress);

  if (oneClickEligible) {
    return { groupKey, listName, senderAddress: message.senderAddress, method: 'one_click', target: httpsTarget, oneClickEligible, eligibilityReasons: [] };
  }
  if (httpsTarget) {
    return { groupKey, listName, senderAddress: message.senderAddress, method: 'open_https_page', target: httpsTarget, oneClickEligible: false, eligibilityReasons: oneClickReasons };
  }
  if (mailtoTarget) {
    return { groupKey, listName, senderAddress: message.senderAddress, method: 'mailto_draft', target: mailtoTarget, oneClickEligible: false, eligibilityReasons: oneClickReasons };
  }
  return { groupKey, listName, senderAddress: message.senderAddress, method: 'none', oneClickEligible: false, eligibilityReasons: oneClickReasons };
}

export function groupSubscriptions(messages: MessageMetadata[]): Map<string, MessageMetadata[]> {
  const groups = new Map<string, MessageMetadata[]>();
  for (const message of messages) {
    const key = normalizeGroupKey(message.headers.listId, message.senderAddress);
    groups.set(key, [...(groups.get(key) ?? []), message]);
  }
  return groups;
}

function getOneClickEligibility(message: MessageMetadata, target?: string): string[] {
  const reasons: string[] = [];
  if (!target) reasons.push('No safe HTTPS unsubscribe URL was found.');
  if (!/^\s*List-Unsubscribe\s*=\s*One-Click\s*$/i.test(message.headers.listUnsubscribePost ?? '')) {
    reasons.push('The RFC one-click POST header is missing.');
  }
  if (!/\bdkim\s*=\s*pass\b/i.test(message.headers.authenticationResults ?? '')) {
    reasons.push('DKIM pass evidence is missing.');
  }
  const coveredHeaders = parseDkimCoveredHeaders(message.headers.dkimSignature);
  if (!coveredHeaders.has('list-unsubscribe') || !coveredHeaders.has('list-unsubscribe-post')) {
    reasons.push('The DKIM signature does not show coverage of both unsubscribe headers.');
  }
  return reasons;
}

function parseListUnsubscribe(value?: string): string[] {
  if (!value) return [];
  const bracketed = [...value.matchAll(/<([^>]+)>/g)].map((match) => match[1].trim());
  return bracketed.length > 0 ? bracketed : value.split(',').map((part) => part.trim()).filter(Boolean);
}

function isSafeHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function isMailto(value: string): boolean {
  try { return new URL(value).protocol === 'mailto:'; } catch { return false; }
}

function parseDkimCoveredHeaders(value?: string): Set<string> {
  const match = value?.match(/(?:^|;)\s*h\s*=\s*([^;]+)/i);
  return new Set((match?.[1] ?? '').split(':').map((header) => header.trim().toLowerCase()).filter(Boolean));
}

function parseListName(listId?: string): string {
  if (!listId) return '';
  return (listId.match(/^\s*([^<]+?)\s*<[^>]+>/)?.[1] ?? listId.replace(/[<>]/g, '')).trim();
}

function normalizeGroupKey(listId: string | undefined, sender: string): string {
  const normalizedList = listId?.match(/<([^>]+)>/)?.[1] ?? listId;
  return normalizedList?.trim().toLowerCase() || sender.trim().toLowerCase();
}
