import { test } from "node:test"
import assert from "node:assert/strict"
import { forward } from "../dist/index.js"

test("posts the message with the key and returns one line", async () => {
  let seen
  const fetch = async (url, init) => {
    seen = { url, init }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: [] } }, null, 2), { status: 200 })
  }
  const out = await forward('{"jsonrpc":"2.0","id":1,"method":"tools/list"}', { apiKey: "jv_live_k", fetch })
  assert.equal(seen.url, "https://api.jetvps.cloud/v1/mcp")
  assert.equal(seen.init.headers.Authorization, "Bearer jv_live_k")
  assert.ok(!out.includes("\n"))
  assert.deepEqual(JSON.parse(out), { jsonrpc: "2.0", id: 1, result: { tools: [] } })
})

test("notifications (202) write nothing; errors keep the request id", async () => {
  assert.equal(await forward('{"jsonrpc":"2.0","method":"notifications/initialized"}', { apiKey: "k", fetch: async () => new Response(null, { status: 202 }) }), null)
  const out = await forward('{"jsonrpc":"2.0","id":9,"method":"tools/list"}', { apiKey: "k", fetch: async () => new Response('{"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"bad key"}}', { status: 401 }) })
  assert.equal(JSON.parse(out).id, 9)
})

test("no key, bad JSON, network down", async () => {
  assert.match(await forward('{"jsonrpc":"2.0","id":2,"method":"x"}', {}), /JETVPS_API_KEY/)
  assert.equal(JSON.parse(await forward("{oops", { apiKey: "k" })).error.code, -32700)
  const down = await forward('{"jsonrpc":"2.0","id":3,"method":"x"}', { apiKey: "k", fetch: async () => { throw new Error("ECONNREFUSED") } })
  assert.match(JSON.parse(down).error.message, /unreachable/)
})
