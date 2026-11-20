/**
 * Audit tool shared loader hook: Node type-stripping (used to import the
 * pure TS domain modules straight from source) requires explicit file
 * extensions in relative imports, but the repo's TS sources legitimately
 * use extensionless specifiers (TS moduleResolution 'bundler'). This hook
 * retries a failed resolve with '.ts' and '/index.ts' appended.
 *
 * Registered by register-ts-resolve.mjs; usage:
 *   node --import ./scripts/audit/register-ts-resolve.mjs scripts/audit/bench.mjs
 */
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (err) {
    if (specifier.startsWith('.') || specifier.startsWith('/')) {
      for (const candidate of [`${specifier}.ts`, `${specifier}/index.ts`]) {
        try {
          return await next(candidate, context);
        } catch {
          // try the next candidate
        }
      }
    }
    throw err;
  }
}
