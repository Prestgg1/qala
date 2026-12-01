Add an admin role and two authenticated endpoints.

- Add a required environment variable `ADMIN_TOKEN` (a string), next to the existing `API_TOKEN`.
- Authentication (bearer token, `Authorization: Bearer <token>`):
  - the `API_TOKEN` token is the user `{ name: "api", isAdmin: false }`
  - the `ADMIN_TOKEN` token is the user `{ name: "admin", isAdmin: true }`
  - anything else is anonymous
- `GET /me` → 200 `{ "name": ..., "isAdmin": ... }` for the calling user; 401 when anonymous.
- `GET /admin/stats` → 200 `{ "notes": <number of notes>, "done": <number of notes with done = true> }` for the admin;
  403 for a signed-in user who is not an admin; 401 when anonymous.
- The existing `/notes` endpoints must keep working, with either token.
