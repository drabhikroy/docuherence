# Contributing

Thank you for looking. This document covers how the project is built and the
conventions it holds itself to, so a change arrives in the same shape as the
code around it.

## Getting set up

Node.js 20 or later, then:

```sh
npm install
npm test     # the full suite, roughly two seconds
npm start    # run the application
```

The application is Electron. `main.js` owns the file system, the watchers that
turn saves into versions, and the exchange loop. `src/ui` is the renderer and
touches no files directly. `preload.cjs` is the only doorway between them.

## Architecture in one page

```
src/engine/     no Electron, no DOM, no interface concerns
  store.js      content addressed object storage
  docx.js       reading and writing Word packages
  diff.js       Myers diff, word diff, similarity
  merge.js      three way merge with diff3 semantics
  transplant.js carrying media and relationships between packages
  repo.js       the workspace: documents, versions, copies, tasks, comments
  bundle.js     the single file exchange format
  sync.js       shared folder exchange and presence
main.js         Electron main process and the IPC surface
preload.cjs     the named capabilities the interface may call
src/ui/         one page, one stylesheet, one script
test/           node:test, no framework
```

The engine is deliberately free of Electron. Every engine module can be
imported and exercised in a plain Node process, which is why most of the suite
runs without a window.

## Tests

`node --test test/*.test.js`. Four kinds:

- **Engine tests** cover storage, diffing, merging, media transplanting, and the
  workspace, against real .docx packages built in the test itself.
- **Interface tests** run the renderer under jsdom with a mocked capability
  bridge, so interface behavior is checked without Electron.
- **Contract tests** compare, as text, the capabilities the interface calls, the
  names the bridge exposes, and the channels the main process handles. A typo
  in any of the three fails here rather than in front of a person.
- **Writing tests** enforce the prose conventions below across every source and
  documentation file.

A change to behavior needs a test that fails without it. If a defect reaches a
person, the fix includes a test that would have caught it.

## Writing conventions

These are enforced by `test/writing.test.js`, so a violation fails the suite.

- No em or en dashes. Use a comma, a colon, a semicolon, or two sentences.
- No contractions, in code comments, interface copy, or documentation.
- No filler vocabulary. The list lives in `test/writing.test.js`, which is the
  one file exempt from the rule because it necessarily spells the words out.
- Comments explain why a choice was made, not what the next line does. Roughly
  one commented line in seven reads well; delete any comment that merely
  restates its code.
- Interface copy uses the words a Word user already owns: version, copy,
  combine, milestone, restore. Engine vocabulary such as branch, merge, commit,
  and checkout stays in the engine.

## Interface conventions

- Every capability crosses `preload.cjs` explicitly. The renderer never gains
  file system or network access, and context isolation stays on.
- Any action reachable by mouse is reachable by keyboard, including the map.
- Color never carries meaning alone. Shape, position, and text carry it too, and
  every palette has a counterpart in each of the five color vision modes.
- Motion honors `prefers-reduced-motion`.
- Walkthrough and guide scenes play on the fixed stage in the stylesheet, so
  geometry holds at any window size.

## Commits

Present tense, plain description of the change and its reason. The body matters
more than the subject line when a decision is involved.

## Releasing

1. Update `CHANGELOG.md` under a new version heading.
2. Bump the version in `package.json`, `build/app-package.json`, the four
   pack scripts, and `CITATION.cff`.
3. `npm test`. The builds are made on GitHub, not locally. Each pack script
   turns off the unused Electron switches before signing, and the Mac builds
   workflow signs and notarizes with the certificate held in the repository
   secrets.
4. Tag: `git tag -a v0.10.0 -m "Docuherence 0.10.0" && git push origin v0.10.0`.
   The release workflow drafts a release from the matching changelog section.
5. Once the release workflow has finished, start the Mac builds workflow and
   the Windows and Linux builds workflow with the tag as both the branch and
   the release, so the builds attach to that release:
   `gh workflow run mac.yml -f ref=v0.10.0 -f release=v0.10.0` and
   `gh workflow run platforms.yml -f ref=v0.10.0 -f release=v0.10.0`.
6. Publish the draft with its notes:
   `gh release edit v0.10.0 --notes-file docs/release-notes/RELEASE-NOTES-0.10.0.md --draft=false --latest`.

To build and sign on a Mac by hand instead, run `npm run pack:mac-arm64` and
`npm run pack:mac-x64`, then `node build/sign-and-notarize.js` on each
application, as the README describes.
