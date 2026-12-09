/** Parts several detail views share: a refresh button, token counts and a share drawn as a bar. */
import { Match, Show, Switch, createSignal } from "solid-js"
import { pct } from "../../core/format"
import { DEFAULT_LOOK, type GaugeLook } from "../../core/gauge"
import { total, type Tokens } from "../../core/session-stats"
import { Gauge } from "../gauges"
import { Meter, Row } from "../parts"
import { measuredWidth } from "../usage-chart"
import type { DetailScope } from "./scope"

export type DetailParts = ReturnType<typeof createDetailParts>

export function createDetailParts(scope: Omit<DetailScope, "parts">) {
  const { env, look, n } = scope
  const { ctx, t, locale } = env

  /**
   * Read again, in a view's top corner: the icon turns while the reading runs (at least one turn, so a quick answer is
   * still seen), and the button cannot be pressed again meanwhile.
   */
  const Refresh = (r: { label: string; note: string; run: () => Promise<unknown> | void }) => {
    const [busy, setBusy] = createSignal(false)
    const press = async () => {
      if (busy()) return
      setBusy(true)
      const turn = new Promise(done => setTimeout(done, 700))
      await Promise.allSettled([Promise.resolve().then(r.run), turn])
      setBusy(false)
    }
    return (
      <span class="osb-refresh" data-busy={busy() ? "" : undefined}>
        <ctx.ui.Tooltip value={r.note} placement="top">
          <ctx.ui.IconButton icon="refresh" size="small" variant="ghost" label={r.label} disabled={busy()} onClick={() => void press()} />
        </ctx.ui.Tooltip>
      </span>
    )
  }

  /** Token counts by kind; the tokens view's options hide reasoning or cache rows and add each kind's share. */
  const TokenRows = (k: { tokens: Tokens; id?: string }) => {
    const shows = (key: string) => (k.id === "tokens" ? look.on("tokens", key) : true)
    const share = () => k.id === "tokens" && look.on("tokens", "share")
    const sum = () => total(k.tokens)
    const value = (v: number) => (share() && sum() > 0 ? `${n(v)} · ${pct((v / sum()) * 100, locale())}` : n(v))
    return (
      <dl class="osb-dl">
        <Row k={t("tokens.input")}>{value(k.tokens.input)}</Row>
        <Row k={t("tokens.output")}>{value(k.tokens.output)}</Row>
        <Show when={shows("reasoning")}>
          <Row k={t("tokens.reasoning")}>{value(k.tokens.reasoning)}</Row>
        </Show>
        <Show when={shows("cache")}>
          <Row k={t("tokens.cacheRead")}>{value(k.tokens.cache.read)}</Row>
          <Row k={t("tokens.cacheWrite")}>{value(k.tokens.cache.write)}</Row>
        </Show>
        <Row k={t("tokens.total")}>
          <b>{n(sum())}</b>
        </Row>
      </dl>
    )
  }

  /**
   * A share as a full-width bar in a view, as its options draw it: a meter, a segmented bar (the bar's own gauge, on
   * whole device pixels at the view's width), or nothing.
   */
  const ShareBar = (b: { id: string; value: number; muted?: boolean }) => {
    const style = () => String(look.dopt(b.id, "graph"))
    let box: HTMLSpanElement | undefined
    const width = measuredWidth(() => box)
    const segmentsLook = (): GaugeLook => ({
      ...DEFAULT_LOOK,
      style: "segments",
      length: Math.floor(width()),
      thickness: 150,
      segments: look.num(b.id, "segments", 10),
      segmentGap: look.num(b.id, "segmentGap", 1),
      rounding: look.num(b.id, "rounding", 100),
      animate: look.dopt(b.id, "motion") !== "off",
    })
    return (
      <Switch>
        <Match when={style() === "segments"}>
          <span ref={box} class="osb-win-gauge">
            <Show when={width() > 0}>
              <Gauge look={segmentsLook()} base={{ ring: 14, line: 1.5, dpr: env.dpr() * look.frame(b.id).scale }} share={{ value: b.value, tone: b.muted ? "muted" : undefined }} />
            </Show>
          </span>
        </Match>
        <Match when={style() !== "none"}>
          <Meter value={b.value} tone={b.muted ? "muted" : undefined} radius={look.num(b.id, "rounding", 100)} />
        </Match>
      </Switch>
    )
  }

  return { Refresh, TokenRows, ShareBar }
}
