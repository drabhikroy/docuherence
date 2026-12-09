// self-check.mjs
// The same self check the application offers in Help, run from a terminal:
//   npm run check
// It prints each step and exits with 0 when everything passed and 1
// otherwise, so it can sit in a script or a workflow as easily as in front of
// a person.

import fs from 'node:fs';
import { runSelfTest, selfTestReport } from '../src/engine/selftest.js';

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const outcome = runSelfTest();
process.stdout.write(`${selfTestReport(outcome, version)}\n`);
process.exitCode = outcome.passed ? 0 : 1;
