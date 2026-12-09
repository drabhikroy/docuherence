# Docuherence

[![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgray)](#what-you-need)
![Apple Silicon](https://img.shields.io/badge/Apple%20Silicon-arm64-black?logo=apple&logoColor=white)
![Intel](https://img.shields.io/badge/Intel-x86__64-black?logo=apple&logoColor=white)
[![Release](https://img.shields.io/github/v/release/drabhikroy/docuherence)](https://github.com/drabhikroy/docuherence/releases/latest)

**Every version of your Word documents, and everyone's work on them, kept safe on your own computer.**

> **Public beta.** This is the first public release of Docuherence. Everything described here works and has been tested. As with any new program, please keep a backup of anything important, and if something seems wrong, let me know through [Issues](https://github.com/drabhikroy/docuherence/issues).

## What is Docuherence?

You keep writing in Word, just as you do now. Each time you save, Docuherence quietly keeps that version, with your name and the time. You can look back at any of them, see exactly what changed, and bring back anything you lost.

When other people work on the same document, Docuherence keeps everyone's work. Their changes come back to you beside yours, and where two people changed the same sentence, you see both and choose. Nothing anyone writes is thrown away.

Everything stays on your computer. There is no account to make, nothing is sent to a server, and Docuherence never connects to the internet.

![Docuherence Home in dark mode. A welcome band greets you by name beside a small picture of two pages flowing into one. Below it, Pick up where you left off offers the document worked on last, then four tiles offer Bring in a Word file, Start a blank one, Open what someone sent, and Carry on practicing. Your documents follow, grouped under Today, each showing how it begins and who saved it last.](docs/images/screenshot-home.png)

## What you can do with it

**Get started in one click.** Home offers four ways to begin: bring in a Word file you already have, start a blank document, open a file someone sent you, or practice with Jerry. You can also drag a Word file onto the window. The Home button at the top left always brings you back.

**Find your documents quickly.** The document you worked on last waits at the top of Home. The rest are grouped by when you last worked on them, and each one shows its first few words, so two documents with the same name are easy to tell apart. To search, type in the box at the top, or press Command F (Control F on Windows and Linux).

**Keep every version without thinking about it.** Press Edit to open a document in Word and work as usual. Every save becomes a new version. You can also type straight onto the page in Docuherence and press Save as a version. Until you save, the words you added are underlined and the words you removed are crossed out, so you can see what you changed.

![An open document in dark mode. The page shows a grant proposal with a small colored badge beside each paragraph naming who last changed it. The panel on the right lists the versions, newest first, each with the name of the person who saved it.](docs/images/screenshot-document.png)

**See what changed.** Pick any two versions, and Docuherence shows the differences word by word: new words underlined, removed words crossed out. This works even if Track Changes was turned off in Word. You can also save the comparison as a Word file, to share with someone who does not use Docuherence.

**Bring back what you lost.** Go back to any earlier version, or bring back just one paragraph. Either way, the result is saved as a new version, so nothing in between is lost.

**See who wrote what.** Press Who wrote this?, and a small colored badge appears beside every paragraph, showing who last changed it and when. Each person has their own color.

**Work with other people without losing anyone's work.** If two people write at the same time, each person's work is kept separately until you combine it. Changes to different paragraphs come together on their own. Where two people changed the same paragraph, you see both versions side by side, each with its writer's name, and choose the one to keep. These are the same tracked changes Word uses, so you can also accept or reject them in Word.

**Know what to do next.** When something needs your attention, such as a colleague's work waiting to be combined, one line above the page tells you, with a button that does it.

**Share in whichever way suits you.**

1. *Send one file.* Press Send to someone, and Docuherence makes a single file holding the document and its whole history. Email it, put it on a USB stick, or AirDrop it. The other person opens it with Open what someone sent, works on it, and sends it back the same way.
2. *Use a shared folder.* Point everyone's Docuherence at the same folder, such as a network drive or a folder that Dropbox, OneDrive, or Google Drive already keeps in step. Work then travels on its own about twice a minute, and you can see when someone has the document open.

Any number of people can work together, and everyone's work stays under their own name, even when it reaches you by way of someone else.

**Never lose anything.** If you remove a document, it waits in Recently removed for 30 days, with every version. Back up everything saves all your documents and their versions in one file. Check my history reads back every version and tells you if anything is missing or damaged. The Word file you started from is never changed.

**Learn as you go.** Help has a short guide for each task, and every guide has a Show me button that points to the real buttons on screen, one step at a time.

**Practice with a colleague who answers back.** Practice with Jerry gives you a short picnic plan that Jerry Garcia, a made up colleague, works on with you in real time. Choose Guide me, step by step, and Docuherence tells you what to do at each step and why, and circles the button to press next. Or choose Let me explore on my own, and Jerry still responds to whatever you do, with a hint whenever you ask. Practice never touches your own documents and always starts fresh. When you finish, you can keep a copy, and it will appear with your documents.

**Uses plain words.** You see Version 1, Version 2, and so on. Work done at the same time shows up as a copy under the person's name, and bringing it together is called Combine. All the technical machinery stays out of sight.

## Good to know

- The Windows and Linux versions are offered as a courtesy. They are not signed the way the Mac version is, and they are tested automatically rather than in daily use.
- On Windows, Word locks a document while it is open. Work someone sends you during that time waits until you close it, then arrives. Nothing is lost.
- There is no Word for Linux. On Linux, use LibreOffice, OnlyOffice, or WPS Office.
- Changes that only move text or change its formatting are decided in Word rather than in Docuherence. Docuherence tells you when that is the case.
- Docuherence compares documents paragraph by paragraph. Small changes inside a paragraph are still shown word by word.
- Give everyone a different name. Two people with exactly the same name look like one person in a shared folder.
- Docuherence can show that someone has a document open, but not where they are typing.

## What you need

- **Mac:** macOS 13 Ventura or later, on Apple Silicon or Intel.
- **Windows:** Windows 10 or 11, 64 bit.
- **Linux:** a recent 64 bit desktop version of Linux on an Intel or AMD processor.
- A program that edits Word files and saves them as .docx: Microsoft Word, LibreOffice, OnlyOffice, or WPS Office. Docuherence finds the ones you have, and you can pick a different one with the arrow beside Edit, or in Settings. Apple Pages will not work, because it saves documents in its own format instead of as .docx.

## Install

Download the file for your computer from the [releases page](https://github.com/drabhikroy/docuherence/releases/latest).

| Computer | File |
| --- | --- |
| Mac with an M series chip | `Docuherence-Mac-AppleSilicon.zip` |
| Mac with an Intel processor | `Docuherence-Mac-Intel.zip` |
| Windows | `Docuherence-Windows-x64.zip` |
| Linux | `Docuherence-Linux-x64.tar.gz` |

### Mac

Unzip the file and open Docuherence as you would any other app. Apple has checked it, so it opens with a double click and no warning.

### Windows

1. Right click the zip file and choose Extract All.
2. Open the folder that appears and double click `Docuherence.exe`.
3. The first time, Windows shows a blue box titled "Windows protected your PC," because the app is not signed by Microsoft. Choose More info, then Run anyway. You will not see this again.

### Linux

1. Open a terminal in the folder where the download is.
2. Unpack it and move into the new folder.
3. Give the app's security helper the permission it needs. Some versions of Linux, including Ubuntu 24.04, will not start the app without this. You only need to do it once.
4. Start the app.

```sh
tar -xzf Docuherence-Linux-x64.tar.gz
cd Docuherence-linux-x64
sudo chown root chrome-sandbox
sudo chmod 4755 chrome-sandbox
./Docuherence
```

### Check that it works

Open Docuherence, choose **Help**, then **Check that Docuherence works**. There are two parts, and neither one opens or changes your own documents.

**Part 1, the quick check, takes about a second.** Press **Start the quick check**. Docuherence tries out each of its main features with two made up people, Ada and Ben, in a private scratch folder that is deleted afterward. Each result is compared with the exact answer it should give, then marked Works or Did not work.

![The Check that Docuherence works window in dark mode. Fourteen checks are listed, each with a green check mark and the word Works, followed by the line Everything works as intended.](docs/images/screenshot-check.png)

**Part 2, a test drive with Jerry, takes about five minutes.** Press **Start the test drive**. It is the same as Practice with Jerry, with the guide turned on. You will:

1. Change any sentence, in Word or on the page, and save it.
2. Watch Jerry read your change and, in his own copy, change the very same line, plus a small detail somewhere else.
3. Combine his work into yours. The line you both changed is kept both ways for you to decide, and his other detail comes in on its own.
4. Pick the version of that line you prefer, then press Who wrote this? to see whose words are whose.
5. Find that Jerry has deleted a paragraph by mistake while tidying up.
6. Bring the paragraph back.

Behind the scenes, each step is also checked against what Docuherence actually saved. If you do a step another way, such as typing the lost paragraph back yourself, that check says Not tried rather than guessing. **Save the result** keeps a short report you can send with any question.

![Guided practice in dark mode. A strip above the page shows Jerry Garcia's latest message, six progress dots with two done, and Step 3 of 6, Settle a disagreement, with what to do and why. Below, the line you both changed is shown both ways, circled by a calm blue outline.](docs/images/screenshot-testdrive.png)

Practice documents never travel through a shared folder, so Jerry can never reach your real colleagues. If you used an earlier version of Docuherence, its old practice documents are moved to Recently removed the first time this version opens.

**From the Terminal.** If you are comfortable with the Terminal, the quick check can run there too. It prints each step and finishes with 0 when everything works.

```sh
/Applications/Docuherence.app/Contents/MacOS/Docuherence --self-test
```

On Linux, run `./Docuherence --self-test` from the app's folder. On Windows, run `Docuherence.exe --self-test` from the app's folder. Windows does not print the steps for an app like this one, so look at the exit code instead, which is 0 when everything works.

## Where your work is kept

Everything Docuherence keeps is in one folder:

- **Mac:** `~/Library/Application Support/Docuherence`
- **Windows:** `%APPDATA%\Docuherence`
- **Linux:** `~/.config/Docuherence`

The Word files you bring in stay where they are and are never changed. Docuherence works on its own copy.

### Nothing is ever lost

Every version, name, note, task, comment, and setting is saved the moment it happens, so it survives quitting, restarting, and even a crash. Removing a document moves it to Recently removed, with every version, where you can bring it back for 30 days. Only Clear for good deletes it, and your computer asks you to confirm first.

### Privacy

- Docuherence never connects to the internet. Latest Release in the menu opens the releases page in your web browser, which is your browser connecting, not Docuherence.
- There is no account and no sign in. The only thing that identifies you is the name you choose.
- Nothing is tracked, measured, or reported back.
- Nothing leaves your computer unless you send it yourself.

## Accessibility

- Dark and light themes, matching your computer by default.
- Five color modes for different kinds of color vision (standard, deuteranopia, protanopia, tritanopia, and grayscale), which recolor the whole app. In grayscale, people are told apart by lightness as well as by name.
- Everything can be done with the keyboard alone.
- Three text sizes: Standard, Larger, and Largest.
- If your computer is set to reduce motion, Docuherence keeps still, and Show me uses a single still ring.
- Windows that pop up keep the keyboard inside them, and put it back where it was when they close.

## For developers

### How documents are stored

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

Content is stored compressed and addressed by hash, so a version identical to one already held is stored once, however many copies share it. Editing on the page rewrites only the text inside runs that already exist, so styles, numbering, tabs, and every other part of the package come through untouched. Comparison reads the document XML directly, which is why changes appear even when Track Changes was off. On first launch, a workspace left by an earlier build is carried forward, with the original left in place as a safety copy.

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
