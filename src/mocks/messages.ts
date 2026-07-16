import type { MessageMetadata } from '../domain/types';

export const MOCK_MESSAGES: MessageMetadata[] = [
  {
    id: 'mock-001', threadId: 'thread-001', senderName: 'Field Notes Weekly', senderAddress: 'dispatch@fieldnotes.example',
    subject: 'A quieter way to plan your week', receivedAt: '2025-09-18T08:15:00Z',
    labelIds: ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'], estimatedSize: 184_240, hasAttachment: false,
    headers: { listId: 'Field Notes Weekly <weekly.fieldnotes.example>', listUnsubscribe: '<https://fieldnotes.example/unsubscribe/a7d>', listUnsubscribePost: 'List-Unsubscribe=One-Click', precedence: 'bulk', authenticationResults: 'dkim=pass header.d=fieldnotes.example', dkimSignature: 'v=1; d=fieldnotes.example; h=from:subject:list-unsubscribe:list-unsubscribe-post' },
    interaction: { senderMessageCount: 28, senderUnreadRatio: 0.89, userReplied: false, frequentlyOpened: false },
  },
  {
    id: 'mock-002', threadId: 'thread-002', senderName: 'Metroline Receipts', senderAddress: 'receipts@metroline.example',
    subject: 'Receipt for your July pass', receivedAt: '2026-07-11T16:42:00Z',
    labelIds: ['INBOX', 'IMPORTANT', 'CATEGORY_PRIMARY'], estimatedSize: 92_104, hasAttachment: true,
    headers: { autoSubmitted: 'auto-generated', authenticationResults: 'dkim=pass header.d=metroline.example' },
    interaction: { senderMessageCount: 6, senderUnreadRatio: 0.17, userReplied: false, frequentlyOpened: true },
  },
  {
    id: 'mock-003', threadId: 'thread-003', senderName: 'Canvas District', senderAddress: 'hello@canvasdistrict.example',
    subject: 'Seven posters worth seeing this month', receivedAt: '2025-11-03T10:05:00Z',
    labelIds: ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'], estimatedSize: 1_840_500, hasAttachment: false,
    headers: { listId: 'Canvas District Dispatch <dispatch.canvasdistrict.example>', listUnsubscribe: '<https://canvasdistrict.example/leave/84b>', precedence: 'list' },
    interaction: { senderMessageCount: 17, senderUnreadRatio: 0.82, userReplied: false, frequentlyOpened: false },
  },
  {
    id: 'mock-004', threadId: 'thread-004', senderName: 'Northbridge University', senderAddress: 'registrar@northbridge.example',
    subject: 'Exam timetable revision', receivedAt: '2026-06-21T07:30:00Z',
    labelIds: ['INBOX', 'UNREAD', 'CATEGORY_PRIMARY'], estimatedSize: 312_840, hasAttachment: true,
    headers: { authenticationResults: 'dkim=pass header.d=northbridge.example' },
    interaction: { senderMessageCount: 11, senderUnreadRatio: 0.36, userReplied: true, frequentlyOpened: true },
  },
  {
    id: 'mock-005', threadId: 'thread-mixed', senderName: 'Parcel Relay', senderAddress: 'updates@parcelrelay.example',
    subject: 'Your weekly delivery digest', receivedAt: '2025-08-12T13:12:00Z',
    labelIds: ['INBOX', 'UNREAD', 'CATEGORY_SOCIAL'], estimatedSize: 68_210, hasAttachment: false,
    headers: { listId: 'Parcel Relay Updates <updates.parcelrelay.example>', listUnsubscribe: '<mailto:leave@parcelrelay.example?subject=unsubscribe>', precedence: 'bulk' },
    interaction: { senderMessageCount: 43, senderUnreadRatio: 0.95, userReplied: false, frequentlyOpened: false },
  },
  {
    id: 'mock-006', threadId: 'thread-mixed', senderName: 'Mara Voss', senderAddress: 'mara.voss@parcelrelay.example',
    subject: 'Re: Your delivery question', receivedAt: '2025-08-13T09:48:00Z',
    labelIds: ['INBOX', 'CATEGORY_PRIMARY', 'IMPORTANT'], estimatedSize: 34_008, hasAttachment: false,
    headers: {},
    interaction: { senderMessageCount: 2, senderUnreadRatio: 0, userReplied: true, frequentlyOpened: true },
  },
];
