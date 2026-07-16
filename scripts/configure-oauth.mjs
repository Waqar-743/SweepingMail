import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const clientId = process.argv[2]?.trim();
if (!clientId) {
  throw new Error('Usage: npm run configure:oauth -- <chrome-extension-client-id.apps.googleusercontent.com>');
}
if (!/^\d+-[a-z0-9_-]+\.apps\.googleusercontent\.com$/i.test(clientId)) {
  throw new Error('The value does not look like a Google OAuth client ID. Do not provide a client secret or JSON file.');
}

const manifestPath = resolve('public/manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.oauth2 = { ...manifest.oauth2, client_id: clientId };
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

process.stdout.write('Configured the Chrome Extension OAuth client ID in public/manifest.json. Run npm run build, then reload the extension.\n');
