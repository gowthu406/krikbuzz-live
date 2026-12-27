import fs from "node:fs";
import path from "node:path";

export type DbTarget = "local" | "cloud";

export type DbSslConfig = {
  minVersion: "TLSv1.2";
  rejectUnauthorized: true;
  ca?: string;
};

export type ResolvedDbConfig = {
  target: DbTarget;
  uri: string;
  hostLabel: string;
  databaseLabel: string;
  ssl?: DbSslConfig;
  caPath?: string;
};

function parseSafeLabels(uri: string): { hostLabel: string; databaseLabel: string } {
  try {
    const parsed = new URL(uri);
    const port = parsed.port ? `:${parsed.port}` : "";
    return {
      hostLabel: `${parsed.hostname}${port}`,
      databaseLabel: parsed.pathname.replace(/^\//, "") || "(default)",
    };
  } catch {
    return { hostLabel: "(invalid URL)", databaseLabel: "(unknown)" };
  }
}

export function getDbTarget(env: NodeJS.ProcessEnv = process.env): DbTarget {
  const raw = String(env.DB_TARGET || "local").trim().toLowerCase();
  return raw === "cloud" || raw === "tidb" ? "cloud" : "local";
}

function loadCaCertificate(rawCaPath: string | undefined): { ca: string; resolvedPath: string } {
  const trimmed = (rawCaPath || "").trim();
  if (!trimmed) {
    throw new Error(
      "TIDB_SSL_CA is required when DB_TARGET=cloud. Set TIDB_SSL_CA to the path of your downloaded TiDB Cloud CA certificate (.pem).",
    );
  }
  const resolvedPath = path.isAbsolute(trimmed)
    ? trimmed
    : path.resolve(process.cwd(), trimmed);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`TiDB Cloud CA certificate file not found at: ${resolvedPath}`);
  }
  const ca = fs.readFileSync(resolvedPath, "utf8");
  if (!ca.includes("BEGIN CERTIFICATE")) {
    throw new Error(`File at ${resolvedPath} does not appear to be a valid PEM certificate.`);
  }
  return { ca, resolvedPath };
}

/**
 * Resolves the active MySQL / TiDB Cloud connection configuration without
 * exposing credentials in logs or modifying local DATABASE_URL behaviour.
 */
export function resolveDbConfig(env: NodeJS.ProcessEnv = process.env): ResolvedDbConfig | null {
  const target = getDbTarget(env);

  if (target === "cloud") {
    const uri = (env.TIDB_DATABASE_URL || "").trim();
    if (!uri) {
      return null;
    }
    const { ca, resolvedPath } = loadCaCertificate(env.TIDB_SSL_CA);
    const { hostLabel, databaseLabel } = parseSafeLabels(uri);
    return {
      target: "cloud",
      uri,
      hostLabel,
      databaseLabel,
      caPath: resolvedPath,
      ssl: {
        minVersion: "TLSv1.2",
        rejectUnauthorized: true,
        ca,
      },
    };
  }

  const uri = (env.DATABASE_URL || "").trim();
  if (!uri) return null;
  const { hostLabel, databaseLabel } = parseSafeLabels(uri);

  // Optional TLS for local/custom DATABASE_URL only if explicitly provided
  const optionalCa = (env.DB_SSL_CA || "").trim();
  if (optionalCa) {
    const { ca, resolvedPath } = loadCaCertificate(optionalCa);
    return {
      target: "local",
      uri,
      hostLabel,
      databaseLabel,
      caPath: resolvedPath,
      ssl: {
        minVersion: "TLSv1.2",
        rejectUnauthorized: true,
        ca,
      },
    };
  }

  return {
    target: "local",
    uri,
    hostLabel,
    databaseLabel,
  };
}
