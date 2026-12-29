# CAD Practice Exam

Interactive ServiceNow CAD (Certified Application Developer) practice exam with 219 real-style questions.

## 🎯 Features

- **219 questions** from SecExams CAD dump
- **Two modes**: Practice (instant feedback) and Exam (scored at end)
- **Question types**: Single-answer (172) and multi-answer (47)
- **Filtering**: Include/exclude question types, shuffle questions and options
- **Repeated misses** become a practice set after two wrong answers to the same question.
  A correct answer removes it, while a skip leaves the count alone. Only completed attempts
  since this feature became available count. The browser stores question IDs and counts locally.
- **Tracking**: Session resume, attempt history, score tracking via localStorage
- **Keyboard shortcuts**: A–J select options. Left and Right navigate. Shift+F flags any
  question. F alone also flags when there is no F option. Enter on a button activates it.
  Otherwise Enter advances to the next question. Use Tab to reach Overview, Finish and Review.
  On the last question, the next-question shortcut focuses Finish. Press Enter or Space on Finish to submit.
- **Dark/Light theme** toggle

## ℹ️ About

This is a practice exam for the **ServiceNow Certified Application Developer (CAD)** certification. Questions cover core application development topics:

- Forms & Fields — Form Designer, field types, layouts
- Business Rules — Conditions, actions, execution order
- Client Scripts — onChange, onLoad, onSubmit, g_form API
- Server Scripts — GlideRecord, GlideAjax, gs APIs
- Update Sets & Source Control — Change capture, import/export
- Integrations — REST APIs, SOAP, webhooks
- Application Scope — Namespace, security, cross-app communication
- Flow Designer — Visual workflows, triggers, subflows
- Service Portal — Widgets, configuration, theming

**Topic accuracy.** Results show correct answers and attempts for each topic,
starting with the lowest accuracy. A multi-answer question counts once and
requires the exact set. Skips are excluded. A dash means nothing was attempted.
The quiz uses a matching `topic` label when available. Otherwise it estimates
one from terms in the question text alone. Multiple matches appear under
**Mixed topics** and questions with no match under **Unclassified**. These
groups are study aids and do not affect scoring.

**Study tips:** Practice mode gives instant feedback for learning. Exam mode simulates the real test with timed scoring. Multi-answer questions require *all* correct answers marked. Use keyboard shortcuts (A–J, →/←, Shift+F) for faster navigation.

## Scoring

The practice target is 70% of answered questions. Skipped items are shown separately.
The result shows the number of correct answers needed for this attempt.
If you skip every question, choose **Answer skipped questions** to try again.
The app compares the exact fraction with the target before rounding. For example, 16 of 23
displays as 69.5% and stays below the target. Previous saved scores remain as recorded.
A score just below the 55% review threshold stays below it. A result of 218 out of 219
shows 99.5%, and a single correct answer out of 408 shows 0.2%.

## Moving through the question overview

Use **Go to question** to jump to a number in this quiz, including a
question outside the current filter. Numbers follow the shuffled order.
Press Enter or choose **Go** to open the question. Escape leaves your
position and answers unchanged.

Tab into the question numbers once. Use arrows to move between visible
questions and Home or End to reach the first or last match. Press Enter to
open a question or Escape to close the overview. Moving focus leaves the
current question and its answers unchanged. With letter shortcuts enabled,
Shift+F changes the flag of the focused number.

## Keyboard layout

The default **Letter shortcuts** setting uses typed letters. Choose **Physical keys**
to use A–J and Shift+F at their US keyboard positions on another layout.
If your browser cannot identify key positions, typed letters still work.
Choose **Off** to reserve letters for assistive tools. The arrows, Enter,
Escape and button controls still work. This preference stays on this device
when you transfer a quiz.

## Using more than one tab

The browser keeps one resumable quiz. If another tab changes or finishes it,
the older tab stops saving progress. Finish there to review your answers
without recording a second score, or go home to resume the saved quiz.
Starting over or retrying missed questions asks before replacing a saved attempt.
If the browser saves a score but cannot remove the completed attempt, the
local history keeps its identifier so a reload cannot grade it twice.
Downloaded history excludes this identifier.

