import { sql } from "drizzle-orm";
import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const dogs = sqliteTable("dogs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  size: text("size").notNull(),
  // Nombre de la foto en R2. Cambia con cada foto nueva.
  photoId: text("photo_id"),
});

export const applications = sqliteTable("applications", {
  id: text("id").primaryKey(),
  dogId: text("dog_id").notNull().references(() => dogs.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  date: text("date").notNull(),
  nextDate: text("next_date"),
  validity: text("validity"),
}, (table) => [index("applications_dog_id").on(table.dogId)]);

// Lectores con acceso a la cartilla. revoked_at conserva la baja para que
// ni VIEWER_IDS ni una invitación antigua devuelvan el acceso por sí solos.
export const members = sqliteTable("members", {
  userId: text("user_id").primaryKey(),
  email: text("email").notNull(),
  source: text("source").notNull(),
  invitationId: text("invitation_id"),
  createdAt: text("created_at").notNull(),
  revokedAt: text("revoked_at"),
}, (table) => [index("members_email").on(table.email)]);

// Invitaciones creadas desde Cartilla. id es el identificador que viaja en el
// publicMetadata de Clerk; clerk_id es el de la invitación en Clerk.
export const invitations = sqliteTable("invitations", {
  id: text("id").primaryKey(),
  clerkId: text("clerk_id"),
  email: text("email").notNull(),
  status: text("status").notNull(),
  userId: text("user_id"),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [uniqueIndex("invitations_pending_email").on(table.email).where(sql`${table.status} = 'pending'`)]);
