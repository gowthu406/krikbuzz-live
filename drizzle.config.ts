import "dotenv/config";
import { defineConfig } from "drizzle-kit";
import { getDbTarget, resolveDbConfig } from "./server/db-config";

const target = getDbTarget();
const config = resolveDbConfig();

if (!config) {
  const requiredVar = target === "cloud" ? "TIDB_DATABASE_URL" : "DATABASE_URL";
  throw new Error(`${requiredVar} is required to run drizzle commands for DB_TARGET=${target}`);
}

export default defineConfig({
  schema: "./drizzle/schema.ts",
  out: "./drizzle",
  dialect: "mysql",
  dbCredentials: {
    url: config.uri,
    ...(config.ssl ? { ssl: config.ssl } : {}),
  },
});
