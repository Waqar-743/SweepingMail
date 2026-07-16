import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import type { ActionBatch, MessageMetadata, ScanCheckpoint } from '../domain/types';

interface SweepingMailDb extends DBSchema {
  messages: {
    key: string;
    value: MessageMetadata;
    indexes: { 'by-thread': string; 'by-sender': string; 'by-date': string };
  };
  actions: {
    key: string;
    value: ActionBatch;
    indexes: { 'by-created': string; 'by-status': string };
  };
  scans: {
    key: string;
    value: ScanCheckpoint;
    indexes: { 'by-updated': string };
  };
  metadata: {
    key: string;
    value: { key: string; value: unknown };
  };
}

const DB_NAME = 'sweeping-mail-local-v1';
let dbPromise: Promise<IDBPDatabase<SweepingMailDb>> | undefined;

export function getDatabase(): Promise<IDBPDatabase<SweepingMailDb>> {
  dbPromise ??= openDB<SweepingMailDb>(DB_NAME, 1, {
    upgrade(db) {
      const messages = db.createObjectStore('messages', { keyPath: 'id' });
      messages.createIndex('by-thread', 'threadId');
      messages.createIndex('by-sender', 'senderAddress');
      messages.createIndex('by-date', 'receivedAt');

      const actions = db.createObjectStore('actions', { keyPath: 'id' });
      actions.createIndex('by-created', 'createdAt');
      actions.createIndex('by-status', 'status');

      const scans = db.createObjectStore('scans', { keyPath: 'id' });
      scans.createIndex('by-updated', 'updatedAt');

      db.createObjectStore('metadata', { keyPath: 'key' });
    },
  });
  return dbPromise;
}

export async function putMessages(messages: MessageMetadata[]): Promise<void> {
  const db = await getDatabase();
  const transaction = db.transaction('messages', 'readwrite');
  await Promise.all([
    ...messages.map((message) => transaction.store.put(message)),
    transaction.done,
  ]);
}

export async function getAllMessages(): Promise<MessageMetadata[]> {
  return (await getDatabase()).getAll('messages');
}

export async function clearMessages(): Promise<void> {
  await (await getDatabase()).clear('messages');
}

export async function removeMessages(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const transaction = (await getDatabase()).transaction('messages', 'readwrite');
  await Promise.all([...ids.map((id) => transaction.store.delete(id)), transaction.done]);
}

export async function putAction(action: ActionBatch): Promise<void> {
  await (await getDatabase()).put('actions', action);
}

export async function getAction(id: string): Promise<ActionBatch | undefined> {
  return (await getDatabase()).get('actions', id);
}

export async function getRecentActions(): Promise<ActionBatch[]> {
  const actions = await (await getDatabase()).getAllFromIndex('actions', 'by-created');
  return actions.reverse();
}

export async function putScan(scan: ScanCheckpoint): Promise<void> {
  await (await getDatabase()).put('scans', scan);
}

export async function getScan(id: string): Promise<ScanCheckpoint | undefined> {
  return (await getDatabase()).get('scans', id);
}

export async function getLatestScan(): Promise<ScanCheckpoint | undefined> {
  const scans = await (await getDatabase()).getAllFromIndex('scans', 'by-updated');
  return scans.at(-1);
}

export async function clearScans(): Promise<void> {
  await (await getDatabase()).clear('scans');
}

export async function putMetadataValue(key: string, value: unknown): Promise<void> {
  await (await getDatabase()).put('metadata', { key, value });
}

export async function getMetadataValue<T>(key: string, fallback: T): Promise<T> {
  const record = await (await getDatabase()).get('metadata', key);
  return (record?.value as T | undefined) ?? fallback;
}

export async function clearLocalDatabase(): Promise<void> {
  const db = await getDatabase();
  const transaction = db.transaction(['messages', 'actions', 'scans', 'metadata'], 'readwrite');
  await Promise.all([
    transaction.objectStore('messages').clear(),
    transaction.objectStore('actions').clear(),
    transaction.objectStore('scans').clear(),
    transaction.objectStore('metadata').clear(),
    transaction.done,
  ]);
}
