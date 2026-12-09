# Design notes

This document records why the interface looks and behaves the way it does, with the research each choice rests on.

## Who it is for

Docuherence is meant to be usable by someone who has never heard of version control, at any age, without being made to feel slow or being talked down to. Two rules follow from that. Every screen answers the question a person is actually asking (what can I do here, and what should I do next) before anything else. And every word is one a Word user already owns: versions, copies, combine, milestone, bring back. Commits, branches, refs, and merge conflict markers stay inside the engine.

## Two places

The window has two places and never more. **Home** is where a person starts something or finds a document. **An open document** fills the window. Moving between them is one press on the name at the top left, or Escape. Keeping the number of places this small follows the finding that shallow, broad structures are easier to navigate than deep ones (Landauer and Nachbar, 1985), and that people keep their bearings by recognizing where they are rather than remembering how they got there (Nielsen, 1994).

### Home

Home opens warmly, with a band that greets the person by name beside a small picture of two pages flowing into one, which is what Docuherence does, said without words. Most visits are to carry on, so the document worked on last comes next, one press from open. Then come the four ways to start as compact tiles, each with a picture, a title, and one short sentence that stays visible: bring in a Word file, start a blank one, open what someone sent, and practice with Jerry. Bringing in a file is the most common first action, so its tile carries the accent color. Below them, the person's own documents appear as rows under when they last changed (today, yesterday, earlier this week, earlier this month, older), or from A to Z on request. Rows let the eye run down one column of titles, and ordering by time follows the case Lifestreams made for organizing documents by when they were last touched rather than by name or folder (Fertig, Freeman, and Gelernter, 1996). Each row gives the title, how the document begins, and who saved it last; documents that share a title also show the day, and if need be the time, each was added, because a title alone cannot tell them apart. Searching sets the welcome aside and shows only the matches. Practice is never listed among real work. On a first run, before any document exists, Home adds three pictures that explain how the application works.

The top bar keeps to three groups so the eye always knows where to look: the name and a Home button with a house on the left, since a logo alone is not recognized as a way home by everyone; search in the middle; and on the right one row of round buttons of the same size and style, for the shared folder, Help, Settings, and the person's name. The shared folder's state rides on its icon as a dot, filled green when on and hollow when off, so the difference is a shape as well as a color. An open document fills the window on its own, without a list of other documents down the side, because a second list of documents beside the one being read is more to take in than it is worth; Home is one press away.

### An open document

The page sits in the middle, the way Word and Google Docs place it, because the document is what a person came for. One panel beside it holds History, Comments, and People as tabs, so the history is always visible next to the words without taking over. A narrow list of documents runs down the left so moving between documents never means going Home first, and it folds away on narrow windows.

## The next step

Above the page sits one line saying the single most useful thing to do now, with a button that does it. Only one is shown, chosen in order of what would cost the person most to miss: their name if it is not set, then changes waiting for a decision, then a colleague's work waiting to be combined, then work that arrived since they last looked, and otherwise a reminder that every save is kept. This is visibility of system status and recognition over recall (Nielsen, 1994) reduced to one sentence, and it means a person never has to know where a feature lives to be led to it at the right moment.

## Deciding on changes

Disagreements between two people, and a colleague's arriving work, are written into the document as ordinary Word tracked changes, so Word's own Accept and Reject always work. Docuherence also lays them out itself: one card per place, the two readings side by side, as it was and with the change, each under the name of whoever made it. Choices are gathered and saved together as one new version, so picking is free to change until the person is done, and every earlier version stays as it was. Changes that move text or change formatting cannot be decided faithfully outside Word, so they are named and left to Word rather than approximated. On the page itself, tracked changes are drawn the way Word draws them, inserted words underlined and removed words struck through in each person's color.

## Who wrote this

Beside every paragraph, a mark names the person who last changed it. The attribution is the blame view programmers know, worked out over paragraphs: the history is walked back from the newest version, and each paragraph is credited to the version where it last changed. A paragraph that came in through a combine, a settled disagreement, or a paragraph brought back is traced to the version where those exact words first appeared, so the person who wrote them keeps the credit rather than whoever pressed the button.

