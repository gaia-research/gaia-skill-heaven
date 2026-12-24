// The person's two forms (#126 reshape, B4). The agent has no tool that
// approves: `approve` and `widen` ask the server to show its own MCP elicitation
// form, and only what comes back from that form is recorded. Plain words on
// screen; the plan digest is recorded in the trace, never shown. herdr and tmux
// are allowed (R6): the environment is recorded, never refused. An answer from a
// test driver is labelled so and is never counted as the person's.
import type { UltraAttribution, UltraWidenKind } from "skill-zero";

export type ElicitationRequest = Readonly<{ message: string; requestedSchema: Record<string, unknown> }>;
export type ElicitationResponse = Readonly<{ action: "accept" | "decline" | "cancel"; content?: Record<string, unknown> }>;
export type ElicitationClient = (request: ElicitationRequest) => Promise<ElicitationResponse>;

export const MULTIPLEXER_ENV_VARS = ["HERDR_ENV", "HERDR_SOCKET_PATH", "TMUX"] as const;
export const TEST_DRIVER_ENV = "SKILL_ULTRA_TEST_DRIVER";

export function attribution(env: NodeJS.ProcessEnv = process.env): UltraAttribution {
  return {
    multiplexed: MULTIPLEXER_ENV_VARS.some((key) => (env[key] ?? "").length > 0),
    testDriver: env[TEST_DRIVER_ENV] === "1",
  };
}

type FormAnswer<T extends string> = Readonly<{ answer: T; words?: string }> | Readonly<{ answer: null; why: string }>;

async function ask<T extends string>(
  elicit: ElicitationClient | undefined,
  message: string,
  title: string,
  choices: Readonly<Record<string, T>>,
  wordsTitle: string,
): Promise<FormAnswer<T>> {
  if (!elicit) {
    return { answer: null, why: "This client cannot show the server's form, so the person cannot answer here. Nothing changed." };
  }
  let response: ElicitationResponse;
  try {
    response = await elicit({
      message,
      requestedSchema: {
        type: "object",
        properties: {
          answer: { type: "string", title, enum: Object.keys(choices) },
          words: { type: "string", title: wordsTitle },
        },
        required: ["answer"],
      },
    });
  } catch (error) {
    return { answer: null, why: `The form could not be shown (${error instanceof Error ? error.message : String(error)}). Nothing changed.` };
  }
  if (response.action !== "accept") return { answer: null, why: "The form was closed without an answer. Nothing changed." };
  const picked = response.content?.answer;
  if (typeof picked !== "string" || !Object.hasOwn(choices, picked)) return { answer: null, why: "The form came back without a choice. Nothing changed." };
  const words = typeof response.content?.words === "string" ? response.content.words.trim() : "";
  return { answer: choices[picked]!, ...(words ? { words } : {}) };
}

export function askApproval(elicit: ElicitationClient | undefined, goal: string, phases: number) {
  return ask(
    elicit,
    `Start this plan?\n\n${goal}\n\n${phases} phase${phases === 1 ? "" : "s"}. The whole plan is printed above in the conversation. Approve starts it. Change sends your words back so the plan is redrafted. Stop ends the campaign.`,
    "Start this plan?",
    { Approve: "approve", Change: "change", Stop: "stop" } as const,
    "What should change? (with Change)",
  );
}

const WIDEN_LABEL: Readonly<Record<UltraWidenKind, string>> = {
  "human-only": "A new action only you take",
  "human-led-skill": "A human-led skill",
  scope: "Work beyond the goal",
};

/**
 * The form names exactly what would be allowed: for a human-led skill, the
 * skill id that is recorded and the situation it is for (INV-U6).
 */
export function widenMessage(kind: UltraWidenKind, what: string, why: string, skill?: string): string {
  const head = kind === "human-led-skill" && skill ? `${WIDEN_LABEL[kind]}: ${skill}\nFor: ${what}` : `${WIDEN_LABEL[kind]}: ${what}`;
  return `Widen the approved plan?\n\n${head}\nWhy: ${why}`;
}

export function askWiden(elicit: ElicitationClient | undefined, kind: UltraWidenKind, what: string, why: string, skill?: string) {
  return ask(
    elicit,
    widenMessage(kind, what, why, skill),
    "Allow this?",
    { Allow: "allow", "Don't allow": "deny", "Change the plan": "change", Stop: "stop" } as const,
    "Anything to add? (with Change the plan)",
  );
}

export function askLocalSource(elicit: ElicitationClient | undefined, skill: string) {
  return ask(
    elicit,
    `Use ${skill} now? It comes from a local folder, not from the canonical Skill Tree.`,
    `Use ${skill}?`,
    { Yes: "yes", No: "no" } as const,
    "Anything to add?",
  );
}

export function askPick(elicit: ElicitationClient | undefined, skill: string, local = false) {
  return ask(
    elicit,
    `Use ${skill} now? It is a human-led skill the plan does not name.${local ? " It also comes from a local folder, not from the canonical Skill Tree." : ""}`,
    `Use ${skill}?`,
    { Yes: "yes", No: "no" } as const,
    "Anything to add?",
  );
}
