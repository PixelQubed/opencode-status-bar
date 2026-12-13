import { expect, test } from "bun:test"
import { layout, updateLayout, type StoredLayout } from "../src/tui/layout"
import { statusPage } from "../src/tui/preferences"
import { contribute, directory } from "../src/tui/settings"

test("widget sections edit the same stored layout and preserve unrelated preferences on reset", async () => {
  const stored: StoredLayout = { padding: 3 }
  const page = statusPage(() => layout(stored), async change => { updateLayout(stored, change) }, () => "Test revision")
  const section = (id: string) => page.sections().find(s => s.id === id)!
  const field = (id: string, key: string) => section(id).fields.find(f => f.id === key)!
  expect(page.sections().map(s => s.id)).toEqual(["appearance", ...layout().widgets.map(w => w.id)])
  await field("appearance", "developer").set!(true)
  expect(field("appearance", "diagnostics").help).toEqual("Test revision")
  expect(() => field("appearance", "padding").set!(30)).toThrow()
  await field("allowance", "side").set!("centre")
  await field("allowance", "visible").set!(false)
  await field("allowance", "display").set!("left")
  await field("allowance", "presentation").set!("compact")
  expect(field("allowance", "gauge")).toBeUndefined()
  await section("allowance").reset!()
  expect(field("allowance", "gauge")).toBeDefined()
  expect(field("allowance", "side").value).toBe("centre")
  expect(field("allowance", "visible").value).toBe(false)
  expect(field("appearance", "padding").value).toBe(3)
  await field("appearance", "all").run!()
  expect(layout(stored)).toEqual(layout())
})

test("settings links tolerate missing, broken and replaced hosts, and stay local to their renderer", () => {
  const renderer = {}
  const page = statusPage(() => layout(), async () => {})
  const link = contribute(renderer, page)
  expect(link.open("context")).toBe(false)
  const registry = directory(renderer)!
  expect(directory({})!.pages.size).toBe(0)
  registry.host = { changed() { throw Error() }, open() { throw Error() } }
  expect(link.open()).toBe(false)
  const next = { ...page }
  const replacement = contribute(renderer, next)
  registry.host = { changed() {}, open: (p, id) => p === next && id === "context" }
  link.dispose()
  expect(link.open("context")).toBe(false)
  expect(replacement.open("context")).toBe(true)
  delete registry.host
  expect(replacement.open("context")).toBe(false)
  replacement.dispose()
  expect(registry.pages.size).toBe(0)
})
