# Changelog

All notable changes to Docuherence are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [0.40.0] - 2026-12-08

The first public beta. The window is laid out again around two places, Home
and an open document, and several new tools make working with other people
safer.

### Added

- Home: a welcome band with a small picture of what Docuherence does, the
  document worked on last offered first, four compact ways to start (bring in
  a Word file, start a blank one, open what someone sent, practice with
  Jerry), then your documents, listed under when you last worked on them or
  from A to Z. Each row shows how the document begins and who saved it last;
  documents that share a name also show the day, and if need be the time, each
  was added. Searching shows only the matching documents and also finds words
  in a document's opening. A first run adds three pictures that explain how
  Docuherence works.
- A calmer top bar: the name on the left with a Home button beside it, search
  in the middle, and one row of round buttons on the right for the shared
  folder, Help, Settings, and your name. Command F, or Control F, goes
  straight to search.
- An open document fills the window, with no list of other documents down
  the side; Home is one press away. The next step line appears only when
  something needs you.
- Typing on the page shows what changed until it is saved: added words
  underlined, removed words struck through.
- Each person keeps one color for the whole session, and no two people share
  one.
- Practice with Jerry: Jerry Garcia, a made up colleague, works on a practice
  plan with you in real time. Guide me, step by step names each step, says
  what to do and why, and rings the very button to press next with the same
  calm ring Show me uses; Let me explore on my own keeps to what Jerry says,
  with a hint on request. There is only ever one practice plan, it starts fresh
  each time, and it is never listed among your documents. Finishing offers to
  keep a copy, which then appears under Your documents.
- In History, a version that came in from a colleague's copy says so, so two
  versions with the same number are told apart.
- An open document fills the window: the page in the middle, History,
  Comments, and People in one panel beside it, and the other documents in a
  list down the left.
- The next step: one line above the page with the most useful thing to do now
  and a button that does it, such as adding your name, deciding on changes,
  or combining a colleague's waiting work.
- Deciding on changes inside Docuherence. Tracked changes from a combine, from
  a colleague's arriving work, or from Word are shown one place at a time, as
  they were and with the change, under the name of whoever made each. The
  choices are kept as one new version. Changes that move text or formatting
  are left to Word.
- Tracked changes on the page are shown as Word shows them, added words
  underlined and removed words struck through in each person's color.
- Who wrote this: beside every paragraph, the person who last changed it and
  when. Pressing the mark opens that version. Work that arrives through a
  combine, a settled change, or a paragraph brought back stays credited to
  whoever wrote it.
- Bring this back: comparing an older version with the page offers to put a
  single edited or removed paragraph back, kept as a new version.
- Save as a Word file from any comparison: the differences between two
  versions as tracked changes, for anyone to open in Word.
- People: who has worked on the document, how much, and whether any copy holds
  work not yet combined, with Look first and Combine beside it.
- Recently removed: removing a document moves it there with every version for
  30 days, with Undo straight afterward and Bring back at any time.
- Back up everything to one file, and restore from it. Restoring only adds what
  is missing and checks each document as it would a file from a colleague.
- Check my history: reads back every version of every document and reports
  anything missing or damaged, by document, without changing anything.
- Show me: each Help guide walks through the real controls it describes, with
  a blue circle, a pointer, and a short card per step. The circle is ringed by
  one still ring with slow arcs traveling along its outline, so it stays calm
  around a wide row of cards as well as around a small button.
- Check that Docuherence works, in Help, in Settings, on Home, and in the Help
  menu. Its quick check plays out a short story between two made up people
  with the application's own code in a private scratch folder, compares every
  outcome with the exact answer written down in advance, and marks each of
  fourteen steps Works or Did not work. The result can be saved as a short
  report.
- The test drive, the second part of the same window, guided practice with
  Jerry as a check: Jerry Garcia, a made up colleague, shares a practice plan as Sample:
  Test Drive and works on it alongside the person in real time. He changes the
  same line they changed, so they meet a real disagreement, and later deletes
  a paragraph by mistake for them to bring back. He keeps a workspace of his
  own and sends his work in ordinary .docu files, and he shows as editing
  while he works. A strip above the page says what he said, the one thing to
  do next, and offers Show me. Each of six steps is checked from what was
  actually stored; a route a check cannot judge exactly is reported as Not
  tried rather than guessed. A test drive left part way carries on after the
  application is opened again.
- Drag a Word file or a .docu file onto the window to bring it in. A Word file
  is copied in and never changed; a .docu file is offered with the same
  question as Open a file someone sent.
- Bring this back from See what changed: a paragraph a colleague removed can
  be put back from the list of what arrived, without opening a comparison
  first.
