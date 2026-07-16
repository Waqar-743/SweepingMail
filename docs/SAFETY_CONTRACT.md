# Safety contract

These rules are architectural invariants, not preferences.

1. Sweeping Mail never calls Gmail permanent-delete endpoints, batch delete, or Trash-emptying behavior.
2. A scan, preview, simulation, or unsubscribe-detection operation cannot modify Gmail or contact an unsubscribe endpoint.
3. Automatic rules can recommend or enter the Review Queue only; they cannot archive independently or move messages to Trash.
4. Every Gmail message modification requires a recent, explicit user gesture and an exact preview of the same message set.
5. Protected-message decisions override all cleanup signals and user-created automatic rules.
6. Ambiguous messages enter Needs Review.
7. A durable local journal checkpoint is written before a Gmail message modification begins and updated after every bounded batch.
8. Cancellation is checked between bounded batches. Successfully processed items are never repeated on resume.
9. Cleanup is message-level by default. Thread-wide cleanup is outside the MVP.
10. Moving to Trash requires a separate final confirmation and uses `messages.trash`. Restoration uses `messages.untrash` while the message exists.
11. No OAuth token, message body, or Gmail-derived personal data is sent to an application server, analytics service, remote logger, or error reporter.
12. Console output must not include subjects, senders, message IDs, tokens, header values, or Gmail queries.
13. Unsubscribe requires confirmation for each selected list. Detection never activates URLs. Direct one-click POST is allowed only after eligibility checks and a user gesture.
14. Blocking requires a separate confirmation and creates only an exact-sender Gmail filter that moves future matching mail to Trash. Existing matching messages are not modified.
15. Settings and local Gmail-derived records can be erased by the user. Disconnect removes Chrome-cached OAuth tokens.
16. Future features—including AI—must submit typed intents through the same safety gateway and cannot override this contract.

## Allowed Gmail writes

- Apply/remove labels at message level.
- Archive by removing `INBOX`, after preview and confirmation.
- Mark read by removing `UNREAD`, after preview and confirmation.
- Move to Trash with `messages.trash`, after a dedicated confirmation.
- Restore from Trash with `messages.untrash`.
- Create an exact-sender Gmail filter that adds `TRASH` to future matching messages, after explicit confirmation.

Anything not on this list is denied by default.