## History

The history is a list in time order under day headings, each row carrying the author's initials in their own color and the copy's color as a thread down its side. Studies of versioning tools for people who are not software engineers find that branching graphs read as foreign while person and time read at once (Kery, Horvath, and Myers, 2017), so the list comes first. The map of copies, a storyline layout in which each copy is a stream and each combine is two streams meeting (Segel and Heer, 2010; Tanahashi and Ma, 2012), is one toggle away and remembered for those who prefer it. Pressing any version shows what can be done with it in place, rather than on hover, which serves keyboards and trackpads equally.

## Presence

Awareness of others' activity is what makes shared work feel shared (Dourish and Bellotti, 1992). Without a server, Docuherence carries that awareness through the shared folder: half minute heartbeat files announce who has which document open, stale files age out, and the interface says so on the document's row on Home and under its title. The signal is deliberately coarse, person and document rather than cursor position, which is what a folder can honestly carry.

## Ease of use

- **Recognition over recall** (Nielsen, 1994). Every operation is a visible, labeled button; nothing hides behind gestures or shortcuts alone.
- **Progressive disclosure** (Hick, 1952; Nielsen). Four ways to start on Home, three actions on an open document (Edit, Send to someone, More), and everything rarer behind More, grouped by purpose.
- **Error prevention over error messages.** Identical saves are skipped silently, damaged saves are refused with the prior version intact, going back to a version adds a new version rather than destroying any, removed documents wait 30 days in Recently removed with Undo offered at once, and a backup restores only what is missing.
- **Reversible by default** (Shneiderman, 1983). Appearance settings preview the moment they are pressed and Cancel puts them back; choices on the deciding screen can be changed until they are saved.

## Help and Show me

People consult help reluctantly and briefly (Novick and Ward, 2006) and learn software by doing real tasks with short, concrete direction rather than by reading about concepts (Carroll, 1990). Help is therefore organized by task, each guide a few steps, each step one action and what to expect after it. Every guide carries a Show me button that walks through the real controls: the window dims, a circle closes on one part, ringed by a still blue ring with three slow arcs traveling along it, always on the outline so even a wide row of cards stays calm, a pointer glides there and presses it where pressing is the point, and a card says what the part does with Back and Next. If a part belongs to an open document, the most recent document opens first, or the practice plan when the person has none of their own. Under reduced motion everything is simply in place with one still ring.

## Checking that it works

A person who wonders whether the application works should not need a test plan. One button in Help plays out a whole story of two people working together, using the application's own code in a private scratch folder, and compares every outcome with an answer written down in advance. Each of its fourteen steps reads Works or Did not work, a pass is a mark in a circle and a failure a cross in a square, so the verdict does not rest on color. Steps after a failure read Not reached rather than failing on their own, since they build on what came before, which points straight at the first real problem. The second part is a test drive in the real window, because a person learns most by doing (Carroll, 1990) and the one thing code cannot show is how their own editor and their own hands get on with it. Jerry, an invented colleague, shares a practice plan and answers what the person does: he changes the line they changed, so they meet a real disagreement on purpose rather than by accident, and later loses a paragraph so they learn that nothing is ever truly gone. He works at a believable pace and shows as editing beside the title, so what they see is what working with a real colleague looks like. The strip that guides them sits in the flow above the page rather than over it, so it never hides the control it names. Guided, it names the step, says what to do now in a sentence that changes with where the person is, and gives the reason in a quieter line below, and the same calm ring Show me uses sits on the one control to press next, without dimming anything or taking the click. Six dots show the way through, and a finished step says Done for a few seconds, so progress is felt. Exploring alone, the strip keeps to what Jerry says, with a hint one press away; a person can switch between the two at any time. Each step is checked from what was stored, and a route the check cannot judge exactly reads Not tried rather than a guess either way.

## Target sizes and layout