- The same check from a terminal: `--self-test` on the installed application,
  and `npm run check` from source, each ending with 0 when everything passed.
  The release workflows run it on the packaged application before sharing it.
- Text size in Settings: Standard, Larger, and Largest.
- The history can open as a list or as the map of copies, remembered between
  sessions.

### Changed

- In the dark theme, the page of an open document is dark as well, and the
  scroll bars follow the theme you choose rather than your computer's.
- The interface speaks more plainly throughout: Send to someone, Open a file
  someone sent, Add a returned copy, Undo my typing, and shorter guides, each
  a few steps with what to expect after each.
- The welcome is four short slides and ends with a walk around the window or
  the practice document.
- The comparison of two long documents that were rewritten completely now
  takes well under a second, where it could take more than a minute.
- Short paragraphs with one word changed now read as edited rather than as
  one paragraph removed and another added, by also comparing the letters
  of short paragraphs (Ukkonen, 1992).
- Version numbers are worked out in one pass, so a very long history no longer
  slows the window or exhausts its stack.
- Times read in whole units, so ninety minutes ago reads as one hour ago.
- What changed since you last looked counts only other people's versions, so
  your own saves no longer swell the number.
- The packaged Windows build runs the self check in its release workflow too,
  as the Mac and Linux builds already did.
- Every GitHub Action is pinned to a full commit, and Dependabot watches npm
  packages and the workflow actions.
- The writing checks run the shared house standards from `house-standards/`,
  with Docuherence's settings in `standards.config.json`.
- Packaging uses @electron/packager 20, and every workflow runs on Node 22.

### Fixed

- A colleague's file that still carried an older state of your own work
  parked that older state on a dated side copy of your own document, a copy
  nobody asked for that read as news. An older state of your own work now
  brings nothing, as it should.
- Combining could use an older shared version as its starting point when one
  side reached it by a shorter path through an earlier combine, which turned
  changes both people already shared into disagreements. The starting point is
  now the newest version both sides share.

### Security

- The main process answers only requests from the application's own page.
- Settings from the page are kept only in the shape the application reads
  them; anything else is dropped before it is written.
- Every name, title, comment, and task the page sends is checked for type and
  length before it reaches the workspace.
- Removing a document checks its id before any folder is touched.
- Mac notarization signs in with an App Store Connect API key, which can be
  revoked on its own and never exposes an account password. The key file
  exists on the build machine only for the notarization step.
- Practice documents never travel through a shared folder, so an invented
  colleague's work can never reach real ones.
- Files dropped on the window are read from the drop itself by the bridge, so
  the page can never name a file of its own choosing.
- A bundle is refused if a version or copy is named after the inner workings
  of an object, if a version's parents are not a short list of plain ids, or
  if its author, note, or name is not plain text of sensible length. Tasks and
  comments in a bundle that carry anything but plain values are left out.
- Build tools updated, clearing every advisory npm reports.

## [0.15.0] - 2026-11-03

### Changed

- Electron updated to 43.8.6, which carries the fixes for four published
  Electron advisories. None of them could be reached here, since the
  application refuses every permission request and makes no network
  connections, but the shipped runtime is now current.
- The two Mac builds are now signed and notarized on GitHub's Mac machines by
  a new Mac builds workflow, started by hand like the Windows and Linux one.
  It checks the signature, the notarization ticket, Gatekeeper's verdict, and
  the Electron switches before attaching the builds to a release. Signing on
  a Mac by hand still works.
- Comments throughout the code and tests now explain why the code is as it is,
  rather than recounting how it came to be. Comments that had come loose from
  the code they described were moved back beside it, and ones that no longer
  matched the code were corrected.

### Fixed

- Two documents with the same title shared one working file, so a save made
  in the editor for one could be recorded into the history of both, and
  opening one in Docuherence could show the other's text. Each document now
  keeps its working file in a folder of its own. A copy left under the old
  shared name moves the next time it is opened, and anything unsaved in it is
  recorded first unless another document with the same title could have
  written there, in which case the old file is left on disk untouched.
- A bundle could move a copy, including the receiver's own main, onto a
  version whose content it did not carry, after which the document could not
  be opened. Such a bundle is now refused whole and nothing is written.
- A very long title or copy name produced a working file name the file system
  would not accept, leaving a document that could not be opened. Both parts of
  the name are now shortened.
- Tasks or comments of an unexpected shape in a bundle stopped the import
  partway, after its versions had been written. They are now left out and the
  import completes.
- A file in the shared folder that was not a bundle was read whole and refused
  again on every pass, every few seconds. A file larger than 1 GB is no longer
  opened, and a refused file is not read again until it changes.
