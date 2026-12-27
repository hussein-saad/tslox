// Browser stub for Node built-ins imported by the CLI entry (src/lox.ts).
// The playground runs scripts in memory and never calls the CLI functions.
function unavailable(): never {
  throw new Error('Node APIs are not available in the playground.');
}

export const readFileSync = unavailable;
export const createInterface = unavailable;
