import { Database, provide, type Provider } from "@qala/core";
import { Jobs } from "@qala/jobs";
import { SendEmail } from "./application/jobs/send-email.job";

export const providers: Provider[] = [provide(Jobs, (c) => new Jobs(c.get(Database), [SendEmail]))];
