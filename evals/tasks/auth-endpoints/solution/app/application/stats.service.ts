import { Database } from "@qala/core";
import { Note } from "../domain/note";

export class StatsService {
  constructor(private readonly db: Database) {}

  async notes(): Promise<{ notes: number; done: number }> {
    const notes = this.db.table(Note);
    return { notes: await notes.count(), done: await notes.count({ done: true }) };
  }
}
