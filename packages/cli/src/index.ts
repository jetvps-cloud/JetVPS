#!/usr/bin/env node
/**
 * jetvps — JetVPS from the terminal. https://jetvps.cloud/developers/
 *
 *   npx jetvps plans --location de-fra
 *   npx jetvps login            # stores your API key in ~/.config/jetvps/config.json (mode 600)
 *   npx jetvps servers
 *   npx jetvps reboot web-01
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline/promises"
import { fileURLToPath } from "node:url"
import { JetVPS, JetVPSError, type Schemas } from "@jetvps/sdk"

const VERSION = "0.1.0"
const CABINET = "https://console.jetvps.cloud"

// ───────── args ─────────
type Flags = Record<string, string | boolean>
export function parseArgs(argv: string[]): { cmd: string; args: string[]; flags: Flags } {
  const flags: Flags = {}
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--") {
      rest.push(...argv.slice(i + 1))
      break
    }
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2)
      if (v !== undefined) flags[k] = v
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("-") && !BOOL.has(k)) flags[k] = argv[++i]
      else flags[k] = true
    } else if (a.startsWith("-") && a.length === 2) {
      const k = SHORT[a[1]] ?? a[1]
      flags[k] = true
    } else rest.push(a)
  }
  return { cmd: rest[0] ?? "help", args: rest.slice(1), flags }
}
const BOOL = new Set(["json", "yes", "help", "version", "on", "off"])
const SHORT: Record<string, string> = { h: "help", v: "version", y: "yes", j: "json" }

// ───────── config ─────────
const configDir = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "jetvps")
const configFile = () => join(configDir(), "config.json")
type Config = { api_key?: string; api_url?: string }
function readConfig(): Config {
  try {
    return JSON.parse(readFileSync(configFile(), "utf8")) as Config
  } catch {
    return {}
  }
}
function writeConfig(c: Config) {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 })
  writeFileSync(configFile(), JSON.stringify(c, null, 2) + "\n", { mode: 0o600 })
  chmodSync(configFile(), 0o600)
}

function client(flags: Flags): JetVPS {
  const cfg = readConfig()
  const apiKey = (flags["api-key"] as string) || process.env.JETVPS_API_KEY || cfg.api_key
  const baseUrl = (flags["api-url"] as string) || process.env.JETVPS_API_URL || cfg.api_url
  const locale = (flags.lang as string) === "en" || process.env.JETVPS_LANG === "en" ? "en" : undefined
  return new JetVPS({ apiKey, baseUrl, locale, userAgent: `jetvps-cli/${VERSION}` })
}

// ───────── output ─────────
const out = (s = ""): void => void process.stdout.write(s + "\n")
const rub = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : `${Number(v).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} ₽`)
const day = (v: unknown) => (v ? String(v).slice(0, 10) : "—")
export function table(rows: Array<Record<string, unknown>>, cols: string[]): string {
  if (!rows.length) return "(nothing)"
  const cells = rows.map((r) => cols.map((c) => String(r[c] ?? "")))
  const w = cols.map((c, i) => Math.max(c.length, ...cells.map((r) => [...r[i]].length)))
  const line = (vals: string[]) => vals.map((v, i) => v + " ".repeat(w[i] - [...v].length)).join("  ").trimEnd()
  return [line(cols.map((c) => c.toUpperCase())), ...cells.map(line)].join("\n")
}
function print(flags: Flags, data: unknown, human: () => string) {
  out(flags.json ? JSON.stringify(data, null, 2) : human())
}

// ───────── helpers ─────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** A server by its uuid, public id (digits), label or hostname. */
async function resolveServer(jv: JetVPS, ref: string | undefined): Promise<Schemas["ServiceOut"]> {
  if (!ref) throw new Usage("server id, public id, label or hostname is required")
  if (UUID.test(ref)) return (await jv.server(ref)) as Schemas["ServiceOut"]
  const all = ((await jv.servers({ limit: 200 })) ?? []) as Schemas["ServiceOut"][]
  const hit = all.filter((s) => [s.public_id, s.label, s.hostname, s.ipv4].includes(ref))
  if (hit.length === 1) return hit[0]
  if (hit.length > 1) throw new Usage(`"${ref}" matches ${hit.length} servers — use the public id`)
  throw new Usage(`server "${ref}" not found (jetvps servers)`)
}
async function confirm(flags: Flags, question: string): Promise<boolean> {
  if (flags.yes) return true
  if (!process.stdin.isTTY) throw new Usage(`${question} — add --yes to confirm`)
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const a = (await rl.question(`${question} [y/N] `)).trim().toLowerCase()
  rl.close()
  return a === "y" || a === "yes" || a === "д" || a === "да"
}
class Usage extends Error {}

