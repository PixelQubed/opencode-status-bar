/**
 * The gauges, drawn from the measurements core/gauge.ts makes: round styles in SVG, straight ones as boxes, all with
 * the same track, fill and tone colours, centred on the cell's line. A gauge only draws the share it is given; the
 * figures come from the status the bar already holds.
 *
 * Tone is each share's own (a window under its warning level keeps the normal colour in a cell another window turns
 * to warning). A stale share is faded, an estimated one has a dotted track or a hatched fill, and an unknown share is
 * not drawn at all. Values change with a short transition unless the widget or the system asks for no motion.
 */
import { For, Match, Show, Switch, type JSX } from "solid-js"
import {
  arcGeometry,
  barGeometry,
  concentricGeometry,
  dotGeometry,
  lit,
  needleGeometry,
  needleTurn,
  partOpacity,
  ringGeometry,
  segmentGeometry,
  singleOf,
  stackGeometry,
  verticalGeometry,
  type GaugeBase,
  type GaugeLook,
  type GaugeStyle,
} from "../core/gauge"
import type { Tone } from "./env"

/** One share to draw: the figure shown (used or left), its tone and whether it is an estimate. */
export interface Share {
  readonly value: number
  readonly tone?: Tone
  readonly estimated?: boolean
}

type Centre = "none" | "percent" | "icon"
const px = (n: number) => `${n}px`
const v100 = (v: number) => Math.max(0, Math.min(100, v))
const est = (s: Share) => (s.estimated ? "" : undefined)

const Frame = (f: { look: GaugeLook; style: GaugeStyle; w: number; h: number; tone?: Tone; estimated?: boolean; children: JSX.Element }) => (
  <span
    class="osb-g"
    data-style={f.style}
    data-colour={f.look.colour}
    data-motion={f.look.animate ? undefined : "off"}
    data-tone={f.tone}
    data-estimated={f.estimated ? "" : undefined}
    style={{ width: px(f.w), height: px(f.h) }}
    aria-hidden="true"
  >
    {f.children}
  </span>
)

/** A level inside a box: its share of the width, or of the height from the bottom. */
const Level = (l: { value: number; vertical?: boolean; tone?: Tone; estimated?: boolean }) => (
  <span class="osb-g-level" data-tone={l.tone} data-estimated={l.estimated ? "" : undefined} style={l.vertical ? { width: "100%", height: `${v100(l.value)}%` } : { width: `${v100(l.value)}%`, height: "100%" }} />
)

/** A needle about (cx, cy), turned to the share; the turn is a transition, so it sweeps unless motion is off. */
const Needle = (n: { cx: number; cy: number; r: number; line: number; holds: boolean; value: number; arc?: boolean }) => {
  const g = () => needleGeometry(n.r, n.line, n.holds)
  return (
    <g class="osb-g-needle" style={{ transform: `rotate(${needleTurn(n.value, n.arc === true)}deg)`, "transform-origin": `${px(n.cx)} ${px(n.cy)}` }}>
      <line x1={n.cx} y1={n.cy - g().tail} x2={n.cx} y2={n.cy - g().tip} stroke-width={g().width} stroke-linecap="round" />
      <Show when={g().hub > 0}>
        <circle cx={n.cx} cy={n.cy} r={g().hub} />
      </Show>
    </g>
  )
}

const Ring = (p: { look: GaugeLook; base: GaugeBase; share: Share; centre?: Centre; icon?: JSX.Element }) => {
  const g = () => ringGeometry(p.look, p.base)
  const c = () => g().d / 2
  // The radius the bar has always drawn (5.5 of 14), unless a thicker line needs the room.
  const r = () => Math.min((g().d * 5.5) / 14, g().d / 2 - g().line / 2)
  return (
    <Frame look={p.look} style="ring" w={g().d} h={g().d} tone={p.share.tone} estimated={p.share.estimated}>
      <svg width={g().d} height={g().d} viewBox={`0 0 ${g().d} ${g().d}`}>
        <circle class="osb-g-track" cx={c()} cy={c()} r={r()} stroke-width={g().line} pathLength="100" />
        <circle
          class="osb-g-arc"
          cx={c()}
          cy={c()}
          r={r()}
          stroke-width={g().line}
          stroke-linecap={g().round ? "round" : "butt"}
          pathLength="100"
          stroke-dasharray={`${v100(p.share.value)} 100`}
          transform={`rotate(-90 ${c()} ${c()})`}
        />
        <Show when={p.look.needle}>
          <Needle cx={c()} cy={c()} r={r()} line={g().line} holds={(p.centre === "percent") || (p.centre === "icon" && !!p.icon)} value={p.share.value} />
        </Show>
      </svg>
      <Show when={p.centre === "percent"}>
        <span class="osb-ring-centre">{Math.round(v100(p.share.value))}</span>
      </Show>
      <Show when={p.centre === "icon" && p.icon}>
        <span class="osb-ring-centre osb-ring-glyph">{p.icon}</span>
      </Show>
    </Frame>
  )
}

