import { describe, expect, test } from "bun:test"
import { cleanDetail, cleanTone, ContribRegistry, FAULT_AFTER, LIMITS, type ContributedWidget } from "../src/core/contrib"

const widget = (patch: Partial<ContributedWidget> = {}): ContributedWidget => ({ id: "acme.build", label: "Build", text: () => "ok", ...patch })

describe("registration", () => {
  test("accepts a minimal widget and fills defaults", () => {
    const r = new ContribRegistry()
    expect(r.register(widget())).toEqual({ ok: true, id: "acme.build" })
    expect(r.get("acme.build")).toMatchObject({ owner: "acme", priority: "low", side: "end", faulted: false })
  })
  test("rejects malformed, reserved and missing pieces", () => {
    const r = new ContribRegistry()
    expect(r.register(null)).toMatchObject({ ok: false })
    expect(r.register(widget({ id: "Bad Id" }))).toMatchObject({ ok: false, reason: "invalid id" })
    for (const id of ["server", "allowance", "overflow", "tokens"]) expect(r.register(widget({ id }))).toMatchObject({ ok: false, reason: "reserved id" })
    expect(r.register(widget({ id: "allowance:x" }))).toMatchObject({ ok: false })
    expect(r.register(widget({ label: "  " }))).toMatchObject({ ok: false, reason: "missing label" })
    expect(r.register({ id: "acme.x", label: "X" })).toMatchObject({ ok: false, reason: "missing text()" })
    expect(r.list()).toHaveLength(0)
  })
  test("the layout's divider and spacer prefixes are reserved, with a reason that names the prefix", () => {
    const r = new ContribRegistry()
    expect(r.register(widget({ id: "spacer:x" }))).toEqual({ ok: false, reason: "reserved id prefix spacer:" })
    expect(r.register(widget({ id: "spacer:1" }))).toEqual({ ok: false, reason: "reserved id prefix spacer:" })
    expect(r.register(widget({ id: "divider:x" }))).toEqual({ ok: false, reason: "reserved id prefix divider:" })
    expect(r.register(widget({ id: "allowance:x" }))).toEqual({ ok: false, reason: "reserved id prefix allowance:" })
    expect(r.list()).toHaveLength(0)
    // Only the prefix is reserved: an id that merely contains the word is accepted.
    expect(r.register(widget({ id: "acme.spacer:x" }))).toEqual({ ok: true, id: "acme.spacer:x" })
  })
  test("registering again replaces and notifies; the count is limited", () => {
    const r = new ContribRegistry()
    let notified = 0
    r.subscribe(() => notified++)
    r.register(widget({ label: "One" }))
    r.register(widget({ label: "Two" }))
    expect(r.list()).toHaveLength(1)
    expect(r.get("acme.build")!.label).toBe("Two")
    expect(notified).toBe(2)
    for (let i = 0; i < LIMITS.contributions + 4; i++) r.register(widget({ id: `acme.w${i}` }))
    expect(r.list()).toHaveLength(LIMITS.contributions)
    expect(r.register(widget({ id: "acme.build", label: "Three" }))).toMatchObject({ ok: true })
  })
  test("an abort signal removes the widget; an aborted one is refused", () => {
    const r = new ContribRegistry()
    const c = new AbortController()
    r.register(widget({ signal: c.signal }))
    expect(r.list()).toHaveLength(1)
    c.abort()
    expect(r.list()).toHaveLength(0)
    expect(r.register(widget({ signal: c.signal }))).toMatchObject({ ok: false, reason: "already aborted" })
  })
  test("removal is independent per widget and clear removes all", () => {
    const r = new ContribRegistry()
    r.register(widget({ id: "a.one" }))
    r.register(widget({ id: "b.two" }))
    expect(r.remove("a.one")).toBe(true)
    expect(r.remove("a.one")).toBe(false)
    expect(r.list().map(w => w.id)).toEqual(["b.two"])
    r.clear()
    expect(r.list()).toHaveLength(0)
  })
  test("strings are clamped and control characters flattened", () => {
    const r = new ContribRegistry()
    r.register(widget({ label: "x".repeat(200), description: "a\nb\u0000c" }))
    expect(r.get("acme.build")!.label.length).toBe(LIMITS.label)
    expect(r.get("acme.build")!.description).toBe("a b c")
  })
})

describe("isolation", () => {
  test("a throwing accessor yields the fallback and never propagates", () => {
    const r = new ContribRegistry()
    r.register(
      widget({
        text: () => {
          throw new Error("boom")
        },
      }),
    )
    expect(r.call("acme.build", w => w.text(), undefined)).toBeUndefined()
    expect(r.get("acme.build")!.errors).toBe(1)
  })
  test("three errors in a row switch the widget off; a success in between resets the count", () => {
    const r = new ContribRegistry()
    let fail = true
    r.register(
      widget({
        text: () => {
          if (fail) throw new Error("x")
          return "fine"
        },
      }),
    )
    r.call("acme.build", w => w.text(), undefined)
    r.call("acme.build", w => w.text(), undefined)
    fail = false
    expect(r.call("acme.build", w => w.text(), undefined)).toBe("fine")
    expect(r.get("acme.build")!.errors).toBe(0)
    fail = true
    for (let i = 0; i < FAULT_AFTER; i++) r.call("acme.build", w => w.text(), undefined)
    expect(r.get("acme.build")!.faulted).toBe(true)
    fail = false
    expect(r.call("acme.build", w => w.text(), "off")).toBe("off")
    r.retry("acme.build")
    expect(r.call("acme.build", w => w.text(), "off")).toBe("fine")
  })
  test("one widget's failure leaves the others untouched", () => {
    const r = new ContribRegistry()
    r.register(widget({ id: "a.bad", text: () => { throw new Error("x") } }))
    r.register(widget({ id: "b.good", text: () => "good" }))
    for (let i = 0; i < 5; i++) r.call("a.bad", w => w.text(), undefined)
    expect(r.get("a.bad")!.faulted).toBe(true)
    expect(r.call("b.good", w => w.text(), undefined)).toBe("good")
  })
  test("a throwing subscriber does not break registration", () => {
    const r = new ContribRegistry()
    r.subscribe(() => {
      throw new Error("x")
    })
    expect(r.register(widget())).toMatchObject({ ok: true })
  })
})

describe("cleaning", () => {
  test("detail models are clamped, limited and stripped of anything that is not data", () => {
    const d = cleanDetail({
      title: "T".repeat(100),
      rows: Array.from({ length: 30 }, (_, i) => ({ label: `L${i}`, value: "v".repeat(300) })).concat([{ label: "", value: "x" }]),
      note: "n",
      actions: [{ label: "Go", run: () => {} }, { label: "Bad" }, { label: "", run: () => {} }, null],
    })!
    expect(d.title!.length).toBe(LIMITS.title)
    expect(d.rows).toHaveLength(LIMITS.rows)
    expect(d.rows![0]!.value.length).toBe(LIMITS.rowValue)
    expect(d.actions!.map(a => a.label)).toEqual(["Go"])
    expect(cleanDetail("x")).toBeUndefined()
    expect(cleanDetail(null)).toBeUndefined()
  })
  test("tones outside the set are dropped", () => {
    expect(cleanTone("warning")).toBe("warning")
    expect(cleanTone("red")).toBeUndefined()
  })
})
