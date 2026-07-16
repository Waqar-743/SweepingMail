# Sweeping Mail

> This is under developement.

Sweeping Mail is a local-first Manifest V3 Chrome extension for reviewing Gmail cleanup candidates, moving messages through a reversible review queue, restoring prior actions, and unsubscribing only with explicit confirmation.

## Safety status

This repository is under active MVP development. No feature should be described as verified against Gmail until the matching real-account test gate in `docs/IMPLEMENTATION_PLAN.md` is signed off.

The non-negotiable product contract is in `docs/SAFETY_CONTRACT.md`.

## Local development

```powershell
npm install
npm run test
npm run build
```

Load `dist` as an unpacked extension in `chrome://extensions`. Replace the placeholder OAuth client ID in `public/manifest.json` only with a Chrome Extension OAuth client configured for the loaded extension ID.

## Current scope

- Manifest V3 React/TypeScript foundation
- Local settings and IndexedDB action journal
- Deterministic safety policy and cleanup rules
- Side-panel product shell and mock-mode workflows
- Gmail adapter boundary designed for metadata-only scans and safe writes

No backend, application account, AI, payment system, or permanent-delete API is used.
