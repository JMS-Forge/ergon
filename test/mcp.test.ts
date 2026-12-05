import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { describe, expect, it } from "vitest";
import { connectAgent, startAgentServer } from "../src/main/agent-socket";
import { AuditLog } from "../src/main/audit";
import { createMcpServer } from "../src/main/mcp";

const stubEngine = () =>
  ({
    auth: { currentAccount: { id: "a" } },
    store: { data: { lists: { L1: { id: "L1", displayName: "Tarefas", wellknownListName: "defaultList" } }, tasks: {} } },
    outbox: { resolve: (id: string) => id },
    changed() {},
  }) as never;

describe("agent channel", () => {
  it("serves MCP to a client holding the token, and drops others", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ergon-agent-"));
    const errors: unknown[] = [];
    const srv = await startAgentServer(dir, async (socket) => {
      const mcp = createMcpServer({ engine: stubEngine(), audit: new AuditLog(null), writableLists: () => [], version: "t", timeZone: "UTC", today: () => "2030-01-01" });
      await mcp.connect(new StdioServerTransport(socket, socket)).catch((e) => errors.push(e));
    });
    const sock = await connectAgent(dir);
    const lines: string[] = [];
    sock.on("data", (c) => lines.push(...c.toString().split("\n").filter(Boolean)));
    sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } })}\n`);
    await expect.poll(() => lines.length, { timeout: 3000 }).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    expect(JSON.parse(lines[0]!).result.serverInfo.name).toBe("ergon");
    sock.destroy();
    srv.close();
  });
});

describe("agent channel auth", () => {
  it("drops a client with the wrong token", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ergon-agent-"));
    let served = 0;
    const srv = await startAgentServer(dir, async () => {
      served++;
    });
    const { writeFileSync } = await import("node:fs");
    const { readFileSync } = await import("node:fs");
    const [, path] = readFileSync(join(dir, "agent.token"), "utf8").split("\n");
    writeFileSync(join(dir, "agent.token"), `${"0".repeat(64)}\n${path}\n`);
    const sock = await connectAgent(dir);
    await new Promise((r) => sock.on("close", r));
    expect(served).toBe(0);
    srv.close();
  });
});
