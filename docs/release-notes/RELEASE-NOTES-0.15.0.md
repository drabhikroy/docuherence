# Docuherence 0.15.0

This release keeps every document's work firmly in its own place, makes receiving work from collaborators sturdier, and brings the application's runtime up to date.

## Every document keeps to itself

Two documents can share a title, and they often do: a second Report.docx, or a colleague's document named like one of yours. Each document now has a working file all its own, so a save in your editor only ever reaches the document you were working on. The file your editor shows is still named the way it always was.

Documents from an earlier version move to their own files the next time you open them, and anything you had not yet saved comes along. The one exception is documents whose titles match. Docuherence cannot tell which of them unsaved typing in their old shared file belonged to, so it leaves that file where it is rather than guess. To be safe, save any open documents in your editor before you update.

## Receiving work from collaborators

- A shared file that arrives incomplete, for example because a sync service has not finished copying it, now waits until it is whole instead of leaving a document that will not open.
- A large file that is not a Docuherence document, left in the shared folder, is set aside after one look rather than read over and over.
- Very long document and copy names now work everywhere.
- The question asked before you import a document always shows its title and sender as one plain line.

## Under the hood

The application now runs on Electron 43.8.6, and the parts of Electron it never uses are switched off in the built application. The Mac builds are now signed and notarized on GitHub's Mac machines, which checks each one before it is attached to a release.

## Downloads

| Computer | File |
| --- | --- |
| Mac with an M series chip | `Docuherence-Mac-AppleSilicon.zip` |
| Mac with an Intel processor | `Docuherence-Mac-Intel.zip` |
| Windows 10 or 11, 64 bit | `Docuherence-Windows-x64.zip` |
| Linux, 64 bit x86 | `Docuherence-Linux-x64.tar.gz` |

The Mac builds are signed and notarized by Apple and open with a plain double click. The Windows and Linux builds are offered as a courtesy and are not code signed, so each system asks once before opening them. The steps are in the [README](https://github.com/drabhikroy/docuherence#install).
