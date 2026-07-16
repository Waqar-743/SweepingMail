import type {
  MessageMetadata,
  ProtectionReason,
  ProtectionSettings,
  Recommendation,
} from '../domain/types';

export interface CleanupRule {
  id: string;
  name: string;
  include: {
    categories?: Array<'promotions' | 'social'>;
    olderThanDays?: number;
    readStatus?: 'read' | 'unread';
    requiresMailingListEvidence?: boolean;
    requiresBulkEvidence?: boolean;
    minEstimatedSize?: number;
    hasAttachment?: boolean;
    minSenderMessageCount?: number;
    minSenderUnreadRatio?: number;
  };
  minimumPositiveSignals: number;
  recommendedAction: Recommendation['recommendedAction'];
  explanation: string;
}

export const DEFAULT_RULES: CleanupRule[] = [
  {
    id: 'old-promotions',
    name: 'Old promotions',
    include: { categories: ['promotions'], olderThanDays: 180 },
    minimumPositiveSignals: 2,
    recommendedAction: 'review_queue',
    explanation: 'Old promotional mail is placed in Review so you can inspect it before any removal.',
  },
  {
    id: 'old-social',
    name: 'Old social notifications',
    include: { categories: ['social'], olderThanDays: 90, readStatus: 'unread' },
    minimumPositiveSignals: 2,
    recommendedAction: 'review_queue',
    explanation: 'Old unread social notifications are usually low-value, but still require review.',
  },
  {
    id: 'frequent-newsletters',
    name: 'Frequent unread newsletters',
    include: {
      requiresMailingListEvidence: true,
      olderThanDays: 90,
      minSenderMessageCount: 8,
      minSenderUnreadRatio: 0.7,
    },
    minimumPositiveSignals: 3,
    recommendedAction: 'recommend_unsubscribe',
    explanation: 'High-frequency mailing lists with little reading are candidates for unsubscribe and review.',
  },
  {
    id: 'large-old-messages',
    name: 'Large old messages',
    include: { olderThanDays: 365, minEstimatedSize: 10 * 1024 * 1024, hasAttachment: true },
    minimumPositiveSignals: 3,
    recommendedAction: 'manual_review',
    explanation: 'Large old attachments may recover storage, but are never selected for automatic cleanup.',
  },
  {
    id: 'old-automated-notifications',
    name: 'Old automated notifications',
    include: { requiresBulkEvidence: true, olderThanDays: 180 },
    minimumPositiveSignals: 2,
    recommendedAction: 'review_queue',
    explanation: 'Old automated mail is eligible only after sensitive and personal messages are protected.',
  },
];

export function evaluateMessage(
  message: MessageMetadata,
  protection: ProtectionSettings,
  rules: CleanupRule[] = DEFAULT_RULES,
  now = new Date(),
): Recommendation {
  const protectionReasons = getProtectionReasons(message, protection, now);
  if (protectionReasons.length > 0) {
    return {
      messageId: message.id,
      ruleId: null,
      status: 'protected',
      confidence: 1,
      positiveSignals: [],
      protectionReasons,
      explanation: `Protected because ${joinReasons(protectionReasons.map(formatProtectionReason))}.`,
      recommendedAction: 'manual_review',
    };
  }

  const candidates = rules
    .map((rule) => ({ rule, signals: getPositiveSignals(message, rule, now) }))
    .filter(({ rule, signals }) =>
      signals.length >= rule.minimumPositiveSignals &&
      signals.length === configuredConditionCount(rule),
    )
    .sort((left, right) => right.signals.length - left.signals.length);

  const match = candidates[0];
  if (!match) {
    return {
      messageId: message.id,
      ruleId: null,
      status: 'needs_review',
      confidence: 0,
      positiveSignals: [],
      protectionReasons: [],
      explanation: 'Needs Review because the message does not have enough independent cleanup signals.',
      recommendedAction: 'manual_review',
    };
  }

  return {
    messageId: message.id,
    ruleId: match.rule.id,
    status: 'recommended',
    confidence: Math.min(1, match.signals.length / Math.max(3, match.rule.minimumPositiveSignals + 1)),
    positiveSignals: match.signals,
    protectionReasons: [],
    explanation: `Recommended because ${joinReasons(match.signals)}. ${match.rule.explanation}`,
    recommendedAction: match.rule.recommendedAction,
  };
}

