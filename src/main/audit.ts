// Local, append-only record of what agents (MCP) and the Copilot did. It never stores task
// contents, prompts, answers or credentials: only who, which action, which ids and the outcome.
import { appendFileSync, existsSync, renameSync, statSync } from "node:fs";

export interface AuditEntry {
  source: "mcp" | "copilot";
  action: string;
  listId?: string;
  taskId?: string;
  result: "ok" | "denied" | "error";
  detail?: string;
  provider?: string;
  model?: string;
  /** Characters sent to an AI provider. */
  chars?: number;
}

/** From this size the log rotates: the current file becomes <name>.1, replacing the older one. */
export const AUDIT_MAX_SIZE = 5 * 1024 * 1024;

export class AuditLog {
  constructor(readonly file: string | null) {}

  write(entry: AuditEntry): void {
    if (!this.file) return;
    try {
      if (existsSync(this.file) && statSync(this.file).size > AUDIT_MAX_SIZE) renameSync(this.file, `${this.file}.1`);
      appendFileSync(this.file, `${JSON.stringify({ time: new Date().toISOString(), ...entry })}\n`, { mode: 0o600 });
    } catch {
      // Auditing must never break the action itself.
    }
  }
}
