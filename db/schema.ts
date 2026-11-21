import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const dogs = sqliteTable("dogs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  size: text("size").notNull(),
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
