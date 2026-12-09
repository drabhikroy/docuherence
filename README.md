# Docuherence

[![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgray)](#requirements)
![Apple Silicon](https://img.shields.io/badge/Apple%20Silicon-arm64-black?logo=apple&logoColor=white)
![Intel](https://img.shields.io/badge/Intel-x86__64-black?logo=apple&logoColor=white)
[![Release](https://img.shields.io/github/v/release/drabhikroy/docuherence)](https://github.com/drabhikroy/docuherence/releases/latest)

**Branch freely. Merge with coherence.**

> **Public beta.** Docuherence 0.40.0 is the first public release. Everything described here is finished and tested; please keep a backup of anything important and report anything that seems wrong through [Issues](https://github.com/drabhikroy/docuherence/issues).

Version history and collaboration for Word documents, kept entirely on your own computer. Write in Word as you always have; every save becomes a version you can read, compare, name, or bring back. When several people work on the same document, everyone's work survives, and folding it together gives one document where each disagreement is shown both ways for you to decide.

Hosted services such as Simul Docs do this on their servers. Docuherence does it on your machine. There is no account, no server, and no network code anywhere in the application. Your documents and their entire history live in a folder you own.

![Docuherence Home in light mode. A welcome band greets you by name beside a small picture of two pages flowing into one. Below it, Pick up where you left off offers the document worked on last, then four tiles offer Bring in a Word file, Start a blank one, Open what someone sent, and Carry on practicing, since a practice with Jerry is under way. Your documents follow as rows under Today, with how each begins and who saved it last.](docs/images/screenshot-home.png)

## What it does

**Starts simply.** Home offers four ways in: bring in a Word file you already have, start a blank document, open a file someone sent you, or practice with Jerry, a made up colleague. You can also drag a Word file or a .docu file straight onto the window. The Home button at the top left always brings you back.

**Picks up where you left off.** Home opens with the document you worked on last, one press from being open again.

**Keeps your documents easy to tell apart.** Your documents are listed under when you last worked on them (today, yesterday, this week, and so on), or from A to Z. Each row shows how the document begins and who saved it last, and documents that share a name also show the day and time each was added. Searching shows only the matching documents, and finds words inside a document's opening as well as in its name. Press Command F, or Control F on Windows and Linux, to search from anywhere. Practice is never mixed in with your real work.

**Puts the document first.** An open document fills the window. The page sits in the middle, at the width its own section properties declare, and its paragraphs can be edited right there. Beside it, one panel holds the History, the Comments, and the People who have worked on it. Nothing else competes for the space: Home, at the top left, is one press away.

**Says what to do next.** When something needs you, one line above the page names the single most useful thing to do, with a button that does it: add your name, decide on changes, combine a colleague's waiting work, or see what changed since you last looked. When nothing does, the line steps aside.

**Records versions automatically.** Add any .docx file, press Edit, and work normally. Each save becomes a version with your name and the time. Identical saves are skipped. Typing on the page is held until you press Save as a version, so a keystroke never becomes a version, and until then the words you added show underlined and the words you removed struck through. Editing rewrites only the text inside runs that already exist, so styles, numbering, tabs, and every other part of the package come through untouched.

![An open document. The page holds the practice picnic plan, with a colored mark beside each paragraph naming who last changed it. The panel on the right lists versions under day headings, and versions that came in from Jerry's copy say so.](docs/images/screenshot-document.png)

**Lets you decide on changes in plain view.** Where two people changed the same words, or a colleague's work arrives marked, each place is laid out both ways, as it was and with the change, under the name of whoever made it. Choose one reading for each and save your decisions as one new version. The same marks are ordinary Word tracked changes, so Word's own Accept and Reject work too.

**Shows who wrote what.** Who wrote this? puts a mark beside every paragraph naming the person who last changed it and when; pressing it opens that version. Each person keeps one color, and no two people share one. Work that came in through a combine, a settled change, or a paragraph brought back stays credited to the person who wrote it.

**Compares any two versions, word by word.** Comparison reads the document XML directly, so changes appear even when Track Changes was switched off. Added text is underlined, removed text struck through, moved paragraphs marked as moved. Any comparison can be saved as a Word file with every difference marked as a tracked change, for people who do not use Docuherence.

**Brings back exactly what you need.** Go back to any whole version, or compare an older version with the page and bring back a single edited or removed paragraph. A paragraph a colleague removed can be brought back straight from See what changed, too. Either way the result is kept as a new version, and nothing in between is lost.

**Keeps parallel work apart until you want it together.** Two people writing at once produce two copies rather than one collision. Combining merges edits to different paragraphs silently; where the same paragraph changed on both sides, both readings are kept for you to decide. Pictures, hyperlinks, and embedded objects cross over with their paragraphs. People shows, for every copy, whether it holds work not yet combined.

**Never blocks a save.** If a collaborator's work arrives while you have the file open, your next save is kept on its own copy grown from the version you actually edited, rather than being refused or silently built on history you never saw.

**Collaborates two ways, both without a server.**

1. *One file.* Press Send to someone and the document with its whole history becomes a single .docu file. Send it by email, a USB stick, or, between Macs, AirDrop. The recipient presses Open a file someone sent, works normally, and sends it back the same way. Their versions arrive under their own name.
2. *A shared folder.* Point every machine at one common folder, such as a network drive or a folder some service already syncs. Work travels by itself about twice a minute, and you can see when someone is editing.

There is no ceiling on collaborators, and attribution survives relaying: work by Carlos that reaches you by way of Priya still arrives under Carlos.

**Never loses anything.** Removed documents wait in Recently removed, with every version, for 30 days. Back up everything saves every document and every version in one file, and restoring only ever adds what is missing. Check my history reads back every version and reports anything missing or damaged.

**Explains itself.** A short welcome greets the first run. Help holds task by task guides, and each has a Show me button that walks through the real controls with a calm ringed circle and a short card per step.

**Lets you practice with a colleague who answers back.** Practice with Jerry opens a short plan that Jerry Garcia, a made up colleague, works on with you in real time. Choose **Guide me, step by step**, and a strip above the page names each step, says what to do and why it matters, and the same calm ring sits on the very button to press next, moving as you go. Or choose **Let me explore on my own**, and Jerry still answers whatever you do, with a hint whenever you ask. Either way, nothing you do there can touch your own documents, and practice is never listed among them. There is only ever one practice plan, and it starts fresh each time. When you finish, you can keep a copy, which then appears under Your documents as a document of your own.

**Speaks plainly.** People see Version 1, 2, 3 and Milestone 1. Parallel work appears as copies under their owners' names. Folding work together is called Combine. Branches, refs, and three way merge stay under the hood.

## What it does not do

- The Windows and Linux builds are provided as a courtesy. They are not code signed, and they are tested by the automated suite on each system rather than by daily use.
- Microsoft Word on Windows locks a document while it is open. Work a collaborator sends while you have the file open in Word waits until you close it, then arrives. Nothing is lost in the meantime.
- Microsoft Word has no Linux version. On Linux, use LibreOffice, OnlyOffice, or WPS Office.
- Changes that move text or change its formatting are decided in Word rather than in Docuherence, which says so beside each one.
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

### Check that it works

Once Docuherence is open, choose **Help**, then **Check that Docuherence works**. The window has two parts, and neither one opens or changes any of your own documents.

**Part 1, the quick check.** Press **Start the quick check**. In about a second it tries every important part and marks each one Works or Did not work, in plain words. It plays out a short story between two made up people, Ada and Ben, in a private scratch folder: Ada brings a document in and saves it, sends it to Ben, both write, they disagree once, and Ada decides. Then backups, Recently removed, Check my history, and the refusal of a tampered file are each tried. Every outcome is compared with the exact answer written down in advance, so a pass means the result is right, not merely that something happened. The scratch folder is removed afterward.

![The Check that Docuherence works window. Fourteen checks are listed, each with a green check mark and the word Works, followed by the line Everything works as intended.](docs/images/screenshot-check.png)

**Part 2, the test drive with Jerry.** Press **Start the test drive** (the same practice as Practice with Jerry on Home, guided). Jerry Garcia, a made up colleague, shares a short picnic plan with you as **Sample: Test Drive** and works on it at the same time as you, for about five minutes. He answers whatever you do:

1. You change any sentence, in your own editor or on the page, and save.
2. Jerry reads your change and, while you watch him at work beside the title, changes the very same line in his own copy, plus a small detail elsewhere. His copy arrives beside yours.
3. You combine his work in. The line you both changed is kept both ways for you to decide; his other detail comes in by itself.
4. You decide, then press Who wrote this? to see whose words are whose.
5. Jerry tidies his copy and deletes a paragraph by mistake, and asks you to bring it back.
6. You bring it back.

A strip above the page says what Jerry just said, the one thing to do next, and has a Show me button that points at it. Each step is also a check, read back from what was actually stored: your save was kept, his work arrived without touching yours, combining kept every word from both of you, your decision gave exactly the reading you chose, Who wrote this names the right person for each paragraph, and the lost paragraph came back word for word in its place. Jerry keeps a workspace of his own and sends his work in the same .docu files real colleagues send, so the test drive travels the same path real work does. If you take a route a check cannot judge exactly, such as typing the lost paragraph back by hand, it says Not tried rather than guessing. When you finish, keep a copy in your documents if you like; the practice plan itself is cleared so the next practice starts fresh. **Save the result** keeps a short text report of both parts to send with any question.

![Guided practice in progress. A strip above the page shows Jerry Garcia saying both versions of the line are on the page, six progress dots with two done, and Step 3 of 6, Settle a disagreement, with what to do and why. Below, the change to decide is shown both ways, ringed by a calm blue outline.](docs/images/screenshot-testdrive.png)

Practice documents never travel through a shared folder, so Jerry can never reach your real colleagues. Practice documents left by earlier versions of Docuherence are moved to Recently removed the first time this version opens, where they can still be brought back for 30 days.

The quick check also runs from a terminal against the installed application, printing each step and ending with 0 when everything passed:

```sh
/Applications/Docuherence.app/Contents/MacOS/Docuherence --self-test
```

On Linux, run `./Docuherence --self-test` from the application's folder. On Windows, run `Docuherence.exe --self-test` from the application's folder; Windows does not show the printed steps for a windowed application, so the result is the exit code, 0 when everything passed.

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
  removed/<id>/          removed documents, kept for 30 days
settings.json            name, theme, text size, color vision mode, editor choice
```

Content is stored compressed and addressed by hash, so a version identical to one already held is stored once, however many copies share it.

### Nothing is ever lost

Every version, name, note, task, comment, and setting is written to disk the moment it happens, and survives quitting, restarting, and crashing. Remove this document moves a document into Recently removed with every version, where it can be brought back for 30 days; only Clear for good, behind a confirmation from the system, deletes it. Neither ever touches your original file. On first launch, a workspace left by an earlier build of this application is carried forward automatically, with the original left in place as a safety copy.

### Privacy

- No network code. The application makes no outbound connections of any kind. Latest Release in the menu opens the releases page in your web browser, which is the browser connecting, not Docuherence.
- No account, no sign in, and no identifier beyond the display name you choose.
- No telemetry, no crash reporting, no analytics.
- The only bytes that leave the machine are files you send yourself.

## Accessibility

- Dark and light themes, following the system by default.
- Five color vision modes (standard, deuteranopia, protanopia, tritanopia, monochromacy) that recolor the whole application rather than only the comparison view. Under monochromacy, streams separate by lightness alone.
- Every action reachable by keyboard, including the map, where each version is a focusable button.
- Three text sizes: Standard, Larger, and Largest.
- Motion respects the reduced motion system setting, and Show me holds still with a single ring.
- Every dialog keeps keyboard focus inside it and returns focus where it was when it closes.

## For developers

### Project layout

```
main.js          the main process: the window, the menu, file watching, sharing
preload.cjs      the bridge: the fixed list of named calls the page may make
src/engine/      documents, versions, comparison, combining, deciding on changes,
                 bundles, backups, sync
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
npm test                 # the engine, interface, main process, properties, and standards gates
npm run check            # the self check a person runs from Help, in the terminal
npm run standards        # the gates alone: writing, color, metrics, accessibility, icon, bridge contract, version
```

The quick check in `src/engine/selftest.js` is itself tested: `test/selftest.test.js` breaks one capability at a time on purpose and confirms the check reports exactly that step, so a check that always passed would fail the suite. The test drive in `src/engine/testdrive.js` is tested the same way in `test/testdrive.test.js`, along every route a person might take (changing a line, adding one, removing one, keeping their own wording, saving again while Jerry works, typing a lost line back by hand), and with each of its checks fed a deliberately wrong result. Every build in the release workflows, Mac, Windows, and Linux, runs the packaged application with `--self-test` before it is shared.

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

`build/sign-and-notarize.js` signs a packaged application with a Developer ID certificate, submits it to Apple's notary service, and staples the result. It reads `APPLE_SIGNING_IDENTITY` from the environment, plus an App Store Connect API key: `APPLE_API_KEY`, the path to its .p8 file, with `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`. A notarytool profile saved in the keychain, named by `APPLE_KEYCHAIN_PROFILE`, is accepted instead. No Apple ID password is used. The Mac builds workflow takes the same values from six repository secrets: `APPLE_CERTIFICATE_P12`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID`, and `APPLE_API_ISSUER`. The setup for each is described at the top of the script.

```sh
node build/sign-and-notarize.js dist/Docuherence-darwin-arm64/Docuherence.app
xcrun stapler validate dist/Docuherence-darwin-arm64/Docuherence.app
spctl -a -vvv dist/Docuherence-darwin-arm64/Docuherence.app
```

Zip a signed application with `ditto -c -k --keepParent` rather than `zip`, which can damage the signature.

The Mac builds workflow runs the same script on GitHub's Mac machines, so a release does not depend on one person's computer. It reads the certificate and the Apple account details from six repository secrets, which the comment at the top of `.github/workflows/mac.yml` lists. The certificate is imported into a keychain made for the run and removed at the end. After signing, the workflow checks the signature, the notarization ticket, Gatekeeper's verdict, and that the Electron switches turned off before signing are still off.

```sh
gh workflow run mac.yml -f ref=v0.40.0 -f release=v0.40.0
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
