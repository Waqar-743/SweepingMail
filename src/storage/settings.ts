import { DEFAULT_SETTINGS } from '../domain/defaults';
import type { AppSettings } from '../domain/types';

const SETTINGS_KEY = 'sweepingMail.settings.v1';

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

export async function getSettings(): Promise<AppSettings> {
  if (hasChromeStorage()) {
    const result = await chrome.storage.local.get(SETTINGS_KEY);
    return mergeSettings(result[SETTINGS_KEY] as Partial<AppSettings> | undefined);
  }

  const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
  return mergeSettings(raw ? (JSON.parse(raw) as Partial<AppSettings>) : undefined);
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
    return;
  }
  globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function updateSettings(
  updater: (current: AppSettings) => AppSettings,
): Promise<AppSettings> {
  const next = updater(await getSettings());
  await saveSettings(next);
  return next;
}

export async function exportSettings(): Promise<string> {
  return JSON.stringify(await getSettings(), null, 2);
}

export async function importSettings(json: string): Promise<AppSettings> {
  const parsed = JSON.parse(json) as Partial<AppSettings>;
  if (parsed.schemaVersion !== 1) {
    throw new Error('This settings file uses an unsupported schema version.');
  }
  const settings = mergeSettings(parsed);
  await saveSettings(settings);
  return settings;
}

export async function clearSettings(): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.remove(SETTINGS_KEY);
    return;
  }
  globalThis.localStorage?.removeItem(SETTINGS_KEY);
}

function mergeSettings(value?: Partial<AppSettings>): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...value,
    protection: {
      ...DEFAULT_SETTINGS.protection,
      ...value?.protection,
    },
  };
}
