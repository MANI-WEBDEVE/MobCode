import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  photoUrl: text('photo_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const codeFiles = pgTable(
  'code_files',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    path: text('path').notNull(),
    name: text('name').notNull(),
    folder: text('folder').notNull().default(''),
    language: text('language').notNull().default('plaintext'),
    content: text('content').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('code_files_user_path_idx').on(table.userId, table.path),
  ]
);

export const userSettings = pgTable('user_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  fontSize: integer('font_size').notNull().default(14),
  tabSize: integer('tab_size').notNull().default(2),
  wordWrap: boolean('word_wrap').notNull().default(false),
  cppStandard: text('cpp_standard').notNull().default('c++20'),
  autoSave: boolean('auto_save').notNull().default(true),
  theme: text('theme').notNull().default('dark-plus'),
  lastActivePath: text('last_active_path'),
  lastOpenTabs: text('last_open_tabs').notNull().default('[]'),
  lastCursorLine: integer('last_cursor_line').notNull().default(1),
  lastCursorColumn: integer('last_cursor_column').notNull().default(1),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
  files: many(codeFiles),
  settings: one(userSettings, {
    fields: [users.id],
    references: [userSettings.userId],
  }),
}));

export const codeFilesRelations = relations(codeFiles, ({ one }) => ({
  owner: one(users, {
    fields: [codeFiles.userId],
    references: [users.id],
  }),
}));

export const userSettingsRelations = relations(userSettings, ({ one }) => ({
  owner: one(users, {
    fields: [userSettings.userId],
    references: [users.id],
  }),
}));

export type UserRow = typeof users.$inferSelect;
export type CodeFileRow = typeof codeFiles.$inferSelect;
export type UserSettingsRow = typeof userSettings.$inferSelect;
