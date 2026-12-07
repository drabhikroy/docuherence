# Docuherence

[![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgray)](#requirements)
![Apple Silicon](https://img.shields.io/badge/Apple%20Silicon-arm64-black?logo=apple&logoColor=white)
![Intel](https://img.shields.io/badge/Intel-x86__64-black?logo=apple&logoColor=white)
[![Release](https://img.shields.io/github/v/release/drabhikroy/docuherence)](https://github.com/drabhikroy/docuherence/releases/latest)

**Branch freely. Merge with coherence.**

Version history and collaboration for Word documents, kept entirely on your own computer. Write in Word as you always have; every save becomes a version you can read, compare, name, or bring back. When two people work on the same document, both sets of work survive, and folding them together produces one document with the disagreements marked as ordinary tracked changes.

Hosted services such as Simul Docs do this on their servers. Docuherence does it on your machine. There is no account, no server, and no network code anywhere in the application. Your documents and their entire history live in a folder you own.

![The Docuherence home screen in dark mode. Two documents are listed in the sidebar, and the main area offers Add a document and Explore a sample document above a line giving the version, the privacy posture, and the license.](docs/images/screenshot-home.png)

## What it does

**Edits on the page.** The document opens as a page, at the width its own section properties declare, and its paragraphs can be edited right there. Edits are held until a save, which records one version for the whole batch, so a keystroke never becomes a version. Editing rewrites only the text inside runs that already exist: paragraph styles, tabs, line breaks, section properties, and every other part of the package come through untouched, and text typed inside a bold phrase comes out bold. Paragraphs holding tracked changes, fields, drawings, or embedded objects, and tables, are shown in place and marked read only rather than rewritten, since those belong to Word.

**Records versions automatically.** Add any .docx file, press Edit, and work normally. Each save becomes a version with your name and the time. Identical saves are skipped. Nothing needs to be saved into the application, ever.

**Shows the document as a picture.** The default view is a map: each copy of the document is a colored stream flowing through time, each version a dot colored by the person who saved it, each combine two streams meeting, each milestone a gold diamond. Every dot is a button that opens that version with its actions. A plain list sits one toggle away.

![The braid map for the sample document. Main runs as one stream of versions from July 11 to July 16, with a gold diamond marking a milestone, and Jerry Garcia's copy branches off below it after the milestone.](docs/images/screenshot-map.png)

**Compares any two versions, word by word.** Comparison reads the document XML directly, so changes appear even when Track Changes was switched off. Added text is underlined, removed text struck through, moved paragraphs marked as moved.

**Keeps parallel work apart until you want it together.** Two people writing at once produce two copies rather than one collision. Combining them merges edits to different paragraphs silently; where the same paragraph changed on both sides, the resulting .docx carries both readings as native Word tracked changes attributed to each author, settled with Word's own Accept and Reject buttons. Pictures, hyperlinks, and embedded objects cross over with their paragraphs.

**Never blocks a save.** If a collaborator's work arrives while you have the file open, your next save is diverted onto its own copy grown from the version you actually edited, rather than being refused or silently built on history you never saw.

**Collaborates two ways, both without a server.**

1. *One file.* Press Share and the document with its whole history becomes a single .docu file. Send it by email, a USB stick, or, between Macs, AirDrop. The recipient presses Receive a document, works normally, and sends it back the same way. Their versions arrive under their own name.
2. *A shared folder.* Point every machine at one common folder, such as a network drive or a folder some service already syncs. Copies travel by themselves about twice a minute.

There is no ceiling on collaborators, and attribution survives relaying: work by Carlos that reaches you by way of Priya still arrives under Carlos.

**Shows who is working right now.** With a shared folder set, small heartbeat files carry presence. While someone has a document open, everyone else sees that they are editing it, beside the document and in its header. Heartbeats age out if a machine crashes and are removed on a clean exit.

**Handles outside reviewers.** Send any version out as a clean Word file with no history attached. When the marked up copy comes back, one click imports it as a review copy grown from exactly the version that was sent, so the comparison shows precisely what the reviewer touched.

**Explains itself.** A walkthrough greets the first run. Help holds four step by step guides, each running as slides with a small animated scene per step, or as a numbered list. A complete sample document, including an example collaborator with real disagreements to settle, lets every feature be tried before any real document is at stake.

**Speaks plainly.** People see Version 1, 2, 3 and Milestone 1. Parallel work appears as copies under their owners' names. Folding work together is called Combine. Branches, refs, and three way merge stay under the hood.

## What it does not do

- The Windows and Linux builds are provided as a courtesy. They are not code signed, and they are tested by the automated suite on each system rather than by daily use.
- Microsoft Word on Windows locks a document while it is open. Work a collaborator sends while you have the file open in Word waits until you close it, then arrives. Nothing is lost in the meantime.
- Microsoft Word has no Linux version. On Linux, use LibreOffice, OnlyOffice, or WPS Office.
- Comparison operates on paragraphs. A change to a single word inside a paragraph is shown word by word, but the unit of merge is the paragraph.
- Two collaborators with exactly the same name are treated as one person in a shared folder. Give each person a distinct name.
- Presence is coarse by design: it reports that a person has a document open, not where their cursor sits. A shared folder can honestly carry no more than that.

## Requirements

- **Mac:** macOS 13 Ventura or later, with Apple Silicon or an Intel processor.
- **Windows:** Windows 10 or 11, 64 bit.
- **Linux:** a current 64 bit desktop distribution on an x86 processor.
- On every system, a Word compatible editor that saves .docx in place.

### Editors

Any Word compatible editor that saves .docx in place works, and installed ones are detected automatically: Microsoft Word, LibreOffice, OnlyOffice, and WPS Office. Choose one under the arrow beside Edit, or in Settings. Apple Pages is deliberately excluded because it converts documents to its own format rather than saving the .docx back, which would break automatic versioning.

## Install

Download the file for your computer from the [releases page](https://github.com/drabhikroy/docuherence/releases/latest).

| Computer | File |
| --- | --- |
| Mac with an M series chip | `Docuherence-Mac-AppleSilicon.zip` |
| Mac with an Intel processor | `Docuherence-Mac-Intel.zip` |
| Windows | `Docuherence-Windows-x64.zip` |
| Linux | `Docuherence-Linux-x64.tar.gz` |

### Mac

Unzip the file and open Docuherence like any other application. It is signed with a Developer ID certificate and notarized by Apple, so it opens with a plain double click and no security warning.

### Windows

1. Right click the zip and choose Extract All.
2. Open the extracted folder and double click `Docuherence.exe`.
3. Windows shows a blue box titled "Windows protected your PC," because the application is not code signed. Choose More info, then Run anyway. This happens only the first time.

### Linux

1. Open a terminal in the folder holding the download.
2. Unpack it and move into the new folder.
3. Give the Chromium sandbox helper the ownership it needs. Some distributions, Ubuntu 24.04 among them, refuse to start the application without this. It is needed once.
4. Start the application.

```sh
tar -xzf Docuherence-Linux-x64.tar.gz
cd Docuherence-linux-x64
sudo chown root chrome-sandbox
sudo chmod 4755 chrome-sandbox
./Docuherence
```

## Your data

Everything sits in one folder, whose place depends on the system:

- **Mac:** `~/Library/Application Support/Docuherence`
- **Windows:** `%APPDATA%\Docuherence`
- **Linux:** `~/.config/Docuherence`

Inside it:

```
workspace/
  workspace.json         your name and the collaboration folder
  repos/<id>/            one folder per document
    meta.json            title, collection, archive state
    commits.json         every version: author, time, message, parents
    refs.json            the latest version of each copy
    extras.json          tasks and discussion threads
    objects/             content, addressed by hash and stored once
  working/<id>/          the file your editor opens for each document
settings.json            name, theme, color vision mode, editor choice
```

Content is stored compressed and addressed by hash, so a version identical to one already held is stored once, however many copies share it.

### Nothing is ever lost

Every version, name, note, task, comment, and setting is written to disk the moment it happens, and survives quitting, restarting, and crashing. A document leaves only through Remove this document, behind a confirmation, and even that removes only what Docuherence recorded, never your original file. On first launch, a workspace left by an earlier build of this application is carried forward automatically, with the original left in place as a safety copy.

### Privacy

- No network code. The application makes no outbound connections of any kind. Latest Release in the menu opens the releases page in your web browser, which is the browser connecting, not Docuherence.
- No account, no sign in, and no identifier beyond the display name you choose.
- No telemetry, no crash reporting, no analytics.
- The only bytes that leave the machine are files you send yourself.

## Accessibility

- Dark and light themes, following the system by default.
- Five color vision modes (standard, deuteranopia, protanopia, tritanopia, monochromacy) that recolor the whole application rather than only the comparison view. Under monochromacy, streams separate by lightness alone.
- Every action reachable by keyboard, including the map, where each version is a focusable button.
- Motion respects the reduced motion system setting.

## For developers

### Project layout

```
main.js          the main process: the window, the menu, file watching, sharing
preload.cjs      the bridge: the fixed list of named calls the page may make
src/engine/      documents, versions, comparison, combining, bundles, sync
src/ui/          the page: markup, script, and styles
standards/       design tokens, color definitions, and the writing lexicon
test/            engine, interface, standards, and main process tests
build/           the icon, the packaging manifest, and the signing script
docs/            screenshots and release notes
```

### Dependencies

One runtime dependency, adm-zip, reads and writes the zip containers that Word documents and Docuherence bundles are made of. Electron provides the application shell. Development alone uses electron-packager for packaging, @electron/fuses to switch off the parts of Electron the application never uses, @electron/osx-sign and @electron/notarize for signing, and jsdom for the interface tests.

### Running from source

Requires Node.js 22 or later.

```sh
npm install
npm start
```

### Tests and standards gates

```sh
npm test                 # the engine, interface, main process, and standards gates
npm run standards        # the gates alone: writing, color, metrics, accessibility, icon, bridge contract, version
```

`standards/` holds the values the interface is built from and the arithmetic that judges them, so a number cannot drift from the check that cleared it.

- `tokens.mjs` is the spacing grid, type scale, radii, target size, and motion.
- `color.mjs` declares every color in both themes and all five color vision settings, along with the contrast and Oklab separation functions the audit runs. The suite checks the values against the stylesheet as well, since an audit that grades colors the interface does not paint reports a pass that means nothing.
- `tokens.mjs` values are held in place by a metrics gate that names the file and line of any spacing, radius, or type size chosen off the scale.
- The house writing standard lives in `house-standards/`, the copy every app carries, with this project's settings in `standards.config.json`. The comment density floor is in `test/writing.test.js`.

### Building distributable packages

```sh
npm run pack:mac-arm64   # Apple Silicon
npm run pack:mac-x64     # Intel
npm run pack:win-x64     # Windows
npm run pack:linux-x64   # Linux
```

Each writes an unsigned application into `dist/`, with Electron's run as Node, NODE_OPTIONS, and inspector switches turned off in the binary, since each would let anything able to start the program run code of its own under the application's signature. Build each on the system it is for. The released builds are made on GitHub's own machines: the Mac builds workflow signs and notarizes the two Mac applications, and the Windows and Linux builds workflow makes the other two. Each runs the full suite on its own system first. Started with only a branch, a workflow keeps its builds on the workflow run for trying; given a release tag as well, it attaches them to that release. Packaging copies the code, the license, and the one runtime dependency into `build/app/` first, so nothing else from the working folder reaches a build.

### Code signing and verification

`build/sign-and-notarize.js` signs a packaged application with a Developer ID certificate, submits it to Apple's notary service, and staples the result. It reads `APPLE_SIGNING_IDENTITY` from the environment, plus either `APPLE_KEYCHAIN_PROFILE`, the name of a notarytool profile saved in the keychain, or `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`. The setup for each is described at the top of the script.

```sh
node build/sign-and-notarize.js dist/Docuherence-darwin-arm64/Docuherence.app
xcrun stapler validate dist/Docuherence-darwin-arm64/Docuherence.app
spctl -a -vvv dist/Docuherence-darwin-arm64/Docuherence.app
```

Zip a signed application with `ditto -c -k --keepParent` rather than `zip`, which can damage the signature.

The Mac builds workflow runs the same script on GitHub's Mac machines, so a release does not depend on one person's computer. It reads the certificate and the Apple account details from six repository secrets, which the comment at the top of `.github/workflows/mac.yml` lists. The certificate is imported into a keychain made for the run and removed at the end. After signing, the workflow checks the signature, the notarization ticket, Gatekeeper's verdict, and that the Electron switches turned off before signing are still off.

```sh
gh workflow run mac.yml -f ref=v0.15.0 -f release=v0.15.0
```

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers the conventions this project holds itself to, and [DESIGN.md](DESIGN.md) explains the interface decisions and the research behind them. Security reports are covered in [SECURITY.md](SECURITY.md), and conduct in [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Releases

Builds of each version are on the [releases page](https://github.com/drabhikroy/docuherence/releases/latest). [CHANGELOG.md](CHANGELOG.md) records what changed in each release, and the public notes for each version are in `docs/release-notes/`.

## Citing

If this software supports published work, please cite it.

GitHub reads [CITATION.cff](CITATION.cff) and provides a formatted
citation from the repository sidebar.

## Credits and background

### Why this exists

Word has Track Changes, and Track Changes is a poor memory. It records what someone marked, not what actually happened, and it says nothing at all about the save from last Tuesday that quietly replaced a paragraph. The usual workaround is a folder of files named `report_final_v3_JG_edits.docx`, which is a version control system operated by hand and by hope.

Version control solved this problem decades ago, but the tools that solved it were built for programmers and read that way. The premise here is that the machinery can be borrowed without the vocabulary: a person should see versions, copies, and milestones, and should never meet a commit, a ref, or a merge conflict marker.

### The mark

`build/icon/` holds three variants of the mark, all on one 48 by 48 grid so
they can be swapped without moving: a transparent one that follows the
reader's system appearance, a tile that matches the application icon, and a
monochrome one that takes the color of the text around it. Each was
rasterized at 16, 24, 32, and 48 pixels and the ink measured across the
branch. It reads at 24 and above; at 16 the branch fills in, so the mark
belongs in a README row or a menu bar rather than a favicon.

## License

[PolyForm Noncommercial License 1.0.0](LICENSE). The full text is also at
<https://polyformproject.org/licenses/noncommercial/1.0.0>.

Personal use, personal study, hobby projects, teaching, academic research, and
use by charitable, educational, nonprofit, public research, public health, and
government organizations are permitted. Commercial use is not permitted without
a separate license.

Required notice: Copyright 2026 Abhik Roy.
