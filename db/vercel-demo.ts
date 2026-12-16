import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createSqliteD1 } from "../tests/helpers/sqlite-d1";

function createDemo() {
  const database = createSqliteD1();
  const directory = join(process.cwd(), "drizzle");
  for (const file of readdirSync(directory).filter(name => name.endsWith(".sql")).sort()) {
    database.sqlite.exec(readFileSync(join(directory, file), "utf8"));
  }
  return database.d1;
}

// Pool only within this warm Node instance. Never provide storage for a live tenant.
const state = globalThis as typeof globalThis & { morphPreview?: ReturnType<typeof createDemo> };
export const env = {
  get DB() {
    if (process.env.MORPH_AUTH_MODE !== "demo" || process.env.MORPH_GATEWAY_URL ||
        process.env.MORPH_AI_PLANNER_ENABLED !== "false") {
      throw new Error("This preview requires the offline demo configuration.");
    }
    return state.morphPreview ??= createDemo();
  },
};
