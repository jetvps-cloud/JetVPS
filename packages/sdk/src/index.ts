/**
 * Official JetVPS API client — https://jetvps.cloud/developers/
 *
 * ```ts
 * import { JetVPS } from "@jetvps/sdk"
 * const jv = new JetVPS({ apiKey: process.env.JETVPS_API_KEY })
 * const plans = await jv.plans({ location: "de-fra" })
 * const servers = await jv.servers()
 * ```
 *
 * Every method returns the `data` of the API envelope and throws {@link JetVPSError} on an error answer.
 * Types come from the public OpenAPI schema (`schema.d.ts`), so responses are typed end to end.
 */
import type { components, paths } from "./schema.js"

export type { components, paths }
export type Schemas = components["schemas"]

export const DEFAULT_BASE_URL = "https://api.jetvps.cloud"
export const VERSION = "0.1.0"

type JsonOf<R> = R extends { content: { "application/json": infer J } } ? J : unknown
type OkOf<O> = O extends { responses: infer R }
  ? R extends { 200: infer A } ? JsonOf<A> : R extends { 201: infer B } ? JsonOf<B> : R extends { 202: infer C } ? JsonOf<C> : unknown
  : unknown
type Unwrap<J> = J extends { data: infer D } ? D : J
type Method = "get" | "post" | "patch" | "delete" | "put"
/** What a call to `path` with `method` returns (the envelope's `data`). */
export type Result<P extends keyof paths, M extends Method> = M extends keyof paths[P] ? Unwrap<OkOf<paths[P][M]>> : never
type BodyOf<P extends keyof paths, M extends Method> = M extends keyof paths[P]
  ? paths[P][M] extends { requestBody?: { content: { "application/json": infer B } } } ? B : never
  : never

export type Query = Record<string, string | number | boolean | null | undefined | Array<string | number>>

export interface ClientOptions {
  /** Personal API key `jv_live_…` (cabinet → Settings → API keys). Public catalog methods work without it. */
  apiKey?: string
  /** Default https://api.jetvps.cloud */
  baseUrl?: string
  /** Custom fetch (tests, proxies). Default: global fetch (Node 18+, browsers, Deno, Bun). */
  fetch?: typeof fetch
  /** Per-request timeout, ms. Default 30 000. */
  timeoutMs?: number
  /** Appended to the User-Agent (Node only; browsers set their own). */
  userAgent?: string
  /** Accept-Language: "ru" (default on the API side) or "en". */
  locale?: "ru" | "en"
}

export interface RequestOptions {
  query?: Query
  body?: unknown
  /** Sent as Idempotency-Key: a repeated request with the same key does not create a second order / payment. */
  idempotencyKey?: string
  signal?: AbortSignal
}

/** An error answer of the API: `code` is stable (e.g. `catalog.out_of_stock`, `billing.insufficient_balance`). */
export class JetVPSError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown> | undefined
  readonly requestId: string | undefined
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>, requestId?: string) {
    super(`${code}: ${message}`)
    this.name = "JetVPSError"
    this.status = status
    this.code = code
    this.details = details
    this.requestId = requestId
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const uuid = () =>
  globalThis.crypto?.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16))

export class JetVPS {
  readonly baseUrl: string
  private readonly apiKey?: string
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  private readonly headers: Record<string, string>

