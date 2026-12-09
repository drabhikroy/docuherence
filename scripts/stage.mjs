// stage.mjs
// Assembles build/app, the folder the packager turns into an application.
// It is written in Node rather than as rm and cp in package.json, because
// Windows builds run npm scripts through cmd.exe, which understands neither.
// Here it behaves the same on every system.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'build', 'app');

// Leftover copies from editing sessions (main.js.backup, app.js.backup2) sit
// beside the real sources. They are not part of the application, and shipping
// them would put stale code inside every installed copy.
const leftover = /\.backup\d*$/;
const keep = (src) => !leftover.test(src) && !src.includes('__pycache__') && !src.endsWith('.DS_Store');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'node_modules'), { recursive: true });

for (const name of ['main.js', 'preload.cjs']) {
  fs.copyFileSync(path.join(root, name), path.join(out, name));
}
fs.cpSync(path.join(root, 'src'), path.join(out, 'src'), { recursive: true, filter: keep });

// PolyForm requires the terms to travel with every copy, whatever the file
// happens to be called.
for (const name of fs.readdirSync(root)) {
  if (name.startsWith('LICENSE')) fs.copyFileSync(path.join(root, name), path.join(out, name));
}

// The one runtime dependency. The packager does not install packages, so it
// is copied in as it already sits on disk.
fs.cpSync(path.join(root, 'node_modules', 'adm-zip'), path.join(out, 'node_modules', 'adm-zip'),
  { recursive: true });

fs.copyFileSync(path.join(root, 'build', 'app-package.json'), path.join(out, 'package.json'));

// Linux has no icon field in the packaged application, so the window is
// given this picture directly when it opens. Mac and Windows carry theirs in
// the bundle and the executable and ignore it.
fs.copyFileSync(path.join(root, 'build', 'icon-512.png'), path.join(out, 'icon.png'));

console.log(`Staged ${path.relative(root, out)}`);
