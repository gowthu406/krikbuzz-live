import {
  boolean,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

/** Existing Manus OAuth user table; retained for the starter's built-in OAuth flow. */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  teamRole: varchar("teamRole", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

/** Better Auth tables use separate names so existing Manus OAuth identity data is untouched. */
export const authUsers = mysqlTable("auth_user", {
  id: varchar("id", { length: 64 }).primaryKey(),
  name: text("name").notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  emailVerified: boolean("emailVerified").default(false).notNull(),
  image: text("image"),
  role: varchar("role", { length: 20 }).default("fan").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const authSessions = mysqlTable("auth_session", {
  id: varchar("id", { length: 64 }).primaryKey(),
  expiresAt: timestamp("expiresAt").notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: varchar("userId", { length: 64 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
}, (table) => [index("auth_session_user_idx").on(table.userId)]);

export const authAccounts = mysqlTable("auth_account", {
  id: varchar("id", { length: 64 }).primaryKey(),
  accountId: varchar("accountId", { length: 255 }).notNull(),
  providerId: varchar("providerId", { length: 255 }).notNull(),
  userId: varchar("userId", { length: 64 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt"),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [index("auth_account_user_idx").on(table.userId)]);

export const authVerifications = mysqlTable("auth_verification", {
  id: varchar("id", { length: 64 }).primaryKey(),
  identifier: varchar("identifier", { length: 255 }).notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [index("auth_verification_identifier_idx").on(table.identifier)]);

export const matches = mysqlTable("matches", {
  id: varchar("id", { length: 32 }).primaryKey(),
  homeTeam: varchar("homeTeam", { length: 80 }).notNull(),
  awayTeam: varchar("awayTeam", { length: 80 }).notNull(),
  homeAbbr: varchar("homeAbbr", { length: 8 }).notNull(),
  awayAbbr: varchar("awayAbbr", { length: 8 }).notNull(),
  status: mysqlEnum("status", ["live", "finished"]).default("live").notNull(),
  innings: int("innings").default(1).notNull(),
  cycle: int("cycle").default(1).notNull(),
  runs: int("runs").default(0).notNull(),
  wickets: int("wickets").default(0).notNull(),
  legalBalls: int("legalBalls").default(0).notNull(),
  oversLimit: int("oversLimit").default(20).notNull(),
  targetRuns: int("targetRuns"),
  currentOverRuns: int("currentOverRuns").default(0).notNull(),
  currentOverStarted: boolean("currentOverStarted").default(false).notNull(),
  striker: varchar("striker", { length: 80 }).default("R. Sharma").notNull(),
  nonStriker: varchar("nonStriker", { length: 80 }).default("S. Gill").notNull(),
  bowler: varchar("bowler", { length: 80 }).default("P. Cummins").notNull(),
  lastBallSeq: int("lastBallSeq").default(0).notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const balls = mysqlTable("balls", {
  seq: int("seq").autoincrement().primaryKey(),
  matchId: varchar("matchId", { length: 32 }).notNull().references(() => matches.id, { onDelete: "cascade" }),
  cycle: int("cycle").notNull(),
  innings: int("innings").notNull(),
  over: int("over").notNull(),
  ballNo: int("ballNo").notNull(),
  batter: varchar("batter", { length: 80 }).notNull(),
  bowler: varchar("bowler", { length: 80 }).notNull(),
  batterRuns: int("batterRuns").default(0).notNull(),
  extras: int("extras").default(0).notNull(),
  totalRuns: int("totalRuns").default(0).notNull(),
  isWicket: boolean("isWicket").default(false).notNull(),
  isLegal: boolean("isLegal").default(true).notNull(),
  extraType: varchar("extraType", { length: 12 }),
  commentary: text("commentary"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => [index("balls_match_seq_idx").on(table.matchId, table.seq), index("balls_match_over_idx").on(table.matchId, table.cycle, table.innings, table.over)]);

export const predictions = mysqlTable("predictions", {
  id: int("id").autoincrement().primaryKey(),
  matchId: varchar("matchId", { length: 32 }).notNull().references(() => matches.id, { onDelete: "cascade" }),
  cycle: int("cycle").notNull(),
  innings: int("innings").notNull(),
  over: int("over").notNull(),
  userId: varchar("userId", { length: 64 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  userName: varchar("userName", { length: 100 }).notNull(),
  bucket: mysqlEnum("bucket", ["0-5", "6-10", "11+"]).notNull(),
  points: int("points").default(0).notNull(),
  scored: boolean("scored").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("prediction_one_per_over").on(table.matchId, table.cycle, table.innings, table.over, table.userId),
  index("prediction_leaderboard_idx").on(table.matchId, table.userId),
]);

export const chatMessages = mysqlTable("chat_messages", {
  id: int("id").autoincrement().primaryKey(),
  matchId: varchar("matchId", { length: 32 }).notNull().references(() => matches.id, { onDelete: "cascade" }),
  userId: varchar("userId", { length: 64 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  userName: varchar("userName", { length: 100 }).notNull(),
  text: varchar("text", { length: 280 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => [index("chat_match_id_idx").on(table.matchId, table.id)]);

export const favouritePlayers = mysqlTable("favourite_players", {
  id: int("id").autoincrement().primaryKey(),
  userId: varchar("userId", { length: 64 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  playerId: varchar("playerId", { length: 64 }).notNull(),
  playerName: varchar("playerName", { length: 120 }).notNull(),
  country: varchar("country", { length: 80 }),
  role: varchar("role", { length: 80 }),
  playerImg: text("playerImg"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("fav_player_user_unique").on(table.userId, table.playerId),
  index("fav_player_user_idx").on(table.userId),
]);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type AuthUser = typeof authUsers.$inferSelect;
export type Match = typeof matches.$inferSelect;
export type Ball = typeof balls.$inferSelect;
export type Prediction = typeof predictions.$inferSelect;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type FavouritePlayer = typeof favouritePlayers.$inferSelect;
