import './style.css';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import {
  HighlightStyle,
  StreamLanguage,
  bracketMatching,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import {
  EditorView,
  Decoration,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  type DecorationSet,
} from '@codemirror/view';
import {
  EditorState,
  StateEffect,
  StateField,
  type Range,
  type Text,
} from '@codemirror/state';
import { tags } from '@lezer/highlight';
import { parseEngineError, type Diagnostic, type RunMessage } from './diagnostics';

const STORAGE_KEY = 'tslox.playground.source';
const RUN_TIMEOUT_MS = 2000;
const MAX_OUTPUT_LINES = 1000;

const DEFAULT_SOURCE = `// tslox playground
fun greet(name) {
  print "Hello, " + name + "!";
}

greet("World");
`;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const editorHost = byId<HTMLDivElement>('editor-host');
const runButton = byId<HTMLButtonElement>('run-button');
const clearButton = byId<HTMLButtonElement>('clear-button');
const shortcutHint = byId<HTMLElement>('shortcut-hint');
const statusElement = byId<HTMLSpanElement>('status');
const stdoutElement = byId<HTMLPreElement>('stdout');
const diagnosticsElement = byId<HTMLUListElement>('diagnostics');
const placeholderElement = byId<HTMLParagraphElement>('placeholder');

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
shortcutHint.textContent = isMac ? '⌘ ↵' : 'Ctrl ↵';

// ---------- Lox language support ----------

const LOX_KEYWORDS = new Set([
  'and',
  'class',
  'else',
  'false',
  'for',
  'fun',
  'if',
  'nil',
  'or',
  'print',
  'return',
  'super',
  'this',
  'true',
  'var',
  'while',
]);

const loxLanguage = StreamLanguage.define<{ blockComment: boolean }>({
  startState: () => ({ blockComment: false }),
  token(stream, state) {
    if (state.blockComment) {
      if (stream.skipTo('*/')) {
        stream.match('*/');
        state.blockComment = false;
      } else {
        stream.skipToEnd();
      }
      return 'comment';
    }
    if (stream.eatSpace()) return null;
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match('/*')) {
      state.blockComment = true;
      return 'comment';
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return 'string';
    if (stream.match(/^\d+(?:\.\d+)?/)) return 'number';
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) {
      return LOX_KEYWORDS.has(stream.current()) ? 'keyword' : 'variableName';
    }
    stream.next();
    return null;
  },
});

const loxHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: '#bb9af7', fontWeight: '600' },
  { tag: tags.string, color: '#9ece6a' },
  { tag: tags.number, color: '#ff9e64' },
  { tag: tags.comment, color: '#6b7280', fontStyle: 'italic' },
  { tag: tags.variableName, color: '#e4e7ee' },
]);

const editorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      fontSize: '0.9rem',
      backgroundColor: 'var(--bg)',
      color: 'var(--text)',
    },
    '.cm-scroller': {
      fontFamily: 'var(--mono)',
      lineHeight: '1.55',
    },
    '.cm-content': {
      padding: '0.75rem 0',
      caretColor: 'var(--accent)',
    },
    '.cm-gutters': {
      backgroundColor: 'var(--bg)',
      borderRight: '1px solid var(--border)',
      color: 'var(--muted)',
    },
    '.cm-activeLine': { backgroundColor: 'rgba(122, 162, 247, 0.06)' },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(122, 162, 247, 0.08)',
      color: 'var(--text)',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
      { backgroundColor: '#2f3b57' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
    '.cm-diagnostic-line': {
      backgroundColor: 'rgba(247, 118, 142, 0.14)',
      boxShadow: 'inset 2px 0 0 var(--danger)',
    },
  },
  { dark: true },
);

// ---------- diagnostic decorations ----------

const setDiagnosticsEffect = StateEffect.define<Diagnostic[]>();

function buildDecorations(doc: Text, diagnostics: Diagnostic[]): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const diagnostic of diagnostics) {
    if (diagnostic.line === null) continue;
    const lineNumber = Math.min(Math.max(diagnostic.line, 1), doc.lines);
    const line = doc.line(lineNumber);
    ranges.push(Decoration.line({ class: 'cm-diagnostic-line' }).range(line.from));
  }
  return Decoration.set(ranges, true);
}

const diagnosticsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    decorations = decorations.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setDiagnosticsEffect)) {
        decorations = buildDecorations(transaction.state.doc, effect.value);
      }
    }
    return decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

// ---------- editor ----------

let saveTimer: number | undefined;

function readStorage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode, sandboxed frames).
    return null;
  }
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, view.state.doc.toString());
  } catch {
    // Storage can be unavailable or full; the playground still works.
  }
}

function schedulePersist(): void {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(persist, 200);
}

const initialSource = readStorage() ?? DEFAULT_SOURCE;

const view = new EditorView({
  parent: editorHost,
  doc: initialSource,
  extensions: [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
    loxLanguage,
    syntaxHighlighting(loxHighlightStyle),
    editorTheme,
    diagnosticsField,
    EditorView.contentAttributes.of({ 'aria-label': 'Lox source code' }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) schedulePersist();
    }),
  ],
});

