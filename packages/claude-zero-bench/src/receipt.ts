// Launch receipt v2 (schema/launch-receipt.v2.schema.json): construction
// helpers, the no-secrets gate, and `verify-receipt`.
//
// v2 (hardening round 2026-12-03) changes MEANING, hence the major bump:
// evidence classes are only `invalid` | `smoke` (`sandboxed-candidate` is
// gone; smoke is the top class on this backend), confinement is reported
// separately (isolation.confinement.verdict verified|partial|failed), every
// receipt carries a `b5` block (status not-established) and a `seal` that
// binds it to the launcher's append-only ledger. v1 receipts still verify on a
// legacy path, with a warning that they are unsealed.

import { existsSync, readFileSync, statSync } from "node:fs";
import { contrastKey, keySha256 } from "./contrast.js";
import { fileSha256 } from "./hash.js";
import { checkAgainstLedger, ledgerPathDefault } from "./ledger.js";

const st0 = (r: Record<string, any>) => r.execution?.status;

export const RECEIPT_SCHEMA = "gaia.claude-zero-bench.launch-receipt/v2";
export const RECEIPT_SCHEMA_V1 = "gaia.claude-zero-bench.launch-receipt/v1";

/** `asserted`: bounded by the profile but not measured for this launch (the
 * per-launch self-test measures representative channels only). Only a
 * measured check may say `met`. */
export type CheckStatus = "met" | "met-with-residual" | "asserted" | "not-met" | "not-applicable" | "not-checked";
/** Checks whose `not-met` makes a launch invalid (classify and verify-receipt). */
export const INVALIDATING_CHECKS: readonly string[] = ["launcher-commit-clean", "harness-identity", "workspace-clean-after-run", "residual-skill-not-invoked", "fresh-harness-config", "no-surviving-processes"];

export interface IsolationCheck {
  id: string;
  layer: "harness-composition" | "os-confinement" | "provenance";
  status: CheckStatus;
  evidence: string;
  residual?: string;
}

export interface ArtifactRef {
  path: string;
  sha256: string | null;
  bytes: number | null;
}

export function artifact(path: string): ArtifactRef {
  if (!existsSync(path)) return { path, sha256: null, bytes: null };
  return { path, sha256: fileSha256(path), bytes: statSync(path).size };
}

/** Shapes that look like credentials. Matching ANY of these in a receipt is a
 * defect even when the value is not the brokered token. */
export const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[a-z0-9]+-[A-Za-z0-9_\-]{8,}/,
  /"(accessToken|refreshToken|access_token|refresh_token|apiKey|api_key|password|secret)"\s*:\s*"[^"]+"/i,
  /\bBearer\s+[A-Za-z0-9._\-]{16,}/,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
];

export function findSecrets(text: string, knownValues: string[] = []): string[] {
  const hits: string[] = [];
  for (const v of knownValues) if (v && text.includes(v)) hits.push("brokered credential value");
  for (const re of SECRET_PATTERNS) if (re.test(text)) hits.push(`pattern ${re.source.slice(0, 40)}`);
  return hits;
}

export function assertNoSecrets(text: string, knownValues: string[] = []): void {
  const hits = findSecrets(text, knownValues);
  if (hits.length) throw new Error(`receipt would serialize secret material (${hits.join("; ")}); refusing to write it`);
}

export interface VerifyResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export interface VerifyOptions {
  /** the verifier's ledger (default: ledgerPathDefault()); never the path the receipt names. */
  ledgerPath?: string;
  /** downgrade a missing artifact file from an error to a warning (e.g. a
   * receipt committed without its stream). */
  allowMissingArtifacts?: boolean;
}

