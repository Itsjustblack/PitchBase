import Anthropic from "@anthropic-ai/sdk";

/** What the call is for; picks the model, so a service never names one itself. */
export type Purpose = "extract" | "draft";

/** A Messages request without the model, which comes from the purpose instead. */
export type ClaudeRequest = Omit<Anthropic.MessageCreateParamsNonStreaming, "model"> & { purpose: Purpose };
export type Claude = (request: ClaudeRequest) => Promise<Anthropic.Message>;

// No hidden retries: one click is one call, and two tries end inside the 2 minutes before Retry.
const TIMEOUT_MS = 55_000;

export function anthropicClaude(apiKey: string, models: Record<Purpose, string>): Claude {
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: TIMEOUT_MS });
  return ({ purpose, ...request }) => client.messages.create({ ...request, model: models[purpose] });
}
