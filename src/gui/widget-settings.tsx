/**
 * One widget's options, in its box in the layout editor: a compact grid, each option its name and control on one
 * line. Every change saves at once, and the bar (the preview) shows it. An option set for this widget is marked and
 * has its own reset; its description and whether it follows the default are its name's tooltip. Allowances have a set
 * of options for every provider and one per provider over it.
 */
import { For, Show, createMemo, createSignal, type JSX } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import type { Prefs } from "../core/prefs"
import { applies, definitionsFor, familyOf, optionOf, setOption, sourceOf, type OptionDef, type OptionValue } from "../core/widget-options"
import { i18n } from "../i18n"
import { Slider } from "./slider"

type T = (key: string, params?: Record<string, string | number>) => string

const GROUPS = ["show", "gauge", "judge", "layout"] as const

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
    if (c.def.kind === "range") {
      const format = (v: number) => (c.def.unit === "px" ? t("layout.px", { count: v }) : c.def.unit === "count" ? String(v) : `${v} %`)
      return <Slider label={label()} value={Number(value())} range={c.def.range!} format={format} onChange={v => set(c.def.key, v)} />
    }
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

  const sourceText = (key: string, def: OptionDef) => {
    const source = sourceOf(props.prefs(), target(), key)
    return source === "own" ? t("opt.own") : source === "family" ? t("opt.family") : def.follows ? t("opt.inherited") : t("opt.default")
  }
  /** An option's description: its widget's own wording, else the shared one. */
  const helpOf = (key: string) => {
    const own = `opt.${family()}.${key}.description`
    const shared = `opt.${key}.description`
    return has(own) ? t(own) : has(shared) ? t(shared) : undefined
  }

  return (
      <div class="osb-opts" data-inline="">
        <Show when={props.providers && props.providers().length > 0}>
          <div class="osb-opts-scope">
            <span class="osb-opt-name">{t("opt.scope")}</span>
            <span class="osb-opt-control">
              <ui.Select
                label={t("opt.scope")}
                value={target()}
                options={[{ value: props.id, label: t("opt.scope.all") }, ...props.providers!().map(p => ({ value: `${props.id}:${p.id}`, label: p.name }))]}
                onChange={setTarget}
              />
              {/* The room an option's reset takes, so this control lines up with theirs. */}
              <span class="osb-opt-reset" data-hidden="" aria-hidden="true">
                <ui.IconButton icon="reset" size="small" variant="ghost" label="" disabled />
              </span>
            </span>
          </div>
        </Show>
        <div class="osb-opts-grid">
          {/* Only the options that apply as the others stand: a gauge's shape lists only what its style uses, a detail
              only what the presentation shows. */}
          <For each={GROUPS.flatMap(g => defs().filter(d => d.group === g && applies(props.prefs(), target(), d)))}>
            {def => {
              const label = () => optionCopy(t, family(), def.key)
              return (
                <div class="osb-opt" data-own={own(def.key) ? "" : undefined} data-kind={def.kind}>
                  <span class="osb-opt-name" title={[helpOf(def.key), sourceText(def.key, def)].filter(Boolean).join(" · ")}>
                    {label()}
                  </span>
                  <span class="osb-opt-control">
                    <Control def={def} />
                    <span class="osb-opt-reset" data-hidden={own(def.key) ? undefined : ""}>
                      <ui.IconButton icon="reset" size="small" variant="ghost" label={t("opt.resetOne", { option: label() })} disabled={!own(def.key)} onClick={() => set(def.key, undefined)} />
                    </span>
                  </span>
                </div>
              )
            }}
          </For>
        </div>
      </div>
    )

}
