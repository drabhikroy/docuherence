# Design notes

This document records why the interface looks and behaves the way it does, with the research each choice rests on.

## The braid map

The document's default view is a storyline: each copy a colored stream, versions as dots, combines as streams meeting, milestones as gold diamonds. Storyline layouts are the narrative visualization literature's answer for showing parallel actors over time to general audiences (Segel and Heer, 2010, on narrative visualization; Tanahashi and Ma, 2012, on storyline layout), and the metro map metaphor behind them has repeatedly proven legible to people with no technical background. Every dot is a focusable button; choosing one opens that version's card, with its actions, beneath the map, so the picture is the interface rather than an illustration beside it. Encoding is split deliberately: streams answer which copy, dot fills answer which person (a stable hash of the name keeps each collaborator's color identical everywhere, with no registry to sync), and combined versions keep their saver's single color, with the tooltip naming whose work flowed in, because blended colors are noise where a sentence is signal. The list stays one toggle away for people who prefer reading to tracing, and comparison happens there.

## Presence

Awareness of others' activity is what makes shared workspaces feel shared (Dourish and Bellotti, 1992). Without a server, Docuherence carries that awareness through the collaboration folder: half minute heartbeat files announce who has which document open, stale files age out, and the interface shows a pulsing "is editing now" beside the document and in its header. The signal is deliberately coarse (person and document, not cursor position), which is what the folder can honestly carry.

## The timeline

