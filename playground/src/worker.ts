import { Lox } from '../../src/lox';
import type { RunMessage } from './diagnostics';

type WorkerScope = {
  postMessage(message: RunMessage): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
};

const scope = self as unknown as WorkerScope;

// The interpreter writes to the console. Send each call to the main thread as
// it happens so output survives a timeout.
console.log = (...args: unknown[]) => {
  scope.postMessage({ type: 'output', text: args.map(String).join(' ') });
};

console.error = (...args: unknown[]) => {
  scope.postMessage({ type: 'error', text: args.map(String).join(' ') });
};

scope.addEventListener('message', (event: MessageEvent) => {
  if (event.data?.type !== 'run') return;
  try {
    // Lox.run is private only at the type level; at runtime it is a normal static.
    (Lox as unknown as { run(source: string): void }).run(String(event.data.source));
  } catch (error) {
    const message =
      error instanceof RangeError
        ? 'Maximum call stack size exceeded. Possible infinite recursion.'
        : error instanceof Error
          ? error.message
          : String(error);
    scope.postMessage({ type: 'error', text: message });
  } finally {
    scope.postMessage({ type: 'done' });
  }
});

scope.postMessage({ type: 'ready' });
