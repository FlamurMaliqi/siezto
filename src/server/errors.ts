// A problem with what someone entered, safe to show them as is.
export class InputError extends Error {}

// Postgres reports a duplicate value with code 23505. Drizzle may wrap the
// driver's error, so this also looks at the errors it wraps.
export function isUniqueViolation(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 5 && current instanceof Object; depth++) {
    if ((current as { code?: unknown }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Postgres rejects malformed ids with an error, so check them before a query.
export function isUuid(value: string): boolean {
  return uuidPattern.test(value);
}
