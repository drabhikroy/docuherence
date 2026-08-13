# Changelog

All notable changes to Docuherence are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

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
- Presence: heartbeat files report who has a document open right now, ageing out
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