const HELP = `jetvps ${VERSION} — JetVPS from the terminal (https://jetvps.cloud)

Account
  login [--key jv_live_…]     save your API key (cabinet → Settings → API keys)
  logout                      forget the saved key
  whoami                      who the key belongs to
  balance                     balance and upcoming charges

Catalog (no key needed)
  locations                   cities and data centres
  plans [--location de-fra] [--hardware CODE] [--max PRICE] [--limit N]
  os                          operating systems
  quote --plan CODE --location CODE [--os CODE] [--months N]
  status                      service status by location

Servers
  servers                     your servers
  server <ref>                details (ref: public id, label, hostname, IP or uuid)
  start|stop|reboot <ref>     power
  password <ref>              show root password
  rename <ref> <label>
  autorenew <ref> on|off
  renew <ref> [--months N] [--pay]   renewal order; --pay pays it from the balance
  order --plan CODE --location CODE [--os CODE] [--months N] [--qty N] [--name NAME] [--pay]
  delete <ref>                irreversible

Support
  tickets                     your tickets
  ticket <id>                 a ticket with messages

Global flags
  --json                      machine-readable output
  --api-key KEY               or JETVPS_API_KEY
  --api-url URL               or JETVPS_API_URL (default https://api.jetvps.cloud)
  --lang en                   English answers from the API
  -y, --yes                   do not ask for confirmation
`

