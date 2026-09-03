import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../domain/defaults';
import { clearSettings, getSettings, importSettings, saveSettings, updateSettings } from './settings';

function stubLocalStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void store.set(key, value)),
    removeItem: vi.fn((key: string) => void store.delete(key)),
  });
  return store;
}

function stubChromeStorage(): Map<string, unknown> {
  const store = new Map<string, unknown>();
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: store.get(key) })),
        set: vi.fn(async (values: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(values)) store.set(key, value);
        }),
        remove: vi.fn(async (key: string) => void store.delete(key)),
      },
    },
  });
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe('app settings persistence', () => {
  it('returns full defaults when nothing is stored', async () => {
    stubLocalStorage();
    await expect(getSettings()).resolves.toEqual(DEFAULT_SETTINGS);
  });

  it('merges stored partial settings over defaults, including nested protection', async () => {
    const store = stubChromeStorage();
    store.set('sweepingMail.settings.v1', { theme: 'dark', protection: { recentDays: 90 } });

    const settings = await getSettings();

    expect(settings.theme).toBe('dark');
    expect(settings.protection.recentDays).toBe(90);
    expect(settings.protection.protectPrimary).toBe(true);
    expect(settings.protection.keywords).toEqual(DEFAULT_SETTINGS.protection.keywords);
    expect(settings.reviewPeriodDays).toBe(DEFAULT_SETTINGS.reviewPeriodDays);
  });

  it('keeps explicitly stored falsy values instead of restoring defaults', async () => {
    const store = stubChromeStorage();
    store.set('sweepingMail.settings.v1', { protection: { protectPrimary: false, recentDays: 0 } });

    const settings = await getSettings();

    expect(settings.protection.protectPrimary).toBe(false);
    expect(settings.protection.recentDays).toBe(0);
  });

  it('rejects settings files with an unsupported schema version', async () => {
    stubChromeStorage();
    await expect(importSettings(JSON.stringify({ schemaVersion: 2 }))).rejects.toThrow('unsupported schema version');
  });

  it('imports a partial v1 file, fills the gaps, and persists the merged result', async () => {
    const store = stubChromeStorage();
    const imported = await importSettings(JSON.stringify({ schemaVersion: 1, theme: 'light' }));

    expect(imported.theme).toBe('light');
    expect(imported.schemaVersion).toBe(1);
    expect(imported.protection.recentDays).toBe(DEFAULT_SETTINGS.protection.recentDays);
    expect(store.get('sweepingMail.settings.v1')).toEqual(imported);
  });

  it('applies an updater to the current settings and persists the result', async () => {
    const store = stubLocalStorage();
    store.set('sweepingMail.settings.v1', JSON.stringify({ schemaVersion: 1, theme: 'dark' }));

    const settings = await updateSettings((current) => ({ ...current, onboardingComplete: true }));

    expect(settings.onboardingComplete).toBe(true);
    expect(settings.theme).toBe('dark');
    const saved = JSON.parse(store.get('sweepingMail.settings.v1') as string) as Record<string, unknown>;
    expect(saved.onboardingComplete).toBe(true);
  });

  it('clears stored settings everywhere', async () => {
    const store = stubChromeStorage();
    await saveSettings(DEFAULT_SETTINGS);

    await clearSettings();

    expect(store.has('sweepingMail.settings.v1')).toBe(false);
  });
});
