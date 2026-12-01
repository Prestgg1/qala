import { action } from "@qala/core";
import { EmailService } from "../../application/email.service";

export class SentEmailsController {
  constructor(private readonly emails: EmailService) {}

  index = action({ auth: true }, () => this.emails.sent());
}