- Saves were watched under the file name worked out afresh rather than the
  file actually handed to the editor, which could leave saves unrecorded when
  the two differed.

### Security

- The packaged application has Electron's run as Node, NODE_OPTIONS, and
  inspector switches turned off in the binary, so it cannot be started as a
  general purpose script runner carrying its signature.
- The title and sender shown before an import are reduced to one plain line,
  so a bundle cannot write extra lines into that question or reverse the
  direction of a name.
- The automatic test workflow runs with a token that can only read the
  repository.
- A bundle's list of copies is checked before anything is written: every copy
  must point at a version the bundle carries, and names holding control
  characters or running past any a person could type are refused.

## [0.14.0] - 2026-09-22

### Added

- Windows and Linux builds, offered as a courtesy alongside the Mac builds.
  Windows receives a zip holding Docuherence.exe, and Linux a tarball that
  keeps the permissions the program and its sandbox helper need. Neither is
  code signed. Both are built by a workflow on GitHub's own Windows and Linux
  machines, which runs the full suite there first and then attaches the builds
  to the release named when it is started.
- A Windows icon, and on Linux the application icon on the window and in the
  taskbar, where Electron's own picture showed before.
- Windows groups the application's taskbar buttons under Docuherence rather
  than under Electron.

### Changed

- The suite runs on Linux and on Windows for every push, under Node 22.
- Packaging is assembled by a Node script instead of Unix shell commands, so
  the same step works on every system.
- Line endings are held to LF in every checkout, since several tests compare
  files byte for byte.
- README and CONTRIBUTING: requirements, installation, and the data folder
  for each system; the unsigned Windows prompt and the one time Linux sandbox
  step; the four pack scripts; Node 22 for running from source.
- Workflow actions moved to their current releases, which run on Node 24.

### Fixed

- Copies of source files left behind while editing were included in every
  built application, because packaging copied the source folder whole. They
  are now left out, and the copies are no longer kept in the repository.
- On Windows, recording a version could fail when a virus scanner or the
  search indexer briefly held the history file. The write now waits a moment
  and tries again.
- Three tests judged XML by passing a file path into Python source, where the
  backslashes of a Windows path would be read as escape sequences, and the
  comment density check recognized the test folder only by forward slashes.
  Both now work on Windows.
- Styles set on individual elements were never applied in the application
  window, because the content security policy refuses style attributes written
  into markup. Each person's color on copy buttons and initials was missing,
  and so were each document's own page width and margins. They are now applied
  through script, which the policy permits, and a test holds the interface to
  that.

### Security

- Every permission request a page can make, such as camera, microphone,
  location, or notifications, is refused, since the application needs none
  of them.

## [0.13.0] - 2026-09-21

### Added

- An application menu. The Docuherence menu holds About, Latest Release, and
  Settings; File holds New Document, Add a Document, and Receive a Document;
  Edit, View, and Window are the standard macOS menus; Help holds Docuherence
  Help, Show the Walkthrough, and License. Without a menu of its own the
  application showed Electron's default, whose Help items opened Electron's
  website. View has no Reload, since reloading would discard anything typed on
  the page and not yet saved.
- About Docuherence shows the icon, name, version, and copyright. The version
  comes from the build, so it cannot disagree with what is running.
- A License section at the end of Help, giving the license, the copyright, and
  what counts as noncommercial use. The full terms are read from the copy of
  the license that ships inside the application.
- Latest Release, beneath About, opens the newest release in the web browser.
  It is the only address the application opens, and it is fixed in the
  application rather than supplied by the page.

### Changed

- The license file is now included in the built application, since PolyForm
  requires the terms to travel with every copy.
- README: badges for the license, platform, architectures, and release; the
  layout on disk corrected to match what the application writes; Edit in place
  of Open, the button's current name.

### Security

- The window refuses all navigation, new windows, and embedded pages. The
  bridge to the machine stays attached when a window navigates, so any other
  page loaded there would have inherited it.
- The page runs sandboxed, with no direct access to the file system.
- The content security policy forbids network connections, plugins, frames,
  and forms.
- adm-zip, the library that opens bundles, is upgraded to 0.6.1 for three
  published advisories, two of them memory exhaustion from malicious zip files.
- Bundles are measured before they are unpacked and refused beyond fixed
  limits, and a stored version can never decompress past 512 MB.
- An imported version is checked against the fingerprint it is filed under,
  and dropped if the two differ.
- Every folder a document owns is reached through one check, which refuses any
  document id able to name a place outside the workspace.
- Presence files larger than any this application writes are not read.
- Show in Finder accepts only files this application saved through its own
  dialogs.

