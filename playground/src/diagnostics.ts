export type DiagnosticKind = 'syntax' | 'runtime' | 'crash';

export type Diagnostic = {
  kind: DiagnosticKind;
  line: number | null;
  message: string;
};

export type RunMessage =
  | { type: 'ready' }
  | { type: 'output'; text: string }
  | { type: 'error'; text: string }
  | { type: 'done' };

const SYNTAX_ERROR = /^\[line (\d+)\] Error(?: at (.+?))?: ([\s\S]*)$/;
const RUNTIME_ERROR = /^([\s\S]*)\n\[line (\d+)\]$/;

/**
 * The engine reports errors through console.error as plain text.
 * Turn those strings into structured diagnostics the UI can link to lines.
 */
export function parseEngineError(text: string): Diagnostic[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const syntax = SYNTAX_ERROR.exec(trimmed);
  if (syntax) {
    const where = syntax[2];
    return [
      {
        kind: 'syntax',
        line: Number(syntax[1]),
        message: `${where ? `${where}: ` : ''}${syntax[3]}`,
      },
    ];
  }

  const runtime = RUNTIME_ERROR.exec(trimmed);
  if (runtime) {
    return [
      {
        kind: 'runtime',
        line: Number(runtime[2]),
        message: runtime[1].trim(),
      },
    ];
  }

  return [{ kind: 'crash', line: null, message: trimmed }];
}
