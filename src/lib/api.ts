import type { CppStandard } from '../shared/languages.ts';
import type { EditorSettings, ExecutionResult } from '../types/ide.ts';

export interface ServerFileDTO {
  id: number;
  userId: number;
  path: string;
  name: string;
  folder: string;
  language: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServerSettingsDTO {
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  cppStandard: string;
  autoSave: boolean;
  theme: string;
  lastActivePath: string | null;
  lastOpenTabs: string;
  lastCursorLine: number;
  lastCursorColumn: number;
}

export interface WorkspaceResponse {
  user: {
    id: number;
    email: string;
    displayName: string | null;
    photoUrl: string | null;
  };
  files: ServerFileDTO[];
  settings: ServerSettingsDTO;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchWorkspace(token: string): Promise<WorkspaceResponse> {
  const res = await fetch('/api/workspace', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJson<WorkspaceResponse>(res);
}

export async function createFileApi(
  token: string,
  payload: { path: string; content: string; language?: string }
): Promise<{ file: ServerFileDTO }> {
  const res = await fetch('/api/files', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJson<{ file: ServerFileDTO }>(res);
}

export async function syncFilesApi(
  token: string,
  files: Array<{ path: string; content: string; language?: string }>
): Promise<{ files: ServerFileDTO[] }> {
  const res = await fetch('/api/files/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ files }),
  });
  return parseJson<{ files: ServerFileDTO[] }>(res);
}

export async function updateFileApi(
  token: string,
  fileId: number,
  updates: { path?: string; content?: string; language?: string }
): Promise<{ file: ServerFileDTO }> {
  const res = await fetch(`/api/files/${fileId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(updates),
  });
  return parseJson<{ file: ServerFileDTO }>(res);
}

export async function deleteFileApi(
  token: string,
  fileId: number
): Promise<{ deleted: boolean }> {
  const res = await fetch(`/api/files/${fileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJson<{ deleted: boolean }>(res);
}

export async function deleteAllFilesApi(token: string): Promise<{ cleared: boolean }> {
  const res = await fetch('/api/files', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJson<{ cleared: boolean }>(res);
}

export interface SettingsUpdatePayload extends Partial<EditorSettings> {
  lastActivePath?: string | null;
  lastOpenTabs?: string[];
  lastCursorLine?: number;
  lastCursorColumn?: number;
}

export async function updateSettingsApi(
  token: string,
  settings: SettingsUpdatePayload
): Promise<{ settings: ServerSettingsDTO }> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(settings),
  });
  return parseJson<{ settings: ServerSettingsDTO }>(res);
}

export async function executeCodeApi(payload: {
  language: string;
  code: string;
  stdin: string;
  cppStandard: CppStandard;
  workspaceFiles?: Array<{ path: string; content: string }>;
}): Promise<ExecutionResult> {
  const res = await fetch('/api/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<ExecutionResult>(res);
}
