/**
 *
 * Log index module
 *
 * @packageDocumentation
 *
 */

import ion from 'i0n';
export const log: ReturnType<typeof ion.create> = ion.create({
  log_level: ion.LOG_LEVEL.INFO,
});

/**
 * Log a query before it runs.
 * DEBUG shows the statement and how many values it binds; the values
 * themselves (passwords, tokens, personal data) appear only at TRACE.
 */
export function log_query(query: string, values?: unknown): void {
  const count = Array.isArray(values)
    ? values.length
    : values && typeof values === 'object'
      ? Object.keys(values).length
      : 0;
  log.debug(`Executing query '${query}' with ${count} values`);
  if (count > 0) {
    log.trace(
      `Query values: ${JSON.stringify(values, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}`,
    );
  }
}
