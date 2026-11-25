import { test } from "node:test"
import assert from "node:assert/strict"
import { parseArgs, table } from "../dist/index.js"

test("parses commands, values and boolean flags", () => {
  const r = parseArgs(["plans", "--location", "de-fra", "--json", "--limit=5", "-y"])
  assert.equal(r.cmd, "plans")
  assert.deepEqual(r.flags, { location: "de-fra", json: true, limit: "5", yes: true })
  assert.deepEqual(parseArgs(["rename", "web-01", "new-name"]).args, ["web-01", "new-name"])
  assert.equal(parseArgs([]).cmd, "help")
})

test("tables align columns", () => {
  const t = table([{ a: "1", b: "long value" }, { a: "22", b: "x" }], ["a", "b"])
  assert.equal(t, "A   B\n1   long value\n22  x")
  assert.equal(table([], ["a"]), "(nothing)")
})
