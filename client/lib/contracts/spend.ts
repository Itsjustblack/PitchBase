/** AI cost over a period; calls we have no price for are counted apart, not as $0. */
export type Spend = { usd: number; unknownCalls: number };

/** Reply of GET /api/ai-spend; null means it could not be read. */
export type AiSpend = { month: Spend | null; allTime: Spend | null };

export function spendText(spend: Spend | null) {
  if (!spend) return "unknown";
  const { usd, unknownCalls } = spend;
  const money = usd > 0 && usd < 0.01 ? "under $0.01" : `$${usd.toFixed(2)}`;
  return unknownCalls ? `${money}, plus ${unknownCalls} ${unknownCalls === 1 ? "call" : "calls"} of unknown cost` : money;
}
