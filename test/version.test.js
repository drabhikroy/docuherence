// version.test.js
// A release carries its version number in several places: the package
// manifest, the manifest staged into the application bundle, every pack
// script, the citation file, and a heading in the changelog. A bundle whose
// reported version disagrees with its own changelog misleads anyone reporting
// a problem, so this check reads them all and fails when any disagrees.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('the version agrees everywhere it is written', () => {
  const pkg = JSON.parse(read('package.json'));
  const staged = JSON.parse(read('build/app-package.json'));
  const citation = read('CITATION.cff');
  const changelog = read('CHANGELOG.md');

  const packVersions = [...JSON.stringify(pkg.scripts).matchAll(/--app-version=([\d.]+)/g)].map(m => m[1]);

  assert.equal(staged.version, pkg.version, 'the staged manifest lags the package manifest');
  for (const v of packVersions) {
    assert.equal(v, pkg.version, 'a pack script names a different version');
  }
  assert.match(citation, new RegExp(`^version: ${pkg.version.replace(/\./g, '\\.')}$`, 'm'),
    'CITATION.cff names a different version');
  assert.match(changelog, new RegExp(`^## \\[${pkg.version.replace(/\./g, '\\.')}\\]`, 'm'),
    'CHANGELOG.md has no section for this version');
});

test('the staged manifest identifies the application correctly', () => {
  // The pack step copies this file into the bundle, so a stale name here
  // reaches the Finder, the menu bar, and the application support folder.
  const staged = JSON.parse(read('build/app-package.json'));
  assert.equal(staged.name, 'docuherence');
  assert.equal(staged.productName, 'Docuherence');
  assert.equal(staged.main, 'main.js');
});
