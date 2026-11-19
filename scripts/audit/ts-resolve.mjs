// Registers the .ts resolve hook (see ts-hooks.mjs) so audit scripts can
// import the TypeScript domain sources that use TS-style extensionless
// relative imports. Usage:
//   node --import ./scripts/audit/ts-resolve.mjs scripts/audit/bench.mjs
import { register } from 'node:module';
register('./ts-hooks.mjs', import.meta.url);
