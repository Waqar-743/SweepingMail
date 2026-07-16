# Public release checklist

Sweeping Mail's Gmail OAuth client is tied to one Chrome extension ID. A public release should use the stable Chrome Web Store item ID, not an ID that exists only for one unpacked development folder.

## 1. Reserve the production extension ID

1. Register a Chrome Web Store developer account and enable two-step verification.
2. Upload the extension ZIP as a draft item.
3. Copy the item ID shown by the Chrome Web Store.
4. Keep the item as a draft until OAuth and store disclosures are ready.

## 2. Create the production OAuth client

1. In the production Google Cloud project, enable Gmail API.
2. Create an OAuth client with application type **Chrome Extension**.
3. Enter the Chrome Web Store item ID as the extension/item ID.
4. Configure that public client ID locally:

```powershell
npm run configure:oauth -- "PRODUCTION_CLIENT_ID.apps.googleusercontent.com"
npm run build
```

Do not add a client secret file to the extension or repository. Chrome extensions use the public client ID.

## 3. Configure the Google OAuth application

1. Set the audience to **External**.
2. Complete Branding with the public app name, logo, support email, homepage, privacy policy, and authorized domain.
3. Declare `gmail.modify` and `gmail.settings.basic` on Data Access.
4. Keep the app in **Testing** while using named test users.
5. When the release is ready, move it to **In production** and submit the app for restricted-scope verification.

Both Gmail scopes are restricted. The verification submission should explain that metadata and local action records stay on the user's device, there is no application backend, permanent Gmail deletion is unavailable, and settings access is requested incrementally only when the user presses Block.

## 4. Complete Chrome Web Store privacy disclosures

1. Publish an accurate privacy policy and Limited Use disclosure.
2. Explain every permission and OAuth scope in the listing and Privacy tab.
3. State that Gmail-derived metadata is stored locally and is not sold, used for advertising, or made available for human review.
4. Provide support and data-deletion instructions.
5. Submit the ZIP for Chrome Web Store review.

## 5. Final public test

Use a Google account that is not the developer account to install the store build and verify connection, scan pause/resume, Review labeling, unsubscribe fallback, Block consent/filter creation, disconnect, and local-data deletion.
