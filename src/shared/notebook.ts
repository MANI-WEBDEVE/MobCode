import type { GraphicsScenePayload } from './graphics.ts';

export type NotebookCellType = 'code' | 'markdown';

export interface NotebookOutput {
  output_type: 'stream' | 'execute_result' | 'display_data' | 'error';
  name?: 'stdout' | 'stderr';
  text?: string;
  data?: {
    'text/plain'?: string;
    'image/png'?: string;
    'application/vnd.codedesk.graphics+json'?: GraphicsScenePayload;
  };
  ename?: string;
  evalue?: string;
  traceback?: string[];
  execution_count?: number | null;
}

export interface NotebookCell {
  id: string;
  cell_type: NotebookCellType;
  source: string;
  execution_count?: number | null;
  outputs?: NotebookOutput[];
  metadata?: Record<string, unknown>;
}

export interface NotebookDocument {
  nbformat: number;
  nbformat_minor: number;
  metadata: {
    kernelspec?: {
      display_name: string;
      language: string;
      name: string;
    };
    language_info?: {
      name: string;
      version?: string;
    };
    [key: string]: unknown;
  };
  cells: NotebookCell[];
}

export function generateCellId(): string {
  return `cell-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createCodeCell(source = ''): NotebookCell {
  return {
    id: generateCellId(),
    cell_type: 'code',
    source,
    execution_count: null,
    outputs: [],
    metadata: {},
  };
}

export function createMarkdownCell(source = '## Section'): NotebookCell {
  return {
    id: generateCellId(),
    cell_type: 'markdown',
    source,
    metadata: {},
  };
}

function normalizeSource(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    return raw.map((item) => (typeof item === 'string' ? item : String(item ?? ''))).join('');
  }
  return '';
}

function normalizeOutputText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    return raw.map((item) => (typeof item === 'string' ? item : String(item ?? ''))).join('');
  }
  return '';
}

function normalizeOutputs(raw: unknown): NotebookOutput[] {
  if (!Array.isArray(raw)) return [];
  const out: NotebookOutput[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const outputType = String(obj.output_type ?? '');

    if (outputType === 'stream') {
      out.push({
        output_type: 'stream',
        name: obj.name === 'stderr' ? 'stderr' : 'stdout',
        text: normalizeOutputText(obj.text),
      });
    } else if (outputType === 'execute_result' || outputType === 'display_data') {
      const rawData = (obj.data && typeof obj.data === 'object' ? obj.data : {}) as Record<
        string,
        unknown
      >;
      const data: NotebookOutput['data'] = {};
      if (rawData['text/plain'] !== undefined) {
        data['text/plain'] = normalizeOutputText(rawData['text/plain']);
      }
      if (rawData['image/png'] !== undefined) {
        const pngStr = normalizeOutputText(rawData['image/png']).trim();
        if (pngStr) {
          data['image/png'] = pngStr.startsWith('data:image/')
            ? pngStr.replace(/^data:image\/png;base64,/, '')
            : pngStr;
        }
      }
      if (
        rawData['application/vnd.codedesk.graphics+json'] &&
        typeof rawData['application/vnd.codedesk.graphics+json'] === 'object'
      ) {
        data['application/vnd.codedesk.graphics+json'] = rawData[
          'application/vnd.codedesk.graphics+json'
        ] as GraphicsScenePayload;
      }

      out.push({
        output_type: outputType,
        data,
        execution_count:
          typeof obj.execution_count === 'number' ? obj.execution_count : null,
      });
    } else if (outputType === 'error') {
      out.push({
        output_type: 'error',
        ename: typeof obj.ename === 'string' ? obj.ename : 'Error',
        evalue: typeof obj.evalue === 'string' ? obj.evalue : '',
        traceback: Array.isArray(obj.traceback)
          ? obj.traceback.map((l) => String(l))
          : [],
      });
    }
  }

  return out;
}

export function createEmptyNotebook(starterCells?: NotebookCell[]): NotebookDocument {
  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: {
        display_name: 'Python 3 (Mobile ML)',
        language: 'python',
        name: 'python3',
      },
      language_info: {
        name: 'python',
        version: '3.12',
      },
    },
    cells: starterCells && starterCells.length > 0
      ? starterCells
      : [
          createMarkdownCell('# Notebook\nRun Python cells with `Shift+Enter`. Variables stay in memory across cells.'),
          createCodeCell('import numpy as np\nimport matplotlib.pyplot as plt\n\nx = np.linspace(0, 2 * np.pi, 100)\nplt.figure(figsize=(6, 3))\nplt.plot(x, np.sin(x), color="#38bdf8", linewidth=2)\nplt.title("Sine Wave")\nplt.grid(True, alpha=0.3)\nplt.show()\n'),
        ],
  };
}

export function parseNotebook(rawContent: string): NotebookDocument {
  if (!rawContent || !rawContent.trim()) {
    return createEmptyNotebook();
  }

  try {
    const parsed = JSON.parse(rawContent) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.cells)) {
      return createEmptyNotebook([createCodeCell(rawContent)]);
    }

    const cells: NotebookCell[] = parsed.cells.map((rawCell) => {
      const c = (rawCell && typeof rawCell === 'object' ? rawCell : {}) as Record<string, unknown>;
      const cellType: NotebookCellType = c.cell_type === 'markdown' ? 'markdown' : 'code';
      const id = typeof c.id === 'string' && c.id.trim() ? c.id : generateCellId();
      const source = normalizeSource(c.source);
      const metadata =
        c.metadata && typeof c.metadata === 'object'
          ? (c.metadata as Record<string, unknown>)
          : {};

      if (cellType === 'markdown') {
        return {
          id,
          cell_type: 'markdown',
          source,
          metadata,
        };
      }

      return {
        id,
        cell_type: 'code',
        source,
        execution_count: typeof c.execution_count === 'number' ? c.execution_count : null,
        outputs: normalizeOutputs(c.outputs),
        metadata,
      };
    });

    const rawMeta =
      parsed.metadata && typeof parsed.metadata === 'object'
        ? (parsed.metadata as NotebookDocument['metadata'])
        : {};

    return {
      nbformat: typeof parsed.nbformat === 'number' ? parsed.nbformat : 4,
      nbformat_minor: typeof parsed.nbformat_minor === 'number' ? parsed.nbformat_minor : 5,
      metadata: {
        kernelspec: rawMeta.kernelspec ?? {
          display_name: 'Python 3 (Mobile ML)',
          language: 'python',
          name: 'python3',
        },
        language_info: rawMeta.language_info ?? {
          name: 'python',
          version: '3.12',
        },
        ...rawMeta,
      },
      cells: cells.length > 0 ? cells : [createCodeCell('')],
    };
  } catch {
    return createEmptyNotebook([createCodeCell(rawContent)]);
  }
}

function splitSourceToNbformatLines(source: string): string[] {
  if (!source) return [];
  const lines = source.split('\n');
  return lines.map((line, i) => (i < lines.length - 1 ? `${line}\n` : line));
}

export function serializeNotebook(doc: NotebookDocument): string {
  const nbformatPayload = {
    nbformat: doc.nbformat || 4,
    nbformat_minor: doc.nbformat_minor ?? 5,
    metadata: doc.metadata,
    cells: doc.cells.map((cell) => {
      if (cell.cell_type === 'markdown') {
        return {
          id: cell.id,
          cell_type: 'markdown',
          metadata: cell.metadata ?? {},
          source: splitSourceToNbformatLines(cell.source),
        };
      }

      const outputs = (cell.outputs ?? []).map((o) => {
        if (o.output_type === 'stream') {
          return {
            output_type: 'stream',
            name: o.name ?? 'stdout',
            text: splitSourceToNbformatLines(o.text ?? ''),
          };
        }
        if (o.output_type === 'error') {
          return {
            output_type: 'error',
            ename: o.ename ?? 'Error',
            evalue: o.evalue ?? '',
            traceback: o.traceback ?? [],
          };
        }
        const data: Record<string, unknown> = {};
        if (o.data?.['text/plain'] !== undefined) {
          data['text/plain'] = splitSourceToNbformatLines(o.data['text/plain']);
        }
        if (o.data?.['image/png'] !== undefined) {
          data['image/png'] = o.data['image/png'].replace(/^data:image\/png;base64,/, '');
        }
        if (o.data?.['application/vnd.codedesk.graphics+json']) {
          data['application/vnd.codedesk.graphics+json'] =
            o.data['application/vnd.codedesk.graphics+json'];
        }
        return {
          output_type: o.output_type,
          metadata: {},
          data,
          ...(o.output_type === 'execute_result'
            ? { execution_count: o.execution_count ?? null }
            : {}),
        };
      });

      return {
        id: cell.id,
        cell_type: 'code',
        execution_count: cell.execution_count ?? null,
        metadata: cell.metadata ?? {},
        outputs,
        source: splitSourceToNbformatLines(cell.source),
      };
    }),
  };

  return JSON.stringify(nbformatPayload, null, 2);
}

export function createStarterNotebookJson(): string {
  return serializeNotebook(createEmptyNotebook());
}
