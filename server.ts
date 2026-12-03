import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  createOrUpsertFile,
  deleteAllUserFiles,
  deleteUserFile,
  getOrCreateUser,
  getOrCreateUserSettings,
  listUserFiles,
  updateUserFile,
  updateUserSettings,
  type SettingsPatch,
} from './src/db/repository.ts';
import {
  detectLanguageFromFilename,
  normalizeWorkspacePath,
  type CppStandard,
} from './src/shared/languages.ts';
import { executeCode } from './src/server/compiler.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Simple sliding-window rate limiter for code execution (25 runs / minute per IP)
const execHits = new Map<string, number[]>();
const EXEC_WINDOW_MS = 60_000;
const EXEC_MAX_REQUESTS = 25;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (execHits.get(ip) ?? []).filter((t) => now - t < EXEC_WINDOW_MS);
  if (timestamps.length >= EXEC_MAX_REQUESTS) {
    execHits.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  execHits.set(ip, timestamps);
  return false;
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// Official Google DeepMind MuJoCo Menagerie proxy + disk cache (Franka Panda, Unitree Go2/G1/H1, UR5e, etc.)
const MENAGERIE_BASE_URL = 'https://raw.githubusercontent.com/google-deepmind/mujoco_menagerie/main/';
const MENAGERIE_CACHE_DIR = path.join(os.tmpdir(), 'codedesk-menagerie-cache');
const MENAGERIE_PATH_RE = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/;
const MENAGERIE_EXT_RE = /\.(xml|mjcf|urdf|stl|obj|png|jpg|jpeg|mtl|txt|skn)$/i;

app.get('/api/mujoco-menagerie/*', async (req: Request, res: Response) => {
  const rawRel = String((req.params as Record<string, string>)[0] || '').replace(/^\/+/, '');
  if (
    !rawRel ||
    rawRel.length > 180 ||
    rawRel.includes('..') ||
    !MENAGERIE_PATH_RE.test(rawRel) ||
    !MENAGERIE_EXT_RE.test(rawRel)
  ) {
    res.status(400).json({ error: 'Invalid MuJoCo Menagerie asset path.' });
    return;
  }

  const contentType = rawRel.toLowerCase().endsWith('.xml')
    ? 'application/xml; charset=utf-8'
    : rawRel.toLowerCase().endsWith('.png')
    ? 'image/png'
    : /\.(obj|mtl|txt)$/i.test(rawRel)
    ? 'text/plain; charset=utf-8'
    : 'application/octet-stream';

  const cacheFile = path.resolve(MENAGERIE_CACHE_DIR, rawRel);
  if (!cacheFile.startsWith(path.resolve(MENAGERIE_CACHE_DIR) + path.sep)) {
    res.status(400).json({ error: 'Invalid path.' });
    return;
  }

  try {
    const cached = await fs.readFile(cacheFile);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(cached);
    return;
  } catch {
    // Cache miss — fetch from official Google DeepMind mujoco_menagerie repository
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const upstream = await fetch(`${MENAGERIE_BASE_URL}${rawRel}`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'CodeDesk-MuJoCo-IDE/1.0' },
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      res.status(upstream.status).json({ error: `Menagerie asset not found: ${rawRel}` });
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.byteLength > 15 * 1024 * 1024) {
      res.status(413).json({ error: 'Asset exceeds 15 MB limit.' });
      return;
    }

    await fs.mkdir(path.dirname(cacheFile), { recursive: true });
    await fs.writeFile(cacheFile, buf).catch(() => {});

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch (err) {
    console.error('MuJoCo Menagerie proxy error:', rawRel, err);
    res.status(502).json({ error: 'Could not download MuJoCo Menagerie asset.' });
  }
});

// Compile & Run C++, C, Python, JavaScript, TypeScript, Java, Rust (with virtual graphics headers + workspace includes)
app.post('/api/execute', async (req: Request, res: Response) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (isRateLimited(clientIp)) {
    res.status(429).json({
      error: 'Too many run requests. Please wait a few seconds before compiling again.',
    });
    return;
  }

  const { language, code, stdin, cppStandard, workspaceFiles } = req.body ?? {};
  if (typeof language !== 'string' || typeof code !== 'string') {
    res.status(400).json({ error: 'Both language and code are required.' });
    return;
  }

  const sanitizedWorkspaceFiles: Array<{ path: string; content: string }> = [];
  if (Array.isArray(workspaceFiles)) {
    let totalBytes = 0;
    for (const item of workspaceFiles.slice(0, 30)) {
      if (!item || typeof item.path !== 'string' || typeof item.content !== 'string') continue;
      const normalized = normalizeWorkspacePath(item.path);
      if (!normalized) continue;
      const bytes = Buffer.byteLength(item.content, 'utf8');
      if (totalBytes + bytes > 350 * 1024) break;
      totalBytes += bytes;
      sanitizedWorkspaceFiles.push({ path: normalized.path, content: item.content });
    }
  }

  try {
    const result = await executeCode({
      language,
      code,
      stdin: typeof stdin === 'string' ? stdin : '',
      cppStandard: typeof cppStandard === 'string' ? (cppStandard as CppStandard) : 'c++20',
      workspaceFiles: sanitizedWorkspaceFiles,
    });
    res.json(result);
  } catch (error) {
    console.error('Code execution route error:', error);
    res.status(500).json({ error: 'Execution engine failed unexpectedly.' });
  }
});

