// Fake AI providers for tests: Anthropic Messages (/v1/messages) and OpenAI-compatible
// (/v1/chat/completions). The test sets the JSON answer; requests are recorded.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeAi {
  url: string;
  answer: unknown;
  requests: { path: string; headers: Record<string, unknown>; body: any }[];
  close(): Promise<void>;
}

export async function startFakeAi(): Promise<FakeAi> {
  const fake: FakeAi = { url: "", answer: {}, requests: [], close: async () => {} };
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      fake.requests.push({ path: req.url ?? "", headers: req.headers, body });
      const text = JSON.stringify(fake.answer);
      res.setHeader("content-type", "application/json");
      if (req.url?.endsWith("/v1/messages")) {
        if (req.headers["x-api-key"] !== "sk-test" && req.headers.authorization !== "Bearer sk-test") {
          res.statusCode = 401;
          return res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "bad key" } }));
        }
        return res.end(
          JSON.stringify({
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: body.model,
            content: [{ type: "text", text }],
            stop_reason: "end_turn",
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 10 },
          }),
        );
      }
      if (req.url?.endsWith("/chat/completions"))
        return res.end(JSON.stringify({ id: "c1", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }] }));
      res.statusCode = 404;
      res.end("{}");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake.close = () => new Promise((r) => server.close(() => r()));
  return fake;
}
