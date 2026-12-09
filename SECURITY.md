# Security

## What Docuherence is exposed to

Docuherence opens files that other people wrote. A bundle received as a
single file, a bundle that arrives in a shared folder, a presence file
from a collaborator, and a reviewer's returned copy all come from outside
this machine. The shared folder matters most: the automatic pull imports
every bundle it finds there without anyone being asked, so anyone able to
write to that folder can put a file in front of the application.

The renderer shows document text, author names, comments, and copy names
that arrived in those files. Each of them is data written by someone else.

## What the code does about it

The renderer runs sandboxed, with context isolation on and Node
integration off, and reaches the machine only through the fixed list of
named calls in preload.cjs. The Content Security Policy forbids network
connections, plugins, frames, and forms. Navigation away from the bundled
page, new windows, and embedded pages are refused outright, and every
permission request, such as camera, microphone, location, or
notifications, is refused, since the application needs none of them. The
main process answers a call only when it comes from the application's own
page, checks that every name, title, comment, and task it is given is plain
text of sensible length, and keeps only the settings fields it reads, each
in the shape it reads them. The one web address the application opens, its releases page, is fixed in the
application and handed to the system browser. Show in Finder accepts only
files the application saved through its own dialogs.

A bundle is checked before anything in it is trusted. Its document id,
version ids, and version fingerprints are refused unless they are plain
names, a version or copy named after the inner workings of an object is
refused, and every author, note, and name must be plain text of sensible
length. Tasks and comments carrying anything but plain values are left out.
The plain names mean a bundle
cannot choose where on this machine its files land, and every folder a
document owns is reached through one check that applies the same rule. The
sizes in a bundle are read before it is unpacked, and a bundle larger than
any real document is refused unread; a stored version can never
decompress past 512 MB. Each imported version is checked against the
fingerprint it is filed under and dropped if the two differ. A bundle that
lists a version without carrying its content, or names a copy that points
at no version it holds, is refused whole before anything is written, so a
copy can never be moved onto a version nobody can open. Import only ever
adds to history: it never removes or rewrites a version the receiver
already holds. A file in the shared folder larger than 1 GB is not opened,
and a file that was opened and refused is left alone until it changes.
Presence files larger than any the application writes are not read.

The self check works only in a scratch folder it creates in the system's
temporary folder and removes afterward, and never opens the person's own
workspace. The test drive works in the person's workspace, but only on a
practice document it creates, marked as practice so it never travels through
a shared folder. Jerry's own workspace sits in a folder of its own beside the
documents and is removed when the test drive ends. Every file he sends is a
real .docu file and passes through the same checks as one from a colleague.

Files dropped on the window are read by the bridge from the drop itself. The
browser gives a place on disk only for real files, so the page cannot name a
file of its own choosing; it only hears how the drop went. Word files are
copied in and never changed, a .docu file is offered with the same question
as Open a file someone sent, and at most twenty files are taken from one
drop.

A backup is a zip of ordinary document files. Restoring reads only entries
with plain names in its documents folder, refuses any entry larger than a
document file may be, and imports each through the same checks as a file
from a collaborator, so a backup can do nothing a document file could not.
Restoring only adds to history. Removing a document moves it to Recently
removed after its id has been checked, and only Clear for good, confirmed
in a dialog drawn by the operating system, deletes anything.

Everything shown on the page from those files is escaped, quotation marks
included. Editors are launched with their arguments passed directly, never
through a shell, so a document title cannot run a command, and working
file names are reduced to plain characters. The title and sender shown
before an import are reduced to one plain line, so a bundle cannot write
extra lines into that question or reverse the direction of a name. The
application contains no network code and sends no telemetry.

The packaged application has Electron's run as Node, NODE_OPTIONS, and
inspector switches turned off in the binary itself, so it cannot be started
as a general purpose script runner carrying its signature and the access a
person has granted it.

## Reporting a problem

Open a private security advisory through the repository, or contact the
maintainer directly through the address on the GitHub profile. Please
include the version, what you did, and what you saw. If the report
involves a document, send a copy with its content replaced where it is
sensitive; reproducing a problem rarely needs the real text.

## Scope

In scope: anything that lets a file received from someone else write
outside the workspace, run code, exhaust memory, or remove or alter
history the receiver already holds; anything that lets the page reach the
file system or the network outside the calls in preload.cjs; and anything
that bypasses the Content Security Policy.

Out of scope: problems in the editors Docuherence opens documents with,
problems in whatever service carries the shared folder, and anything that
requires an attacker to already be running code on the same machine.

Attribution is not authentication. A version's author is the name that
person set in their own copy of the application, and nothing verifies it,
so the history records who a version says it is from, not proof of who
wrote it.
