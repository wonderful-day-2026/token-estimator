"use strict";

const {
  estimateForModel,
  splitEstimate,
  factorFor,
  estimateCost
} = require("../src/index.js");

const prompt = process.argv.slice(2).join(" ") ||
  "Write a step-by-step plan for migrating a small Node service to a new host.";

const model = process.env.MODEL || "llama";
const result = estimateForModel(prompt, model);
console.log("%s: %d tokens (divisor %s)", result.label, result.tokens, result.factor);
console.log("characters: %d", Array.from(prompt).length);

const windowSize = 128;
if (result.tokens > windowSize) {
  const chunks = splitEstimate(prompt, windowSize, 16, factorFor(model));
  console.log("split into %d chunks at a %d-token budget:", chunks.length, windowSize);
  chunks.forEach(function (chunk, i) {
    console.log("  [%d] %d tokens, %d characters", i + 1, chunk.tokens, Array.from(chunk.text).length);
  });
} else {
  console.log("fits in a %d-token window", windowSize);
}

const cost = estimateCost(result.tokens, 400, 0.15, 0.6);
console.log("sketch cost at $0.15 / $0.60 per 1M tokens, 400 output tokens: %s", cost.totalLabel);
console.log("This is arithmetic on prices you typed, not a lookup, and not a bill.");
