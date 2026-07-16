# Manual installation guide

Sweeping Mail is distributed through GitHub rather than the Chrome Web Store. Users install the extension directly in Chrome and keep the source available for inspection.

## Download and load the extension

1. Download the newest ZIP from [GitHub Releases](https://github.com/Waqar-743/SweepingMail/releases/latest).
2. Extract the ZIP to a permanent folder. Moving the folder later can change the unpacked extension identity.
3. Open `chrome://extensions` in Google Chrome.
4. Enable **Developer mode**.
5. Choose **Load unpacked**.
6. Select the extracted `dist` folder.
7. Pin Sweeping Mail from the Chrome toolbar.

## Connect Gmail

Google OAuth clients for Chrome extensions are tied to a specific extension ID. An unpacked extension can receive a different ID on another computer or folder path.

If Gmail connects successfully, no additional configuration is needed.

If Chrome reports a bad or mismatched client ID:

1. Copy the Sweeping Mail extension ID from `chrome://extensions`.
2. Create a Google Cloud project and enable Gmail API.
3. Configure the OAuth audience for the Google account that will use the extension.
4. Create an OAuth client with application type **Chrome Extension**.
5. Enter the copied extension ID as the item/extension ID.
6. Clone or download the Sweeping Mail source.
7. Configure the public OAuth client ID:

```powershell
npm install
npm run configure:oauth -- "YOUR_CHROME_EXTENSION_CLIENT_ID.apps.googleusercontent.com"
npm run build
```

8. Reload the unpacked `dist` folder in `chrome://extensions`.

Never copy a downloaded `client_secret_*.json` file, private key, or OAuth token into the extension folder or repository.

## Updating

1. Download the latest release.
2. Replace the previous extracted files while keeping the same parent folder when possible.
3. Run the OAuth configuration and build commands again if you use a personal OAuth client.
4. Return to `chrome://extensions` and press **Reload** on Sweeping Mail.

Local settings, scan checkpoints, and action history belong to the extension's Chrome storage identity. Changing the extension ID creates a separate local storage area.
