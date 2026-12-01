Add a background email queue using `@qala/jobs` (PostgreSQL-backed; see the jobs guide in the Qala docs).

- A job named `send-email` with the payload `{ to: string, subject: string }`. It "sends" the email by inserting a row
  into a new `sent_emails` table with `to`, `subject` and `attempt` (the attempt number that succeeded, starting at 1).
  - If the subject contains `flaky`, the first attempt throws an error; later attempts succeed.
  - If the subject contains `always-fail`, every attempt throws.
  - At most 3 attempts per job. The first retry must happen within about 1 second of the failure (use a short retry
    backoff, e.g. 200 ms).
- A worker processes jobs inside the running app (on Bun and in the native binary).
- `POST /emails` with JSON `{ "to": "<email>", "subject": "<1-200 characters>" }` enqueues the job and responds
  **202** with `{ "id": "<job id>" }`. Invalid input → 422.
- `GET /emails/:id` → `{ "id": "<job id>", "status": "pending" | "running" | "completed" | "dead", "attempts": <number> }`
  read from the job queue; 404 for an unknown id.
- `GET /sent-emails` → a JSON array of `{ "to", "subject", "attempt" }` for every row of `sent_emails`, oldest first.
- All three endpoints require the `API_TOKEN` bearer token (401 without it).

Add the migrations for the jobs table and `sent_emails`.
