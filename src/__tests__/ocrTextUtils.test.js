import test from "node:test";
import assert from "node:assert/strict";
import {
  autoCorrectText,
  correctSingleWord,
  levenshteinDistance,
  transformTextLocally,
} from "../ocrTextUtils.js";

test("levenshteinDistance computes edit distance", () => {
  assert.equal(levenshteinDistance("kitten", "sitting"), 3);
});

test("autoCorrectText corrects common OCR mistakes without corrupting numbers or real words", () => {
  assert.equal(autoCorrectText("teh machne leaming modle"), "the machine learning model");
  assert.equal(
    autoCorrectText("In 2026, modern morning patterns return $10.00"),
    "In 2026, modern morning patterns return $10.00"
  );
  assert.equal(autoCorrectText("w0rld inv0ice"), "world invoice");
});

test("OCR word correction preserves short words, punctuation, and capitalization", () => {
  assert.equal(correctSingleWord("cat"), "cat");
  assert.equal(correctSingleWord("hat"), "hat");
  assert.equal(correctSingleWord("Algoritm"), "Algorithm");
  assert.equal(autoCorrectText("i can test."), "I can test.");
});

test("transformTextLocally preserves layout indentation in preserve-layout mode", () => {
  const input = "  teh item          2026\n  modle total       $45.00";
  const out = transformTextLocally(input, { mode: "preserve-layout" });
  assert.match(out, /^  the item          2026\n  model total       \$45\.00$/);
});