// ───────── commands ─────────
type Cmd = (jv: JetVPS, args: string[], flags: Flags) => Promise<void>
const commands: Record<string, Cmd> = {
  async login(_jv, _args, flags) {
    let key = flags.key as string | undefined
    if (!key) {
      if (!process.stdin.isTTY) throw new Usage("pass the key: jetvps login --key jv_live_…")
      out(`Create a key in the cabinet: ${CABINET}/app/developers`)
      const rl = createInterface({ input: process.stdin, output: process.stdout })
      key = (await rl.question("API key: ")).trim()
      rl.close()
    }
    if (!key?.startsWith("jv_")) throw new Usage("an API key starts with jv_")
    const me = (await new JetVPS({ apiKey: key, baseUrl: (flags["api-url"] as string) || readConfig().api_url }).me()) as Schemas["MeOut"]
    writeConfig({ ...readConfig(), api_key: key })
    out(`Logged in as ${me.email ?? me.display_name ?? me.public_id}. Key saved to ${configFile()}`)
  },
  async logout() {
    const c = readConfig()
    delete c.api_key
    if (existsSync(configFile())) Object.keys(c).length ? writeConfig(c) : rmSync(configFile())
    out("Logged out.")
  },
  async whoami(jv, _a, flags) {
    const me = (await jv.me()) as Schemas["MeOut"]
    print(flags, me, () => `${me.display_name ?? ""} <${me.email ?? "no email"}> · id ${me.public_id} · balance ${rub(me.balance_rub)}`)
  },
  async balance(jv, _a, flags) {
    const b = (await jv.balance()) as Schemas["BalanceOut"]
    print(flags, b, () => `Balance: ${rub(b.amount_rub)}${Number(b.upcoming_charges_rub) ? ` · upcoming ${rub(b.upcoming_charges_rub)} on ${day(b.next_charge_at)}` : ""}`)
  },
  async locations(jv, _a, flags) {
    const ls = (await jv.locations()) as Schemas["LocationOut"][]
    print(flags, ls, () => table(ls.filter((l) => l.on_sale !== false).map((l) => ({ code: l.code, city: `${l.flag ?? ""} ${l.city ?? l.name}`, plans: l.plans_count, from: rub(l.price_from_rub) })), ["code", "city", "plans", "from"]))
  },
  async plans(jv, _a, flags) {
    const ps = (await jv.plans({ location: flags.location as string, hardware: flags.hardware as string, price_max: flags.max as string, limit: (flags.limit as string) ?? 100 })) as Schemas["PlanOut"][]
    print(flags, ps, () =>
      table(
        ps.map((p) => ({
          code: p.code,
          cpu: p.hardware_label ?? p.cpu_label ?? "",
          config: p.config_label ?? `${p.vcpu} vCPU · ${p.ram_gb} GB · ${p.disk_gb} GB`,
          where: (p.locations ?? []).map((l) => l.code).join(","),
          month: rub(p.month_price_rub) + (p.offer ? " *" : ""),
        })),
        ["code", "cpu", "config", "where", "month"],
      ) + (ps.some((p) => p.offer) ? "\n* special offer, one per account" : ""),
    )
  },
  async os(jv, _a, flags) {
    const os = (await jv.os()) as Schemas["OsOut"][]
    print(flags, os, () => table(os.map((o) => ({ code: o.code, name: o.name, default: o.is_default ? "yes" : "" })), ["code", "name", "default"]))
  },
  async status(jv, _a, flags) {
    const s = await jv.status()
    print(flags, s, () => JSON.stringify(s, null, 2))
  },
  async quote(jv, _a, flags) {
    if (!flags.plan || !flags.location) throw new Usage("jetvps quote --plan CODE --location CODE")
    const q = (await jv.quote({ plan_code: String(flags.plan), location_code: String(flags.location), os_code: flags.os as string, period_months: Number(flags.months ?? 1) } as never)) as Schemas["QuoteOut"]
    print(flags, q, () => [...(q.lines ?? []).map((l) => `${l.label}: ${rub(l.amount_rub)}`), `Total: ${rub(q.total_rub)}${q.available ? "" : " (out of stock now)"}`].join("\n"))
  },
  async servers(jv, _a, flags) {
    const ss = ((await jv.servers({ limit: 200 })) ?? []) as Schemas["ServiceOut"][]
    print(flags, ss, () =>
      table(
        ss.map((s) => ({ id: s.public_id, name: s.label ?? s.hostname, status: s.status === "active" ? s.power_state : s.status, ip: s.ipv4 ?? "", where: s.location?.city ?? s.location?.code, paid: day(s.paid_until), auto: s.auto_renew ? "on" : "off" })),
        ["id", "name", "status", "ip", "where", "paid", "auto"],
      ),
    )
  },
  async server(jv, args, flags) {
    const s = await resolveServer(jv, args[0])
    print(flags, s, () =>
      [
        `${s.label ?? s.hostname}  (${s.public_id})`,
        `status     ${s.status}${s.status === "active" ? ` · ${s.power_state}` : ""}`,
        `plan       ${s.plan?.code} · ${s.plan?.vcpu} vCPU · ${s.plan?.ram_gb} GB RAM · ${s.plan?.disk_gb} GB`,
        `location   ${s.location?.flag ?? ""} ${s.location?.city ?? s.location?.code}`,
        `os         ${s.os?.name ?? s.os?.code}`,
        `ip         ${s.ipv4 ?? "—"}${s.ipv6 ? `  ${s.ipv6}` : ""}`,
        `hostname   ${s.hostname}`,
        `paid until ${day(s.paid_until)} · auto-renew ${s.auto_renew ? "on" : "off"} · ${rub(s.price_rub)}/${s.period_months} mo`,
        `cabinet    ${CABINET}/app/servers/${s.id}`,
      ].join("\n"),
    )
  },
  start: (jv, a, f) => power(jv, a, f, "start"),
  stop: (jv, a, f) => power(jv, a, f, "stop"),
  reboot: (jv, a, f) => power(jv, a, f, "reboot"),
  async password(jv, args, flags) {
    const s = await resolveServer(jv, args[0])
    const c = (await jv.revealPassword(s.id)) as Schemas["CredentialsOut"]
    print(flags, c, () => [`user      ${c.username}`, `password  ${c.password}`, c.ssh_command ? `ssh       ${c.ssh_command}` : ""].filter(Boolean).join("\n"))
  },
  async rename(jv, args, flags) {
    const s = await resolveServer(jv, args[0])
    if (!args[1]) throw new Usage("jetvps rename <ref> <new label>")
    const r = await jv.updateServer(s.id, { label: args[1] } as never)
    print(flags, r, () => `Renamed to ${args[1]}.`)
  },
  async autorenew(jv, args, flags) {
    const s = await resolveServer(jv, args[0])
    const on = args[1] === "on" ? true : args[1] === "off" ? false : undefined
    if (on === undefined) throw new Usage("jetvps autorenew <ref> on|off")
    const r = await jv.updateServer(s.id, { auto_renew: on } as never)
    print(flags, r, () => `Auto-renewal ${on ? "on" : "off"} for ${s.label ?? s.public_id}.`)
  },
  async renew(jv, args, flags) {
    const s = await resolveServer(jv, args[0])
    const order = (await jv.renew(s.id, Number(flags.months ?? 1))) as Schemas["OrderOut"]
    if (!flags.pay) return print(flags, order, () => `Renewal order ${order.public_id}: ${rub(order.amount_rub)}. Pay: jetvps renew ${args[0]} --pay (from the balance) or in the cabinet ${CABINET}/app/order/${order.id}`)
    if (!(await confirm(flags, `Pay ${rub(order.amount_rub)} from the balance?`))) return out("Cancelled.")
    const paid = await jv.payOrder(order.id, { method: "balance" } as never)
    print(flags, paid, () => `Renewed: ${s.label ?? s.public_id} (+${order.period_months} mo, ${rub(order.amount_rub)}).`)
  },
  async order(jv, _a, flags) {
    if (!flags.plan || !flags.location) throw new Usage("jetvps order --plan CODE --location CODE [--os CODE] [--months N] [--qty N] [--pay]")
    const body = {
      plan_code: String(flags.plan),
      location_code: String(flags.location),
      os_code: (flags.os as string) || "ubuntu-24.04",
      period_months: Number(flags.months ?? 1),
      quantity: Number(flags.qty ?? 1),
      server_name: (flags.name as string) || null,
      accept_terms: true,
    }
    const q = (await jv.quote(body as never)) as Schemas["QuoteOut"]
    if (!q.available) throw new Usage("this plan is out of stock in this location right now")
    out(`${(q.lines ?? []).map((l) => `${l.label}: ${rub(l.amount_rub)}`).join("\n")}\nTotal: ${rub(q.total_rub)} — by ordering you accept the offer https://jetvps.cloud/legal/offer/`)
    if (!(await confirm(flags, "Create the order?"))) return out("Cancelled.")
    const order = (await jv.createOrder(body as never)) as Schemas["OrderOut"]
    if (!flags.pay) return print(flags, order, () => `Order ${order.public_id} created: ${rub(order.amount_rub)}. Pay in the cabinet: ${CABINET}/app/order/${order.id} (or repeat with --pay to pay from the balance)`)
    const paid = await jv.payOrder(order.id, { method: "balance" } as never)
    print(flags, paid, () => `Paid from the balance. The server is being created — usually about a minute: jetvps servers`)
  },
  async delete(jv, args, flags) {
    const s = await resolveServer(jv, args[0])
    if (!(await confirm(flags, `Delete ${s.label ?? s.hostname} (${s.public_id}) and ALL its data? This cannot be undone`))) return out("Cancelled.")
    const r = await jv.deleteServer(s.id, s.public_id)
    print(flags, r, () => `Deleting ${s.public_id}.`)
  },
  async tickets(jv, _a, flags) {
    const ts = ((await jv.tickets()) ?? []) as Schemas["TicketOut"][]
    print(flags, ts, () => table(ts.map((t) => ({ id: t.public_id, subject: t.subject, status: t.status, unread: t.unread || "", updated: day(t.last_message_at) })), ["id", "subject", "status", "unread", "updated"]))
  },
  async ticket(jv, args, flags) {
    if (!args[0]) throw new Usage("jetvps ticket <id>")
    let id = args[0]
    if (!UUID.test(id)) {
      const ts = ((await jv.tickets()) ?? []) as Schemas["TicketOut"][]
      id = ts.find((t) => t.public_id === id)?.id ?? id
    }
    const t = (await jv.ticket(id)) as Schemas["TicketDetailOut"]
    print(flags, t, () => JSON.stringify(t, null, 2))
  },
}

