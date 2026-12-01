import { action, json, t } from "@qala/core";
import { EmailService } from "../../application/email.service";

export class EmailsController {
  constructor(private readonly emails: EmailService) {}

  store = action({ body: t.object({ to: t.email(), subject: t.string({ min: 1, max: 200 }) }), auth: true }, async ({ body }) => json(await this.emails.send(body.to, body.subject), 202));
  show = action({ params: { id: t.string({ pattern: /^[0-9]{1,18}$/ }) }, auth: true }, ({ id }) => this.emails.status(id));
}
