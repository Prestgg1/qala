import { Database, t } from "@qala/core";
import { defineJob } from "@qala/jobs";

/** "Sends" an email by recording it; subjects with "flaky" fail once, "always-fail" always. */
export const SendEmail = defineJob(
  "send-email",
  t.object({ to: t.string(), subject: t.string() }),
  async (payload, job) => {
    if (payload.subject.includes("always-fail")) throw new Error("mail server rejected the message");
    if (payload.subject.includes("flaky") && job.attempt === 1) throw new Error("mail server timed out");
    await job.container.get(Database).execute(`insert into sent_emails ("to", subject, attempt) values ($1, $2, $3)`, [payload.to, payload.subject, job.attempt]);
  },
  { maxAttempts: 3 },
);