// Helper to ensure authenticated Firebase user exists in Cloud SQL
async function resolveDbUser(req: AuthRequest) {
  const token = req.user;
  if (!token?.uid) {
    throw new Error('Missing authenticated user');
  }
  return getOrCreateUser(
    token.uid,
    token.email || `${token.uid}@codedesk.local`,
    typeof token.name === 'string' ? token.name : null,
    typeof token.picture === 'string' ? token.picture : null
  );
}

// Load authenticated user's files & settings from Cloud SQL
app.get('/api/workspace', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const dbUser = await resolveDbUser(req);
    const [files, settings] = await Promise.all([
      listUserFiles(dbUser.id),
      getOrCreateUserSettings(dbUser.id),
    ]);

    res.json({
      user: {
        id: dbUser.id,
        email: dbUser.email,
        displayName: dbUser.displayName,
        photoUrl: dbUser.photoUrl,
      },
      files,
      settings,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load workspace.';
    res.status(500).json({ error: message });
  }
});

// Create or upsert a code file
app.post('/api/files', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const dbUser = await resolveDbUser(req);
    const { path: rawPath, content, language } = req.body ?? {};

    if (typeof rawPath !== 'string') {
      res.status(400).json({ error: 'A valid file path is required.' });
      return;
    }

    const normalized = normalizeWorkspacePath(rawPath);
    if (!normalized) {
      res.status(400).json({ error: 'Invalid file path. Avoid special characters or parent paths.' });
      return;
    }

    const safeContent = typeof content === 'string' ? content : '';
    if (Buffer.byteLength(safeContent, 'utf8') > 400 * 1024) {
      res.status(413).json({ error: 'File exceeds maximum allowed size (400 KB).' });
      return;
    }

    const resolvedLang =
      typeof language === 'string' && language.trim()
        ? language.trim()
        : detectLanguageFromFilename(normalized.name);

    const saved = await createOrUpsertFile(dbUser.id, {
      path: normalized.path,
      name: normalized.name,
      folder: normalized.folder,
      language: resolvedLang,
      content: safeContent,
    });

    res.status(201).json({ file: saved });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to create file.';
    res.status(500).json({ error: message });
  }
});

// Bulk import/sync files into user's Cloud SQL workspace
app.post('/api/files/sync', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const dbUser = await resolveDbUser(req);
    const incoming = req.body?.files;

    if (!Array.isArray(incoming) || incoming.length > 60) {
      res.status(400).json({ error: 'Invalid file batch.' });
      return;
    }

    for (const item of incoming) {
      if (!item || typeof item.path !== 'string') continue;
      const normalized = normalizeWorkspacePath(item.path);
      if (!normalized) continue;
      const safeContent = typeof item.content === 'string' ? item.content : '';
      if (Buffer.byteLength(safeContent, 'utf8') > 400 * 1024) continue;

      await createOrUpsertFile(dbUser.id, {
        path: normalized.path,
        name: normalized.name,
        folder: normalized.folder,
        language:
          typeof item.language === 'string' && item.language.trim()
            ? item.language.trim()
            : detectLanguageFromFilename(normalized.name),
        content: safeContent,
      });
    }

    const files = await listUserFiles(dbUser.id);
    res.json({ files });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to sync files.';
    res.status(500).json({ error: message });
  }
});

