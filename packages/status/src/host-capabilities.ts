// What a host lets the Living Tree see and draw, as `skill-heaven.host-capabilities/v0`
// (gaia-research docs/plans/living-desktop/CONTRACT.md §6).
//
// "unknown" is an answer. Nothing here is filled in from what a host ought to do:
// every value but "unknown" names its evidence. Rows f1–f24 and cells H0–H18 are
// in gaia-research docs/labs/harness-capability-matrix.md, gate (f).

import type { ConsoleProjection, ObservationClass } from "./console-host.js";

export const HOST_CAPABILITIES_SCHEMA = "skill-heaven.host-capabilities/v0" as const;

export const HOST_CAPABILITY_NAMES = [
  "skillListing",
  "localScan",
  "summonObservation",
  "bodyReadObservation",
  "nativeSkillObservation",
  "agentAttribution",
  "sessionLifecycle",
  "compactionObservation",
  "panel",
  "vectorGraph",
  "interactiveVector",
  "pointerInput",
  "deepLinks",
  "theming",
  "reducedMotionSignal",
  "preferencePersistence",
] as const;
export type HostCapabilityName = (typeof HOST_CAPABILITY_NAMES)[number];

export type CapabilityState = "native" | "degraded" | "unsupported" | "unknown";
export interface CapabilityEvidence {
  /** verified: seen live. static: the engine's declarations or test kit. doc: the vendor's page. */
  kind: "verified" | "static" | "doc" | "unknown";
  hostVersion?: string;
  ref?: string;
}
export interface HostCapability {
  state: CapabilityState;
  evidence: CapabilityEvidence;
}

export interface HostCapabilities {
  schema: typeof HOST_CAPABILITIES_SCHEMA;
  harness: string;
  hostVersion?: string;
  surface: "desktop" | "terminal" | "web" | "other";
  capabilities: Record<HostCapabilityName, HostCapability>;
}

/** Whatever is not declared is unknown. */
export function declareHost(
  host: Pick<HostCapabilities, "harness" | "surface" | "hostVersion">,
  known: Partial<Record<HostCapabilityName, HostCapability>>,
): HostCapabilities {
  const capabilities = Object.fromEntries(
    HOST_CAPABILITY_NAMES.map((name) => [name, known[name] ?? { state: "unknown", evidence: { kind: "unknown" } }]),
  ) as Record<HostCapabilityName, HostCapability>;
  return { schema: HOST_CAPABILITIES_SCHEMA, ...host, capabilities };
}

/** The Living Tree is a drawing in a panel. A host without both cannot offer it. */
export function canDrawLivingTree(host: HostCapabilities): boolean {
  return host.capabilities.panel.state === "native" && host.capabilities.vectorGraph.state === "native";
}

const live = (hostVersion: string, ref: string): HostCapability => ({ state: "native", evidence: { kind: "verified", hostVersion, ref } });
const declared = (state: CapabilityState, ref: string): HostCapability => ({ state, evidence: { kind: "static", hostVersion: "2.1.294", ref } });

/**
 * Claude Desktop, from the live run of 2026-10-09. Whether it shows summon results,
 * reads and agent ids as the terminal does was not checked (H10), so those stay
 * unknown, and so do the disk scan (H12), the store (H13) and session end (H16).
 */
export const CLAUDE_DESKTOP: HostCapabilities = declareHost(
  { harness: "claude-code", surface: "desktop", hostVersion: "2.1.293" },
  {
    skillListing: live("2.1.293", "f22"),
    nativeSkillObservation: live("2.1.293", "f23"),
    panel: live("2.1.293", "f14"),
    vectorGraph: live("2.1.293", "f15"),
    interactiveVector: live("2.1.293", "f18"),
    pointerInput: live("2.1.293", "f21"),
    theming: live("2.1.293", "f17"),
    deepLinks: declared("native", "f1"),
  },
);

/** Claude Code in a terminal. It draws no `Svg`, so it can report to a tree but not show one. */
export const CLAUDE_TERMINAL: HostCapabilities = declareHost(
  { harness: "claude-code", surface: "terminal", hostVersion: "2.1.294" },
  {
    summonObservation: live("2.1.294", "f11"),
    bodyReadObservation: live("2.1.294", "f11"),
    agentAttribution: live("2.1.294", "f11"),
    skillListing: declared("native", "f9"),
    nativeSkillObservation: declared("native", "f8"),
    vectorGraph: declared("unsupported", "f7"),
    interactiveVector: declared("unsupported", "f7"),
  },
);

const FROM_CLASS: Readonly<Record<ObservationClass, CapabilityState>> = {
  observed: "native",
  reported: "degraded",
  unavailable: "unsupported",
};

/** What the console table already says about another host. It says nothing about drawing a graph. */
export function hostFromConsole(harness: string, projection: ConsoleProjection): HostCapabilities {
  const version = projection.probe.version;
  const evidence: CapabilityEvidence = { kind: "static", ...(version === null ? {} : { hostVersion: version }), ref: "compat.ts" };
  const seen = (what: ObservationClass): HostCapability => ({ state: FROM_CLASS[what], evidence });
  return declareHost(
    { harness, surface: "terminal", ...(version === null ? {} : { hostVersion: version }) },
    {
      summonObservation: seen(projection.observes.summon),
      bodyReadObservation: seen(projection.observes.read),
      agentAttribution: seen(projection.observes.agents),
      panel: { state: projection.kind === "pane" ? "native" : projection.kind === "extension-ui" ? "degraded" : "unsupported", evidence },
    },
  );
}
