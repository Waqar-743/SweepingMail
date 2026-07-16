export type GmailSystemLabel =
  | 'INBOX'
  | 'UNREAD'
  | 'STARRED'
  | 'IMPORTANT'
  | 'SENT'
  | 'DRAFT'
  | 'TRASH'
  | 'SPAM'
  | 'CATEGORY_PRIMARY'
  | 'CATEGORY_PROMOTIONS'
  | 'CATEGORY_SOCIAL'
  | string;

export interface MessageMetadata {
  id: string;
  threadId: string;
  senderName: string;
  senderAddress: string;
  subject: string;
  receivedAt: string;
  labelIds: GmailSystemLabel[];
  estimatedSize: number;
  hasAttachment: boolean;
  headers: {
    listId?: string;
    listUnsubscribe?: string;
    listUnsubscribePost?: string;
    precedence?: string;
    autoSubmitted?: string;
    authenticationResults?: string;
    dkimSignature?: string;
  };
  interaction?: {
    senderMessageCount: number;
    senderUnreadRatio: number;
    userReplied: boolean;
    frequentlyOpened: boolean;
  };
}

export type ProtectionReason =
  | 'starred'
  | 'important'
  | 'primary'
  | 'recent'
  | 'protected_sender'
  | 'protected_domain'
  | 'protected_label'
  | 'sensitive_subject'
  | 'sent_or_draft'
  | 'trash_or_spam'
  | 'personal_reply'
  | 'frequent_interaction';

export interface ProtectionSettings {
  protectPrimary: boolean;
  recentDays: number;
  senders: string[];
  domains: string[];
  labelIds: string[];
  keywords: string[];
}

export interface AppSettings {
  schemaVersion: 1;
  onboardingComplete: boolean;
  theme: 'light' | 'dark' | 'system';
  reviewPeriodDays: 1 | 3 | 7 | 14;
  privacySafeManifest: boolean;
  enabledRuleIds: string[];
  protection: ProtectionSettings;
}

export interface Recommendation {
  messageId: string;
  ruleId: string | null;
  status: 'recommended' | 'protected' | 'needs_review';
  confidence: number;
  positiveSignals: string[];
  protectionReasons: ProtectionReason[];
  explanation: string;
  recommendedAction: 'review_queue' | 'manual_review' | 'recommend_unsubscribe';
}

export type JournalAction =
  | 'apply_review'
  | 'archive'
  | 'apply_label'
  | 'mark_read'
  | 'trash'
  | 'restore_trash'
  | 'restore_labels';

export type JournalStatus =
  | 'checkpointed'
  | 'running'
  | 'cancelled'
  | 'completed'
  | 'partial_failure'
  | 'restored';

export interface ActionItem {
  messageId: string;
  threadId: string;
  originalLabelIds: string[];
  status: 'pending' | 'succeeded' | 'failed' | 'restored' | 'missing';
  errorCode?: string;
}

export interface ActionBatch {
  id: string;
  createdAt: string;
  updatedAt: string;
  action: JournalAction;
  ruleId?: string;
  status: JournalStatus;
  previewProof: string;
  userGestureAt: number;
  items: ActionItem[];
  processedCount: number;
  failureCount: number;
  cancellationRequested: boolean;
}

export interface ScanCheckpoint {
  id: string;
  startedAt: string;
  updatedAt: string;
  status: 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  query: string;
  nextPageToken?: string;
  analyzedCount: number;
  estimatedTotal: number;
  uniqueMessageIds: string[];
  skippedMessageIds: string[];
  retryCount: number;
}
