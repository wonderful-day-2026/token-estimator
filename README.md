# token-estimator

A small library that estimates how many tokens a prompt will use, and splits text that is too long for one request. The logic matches the estimate path of the [PC Tools Online Token Counter](https://pctoolsonline.com/tools/token-counter.html).

It does **not** ship a model vocabulary. For Llama, Mistral, Qwen, Phi, DeepSeek, Gemma, Claude, Gemini, and Grok, the live counter also uses this character divisor, not that model's tokenizer. Use it as a size check before you fill a context window. Do not use it for an API bill.

## How the estimate works

1. Count Unicode characters with `Array.from(text)`, so a Chinese character or an emoji is one character, not a UTF-16 surrogate pair.
2. Divide by a fixed factor and round, with a minimum of 1 for any non-empty string.

| Model names | Characters per token |
| --- | ---: |
| Llama, Mistral, Qwen, DeepSeek, Gemma, Claude, Gemini, Grok | 4 |
| Phi | 3.6 |
| Generic English | 4.2 |

These factors are the ones the live page uses (checked 2026-12-04). Being off by about 10 to 15 percent is expected. Chinese and Japanese are often further off than English. A chat request also adds a small formatting overhead per message; this library does not add it. It also does not count image tokens or tool-schema tokens.

The live page documents one worked example: a 60-word English paragraph of 340 characters is 68 tokens on OpenAI's `o200k_base` and `cl100k_base`. A 4-characters-per-token guess says 85. Close enough for planning, wrong for a bill.

## Install and use

```js
const { estimateForModel, splitEstimate, factorFor } = require("token-estimator");

const { tokens, label } = estimateForModel(prompt, "llama");
// e.g. "Llama / Mistral estimate": 85 tokens

if (tokens > 8192) {
  const chunks = splitEstimate(prompt, 8192, 200, factorFor("llama"));
  // each item is { text, tokens }
}
```

The cutter prefers a blank line, then a line break, then a sentence end, then a space. It will not give back more than about 40 percent of the chunk to find one. Overlap is copied onto the next chunk so a cut sentence still has its ending. If a single word is longer than the budget, that word is cut on a character boundary in the estimate path.

```bash
npm test
node examples/estimate.js "Paste a prompt here"
MODEL=phi node examples/estimate.js "Paste a prompt here"
```

## What this package does not do

The live Token Counter can also give an **exact** count for OpenAI models. It loads [gpt-tokenizer](https://github.com/niieani/gpt-tokenizer) 4.1.2 and runs the `o200k_base` or `cl100k_base` merge tables in the tab (about 4 MB and 1.6 MB). Those tables are not included here.

If you already have `encode` and `decode` functions, you can reuse the same splitter:

```js
const { splitExact } = require("token-estimator");
const chunks = splitExact(prompt, 8192, 200, encode, decode);
```

On the live page, a string that looks like a special token, such as `<|endoftext|>`, is counted as ordinary text, not as a control token. A chat-template wrapper still has to be counted by the runner you actually use (Ollama, LM Studio, the API usage field). Near the limit, trust that runner, not this estimate.

A dollar sketch is only arithmetic: tokens times the price you typed, divided by one million. It does not look a price up, and it does not include cached input, batch, images, or tool definitions.

## License

MIT. See `LICENSE`.
