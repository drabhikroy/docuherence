// sign-and-notarize.js
// Signs a packaged Docuherence.app with a real Developer ID certificate,
// then submits it to Apple's notary service and waits for the result.
// A notarized, stapled app opens with a plain double click; the "right
// click Open me first.command" workaround is only needed without this.
//
// One time setup, before this script can run:
//
//   1. Create a Developer ID Application certificate:
//        Xcode > Settings > Accounts > select your account >
//        Manage Certificates > + > Developer ID Application.
//      This installs the certificate and its private key into your
//      login Keychain; nothing else to do with it by hand.
//
//   2. Find the exact identity string this certificate produced:
//        security find-identity -v -p codesigning
//      Copy the line that reads:
//        "Developer ID Application: Your Name (TEAMID)"
//
//   3. Notarization signs in with an App Store Connect API key, so no Apple
//      ID password is ever involved. Create one at App Store Connect >
//      Users and Access > Integrations > App Store Connect API (a Team key
//      with the Developer role is enough), download its AuthKey_XXXXXXXXXX.p8
//      file once, and keep it outside any synced or committed folder. Note
//      the key ID and the issuer ID shown above the list of keys.
//
//   4. Export where the key is and what it is called, plus the identity
//      from step 2. Never write any of these into a file that gets committed:
//        export APPLE_API_KEY="$HOME/.appstoreconnect/AuthKey_XXXXXXXXXX.p8"
//        export APPLE_API_KEY_ID="XXXXXXXXXX"
//        export APPLE_API_ISSUER="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
//        export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (YOURTEAMID)"
//      A notarytool profile saved in the keychain with
//      `xcrun notarytool store-credentials` works too: export its name as
//      APPLE_KEYCHAIN_PROFILE in place of the three APPLE_API_ values.
//
//   5. Install the two packages this script uses:
//        npm install --save-dev @electron/osx-sign @electron/notarize
//
// The Mac builds workflow on GitHub runs this same script, with the key and
// its two IDs taken from repository secrets, so none of the setup above is
// needed for a release made there.
//
// Usage, once packaging has produced the .app:
//   node build/sign-and-notarize.js dist/Docuherence-darwin-arm64/Docuherence.app

import { sign } from '@electron/osx-sign';
import { notarize } from '@electron/notarize';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const appPath = process.argv[2];
if (!appPath) {
  console.error('Usage: node build/sign-and-notarize.js <path to .app>');
  process.exit(1);
}

// Notarization signs in with an App Store Connect API key: the .p8 file named
// by APPLE_API_KEY, with its key ID and issuer ID. A key can be revoked on its
// own and never exposes an account password, which is why it is used rather
// than an Apple ID. A notarytool profile saved in the keychain, named by
// APPLE_KEYCHAIN_PROFILE, is accepted instead where one already exists.
const profile = process.env.APPLE_KEYCHAIN_PROFILE;
const required = profile
  ? ['APPLE_SIGNING_IDENTITY']
  : ['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER', 'APPLE_SIGNING_IDENTITY'];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Missing environment variable${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}`);
  console.error('See the setup steps in the comment at the top of this file.');
  process.exit(1);
}
if (!profile && !fs.existsSync(process.env.APPLE_API_KEY)) {
  console.error(`No key file at APPLE_API_KEY: ${process.env.APPLE_API_KEY}`);
  process.exit(1);
}

const entitlements = path.join(__dirname, 'entitlements.mac.plist');

// codesign's hardened-runtime checks reject any extended attributes on the
// files it signs, and iCloud Drive (including the "Desktop & Documents
// Folders" sync option, which covers ~/Documents even though the path
// gives no hint of that) keeps re-attaching its own metadata to files in
// real time while this runs, faster than a single xattr pass at the start
// can outrun it. Signing a copy in /tmp sidesteps that race entirely,
// since /tmp is never synced regardless of where the source folder lives.
const appName = path.basename(appPath);
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docuherence-sign-'));
const workAppPath = path.join(workDir, appName);

console.log(`Copying to a non-synced temp location: ${workDir}`);
execFileSync('cp', ['-R', appPath, workAppPath]);

// A file that arrived read only, as some of the application's own do when the
// working folder came from an archive, cannot have its attributes cleared.
// Write permission on the copy is harmless, since the signature records file
// contents and not modes beyond the executable bit.
execFileSync('chmod', ['-R', 'u+w', workAppPath]);

console.log('Clearing extended attributes on the copy');
execFileSync('xattr', ['-cr', workAppPath]);

console.log(`Signing ${appName}`);
console.log(`  with ${process.env.APPLE_SIGNING_IDENTITY}`);
await sign({
  app: workAppPath,
  identity: process.env.APPLE_SIGNING_IDENTITY,
  hardenedRuntime: true,
  entitlements,
  entitlementsInherit: entitlements,
});
console.log('Signed.');

console.log('Submitting for notarization. Apple usually answers in a few minutes.');
await notarize(profile
  ? { appPath: workAppPath, keychainProfile: profile }
  : {
    appPath: workAppPath,
    appleApiKey: process.env.APPLE_API_KEY,
    appleApiKeyId: process.env.APPLE_API_KEY_ID,
    appleApiIssuer: process.env.APPLE_API_ISSUER,
  });
console.log('Notarized.');

console.log(`Copying the signed, notarized app back to ${appPath}`);
execFileSync('rm', ['-rf', appPath]);
execFileSync('cp', ['-R', workAppPath, appPath]);
execFileSync('rm', ['-rf', workDir]);

console.log('Done. Current @electron/notarize staples the ticket automatically;');
console.log('confirm with:');
console.log(`  xcrun stapler validate "${appPath}"`);
console.log(`  spctl -a -vvv "${appPath}"`);
console.log('The second command should say "accepted" and "source=Notarized Developer ID".');
