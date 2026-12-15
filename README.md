# JetVPS — SDK, CLI and MCP server

Official open-source tools for [JetVPS](https://jetvps.cloud) — VPS and dedicated servers in Germany (Frankfurt, Cologne) on AMD Ryzen 9 7950X3D, AMD EPYC and Intel Xeon, billed in roubles, a server ready in about a minute.

| Package | Install | What for |
|---|---|---|
| [`jetvps`](packages/cli) (npm) | `npx jetvps plans` | Command line: plans, orders, servers, power, renewals, balance |
| [`@jetvps/sdk`](packages/sdk) (npm) | `npm i @jetvps/sdk` | Typed TypeScript/JavaScript client generated from our OpenAPI schema |
| [`@jetvps/mcp`](packages/mcp) (npm) | `npx -y @jetvps/mcp` | MCP server: let Claude, Cursor and other AI agents order and manage servers |
| [`jetvps`](python) (from source) | `python -m pip install ./python` | Python SDK + the same `jetvps` command |

All of them talk to the public API at `https://api.jetvps.cloud` ([OpenAPI](spec/openapi.json), [docs](https://jetvps.cloud/developers/)).

## Compare plans

[Runnable JavaScript example and MCP prompts in English and Russian](examples/README.md) · [VPS calculator](https://jetvps.cloud/tools/vps-calculator/) · [Public API](https://jetvps.cloud/developers/)

## Quick start

```bash
npx jetvps plans --location de-fra          # no key needed
npx jetvps login                            # paste a key from https://console.jetvps.cloud/app/developers
npx jetvps servers
npx jetvps reboot web-01
```

```ts
import { JetVPS } from "@jetvps/sdk"
const jv = new JetVPS({ apiKey: process.env.JETVPS_API_KEY })
for (const s of await jv.servers()) console.log(s.public_id, s.ipv4, s.paid_until)
```

```python
from jetvps import JetVPS
jv = JetVPS()  # JETVPS_API_KEY from the environment
print(jv.balance()["amount_rub"])
```

## API keys

Create a key in the cabinet → **Settings → API keys** and give it only the scopes you need:
`read` (catalog, servers, balance), `servers` (power, renewal toggles), `billing` (orders and payment from the balance), `tickets` (support).
Card and SBP payments are made by a person in the cabinet; the API pays only from the balance.

## По-русски

Официальные инструменты [JetVPS](https://jetvps.cloud) — аренда VPS и выделенных серверов в Германии с оплатой в рублях.
CLI (`npx jetvps`), SDK для JavaScript/TypeScript и Python и MCP-сервер для AI-агентов (Claude, Cursor).
Ключ API — в кабинете: «Настройки» → «API-ключи». Вопросы — support@jetvps.cloud или [Telegram](https://t.me/jetvpsteam).

## License

[MIT](LICENSE) © JetVPS
