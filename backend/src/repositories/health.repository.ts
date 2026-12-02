import { sql } from "drizzle-orm";
import { db } from "../db/client";

// Data layer: the only place that talks to the database.
export async function pingDatabase(): Promise<void> {
  await db.execute(sql`select 1`);
}
