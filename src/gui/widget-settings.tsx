/**
 * One widget's options, opened from its row in the Widgets tab. Every change saves at once, and the bar (which
 * previews itself while settings is open) shows it. Each option says whether it follows the bar's own setting or is
 * set for this widget, and can be returned to the bar's setting on its own; the widget's options can be reset together.
 * Allowances have a set of options for every provider and one per provider over it.
 */
import { For, Show, createMemo, createSignal, type JSX } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import type { Prefs } from "../core/prefs"
import { definitionsFor, familyOf, hasOverrides, optionOf, resetOptions, setOption, sourceOf, type OptionDef, type OptionValue } from "../core/widget-options"
import { i18n } from "../i18n"
import { Slider } from "./slider"

type T = (key: string, params?: Record<string, string | number>) => string

const GROUPS = ["show", "judge", "layout"] as const

/** Whether this package has copy for a key (English is the source of every key). */
const has = (key: string) => key in (i18n.en as Record<string, string>)

/** The copy for an option: its widget's own wording if there is one, else the shared one. */
export function optionCopy(t: T, family: string, key: string, suffix = "") {
  const own = `opt.${family}.${key}${suffix}`
  return has(own) ? t(own) : t(`opt.${key}${suffix}`)
}

/** A value's label: a number reads as a figure ("60 %", "32 characters"), a choice from the copy. */
function valueLabel(t: T, family: string, def: OptionDef, value: OptionValue) {
  if (typeof value === "number") return def.key === "warnAt" ? `${value} %` : t("opt.characters", { count: value })
  return optionCopy(t, family, def.key, `.${value}`)
}

export function WidgetOptions(props: {
  ctx: Context
  t: T
  prefs: () => Prefs
  save: (patch: Partial<Prefs>) => void
  /** The widget's id; `allowance` offers a choice of provider. */
  id: string
  name: string
  /** For allowances: the providers there are, to give one its own options. */
  providers?: () => readonly { id: string; name: string }[]
}) {
  const { ctx, t } = props
  const ui = ctx.ui
  // Which set an allowance edits: every provider, or one.
  const [target, setTarget] = createSignal(props.id)
  const family = () => familyOf(target())
  const defs = createMemo(() => definitionsFor(target()))
  const set = (key: string, value: OptionValue | undefined) => props.save({ widgetOptions: setOption(props.prefs().widgetOptions, target(), key, value) })
  const own = (key: string) => sourceOf(props.prefs(), target(), key) === "own"

  const Control = (c: { def: OptionDef }): JSX.Element => {
    const label = () => optionCopy(t, family(), c.def.key)
    const value = () => optionOf(props.prefs(), target(), c.def.key)!
    if (c.def.kind === "range") return <Slider label={label()} value={Number(value())} range={c.def.range!} onChange={v => set(c.def.key, v)} />
    return (
      <Show
        when={c.def.kind === "choice"}
        fallback={<ui.Switch checked={value() === true} label={label()} hideLabel onChange={v => set(c.def.key, v)} />}
      >
        <ui.Select
          label={label()}
          value={String(value())}
          options={(c.def.choices ?? []).map(v => ({ value: String(v), label: valueLabel(t, family(), c.def, v) }))}
          onChange={v => {
            const chosen = (c.def.choices ?? []).find(x => String(x) === v)
            if (chosen !== undefined) set(c.def.key, chosen)
          }}
        />
      </Show>
    )
  }

  return (
    <div class="osb-opts">
      <div class="osb-opts-head">
        <h2>{t("opt.title", { widget: props.name })}</h2>
        <Show when={props.providers && props.providers().length > 0}>
          <div class="osb-opts-scope">
            <ui.Select
              label={t("opt.scope")}
              value={target()}
              options={[{ value: props.id, label: t("opt.scope.all") }, ...props.providers!().map(p => ({ value: `${props.id}:${p.id}`, label: p.name }))]}
              onChange={setTarget}
            />
          </div>
        </Show>
      </div>
      <For each={GROUPS.filter(g => defs().some(d => d.group === g))}>
        {group => (
          <section class="osb-opts-group" aria-label={t(`opt.group.${group}`)}>
            <h3>{t(`opt.group.${group}`)}</h3>
            <For each={defs().filter(d => d.group === group)}>
              {def => {
                const label = () => optionCopy(t, family(), def.key)
                const help = () => {
                  const key = `opt.${family()}.${def.key}.description`
                  return has(key) ? t(key) : undefined
                }
                const source = () => sourceOf(props.prefs(), target(), def.key)
                return (
                  <div class="osb-opt" data-own={own(def.key) ? "" : undefined}>
                    <div class="osb-opt-text">
                      <span class="osb-opt-name">{label()}</span>
                      <span class="osb-opt-source">
                        {source() === "own" ? t("opt.own") : source() === "family" ? t("opt.family") : def.follows ? t("opt.inherited") : t("opt.default")}
                      </span>
                      <Show when={help()}>
                        <span class="osb-opt-help">{help()}</span>
                      </Show>
                    </div>
                    <div class="osb-opt-control">
                      <Control def={def} />
                      {/* Kept in place (hidden, not removed) so controls never shift as options are set and reset. */}
                      <span class="osb-opt-reset" data-hidden={own(def.key) ? undefined : ""}>
                        <ui.IconButton icon="reset" size="small" variant="ghost" label={t("opt.resetOne", { option: label() })} disabled={!own(def.key)} onClick={() => set(def.key, undefined)} />
                      </span>
                    </div>
                  </div>
                )
              }}
            </For>
          </section>
        )}
      </For>
      <div class="osb-opts-foot">
        <ui.Button size="small" variant="ghost" icon="reset" disabled={!hasOverrides(props.prefs(), target())} onClick={() => props.save({ widgetOptions: resetOptions(props.prefs().widgetOptions, target()) })}>
          {target() === props.id ? t("opt.resetWidget") : t("opt.resetProvider")}
        </ui.Button>
      </div>
    </div>
  )
}
