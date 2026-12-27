import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { SignJWT, jwtVerify } from "jose";
import { eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { getDb } from "../db";
import { authAccounts, authSessions, authUsers, authVerifications } from "../../drizzle/schema";

const DEV_AUTH_SECRET = "krikbuzz-local-preview-secret-keep-out-of-production-2026";
const APP_AUTH_SECRET = process.env.APP_AUTH_SECRET || (process.env.NODE_ENV === "production" ? "" : DEV_AUTH_SECRET);
const ISSUER = "krikbuzz-live";
const AUDIENCE = "krikbuzz-api";

if (!APP_AUTH_SECRET) {
  throw new Error("APP_AUTH_SECRET must be configured before production startup");
}

const secretBytes = new TextEncoder().encode(APP_AUTH_SECRET);

function createAuth(db: NonNullable<Awaited<ReturnType<typeof getDb>>>) {
  return betterAuth({
    appName: "Krikbuzz Live",
    basePath: "/api/internal-auth",
    ...(process.env.BETTER_AUTH_URL ? { baseURL: process.env.BETTER_AUTH_URL } : {}),
    secret: APP_AUTH_SECRET,
    database: drizzleAdapter(db, {
      provider: "mysql",
      schema: {
        user: authUsers,
        session: authSessions,
        account: authAccounts,
        verification: authVerifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "fan", input: false },
      },
    },
    advanced: {
      trustedProxyHeaders: true,
      defaultCookieAttributes: {
        sameSite: "none",
        secure: true,
        httpOnly: true,
      },
    },
  });
}

let authPromise: Promise<ReturnType<typeof createAuth>> | null = null;

export async function getAppAuth() {
  if (!authPromise) {
    authPromise = (async () => {
      const db = await getDb();
      if (!db) throw new Error("Database is unavailable");
      return createAuth(db);
    })();
  }
  return authPromise;
}

export type AppIdentity = {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
};

export async function issueAppToken(user: AppIdentity): Promise<string> {
  return new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secretBytes);
}

export async function authenticateBearer(header: string | undefined): Promise<AppIdentity | null> {
  const match = header?.match(/^Bearer\s+([^\s]+)$/i);
  if (!match) return null;

  try {
    const { payload } = await jwtVerify(match[1], secretBytes, { issuer: ISSUER, audience: AUDIENCE });
    if (typeof payload.sub !== "string") return null;
    const db = await getDb();
    if (!db) return null;
    const [user] = await db.select().from(authUsers).where(eq(authUsers.id, payload.sub)).limit(1);
    if (!user || (user.role !== "fan" && user.role !== "admin")) return null;
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  } catch {
    return null;
  }
}

export async function ensureDevelopmentAdmin() {
  const email = (process.env.ADMIN_EMAIL || "admin@krikbuzz.local").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || (process.env.NODE_ENV === "production" ? undefined : "KrikbuzzAdmin!2026");
  if (!password) {
    console.warn("[Krikbuzz] Admin seed skipped: configure ADMIN_EMAIL and ADMIN_PASSWORD for production.");
    return;
  }

  const db = await getDb();
  if (!db) throw new Error("Database is unavailable while seeding admin");
  const [existing] = await db.select().from(authUsers).where(eq(authUsers.email, email)).limit(1);
  if (existing) {
    if (existing.role !== "admin") {
      await db.update(authUsers).set({ role: "admin" }).where(eq(authUsers.id, existing.id));
    }
    return;
  }

  const auth = await getAppAuth();
  const result = await auth.api.signUpEmail({
    body: { name: "Krikbuzz Admin", email, password },
  });
  if (!result.user?.id) throw new Error("Better Auth did not return the seeded admin user");
  await db.update(authUsers).set({ role: "admin" }).where(eq(authUsers.id, result.user.id));
}
