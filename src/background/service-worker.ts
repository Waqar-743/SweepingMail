import { connectGmail, disconnectGmail, getConnectedAccount } from '../gmail/auth';
import { createScanCheckpoint, runMetadataScan } from '../gmail/scanner';
import { clearLocalDatabase } from '../storage/database';
import { clearSettings } from '../storage/settings';

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
});

type WorkerRequest =
  | { type: 'account:get' }
  | { type: 'account:connect' }
  | { type: 'account:disconnect' }
  | { type: 'scan:start'; query?: string }
  | { type: 'scan:cancel' }
  | { type: 'local-data:clear' };

let activeScanController: AbortController | null = null;

chrome.runtime.onMessage.addListener((request: WorkerRequest, _sender, sendResponse) => {
  void handleRequest(request).then(
    (data) => sendResponse({ ok: true, data }),
    (error: unknown) => sendResponse({ ok: false, error: safeErrorMessage(error) }),
  );
  return true;
});

async function handleRequest(request: WorkerRequest): Promise<unknown> {
  switch (request.type) {
    case 'account:get': return getConnectedAccount();
    case 'account:connect': return connectGmail();
    case 'account:disconnect': return disconnectGmail();
    case 'scan:start': {
      if (activeScanController) throw new Error('A metadata scan is already running.');
      activeScanController = new AbortController();
      try {
        return await runMetadataScan(createScanCheckpoint(request.query), { signal: activeScanController.signal });
      } finally {
        activeScanController = null;
      }
    }
    case 'scan:cancel':
      activeScanController?.abort();
      return null;
    case 'local-data:clear':
      await Promise.all([clearLocalDatabase(), clearSettings()]);
      return null;
  }
}

function safeErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return 'The extension operation failed.';
  // Error messages from our adapters contain status and state only, never Gmail values.
  return error.message;
}
