import { cors, Logger, requestLogger, securityHeaders, type App, type ErrorHandler, type Middleware } from "@qala/core";
import { Jobs } from "@qala/jobs";
import { env } from "../.qala/env.gen";

/** Global HTTP pipeline: middleware for every request and the app-wide error handler. */
export const kernel: { middleware?: Middleware[]; onError?: ErrorHandler; exposeErrors?: boolean } = {
  middleware: [requestLogger(new Logger(env.LOG_LEVEL)), cors(), securityHeaders()],
  exposeErrors: env.LOG_LEVEL === "debug",
};

/** Runs the job worker in every process; retries start 200 ms after a failure. */
export function onStart(app: App, _process: { primary: boolean }): void {
  app.container.get(Jobs).start(app, { backoff: 200, pollInterval: 100 });
}