export function getProtectionReasons(
  message: MessageMetadata,
  settings: ProtectionSettings,
  now: Date,
): ProtectionReason[] {
  const labels = new Set(message.labelIds);
  const reasons = new Set<ProtectionReason>();
  const sender = message.senderAddress.toLowerCase();
  const domain = sender.split('@')[1] ?? '';
  const subject = message.subject.toLowerCase();
  const ageDays = daysBetween(new Date(message.receivedAt), now);

  if (labels.has('STARRED')) reasons.add('starred');
  if (labels.has('IMPORTANT')) reasons.add('important');
  if (settings.protectPrimary && labels.has('CATEGORY_PRIMARY')) reasons.add('primary');
  if (ageDays < settings.recentDays) reasons.add('recent');
  if (settings.senders.some((value) => value.toLowerCase() === sender)) reasons.add('protected_sender');
  if (settings.domains.some((value) => value.toLowerCase().replace(/^@/, '') === domain)) reasons.add('protected_domain');
  if (settings.labelIds.some((value) => labels.has(value))) reasons.add('protected_label');
  if (settings.keywords.some((value) => value.trim() && subject.includes(value.toLowerCase().trim()))) {
    reasons.add('sensitive_subject');
  }
  if (labels.has('SENT') || labels.has('DRAFT')) reasons.add('sent_or_draft');
  if (labels.has('TRASH') || labels.has('SPAM')) reasons.add('trash_or_spam');
  if (message.interaction?.userReplied) reasons.add('personal_reply');
  if (message.interaction?.frequentlyOpened) reasons.add('frequent_interaction');
  return [...reasons];
}

function getPositiveSignals(message: MessageMetadata, rule: CleanupRule, now: Date): string[] {
  const signals: string[] = [];
  const labels = new Set(message.labelIds);
  const ageDays = daysBetween(new Date(message.receivedAt), now);
  const isUnread = labels.has('UNREAD');
  const category = labels.has('CATEGORY_PROMOTIONS')
    ? 'promotions'
    : labels.has('CATEGORY_SOCIAL')
      ? 'social'
      : null;
  const hasListEvidence = Boolean(message.headers.listId || message.headers.listUnsubscribe);
  const hasBulkEvidence = hasListEvidence || /bulk|list|junk/i.test(message.headers.precedence ?? '') ||
    Boolean(message.headers.autoSubmitted && message.headers.autoSubmitted !== 'no');

  if (rule.include.categories?.includes(category as 'promotions' | 'social')) {
    signals.push(`it is in Gmail ${category}`);
  }
  if (rule.include.olderThanDays !== undefined && ageDays >= rule.include.olderThanDays) {
    signals.push(`it is ${Math.floor(ageDays)} days old`);
  }
  if (rule.include.readStatus === 'unread' && isUnread) signals.push('it remains unread');
  if (rule.include.readStatus === 'read' && !isUnread) signals.push('it has been read');
  if (rule.include.requiresMailingListEvidence && hasListEvidence) signals.push('recognized mailing-list headers are present');
  if (rule.include.requiresBulkEvidence && hasBulkEvidence) signals.push('recognized automated or bulk-mail headers are present');
  if (rule.include.hasAttachment && message.hasAttachment) signals.push('it has an attachment');
  if (rule.include.minEstimatedSize && message.estimatedSize >= rule.include.minEstimatedSize) {
    signals.push(`its estimated size is ${formatBytes(message.estimatedSize)}`);
  }
  if (rule.include.minSenderMessageCount &&
      (message.interaction?.senderMessageCount ?? 0) >= rule.include.minSenderMessageCount) {
    signals.push(`the sender appears ${message.interaction?.senderMessageCount} times`);
  }
  if (rule.include.minSenderUnreadRatio &&
      (message.interaction?.senderUnreadRatio ?? 0) >= rule.include.minSenderUnreadRatio) {
    signals.push(`${Math.round((message.interaction?.senderUnreadRatio ?? 0) * 100)}% of this sender's mail is unread`);
  }
  return signals;
}

function configuredConditionCount(rule: CleanupRule): number {
  return Object.values(rule.include).filter((value) => {
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== false;
  }).length;
}

function daysBetween(earlier: Date, later: Date): number {
  return Math.max(0, (later.getTime() - earlier.getTime()) / 86_400_000);
}

function formatProtectionReason(reason: ProtectionReason): string {
  const labels: Record<ProtectionReason, string> = {
    starred: 'it is starred',
    important: 'Gmail marks it important',
    primary: 'it is in Primary',
    recent: 'it was received recently',
    protected_sender: 'its sender is protected',
    protected_domain: 'its domain is protected',
    protected_label: 'it has a protected label',
    sensitive_subject: 'its subject contains a sensitive protection term',
    sent_or_draft: 'it is in Sent or Drafts',
    trash_or_spam: 'it is already in Trash or Spam',
    personal_reply: 'you have replied to this conversation',
    frequent_interaction: 'you frequently open this sender’s messages',
  };
  return labels[reason];
}

function joinReasons(reasons: string[]): string {
  if (reasons.length <= 1) return reasons[0] ?? 'the selection is ambiguous';
  return `${reasons.slice(0, -1).join(', ')} and ${reasons.at(-1)}`;
}

function formatBytes(value: number): string {
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(value / 1024)} KB`;
}