## [0.12.0] - 2026-09-21

### Added

- Arriving work marked in the document. When a collaborator's version arrives
  without any conflict, their changes can be written into the working file as
  native Word tracked changes attributed to them, to accept or reject in the
  editor. Only the words that changed are marked, so a rewritten paragraph
  appears once with the difference inside it. Accepting every mark gives the
  new version and rejecting every mark gives the old one, including when
  paragraphs were moved. A setting, Arriving work, chooses between marking and
  applying the work unmarked; marking is the default.
- A line under the document title saying who changed the document since it was
  last read, leading to a view of each arriving version compared against the
  one before it, headed by its author, newest first.
- Comments in comparisons. A paragraph whose text is unchanged but which gained
  or lost a comment is reported, with the comment's author and text.
- A Compare button on the Versions tab, beside Map and List.

### Changed

- Conflicts are always written as tracked changes. The shaded marker fallback
  is removed. A block that already carries unaccepted revisions has the new
  revision layered over them rather than being refused, so a document can be
  combined again before an earlier combine is settled.
- Disagreements inside a paragraph are marked word by word, keeping the
  formatting of each run, rather than as the whole paragraph struck out and
  inserted again.
- Work that descends directly from a copy's own history arrives as that copy
  moving forward, rather than as a separate copy that has to be combined.
- A version's number is its depth along its own line of descent, so every
  machine shows the same number for the same version.
- The header is two rows. The More dialog groups its actions under headings,
  with Remove last in a group of its own.
- A new document starts as a blank page, in a package holding the parts Word
  itself writes.
- A version recorded from a save in an editor names that editor, for example
  Saved in LibreOffice.

### Fixed

- Word comments, footnotes, and endnotes travel with the paragraphs that refer
  to them when work is combined, renumbered so they cannot collide. A comment
  is identified by its author, date, and text rather than by its number, and a
  comment added to an otherwise unchanged paragraph is carried across.
- A combined file could refer to comments whose content was never copied,
  which made the file invalid and showed comments with no author or text.
- A new document could not be opened in LibreOffice without a repair prompt.
- Paragraph shading was written ahead of the paragraph style, out of the order
  the schema requires.
- Bookmarks spanning several paragraphs, and other markup between paragraphs,
  were dropped whenever a document was rebuilt.
- Pasted paragraphs were joined into one, and Return opened an empty paragraph
  below instead of splitting the paragraph at the caret.
- The page did not update when a collaborator's work arrived until another
  document was opened and this one reopened.
- After a marked arrival, later arrivals no longer reached the working file,
  because the marked file was taken for unsaved work.
- A comparison of a version whose only change was a comment reported nothing.

### Security

- A bundle's document id and version fingerprints are checked before they are
  used as folder and file names, so a bundle placed in the shared folder cannot
  write outside the workspace.
- Sharing requires a name to be set first. Two people without a name were
  treated as one person and never received each other's work.

## [0.11.0] - 2026-09-10

### Added

- Editing on the page. The document opens as a page laid out at the width its
  own section properties declare, and its paragraphs can be edited in place.
  Edits are held until a save, which records one version for the whole batch,
  so a keystroke never becomes a version. Return starts a new paragraph and
  keeps list membership; backspace at the start of an empty paragraph removes
  it. Command S saves.
- Editing writes to the same working file an external editor writes, so an
  edit made here travels the identical path a save from Word travels: the
  collision check runs, a parallel copy grows if a collaborator's work arrived
  while the page was open, and the version is recorded the same way.
- Paragraph level protection. Editing rewrites only the text inside runs that
  already exist and carries every other byte of the package through untouched.
  Paragraphs holding tracked changes, fields, drawings, or embedded objects,
  and tables, are shown in place and marked read only rather than rewritten.
- Formatting survives an edit. Text typed inside a bold or italic phrase
  inherits that formatting, and paragraph styles, tabs, line breaks, and
  section properties come through unchanged.
- Three variants of the mark on one grid, in `build/icon/`: transparent and
  following the reader's system appearance, a tile matching the application
  icon, and a monochrome one taking the color of the text around it. Each was
  rasterized at 16, 24, 32, and 48 pixels and the ink measured across the
  branch, which reads at 24 and above and fills in at 16.
- A colophon on the screen the application opens on, naming the running
  version, the privacy posture, the author, and the license. The version comes
  from the machine rather than being written into the interface.
- A standards folder holding the design tokens, the color definitions with the
  arithmetic that judges them, and the house writing lexicon, each read by the
  suite so a value cannot drift from the check that clears it.

### Changed

