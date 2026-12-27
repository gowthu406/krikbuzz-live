import "dotenv/config";
import mysql from "mysql2/promise";
import { getDbTarget, resolveDbConfig } from "../server/db-config";

function redactUrlSecrets(message: string): string {
  return message
    .replace(/mysql:\/\/[^@\s]+@/gi, "mysql://[REDACTED]@")
    .replace(/password=[^&\s]+/gi, "password=[REDACTED]");
}

async function main() {
  const target = getDbTarget();
  let config;
  try {
    config = resolveDbConfig();
  } catch (err) {
    console.error(`[verify-db] Configuration error for DB_TARGET=${target}:`, err instanceof Error ? err.message : err);
    process.exit(1);
  }

  if (!config) {
    const required = target === "cloud" ? "TIDB_DATABASE_URL" : "DATABASE_URL";
    console.error(`[verify-db] ${required} is not set for DB_TARGET=${target}. Add it to your local .env file and re-run.`);
    process.exit(1);
  }

  console.log(`[verify-db] Target: ${config.target}`);
  console.log(`[verify-db] Host: ${config.hostLabel}`);
  console.log(`[verify-db] Database: ${config.databaseLabel}`);
  console.log(`[verify-db] TLS: ${config.ssl ? `enabled (minVersion=${config.ssl.minVersion}, rejectUnauthorized=${config.ssl.rejectUnauthorized}, ca=${config.caPath})` : "disabled"}`);

  let connection: mysql.Connection | null = null;
  try {
    connection = await mysql.createConnection({
      uri: config.uri,
      connectTimeout: 10_000,
      ...(config.ssl ? { ssl: config.ssl } : {}),
    });

    // Strictly read-only checks — zero schema or data modifications.
    const [infoRows] = await connection.query("SELECT VERSION() AS version, DATABASE() AS database_name, CURRENT_USER() AS current_user_name");
    const info = (infoRows as Array<Record<string, unknown>>)[0] || {};
    const [sslRows] = await connection.query("SHOW STATUS LIKE 'Ssl_cipher'");
    const sslCipher = (sslRows as Array<{ Value?: string }>)[0]?.Value || "(none)";
    const [tableRows] = await connection.query("SHOW TABLES");
    const tables = (tableRows as Array<Record<string, unknown>>)
      .map((row) => String(Object.values(row)[0] || ""))
      .filter(Boolean);

    console.log("[verify-db] Connection: OK");
    console.log(`[verify-db] Server Version: ${String(info.version || "unknown")}`);
    console.log(`[verify-db] Active Database: ${String(info.database_name || "unknown")}`);
    console.log(`[verify-db] Active User: ${String(info.current_user_name || "unknown")}`);
    console.log(`[verify-db] SSL Cipher: ${sslCipher}`);
    console.log(`[verify-db] Existing Tables (${tables.length}): ${tables.length ? tables.join(", ") : "(none yet)"}`);
  } catch (err) {
    const code = (err as { code?: string })?.code || "UNKNOWN";
    const msg = err instanceof Error ? redactUrlSecrets(err.message) : "Unknown connection error";
    console.error(`[verify-db] Connection FAILED (${code}): ${msg}`);
    process.exit(1);
  } finally {
    if (connection) await connection.end().catch(() => undefined);
  }
}

void main();
