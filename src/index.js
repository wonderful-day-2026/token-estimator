"use strict";

/**
 * Character-based token estimates and prompt chunking.
 * Logic matches the public Token Counter on PC Tools Online
 * (https://pctoolsonline.com/tools/token-counter.html),
 * extracted from token-count-core.js and the page's model factors
 * on 2026-12-04.
 *
 * This package implements the estimate path only. The live page also
 * loads gpt-tokenizer 4.1.2 for exact OpenAI counts (o200k_base and
 * cl100k_base). Those merge tables are not bundled here. If you have
 * an encode/decode pair, pass them to splitExact().
 */

const FACTORS = Object.freeze({
  llama: 4,
  mistral: 4,
  qwen: 4,
  deepseek: 4,
  gemma: 4,
  claude: 4,
  gemini: 4,
  grok: 4,
  phi: 3.6,
  generic: 4.2
});

const MODEL_LABELS = Object.freeze({
  llama: "Llama / Mistral estimate",
  mistral: "Llama / Mistral estimate",
  qwen: "Qwen estimate",
  deepseek: "DeepSeek estimate, not DeepSeek's tokenizer",
  gemma: "Gemma estimate, not Gemma's tokenizer",
  claude: "Claude estimate, not Claude's tokenizer",
  gemini: "Gemini estimate, not Gemini's tokenizer",
  grok: "Grok estimate, not Grok's tokenizer",
  phi: "Phi estimate",
  generic: "Generic English estimate"
});

function codePoints(text) {
  return Array.from(text);
}

function wordCount(text) {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function estimateTokens(text, factor) {
  if (!text) return 0;
  if (!(factor > 0) || !isFinite(factor)) {
    throw new Error("Factor must be a positive finite number.");
  }
  return Math.max(1, Math.round(codePoints(text).length / factor));
}

function factorFor(model) {
  const key = String(model || "").toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(FACTORS, key)) {
    throw new Error(
      "Unknown model \"" + model + "\". Known names: " + Object.keys(FACTORS).join(", ")
    );
  }
  return FACTORS[key];
}

function estimateForModel(text, model) {
  const factor = factorFor(model);
  const key = String(model).toLowerCase();
  return {
    tokens: estimateTokens(text, factor),
    factor,
    model: key,
    label: MODEL_LABELS[key],
    exact: false
  };
}

function splitExact(text, maxTokens, overlap, encode, decode) {
  if (!text) return [];
  if (maxTokens < 1 || overlap < 0 || overlap >= maxTokens) {
    throw new Error("Overlap must be smaller than the token budget.");
  }
  if (typeof encode !== "function" || typeof decode !== "function") {
    throw new Error("splitExact needs encode and decode functions.");
  }
  const ids = encode(text);
  if (!ids.length) return [];
  const pieces = ids.map(function (id) { return decode([id]); });
  if (pieces.join("") !== text) {
    return hardWindows(ids, maxTokens, overlap, decode);
  }
  const chunks = [];
  let i = 0;
  let guard = 0;
  while (i < ids.length) {
    let end = Math.min(i + maxTokens, ids.length);
    if (end < ids.length) {
      const minEnd = i + Math.max(1, Math.floor(maxTokens * 0.6));
      let nice = -1;
      for (let j = end; j >= minEnd; j--) {
        const soFar = pieces.slice(i, j).join("");
        if (/\n\n$/.test(soFar) || /\n$/.test(soFar) || /[.!?]["']?\s$/.test(soFar) || /\s$/.test(soFar)) {
          nice = j;
          break;
        }
      }
      if (nice > i) end = nice;
    }
    chunks.push({
      text: decode(ids.slice(i, end)),
      tokens: end - i
    });
    if (end >= ids.length) break;
    const next = end - overlap;
    if (next <= i) throw new Error("Could not advance the split.");
    i = next;
    if (++guard > ids.length + 2) throw new Error("Split stopped early.");
  }
  return chunks;
}

function hardWindows(ids, maxTokens, overlap, decode) {
  const chunks = [];
  let i = 0;
  while (i < ids.length) {
    const end = Math.min(i + maxTokens, ids.length);
    chunks.push({ text: decode(ids.slice(i, end)), tokens: end - i });
    if (end >= ids.length) break;
    i = end - overlap;
  }
  return chunks;
}

function splitEstimate(text, maxTokens, overlapTokens, factor) {
  if (!text) return [];
  if (maxTokens < 1 || overlapTokens < 0 || overlapTokens >= maxTokens) {
    throw new Error("Overlap must be smaller than the token budget.");
  }
  if (!(factor > 0) || !isFinite(factor)) {
    throw new Error("Factor must be a positive finite number.");
  }
  const chars = codePoints(text);
  const maxChars = Math.max(1, Math.round(maxTokens * factor));
  const overlapChars = Math.min(maxChars - 1, Math.round(overlapTokens * factor));
  const chunks = [];
  let i = 0;
  let guard = 0;
  while (i < chars.length) {
    let end = Math.min(i + maxChars, chars.length);
    if (end < chars.length) {
      const minEnd = i + Math.max(1, Math.floor(maxChars * 0.6));
      let nice = -1;
      for (let j = end; j >= minEnd; j--) {
        const soFar = chars.slice(i, j).join("");
        if (/\n\n$/.test(soFar) || /\n$/.test(soFar) || /[.!?]["']?\s$/.test(soFar) || /\s$/.test(soFar)) {
          nice = j;
          break;
        }
      }
      if (nice > i) end = nice;
    }
    const chunkText = chars.slice(i, end).join("");
    chunks.push({ text: chunkText, tokens: estimateTokens(chunkText, factor) });
    if (end >= chars.length) break;
    let next = end - overlapChars;
    if (next <= i) next = i + 1;
    i = next;
    if (++guard > chars.length + 2) break;
  }
  return chunks;
}

function money(amount) {
  if (!isFinite(amount)) return "—";
  if (amount === 0) return "$0";
  if (amount < 0.000001) return "$" + amount.toExponential(2);
  if (amount < 0.01) return "$" + amount.toFixed(6);
  if (amount < 1) return "$" + amount.toFixed(4);
  return "$" + amount.toFixed(2);
}

function estimateCost(inputTokens, outputTokens, priceInPerMillion, priceOutPerMillion) {
  const input = (Number(inputTokens) || 0) * (Number(priceInPerMillion) || 0) / 1e6;
  const output = (Number(outputTokens) || 0) * (Number(priceOutPerMillion) || 0) / 1e6;
  return {
    input,
    output,
    total: input + output,
    inputLabel: money(input),
    outputLabel: money(output),
    totalLabel: money(input + output)
  };
}

module.exports = {
  FACTORS,
  MODEL_LABELS,
  codePoints,
  wordCount,
  estimateTokens,
  factorFor,
  estimateForModel,
  splitExact,
  splitEstimate,
  money,
  estimateCost
};
