#!/usr/bin/env python3
"""Build the CAD question bank from the SecExams PDF, checking keys before writing."""
import json
from pathlib import Path
import re
import subprocess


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


def main():
    source = subprocess.run(
        ["pdftotext", "cad.pdf", "-"], capture_output=True, text=True, check=True
    )
    questions = parse_questions(source.stdout)
    payload = json.dumps(questions, indent=2, ensure_ascii=False)
    Path("site/questions.json").write_text(payload, encoding="utf-8")
    print(f"total questions: {len(questions)}")
    print(f"single: {sum(q['type'] == 'single' for q in questions)}")
    print(f"multi:  {sum(q['type'] == 'multi' for q in questions)}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        raise SystemExit(f"Could not build the question bank. {error}") from error
