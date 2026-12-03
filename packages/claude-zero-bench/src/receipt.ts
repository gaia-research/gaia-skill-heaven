// Launch receipt v1 (schema/launch-receipt.v1.schema.json): construction
// helpers, the no-secrets gate, and `verify-receipt`.

import { existsSync, readFileSync, statSync } from "node:fs";
import { contrastKey, keySha256 } from "./contrast.js";
import { fileSha256 } from "./hash.js";

const st0 = (r: Record<string, any>) => r.execution?.status;

export const RECEIPT_SCHEMA = "gaia.claude-zero-bench.launch-receipt/v1";

export type CheckStatus = "met" | "met-with-residual" | "not-met" | "not-applicable" | "not-checked";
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

/** Structural + consistency + artifact-hash verification of a receipt file. */
export function verifyReceipt(path: string): VerifyResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const text = readFileSync(path, "utf-8");
  let r: Record<string, any>;
  try {
    r = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`not JSON: ${(e as Error).message}`], warnings };
  }
  if (r.schema !== RECEIPT_SCHEMA) errors.push(`schema is ${JSON.stringify(r.schema)}, expected ${RECEIPT_SCHEMA}`);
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
  if (r.evidenceClass === "sandboxed-candidate") {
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
      warnings.push(`artifact ${name} not present at ${ref.path} (not committed / moved); hash not re-checked`);
      continue;
    }
    if (ref.sha256 && fileSha256(ref.path) !== ref.sha256) errors.push(`artifact ${name} hash mismatch at ${ref.path}`);
  }
  return { ok: errors.length === 0, errors, warnings };
}
