#!/usr/bin/env python3
"""Build the CAD question bank from the SecExams PDF, checking keys before writing."""
import argparse
import json
from pathlib import Path
import re
import subprocess
from shutil import copymode
from uuid import uuid4


NOISE = [
    re.compile(r"^\s*Page \d+ of \d+\s*$"),
    re.compile(r"^\s*ServiceNow.* - CAD Practice Questions - SecExams\.com\s*$"),
    re.compile(r"^\s*Community Discussion\s*$"),
    re.compile(r"^\s*Questions List\s*$"),
]
OPTION = re.compile(r"^([A-Z])\)\s*(.*)$")
INLINE_KEY = re.compile(r"\(\s*Correct\s+Answer\s*\)", re.IGNORECASE)
KEY_LABEL = re.compile(r"^[ \t]*Correct\s+Answer:[ \t]*", re.MULTILINE | re.IGNORECASE)
COUNT_WORDS = "one two three four five six seven eight nine ten".split()


def selection_count(stem, number):
    """Check all printed counts independently, including repeated trailing hints."""
    tokens = []
    leading = re.match(r"(?:choose|select)\s+(\w+)\b", stem.strip(), re.I)
    if leading:
        token = leading.group(1).lower()
        if token in COUNT_WORDS or token.isdecimal():
            tokens.append(token)
    while True:
        hint = re.search(r"\(\s*(?:choose|select)\b([^)]*)\)\s*\.?\s*$", stem, re.I)
        if not hint:
            break
        tokens.append(re.sub(r"\.$", "", hint.group(1).strip().lower()).strip())
        stem = stem[:hint.start()]
    counts = set()
    for token in tokens:
        if token in COUNT_WORDS:
            counts.add(COUNT_WORDS.index(token) + 1)
        elif re.fullmatch(r"[1-9]|10", token):
            counts.add(int(token))
        else:
            raise ValueError(f"Question #{number} has an invalid selection count.")
    if len(counts) > 1:
        raise ValueError(f"Question #{number} has conflicting selection counts.")
    return counts.pop() if counts else 1


def answer_key(body, inline, number):
    """A printed key and inline markers are independent sources for the same answer."""
    markers = list(KEY_LABEL.finditer(body))
    if not markers:
        return inline
    if len(markers) != 1:
        raise ValueError(f"Question #{number} has multiple answer blocks")
    marker = markers[0]
    # The key may be on the next line. Never accept just the valid prefix of a bad key.
    lines = body[marker.end():].lstrip().splitlines()
    raw = lines[0].strip().upper() if lines else ""
    for line in lines[1:]:
        if not raw.endswith(","):
            break
        raw += line.strip().upper()
    if not re.fullmatch(r"[A-J](?:(?:\s*,\s*|\s*)[A-J])*\s*\??", raw):
        raise ValueError(f"Question #{number} has an invalid answer key")
    key = re.findall(r"[A-J]", raw)
    if len(set(key)) != len(key):
        raise ValueError(f"Question #{number} repeats a correct option")
    if inline and set(key) != set(inline):
        raise ValueError(f"Question #{number} has conflicting answer keys")
    return key


def parse_question(number, body):
    # An entry in the contents can contain only blank lines and page numbers.
    if all(part.isdigit() for part in body.split()):
        return None
    # The explanation and the answer block are never part of the last option.
    before_key = KEY_LABEL.split(body, maxsplit=1)[0]
    question = re.split(r"^\s*Explanation\s*$", before_key, maxsplit=1, flags=re.MULTILINE)[0]
    stem, options = [], []
    for line in question.splitlines():
        line = line.strip()
        if not line or line.isdigit():
            continue
        match = OPTION.match(line)
        if match:
            options.append([match.group(1), match.group(2)])
        elif options:
            options[-1][1] += " " + line
        else:
            stem.append(line)

    # A trailing "D. text" can share the previous option's line.
    if options:
        letter, text = options[-1]
        following = chr(ord(letter) + 1)
        split = re.match(rf"^(.*?)\s+{following}\.\s+(.+)$", text)
        if split:
            options[-1][1] = split.group(1)
            options.append([following, split.group(2)])

    text = " ".join(stem)
    if number < 1 or not text or len(options) < 2:
        raise ValueError(f"Question #{number} needs a stem and at least two options")
    letters, inline, choices = set(), [], []
    for letter, description in options:
        if letter != chr(ord("A") + len(letters)) or not re.fullmatch(r"[A-J]", letter):
            raise ValueError(f"Question #{number} has a missing or invalid option near {letter}")
        letters.add(letter)
        if INLINE_KEY.search(description):
            inline.append(letter)
        label = " ".join(INLINE_KEY.sub(" ", description).split())
        if not label:
            raise ValueError(f"Question #{number} has an empty option {letter}")
        choices.append({"letter": letter, "text": label})

    answers = answer_key(body, inline, number)
    if not set(answers) <= letters:
        raise ValueError(f"Question #{number} refers to an unknown option")
    expected = selection_count(text, number)
    if len(answers) != expected:
        raise ValueError(f"Question #{number} expects {expected} answer(s), found {len(answers)}")
    return {
        "id": number,
        "type": "single" if expected == 1 else "multi",
        "text": text,
        "options": choices,
        "correct": sorted(answers),
    }


