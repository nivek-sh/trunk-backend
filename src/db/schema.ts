import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

export const spaces = pgTable('spaces', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export type Space = typeof spaces.$inferSelect
export type NewSpace = typeof spaces.$inferInsert
