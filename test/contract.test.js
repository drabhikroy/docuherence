// contract.test.js
// The interface reaches the machine through exactly one doorway: the names
// exposed on window.docuherence in preload.cjs. A typo on either side is
// invisible until someone clicks the button that uses it, which is how a
// broken Open now action survived a full test run once. These checks read
// both files as text and compare the two lists, so a mismatch fails at the
// suite rather than in front of a person.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const preload = fs.readFileSync(path.join(root, 'preload.cjs'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'src/ui/app.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

// Names exposed to the renderer, whether they forward an IPC channel or
// register a push listener.
function exposedNames() {
  const body = preload.slice(preload.indexOf('exposeInMainWorld'));
  return new Set([...body.matchAll(/^\s{2}([a-zA-Z][a-zA-Z0-9]*):/gm)].map(m => m[1]));
}

// Channels the main process actually answers.
function handledChannels() {
  return new Set([...main.matchAll(/ipcMain\.handle\('([^']+)'/g)].map(m => m[1]));
}

test('every capability the interface calls is exposed by the preload bridge', () => {
  const exposed = exposedNames();
  const used = new Set([...ui.matchAll(/docuherence\.([a-zA-Z][a-zA-Z0-9]*)\s*\(/g)].map(m => m[1]));
  const missing = [...used].filter(name => !exposed.has(name));
  assert.deepEqual(missing, [], `the interface calls names the bridge does not expose: ${missing.join(', ')}`);
});

test('every channel the bridge forwards is handled by the main process', () => {
  const handled = handledChannels();
  const forwarded = [...preload.matchAll(/call\('([^']+)'\)/g)].map(m => m[1]);
  const unhandled = forwarded.filter(channel => !handled.has(channel));
  assert.deepEqual(unhandled, [], `the bridge forwards channels nothing handles: ${unhandled.join(', ')}`);
});

test('the bridge exposes nothing the interface never asks for', () => {
  // Push listeners are registered once at startup and read differently, so
  // they are matched by their own pattern rather than a call expression.
  const used = new Set([
    ...[...ui.matchAll(/docuherence\.([a-zA-Z][a-zA-Z0-9]*)\s*\(/g)].map(m => m[1]),
    ...[...ui.matchAll(/docuherence\.(on[A-Z][a-zA-Z0-9]*)/g)].map(m => m[1]),
  ]);
  const unused = [...exposedNames()].filter(name => !used.has(name));
  assert.deepEqual(unused, [], `the bridge exposes unused capabilities: ${unused.join(', ')}`);
});

test('the main process imports every engine function it calls', () => {
  // A module that names a function it never imported is valid JavaScript and
  // fails only when that line runs. The interface tests mock the bridge, so
  // nothing here exercises the main process, and a missing import shipped
  // once for exactly that reason. This reads the engine's exports and holds
  // the main process to them.
  const engineDir = path.join(root, 'src/engine');
  const exported = new Map();
  for (const file of fs.readdirSync(engineDir)) {
    const source = fs.readFileSync(path.join(engineDir, file), 'utf8');
    for (const m of source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)) {
      exported.set(m[1], file);
    }
    for (const m of source.matchAll(/export\s+class\s+(\w+)/g)) exported.set(m[1], file);
  }

  const imported = new Set();
  for (const m of main.matchAll(/import\s*\{([^}]+)\}\s*from/g)) {
    for (const name of m[1].split(',')) imported.add(name.trim().split(/\s+as\s+/).pop());
  }

  // Method calls on an object are not bare references, so a leading dot rules
  // them out; workspace.merge is not the engine's merge.
  const missing = new Set();
  for (const name of exported.keys()) {
    const used = new RegExp(`(^|[^.\\w])${name}\\s*\\(`, 'm').test(main);
    if (used && !imported.has(name)) missing.add(`${name} (from ${exported.get(name)})`);
  }
  assert.deepEqual([...missing], [],
    `main.js calls engine functions it does not import: ${[...missing].join(', ')}`);
});
