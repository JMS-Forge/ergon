// The only bridge between the sandboxed renderer and the main process: named invokes and pushes.
import { contextBridge, ipcRenderer } from "electron";
import { INVOKE_CHANNELS, PUSH_CHANNELS, type ErgonApi } from "../shared/api";

const api: Record<string, unknown> = {};
for (const channel of INVOKE_CHANNELS) {
  const [group, method] = channel.split(":") as [string, string];
  const target = (api[group] ??= {}) as Record<string, unknown>;
  target[method] = (...args: unknown[]) => ipcRenderer.invoke(channel, ...args);
}

api.on = (channel: string, fn: (payload: unknown) => void) => {
  if (!(PUSH_CHANNELS as readonly string[]).includes(channel)) throw new Error(`unknown channel ${channel}`);
  const listener = (_e: unknown, payload: unknown) => fn(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld("ergon", api as unknown as ErgonApi);