  constructor(opts: ClientOptions = {}) {
    this.apiKey = opts.apiKey || undefined
    this.baseUrl = (opts.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "")
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis)
    this.timeoutMs = opts.timeoutMs ?? 30_000
    this.headers = { Accept: "application/json" }
    if (opts.locale) this.headers["Accept-Language"] = opts.locale
    if (typeof process !== "undefined" && process.versions?.node) {
      this.headers["User-Agent"] = `jetvps-sdk-js/${VERSION} node/${process.versions.node}${opts.userAgent ? ` ${opts.userAgent}` : ""}`
    }
  }

  /** Any API call by path; returns the envelope's `data`. Typed for every path of the public schema. */
  async request<P extends keyof paths & string, M extends Method>(method: M, path: P | string, opts: RequestOptions = {}): Promise<Result<P, M>> {
    const url = new URL(this.baseUrl + path)
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v === undefined || v === null || v === "") continue
      for (const one of Array.isArray(v) ? v : [v]) url.searchParams.append(k, String(one))
    }
    const headers: Record<string, string> = { ...this.headers }
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`
    if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey
    let body: string | undefined
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json"
      body = JSON.stringify(opts.body)
    }
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs)
      const signal = opts.signal ? AbortSignal.any([opts.signal, ctrl.signal]) : ctrl.signal
      let res: Response
      try {
        res = await this.fetchImpl(url, { method: method.toUpperCase(), headers, body, signal })
      } catch (e) {
        throw new JetVPSError(0, ctrl.signal.aborted ? "network.timeout" : "network.error", e instanceof Error ? e.message : String(e))
      } finally {
        clearTimeout(timer)
      }
      // 429: wait as the API asks (up to 10 s) and try again, twice at most
      const wait = Number(res.headers.get("retry-after"))
      if (res.status === 429 && attempt < 2 && wait > 0 && wait <= 10) {
        await sleep(wait * 1000)
        continue
      }
      if (res.status === 204 || res.status === 202) return undefined as Result<P, M>
      const text = await res.text()
      let json: any = undefined
      try {
        json = text ? JSON.parse(text) : undefined
      } catch {
        /* not JSON (an edge error page) */
      }
      if (!res.ok) {
        const err = json?.error ?? {}
        throw new JetVPSError(res.status, err.code ?? `http.${res.status}`, err.message ?? (text.slice(0, 200) || res.statusText), err.details, res.headers.get("x-request-id") ?? undefined)
      }
      return (json && typeof json === "object" && "data" in json ? json.data : json) as Result<P, M>
    }
  }

  // ───────── public: no key needed ─────────
  meta() { return this.request("get", "/v1/meta") }
  status() { return this.request("get", "/v1/status") }
  locations() { return this.request("get", "/v1/catalog/locations") }
  hardware(query?: { location?: string; datacenter?: string }) { return this.request("get", "/v1/catalog/hardware", { query }) }
  os() { return this.request("get", "/v1/catalog/os") }
  software() { return this.request("get", "/v1/catalog/software") }
  /** Plans on sale. Filters: location (e.g. "de-fra"), hardware, tier, vcpu_min, ram_min, price_max, sort… */
  plans(query?: Query) { return this.request("get", "/v1/catalog/plans", { query }) }
  plan(code: string) { return this.request("get", `/v1/catalog/plans/${encodeURIComponent(code)}` as "/v1/catalog/plans/{code}") }
  /** The exact price of a configuration (the only source of truth for prices). */
  quote(body: BodyOf<"/v1/catalog/quote", "post">) { return this.request("post", "/v1/catalog/quote", { body }) }
  wikiArticles(query?: { q?: string; category?: string }) { return this.request("get", "/v1/wiki/articles", { query }) }

  // ───────── account (key with scope `read`) ─────────
  me() { return this.request("get", "/v1/me") }
  balance() { return this.request("get", "/v1/me/balance") }
  ledger(query?: Query) { return this.request("get", "/v1/me/ledger", { query }) }
  invoices(query?: Query) { return this.request("get", "/v1/me/invoices", { query }) }

  // ───────── servers (scope `servers`) ─────────
  servers(query?: Query) { return this.request("get", "/v1/services", { query }) }
  server(id: string) { return this.request("get", `/v1/services/${id}` as "/v1/services/{service_id}") }
  /** Rename or toggle auto-renewal: `{ label?: string, auto_renew?: boolean }`. */
  updateServer(id: string, body: BodyOf<"/v1/services/{service_id}", "patch">) {
    return this.request("patch", `/v1/services/${id}` as "/v1/services/{service_id}", { body })
  }
  /** Power and maintenance actions: start, stop, reboot, force_stop, reinstall… Progress: {@link JetVPS.serverAction}. */
  action(id: string, body: BodyOf<"/v1/services/{service_id}/actions", "post">) {
    return this.request("post", `/v1/services/${id}/actions` as "/v1/services/{service_id}/actions", { body })
  }
  serverActions(id: string) { return this.request("get", `/v1/services/${id}/actions` as "/v1/services/{service_id}/actions") }
  serverAction(id: string, actionId: string) {
    return this.request("get", `/v1/services/${id}/actions/${actionId}` as "/v1/services/{service_id}/actions/{action_id}")
  }
  stats(id: string, period = "1h") { return this.request("get", `/v1/services/${id}/stats` as "/v1/services/{service_id}/stats", { query: { period } }) }
  /** Root password (each view is logged on our side). */
  revealPassword(id: string) {
    return this.request("post", `/v1/services/${id}/credentials/reveal` as "/v1/services/{service_id}/credentials/reveal")
  }
  /** Creates a renewal order; pay it with {@link JetVPS.payOrder}. */
  renew(id: string, months = 1) {
    return this.request("post", `/v1/services/${id}/renew` as "/v1/services/{service_id}/renew", { body: { period_months: months } })
  }
  /** Irreversible. `confirm` must be the server's public id (digits shown in the cabinet). */
  deleteServer(id: string, confirm: string) {
    return this.request("delete", `/v1/services/${id}` as "/v1/services/{service_id}", { body: { confirm } })
  }

  // ───────── orders & payment (scope `billing`) ─────────
  orders(query?: Query) { return this.request("get", "/v1/orders", { query }) }
  order(id: string) { return this.request("get", `/v1/orders/${id}` as "/v1/orders/{order_id}") }
  /** The price is fixed in the order. An Idempotency-Key is generated when not given. */
  createOrder(body: BodyOf<"/v1/orders", "post">, idempotencyKey: string = uuid()) {
    return this.request("post", "/v1/orders", { body, idempotencyKey })
  }
  /** Pays from the balance at once (card and SBP payments are made by a human in the cabinet). */
  payOrder(id: string, body: BodyOf<"/v1/orders/{order_id}/pay", "post">, idempotencyKey: string = uuid()) {
    return this.request("post", `/v1/orders/${id}/pay` as "/v1/orders/{order_id}/pay", { body, idempotencyKey })
  }
  cancelOrder(id: string) { return this.request("post", `/v1/orders/${id}/cancel` as "/v1/orders/{order_id}/cancel") }

  // ───────── support (scope `tickets`) ─────────
  tickets(query?: Query) { return this.request("get", "/v1/tickets", { query }) }
  ticket(id: string) { return this.request("get", `/v1/tickets/${id}` as "/v1/tickets/{ticket_id}") }
  createTicket(body: BodyOf<"/v1/tickets", "post">) { return this.request("post", "/v1/tickets", { body }) }
  replyTicket(id: string, body: BodyOf<"/v1/tickets/{ticket_id}/messages", "post">) {
    return this.request("post", `/v1/tickets/${id}/messages` as "/v1/tickets/{ticket_id}/messages", { body })
  }
}

export default JetVPS
