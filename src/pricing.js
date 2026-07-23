// USD per million tokens. These are editable estimates, not billing data.
// Most-specific patterns must come first.
export const DEFAULT_PRICES = [
  { match: /claude.*opus/i, input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  { match: /claude.*sonnet/i, input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  { match: /claude.*haiku/i, input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  { match: /o[134]-mini/i, input: 1.1, output: 4.4, cacheRead: 0.55, cacheWrite: 1.1 },
  { match: /gpt-5\.4/i, input: 2.5, output: 15, cacheRead: 0.25, cacheWrite: 2.5 },
  { match: /gpt-5\.[23].*codex/i, input: 1.75, output: 14, cacheRead: 0.175, cacheWrite: 1.75 },
  { match: /gpt-5\.[23]/i, input: 1.75, output: 14, cacheRead: 0.175, cacheWrite: 1.75 },
  { match: /gpt-5/i, input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 1.25 },
  { match: /gpt-4\.1/i, input: 2, output: 8, cacheRead: 0.5, cacheWrite: 2 },
  { match: /gpt-4o-mini/i, input: 0.15, output: 0.6, cacheRead: 0.075, cacheWrite: 0.15 },
  { match: /gpt-4o/i, input: 2.5, output: 10, cacheRead: 1.25, cacheWrite: 2.5 }
];

export function priceFor(model = '', custom = {}) {
  const override = custom[model];
  if (override) return override;
  const found = DEFAULT_PRICES.find(p => p.match.test(model));
  return found || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
}

export function estimateCost(usage, model, custom) {
  const p = priceFor(model, custom);
  return ((usage.input || 0) * p.input + (usage.output || 0) * p.output +
    (usage.cacheRead || 0) * p.cacheRead + (usage.cacheWrite || 0) * p.cacheWrite) / 1_000_000;
}
