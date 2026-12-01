import { Database, NotFoundError } from "@qala/core";
import { Jobs } from "@qala/jobs";
import { SendEmail } from "./jobs/send-email.job";

export type EmailStatus = { id: string; status: string; attempts: number };
export type SentEmail = { to: string; subject: string; attempt: number };

export class EmailService {
  constructor(
    private readonly db: Database,
    private readonly jobs: Jobs,
  ) {}

  async send(to: string, subject: string): Promise<{ id: string }> {
    return { id: await this.jobs.enqueue(SendEmail, { to, subject }) };
  }

  async status(id: string): Promise<EmailStatus> {
    const rows = await this.db.query("select id::text as id, status, attempts from qala_jobs where id = $1::bigint and name = 'send-email'", [id]);
    const row = rows[0];
    if (row === undefined) throw new NotFoundError("Email not found");
    return { id: String(row.id), status: String(row.status), attempts: Number(row.attempts) };
  }

  async sent(): Promise<SentEmail[]> {
    const rows = await this.db.query(`select "to", subject, attempt from sent_emails order by id`);
    return rows.map((r) => ({ to: String(r.to), subject: String(r.subject), attempt: Number(r.attempt) }));
  }
}
