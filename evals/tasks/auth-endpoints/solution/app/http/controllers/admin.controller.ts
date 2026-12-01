import { ForbiddenError, get } from "@qala/core";
import { StatsService } from "../../application/stats.service";

/** /admin: admins only (403 for other users, 401 when anonymous). */
export class AdminController {
  constructor(private readonly stats: StatsService) {}

  overview = get("/stats", { auth: true }, ({ user }) => {
    if (!user.isAdmin) throw new ForbiddenError("Admins only");
    return this.stats.notes();
  });
}
