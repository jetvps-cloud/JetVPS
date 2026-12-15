import { test } from "node:test"
import assert from "node:assert/strict"
import { shortlist } from "../../../examples/shortlist.mjs"
test("Selection checks RAM, availability in the chosen city and monthly price numerically", () => {
  const plan = { code:"base", ram_gb:"4", month_price_rub:"990.00", locations:[{ code:"de-fra", available:true }] }
  const input = [{...plan,code:"big",month_price_rub:"1390.00"}, {...plan,locations:[{code:"de-fra",available:false},{code:"de-cgn",available:true}]}, {...plan,ram_gb:"2"}, plan]
  assert.deepEqual(shortlist(input,"de-fra",4).map(x=>x.code), ["base","big"])
  assert.equal(input[0].code,"big")
  assert.throws(()=>shortlist(input,"de-fra",NaN))
})
