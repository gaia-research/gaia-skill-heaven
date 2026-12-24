import { z } from "zod";

const evidenceSchema = z
  .object({
    class: z.string().optional(),
    grade: z.string().optional(),
    type: z.string().optional(),
    source: z.string().url(),
    evaluator: z.string().optional(),
    date: z.string().optional(),
    notes: z.string().optional(),
    trustNumber: z.number().optional(),
  })
  .passthrough();

const genericSkillSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    type: z.string().min(1),
    title: z.string().optional(),
    summary: z.string().optional(),
    description: z.string(),
    prerequisites: z.array(z.string()).default([]),
    derivatives: z.array(z.string()).default([]),
    evidence: z.array(evidenceSchema).default([]),
    status: z.string(),
    namedMaxLevel: z.string().optional(),
    overallTrustGrade: z.string().optional(),
    updatedAt: z.string().optional(),
  })
  .passthrough();

const trustFieldSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z
    .object({
      value: z.union([z.string(), z.number(), z.boolean()]),
      score: z.number().optional(),
      label: z.string().optional(),
    })
    .passthrough(),
]);

const namedSkillSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    title: z.string().optional(),
    contributor: z.string().min(1),
    genericSkillRef: z.string().min(1),
    invocation: z.enum(["human", "model", "any"]).optional(),
    origin: z
      .preprocess(
        (val) => (typeof val === "boolean" ? undefined : val),
        z.enum(["tree", "fleet"]).optional(),
      ),
    status: z.string(),
    level: z.string().optional(),
    description: z.string(),
    frontmatter: z.record(z.unknown()).optional(),
    catalogRef: z.string().min(1).optional(),
    tags: z.array(z.string()).default([]),
    links: z.record(z.unknown()).default({}),
    evidence: z.array(evidenceSchema).default([]),
    trustMagnitude: z.number().optional(),
    overallTrustGrade: z.string().optional(),
    trust: z.record(trustFieldSchema).optional(),
    type: z.string().optional(),
    updatedAt: z.string().optional(),
    installable: z.boolean().optional(),
    suiteComponents: z.array(z.string()).optional(),
  })
  .passthrough();

export const genericRegistrySchema = z
  .object({
    $schema: z.string().optional(),
    contractVersion: z.string().optional(),
    schemaVersion: z.string().optional(),
    generatedAt: z.string().min(1),
    skills: z.array(genericSkillSchema),
  })
  .passthrough();

export const namedRegistrySchema = z
  .object({
    contractVersion: z.string().optional(),
    schemaVersion: z.string().optional(),
    generatedAt: z.string().min(1),
    buckets: z.record(z.array(namedSkillSchema)),
    awaitingClassification: z.array(namedSkillSchema).optional(),
  })
  .passthrough();

/** Escapes what a terminal would act on or not show: control, format and line-separator characters. */
export function visible(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (found) =>
    Array.from({ length: found.length }, (_, i) => `\\u${found.charCodeAt(i).toString(16).padStart(4, "0")}`).join(""),
  );
}

/** Why a text is not JSON. The parser quotes a piece of the text it read. */
export function jsonProblem(error: unknown): string {
  return visible(error instanceof Error ? error.message : String(error));
}

/** The first few problems and how many more there are: a damaged catalog can have millions. */
export function validationSummary(error: z.ZodError, shown = 3): string {
  // Paths hold names from the catalog, so each part stays short, and the field at the end visible.
  const short = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most)}…` : text);
  const quoted = (text: string): string => visible(JSON.stringify(text));
  const first = error.issues
    .slice(0, shown)
    .map(({ path, message }) => `${quoted(path.map((part) => short(String(part), 60)).join("."))}: ${quoted(short(message, 200))}`);
  const more = error.issues.length - first.length;
  return first.join("; ") + (more > 0 ? `; and ${more} more` : "");
}
