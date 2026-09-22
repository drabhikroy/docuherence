<img src="build/icon/mark-transparent.svg" width="44" alt="">

# Docuherence

[![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-macOS-lightgrey)](#install)
![Apple Silicon](https://img.shields.io/badge/Apple%20Silicon-arm64-black?logo=apple&logoColor=white)
![Intel](https://img.shields.io/badge/Intel-x86__64-black?logo=apple&logoColor=white)
[![Release](https://img.shields.io/github/v/release/drabhikroy/docuherence)](https://github.com/drabhikroy/docuherence/releases/latest)

**Branch freely. Merge with coherence.**

Version history and collaboration for Word documents, kept entirely on your own Mac. Write in Word as you always have; every save becomes a version you can read, compare, name, or bring back. When two people work on the same document, both sets of work survive, and folding them together produces one document with the disagreements marked as ordinary tracked changes.

Hosted services such as Simul Docs do this on their servers. Docuherence does it on your machine. There is no account, no server, and no network code anywhere in the application. Your documents and their entire history live in a folder you own.

![The Docuherence home screen, showing the document list and the three step start](docs/screenshot-home.png)

## Why this exists

Word has Track Changes, and Track Changes is a poor memory. It records what someone marked, not what actually happened, and it says nothing at all about the save from last Tuesday that quietly replaced a paragraph. The usual workaround is a folder of files named `report_final_v3_JG_edits.docx`, which is a version control system operated by hand and by hope.

Version control solved this problem decades ago, but the tools that solved it were built for programmers and read that way. The premise here is that the machinery can be borrowed without the vocabulary: a person should see versions, copies, and milestones, and should never meet a commit, a ref, or a merge conflict marker.

## What it does

**Edits on the page.** The document opens as a page, at the width its own section properties declare, and its paragraphs can be edited right there. Edits are held until a save, which records one version for the whole batch, so a keystroke never becomes a version. Editing rewrites only the text inside runs that already exist: paragraph styles, tabs, line breaks, section properties, and every other part of the package come through untouched, and text typed inside a bold phrase comes out bold. Paragraphs holding tracked changes, fields, drawings, or embedded objects, and tables, are shown in place and marked read only rather than rewritten, since those belong to Word.

**Records versions automatically.** Add any .docx file, press Edit, and work normally. Each save becomes a version with your name and the time. Identical saves are skipped. Nothing needs to be saved into the application, ever.

**Shows the document as a picture.** The default view is a map: each copy of the document is a colored stream flowing through time, each version a dot colored by the person who saved it, each combine two streams meeting, each milestone a gold diamond. Every dot is a button that opens that version with its actions. A plain list sits one toggle away.

![The braid map, showing Main and a collaborator's copy as two streams over six days](docs/screenshot-map.png)

**Compares any two versions, word by word.** Comparison reads the document XML directly, so changes appear even when Track Changes was switched off. Added text is underlined, removed text struck through, moved paragraphs marked as moved.

**Keeps parallel work apart until you want it together.** Two people writing at once produce two copies rather than one collision. Combining them merges edits to different paragraphs silently; where the same paragraph changed on both sides, the resulting .docx carries both readings as native Word tracked changes attributed to each author, settled with Word's own Accept and Reject buttons. Pictures, hyperlinks, and embedded objects cross over with their paragraphs.

**Never blocks a save.** If a collaborator's work arrives while you have the file open, your next save is diverted onto its own copy grown from the version you actually edited, rather than being refused or silently built on history you never saw.

**Collaborates two ways, both without a server.**

1. *One file.* Press Share and the document with its whole history becomes a single .docu file. Send it by AirDrop, email, or a USB stick. The recipient presses Receive a document, works normally, and sends it back the same way. Their versions arrive under their own name.
2. *A shared folder.* Point every machine at one common folder, such as a network drive or a folder some service already syncs. Copies travel by themselves about twice a minute.

There is no ceiling on collaborators, and attribution survives relaying: work by Carlos that reaches you by way of Priya still arrives under Carlos.

**Shows who is working right now.** With a shared folder set, small heartbeat files carry presence. While someone has a document open, everyone else sees that they are editing it, beside the document and in its header. Heartbeats age out if a machine crashes and are removed on a clean exit.

**Handles outside reviewers.** Send any version out as a clean Word file with no history attached. When the marked up copy comes back, one click imports it as a review copy grown from exactly the version that was sent, so the comparison shows precisely what the reviewer touched.

**Explains itself.** A walkthrough greets the first run. Help holds four step by step guides, each running as slides with a small animated scene per step, or as a numbered list. A complete sample document, including an example collaborator with real disagreements to settle, lets every feature be tried before any real document is at stake.

**Speaks plainly.** People see Version 1, 2, 3 and Milestone 1. Parallel work appears as copies under their owners' names. Folding work together is called Combine. Branches, refs, and three way merge stay under the hood.

## Install

Download the zip matching your Mac, unzip it, and open Docuherence like any other application.

- `Docuherence-Mac-AppleSilicon.zip` for Macs with M series chips
- `Docuherence-Mac-Intel.zip` for older Intel Macs

The application is signed with a Developer ID certificate and notarized by Apple, so it opens with a plain double click and no security warning.

### From source

Requires Node.js 20 or later.

```sh
npm install
npm test                 # the engine, interface, main process, and standards gates
npm run standards        # the gates alone: writing, color, metrics, accessibility, icon, bridge contract, version
npm start                # run the application
npm run pack:mac-arm64   # or pack:mac-x64, to build a distributable
```

## Editors

Any Word compatible editor that saves .docx in place works, and installed ones are detected automatically: Microsoft Word, LibreOffice, OnlyOffice, and WPS Office. Choose one under the arrow beside Edit, or in Settings. Apple Pages is deliberately excluded because it converts documents to its own format rather than saving the .docx back, which would break automatic versioning.

## Where things live

Everything sits under `~/Library/Application Support/Docuherence`:

```
workspace/
  workspace.json         your name and the collaboration folder
  repos/<id>/            one folder per document
    meta.json            title, collection, archive state
    commits.json         every version: author, time, message, parents
    refs.json            the latest version of each copy
    extras.json          tasks and discussion threads
    objects/             content, addressed by hash and stored once
  working/               the files your editor opens, one per copy
settings.json            name, theme, color vision mode, editor choice
```

Content is stored compressed and addressed by hash, so a version identical to one already held is stored once, however many copies share it.

## Nothing is ever lost

Every version, name, note, task, comment, and setting is written to disk the moment it happens, and survives quitting, restarting, and crashing. A document leaves only through Remove this document, behind a confirmation, and even that removes only what Docuherence recorded, never your original file. On first launch, a workspace left by an earlier build of this application is carried forward automatically, with the original left in place as a safety copy.

## Privacy

- No network code. The application makes no outbound connections of any kind. Latest Release in the menu opens the releases page in your web browser, which is the browser connecting, not Docuherence.
- No account, no sign in, and no identifier beyond the display name you choose.
- No telemetry, no crash reporting, no analytics.
- The only bytes that leave the machine are files you send yourself.

## Accessibility

- Dark and light themes, following the system by default.
- Five color vision modes (standard, deuteranopia, protanopia, tritanopia, monochromacy) that recolor the whole application rather than only the comparison view. Under monochromacy, streams separate by lightness alone.
- Every action reachable by keyboard, including the map, where each version is a focusable button.
- Motion respects the reduced motion system setting.

## Known limits

- macOS only for now. The engine is plain Node with a single dependency and nothing platform bound, so Windows and Linux are a packaging exercise rather than a rewrite.
- Comparison operates on paragraphs. A change to a single word inside a paragraph is shown word by word, but the unit of merge is the paragraph.
- Two collaborators with exactly the same name are treated as one person in a shared folder. Give each person a distinct name.
- Presence is coarse by design: it reports that a person has a document open, not where their cursor sits. A shared folder can honestly carry no more than that.

## Standards

`standards/` holds the values the interface is built from and the arithmetic that judges them, so a number cannot drift from the check that cleared it.

- `tokens.mjs` is the spacing grid, type scale, radii, target size, and motion.
- `color.mjs` declares every color in both themes and all five color vision settings, along with the contrast and Oklab separation functions the audit runs. The suite checks the values against the stylesheet as well, since an audit that grades colors the interface does not paint reports a pass that means nothing.
- `tokens.mjs` values are held in place by a metrics gate that names the file and line of any spacing, radius, or type size chosen off the scale.
- `lexicon.mjs` is the house writing standard as data: the word list, the contraction and dash patterns, and the comment density floor.

## The mark

`build/icon/` holds three variants of the mark, all on one 48 by 48 grid so
they can be swapped without moving: a transparent one that follows the
reader's system appearance, a tile that matches the application icon, and a
monochrome one that takes the color of the text around it. Each was
rasterized at 16, 24, 32, and 48 pixels and the ink measured across the
branch. It reads at 24 and above; at 16 the branch fills in, so the mark
belongs in a README row or a menu bar rather than a favicon.

## Documentation

- [DESIGN.md](DESIGN.md) explains the interface decisions and the research behind them.
- [CHANGELOG.md](CHANGELOG.md) records what changed in each release.
- [CONTRIBUTING.md](CONTRIBUTING.md) covers the conventions this project holds itself to.

## License

PolyForm Noncommercial License 1.0.0. Free to use, modify, and share for any noncommercial purpose. See [LICENSE](LICENSE).
