import type { Context } from "@qala/core";
import { env } from "../.qala/env.gen";

export type AppUser = { name: string; isAdmin: boolean };

/** Who is calling: the API token is a regular user, the admin token an admin. */
export async function authenticate(ctx: Context): Promise<AppUser | null> {
  const token = ctx.bearer();
  if (token === env.ADMIN_TOKEN) return { name: "admin", isAdmin: true };
  if (token === env.API_TOKEN) return { name: "api", isAdmin: false };
  return null;
}
