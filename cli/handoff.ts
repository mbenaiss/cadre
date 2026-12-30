/**
 * Exit codes by which this program, which has no access to Docker, asks the host script (cli/cadre) to act. The same
 * numbers are written there. Docker keeps 125 to 127 for itself, and 1, 2 and 130 have their usual meaning.
 */
export const HANDOFF = {
  /** Settings were changed: start the server again, then run `wait`. */
  apply: 80,
  setup: 90,
  features: 91,
  restart: 92,
  logs: 93,
  update: 94,
  uninstall: 95,
} as const;

export type HostAction = Exclude<keyof typeof HANDOFF, "apply">;
