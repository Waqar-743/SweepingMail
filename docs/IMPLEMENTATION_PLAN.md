# Sweeping Mail implementation plan

## Product boundary

The MVP is a local-first Chrome extension. Google OAuth is the only identity relationship. Gmail metadata, settings, scan checkpoints, recommendations, and the action journal remain on the device. The extension has no backend, product account, AI dependency, or permanent-delete feature.

## Architecture decisions

1. **One write gateway.** UI, rules, jobs, and future AI proposals cannot call Gmail write methods directly. They submit an intent to the safety gateway. The gateway validates user gesture, preview proof, protected-message exclusions, journal checkpoint, and action allow-list before it invokes a narrow Gmail adapter.
2. **Message-level default.** All cleanup operations work on message IDs. Thread IDs are descriptive context only. Entire-thread modification is excluded from the initial MVP.
3. **Metadata-first scan.** Scanning uses `messages.list`, then `messages.get?format=metadata` with an explicit header allow-list. Full bodies are outside the MVP.
4. **Two local stores.** Small settings use `chrome.storage.local`; scan records, checkpoints, action batches, action items, and unsubscribe attempts use IndexedDB.
5. **Suspendable jobs.** Every scan and modification job has a durable checkpoint. Jobs process bounded pages/batches and can resume after service-worker restart without repeating completed items.
6. **Review is not backup.** `SweepingMail/Review` plus the local journal supports restoration while Gmail retains the message. Exported manifests describe state; they are not copies of email content.
7. **No write from scan or preview.** The scanner and rule evaluator receive no Gmail write capability. Unsubscribe parsing performs no network request.

## Delivery gates

### Gate A — Safety kernel and product shell

- MV3 build, popup, side panel, error/loading/empty states, onboarding, theme, and responsive navigation.
- Central policy blocks permanent deletion, scan-time writes, automatic Trash, unconfirmed writes, and writes without a journal checkpoint.
- Local persistence survives reload in mock mode.
- Unit tests prove the policy and protected-rule precedence.

### Gate B — Read-only behavior over `gmail.modify`

- Chrome Identity connection/disconnection and cached-token removal.
- Connected address from Gmail profile.
- Metadata-only paginated scanning, exponential backoff, cancellation, and durable resume.
- No scanning code path imports a Gmail write adapter.
- Test-account evidence: denial, expiry, revocation, offline recovery, 100/1,000/10,000 message scans.

### Gate C — Deterministic recommendations

- Default recipes and configurable protection groups.
- Every recommendation includes matched positive signals and overriding protection evidence.
- Mixed-thread indicators are visible; actions remain message-level.
- Rule simulation, broad-rule warning, sample results, and dry-run history.

### Gate D — Review and restore

- Preview proof is created from the exact message-ID set and expires when the set changes.
- Review-label creation, optional Inbox removal, original-label journal, bounded batches, cancellation, partial failure, and idempotent resume.
- Explicit Trash confirmation and `messages.trash`; restore uses `messages.untrash` and label reapplication.
- Manifest export and recovery-deadline warnings.
- Test-account evidence: browser restart, partial failure, cancellation, review restore, Trash restore, missing message, mixed thread.

### Gate E — Confirmed unsubscribe

- Header-only subscription grouping.
- One-click eligibility requires HTTPS, RFC one-click header, and validated authentication evidence.
- Optional per-origin permission is requested at the user gesture; otherwise open a page safely.
- Link-only uses a new tab; mailto opens a reviewed draft; no method performs a request during detection.
- Malicious URL, redirect, invalid DKIM, failed POST, and multi-list sender tests.

### Gate F — Advanced rules and release hardening

- Rule builder, import/export, query preview, simulation, and execution history.
- Privacy policy, scope justification, permissions copy, deletion instructions, support/security contacts, and store disclosures.
- Automated QA matrix plus a manually signed real-account report.

## Work sequence

Each gate follows: design contract → implementation → unit/integration tests → unpacked-extension smoke test → real Gmail test where applicable → documentation. A later gate cannot weaken an earlier safety invariant.

## Definition of done

“Implemented” means code and automated tests exist. “Verified” means the built unpacked extension passed the documented browser scenario. “Gmail-verified” additionally requires a dedicated test account and recorded expected/actual results. Missing credentials or test-account access must be reported as an open gate, never inferred as success.

## Release slices

- **Internal prototype:** Gate A, mock data only.
- **Developer alpha:** Gates B–D with OAuth test users.
- **Private beta:** Gate E and the full real-account QA matrix.
- **Public MVP:** Gate F, Google restricted-scope verification, Chrome Web Store review, and small-cohort monitoring.
- **Post-MVP:** Optional `.eml` export, then separately consented BYOK AI proposals. Neither is part of the public MVP critical path.