/** Structural + consistency + artifact re-hash + ledger seal verification. */
export function verifyReceipt(path: string, opts: VerifyOptions = {}): VerifyResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const text = readFileSync(path, "utf-8");
  let r: Record<string, any>;
  try {
    r = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`not JSON: ${(e as Error).message}`], warnings };
  }
  const v1 = r.schema === RECEIPT_SCHEMA_V1;
  if (r.schema !== RECEIPT_SCHEMA && !v1) errors.push(`schema is ${JSON.stringify(r.schema)}, expected ${RECEIPT_SCHEMA}`);
  if (v1) warnings.push("LEGACY v1 receipt: unsealed (no ledger entry), evidence classes of the pre-hardening meaning; it overstated isolation (see README: receipt v2)");
  for (const k of ["receiptId", "createdAt", "command", "launcher", "harness", "arm", "execution", "isolation", "inventory", "auth", "evidenceClass", "notes"]) {
    if (!(k in r)) errors.push(`missing required field ${k}`);
  }
  const secrets = findSecrets(text);
  if (secrets.length) errors.push(`secret-like material present: ${secrets.join("; ")}`);
  const arm = r.arm ?? {};
  if (arm.isPlacebo && arm.kind !== "placebo" && arm.kind !== "route-matched-placebo") errors.push(`isPlacebo true on kind ${arm.kind}`);
  const wantVariant = arm.kind === "placebo" ? "doorless-floor-of-record" : arm.kind === "route-matched-placebo" ? "route-matched" : null;
  if (arm.kind && "placeboVariant" in arm && arm.placeboVariant !== wantVariant) errors.push(`placeboVariant ${JSON.stringify(arm.placeboVariant)} does not match kind ${arm.kind}`);
  if (arm.kind && arm.route) {
    const wantRoute = arm.kind === "placebo" ? "floor" : arm.kind === "product-floor" ? "product-floor" : "curated";
    if (arm.route !== wantRoute) errors.push(`arm.route ${arm.route} does not match kind ${arm.kind} (expected ${wantRoute})`);
  }
  if (r.contrast) {
    const k = contrastKey(r);
    if (r.contrast.keySha256 !== keySha256(k) || JSON.stringify(r.contrast.key) !== JSON.stringify(k)) errors.push("contrast.key/keySha256 do not match the receipt's own fields (edited after writing?)");
  } else if (st0(r) === "completed") warnings.push("no contrast key (receipt predates contrast keys); it cannot enter a `contrast` check");
  if (arm.kind === "product-floor" && arm.isPlacebo) errors.push("product-floor marked as placebo");
  if (arm.kind === "product-floor" && !arm.isProductFloorComparison) errors.push("product-floor arm not labelled as a product-floor comparison");
  if (arm.isPlacebo && Array.isArray(r.inputs?.skills) && r.inputs.skills.length) errors.push("placebo receipt lists admitted skills");
  const st = r.execution?.status;
  if (st === "refused" && !r.execution?.refusal?.code) errors.push("refused without a refusal code");
  if (!v1) {
    if (r.evidenceClass !== "invalid" && r.evidenceClass !== "smoke") errors.push(`evidenceClass ${JSON.stringify(r.evidenceClass)} is not a v2 class (invalid | smoke)`);
    if (r.b5?.status !== "not-established") errors.push("b5 block missing or claims B5 is established (this backend cannot establish it)");
    if (r.evidenceClass === "smoke") {
      if (st0(r) !== "completed") errors.push("smoke requires execution.status completed");
      if (r.inventory?.verdict !== "match") errors.push("smoke requires inventory verdict match");
      if (r.harness?.identity?.verified !== true) errors.push("smoke requires a verified harness identity");
      const inv = INVALIDATING_CHECKS;
      const bad = (r.isolation?.checks ?? []).filter((c: IsolationCheck) => inv.includes(c.id) && c.status === "not-met");
      if (bad.length) errors.push(`smoke with invalidating checks not met: ${bad.map((c: IsolationCheck) => c.id).join(", ")}`);
      if ((r.notes ?? []).some((n: string) => n.startsWith("QUALIFICATION RUN"))) errors.push("a qualification run cannot be smoke");
    }
    for (const c of (r.isolation?.checks ?? []) as IsolationCheck[]) {
      if ((c.id === "no-host-mutation" || c.id === "cross-arm-isolation") && c.status === "met") errors.push(`${c.id} says met, but it is not measured (must be asserted or not-met)`);
    }
    if (!r.seal || r.seal.status === "unsealed") errors.push(`receipt is not sealed${r.seal?.error ? ` (${r.seal.error})` : ""}`);
    else {
      const lc = checkAgainstLedger(r, opts.ledgerPath ?? ledgerPathDefault());
      errors.push(...lc.errors);
      warnings.push(...lc.warnings);
    }
  }
  if (v1 && r.evidenceClass === "sandboxed-candidate") {
    if (st !== "completed") errors.push("sandboxed-candidate requires execution.status completed");
    if (r.inventory?.verdict !== "match") errors.push("sandboxed-candidate requires inventory verdict match");
    if (r.isolation?.osConfinement?.status !== "active") errors.push("sandboxed-candidate requires active OS confinement");
    const bad = (r.isolation?.checks ?? []).filter((c: IsolationCheck) => c.status === "not-met" || c.status === "not-checked");
    if (bad.length) errors.push(`sandboxed-candidate with unmet checks: ${bad.map((c: IsolationCheck) => c.id).join(", ")}`);
  }
  if ((st === "refused" || st === "failed" || st === "timeout") && r.evidenceClass !== "invalid") errors.push(`status ${st} must have evidenceClass invalid`);
  for (const [name, ref] of Object.entries((r.artifacts ?? {}) as Record<string, ArtifactRef | null>)) {
    if (!ref || !ref.path) continue;
    if (!existsSync(ref.path)) {
      if (ref.sha256 === null) continue; // recorded as absent at write time
      (opts.allowMissingArtifacts || v1 ? warnings : errors).push(`artifact ${name} not present at ${ref.path}; its hash cannot be re-checked${opts.allowMissingArtifacts || v1 ? "" : " (pass --allow-missing-artifacts to accept)"}`);
      continue;
    }
    if (!ref.sha256) errors.push(`artifact ${name} exists at ${ref.path} but the receipt recorded no hash for it`);
    else if (fileSha256(ref.path) !== ref.sha256) errors.push(`artifact ${name} hash mismatch at ${ref.path}`);
  }
  return { ok: errors.length === 0, errors, warnings };
}
