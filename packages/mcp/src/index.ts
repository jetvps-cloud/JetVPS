#!/usr/bin/env node
/**
 * JetVPS MCP server for stdio clients (Claude Desktop, Cursor, Windsurf, Cline…).
 *
 * The tools live on our side — https://api.jetvps.cloud/v1/mcp (MCP Streamable HTTP, JSON answers). This package
 * is a thin bridge: every JSON-RPC message from stdin is posted there with your API key and the answer is written
 * to stdout. Clients that speak Streamable HTTP can use the URL directly, without this package.
 *
 *   JETVPS_API_KEY=jv_live_… npx -y @jetvps/mcp
 */
import { realpathSync } from "node:fs"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"

const VERSION = "0.1.0"
export const DEFAULT_URL = "https://api.jetvps.cloud/v1/mcp"

export interface BridgeOptions {
  apiKey?: string
  url?: string
  fetch?: typeof fetch
  write?: (line: string) => void
  log?: (line: string) => void
}

/** Posts one JSON-RPC message (or batch) and returns the line to write, or null (notification / 202). */
export async function forward(raw: string, opts: BridgeOptions): Promise<string | null> {
  let msg: any
  try {
    msg = JSON.parse(raw)
  } catch {
    return JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })
  }
  const ids = (Array.isArray(msg) ? msg : [msg]).filter((m) => m && m.id !== undefined).map((m) => m.id)
  const fail = (message: string, code = -32603) =>
    ids.length ? ids.map((id) => JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } })).join("\n") : null
  if (!opts.apiKey) return fail("JETVPS_API_KEY is not set: create a key at https://console.jetvps.cloud/app/developers", -32001)
  let res: Response
  try {
    res = await (opts.fetch ?? fetch)(opts.url ?? DEFAULT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "User-Agent": `jetvps-mcp/${VERSION} node/${process.versions.node}`,
      },
      body: raw,
    })
  } catch (e) {
    return fail(`JetVPS is unreachable: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (res.status === 202 || res.status === 204) return null
  const text = await res.text()
  try {
    const ans = JSON.parse(text)
    // an auth / rate error is answered before the body is read (id: null) — give it the request's id back
    if (ans && !Array.isArray(ans) && ans.id === null && ids.length === 1) ans.id = ids[0]
    return JSON.stringify(ans) // one message per line on stdio
  } catch {
    return fail(`JetVPS answered HTTP ${res.status}`)
  }
}

export function run(opts: BridgeOptions = {}): void {
  const o: BridgeOptions = {
    apiKey: opts.apiKey ?? process.env.JETVPS_API_KEY,
    url: opts.url ?? process.env.JETVPS_MCP_URL ?? DEFAULT_URL,
    write: opts.write ?? ((l) => process.stdout.write(l + "\n")),
    log: opts.log ?? ((l) => process.stderr.write(`[jetvps-mcp] ${l}\n`)),
    fetch: opts.fetch,
  }
  if (!o.apiKey) o.log!("JETVPS_API_KEY is not set — every call will ask for it")
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on("line", (line) => {
    if (!line.trim()) return
    forward(line, o).then((out) => out && o.write!(out), (e) => o.log!(String(e)))
  })
}

// run when executed directly or through the npm bin link (node_modules/.bin/…), not when imported by tests
const self = (() => {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()
if (self || process.env.JETVPS_MCP_RUN === "1") {
  if (process.argv.includes("--version")) process.stdout.write(VERSION + "\n")
  else run()
}