// Update an existing file (content, rename, move, language)
app.put('/api/files/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const dbUser = await resolveDbUser(req);
    const fileId = Number(req.params.id);
    if (!Number.isInteger(fileId) || fileId <= 0) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }

    const updates: {
      path?: string;
      name?: string;
      folder?: string;
      language?: string;
      content?: string;
    } = {};

    if (typeof req.body?.path === 'string') {
      const normalized = normalizeWorkspacePath(req.body.path);
      if (!normalized) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      updates.path = normalized.path;
      updates.name = normalized.name;
      updates.folder = normalized.folder;
      if (typeof req.body?.language !== 'string') {
        updates.language = detectLanguageFromFilename(normalized.name);
      }
    }

    if (typeof req.body?.language === 'string' && req.body.language.trim()) {
      updates.language = req.body.language.trim();
    }

    if (typeof req.body?.content === 'string') {
      if (Buffer.byteLength(req.body.content, 'utf8') > 400 * 1024) {
        res.status(413).json({ error: 'File exceeds maximum allowed size (400 KB).' });
        return;
      }
      updates.content = req.body.content;
    }

    const updated = await updateUserFile(dbUser.id, fileId, updates);
    if (!updated) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    res.json({ file: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update file.';
    res.status(500).json({ error: message });
  }
});

// Delete a file
app.delete('/api/files/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const dbUser = await resolveDbUser(req);
    const fileId = Number(req.params.id);
    if (!Number.isInteger(fileId) || fileId <= 0) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }

    const deleted = await deleteUserFile(dbUser.id, fileId);
    if (!deleted) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    res.json({ deleted: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to delete file.';
    res.status(500).json({ error: message });
  }
});

// Delete all files in user's workspace
app.delete('/api/files', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const dbUser = await resolveDbUser(req);
    await deleteAllUserFiles(dbUser.id);
    await updateUserSettings(dbUser.id, {
      lastActivePath: null,
      lastOpenTabs: '[]',
      lastCursorLine: 1,
      lastCursorColumn: 1,
    });
    res.json({ cleared: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to clear workspace.';
    res.status(500).json({ error: message });
  }
});

// Update user editor preferences & resume session state
const ALLOWED_THEMES = new Set([
  'dark-plus',
  'one-dark-pro',
  'dracula',
  'monokai',
  'github-dark',
  'light-plus',
]);

app.put('/api/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const dbUser = await resolveDbUser(req);
    const body = req.body ?? {};
    const updates: SettingsPatch = {};

    if (typeof body.fontSize === 'number' && body.fontSize >= 10 && body.fontSize <= 26) {
      updates.fontSize = Math.round(body.fontSize);
    }
    if (typeof body.tabSize === 'number' && (body.tabSize === 2 || body.tabSize === 4)) {
      updates.tabSize = body.tabSize;
    }
    if (typeof body.wordWrap === 'boolean') {
      updates.wordWrap = body.wordWrap;
    }
    if (
      typeof body.cppStandard === 'string' &&
      ['c++17', 'c++20', 'c++23'].includes(body.cppStandard)
    ) {
      updates.cppStandard = body.cppStandard;
    }
    if (typeof body.autoSave === 'boolean') {
      updates.autoSave = body.autoSave;
    }
    if (typeof body.theme === 'string' && ALLOWED_THEMES.has(body.theme)) {
      updates.theme = body.theme;
    }
    if (body.lastActivePath === null) {
      updates.lastActivePath = null;
    } else if (typeof body.lastActivePath === 'string' && body.lastActivePath.length <= 220) {
      updates.lastActivePath = body.lastActivePath;
    }
    if (Array.isArray(body.lastOpenTabs)) {
      const cleanTabs = body.lastOpenTabs
        .filter((t: unknown): t is string => typeof t === 'string' && t.length <= 220)
        .slice(0, 30);
      updates.lastOpenTabs = JSON.stringify(cleanTabs);
    }
    if (
      typeof body.lastCursorLine === 'number' &&
      Number.isFinite(body.lastCursorLine) &&
      body.lastCursorLine >= 1
    ) {
      updates.lastCursorLine = Math.min(1_000_000, Math.round(body.lastCursorLine));
    }
    if (
      typeof body.lastCursorColumn === 'number' &&
      Number.isFinite(body.lastCursorColumn) &&
      body.lastCursorColumn >= 1
    ) {
      updates.lastCursorColumn = Math.min(100_000, Math.round(body.lastCursorColumn));
    }

    const saved = await updateUserSettings(dbUser.id, updates);
    res.json({ settings: saved });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to save settings.';
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export const ErrorOverlay = class {};
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CodeDesk server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
