import { resource } from "@qala/core";
import { Note } from "../../domain/note";

/** /notes: paginated, filterable CRUD validated by the model; writes need a user (app/auth.ts). */
export const NotesController = resource(Note, { filters: ["done", "priority"], defaultOrder: ["createdAt", "desc"], auth: true });