- Controls are at least 44 pixels in their main direction, following the Apple Human Interface Guidelines and Fitts (1954) on movement time to targets. Small controls inside dense lists keep a 36 pixel minimum.
- The page keeps the width its own section properties declare, and the comparison column is capped near 920 pixels, keeping line lengths comfortable for continuous reading.
- Text size can be raised to Larger or Largest in Settings, which enlarges the whole window in proportion, Show me included.

## Color and color vision

- **People and copies** use the palette of Okabe and Ito (2008), constructed to remain distinguishable under deuteranopia, protanopia, and tritanopia, with light theme counterparts solved in Oklch to clear the contrast a meaningful graphic needs on paper.
- **Comparison colors** swap by color vision setting, each pair checked for contrast and separation in both themes; monochromacy separates them by lightness and weight alone.
- **Redundancy coding** (WCAG 2.2, criterion 1.4.1): added words are always underlined and removed words always struck through, milestones are diamonds as well as gold, and every person's mark carries their initials.
- All text meets WCAG 2.2 criterion 1.4.3, contrast of 4.5:1 or better, in both themes and in every color vision setting. The values live in `standards/color.mjs` and the suite checks the stylesheet against them.

## Dark and light

Both themes derive from one set of semantic tokens (paper, surface, ink, faint, line, accent), so every component adapts by construction. In the dark theme the page goes dark too, a step lighter than the desk around it, so long reading does not glare, and native parts such as scroll bars follow the chosen theme through color-scheme. The default follows the system setting (Apple HIG on appearance).

## Motion

Transitions are short and move only opacity or position, and every animation stops under `prefers-reduced-motion` (WCAG 2.2, criterion 2.3.3).

## Typography

Document titles and the page are set in the system serif, marking the person's work as writing; the interface is set in the system sans. Two voices, each with one job.

## References

- Fertig, S., Freeman, E., and Gelernter, D. (1996). Lifestreams: An alternative to the desktop metaphor. In Conference Companion on Human Factors in Computing Systems (CHI 96), 410 to 411. ACM.
- Carroll, J. M. (1990). The Nurnberg Funnel: Designing Minimalist Instruction for Practical Computer Skill. MIT Press.
- Dourish, P., and Bellotti, V. (1992). Awareness and coordination in shared workspaces. CSCW 1992.
- Fitts, P. M. (1954). The information capacity of the human motor system in controlling the amplitude of movement. Journal of Experimental Psychology, 47(6).
- Hick, W. E. (1952). On the rate of gain of information. Quarterly Journal of Experimental Psychology, 4(1).
- Jaccard, P. (1912). The distribution of the flora in the alpine zone. New Phytologist, 11(2).
- Kery, M. B., Horvath, A., and Myers, B. A. (2017). Variolite: supporting exploratory programming by data scientists. CHI 2017.
- Landauer, T. K., and Nachbar, D. W. (1985). Selection from alphabetic and numeric menu trees using a touch screen: breadth, depth, and width. CHI 1985.
- Myers, E. W. (1986). An O(ND) difference algorithm and its variations. Algorithmica, 1(1).
- Nielsen, J. (1994). Ten usability heuristics for user interface design. Nielsen Norman Group.
- Novick, D. G., and Ward, K. (2006). SIGDOC 2006 paper asking why users avoid reading manuals (title paraphrased here to fit house style).
- Okabe, M., and Ito, K. (2008). Color Universal Design (CUD).
- Segel, E., and Heer, J. (2010). Narrative visualization: telling stories with data. IEEE TVCG, 16(6).
- Shneiderman, B. (1983). Direct manipulation: a step beyond programming languages. IEEE Computer, 16(8).
- Tanahashi, Y., and Ma, K.-L. (2012). Design considerations for optimizing storyline visualizations. IEEE TVCG, 18(12).
- Ukkonen, E. (1992). Approximate string matching with q-grams and maximal matches. Theoretical Computer Science, 92(1).
- W3C (2023). Web Content Accessibility Guidelines 2.2.
- Apple (2024). Human Interface Guidelines: Layout, Color, Dark Mode.