## Saved results

Select **View scores as a table** below the chart to see each attempt,
its date, score and whether it met the 70% target. The chart and table
use the latest consecutive valid scores, up to 30. Dates are aligned
with the most recent scores, including after a restore from an older browser.
A damaged entry cannot stop grading. Backup imports still require valid data.

For new attempts the table also lists correct, wrong and skipped answers.
Only graded answers count towards the percentage. **None graded** means
every question was skipped. History downloads include these counts when
available. Older scores keep their original numbers and dates.

## Recent accuracy by topic

Open **Recent accuracy by topic** on the start screen to see combined topic
counts from the 30 most recent scores. One correct answer in a short quiz
and three errors in a longer quiz give 1 out of 4, or 25%. A skipped question
adds nothing. Older scores without matching counts are left out. A history
backup keeps these topic totals per attempt without including question text.

Choose a topic in the table to set **Study topic**. The question count respects
the current types, duplicate filter and repeated misses. The quiz starts only
when you press **Start**. Topics absent from the bank remain plain text.

## Practice by topic

**Remove duplicate questions** keeps a repeated prompt when its choices
or the correct answers differ. Changing only the option order does not
create a new question. Line breaks and repeated spaces in choice labels count as a single
space. Letter case still matters. The first matching copy stays in the pool.

Choose **Study topic** before starting to use one of the groups shown in
results. The count updates with the other filters before the question limit
and shuffle apply. **All topics** clears this filter. A saved quiz keeps its
original questions even when another topic is selected.

On the results screen, choose a topic to retry its incorrect and skipped
questions with immediate feedback. Topics are estimated from question wording. The largest set appears first.
The retry keeps question order, flags and shuffled choices. Previous answers
and the timer reset. Selecting a set does not add another score until you
finish it.

## Quiz time

To move an unfinished CAD quiz, pause and select **Download quiz**. The file
keeps the order, your answers, flags, feedback state and time, including
unsaved changes in this tab. It contains no question text or score history.
Keep it private. On the start screen use **Restore a paused quiz** to
import a matching file up to 256 KiB. Only a confirmed restore with working
browser storage replaces the saved quiz. Select **Resume** to continue.

While a file is opening, **Cancel quiz import** or **Cancel history import**
lets you choose another file immediately. Leaving the start screen also
cancels the pending import. A late file cannot replace your selection.

**Discard saved quiz** removes the saved attempt in this browser after
confirmation. Scores and preferences stay intact. If a quiz can no longer
be opened, choose **Remove unusable saved quiz**. Starting over also asks
before replacing an unreadable quiz. If the quiz is saved only in this tab,
resolve the storage warning first.

Resume shows the saved mode, question position and elapsed time. If another
tab replaces the attempt before you open it, review the updated details
and choose Resume or Open saved quiz as a copy again.

Use **Open saved quiz as a copy** beside Resume to try a different answer
without changing the original attempt. The copy opens paused, with the
same order, flags and elapsed time. Updates to questions affect only the
copy after confirmation. The score and retries stay out of your history.

Select **Open a copy** before choosing the file to keep your saved quiz
and scores intact. This also works when browser storage is blocked. The
copy opens paused. Its retries stay in this tab too. Use **Download quiz**
during a pause to keep a copy of your latest answers before leaving.

Choose **Pause** to hide the current question and stop the clock. **Continue
quiz** returns to the same answers and flags without changing the order.
**Return home** takes you to the start screen. If another tab has replaced
your attempt, leaving it requires confirmation.

Time runs while the quiz is open, including when a browser delays timer
updates in another tab. Switching tabs saves your progress. If you navigate
away and the browser restores the page from its Back or Forward history,
the quiz stays paused until you continue. Time on the other page is excluded.
Returning home stops the clock. Resuming carries
over partial seconds, so opening the same attempt again never rounds each
visit down to zero. A new attempt starts at zero.

## Limited browser storage

