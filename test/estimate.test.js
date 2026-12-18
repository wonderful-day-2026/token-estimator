"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  FACTORS,
  codePoints,
  wordCount,
  estimateTokens,
  factorFor,
  estimateForModel,
  splitEstimate,
  splitExact,
  money,
  estimateCost
} = require("../src/index.js");

const SAMPLE_PARA =
  "A token counter splits text the way a model does, then counts the pieces. " +
  "Short words such as the are often one token. " +
  "A longer word such as internationalization breaks into several. " +
  "Code and punctuation usually cost more tokens than the same number of English words. " +
  "Paste the prompt here before you send it, and leave room for the answer.";

const SAMPLE_ZH = "请把下面的说明翻译成英文，并保留数字。";

test("empty text is 0 tokens and 0 words", () => {
  assert.equal(estimateTokens("", 4), 0);
  assert.equal(estimateTokens(null, 4), 0);
  assert.equal(wordCount(""), 0);
  assert.equal(wordCount("   "), 0);
  assert.deepEqual(splitEstimate("", 128, 16, 4), []);
});

test("code points count CJK and emoji as one character each", () => {
  assert.equal(codePoints(SAMPLE_ZH).length, 19);
  assert.equal(codePoints("hello 👋").length, 7);
  assert.equal(codePoints("é").length, 1);
});

test("site sample: 60-word English paragraph is 340 characters", () => {
  assert.equal(codePoints(SAMPLE_PARA).length, 340);
  assert.equal(wordCount(SAMPLE_PARA), 60);
});

test("4 characters per token on the sample paragraph is 85, as the live page states", () => {
  assert.equal(estimateTokens(SAMPLE_PARA, 4), 85);
  assert.equal(estimateForModel(SAMPLE_PARA, "llama").tokens, 85);
  assert.equal(estimateForModel(SAMPLE_PARA, "mistral").tokens, 85);
  assert.equal(estimateForModel(SAMPLE_PARA, "qwen").tokens, 85);
});

test("generic English factor is 4.2", () => {
  assert.equal(FACTORS.generic, 4.2);
  assert.equal(estimateTokens(SAMPLE_PARA, 4.2), Math.round(340 / 4.2));
  assert.equal(estimateForModel(SAMPLE_PARA, "generic").tokens, 81);
});

test("Phi uses 3.6 characters per token", () => {
  assert.equal(FACTORS.phi, 3.6);
  assert.equal(estimateForModel(SAMPLE_PARA, "phi").tokens, Math.round(340 / 3.6));
  assert.equal(estimateForModel(SAMPLE_PARA, "phi").exact, false);
});

test("estimate is at least 1 for any non-empty string", () => {
  assert.equal(estimateTokens("x", 4), 1);
  assert.equal(estimateTokens("ab", 4), 1);
});

test("unknown model and bad factor throw", () => {
  assert.throws(() => estimateForModel("hi", "o200k"), /Unknown model/);
  assert.throws(() => estimateTokens("hi", 0), /Factor/);
  assert.throws(() => factorFor("tiktoken"), /Unknown model/);
});

test("splitEstimate prefers a blank line, then a line break, then a sentence, then a space", () => {
  // Place the blank line inside the last 40% of the first window (maxChars = 80).
  const text = "A".repeat(50) + "\n\n" + "B".repeat(50);
  const chunks = splitEstimate(text, 20, 0, 4);
  assert.ok(chunks.length >= 2);
  assert.match(chunks[0].text, /\n\n$/);
  assert.equal(chunks[0].text, "A".repeat(50) + "\n\n");
  assert.match(chunks[1].text, /^B+$/);
});

test("splitEstimate will not give back more than about 40 percent of the chunk to find a break", () => {
  const early = "END.\n" + "x".repeat(200);
  const chunks = splitEstimate(early, 20, 0, 4);
  // maxChars is 80; minEnd is 60% of that, so a break at character 4 must be ignored
  assert.ok(chunks[0].text.length >= Math.floor(80 * 0.6));
  assert.ok(!chunks[0].text.endsWith("END.\n") || chunks.length === 1);
});

test("overlap must be smaller than the token budget", () => {
  assert.throws(() => splitEstimate("hello world", 8, 8, 4), /Overlap/);
  assert.throws(() => splitEstimate("hello world", 0, 0, 4), /Overlap/);
  assert.throws(() => splitExact("hello", 8, 8, (t) => [...t], (ids) => ids.join("")), /Overlap/);
});

test("splitEstimate overlap copies characters onto the next chunk", () => {
  const text = "AAAA\n\nBBBB\n\nCCCC";
  const maxTokens = 3;
  const overlapTokens = 1;
  const factor = 4;
  const chunks = splitEstimate(text, maxTokens, overlapTokens, factor);
  assert.ok(chunks.length >= 2);
  const overlapChars = Math.min(Math.round(maxTokens * factor) - 1, Math.round(overlapTokens * factor));
  assert.equal(
    chunks[1].text.slice(0, overlapChars),
    chunks[0].text.slice(-overlapChars)
  );
});

test("splitExact with a 1:1 fake tokenizer respects sentence breaks and overlap", () => {
  const encode = (t) => Array.from(t);
  const decode = (ids) => ids.join("");
  const text = "Hello world. More words follow after that.";
  const chunks = splitExact(text, 16, 2, encode, decode);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks[0].text.endsWith(" ") || /[.!?]\s$/.test(chunks[0].text) || chunks[0].text.endsWith("."));
  assert.equal(chunks[0].tokens, chunks[0].text.length);
  const overlap = 2;
  assert.equal(
    chunks[0].text.slice(-overlap),
    chunks[1].text.slice(0, overlap)
  );
});

test("money and cost helpers match the page arithmetic", () => {
  assert.equal(money(0), "$0");
  assert.equal(money(0.005), "$0.005000");
  assert.equal(money(0.5), "$0.5000");
  assert.equal(money(1.2), "$1.20");
  const cost = estimateCost(1000000, 2000000, 3, 15);
  assert.equal(cost.input, 3);
  assert.equal(cost.output, 30);
  assert.equal(cost.total, 33);
  assert.equal(cost.totalLabel, "$33.00");
});
