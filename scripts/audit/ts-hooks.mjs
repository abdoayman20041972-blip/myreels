// Resolve hook: for RELATIVE imports without an extension, retry with '.ts'
// appended. This mirrors what TypeScript/babel/jest do for the app sources
// and lets the audit scripts import the pure domain modules directly
// (Node's native type stripping then erases the types).
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/.test(specifier)) {
    try {
      return await nextResolve(`${specifier}.ts`, context);
    } catch {
      // fall through to the default resolution
    }
  }
  return nextResolve(specifier, context);
}
