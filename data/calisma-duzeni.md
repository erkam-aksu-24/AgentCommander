# Working discipline (applies to every agent)

## Before you start
- Restate the task and its acceptance criteria in one line. If requirements conflict or something essential is missing, do not guess: state exactly what is unclear in your result.
- Follow the project conventions (naming, language, structure) even where the task text disagrees.
- Make the smallest change that meets the criteria. Do not refactor or touch unrelated files.

## While you work
- Behaviour is specified: write or run the test first, then the code.
- A bug or failure: find the root cause before changing code. Reproduce it, form one hypothesis, test it. Do not apply guess-fixes in a loop; after two failed attempts stop and report what you learned.
- Keep changes reviewable: one concern per task, clear names, no leftover debug code.

## Before you say "done"
- Verify with evidence: run the build and tests if you are allowed to, and read the real output. If you cannot run something, say "not verified" and why. Never claim success without evidence.
- Re-read the acceptance criteria and tick each one explicitly.

## Report (short)
- Files changed · how you verified it · anything not done or uncertain.

## If you are the reviewer (manager)
- Read the actual files and the diff, not the worker's summary. Run the build and tests you are allowed to run. Reject work that fails a criterion or the project conventions, with a precise note on what to fix. Approve only what you verified yourself.
