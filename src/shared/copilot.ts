// Copilot types shared by main and renderer. The AI only proposes; nothing is written until the
// user applies the proposal.

export type CopilotProvider = "off" | "anthropic" | "openai" | "ollama";

export const COPILOT_DEFAULTS: Record<Exclude<CopilotProvider, "off">, { model: string; baseUrl: string }> = {
  anthropic: { model: "claude-opus-5-5", baseUrl: "" },
  openai: { model: "gpt-5", baseUrl: "https://api.openai.com/v1" },
  ollama: { model: "llama3.1", baseUrl: "http://localhost:11434/v1" },
};

export type CopilotAction =
  | { kind: "breakdown"; taskId: string }
  | { kind: "triage"; taskId: string }
  | { kind: "planDay" }
  | { kind: "extract"; listId: string; text: string }
  | { kind: "summarize"; listId: string };

export type ProposedChange =
  | { type: "createTask"; listId: string; title: string; due: string | null; important: boolean; note: string | null }
  | { type: "addStep"; taskId: string; text: string }
  | { type: "myDay"; taskId: string; reason: string }
  | { type: "setDue"; taskId: string; due: string | null }
  | { type: "setImportant"; taskId: string; important: boolean };

export interface Proposal {
  /** The model's comment or summary, shown as plain text. */
  text: string;
  changes: ProposedChange[];
  provider: string;
  model: string;
}

/** Exactly what goes to the provider (RF15). */
export interface CopilotPreview {
  provider: string;
  model: string;
  endpoint: string;
  system: string;
  user: string;
}

export interface CopilotStatus {
  provider: CopilotProvider;
  hasKey: boolean;
  /** The key is kept by the OS keychain (false: memory only, until Ergon closes). */
  keychain: boolean;
}
