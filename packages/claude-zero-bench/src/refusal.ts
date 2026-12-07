// Every fail-closed path raises a Refusal with a stable code. The code is what
// the receipt records and what callers branch on; the message is for humans.

export const REFUSAL_CODES = [
  "SPEC_INVALID",
  "UNKNOWN_ARM_KIND",
  "PRODUCT_FLOOR_AS_PLACEBO",
  "PLACEBO_ROLE_MISMATCH",
  "ROUTE_MISMATCH",
  "SKILL_COUNT",
  "SKILL_NOT_FOUND",
  "SKILL_HASH_MISMATCH",
  "SKILL_TOOL_MISSING",
  "PROMPT_HASH_MISMATCH",
  "PROMPT_COMPOSITION_MISMATCH",
  "PATH_UNSAFE",
  "SEED_LAYOUT",
  "SEED_HASH_MISMATCH",
  "SEED_CONTAMINATED",
  "TRIAL_ROOT_UNUSABLE",
  "TRIAL_DIR_EXISTS",
  "ANCESTOR_CONTAMINATED",
  "ENV_FORBIDDEN",
  "ENV_ENVELOPE_VIOLATION",
  "HARNESS_MISSING",
  "HARNESS_VERSION_UNREADABLE",
  "HARNESS_UNVERIFIED",
  "AUTH_UNAVAILABLE",
  "AUTH_FAILED",
  "CONFINEMENT_UNAVAILABLE",
  "CONFINEMENT_SELFTEST_FAILED",
  "BYPASS_REQUIRES_CONFINEMENT",
  "PROXY_FAILED",
  "INVENTORY_MISMATCH",
  "INIT_NOT_OBSERVED",
  "HOOK_OBSERVED",
  "CREDENTIAL_RESIDUE",
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];

export class Refusal extends Error {
  constructor(
    readonly code: RefusalCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = "Refusal";
  }
}

export function refuse(code: RefusalCode, message: string): never {
  throw new Refusal(code, message);
}
