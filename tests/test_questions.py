"""Synthetic extraction tests. No PDF, network or installed Poppler required."""
import importlib.util
from pathlib import Path
import subprocess
import json
import tempfile
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "build-questions.py"
SPEC = importlib.util.spec_from_file_location("build_questions", SCRIPT)
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)


def section(hint="", key="A", number=1):
    return (
        f"Question #{number}\nPick the shapes. {hint}\n"
        "A) Circle\nB) Triangle\nC) Square\nD) Star\nE) Line\n"
        f"Explanation\nCorrect Answer: {key}\n"
    )


class ChoiceLabelsTest(unittest.TestCase):
    def test_equal_display_text_must_agree_on_correctness(self):
        row = {
            "id": 72, "text": "Which identifier?", "type": "single", "correct": ["B"],
            "options": [{"letter": "A", "text": " Task "}, {"letter": "B", "text": "Task"}],
        }
        with self.assertRaisesRegex(ValueError, "Question #72 marks identical choices"):
            builder.validate_keys([row])
        row["options"][0]["text"] = "task"
        builder.validate_keys([row])
        row["options"][1]["text"] = "Task name"
        for label in ("Task  name", " Task\tname", "Task\r\n name"):
            with self.subTest(label=label), self.assertRaisesRegex(ValueError, "identical choices"):
                row["options"][0]["text"] = label
                builder.validate_keys([row])


class QuestionBankTest(unittest.TestCase):
    def test_numeric_and_spelled_hints_are_independent_of_the_answer_key(self):
        for hint, key, expected in [
            ("", "B", ["B"]),
            ("(Choose two.)", "B, A", ["A", "B"]),
            ("(CHOOSE 3)", "A C E", ["A", "C", "E"]),
            ("(Choose four.)", "\nEABD", ["A", "B", "D", "E"]),
            ("(Choose five.)", "ABCDE", ["A", "B", "C", "D", "E"]),
        ]:
            with self.subTest(hint=hint):
                question, = builder.parse_questions(section(hint, key))
                self.assertEqual(question["type"], "single" if len(expected) == 1 else "multi")
                self.assertEqual(question["correct"], expected)
                self.assertEqual(question["options"][-1], {"letter": "E", "text": "Line"})

    def test_all_instructions_must_agree_even_when_the_last_one_matches_the_key(self):
        def read(prompt):
            return builder.parse_questions(section(key="A,C").replace("Pick the shapes.", prompt))[0]

        self.assertEqual(read("Select two colors. (Choose 2).")["correct"], ["A", "C"])
        for prompt in [
            "Select three colors. (Choose two.)",
            "Choose 1 color. (Select 2).",
            "Pick colors. (Choose one.) (Select two.)",
            "Pick colors. (Choose 3).",
        ]:
            with self.subTest(prompt=prompt), self.assertRaisesRegex(ValueError, "Question #"):
                read(prompt)

    def test_leading_counts_and_keys_wrapped_at_a_comma(self):
        for prompt in ["Select two shapes.", "Choose 2", "Pick shapes. (Select 2.)"]:
            text = section(key="A,\nC").replace("Pick the shapes.", prompt)
            with self.subTest(prompt=prompt):
                row = builder.parse_questions(text)[0]
                self.assertEqual(row["text"], prompt)
                self.assertEqual(row["correct"], ["A", "C"])
                self.assertEqual(row["type"], "multi")
        self.assertEqual(builder.parse_questions(section().replace("Pick the shapes.", "Choose a shape."))[0]["type"], "single")

    def test_inline_markers_after_wrapping_and_toc_entries(self):
        text = (
            "Question #7\n4\nQuestion #7\nPick the shapes. (Choose two.)\n"
            "A) Round\ncircle (Correct\nAnswer)\nB) Star\nC) Triangle (Correct Answer)\n"
        )
        question, = builder.parse_questions(text)
        self.assertEqual(question["id"], 7)
        self.assertEqual(question["correct"], ["A", "C"])
        self.assertEqual(question["options"][0]["text"], "Round circle")

    def test_contents_and_identical_duplicates_preserve_one_entry_per_id(self):
        text = (
            "Question #7\n" + "12\n" * 60 + section(number=7)
            + section("(Choose two.)", "B, A", 3)
            + section("(Choose two.)", "AB", 3)
            + "Question #3\n12\n"
        )
        self.assertEqual(
            [(q["id"], q["correct"]) for q in builder.parse_questions(text)],
            [(3, ["A", "B"]), (7, ["A"])],
        )

    def test_duplicate_header_cannot_conceal_conflicting_or_malformed_entries(self):
        valid = section(number=7)
        for other in [
            section(key="B", number=7),
            valid.replace("Triangle", "Ring"),
            valid.replace("Pick the shapes", "Pick one shape"),
            section(key="Z", number=7),
            "Question #7\nCorrect Answer: A\n",
        ]:
            for body in [valid + other, other + valid]:
                with self.subTest(body=body), self.assertRaisesRegex(ValueError, "Question #7"):
                    builder.parse_questions(body)

    def test_invalid_key_or_cardinality_is_reported_with_its_question(self):
        invalid = [
            section(key=""),
            section(key="G"),
            section(key="AG"),
            section(key="AZ"),
            section(key="AA"),
            section(key="A,\nC,"),
            section().replace("C) Square\n", ""),
            section().replace("E) Line", "K) Line"),
            section().replace("Pick the shapes.", "Select 3 shapes."),
            section("(Select three.)", "AB"),
            section() + "Correct Answer: B\n",
            section(key="AB"),
            section("(Choose two.)", "A"),
            section("(Choose two.)", "ABC"),
            section("(Choose four.)", "ABC"),
            section("(Choose 0.)", "A"),
            section("(Choose eleven.)", "AB"),
            section("(Choose two..)", "AB"),
            section().replace("B) Triangle", "A) Triangle"),
            section().replace("C) Square", "C) "),
            section().replace("B) Triangle", "B) Triangle (Correct Answer)"),
        ]
        for body in invalid:
            with self.subTest(body=body), self.assertRaisesRegex(ValueError, "Question #1"):
                builder.parse_questions(body)

    def test_failure_does_not_replace_the_existing_bank(self):
        cases = [
            subprocess.CalledProcessError(1, ["pdftotext"]),
            subprocess.CompletedProcess([], 0, stdout=""),
            subprocess.CompletedProcess([], 0, stdout=section() + section(key="B")),
            subprocess.CompletedProcess([], 0, stdout=section() + section("(Choose two.)", "A", 2)),
        ]
        for result in cases:
            with self.subTest(result=result), patch.object(builder.subprocess, "run", side_effect=[result]) as run:
                with patch.object(builder, "write_bank") as write:
                    with self.assertRaises((ValueError, subprocess.CalledProcessError)):
                        builder.main()
                    self.assertTrue(run.call_args.kwargs["check"])
                    write.assert_not_called()


class SavedBankTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.site = self.root / "site"
        self.site.mkdir()
        self.path = self.site / "questions.json"
        self.single = {
            "id": 3, "type": "single", "text": "Pick a shape.",
            "options": [{"letter": "A", "text": "Circle"}, {"letter": "B", "text": "Star"}],
            "correct": ["B"],
        }
        self.multi = {**self.single, "id": 5, "text": "Select two.", "type": "multi", "correct": ["A", "B"]}

    def check(self, contents):
        self.path.write_text(contents, encoding="utf-8")
        try:
            return builder.check_site(self.root)
        finally:
            self.assertEqual(self.path.read_text(encoding="utf-8"), contents)

    def test_complete_bank_needs_no_source_document(self):
        self.assertEqual(self.check(json.dumps([self.single, self.multi], indent=2)), 2)

    def test_edited_banks_fail_without_getting_replaced(self):
        for rows in [
            [], {}, [None], [self.single, self.single], [{**self.single, "id": True}],
            [{**self.single, "id": 2**53}], [{**self.single, "options": None}],
            [{**self.single, "options": [{"letter": "A", "text": "Circle"}, {}]}],
            [{**self.single, "correct": "B"}], [{**self.single, "correct": [[]]}],
            [{**self.single, "correct": ["C"]}], [{**self.multi, "correct": ["A", "A"]}],
            [{**self.multi, "text": "Select three."}], [{**self.multi, "type": "single"}],
        ]:
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                self.check(json.dumps(rows))
        duplicate = json.dumps([self.single]).replace('"correct":', '"correct": ["A"], "correct":')
        with self.assertRaisesRegex(ValueError, "Duplicate JSON"):
            self.check(duplicate)
        with self.assertRaises(ValueError):
            self.check("[")


class BankOutputTest(unittest.TestCase):
    def test_failed_replace_preserves_the_saved_bank_and_leaves_no_partial_file(self):
        write = builder.write_bank
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "questions.json"
            target.write_bytes(b"previous")
            mode = target.stat().st_mode
            rows = [{"id": 1, "text": "Résumé"}]
            with patch.object(Path, "replace", side_effect=OSError("synthetic write failure")):
                with self.assertRaisesRegex(OSError, "synthetic write failure"):
                    write(target, rows)
            self.assertEqual(target.read_bytes(), b"previous")
            self.assertEqual(list(target.parent.iterdir()), [target])
            write(target, rows)
            self.assertEqual(target.read_bytes(), json.dumps(rows, indent=2, ensure_ascii=False).encode())
            self.assertEqual(target.stat().st_mode, mode)
            self.assertEqual(list(target.parent.iterdir()), [target])

    def test_rebuild_uses_the_same_project_directory_as_the_offline_check(self):
        main = builder.main
        rows = [{
            "id": 1, "type": "single", "text": "Which shape?", "correct": ["A"],
            "options": [{"letter": "A", "text": "Circle"}, {"letter": "B", "text": "Square"}],
        }]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            writes = []
            environment = {
                "__file__": str(root / "build-questions.py"),
                "parse_questions": lambda text: rows,
                "write_bank": lambda target, content: writes.append((target, content)),
            }
            with patch.dict(main.__globals__, environment), patch.object(subprocess, "run") as run:
                with patch("builtins.print"):
                    main()
            self.assertEqual(run.call_args.args[0], ["pdftotext", str(root / "cad.pdf"), "-"])
            self.assertEqual(writes, [(root / "site" / "questions.json", rows)])


if __name__ == "__main__":
    unittest.main()
