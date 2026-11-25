// Live check against the public API (no key): node scripts/smoke.mjs
import { JetVPS } from "../packages/sdk/dist/index.js"
const jv = new JetVPS({ baseUrl: process.env.JETVPS_API_URL })
const meta = await jv.meta()
const locs = await jv.locations()
const plans = await jv.plans({ limit: 5 })
const q = await jv.quote({ plan_code: plans[0].code, location_code: plans[0].locations[0].code, period_months: 1 })
console.log(`${meta.brand.name}: ${locs.length} locations, cheapest ${plans[0].code} ${q.total_rub} ₽`)
