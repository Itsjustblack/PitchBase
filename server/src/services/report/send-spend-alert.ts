import { spendText } from "@/contracts/spend";
import type { Db } from "@/core/db";
import type { Mailer } from "@/core/integrations/mail";
import { wasTold } from "@/repository/notice";
import { listAdminIds } from "@/repository/user";
import { notify, type EmailBody } from "@/services/notice/notify";
import { DAY, monthName, monthRange, spend } from "@/services/report/utils";

type Deps = { db: Db; mail: Mailer; clientUrl: string };

/** Tells each admin once that a month's AI cost has passed the limit. It blocks nothing. */
export async function sendSpendAlert(deps: Deps, limitUsd: number, now = new Date()) {
  const admins = await listAdminIds(deps.db);
  // The second look catches a limit passed just before a month ended while the server was down.
  for (const at of [now, new Date(now.getTime() - 7 * DAY)]) {
    const month = monthRange(at);
    const eventKey = `ai-spend:${month.from.toISOString()}`;
    if (month.to <= now && (await wasTold(deps.db, admins, eventKey))) continue;
    const total = await spend(deps.db, month);
    if (total.usd <= limitUsd) continue;
    const monthStr = monthName(month.from);
    const limit = `$${limitUsd.toFixed(2)}`;
    const message = `AI cost for ${monthStr} has passed ${limit}: ${spendText(total)} so far.`;
    const email: EmailBody = {
      subject: `AI cost for ${monthStr} passed ${limit}`,
      intro: `AI cost for ${monthStr} has passed the ${limit} limit.`,
      facts: [
        ["Month", monthStr],
        ["Limit", limit],
        ["Spent so far", spendText(total)],
      ],
    };
    await notify(deps, admins, { eventKey, message, path: "/proposals", email });
  }
}