const Arc = (p: { look: GaugeLook; base: GaugeBase; share: Share }) => {
  const g = () => arcGeometry(p.look, p.base)
  const path = () => {
    const { w, r } = g()
    const cy = w / 2
    return `M ${w / 2 - r} ${cy} A ${r} ${r} 0 0 1 ${w / 2 + r} ${cy}`
  }
  return (
    <Frame look={p.look} style="arc" w={g().w} h={g().h} tone={p.share.tone} estimated={p.share.estimated}>
      <svg width={g().w} height={g().h} viewBox={`0 0 ${g().w} ${g().h}`}>
        <path class="osb-g-track" d={path()} stroke-width={g().line} stroke-linecap={g().round ? "round" : "butt"} pathLength="100" />
        <path class="osb-g-arc" d={path()} stroke-width={g().line} stroke-linecap={g().round ? "round" : "butt"} pathLength="100" stroke-dasharray={`${v100(p.share.value)} 100`} />
        <Show when={p.look.needle}>
          <Needle cx={g().w / 2} cy={g().w / 2} r={g().r} line={g().line} holds={false} value={p.share.value} arc />
        </Show>
      </svg>
    </Frame>
  )
}

const Bar = (p: { look: GaugeLook; base: GaugeBase; share: Share }) => {
  const g = () => barGeometry(p.look, p.base)
  return (
    <Frame look={p.look} style="bar" w={g().w} h={g().h} tone={p.share.tone} estimated={p.share.estimated}>
      <span class="osb-g-box" style={{ width: px(g().w), height: px(g().h), "border-radius": px(g().radius) }}>
        <Level value={p.share.value} />
      </span>
    </Frame>
  )
}

const Vertical = (p: { look: GaugeLook; base: GaugeBase; share: Share }) => {
  const g = () => verticalGeometry(p.look, p.base)
  return (
    <Frame look={p.look} style="vertical" w={g().w} h={g().h} tone={p.share.tone} estimated={p.share.estimated}>
      <span class="osb-g-box" style={{ width: px(g().w), height: px(g().h), "border-radius": px(g().radius) }}>
        <Level value={p.share.value} vertical />
      </span>
    </Frame>
  )
}

const Segments = (p: { look: GaugeLook; base: GaugeBase; share: Share }) => {
  const g = () => segmentGeometry(p.look, p.base)
  return (
    <Frame look={p.look} style="segments" w={g().w} h={g().h} tone={p.share.tone} estimated={p.share.estimated}>
      <span class="osb-g-row" style={{ gap: px(g().gap) }}>
        <For each={lit(p.share.value, g().n)}>
          {f => (
            <span class="osb-g-box" style={{ width: px(g().seg), height: px(g().h), "border-radius": px(g().radius) }}>
              <span class="osb-g-part" style={{ opacity: partOpacity(f) }}>
                <Level value={100} />
              </span>
            </span>
          )}
        </For>
      </span>
    </Frame>
  )
}