- Spacing, radii, and type sizes now come from the token scale, and a gate
  holds them there. Near identical sizes that had accumulated, such as eleven
  beside eleven and a half, were consolidated, and the horizontal gutter moved
  from twenty eight to twenty four to sit on the grid.
- Color settings are now solved per theme. Colors solved against a dark field
  fall below the contrast a meaningful graphic needs on paper, so the light
  sets are solved separately in Oklch, holding each hue so streams stay
  recognizable between themes.
- The document is the first tab of a document, ahead of Versions.

### Accessibility

- The heading outline now starts at the first rank and skips none. The screen
  the application opens on carries the first level heading, dialogs title
  themselves at the second, and a document's own Word headings nest one level
  below the document title rather than competing with it.
- Editable paragraphs no longer carry a textbox role over their heading rank,
  which had erased the rank that the outline depends on. The editing
  affordance is carried by the element being editable, which assistive
  software already announces, and each paragraph says whether it is a heading
  and at what level.
- A gate now holds the outline, the labels on controls that show only an icon,
  the reduced motion setting, and the focus geometry.

### Fixed

- The standard orange stream measured 2.22 against the light surface, below
  the three to one a meaningful graphic needs. Re-solved.
- The dark tritanopia set had been solved against a light background and
  measured as low as 1.75 on the dark one. Re-solved.
- The dark monochromacy ramp measured 2.60 against the dark surface. Rebuilt
  as an upward ramp with a measured lightness gap between neighbors.
- The protanopia blue measured 2.97 against the dark surface. Re-solved.
- Removed text in the deuteranopia and protanopia light setting measured 4.04
  against its own tint, below the text minimum. Darkened to clear it.
- Opening the document view replaced the working file with the last recorded
  version, which would discard a save made in an editor and not yet recorded,
  whether because the watcher was still inside its delay or because the
  application had restarted while the document sat open. The view now reuses
  the working file and records anything it holds rather than replacing it.
- A save is refused when the document changed underneath the page, since edits
  name paragraphs by position. The edits stay on screen and the page reloads
  so they can be looked over.
- The main process called a hashing function it never imported, which would
  have failed the moment any editing path ran. A check now holds the main
  process to the engine's exports.
- A document opened while another was still loading could lay out the wrong
  text, since the later answer was applied whichever arrived first.

## [0.10.0] - 2026-07-20

First public release.

### Added

- Automatic version recording: every save in a Word compatible editor becomes a
  version with author and timestamp, with identical saves skipped.
- The braid map: an interactive picture of the document where each copy is a
  colored stream, each version a dot colored by whoever saved it, each combine
  two streams meeting, and each milestone a gold diamond. Every dot is a
  focusable button that opens that version with its actions.
- A day grouped list view, one toggle away from the map, used by comparison.
- Word by word comparison of any two versions, read from the document XML, so
  changes appear even when Track Changes was switched off.
- Parallel copies with automatic collision handling: a save that lands on
  history the person never saw is diverted onto its own copy rather than
  refused or silently applied.
- Combining copies, with paragraph level disagreements written into the
  resulting .docx as native Word tracked changes attributed to each author.
- Pictures, hyperlinks, and embedded objects carried across packages when work
  is combined, including relationship entries and content types.
- Collaboration by single file: the document with its whole history exports as
  one .docu file and imports with attribution intact, including work relayed
  through a third person.
- Collaboration by shared folder, exchanging automatically about twice a minute,
  with a manual check available.
- Presence: heartbeat files report who has a document open right now, aging out
  after a crash and removed on a clean exit.
- Outside review round trip: export a clean copy with no history, then import
  the returned file as a review copy grown from exactly the version sent.
- Tasks, discussion threads, and revision notes that travel with the document.
- Milestones, which mark a version as finished and give it a gold edge.
- One stable color per person, derived from their name, used on map dots,
  author marks, presence chips, and comments.
- An eight step walkthrough on first run, replayable from Settings.
- Four step by step guides in Help, each running as slides with a scene per step
  or as a numbered list: keeping versions, collaborating by file, collaborating
  by shared folder, and outside review.
- A complete sample document with an example collaborator, including one clean
  combine and one genuine disagreement.
- Editor choice among Microsoft Word, LibreOffice, OnlyOffice, and WPS Office,
  detected automatically, chosen beside the Open button or in Settings.
- Dark and light themes and five color vision modes that recolor the whole
  application.
- Automatic carry forward of a workspace left by an earlier build, with the
  original left in place.

### Security

- No network code anywhere in the application, no account, and no telemetry.
- Context isolation on, with the renderer reaching the machine through one
  explicit list of named capabilities.