Choose **Try saving again** when browser storage becomes available. The app
can save pending answers, completed scores and theme changes independently.
It keeps a conflicting copy in this tab if another tab changed the saved
data. Download the history before closing a tab with unsaved scores.

On the start screen, each conflict has its own **Use browser** button.
Choose it to discard only that change in this tab after confirmation.
Download the history or pause and download your quiz before doing so if you
want both copies. If the browser copy changes again, retry before choosing.

If browser storage is blocked or full, keep the tab open. You can finish and
review the quiz. A notice appears when some changes only last in this tab.
Reloading may bring back older scores or answers. You can still download your
history. Restoring a backup requires working browser storage.

## Local history backups

Open **Back up or restore scores** on the start screen. Download a JSON file to keep
the most recent 30 results, recorded dates, lifetime attempt count and best and worst scores
plus missed-question IDs and counts.
Local miss counts start over for a question whose wording, options
or answer key changes. Other questions and overall scores keep their history.
Score backups include a short revision code for each per-question counter.
If questions have changed or left the bank, the restore prompt lists
separate counts for both. You can cancel, or keep the overall scores and
all counters for unchanged questions. Older backups without revision codes
still require every question ID to match the current bank.
A restore accepts a CAD backup up to 32 KiB and replaces these statistics after you confirm.
It leaves the current session and theme alone. The file stays local and contains no question
text, answer choices or session data.

## 🚀 Getting Started

### Build from source

`build-questions.py` resolves paths from its own directory for both a rebuild and `--check`. A rebuild replaces the saved bank only after the new JSON file closes successfully.

