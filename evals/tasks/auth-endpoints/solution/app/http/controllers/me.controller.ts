import { action } from "@qala/core";

/** GET /me: the calling user. */
export class MeController {
  index = action({ auth: true }, ({ user }) => ({ name: user.name, isAdmin: user.isAdmin }));
}
