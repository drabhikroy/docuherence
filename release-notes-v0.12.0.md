# Docuherence 0.12.0

This release changes how collaborators see each other's work, and fixes several problems found in a full review of the code.

## Seeing who changed what

- When a colleague's work arrives, the line under the document title says who changed it since you last looked. Press **See what changed** to see each of their versions separately, newest first, under their name.
- Their changes can also arrive marked in the document itself as tracked changes, struck through and underlined under their name, so you can accept or reject each one in your editor. Choose this under **Settings**, **Arriving work**. It is on by default.
- Only the words that changed are marked. A rewritten paragraph appears once with the difference inside it.
- Comments now show up in comparisons with their author and their text, including comments added to a paragraph whose wording did not change.

## Combining

- Conflicts are always written as tracked changes, attributed to each author, and settled with Accept and Reject in your editor. Combining a document again before the last combine was settled now works.
- Work that only moves forward, with nobody else changing the same document, now arrives directly instead of as a separate copy that had to be combined.
- Word comments, footnotes and endnotes now travel with the paragraphs they belong to. Previously a combined file could arrive with comments missing their author and text, and could need repairing to open.

## Layout

- The header is two rows instead of five. Compare now sits on the Versions tab beside Map and List.
- The More menu is grouped by purpose, with Remove set apart at the end.
- A new document starts as a blank page.
- Version numbers now agree between collaborators.

## Fixes

- New documents now open in LibreOffice without a repair prompt.
- Pasting several paragraphs keeps them as separate paragraphs, and Return splits a paragraph at the cursor.
- The page updates when a colleague's work arrives, without switching away and back.
- Bookmarks that span several paragraphs are kept when a document is edited or combined.
- Accepting every tracked change now gives the new version in the correct paragraph order, including when paragraphs were moved.
- A bundle in the shared folder can no longer write files outside the Docuherence workspace.
- Sharing asks for your name before it starts, since two people without names could not see each other's work.
- Saves are labelled with the editor you use, such as Saved in LibreOffice.

## Known limitation

Two collaborators with exactly the same name are treated as one person in the shared folder. Give each person a distinct name until this is addressed.
