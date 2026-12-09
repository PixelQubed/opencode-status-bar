/**
 * A detail view's look, from its own options (core/detail-options.ts): the frame every view shares (width, room,
 * type, size, colour, motion) and how an allowance's windows are drawn.
 */
import type { JSX } from "solid-js"
import { detailOptionOf } from "../core/detail-options"
import { fontOf, type Prefs } from "../core/prefs"
import type { Env } from "./env"
import type { GraphLook, GraphStyle } from "./usage-chart"

export interface DetailFrame {
  /** On the view itself: its width and the room inside it. */
  readonly style: JSX.CSSProperties
  /** On its content: type, size, the room between cards, colour. */
  readonly inner: JSX.CSSProperties
  readonly colour: string
  readonly motion?: "off"
  /** The content's scale, 1 at 100 %. */
  readonly scale: number
}

export function createDetailLook(env: Env) {
  const dopt = (id: string, key: string) => detailOptionOf(env.prefs(), id, key)
  const num = (id: string, key: string, fallback: number) => {
    const v = dopt(id, key)
    return typeof v === "number" ? v : fallback
  }
  const on = (id: string, key: string) => dopt(id, key) === true

  // The frame and the graph look are read on every figure a graph draws: each is built once per Prefs object (and,
  // for the graph, display scale). Reading the preferences and the scale first keeps the reader subscribed to both.
  const frames = new WeakMap<Prefs, Map<string, DetailFrame>>()
  const graphs = new WeakMap<Prefs, Map<string, GraphLook>>()
  const kept = <V>(store: WeakMap<Prefs, Map<string, V>>, prefs: Prefs, key: string, make: () => V): V => {
    let byKey = store.get(prefs)
    if (!byKey) store.set(prefs, (byKey = new Map()))
    let value = byKey.get(key)
    if (value === undefined) byKey.set(key, (value = make()))
    return value
  }
  const frame = (id: string): DetailFrame => kept(frames, env.prefs(), id, () => makeFrame(id))
  const makeFrame = (id: string): DetailFrame => {
    const width = dopt(id, "width")
    const room = num(id, "padding", 100) / 100
    const scale = num(id, "scale", 100) / 100
    const font = fontOf(dopt(id, "font"))
    return {
      style: {
        padding: `${Math.round(12 * room)}px ${Math.round(14 * room)}px`,
        ...(typeof width === "number" ? { width: `${width}px`, "min-width": "0", "max-width": `min(${width}px, calc(100vw - 16px))` } : {}),
      },
      inner: {
        "--osb-d-gap": `${num(id, "spacing", 5)}px`,
        ...(scale !== 1 ? { zoom: String(scale) } : {}),
        ...(font ? { "font-family": font } : {}),
      },
      colour: String(dopt(id, "colour") ?? "status"),
      motion: dopt(id, "motion") === "off" ? "off" : undefined,
      scale,
    }
  }

  /** Used or left in an allowance's view: its own choice, else the widget's. */
  const left = (id: string) => {
    const own = dopt(id, "display")
    return own === "widget" || own === undefined ? env.opt(id, "display") === "left" : own === "left"
  }

  const graph = (id: string): GraphLook => {
    const dpr = env.dpr()
    return kept(graphs, env.prefs(), `${id}\n${dpr}`, () => makeGraph(id, dpr))
  }
  const makeGraph = (id: string, dpr: number): GraphLook => ({
    style: (["area", "line", "columns", "sparkline"].includes(String(dopt(id, "graph"))) ? dopt(id, "graph") : "area") as GraphStyle,
    height: num(id, "chartHeight", 36),
    line: Math.round(1.5 * num(id, "lineWidth", 100)) / 100,
    rounding: num(id, "rounding", 100),
    projection: on(id, "projection"),
    even: on(id, "even"),
    markers: on(id, "markers"),
    crosshair: on(id, "crosshair"),
    points: on(id, "points"),
    snap: dopt(id, "tracking") === "snap",
    tooltip: on(id, "tooltip"),
    tooltipValues: dopt(id, "tooltipValues") === "usage" ? "usage" : "full",
    left: left(id),
    dpr: dpr * frame(id).scale,
  })

  return { dopt, num, on, frame, graph, left }
}

export type DetailLook = ReturnType<typeof createDetailLook>
