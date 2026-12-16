import { relations } from "drizzle-orm";
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(),
  email: text("email").notNull(),
  displayName: text("display_name"),
  role: text("role").notNull().default("user"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const customerPackages = pgTable("customer_packages", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  durationDays: integer("duration_days").notNull().default(30),
  priceLabel: text("price_label").notNull().default("₺299 / Ay"),
  allowedCategories: jsonb("allowed_categories").$type<string[]>().notNull().default([]),
  allowedSubCategories: jsonb("allowed_sub_categories").$type<string[]>().notNull().default([]),
  allowedFeatures: jsonb("allowed_features").$type<string[]>().notNull().default([]),
  maxDevices: integer("max_devices").notNull().default(2),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  uid: text("uid").unique(),
  customerCode: text("customer_code").notNull().unique(),
  username: text("username").unique(),
  passwordHash: text("password_hash"),
  fullName: text("full_name").notNull(),
  email: text("email"),
  phone: text("phone"),
  packageName: text("package_name").notNull().default("Standart"),
  status: text("status").notNull().default("active"), // active | suspended | expired
  startsAt: timestamp("starts_at").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
  allowedCategories: jsonb("allowed_categories").$type<string[]>().notNull().default([]),
  allowedSubCategories: jsonb("allowed_sub_categories").$type<string[]>().notNull().default([]),
  allowedFeatures: jsonb("allowed_features").$type<string[]>().notNull().default([]),
  maxDevices: integer("max_devices").notNull().default(2),
  notes: text("notes"),
  lastSeenAt: timestamp("last_seen_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const customerSessions = pgTable("customer_sessions", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id")
    .references(() => customers.id, { onDelete: "cascade" })
    .notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  deviceLabel: text("device_label"),
  ipAddress: text("ip_address"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const streams = pgTable("streams", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  normalizedTitle: text("normalized_title"),
  sourceUrl: text("source_url").notNull(),
  backupUrl: text("backup_url"),
  category: text("category").notNull().default("Live TV"),
  subCategory: text("sub_category"),
  platformGroup: text("platform_group"),
  streamType: text("stream_type").default("HLS"),
  posterUrl: text("poster_url"),
  logoUrl: text("logo_url"),
  backdropUrl: text("backdrop_url"),
  description: text("description"),
  channelGroup: text("channel_group"),
  country: text("country"),
  isForeign: boolean("is_foreign").notNull().default(false),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  isActive: boolean("is_active").notNull().default(true),
  status: text("status").default("active"),
  quarantineReason: text("quarantine_reason"),
  failureCount: integer("failure_count").notNull().default(0),
  healthScore: integer("health_score").notNull().default(100),
  manualLock: boolean("manual_lock").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(999),
  referer: text("referer"),
  seriesTitle: text("series_title"),
  season: integer("season"),
  episode: integer("episode"),
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const adminKvStore = pgTable("admin_kv_store", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const agentRuns = pgTable("agent_runs", {
  id: serial("id").primaryKey(),
  agentId: text("agent_id").notNull(),
  tabScope: text("tab_scope").notNull(),
  status: text("status").notNull().default("completed"),
  fixedCount: integer("fixed_count").notNull().default(0),
  scannedCount: integer("scanned_count").notNull().default(0),
  summary: text("summary").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().default({}),
  triggerMode: text("trigger_mode").notNull().default("manual"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const customersRelations = relations(customers, ({ many }) => ({
  sessions: many(customerSessions),
}));

export const customerSessionsRelations = relations(customerSessions, ({ one }) => ({
  customer: one(customers, {
    fields: [customerSessions.customerId],
    references: [customers.id],
  }),
}));
