import { test } from "node:test"
import assert from "node:assert/strict"
import { JetVPS, JetVPSError } from "../dist/index.js"

const mock = (handler) => {
  const calls = []
  const f = async (url, init) => {
    calls.push({ url: String(url), init })
    return handler(String(url), init, calls.length)
  }
  return { f, calls }
}
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })

test("unwraps the envelope, sends the key and the query", async () => {
  const m = mock(() => json(200, { data: [{ code: "eco-1" }], meta: {} }))
  const jv = new JetVPS({ apiKey: "jv_live_x", fetch: m.f })
  const plans = await jv.plans({ location: "de-fra", hardware: ["a", "b"], empty: "", nothing: undefined })
  assert.deepEqual(plans, [{ code: "eco-1" }])
  const u = new URL(m.calls[0].url)
  assert.equal(u.origin + u.pathname, "https://api.jetvps.cloud/v1/catalog/plans")
  assert.equal(u.searchParams.get("location"), "de-fra")
  assert.deepEqual(u.searchParams.getAll("hardware"), ["a", "b"])
  assert.equal(u.searchParams.has("empty"), false)
  assert.equal(m.calls[0].init.headers.Authorization, "Bearer jv_live_x")
})

test("errors carry the stable code", async () => {
  const m = mock(() => json(409, { error: { code: "catalog.out_of_stock", message: "Нет мест", details: { a: 1 } } }, { "x-request-id": "r1" }))
  const jv = new JetVPS({ fetch: m.f })
  await assert.rejects(jv.createOrder({ plan_code: "x" }), (e) => e instanceof JetVPSError && e.code === "catalog.out_of_stock" && e.status === 409 && e.requestId === "r1" && e.details.a === 1)
  assert.ok(m.calls[0].init.headers["Idempotency-Key"], "orders get an idempotency key")
})

test("429 with Retry-After is retried", async () => {
  const m = mock((_u, _i, n) => (n === 1 ? json(429, { error: { code: "rate_limited", message: "x" } }, { "retry-after": "1" }) : json(200, { data: { ok: true } })))
  const jv = new JetVPS({ fetch: m.f })
  assert.deepEqual(await jv.meta(), { ok: true })
  assert.equal(m.calls.length, 2)
})

test("non-JSON error page and network failure", async () => {
  const jv = new JetVPS({ fetch: async () => new Response("502 Bad Gateway", { status: 502 }) })
  await assert.rejects(jv.meta(), (e) => e.code === "http.502")
  const down = new JetVPS({ fetch: async () => { throw new TypeError("fetch failed") } })
  await assert.rejects(down.meta(), (e) => e.code === "network.error")
})

test("custom base URL and 202 without body", async () => {
  const m = mock(() => new Response(null, { status: 202 }))
  const jv = new JetVPS({ baseUrl: "https://example.test/", fetch: m.f })
  assert.equal(await jv.cancelOrder("o1"), undefined)
  assert.equal(m.calls[0].url, "https://example.test/v1/orders/o1/cancel")
})