Version history for non specialists has converged, across products and research, on a time ordered list rather than a graph: Google Docs and Figma both present versions as a single chronological feed grouped by day, and studies of versioning tools for people who are not software engineers (for example Kery and colleagues' CHI 2017 work on lightweight local versioning) find that branching graphs read as foreign while person and time read immediately. Docuherence follows that finding. All copies interleave into one feed under day headers; each row carries the author's initials in the copy's thread color, so person, stream, and time arrive in one glance. Milestones take a gold edge. A row of chips filters by copy when more than one exists. Clicking a row discloses its actions in place, which replaces hover revealed buttons: progressive disclosure keeps the resting view calm, and click revealed actions serve keyboards and trackpads equally (WCAG 2.2, and Nielsen on aesthetic minimalism).

## Guiding idea

A docuherence is a manuscript whose earlier writing remains beneath the current layer. The interface treats versions the same way: the **strata timeline** presents versions as stacked layers, newest on top with a deckle edge, each carrying a colored branch thread down its left side. Published milestones take a gilded edge and a square knot. The metaphor does real work: people who have never used version control read "layers of a document" immediately, where "commits on a DAG" would demand instruction.

## Ease of use

- **Recognition over recall** (Nielsen, 1994, usability heuristics). Every operation is a visible, labeled button; nothing hides behind gestures or shortcuts alone. The one abbreviation on screen is the version label itself.
- **Progressive disclosure** (Hick, 1952, on choice reaction time; Nielsen on complexity). The first screen offers exactly three actions. Branching, merging, and sharing appear only after a document exists, and destructive actions sit one level down behind More, then behind a confirmation.
- **Visibility of system status** (Nielsen). Saves in Word surface as toasts within a second; the sync indicator states plainly whether a collaboration folder is active; merge results state the conflict count in words.
- **Error prevention over error messages.** Identical saves are skipped silently, corrupt saves are refused with the prior version intact, restores create rather than destroy, and bundle import previews the sender and version count before anything changes.
- **Match to the person's vocabulary.** The interface says versions, milestones, copies, combine, and restore, the words a Word user already owns (Word itself says Compare and Combine). It never says commit, branch, merge, checkout, HEAD, or repository; those remain engine terms. Version labels present as Version 1, 2, 3 and Milestone 1, with the semantic labels kept under the hood.

## Target sizes and layout

- Interactive controls have a minimum hit target of 44 px following the Apple Human Interface Guidelines, consistent with Fitts (1954) on movement time to targets: larger, closer targets are acquired faster and with fewer errors.
- The timeline column is capped near 760 px, keeping line lengths in the range long associated with comfortable reading of continuous text.

## Color and color vision

- **Branch lanes** use the palette of Okabe and Ito (2008, "Color Universal Design"), constructed to remain mutually distinguishable under deuteranopia, protanopia, and tritanopia.
- **Comparison colors** swap by display mode. Default mode uses green for additions and red-brown for removals; deutan and protan modes switch to a blue and orange pair; tritan mode switches to a green and vermilion pair; the monochromacy mode abandons hue entirely and separates the pair by lightness and weight, with branch threads moving to a lightness ramp. Each pair was checked for contrast in both themes.
- **Live preview** in Settings applies appearance and color vision choices the moment they are clicked, beside a sample line of added and removed text, so the effect of a mode is visible before committing to it. Cancel restores the saved state (direct manipulation with reversible actions, per Shneiderman).
- **Redundancy coding** (WCAG 2.2, criterion 1.4.1 Use of Color): color is never the only channel. Additions are underlined, removals struck through, moved paragraphs labeled in words, and published milestones marked by shape (a square knot) as well as color.
- All text meets WCAG 2.2 criterion 1.4.3, contrast of 4.5:1 or better, in light and dark themes and in every color vision mode.

## Dark and light modes

Both themes derive from one set of semantic tokens (paper, surface, ink, faint, line, accent), so every component adapts by construction rather than by exception. The default follows the system setting, honoring the person's stated preference (Apple HIG on appearance).

## Motion

Transitions are 120 to 180 ms, opacity and scale only, and collapse to nothing under `prefers-reduced-motion` (WCAG 2.2, criterion 2.3.3).

## Typography

Document titles set in the system serif (New York) mark the person's work as writing; interface chrome sets in the system sans (SF Pro); version labels set in the system mono so that v0.0.9 and v0.0.10 line up and scan. Three voices, each with one job.

## First run

A six step walkthrough greets the first launch: one animated vignette and one sentence per step, dots for orientation, and Skip always available. The vignettes are built from themed elements rather than recorded video, so they follow light and dark modes, stay crisp at every size, and fall still under reduced motion. The final step offers a fully working sample document, following the finding that people learn software by doing real tasks rather than reading about them (Carroll, 1990, on minimalist instruction): the sample carries versions, a milestone, tasks, a discussion, and a collaborator branch that merges with one genuine conflict, so every feature can be exercised alone with nothing at stake.

## Help

Following the finding that people consult help reluctantly and briefly (Novick and Ward, 2006, a SIGDOC study of manual avoidance), the interface is designed so help is rarely needed: labels are verbs, empty states teach the first steps, and dialogs explain consequences in a sentence before asking anything. The help panel that remains is one click away, leads with the privacy statement, and is organized by task rather than by feature.

## References

- Carroll, J. M. (1990). The Nurnberg Funnel: Designing Minimalist Instruction for Practical Computer Skill. MIT Press.
- Dourish, P., and Bellotti, V. (1992). Awareness and coordination in shared workspaces. CSCW 1992.
- Fitts, P. M. (1954). The information capacity of the human motor system in controlling the amplitude of movement. Journal of Experimental Psychology, 47(6).
- Hick, W. E. (1952). On the rate of gain of information. Quarterly Journal of Experimental Psychology, 4(1).
- Kery, M. B., Horvath, A., and Myers, B. A. (2017). Variolite: supporting exploratory programming by data scientists. CHI 2017.
- Nielsen, J. (1994). Ten usability heuristics for user interface design. Nielsen Norman Group.
- Novick, D. G., and Ward, K. (2006). SIGDOC 2006 paper asking why users avoid reading manuals (title paraphrased here to fit house style).
- Okabe, M., and Ito, K. (2008). Color Universal Design (CUD).
- Segel, E., and Heer, J. (2010). Narrative visualization: telling stories with data. IEEE TVCG, 16(6).
- Shneiderman, B. (1983). Direct manipulation: a step beyond programming languages. IEEE Computer, 16(8).
- Tanahashi, Y., and Ma, K.-L. (2012). Design considerations for optimizing storyline visualizations. IEEE TVCG, 18(12).
- W3C (2023). Web Content Accessibility Guidelines 2.2.
- Apple (2024). Human Interface Guidelines: Layout, Color, Dark Mode.
