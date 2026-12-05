// Local channel between `ergon --mcp` (started by an agent) and the running app. A Unix socket (or
// a named pipe on Windows) in the user's data folder, plus a random token in a 0600 file that the
// client sends as the first line: only processes of this user can read it.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";

export function agentEndpoint(dataDir: string): { path: string; tokenFile: string } {
  const path =
    process.platform === "win32"
      ? `\\\\.\\pipe\\ergon-agent-${createHash("sha256").update(dataDir.toLowerCase()).digest("hex").slice(0, 16)}`
      : join(dataDir, "agent.sock");
  return { path, tokenFile: join(dataDir, "agent.token") };
}

const MAX_HELLO = 256;

/**
 * Listens for agent connections. `onAgent` gets each authenticated socket, paused; it is resumed
 * once the returned promise settles (so the reader is attached before data flows).
 */
export function startAgentServer(dataDir: string, onAgent: (socket: Socket) => Promise<void>): Promise<Server> {
  const { path, tokenFile } = agentEndpoint(dataDir);
  const token = randomBytes(32).toString("hex");
  writeFileSync(tokenFile, token, { mode: 0o600 });
  chmodSync(tokenFile, 0o600);
  if (process.platform !== "win32" && existsSync(path)) rmSync(path, { force: true });

  const server = createServer((socket) => {
    let hello = Buffer.alloc(0);
    const timer = setTimeout(() => socket.destroy(), 5000);
    const onData = (chunk: Buffer) => {
      hello = Buffer.concat([hello, chunk]);
      const nl = hello.indexOf(10);
      if (nl < 0) {
        if (hello.length > MAX_HELLO) socket.destroy();
        return;
      }
      socket.off("data", onData);
      clearTimeout(timer);
      const given = hello.subarray(0, nl);
      const expected = Buffer.from(token);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        socket.destroy();
        return;
      }
      socket.pause();
      const rest = hello.subarray(nl + 1);
      if (rest.length) socket.unshift(rest);
      onAgent(socket).then(
        () => socket.resume(),
        () => socket.destroy(),
      );
    };
    socket.on("data", onData);
    socket.on("error", () => socket.destroy());
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => {
      if (process.platform !== "win32") chmodSync(path, 0o600);
      resolve(server);
    });
  });
}

/** Opens an authenticated connection, or throws (ENOENT/ECONNREFUSED when the app is not running). */
export function connectAgent(dataDir: string): Promise<Socket> {
  const { path, tokenFile } = agentEndpoint(dataDir);
  const token = readFileSync(tokenFile, "utf8").trim();
  return new Promise((resolve, reject) => {
    const socket = connect(path, () => {
      socket.off("error", reject);
      socket.write(`${token}\n`);
      resolve(socket);
    });
    socket.once("error", reject);
  });
}

/**
 * `ergon --mcp`: pipes stdin/stdout to the app, starting it hidden if needed. Resolves when either
 * side closes.
 */
export async function runBridge(dataDir: string, launchApp: () => void, log: (msg: string) => void): Promise<void> {
  let socket: Socket | null = null;
  let launched = false;
  for (let i = 0; i < 100 && !socket; i++) {
    try {
      socket = await connectAgent(dataDir);
    } catch {
      if (!launched) {
        launched = true;
        log("Ergon is not running: starting it in the background.");
        launchApp();
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  if (!socket) throw new Error("Could not reach Ergon. Open the app once and sign in, then try again.");
  const s = socket;
  if (process.env.ERGON_DEBUG) log(`connected to ${agentEndpoint(dataDir).path}`);
  s.on("error", (e) => log(`channel error: ${e.message}`));
  await new Promise<void>((resolve) => {
    process.stdin.pipe(s);
    s.pipe(process.stdout);
    s.on("close", () => {
      if (process.env.ERGON_DEBUG) log("channel closed by Ergon");
      resolve();
    });
    process.stdin.on("end", () => {
      if (process.env.ERGON_DEBUG) log("stdin ended");
      s.end();
    });
  });
}