function getSource(): string {
  return view.state.doc.toString();
}

function setSource(source: string): void {
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: source },
    selection: { anchor: 0 },
    effects: EditorView.scrollIntoView(0),
  });
}

function clearDecorations(): void {
  view.dispatch({ effects: setDiagnosticsEffect.of([]) });
}

function focusLine(line: number): void {
  const lineNumber = Math.min(Math.max(line, 1), view.state.doc.lines);
  const lineInfo = view.state.doc.line(lineNumber);
  view.dispatch({
    selection: { anchor: lineInfo.from },
    effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
  });
  view.focus();
}

clearButton.addEventListener('click', () => {
  setSource('');
  persist();
  window.clearTimeout(saveTimer);
  resetOutput();
  view.focus();
});

// ---------- output state ----------

let outputLines: string[] = [];
let diagnostics: Diagnostic[] = [];

function resetOutput(): void {
  outputLines = [];
  diagnostics = [];
  clearDecorations();
  renderOutput();
  setStatus('Ready');
}

function renderOutput(): void {
  stdoutElement.textContent = outputLines.join('\n');
  diagnosticsElement.replaceChildren();

  for (const diagnostic of diagnostics) {
    const item = document.createElement('li');
    item.className = `diagnostic diagnostic-${diagnostic.kind}`;

    if (diagnostic.line !== null) {
      item.dataset.line = String(diagnostic.line);
      item.title = `Go to line ${diagnostic.line}`;
      item.tabIndex = 0;
      item.setAttribute('role', 'button');

      const location = document.createElement('span');
      location.className = 'diagnostic-location';
      location.textContent = `[line ${diagnostic.line}] `;
      item.appendChild(location);

      const goToLine = () => focusLine(diagnostic.line as number);
      item.addEventListener('click', goToLine);
      item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          goToLine();
        }
      });
    }

    const message = document.createElement('span');
    message.textContent = diagnostic.message;
    item.appendChild(message);
    diagnosticsElement.appendChild(item);
  }

  const hasOutput = outputLines.length > 0 || diagnostics.length > 0;
  placeholderElement.hidden = hasOutput;
}

function setStatus(
  text: string,
  state: '' | 'running' | 'ok' | 'error' = '',
): void {
  statusElement.textContent = text;
  statusElement.className = state ? `status ${state}` : 'status';
}

// ---------- running ----------

let activeWorker: Worker | null = null;

function stopWorker(): void {
  activeWorker?.terminate();
  activeWorker = null;
}

function run(): void {
  stopWorker();
  persist();
  window.clearTimeout(saveTimer);

  outputLines = [];
  diagnostics = [];
  clearDecorations();
  renderOutput();
  setStatus('Running…', 'running');
  runButton.disabled = true;

  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
  });
  activeWorker = worker;

  let finished = false;
  let timedOut = false;
  let timeout: number | undefined;

  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(timeout);
    stopWorker();
    runButton.disabled = false;

    if (timedOut) {
      diagnostics.push({
        kind: 'crash',
        line: null,
        message: `Execution timed out after ${RUN_TIMEOUT_MS / 1000} seconds. Possible infinite loop.`,
      });
      setStatus('Timed out', 'error');
    } else {
      setStatus(
        diagnostics.length > 0 ? 'Finished with errors' : 'Done',
        diagnostics.length > 0 ? 'error' : 'ok',
      );
    }
    view.dispatch({ effects: setDiagnosticsEffect.of(diagnostics) });
    renderOutput();
  };

  const startTimeout = () => {
    timeout = window.setTimeout(() => {
      timedOut = true;
      finish();
    }, RUN_TIMEOUT_MS);
  };

  worker.addEventListener('message', (event: MessageEvent<RunMessage>) => {
    if (finished) return;
    const message = event.data;

    // Start the clock once the worker has loaded the interpreter, so slow
    // module loading does not count against the program's run time.
    if (message.type === 'ready') {
      startTimeout();
      worker.postMessage({ type: 'run', source: getSource() });
      return;
    }

    if (message.type === 'output') {
      if (outputLines.length >= MAX_OUTPUT_LINES) {
        diagnostics.push({
          kind: 'crash',
          line: null,
          message: `Stopped after ${MAX_OUTPUT_LINES} lines of output.`,
        });
        finish();
        return;
      }
      outputLines.push(message.text);
      renderOutput();
      return;
    }

    if (message.type === 'error') {
      diagnostics.push(...parseEngineError(message.text));
      view.dispatch({ effects: setDiagnosticsEffect.of(diagnostics) });
      renderOutput();
      return;
    }

    if (message.type === 'done') {
      finish();
    }
  });

  worker.addEventListener('error', (event) => {
    if (finished) return;
    diagnostics.push({
      kind: 'crash',
      line: null,
      message: event.message || 'Execution failed.',
    });
    finish();
  });
}

runButton.addEventListener('click', run);

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    run();
  }
});

renderOutput();
