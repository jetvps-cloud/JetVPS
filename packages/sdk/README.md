# @jetvps/sdk

Official TypeScript/JavaScript client for the [JetVPS](https://jetvps.cloud) API — VPS and dedicated servers in Germany. Types are generated from the public [OpenAPI schema](https://github.com/jetvps-cloud/jetvps/blob/main/spec/openapi.json), so every response is typed. No dependencies; Node 18+, Bun, Deno and browsers.

```bash
npm install @jetvps/sdk
```

```ts
import { JetVPS, JetVPSError } from "@jetvps/sdk"

const jv = new JetVPS({ apiKey: process.env.JETVPS_API_KEY }) // key: https://console.jetvps.cloud/app/developers

// catalog — no key needed
const plans = await jv.plans({ location: "de-fra", sort: "price_asc" })
const price = await jv.quote({ plan_code: plans[0].code, location_code: "de-fra", os_code: "ubuntu-24.04", period_months: 1 })

// your servers
for (const s of await jv.servers()) console.log(s.public_id, s.label, s.ipv4, s.paid_until)
await jv.action(serverId, { action: "reboot" })
await jv.updateServer(serverId, { auto_renew: true })

// order and pay from the balance
const order = await jv.createOrder({ plan_code: "rz-2", location_code: "de-cgn", os_code: "ubuntu-24.04", period_months: 1, accept_terms: true })
await jv.payOrder(order.id, { method: "balance" })

try {
  await jv.createOrder({ /* … */ })
} catch (e) {
  if (e instanceof JetVPSError && e.code === "catalog.out_of_stock") { /* pick another location */ }
}
```

Any endpoint of the schema is available through the typed `jv.request(method, path, { query, body })`.

Options: `apiKey`, `baseUrl` (default `https://api.jetvps.cloud`), `locale` (`"ru"` | `"en"`), `timeoutMs`, `fetch`.
Requests with `429 Retry-After` are retried; orders and payments get an `Idempotency-Key` automatically.

Docs: https://jetvps.cloud/developers/ · Source: https://github.com/jetvps-cloud/jetvps · MIT
