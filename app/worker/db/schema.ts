import { relations } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// ------------------------------------------------------------ Better Auth tables

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  username: text("username").unique(),
  displayUsername: text("display_username"),
  role: text("role").notNull().default("student"),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [
    index("idx_session_user_id").on(t.userId),
    index("idx_session_expires_at").on(t.expiresAt),
  ],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("idx_account_user_id").on(t.userId),
    uniqueIndex("idx_account_provider_account").on(t.providerId, t.accountId),
    index("idx_account_user_provider").on(t.userId, t.providerId),
  ],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("idx_verification_identifier").on(t.identifier),
    index("idx_verification_expires_at").on(t.expiresAt),
  ],
);

export const jwks = sqliteTable("jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  alg: text("alg"),
  crv: text("crv"),
});

// ------------------------------------------------------------ Domain tables

export const students = sqliteTable(
  "students",
  {
    id: text("id").primaryKey(),
    username: text("username").notNull().unique(),
    prn: text("prn"),
    email: text("email"),
    authUserId: text("auth_user_id"),
    name: text("name").notNull(),
    initials: text("initials").notNull().default(""),
    branch: text("branch").notNull(),
    year: text("year").notNull(),
    roll: text("roll").notNull(),
    phone: text("phone"),
    role: text("role", { enum: ["student", "admin", "scorer"] }).notNull().default("student"),
    mustChangePassword: integer("must_change_password").notNull().default(1),
    claimedAt: integer("claimed_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("idx_students_branch").on(t.branch), index("idx_students_role").on(t.role)],
);

export const sportFormats = sqliteTable(
  "sport_formats",
  {
    code: text("code").primaryKey(),
    label: text("label").notNull(),
    sport: text("sport").notNull(),
    squadSize: integer("squad_size").notNull(),
    kind: text("kind", { enum: ["team", "duo", "single"] }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("idx_sport_formats_sport").on(t.sport)],
);

export const teams = sqliteTable(
  "teams",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    formatCode: text("format_code")
      .notNull()
      .references(() => sportFormats.code),
    sport: text("sport").notNull(),
    branch: text("branch").notNull(),
    captainId: text("captain_id")
      .notNull()
      .references(() => students.id),
    status: text("status", { enum: ["forming", "full", "closed"] }).notNull().default("forming"),
    note: text("note"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("idx_teams_branch").on(t.branch),
    index("idx_teams_sport").on(t.sport),
    index("idx_teams_captain").on(t.captainId),
    index("idx_teams_format").on(t.formatCode),
  ],
);

export const teamMembers = sqliteTable(
  "team_members",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    userId: text("user_id")
      .notNull()
      .references(() => students.id),
    isCaptain: integer("is_captain").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.userId] }),
    index("idx_team_members_user").on(t.userId),
  ],
);

export const joinRequests = sqliteTable(
  "join_requests",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id),
    status: text("status", { enum: ["pending", "approved", "declined"] }).notNull().default("pending"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("idx_join_requests_team").on(t.teamId),
    index("idx_join_requests_student").on(t.studentId),
    index("idx_join_requests_team_student").on(t.teamId, t.studentId),
  ],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

export const authSchema = {
  user,
  session,
  account,
  verification,
  jwks,
  userRelations,
  sessionRelations,
  accountRelations,
};

export const schema = {
  ...authSchema,
  students,
  sportFormats,
  teams,
  teamMembers,
  joinRequests,
};

export type AuthUserRow = typeof user.$inferSelect;
export type AuthSessionRow = typeof session.$inferSelect;
export type AuthAccountRow = typeof account.$inferSelect;
export type StudentRow = typeof students.$inferSelect;
export type FormatRow = typeof sportFormats.$inferSelect;
export type TeamRow = typeof teams.$inferSelect;
export type TeamMemberRow = typeof teamMembers.$inferSelect;
export type JoinRequestRecord = typeof joinRequests.$inferSelect;
