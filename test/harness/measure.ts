/**
 * Measures the rendered bar: overflow of each group, every visible cell's box, clipped text, overlaps between cells,
 * cells cut off by the bar's edge, and the vertical alignment of each cell's parts against the cell's centre line.
 * Numbers are CSS pixels, rounded to 0.1.
 */
const r1 = (n: number) => Math.round(n * 10) / 10

const box = (el: Element) => {
  const r = el.getBoundingClientRect()
  return { x: r1(r.left), y: r1(r.top), w: r1(r.width), h: r1(r.height), cy: r1(r.top + r.height / 2) }
}

/** The ink box of an element's text, which a line-height box does not show. */
const textBox = (el: Element) => {
  const range = document.createRange()
  range.selectNodeContents(el)
  const r = range.getBoundingClientRect()
  return r.width > 0 ? { x: r1(r.left), w: r1(r.width), cy: r1(r.top + r.height / 2), h: r1(r.height) } : undefined
}

/** Text as shown: without the invisible copies that reserve a figure's widest width. */
const shownText = (el: Element) => {
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll(".osb-ghost").forEach(g => g.remove())
  return copy.textContent?.replace(/\s+/g, " ").trim()
}

export function measure() {
  const bar = document.querySelector<HTMLElement>(".osb-bar")
  if (!bar) return { bar: null }
  const b = bar.getBoundingClientRect()
  const cs = getComputedStyle(bar)
  const inner = { left: b.left + parseFloat(cs.paddingLeft), right: b.right - parseFloat(cs.paddingRight) }
  const groups = [...bar.querySelectorAll<HTMLElement>(".osb-group")].map(g => ({ side: g.dataset.side, w: r1(g.clientWidth), content: g.scrollWidth, overflow: g.scrollWidth - g.clientWidth }))
  const cells = [...bar.querySelectorAll<HTMLElement>(".osb-cell")].filter(c => c.offsetParent !== null)
  const out = cells.map(c => {
    const cb = box(c)
    const parts = [...c.querySelectorAll<HTMLElement>(".osb-value, .osb-sub, .osb-label, .osb-dot, .osb-ring, .osb-meter, .osb-mark, svg[data-slot='icon-svg'], .osb-figure, .osb-git > *")]
      .filter(p => p.offsetParent !== null || p instanceof SVGElement)
      .map(p => {
        const kind = p.classList.contains("osb-ring") ? "ring" : p.classList.contains("osb-meter") ? "meter" : p.classList.contains("osb-dot") ? "dot" : p instanceof SVGElement ? (p.classList.contains("osb-logo") ? "logo" : "icon") : p.className.toString().split(" ")[0]!.replace("osb-", "")
        const pb = box(p)
        const text = /value|sub|label|figure/.test(kind) ? textBox(p) : undefined
        const clipped = p instanceof HTMLElement && /value|sub|label|figure/.test(kind) && p.scrollWidth > p.clientWidth + 0.5
        return { kind, text: p instanceof HTMLElement && /value|sub|label|figure/.test(kind) ? shownText(p) : undefined, w: pb.w, h: pb.h, dy: r1((text?.cy ?? pb.cy) - cb.cy), clipped: clipped || undefined }
      })
    return {
      id: c.dataset.widget,
      text: shownText(c),
      x: cb.x,
      w: cb.w,
      h: cb.h,
      cy: cb.cy,
      cut: cb.x < inner.left - 0.5 || cb.x + cb.w > inner.right + 0.5 || undefined,
      parts,
    }
  })
  const overlaps: string[] = []
  for (let i = 0; i < out.length; i++)
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i]!
      const c = out[j]!
      const o = Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x)
      if (o > 0.5) overlaps.push(`${a.id}×${c.id} ${r1(o)}px`)
    }
  // Vertical room: how far each cell reaches past the bar's content box (its padding edges clip it).
  const content = { top: b.top + parseFloat(cs.paddingTop), bottom: b.bottom - parseFloat(cs.paddingBottom) }
  const vclip = cells.flatMap(c => {
    const r = c.getBoundingClientRect()
    const over = Math.max(0, b.top - r.top, content.top - r.top - 1, r.bottom - content.bottom - 1)
    return over > 0.05 ? [`${c.dataset.widget} ${r1(over)}px (cell ${r1(r.top)}–${r1(r.bottom)}, content ${r1(content.top)}–${r1(content.bottom)})`] : []
  })
  // Gaps between neighbouring cells in each group, with whether a divider stands between them.
  const gaps = [...bar.querySelectorAll<HTMLElement>(".osb-group")].map(g => {
    const list = [...g.querySelectorAll<HTMLElement>(".osb-cell")].filter(c => c.offsetParent !== null)
    return list.slice(1).map((c, i) => {
      const a = list[i]!.getBoundingClientRect()
      const z = c.getBoundingClientRect()
      const slot = c.closest(".osb-slot") as HTMLElement | null
      const before = slot && slot.querySelector(".osb-cell") === c ? getComputedStyle(slot, "::before") : undefined
      const divider = before && before.content !== "none" && before.content !== "normal" ? r1(parseFloat(before.width)) : 0
      return { between: `${list[i]!.dataset.widget}|${c.dataset.widget}`, gap: r1(z.left - a.right), divider }
    })
  })
  const ys = out.map(c => c.cy)
  return {
    bar: { w: r1(b.width), h: r1(b.height), shed: Number(bar.dataset.shed ?? 0), out: Number(bar.dataset.out ?? 0) },
    groups,
    cells: out,
    overlaps,
    clipped: out.flatMap(c => c.parts.filter(p => p.clipped).map(p => `${c.id}:${p.kind}:${p.text}`)),
    cut: out.filter(c => c.cut).map(c => c.id),
    misaligned: out.flatMap(c => c.parts.filter(p => Math.abs(p.dy) > 1).map(p => `${c.id}:${p.kind}${p.text ? `(${p.text})` : ""} ${p.dy}px`)),
    cellCentreSpread: ys.length ? r1(Math.max(...ys) - Math.min(...ys)) : 0,
    overflowMenu: bar.querySelector(".osb-overflow") ? true : false,
    vclip,
    gaps,
  }
}
