/** Refusal shown on the frame; `code` is what the dashboard translates. */
export class UserError extends Error {
  constructor(readonly code: string, readonly status = 409) { super(code); }
}
/** Refusal from Apple. */
export class AppleError extends Error {
  constructor(readonly code: string, reason: string) { super(reason); }
}
export class SignInError extends Error {}
export class OfflineError extends Error {}
export class IndexingError extends Error {}

export function classify(e: unknown): string {
  if (e instanceof UserError) return e.code;
  if (e instanceof SignInError) return "login_required";
  if (e instanceof OfflineError) return "offline";
  if (e instanceof IndexingError) return "indexing";
  return "error";
}
/** Safe for the logs: Apple's messages can hold account details. */
export const errorName = (e: unknown) => (e instanceof AppleError ? `AppleError ${e.code}` : e instanceof Error ? e.constructor.name : "unknown");
