/**
 * Assert that a value is neither `null` nor `undefined` and return it narrowed
 * to its non-nullable type.
 *
 * This is a type-safe, behavior-preserving replacement for the non-null
 * assertion operator (`value!`). On the normal path it is an identity function
 * (no observable change); if the value is unexpectedly nullish it throws an
 * `Error` with the supplied message instead of letting a less clear
 * `TypeError` surface later. It performs no I/O and has no dependencies so it
 * is safe in main, preload, and renderer runtimes.
 *
 * @param value The value that the surrounding logic guarantees to be present.
 * @param message Descriptive error for the (defensive, unexpected) nullish case.
 */
export function assertDefined<T>(value: T | null | undefined, message: string): T {
  if (value === null || value === undefined) {
    throw new Error(message);
  }
  return value;
}