/** A dot matrix, lit a column at a time from the left, each column from the bottom; a part-lit dot is fainter. */
const Dots = (p: { look: GaugeLook; base: GaugeBase; share: Share }) => {
  const g = () => dotGeometry(p.look, p.base)
  const cells = () => {
    const { rows, cols } = g()
    const f = lit(p.share.value, rows * cols)
    // Drawn row by row from the top; dot k (in fill order) is column k / rows, row from the bottom k % rows.
    return Array.from({ length: rows * cols }, (_, i) => {
      const row = Math.floor(i / cols)
      const col = i % cols
      return f[col * rows + (rows - 1 - row)]!
    })
  }
  return (
    <Frame look={p.look} style="dots" w={g().w} h={g().h} tone={p.share.tone} estimated={p.share.estimated}>
      <span class="osb-g-grid" style={{ "grid-template-columns": `repeat(${g().cols}, ${px(g().dot)})`, "column-gap": px(p.look.segmentGap), "row-gap": px(p.look.rowGap) }}>
        <For each={cells()}>
          {f => (
            <span class="osb-g-box" style={{ width: px(g().dot), height: px(g().dot), "border-radius": px(g().radius) }}>
              <span class="osb-g-level" style={{ width: "100%", height: "100%", opacity: f > 0 ? Math.max(0.3, f) : 0 }} />
            </span>
          )}
        </For>
      </span>
    </Frame>
  )
}

/** One share, in any style; a group style drawing one share is its single counterpart. */
export function Gauge(p: { look: GaugeLook; base: GaugeBase; share: Share; centre?: Centre; icon?: JSX.Element }) {
  const style = () => singleOf(p.look.style)
  // `Switch` keeps the choice reactive: the cell is not rebuilt when the style changes.
  return (
    <Switch>
      <Match when={style() === "ring"}>
        <Ring look={p.look} base={p.base} share={p.share} centre={p.centre} icon={p.icon} />
      </Match>
      <Match when={style() === "arc"}>
        <Arc look={p.look} base={p.base} share={p.share} />
      </Match>
      <Match when={style() === "bar"}>
        <Bar look={p.look} base={p.base} share={p.share} />
      </Match>
      <Match when={style() === "segments"}>
        <Segments look={p.look} base={p.base} share={p.share} />
      </Match>
      <Match when={style() === "vertical"}>
        <Vertical look={p.look} base={p.base} share={p.share} />
      </Match>
      <Match when={style() === "dots"}>
        <Dots look={p.look} base={p.base} share={p.share} />
      </Match>
    </Switch>
  )
}

/** Several windows in one gauge: stacked bars, a row each from the top, or concentric rings, the first outermost. */
export function GroupGauge(p: { look: GaugeLook; base: GaugeBase; shares: readonly Share[] }) {
  return (
    <Show when={p.shares.length > 1} fallback={<Gauge look={p.look} base={p.base} share={p.shares[0] ?? { value: 0 }} />}>
      <Show
        when={p.look.style === "stack"}
        fallback={(() => {
          const g = () => concentricGeometry(p.look, p.base, p.shares.length)
          const c = () => g().d / 2
          return (
            <Frame look={p.look} style="concentric" w={g().d} h={g().d}>
              <svg width={g().d} height={g().d} viewBox={`0 0 ${g().d} ${g().d}`}>
                <For each={p.shares}>
                  {(s, i) => (
                    <g data-tone={s.tone} data-estimated={est(s)}>
                      <circle class="osb-g-track" cx={c()} cy={c()} r={g().radii[i()]} stroke-width={g().line} pathLength="100" />
                      <circle
                        class="osb-g-arc"
                        cx={c()}
                        cy={c()}
                        r={g().radii[i()]}
                        stroke-width={g().line}
                        stroke-linecap={g().round ? "round" : "butt"}
                        pathLength="100"
                        stroke-dasharray={`${v100(s.value)} 100`}
                        transform={`rotate(-90 ${c()} ${c()})`}
                      />
                    </g>
                  )}
                </For>
              </svg>
            </Frame>
          )
        })()}
      >
        {(() => {
          const g = () => stackGeometry(p.look, p.base, p.shares.length)
          return (
            <Frame look={p.look} style="stack" w={g().w} h={g().h}>
              <For each={p.shares}>
                {(s, i) => (
                  <span class="osb-g-box osb-g-stacked" style={{ width: px(g().w), height: px(g().row), top: px(g().tops[i()]!), "border-radius": px(g().radius) }}>
                    <Level value={s.value} tone={s.tone} estimated={s.estimated} />
                  </span>
                )}
              </For>
            </Frame>
          )
        })()}
      </Show>
    </Show>
  )
}
