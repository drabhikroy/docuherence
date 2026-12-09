# How Docuherence compares, combines, and credits

Everything Docuherence tells a person about their document rests on a few methods: finding what changed between two versions, combining two lines of work, deciding tracked changes, and crediting each paragraph to its writer. This page states what each method does, what it promises, and how the promise is checked. Every promise below is tested on every change, by hand picked cases and by randomized tests that run thousands of generated documents (`test/properties.test.js`, `test/features.test.js`).

## Finding what changed

**Method.** A document is read as its sequence of top level blocks: paragraphs, tables, and content controls. Each block is reduced to its text plus a fingerprint of any pictures or embedded objects it holds, so a replaced picture registers as a change even when the words around it do not. Two versions are compared with the O(ND) difference algorithm of Myers (1986), which finds a shortest list of insertions and deletions turning one sequence into the other.

**Promises, all tested.**

- The list of changes rebuilds both versions exactly.
- No shorter list exists: the paragraphs kept in common are as many as the longest common subsequence allows, checked against the textbook table method on thousands of random pairs.
- Above 3,000 edits the search stops and the two versions are reported as one replacement, so a completely rewritten document cannot exhaust memory. Comparing two rewritten documents of 4,000 paragraphs each finishes in well under a second.

**Pairing edits.** A deletion and an insertion near each other are shown as one edited paragraph when they are similar enough. Similarity is the Jaccard index over the set of words, ignoring case and punctuation (Jaccard, 1912). For paragraphs under eight words, the Jaccard index over pairs of letters is also taken and the higher of the two counts, which is the q-gram similarity of Ukkonen (1992) with q equal to 2; without it, changing one word of a two word paragraph would read as unrelated text. Pairs above 0.35 nearby, or above 0.5 anywhere in the document, are shown as one edited paragraph, the second also marked as moved. These thresholds are judgments about what a reader recognizes as the same paragraph rather than statistical estimates, and they are stated here so they can be argued with. Within an edited paragraph, words are compared with the same Myers algorithm.

## Combining two lines of work

**Method.** Three way merging with the semantics of GNU diff3 (formally described by Khanna, Kunal, and Pierce, 2007). The base is the newest version both lines share and that no other shared version descends from. Each side's changes are found against the base; changes to regions only one side touched are taken as they are; regions both sides changed identically are taken once; regions both sides changed differently are kept with both readings as a disagreement.

**Promises, all tested.**

- Combining with a side that changed nothing gives the other side exactly, with no disagreement.
- Combining a side with itself gives that side.
- Which side is combined into which never changes how many disagreements are found.
- When there is no disagreement, nothing either person added is lost, nothing either person removed comes back, and every paragraph both kept is kept.
- The base is the newest shared version however the paths through earlier combines run, and when two equally good bases exist, as after two people each combined the other's work, the newer is used whichever side asks.

**Writing a disagreement.** Each disagreement is written as Word tracked changes, word by word where both readings are plain paragraphs and as whole paragraphs where they hold pictures, fields, or notes. Accepting every mark gives the incoming reading and rejecting every mark gives the receiving one.

## Marking arriving work

When a colleague's work arrives and marking is on, the document is rewritten as the version before it plus their changes, marked as tracked changes. Paragraphs that kept their order are marked in place; paragraphs that moved are shown removed at the old place and inserted at the new one, chosen as the longest run of paragraphs whose order is unchanged (a longest increasing subsequence, found by patience sorting).

**Promise, tested on hundreds of random edits including moves.** Accepting every mark gives the newer version, and rejecting every mark gives the older one.

## Deciding tracked changes in Docuherence

Accepting keeps inserted text and drops removed text; rejecting does the opposite; a paragraph whose own mark was inserted disappears when rejected, and one whose mark was removed disappears when accepted. Neighboring paragraphs with changes are decided together. Markup whose effect cannot be reproduced exactly outside Word (moved text, tracked formatting, a removed paragraph mark with words still in front of it) is named and left to Word.

**Promise, tested on hundreds of random edits.** Deciding every change here gives the same text Word gives: accepting all yields the newer version and rejecting all yields the older.

## Crediting each paragraph

**Method.** The blame method familiar from programming tools, over paragraphs. Starting from the newest version, each version is compared with the version or versions before it. A paragraph unchanged in the version before is handed back to it; one that changed was written in this version. At a combine, a paragraph is handed back along whichever line holds it unchanged. A paragraph that is new to a version but stands word for word in an earlier version reachable from it, as after settling a disagreement in a colleague's favor or bringing a paragraph back, is traced to the newest such version. At most 400 versions are walked; anything older is credited to the oldest version reached and marked as possibly earlier.

**Promises, all tested.** Each paragraph is credited to whoever last changed it; work that came in through a combine stays with its writer; a settled disagreement and a paragraph brought back stay with their writer.

## Numbering versions

A version's number is its depth along its own line of saves, following the first parent of each combine, so every machine shows the same number for the same version whatever else it holds. Numbers are worked out in one pass over the history.

## Checking the history

Every version's content is stored compressed under the SHA-256 fingerprint of what it holds. Check my history reads every version back, unpacks it, recomputes the fingerprint, and confirms the earlier versions each one names and the version each copy points at are all present. Anything missing or damaged is reported by document and never repaired silently.

## The self check

Check that Docuherence works, in Help, runs the methods above in order on a small story between two people and compares each outcome with an answer fixed in advance. It is tested itself: `test/selftest.test.js` breaks one capability at a time and confirms the check fails at exactly that step, so a check that always passed could not survive the suite.

## The test drive

The test drive's checks are worked out differently from the methods they check, so that a fault in one cannot hide itself in the other.

- **Where Jerry answers.** The first run of paragraphs the person changed is found by a longest common subsequence of the two paragraph lists, written separately from the comparison in `diff.js`. Jerry changes the first paragraph of that run, or adds a line at the same place if the person only added, which three way merging must treat as a disagreement. His second change goes to a paragraph at least one untouched paragraph away from every change of theirs, so a correct combine must take it in by itself.
- **Combining.** A correct combine must keep every word either person wrote. Deciding every change one way must give back every paragraph the person wrote; deciding the other way, every paragraph Jerry wrote; and a paragraph neither of them touched must be in both. When the person did not save again while Jerry worked, the result of keeping their own reading is also known exactly in advance and must match word for word.
- **Deciding.** The decided version must equal one of the results of applying every combination of choices to the combined version, with nothing left waiting.
- **Who wrote this.** Each paragraph is credited to the earliest version, among those leading to the newest, that held exactly that paragraph, and Who wrote this must agree for every paragraph.
- **Bringing back.** The lost paragraph must appear once, after the paragraph it used to follow, and removing it again must give back exactly the version before it returned.

Each check is tested with a deliberately wrong result in `test/testdrive.test.js`, and the whole drive is played along every route a person might take.

## References

- Jaccard, P. (1912). The distribution of the flora in the alpine zone. New Phytologist, 11(2), 37 to 50.
- Khanna, S., Kunal, K., and Pierce, B. C. (2007). A formal investigation of diff3. Foundations of Software Technology and Theoretical Computer Science, LNCS 4855, 485 to 496.
- Myers, E. W. (1986). An O(ND) difference algorithm and its variations. Algorithmica, 1(1), 251 to 266.
- Ukkonen, E. (1992). Approximate string matching with q-grams and maximal matches. Theoretical Computer Science, 92(1), 191 to 211.