async function power(jv: JetVPS, args: string[], flags: Flags, action: "start" | "stop" | "reboot") {
  const s = await resolveServer(jv, args[0])
  const a = (await jv.action(s.id, { action } as never)) as Schemas["ServiceActionOut"]
  print(flags, a, () => `${action}: ${s.label ?? s.public_id} — ${a.status}`)
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const { cmd, args, flags } = parseArgs(argv)
  if (flags.version || cmd === "version") return out(VERSION), 0
  if (flags.help || cmd === "help") return out(HELP), 0
  const run = commands[cmd] ?? (cmd === "ls" ? commands.servers : cmd === "info" ? commands.server : undefined)
  if (!run) {
    process.stderr.write(`Unknown command "${cmd}". jetvps help\n`)
    return 2
  }
  try {
    await run(client(flags), args, flags)
    return 0
  } catch (e) {
    if (e instanceof Usage) {
      process.stderr.write(`${e.message}\n`)
      return 2
    }
    if (e instanceof JetVPSError) {
      const hint =
        e.status === 401 ? ` — run: jetvps login (keys: ${CABINET}/app/developers)` : e.code === "auth.scope_missing" ? " — the key lacks this scope; create a key with it in the cabinet" : ""
      process.stderr.write(`Error ${e.code}: ${e.message.replace(`${e.code}: `, "")}${hint}\n`)
      return 1
    }
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
    return 1
  }
}

// run when executed directly or through the npm bin link (node_modules/.bin/…), not when imported by tests
const self = (() => {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()
if (self || process.env.JETVPS_CLI_RUN === "1") main().then((code) => process.exit(code))
