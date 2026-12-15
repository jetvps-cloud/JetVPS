// Run with Node.js 18.17+ after "npm install @jetvps/sdk".
import { pathToFileURL } from "node:url"
import { JetVPS } from "@jetvps/sdk"

export function shortlist(plans, location, minRam) {
  if (!Number.isFinite(minRam) || minRam <= 0) throw new RangeError("RAM must be positive (GB)")
  return plans.filter(p => Number(p.ram_gb) >= minRam &&
    p.locations.some(l => l.code === location && l.available) &&
    Number(p.month_price_rub) > 0
  ).sort((a,b) => Number(a.month_price_rub) - Number(b.month_price_rub))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , location = "de-fra", ram = "4"] = process.argv
  const plans = await new JetVPS().plans({ location })
  const rows = shortlist(plans, location, Number(ram)).slice(0, 5)
  if (rows.length === 0) console.log("No matching plans in this response.")
  else console.table(rows.map(p => ({
    code: p.code, vCPU: p.vcpu, RAM_GB: p.ram_gb, disk_GB: p.disk_gb,
    monthly_RUB: p.month_price_rub, special_offer: Boolean(p.offer),
  })))
}
