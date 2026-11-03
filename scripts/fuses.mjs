// fuses.mjs
// Switches off the parts of Electron this application never uses but that
// stay reachable in a packaged build: running the binary as plain Node, the
// NODE_OPTIONS variable, and the inspector arguments. Each of them lets
// anything able to start the program run code of its own under the
// application's identity, which on the Mac means under its signature and
// whatever access the person has granted it.
//
// Fuses are bits written into the binary, so this runs on the packaged
// application, after packaging and before signing. Signing afterward is what
// keeps the Mac build valid; the ad hoc signature an Apple Silicon build
// arrives with is redone here so the unsigned build still opens.
//
// Usage: node scripts/fuses.mjs dist/Docuherence-darwin-arm64

import fs from 'node:fs';
import path from 'node:path';
import { flipFuses, FuseVersion, FuseV1Options } from '@electron/fuses';

const folder = process.argv[2];
if (!folder || !fs.existsSync(folder)) {
  console.error('Usage: node scripts/fuses.mjs <packaged application folder>');
  process.exit(1);
}

// The packager names its output folder after the platform and architecture,
// and the program inside it after the platform.
const darwin = folder.includes('-darwin-');
const candidates = darwin ? ['Docuherence.app'] : ['Docuherence.exe', 'Docuherence'];
const target = candidates.map(n => path.join(folder, n)).find(p => fs.existsSync(p));
if (!target) {
  console.error(`No packaged Docuherence found in ${folder}`);
  process.exit(1);
}

await flipFuses(target, {
  version: FuseVersion.V1,
  resetAdHocDarwinSignature: darwin && folder.includes('-arm64'),
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
});

console.log(`Fuses set on ${path.relative(process.cwd(), target)}`);
