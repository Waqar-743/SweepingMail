# QA report — internal prototype 0.1.0

Date: 2026-07-16

## Verified in this environment

- TypeScript project references pass without errors.
- Production Manifest V3 bundle builds successfully.
- Safety-policy tests cover scan-time write denial, protected-message denial, preview mismatch, automatic-rule restriction, separate Trash confirmation, journal requirement, and the permanent-delete deny-list.
- Deterministic-rule tests cover multi-signal recommendations, protection precedence, sensitive terms as protection only, personal-reply protection, and weak-signal Needs Review.
- Unsubscribe tests cover RFC one-click eligibility, incomplete authentication evidence, credential-bearing URL rejection, mailto classification, and List-ID grouping.
- Browser smoke test completed onboarding at a 420 × 900 viewport, opened the Review Queue, confirmed protected records were disabled, selected one recommendation, inspected the exact-message preview, and created a local demo journal entry.
- DOM measurements at the narrow breakpoint showed no horizontal document overflow.

## Failure found and fixed

The first rule-engine implementation counted matching conditions but did not require every configured inclusion condition. An old unread message could therefore satisfy the old-social threshold without being in Gmail Social. The engine now requires all configured inclusion predicates as well as the minimum independent-signal threshold. A regression test covers the case.

## Not yet verified

- Google OAuth cannot be tested until the manifest placeholder is replaced by a Google Cloud Chrome Extension OAuth client and the browser profile is added as a test user.
- No real Gmail account was scanned or modified in this environment.
- Large-inbox tests (100/1,000/10,000+), quota simulation, token revocation, service-worker restart, partial Gmail batch failure, cancellation, Trash recovery, and review-label recovery remain Gate B–D test-account work.
- Unsubscribe detection is implemented and tested; direct per-origin one-click POST, redirect policy, page opening, and Gmail-draft UI remain Gate E work.
- Restore UI is present as a product surface, but real Gmail restoration is not connected to the UI until Gate D is verified.

## Safety claim

The prototype contains no Gmail permanent-delete function. Real Gmail writes are restricted to the narrow adapter and must pass the central safety intent before the write gateway executes. This is automated-test evidence, not yet real-account verification.