Requires `pdftotext` from [Poppler](https://poppler.freedesktop.org/):

```bash
brew install poppler          # macOS
# or: apt-get install poppler-utils  # Linux
python3 build-questions.py --check   # check saved keys and selection counts without the PDF
python3 build-questions.py    # regenerate site/questions.json
```

The read-only `--check` command needs only Python. It rejects duplicate JSON
members or question numbers, unusable options, conflicting selection counts
and keys that do not match the available answers. A failed check exits with
a nonzero status and leaves the saved bank unchanged.

### Run locally

```bash
cd site
python3 -m http.server 8765
# Open http://localhost:8765 in your browser
```

## 📊 Question Stats

| Type | Count |
|---|---|
| Single-answer | 172 |
| Multi-answer (choose 2/3/…) | 47 |
| **Total** | **219** |

## 📝 Data Format

All questions are stored in `site/questions.json`:

```json
{
  "id": 1,
  "type": "single",
  "text": "Question text here",
  "options": [
    { "letter": "A", "text": "Option A" },
    { "letter": "B", "text": "Option B" }
  ],
  "correct": ["A"]
}
```

Each answer key contains distinct letters from the question's options. A single-answer question has one key.
Options must be consecutive from A. The importer accepts keys that wrap after a comma.
A leading count such as `Choose two shapes` or a trailing instruction such as `(Select 4.)`
sets the required number of letters. The builder checks every question before replacing `site/questions.json`.
Hiding the count during practice does not change scoring. A correct answer includes every required letter and no others.

### Offline tests

The tests use synthetic questions and in-memory sessions. They require Python 3 and Node.js only.

```sh
python3 -m unittest discover -s tests
node --test --test-concurrency=1 tests/app.test.cjs
```

## 🔧 Tech Stack

- Vanilla HTML/CSS/JavaScript (no build step, no dependencies)
- `pdftotext` for PDF extraction → regex parser → JSON
- GitHub Pages for hosting
- localStorage for session persistence

## 📄 License

MIT (educational use)

---

**Note:** This content is exam preparation material from SecExams. See individual questions for accuracy; use for study purposes.

## Navigate the review

Choose **Jump to answer** and **Show answer** to go straight to an incorrect,
skipped or flagged question. Each entry shows its position in that attempt
and its original question ID. From **Review answers**, press **Down** to
focus the first answer. **Up** and **Down** move between answers, **Home**
and **End** jump to the ends, and **Escape** returns to the question picker.

Choose **Show remaining correct answers** to review unflagged correct
answers too, even after a perfect score. This opens the first additional
answer and keeps your earlier practice selections. Flagged answers appear
only once.

Use **Include in practice** to combine questions from different sections.
Choose a topic and **Add to practice** to include its incorrect and skipped
questions from this attempt. Adding a group keeps any other selections.
**Clear selection** resets the list without changing the grade.

To practise without adding more scores to your history, choose **Keep retries
in this tab** on the results screen before starting a retry. The original
result stays as it was. Retry progress and scores stay in the tab, even on
further retries. A quiz saved by another tab is left in place.
When the answer itself has focus, press Space to toggle its checkbox without
leaving the answer. You can move on with the arrow keys.
Press **Escape** from a checkbox to return to the picker. **Practice selected
questions** starts a fresh practice set in the original quiz order, keeping
the flags and option order but clearing answers. A copy stays a copy.

Use **Download blank practice set** to keep just your selection for later.
The file preserves the question and option order without answers, flags,
scores or the original timer. Open it with **Restore a paused quiz** on the
home screen. Choose **Open a copy** to keep the practice separate from a
saved attempt. The questions must still match this CAD bank.

## Review flagged questions

Flag questions during a quiz to revisit them after grading. Incorrect and
unanswered questions keep their flags in the regular review. Correct flagged
answers have a separate section.
**Retry flagged questions** starts a fresh attempt in the same mode with
just those questions, no saved answers and no flags. Retrying wrong answers
still includes only graded mistakes. Both retries keep the displayed choice
order for each included question, including when you pause and resume.

## Retry a failed load

If the question list cannot be loaded, choose **Try again**. The app requests
a fresh copy without reloading the page. A stalled request times out after
20 seconds. A failed request keeps stored scores and answers. A successful retry focuses **Resume** when a saved quiz is
available and **Start** otherwise.

## Find unfinished questions

Use **Overview → Next unfinished** to return to a skipped question in quiz order.
Filter **Overview** to **Unfinished** or **Flagged** without renumbering questions.
In **Flagged**, **Next flagged question** visits each flag in quiz order,
including questions you already answered. It wraps to the first flag.
With selection counts on, choose **Check counts** to revisit only multi-select
questions with too few or too many choices. **Next count to check** skips
blank questions and checked practice answers. It never evaluates which
choices you selected.
Unfinished uses your selection count setting, so hidden answer lengths stay hidden.
Press Escape to close the overview. Reopening it shows all questions.
With **Show number of correct answers** enabled, the overview also marks
questions with too few or too many selections. The exam asks before grading
those answers. Turn the option off to hide count hints everywhere. Grading
still checks the exact set of selected letters.

## Clear an answer

Use **Undo selection** and **Redo selection** to step through up to 32 option
changes per question before checking it. With focus on the prompt, an option
or either edit button, use Ctrl+Z (Command+Z on Mac) and add Shift to redo.
These keys follow the shortcut setting. Leaving a question preserves both
directions. A new selection discards its pending redo steps. Clearing the
answer, checking it or reloading ends the edit history.

Use **Clear answer** to leave a choice question unanswered, even after
selecting a single option. **Restore answer** brings the selection back
until you choose a new option or leave the attempt. The question keeps its
flag and option order. A checked practice answer stays locked. Only the
current selection is saved when you leave or download the quiz.

## Return to skipped questions

Choose **Answer skipped questions** on the results screen to start a separate
attempt containing only questions you left blank. The app keeps their order,
flags and quiz mode. Shuffled answer choices keep their positions. Your previous score stays in history.

## Resuming after a question update

A saved quiz records a short revision code for each selected question. When a
prompt, answer choice, image reference or answer key changes, **Resume** shows how many questions
need a fresh answer. Confirm to reopen the first updated question. Other answers,
flags, elapsed time and question order stay intact. Cancel to leave the save
untouched. Older saves acquire revision codes on their next successful resume.

When a question leaves the bank, **Resume** shows how many questions remain.
Confirm the shorter quiz to keep answers and flags on the remaining questions.
Cancelling leaves the original attempt untouched. If all questions are gone,
the quiz cannot resume. Starting a new one still asks before replacing it.
Imported quiz files require a complete match.
