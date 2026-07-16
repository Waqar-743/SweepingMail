import type { JournalAction } from '../domain/types';

export type OperationSource = 'scan' | 'preview' | 'automatic_rule' | 'user_action' | 'restore';

export interface PreviewProof {
  proof: string;
  messageIds: string[];
  createdAt: number;
}

export interface SafetyIntent {
  action: JournalAction;
  source: OperationSource;
  messageIds: string[];
  protectedMessageIds: string[];
  preview: PreviewProof | null;
  journalCheckpointId: string | null;
  userGestureAt: number | null;
  trashConfirmationAt?: number | null;
}

export interface SafetyDecision {
  allowed: boolean;
  reasons: string[];
}

const USER_GESTURE_WINDOW_MS = 5 * 60 * 1000;
const TRASH_CONFIRMATION_WINDOW_MS = 2 * 60 * 1000;

export const FORBIDDEN_GMAIL_METHODS = Object.freeze([
  'users.messages.delete',
  'users.messages.batchDelete',
  'users.threads.delete',
  'users.threads.trash',
  'users.threads.modify',
  'users.labels.delete:TRASH',
]);

export function createPreviewProof(messageIds: string[], createdAt = Date.now()): PreviewProof {
  const normalized = normalizeIds(messageIds);
  return {
    messageIds: normalized,
    createdAt,
    proof: `${createdAt}:${hashIds(normalized)}`,
  };
}

export function evaluateSafetyIntent(intent: SafetyIntent, now = Date.now()): SafetyDecision {
  const reasons: string[] = [];
  const ids = normalizeIds(intent.messageIds);

  if (ids.length === 0) reasons.push('No messages were selected.');
  if (intent.source === 'scan' || intent.source === 'preview') {
    reasons.push('Scanning and preview operations cannot modify Gmail.');
  }
  if (intent.source === 'automatic_rule' && intent.action !== 'apply_review') {
    reasons.push('Automatic rules may only add messages to the Review Queue.');
  }

  const protectedSet = new Set(intent.protectedMessageIds);
  if (ids.some((id) => protectedSet.has(id))) {
    reasons.push('The selection contains a protected message.');
  }

  if (!intent.preview || !sameIds(ids, intent.preview.messageIds)) {
    reasons.push('The approved preview does not match the exact message selection.');
  }
  if (!intent.journalCheckpointId) {
    reasons.push('A durable action-journal checkpoint is required before modification.');
  }
  if (!isRecent(intent.userGestureAt, now, USER_GESTURE_WINDOW_MS)) {
    reasons.push('A recent explicit user gesture is required.');
  }
  if (intent.action === 'trash' && !isRecent(intent.trashConfirmationAt ?? null, now, TRASH_CONFIRMATION_WINDOW_MS)) {
    reasons.push('Moving to Trash requires a separate recent confirmation.');
  }

  return { allowed: reasons.length === 0, reasons };
}

export function assertSafetyIntent(intent: SafetyIntent, now = Date.now()): void {
  const decision = evaluateSafetyIntent(intent, now);
  if (!decision.allowed) throw new SafetyPolicyError(decision.reasons);
}

export class SafetyPolicyError extends Error {
  readonly reasons: string[];

  constructor(reasons: string[]) {
    super(reasons.join(' '));
    this.name = 'SafetyPolicyError';
    this.reasons = reasons;
  }
}

function normalizeIds(ids: string[]): string[] {
  return [...new Set(ids)].sort();
}

function sameIds(left: string[], right: string[]): boolean {
  const normalizedRight = normalizeIds(right);
  return left.length === normalizedRight.length && left.every((id, index) => id === normalizedRight[index]);
}

function isRecent(timestamp: number | null, now: number, maxAge: number): boolean {
  return timestamp !== null && timestamp <= now && now - timestamp <= maxAge;
}

function hashIds(ids: string[]): string {
  let hash = 2166136261;
  for (const character of ids.join('\u001f')) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
