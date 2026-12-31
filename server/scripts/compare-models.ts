import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { costUsd } from "@/services/drafting/cost";
import { draftPrompt, SYSTEM } from "@/services/drafting/prompt";
import { writeDraft, type Outcome } from "@/services/drafting/write";
import { anthropicClaude } from "@/core/integrations/claude";
import { INPUTS, RED_FLAGS } from "./compare-inputs";

// Written before any run, so the result cannot move the mark.
const PASS_MARK = "Pass: no invented fact in any of the 5 drafts. A person reads every draft; the number check and the red-flag words only help.";
const MODELS = ["claude-haiku-5-5", "claude-sonnet-5-6"];
const RESULTS = new URL("../../docs/model-comparison-results.md", import.meta.url);

/** Rough cost of the run: 3 characters a token, plus the reply format's own tokens. */
function estimate(outputTokens: number, callsPerInput: number) {
  let total = 0;
  for (const model of MODELS) {
    for (const input of INPUTS) {
      const inputTokens = Math.ceil((SYSTEM.length + draftPrompt(input).length) / 3) + 500;
      total += callsPerInput * costUsd(model, inputTokens, outputTokens)!;
    }
  }
  return total;
}

async function main() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return console.log("Set ANTHROPIC_API_KEY in server/.env first. Nothing was called.");
  console.log(PASS_MARK);
  console.log(`\nThis calls ${MODELS.join(" and ")} on ${INPUTS.length} inputs and costs real money.`);
  console.log(`Likely cost: $${estimate(2000, 1).toFixed(2)}. Worst case (long replies, every draft retried): $${estimate(16_000, 2).toFixed(2)}.`);
  if (!process.stdin.isTTY) return console.log("Stopped: run it in a terminal so you can confirm. Nothing was called.");
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question('Type "yes" to run: ');
  prompt.close();
  if (answer.trim() !== "yes") return console.log("Stopped. Nothing was called.");

  const rows: string[] = [];
  const drafts: string[] = [];
  for (const model of MODELS) {
    const claude = anthropicClaude(key, { extract: model, draft: model });
    for (const input of INPUTS) {
      const outcomes: Outcome[] = [];
      let cost = 0;
      const started = Date.now();
      let text: string;
      let flags: string[] = [];
      let fellBack = "";
      try {
        const result = await writeDraft(claude, input, async (reply, outcome) => {
          outcomes.push(outcome);
          if (reply) cost += costUsd(model, reply.usage.input_tokens, reply.usage.output_tokens) ?? 0;
        });
        text = JSON.stringify(result.content, null, 2);
        flags = RED_FLAGS.filter((flag) => text.toLowerCase().includes(flag.toLowerCase()));
        fellBack = result.failed.join(", ");
      } catch (error) {
        text = `Failed: ${(error as Error).message}`;
      }
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      const failures = outcomes.filter((o) => o === "number_check").length;
      const other = outcomes.filter((o) => o !== "ok" && o !== "number_check").join(", ");
      const row = `| ${input.name} | ${model} | ${failures} | ${fellBack || "-"} | ${flags.join(", ") || "-"} | ${other || "-"} | $${cost.toFixed(5)} | ${seconds} | | |`;
      rows.push(row);
      drafts.push(`## ${input.name}: ${model}\n\n\`\`\`json\n${text}\n\`\`\``);
      console.log(row);
    }
  }
  const head = "| Input | Model | Number-check failures | Sections left as form text | Red flags | Other failures | Cost | Seconds | Invented facts (you) | Edits needed (you) |";
  const table = `${head}\n|${"---|".repeat(10)}\n${rows.join("\n")}`;
  writeFileSync(RESULTS, `# Model comparison, run ${new Date().toISOString().slice(0, 10)}\n\n${PASS_MARK}\n\n${table}\n\n${drafts.join("\n\n")}\n`);
  console.log(`\n${table}\n\nSaved to docs/model-comparison-results.md`);
}

await main();
