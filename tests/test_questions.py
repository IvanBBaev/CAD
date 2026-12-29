"""Synthetic extraction tests. No PDF, network or installed Poppler required."""
import importlib.util
from pathlib import Path
import subprocess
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
                with patch.object(Path, "write_text") as write:
                    with self.assertRaises((ValueError, subprocess.CalledProcessError)):
                        builder.main()
                    self.assertTrue(run.call_args.kwargs["check"])
                    write.assert_not_called()


if __name__ == "__main__":
    unittest.main()
