// USD per million tokens, input then output; checked 2026-12-30 on platform.claude.com/docs/en/about-claude/pricing.
function price(model: string, inputTokens: number): [number, number] | null {
  // Haiku 5.5 charges more for prompts over 100,000 tokens.
  if (model.startsWith("claude-haiku-5-5")) return inputTokens > 100_000 ? [0.5, 2.5] : [0.1, 0.5];
  if (model.startsWith("claude-sonnet-5-6")) return [2, 10];
  return null;
}

/** null when we have no price for the model, so it shows as unknown rather than free. */
export function costUsd(model: string, inputTokens: number, outputTokens: number) {
  const rate = price(model, inputTokens);
  return rate && (inputTokens * rate[0] + outputTokens * rate[1]) / 1_000_000;
}
