<p align="center">
  <img src="img/SweepMail-logo.png" alt="Sweeping Mail squirrel mascot" width="180" />
</p>

<h1 align="center">Sweeping Mail</h1>

<p align="center">
  A calmer, safer way to understand and clean Gmail — one deliberate decision at a time.
</p>

<p align="center">
  <a href="https://github.com/Waqar-743/SweepingMail/releases"><img src="https://img.shields.io/github/v/release/Waqar-743/SweepingMail?include_prereleases&label=release" alt="Latest release" /></a>
  <a href="https://waqar-743.github.io/SweepingMail/"><img src="https://img.shields.io/badge/website-live-6f962e" alt="Live website" /></a>
  <img src="https://img.shields.io/badge/distribution-manual%20Chrome%20install-ef7618" alt="Manual Chrome installation" />
</p>

## The idea

Most inbox-cleaning tools begin with a number: how many messages can be removed. Sweeping Mail begins with a question: what should a person understand before anything changes?

The extension turns Gmail metadata into a local, explainable workspace. It shows mailbox totals, scans message headers, groups real senders and mailing lists, applies deterministic cleanup rules, and places recommendations into a review queue. The user remains the final decision-maker. There is no backend inbox, no advertising profile, no AI dependency, and no permanent-delete button.

The visual language follows the same principle. The squirrel mascot is a small guide rather than a warning sign: curious, practical, and carrying the tools needed to make a messy inbox feel manageable.

