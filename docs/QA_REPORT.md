# QA report — connected development build 0.1.0

Date: 2026-07-16

## Verified in this environment

- ESLint, TypeScript project references, and the production Manifest V3 build pass.
- Automated tests cover the safety policy, deterministic cleanup rules, unsubscribe-header eligibility, per-origin one-click behavior, and exact-sender Gmail filter creation/deduplication.
- Connected-mode UI code has no mock-message import or fictional queue fallback.
- Scan progress is held above page navigation and each processed batch is checkpointed in IndexedDB.
- A resumed scan skips only successfully processed or confirmed-missing message IDs.
- Review confirmation journals the exact message set before applying the `SweepingMail/Review` label through the safety gateway.
- Unsubscribe and blocked-sender state is isolated by connected Gmail address.
- The built manifest contains the configured OAuth client, `gmail.modify`, `gmail.settings.basic`, Gmail API host access, and optional per-origin HTTPS access.

## Still requires the user's unpacked-extension test

- A full scan against the connected Gmail account, including a large mailbox and pause/resume across closing the side panel.
- A verified one-click unsubscribe endpoint and manual page/email unsubscribe destinations supplied by real messages.
- Exact-sender filter creation in the connected account and delivery of a later matching test message to Trash.
- Gmail quota, token revocation, offline recovery, and partial-write recovery scenarios.

## Safety claim

The build contains no Gmail permanent-delete method. Metadata scanning has no Gmail write capability. Message writes require an exact preview, recent user gesture, and durable local action checkpoint. This is automated evidence; live Gmail behavior still needs the unpacked-extension checks above.