def parse_questions(text):
    lines = (line for line in text.splitlines() if not any(p.match(line) for p in NOISE))
    parts = re.split(r"^Question #(\d+)\s*$", "\n".join(lines), flags=re.MULTILINE)
    questions = {}
    for index in range(1, len(parts), 2):
        number, body = int(parts[index]), parts[index + 1]
        question = parse_question(number, body)
        if question is None:
            continue
        if number in questions and questions[number] != question:
            raise ValueError(f"Question #{number} has conflicting entries")
        questions[number] = question
    if not questions:
        raise ValueError("No questions found in the extracted text")
    return [questions[number] for number in sorted(questions)]


def displayed_label(label):
    """Match the browser's whitespace collapsing without changing the saved text."""
    return re.sub(r"[ \t\r\n]+", " ", label.strip())


def validate_keys(questions):
    """Apply the same checks to extracted rows and to a saved question bank."""
    if not isinstance(questions, list) or not questions:
        raise ValueError("No questions extracted.")
    seen = set()
    for question in questions:
        number = question.get("id") if isinstance(question, dict) else None
        if type(number) is not int or not 1 <= number <= 2**53 - 1 or number in seen:
            raise ValueError("Question IDs must be unique positive safe integers.")
        seen.add(number)
        stem = question.get("text")
        if not isinstance(stem, str) or not stem.strip():
            raise ValueError(f"Question #{number} needs a prompt.")
        options = question.get("options")
        if not isinstance(options, list) or len(options) < 2:
            raise ValueError(f"Question #{number} needs at least two options.")
        letters = []
        for option in options:
            if (not isinstance(option, dict) or not isinstance(option.get("text"), str)
                    or not option["text"].strip()):
                raise ValueError(f"Question #{number} needs nonempty options.")
            letters.append(option.get("letter"))
        if letters != list("ABCDEFGHIJ"[:len(letters)]):
            raise ValueError(f"Question #{number} needs distinct consecutive options from A.")
        keys = question.get("correct")
        if (not isinstance(keys, list) or not keys or any(key not in letters for key in keys)
                or len(set(keys)) != len(keys)):
            raise ValueError(f"Question #{number} has an invalid answer key.")
        keyed_labels = {displayed_label(o["text"]) for o in options if o["letter"] in keys}
        if any(o["letter"] not in keys and displayed_label(o["text"]) in keyed_labels for o in options):
            raise ValueError(f"Question #{number} marks identical choices differently.")
        required = selection_count(stem, number)
        if required is not None and len(keys) != required:
            raise ValueError(f"Question #{number} has an inconsistent selection count.")
        if question.get("type") != ("multi" if len(keys) > 1 else "single"):
            raise ValueError(f"Question #{number} has the wrong question type.")


def distinct_object(pairs):
    """Reject duplicate JSON members before a later answer can replace an earlier one."""
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("Duplicate JSON member in question data.")
        obj[key] = value
    return obj


def check_site(root):
    """Validate the saved bank without extracting the PDF or replacing any file."""
    site = Path(root) / "site"
    bank = (site / "questions.json").read_text(encoding="utf-8")
    questions = json.loads(bank, object_pairs_hook=distinct_object)
    validate_keys(questions)
    return len(questions)


def write_bank(target, questions):
    """Replace the bank only after the complete JSON file closes successfully."""
    payload = json.dumps(questions, indent=2, ensure_ascii=False)
    pending = target.with_name(f".{target.name}.{uuid4().hex}.tmp")
    # Open exclusively before taking responsibility for this temporary file.
    stream = pending.open("x", encoding="utf-8")
    try:
        with stream:
            stream.write(payload)
        if target.exists():
            copymode(target, pending)
        pending.replace(target)
    except BaseException:
        pending.unlink(missing_ok=True)
        raise


def main():
    root = Path(__file__).resolve().parent
    source = subprocess.run(
        ["pdftotext", str(root / "cad.pdf"), "-"], capture_output=True, text=True, check=True
    )
    questions = parse_questions(source.stdout)
    validate_keys(questions)
    write_bank(root / "site" / "questions.json", questions)
    print(f"total questions: {len(questions)}")
    print(f"single: {sum(q['type'] == 'single' for q in questions)}")
    print(f"multi:  {sum(q['type'] == 'multi' for q in questions)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Validate the saved bank without rebuilding it.")
    args = parser.parse_args()
    try:
        if args.check:
            count = check_site(Path(__file__).resolve().parent)
            print(f"Checked {count} saved questions.")
        else:
            main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        action = "check" if args.check else "build"
        raise SystemExit(f"Could not {action} the question bank. {error}") from None
