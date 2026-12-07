/**
 * A sample of the bar drawn with the user's current choices, at the top of the Settings page. It uses the bar's own
 * classes and gauges with fixed sample figures, so every look and widget choice shows at once without waiting for
 * telemetry. It holds no timers or listeners and is not interactive: it is a picture, labelled as one.
 */
import { For, Show, type JSX } from "solid-js"
import type { Context, IconName } from "@opencode/plugin/gui"
import { money, pct } from "../core/format"
import type { Prefs } from "../core/prefs"
import { Gauge, Logo } from "./parts"
import { hasLogo } from "./provider-logos"
import type { Tone } from "./env"

/** Sample figures: chosen to show a normal, a near-limit and a money figure side by side. */
export const SAMPLE = {
  context: 42,
  fiveHour: 34,
  weekly: 81,
  balance: 12.48,
  reset: "2h 12m",
} as const

/** The tone a share takes against a warning threshold, as the bar colours it. */
export function sampleTone(used: number, warnAt: number): Tone {
  return used >= 95 ? "danger" : used >= warnAt ? "warning" : undefined
}

export function Preview(props: { ctx: Context; prefs: () => Prefs; t: (key: string, params?: Record<string, string | number>) => string }) {
  const { ctx, t } = props
  const p = props.prefs
  const locale = () => ctx.locale.locale()
  const detailed = () => p().density === "detailed"
  const shown = (used: number) => (p().allowanceDisplay === "left" ? 100 - used : used)

  const Cell = (c: { id: string; icon?: IconName; dot?: Tone; label?: string; tone?: Tone; children?: JSX.Element }) => (
    <span class="osb-slot">
      <span class="osb-cell" data-widget={c.id} data-tone={c.tone}>
        <Show when={c.dot}>
          <span class="osb-dot" data-tone={c.dot} />
        </Show>
        <Show when={c.icon}>
          {icon => (
            <span class="osb-icon">
              <ctx.ui.Icon name={icon()} size="small" />
            </span>
          )}
        </Show>
        <Show when={detailed() && c.label}>
          <span class="osb-label">{c.label}</span>
        </Show>
        {c.children}
      </span>
    </span>
  )
  const Value = (v: { text: string }) => <span class="osb-value">{v.text}</span>
  const Sub = (v: { text: string }) => <span class="osb-sub">{v.text}</span>

  const Mark = (m: { logo: string; name: string }) => (
    <Show when={hasLogo(m.logo)} fallback={<span class="osb-initial osb-mark">{m.name.charAt(0)}</span>}>
      <Logo id={m.logo} />
    </Show>
  )
  const Provider = (v: { logo: string; name: string; children: JSX.Element; tone?: Tone }) => (
    <Cell id={`allowance:${v.logo}`} tone={v.tone}>
      <Show when={p().providerStyle !== "name"}>
        <Mark logo={v.logo} name={v.name} />
      </Show>
      <Show when={p().providerStyle !== "icon"}>
        <span class="osb-label osb-provider">{v.name}</span>
      </Show>
      {v.children}
    </Cell>
  )
  const centre = () => (p().providerStyle !== "name" && p().ringCenter === "icon" ? "none" : p().ringCenter)

  const sample = (id: string): JSX.Element => {
    switch (id) {
      case "server":
        return (
          <Cell id="server" dot="success" label={t("label.server")}>
            <Value text={t("server.local")} />
          </Cell>
        )
      case "branch":
        return (
          <Cell id="branch" icon="branch" label={t("label.branch")}>
            <Value text="main" />
            <Show when={p().gitStatus}>
              <Sub text="+3" />
            </Show>
          </Cell>
        )
      case "sessions":
        return (
          <Cell id="sessions" dot="success" label={t("label.sessions")}>
            <Value text="1" />
            <Sub text="+2" />
          </Cell>
        )
      case "model":
        return (
          <Cell id="model" icon="models" label={t("label.model")}>
            <Value text="Sonnet 4.5" />
            <Show when={detailed()}>
              <Sub text="high" />
            </Show>
          </Cell>
        )
      case "context": {
        const tone = () => sampleTone(SAMPLE.context, p().contextWarnAt)
        return (
          <Cell id="context" label={t("label.context")} tone={tone()}>
            <Gauge kind={p().gauge} value={SAMPLE.context} tone={tone()} center={p().ringCenter} icon={<ctx.ui.Icon name="brain" size="small" />} />
            <Value text={pct(SAMPLE.context, locale())} />
            <Show when={detailed()}>
              <Sub text="84k/200k" />
            </Show>
          </Cell>
        )
      }
      case "tokens":
        return (
          <Cell id="tokens" icon="window-analytics" label={t("label.tokens")}>
            <Value text="18.2k" />
            <Show when={detailed()}>
              <Sub text="$0.42" />
            </Show>
          </Cell>
        )
      case "allowance": {
        const weekTone = () => sampleTone(SAMPLE.weekly, p().warnAt)
        const fiveTone = () => sampleTone(SAMPLE.fiveHour, p().warnAt)
        return (
          <>
            <Provider logo="anthropic" name="Claude" tone={weekTone()}>
              <Gauge kind={p().gauge} value={shown(SAMPLE.fiveHour)} tone={fiveTone() ?? "success"} center={centre()} icon={<Mark logo="anthropic" name="Claude" />} />
              <Show when={!p().compact}>
                <Gauge kind={p().gauge} value={shown(SAMPLE.weekly)} tone={weekTone() ?? "success"} center={centre()} icon={<Mark logo="anthropic" name="Claude" />} />
              </Show>
              <Value
                text={
                  detailed() && !p().compact
                    ? `${t("kind.short.five-hour")} ${pct(shown(SAMPLE.fiveHour), locale())} · ${t("kind.short.weekly")} ${pct(shown(SAMPLE.weekly), locale())}`
                    : pct(shown(SAMPLE.weekly), locale())
                }
              />
              <Show when={!p().compact}>
                <Sub text={SAMPLE.reset} />
              </Show>
            </Provider>
            <Provider logo="openrouter" name="OpenRouter">
              <Value text={money(SAMPLE.balance, "USD", locale())} />
            </Provider>
          </>
        )
      }
      case "directory":
        return (
          <Cell id="directory" icon="folder" label={t("label.directory")}>
            <Value text="my-project" />
          </Cell>
        )
      case "title":
        return (
          <Cell id="title" icon="comment" label={t("label.title")}>
            <Value text={t("preview.title")} />
          </Cell>
        )
      case "mcp":
        return (
          <Cell id="mcp" icon="mcp" label={t("label.mcp")}>
            <Value text="2/2" />
          </Cell>
        )
      case "requests":
        return (
          <Cell id="requests" icon="bubble-5" label={t("label.requests")} tone="warning">
            <Value text="1" />
          </Cell>
        )
      case "duration":
        return (
          <Cell id="duration" icon="clock" label={t("label.duration")}>
            <Value text="12m" />
          </Cell>
        )
      case "cost":
        return (
          <Cell id="cost" icon="credit-card" label={t("label.cost")}>
            <Value text="$0.42" />
          </Cell>
        )
      case "clock":
        return (
          <Cell id="clock" icon="calendar" label={t("label.clock")}>
            <Value text={new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit" }).format(new Date(2026, 0, 1, 14, 30))} />
          </Cell>
        )
      default:
        // A widget another plugin contributes has no sample: the bar itself shows it.
        return null
    }
  }
  const group = (which: "start" | "end") => p().widgets.filter(w => w.on && w.side === which).map(w => w.id)

  return (
    <div class="osb-preview" role="img" aria-label={t("settings.preview.label")}>
      <div
        class="osb-bar"
        data-type={p().typeface}
        data-size={p().size}
        data-space={p().spacing}
        data-sep={p().separators ? "" : undefined}
        data-case={p().labelCase}
        data-center={p().gauge === "ring" ? p().ringCenter : "none"}
        data-weight={p().ringWeight}
        data-compact={p().compact ? "" : undefined}
        aria-hidden="true"
      >
        <div class="osb-group" data-side="start">
          <For each={group("start")}>{id => sample(id)}</For>
        </div>
        <div class="osb-group" data-side="end">
          <For each={group("end")}>{id => sample(id)}</For>
        </div>
      </div>
      <Show when={!p().visible}>
        <p class="osb-preview-note">{t("settings.preview.hidden")}</p>
      </Show>
    </div>
  )
}
