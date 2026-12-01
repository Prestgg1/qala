Add a `priority` to notes, with a migration that can be rolled back.

- `priority`: an integer from 0 to 5, default 0.
- Add it with a **new** migration (do not edit `0001_create_notes.sql`). `qala migrate:rollback` must undo exactly that
  migration (the `notes` table stays, the `priority` column is dropped), and `qala migrate` must then apply it again.
- `POST /notes` and `PATCH /notes/:id` accept `priority`; values outside 0–5 or non-integers → 422. Notes created
  without it get 0.
- Notes returned by the API include `priority`.
- `GET /notes?priority=3` returns only the notes with that priority.