Visit the [Sweeping Mail website](https://waqar-743.github.io/SweepingMail/) for the full product story, privacy explanation, and visual installation guide.

## What works today

- Gmail connection through `chrome.identity` and a Chrome Extension OAuth client.
- Live mailbox totals from Gmail profile and system-label resources.
- Metadata-only scanning for sender, subject, date, labels, size, attachments, and mailing-list headers.
- Durable scan checkpoints that survive section changes and support pause/resume.
- Deterministic cleanup rules with persisted enable/disable controls.
- Protection checks for important, starred, primary, recent, sensitive, personal, sent, draft, spam, and trash messages.
- Real Review Queue recommendations with exact-message preview and local action journaling.
- Message-level `SweepingMail/Review` labeling through a safety gateway.
- Real mailing-list grouping from `List-ID` and `List-Unsubscribe` headers.
- Verified one-click unsubscribe with per-origin permission and a manual HTTPS fallback when a sender rejects the POST.
- Exact-sender Gmail blocking through a filter that moves future matching messages to Trash. The settings scope is requested only when Block is used.
- Local history, protection settings, import/export, disconnect, and local-data deletion.

## How the experience flows

```mermaid
flowchart LR
    A[Install extension] --> B[Connect Gmail]
    B --> C[Read live mailbox totals]
    C --> D[Scan metadata]
    D --> E[Checkpoint locally]
    E --> F[Evaluate protections and rules]
    F --> G[Review exact suggestions]
    G --> H{User confirms}
    H -->|Review| I[Apply Review label]
    H -->|Unsubscribe| J[One-click POST or manual page]
    H -->|Block| K[Exact-sender Gmail filter]
    I --> L[Local recovery journal]
    K --> L
```

Scanning and rule evaluation never call Gmail write methods. Every message-changing action is explicit, journaled, message-level, and reversible while Gmail retains the message.

## Architecture

```mermaid
flowchart TB
    UI[React side panel] --> AUTH[Chrome Identity OAuth]
    UI --> SCAN[Metadata scanner]
    UI --> RULES[Deterministic rule engine]
    UI --> GATE[Safety and preview gateway]
    UI --> DB[(IndexedDB local stores)]
    AUTH --> GMAIL[(Gmail API)]
    SCAN --> GMAIL
    GATE --> WRITE[Gmail write adapter]
    WRITE --> GMAIL
    UNSUB[Unsubscribe detector/actions] --> UI
    UNSUB --> EXT[User-confirmed sender HTTPS endpoint]
```

### Data boundaries

| Data | Location | Purpose |
| --- | --- | --- |
| OAuth access tokens | Chrome Identity token cache | Gmail authorization; never exported |
| Settings | `chrome.storage.local` | Theme, protections, rule switches, review period |
| Message metadata | IndexedDB | Local scan results and recommendations |
| Scan checkpoints | IndexedDB | Resume progress after pause or navigation |
| Action journal | IndexedDB | Original labels, selected IDs, status, and recovery context |
| Message bodies | Not requested | Outside the current MVP |
| Application backend | None | No inbox data leaves the extension for an app server |

## Repository structure

```text
SweepingMail/
├── public/
│   ├── icons/                 # Extension icon sizes and scan mascot asset
│   └── manifest.json          # MV3 permissions, OAuth client, side panel
├── src/
│   ├── actions/               # Durable action checkpoints and journal records
│   ├── domain/                # Shared message, settings, recommendation types
│   ├── gmail/                 # OAuth, Gmail REST adapter, scanner, write gateway
│   ├── rules/                 # Explainable cleanup recipes and protection logic
│   ├── safety/                # Intent validation and permanent-delete guardrails
│   ├── sidepanel/             # Main product UI and section-level workflows
│   ├── storage/               # IndexedDB and chrome.storage persistence
│   └── unsubscribe/           # Header detection, grouping, and actions
├── docs/
│   ├── IMPLEMENTATION_PLAN.md
│   ├── MANUAL_INSTALL.md
│   ├── QA_REPORT.md
│   └── SAFETY_CONTRACT.md
├── img/                       # Public brand illustrations used by project docs
├── website/                   # SEO-ready GitHub Pages website
├── scripts/configure-oauth.mjs
├── package.json
└── README.md
```

## Manual installation and development

### Requirements

- Node.js 20 or newer
- npm
- Google Chrome 116 or newer
- A Google Cloud project with the Gmail API enabled
- A Chrome Extension OAuth client configured for the local unpacked extension ID

### Install dependencies

```powershell
git clone https://github.com/Waqar-743/SweepingMail.git
cd SweepingMail
npm install
```

### Configure OAuth

The OAuth client ID is public configuration, not a client secret. Do not copy a downloaded `client_secret_*.json` file into this repository.

```powershell
npm run configure:oauth -- "YOUR_CHROME_EXTENSION_CLIENT_ID.apps.googleusercontent.com"
npm run build
```

The Chrome Extension OAuth client must be registered for the extension ID shown in `chrome://extensions`. Unpacked extension IDs can differ between computers, so a manual user may need to create a personal Chrome Extension OAuth client and run the configuration command above. See [the manual installation guide](docs/MANUAL_INSTALL.md).

### Load the extension

1. Run `npm run build`.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and choose the repository's `dist/` folder.
5. Open Sweeping Mail from the extension toolbar.
6. Connect Gmail, approve the requested `gmail.modify` access, and run a metadata scan.
7. The Block action requests the additional `gmail.settings.basic` permission only when you use it.

### Useful commands

```powershell
npm run dev          # Start the Vite development server
npm run build        # Type-check and create the production extension bundle
npm run lint         # Run ESLint
npm run typecheck    # Run TypeScript project checks
npm test             # Run the Vitest suite
npm run test:watch   # Keep Vitest running during development
```

## Gmail permissions

| Permission or scope | Why it exists |
| --- | --- |
| `identity` | Obtain the user's Gmail OAuth token through Chrome |
| `sidePanel` | Provide the cleaner workspace beside Gmail |
| `storage` | Persist local settings |
| `gmail.modify` | Read metadata and apply confirmed message labels/actions |
| `gmail.settings.basic` | Create an exact-sender filter for the explicit Block action |
| Gmail API host access | Call Gmail REST endpoints from the extension |
| Optional HTTPS origin access | Send a confirmed RFC one-click unsubscribe request |

Both Gmail scopes are restricted Google scopes. For manual installation, each user can configure a personal Google Cloud project and Chrome Extension OAuth client for their local extension ID. See [Choose Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) and [MANUAL_INSTALL.md](docs/MANUAL_INSTALL.md).

## Safety model

The safety contract is treated as product architecture, not UI copy:

- Permanent deletion endpoints are not implemented.
- Scanning, preview, and automatic rules cannot modify Gmail.
- Automatic rules stop at the Review label.
- Protected messages override cleanup signals.
- The selected message IDs must match the preview proof exactly.
- A durable journal checkpoint is written before a Gmail write begins.
- Trash requires a separate confirmation.
- Blocking affects future mail from an exact sender; it does not silently rewrite existing messages.
- Unsubscribe endpoints are never contacted during detection and always require user confirmation.

Read the complete contract in [docs/SAFETY_CONTRACT.md](docs/SAFETY_CONTRACT.md).

## Testing and release status

The complete manual-distribution build has automated coverage for safety decisions, rule precedence, unsubscribe eligibility and fallbacks, Gmail filter creation and deduplication, lint, type checking, and production bundling. The latest test notes are in [docs/QA_REPORT.md](docs/QA_REPORT.md).

The project is distributed from GitHub rather than the Chrome Web Store:

- Users download the release ZIP and load the extracted `dist/` folder through `chrome://extensions`.
- Manual OAuth configuration is required when the local extension ID does not match the bundled OAuth client.
- No Chrome Web Store developer account or store installation is required.
- Gmail-derived data remains local to the user's Chrome profile.

## Contributing

Small, focused changes are easiest to review. Before opening a pull request, run:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Please avoid committing OAuth credential JSON, private keys, `.env` files, tokens, mailbox exports, or personal scan data.

## Distribution and project status

Sweeping Mail is a complete manual-install Chrome extension distributed through GitHub Releases. It is not listed in the Chrome Web Store. Licensing and contribution terms remain controlled by the repository owner.
