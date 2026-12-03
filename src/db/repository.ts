import { and, asc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  codeFiles,
  userSettings,
  users,
  type CodeFileRow,
  type UserRow,
  type UserSettingsRow,
} from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null,
  photoUrl?: string | null
): Promise<UserRow> {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
        photoUrl: photoUrl ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName ?? null,
          photoUrl: photoUrl ?? null,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Failed to upsert user:', error);
    throw new Error('Unable to synchronize user profile.', { cause: error });
  }
}

// Fully dynamic: returns exactly what the user owns (starts empty, never re-seeds deleted files)
export async function listUserFiles(userId: number): Promise<CodeFileRow[]> {
  try {
    return await db
      .select()
      .from(codeFiles)
      .where(eq(codeFiles.userId, userId))
      .orderBy(asc(codeFiles.folder), asc(codeFiles.name));
  } catch (error) {
    console.error('Failed to list user files:', error);
    throw new Error('Unable to load workspace files.', { cause: error });
  }
}

export async function createOrUpsertFile(
  userId: number,
  input: {
    path: string;
    name: string;
    folder: string;
    language: string;
    content: string;
  }
): Promise<CodeFileRow> {
  try {
    const now = new Date();
    const result = await db
      .insert(codeFiles)
      .values({
        userId,
        path: input.path,
        name: input.name,
        folder: input.folder,
        language: input.language,
        content: input.content,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [codeFiles.userId, codeFiles.path],
        set: {
          name: input.name,
          folder: input.folder,
          language: input.language,
          content: input.content,
          updatedAt: now,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Failed to save file:', error);
    throw new Error('Unable to save code file.', { cause: error });
  }
}

export async function updateUserFile(
  userId: number,
  fileId: number,
  updates: {
    path?: string;
    name?: string;
    folder?: string;
    language?: string;
    content?: string;
  }
): Promise<CodeFileRow | null> {
  try {
    const result = await db
      .update(codeFiles)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(and(eq(codeFiles.id, fileId), eq(codeFiles.userId, userId)))
      .returning();

    return result[0] ?? null;
  } catch (error) {
    console.error('Failed to update file:', error);
    throw new Error('Unable to update code file.', { cause: error });
  }
}

export async function deleteUserFile(
  userId: number,
  fileId: number
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(codeFiles)
      .where(and(eq(codeFiles.id, fileId), eq(codeFiles.userId, userId)))
      .returning({ id: codeFiles.id });

    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete file:', error);
    throw new Error('Unable to delete code file.', { cause: error });
  }
}

export async function deleteAllUserFiles(userId: number): Promise<void> {
  try {
    await db.delete(codeFiles).where(eq(codeFiles.userId, userId));
  } catch (error) {
    console.error('Failed to clear user files:', error);
    throw new Error('Unable to clear workspace files.', { cause: error });
  }
}

export async function getOrCreateUserSettings(
  userId: number
): Promise<UserSettingsRow> {
  try {
    const existing = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId));

    if (existing[0]) {
      return existing[0];
    }

    const inserted = await db
      .insert(userSettings)
      .values({ userId })
      .onConflictDoNothing({ target: userSettings.userId })
      .returning();

    if (inserted[0]) {
      return inserted[0];
    }

    const fallback = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId));

    return fallback[0];
  } catch (error) {
    console.error('Failed to fetch user settings:', error);
    throw new Error('Unable to load editor settings.', { cause: error });
  }
}

export interface SettingsPatch {
  fontSize?: number;
  tabSize?: number;
  wordWrap?: boolean;
  cppStandard?: string;
  autoSave?: boolean;
  theme?: string;
  lastActivePath?: string | null;
  lastOpenTabs?: string;
  lastCursorLine?: number;
  lastCursorColumn?: number;
}

export async function updateUserSettings(
  userId: number,
  updates: SettingsPatch
): Promise<UserSettingsRow> {
  try {
    const now = new Date();
    const result = await db
      .insert(userSettings)
      .values({
        userId,
        fontSize: updates.fontSize ?? 14,
        tabSize: updates.tabSize ?? 2,
        wordWrap: updates.wordWrap ?? false,
        cppStandard: updates.cppStandard ?? 'c++20',
        autoSave: updates.autoSave ?? true,
        theme: updates.theme ?? 'dark-plus',
        lastActivePath: updates.lastActivePath ?? null,
        lastOpenTabs: updates.lastOpenTabs ?? '[]',
        lastCursorLine: updates.lastCursorLine ?? 1,
        lastCursorColumn: updates.lastCursorColumn ?? 1,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          ...updates,
          updatedAt: now,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Failed to update user settings:', error);
    throw new Error('Unable to save editor settings.', { cause: error });
  }
}
