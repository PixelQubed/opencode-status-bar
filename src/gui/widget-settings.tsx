/**
 * One widget's options, in its box in the layout editor: one option per row, its name on the left and its control on
 * the right, the groups (what it shows, its gauge, how it judges its figures, its place in a narrow window) set apart by
 * a little room. Every change saves at once, and the bar (the preview) shows it. An option set for this widget is
 * marked with a dot and has its own reset; one locked in Overrides is marked with a square and shows the locked value,
 * the widget's own choice kept for when it is unlocked. Its description and where its value comes from are the name's
 * tooltip. Allowances have a set of options for every provider and one per provider over it.
 *
 * `Overrides` is the section under the layout: the defaults every widget takes (font, size, padding, presentation,
 * gauge...), each with a lock that enforces it for every widget, in the host's settings rows.
 *
 * Both work on an option space: the widgets' (core/widget-options.ts) or the detail views' (core/detail-options.ts),
 * which follow the same rules in their own part of the preferences, so the Detail View tab uses these same rows.
 */
import { For, Show, createMemo, createSignal, type JSX } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import {
  detailApplies,
  detailDefinitionsFor,
  detailGlobalOf,
  detailGlobalValue,
  detailOptionOf,
  detailSourceOf,
  isDetailEnforced,
  sharedDetailDefinitions,
} from "../core/detail-options"
import { GAP, GAP_RANGE, type Prefs } from "../core/prefs"
import {
  applies,
  definitionsFor,
  everyApplies,
  familyOf,
  globalDefinitions,
  globalOf,
  globalValue,
  isEnforced,
  optionOf,
  setOption,
  sourceOf,
  type OptionDef,
  type OptionValue,
} from "../core/widget-options"
import { i18n } from "../i18n"
import { FontSelect } from "./font-select"
import { Slider } from "./slider"

type T = (key: string, params?: Record<string, string | number>) => string

const GROUPS = ["show", "gauge", "judge", "layout"] as const

/** Whether this package has copy for a key (English is the source of every key). */
const has = (key: string) => key in (i18n.en as Record<string, string>)

/** A set of options with the same rules: the widgets' or the detail views'. */
export interface OptionSpace {
  /** The copy's own prefix (`detail`), whose wording is preferred over the widgets'; empty for the widgets. */
  readonly copy: string
  definitionsFor(id: string): readonly OptionDef[]
  applies(prefs: Prefs, id: string, def: OptionDef): boolean
  optionOf(prefs: Prefs, id: string, key: string): OptionValue | undefined
  sourceOf(prefs: Prefs, id: string, key: string): "enforced" | "own" | "family" | "every" | "default"
  own(prefs: Prefs, id: string, key: string): OptionValue | undefined
  set(prefs: Prefs, id: string, key: string, value: OptionValue | undefined): Partial<Prefs>
  familyOf(id: string): string
  globals(): readonly OptionDef[]
  everyApplies(prefs: Prefs, def: OptionDef): boolean
  globalOf(prefs: Prefs, key: string): OptionValue | undefined
  globalValue(prefs: Prefs, key: string): OptionValue | undefined
  isEnforced(prefs: Prefs, key: string): boolean
  setDefault(prefs: Prefs, key: string, value: OptionValue | undefined): Partial<Prefs>
  setLocked(prefs: Prefs, key: string, on: boolean): Partial<Prefs>
}

const putDefault = (defaults: Readonly<Record<string, OptionValue>>, key: string, value: OptionValue | undefined) => {
  const next: Record<string, OptionValue> = { ...defaults }
  if (value === undefined) delete next[key]
  else next[key] = value
  return next
}

export const WIDGET_SPACE: OptionSpace = {
  copy: "",
  definitionsFor,
  applies,
  optionOf,
  sourceOf,
  own: (prefs, id, key) => prefs.widgetOptions[id]?.[key],
  set: (prefs, id, key, value) => ({ widgetOptions: setOption(prefs.widgetOptions, id, key, value) }),
  familyOf,
  globals: globalDefinitions,
  everyApplies,
  globalOf,
  globalValue,
  isEnforced,
  setDefault: (prefs, key, value) => ({ widgetDefaults: putDefault(prefs.widgetDefaults, key, value) }),
  setLocked: (prefs, key, on) => {
    const was = prefs.widgetEnforced.filter(k => k !== key)
    return { widgetEnforced: on ? [...was, key] : was }
  },
}

export const DETAIL_SPACE: OptionSpace = {
  copy: "detail",
  definitionsFor: detailDefinitionsFor,
  applies: detailApplies,
  optionOf: detailOptionOf,
  sourceOf: detailSourceOf,
  own: (prefs, id, key) => prefs.detailOptions[id]?.[key],
  set: (prefs, id, key, value) => ({ detailOptions: setOption(prefs.detailOptions, id, key, value) }),
  familyOf: id => (id.startsWith("allowance:") ? "allowance" : id),
  globals: sharedDetailDefinitions,
  everyApplies: () => true,
  globalOf: detailGlobalOf,
  globalValue: detailGlobalValue,
  isEnforced: isDetailEnforced,
  setDefault: (prefs, key, value) => ({ detailDefaults: putDefault(prefs.detailDefaults, key, value) }),
  setLocked: (prefs, key, on) => {
    const was = prefs.detailEnforced.filter(k => k !== key)
    return { detailEnforced: on ? [...was, key] : was }
  },
}

/**
 * The copy for an option: the most particular wording there is. `family` may be a path (`detail.allowance`): its own
 * wording, then its parent's (`detail`), then the shared one.
 */
export function optionCopy(t: T, family: string, key: string, suffix = "") {
  const parts = family.split(".")
  for (let i = parts.length; i > 0; i--) {
    const own = `opt.${parts.slice(0, i).join(".")}.${key}${suffix}`
    if (has(own)) return t(own)
  }
  return t(`opt.${key}${suffix}`)
}

/** Copy about options (`opt.enforced`...), in the space's own wording when it has one. */
const metaCopy = (t: T, space: OptionSpace, key: string, params?: Record<string, string | number>) => {
  const own = space.copy ? `opt.${space.copy}.${key.slice("opt.".length)}` : undefined
  return own && has(own) ? t(own, params) : t(key, params)
}

/** A value's label: a number reads as a figure ("60 %", "320 px", "32 characters"), a choice from the copy. */
function valueLabel(t: T, family: string, def: OptionDef, value: OptionValue) {
  if (typeof value === "number") {
    if (def.key === "warnAt") return `${value} %`
    if (def.unit === "px" || (family.startsWith("detail") && def.key === "width")) return t("layout.px", { count: value })
    if (def.unit === "count" || def.key === "fileCount") return String(value)
    return t("opt.characters", { count: value })
  }
  return optionCopy(t, family, def.key, `.${value}`)
}

/** An option's description: the most particular wording there is, if any. */
const helpOf = (t: T, family: string, key: string) => {
  const parts = family.split(".")
  for (let i = parts.length; i > 0; i--) {
    const own = `opt.${parts.slice(0, i).join(".")}.${key}.description`
    if (has(own)) return t(own)
  }
  const shared = `opt.${key}.description`
  return has(shared) ? t(shared) : undefined
}

/** Where a row has no reset: the same room as a reset button (an invisible, inert one), so every control column ends
 * at the same place whatever size the host draws its buttons. */
export function NoReset(p: { ctx: Context }) {
  return (
    <span class="osb-opt-reset" data-hidden="" aria-hidden="true" inert>
      <p.ctx.ui.IconButton icon="reset" size="small" variant="ghost" label="" disabled />
    </span>
  )
}

/** One option's control: a slider, a choice, a font or a switch. */
function Control(c: { ctx: Context; t: T; family: string; def: OptionDef; value: OptionValue; disabled?: boolean; onChange: (value: OptionValue) => void }): JSX.Element {
  const ui = c.ctx.ui
  const label = () => optionCopy(c.t, c.family, c.def.key)
  if (c.def.kind === "range") {
    const format = (v: number) => (c.def.unit === "px" ? c.t("layout.px", { count: v }) : c.def.unit === "count" ? String(v) : `${v} %`)
    return <Slider label={label()} value={Number(c.value)} range={c.def.range!} format={format} disabled={c.disabled} onChange={v => c.onChange(v)} />
  }
  if (c.def.kind === "font") return <FontSelect ctx={c.ctx} t={c.t} label={label()} value={String(c.value)} disabled={c.disabled} onChange={v => c.onChange(v)} />
  return (
    <Show when={c.def.kind === "choice"} fallback={<ui.Switch checked={c.value === true} label={label()} hideLabel disabled={c.disabled} onChange={v => c.onChange(v)} />}>
      <ui.Select
        label={label()}
        value={String(c.value)}
        disabled={c.disabled}
        options={(c.def.choices ?? []).map(v => ({ value: String(v), label: valueLabel(c.t, c.family, c.def, v) }))}
        onChange={v => {
          const chosen = (c.def.choices ?? []).find(x => String(x) === v)
          if (chosen !== undefined) c.onChange(chosen)
        }}
      />
    </Show>
  )
}

/** The copy family of an option list: the widget's family, under the space's own prefix. */
const copyFamily = (space: OptionSpace, family: string) => (space.copy ? `${space.copy}.${family}` : family)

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
  /** Options left out here (a flexible spacer has no behaviour when room runs out). */
  exclude?: (key: string) => boolean
  /** Rows before the options (a spacer's kind and width, kept in the layout). */
  before?: JSX.Element
  /** The options edited: the widgets' unless given. */
  space?: OptionSpace
  /** For allowances: the set edited, when the page chooses it (else this list has its own choice). */
  target?: () => string
  onTarget?: (id: string) => void
}) {
  const { ctx, t } = props
  const ui = ctx.ui
  const space = () => props.space ?? WIDGET_SPACE
  // Which set an allowance edits: every provider, or one.
  const [ownTarget, setOwnTarget] = createSignal(props.id)
  const target = () => props.target?.() ?? ownTarget()
  const setTarget = (id: string) => (props.onTarget ? props.onTarget(id) : setOwnTarget(id))
  const family = () => copyFamily(space(), space().familyOf(target()))
  // Only the options that apply as the others stand: a gauge's shape lists only what its style uses, a detail only
  // what the presentation shows.
  const listed = createMemo(() => {
    const defs = space().definitionsFor(target())
    return GROUPS.flatMap(g => defs.filter(d => d.group === g && !props.exclude?.(d.key) && space().applies(props.prefs(), target(), d)))
  })
  const set = (key: string, value: OptionValue | undefined) => props.save(space().set(props.prefs(), target(), key, value))
  const source = (key: string) => space().sourceOf(props.prefs(), target(), key)
  const own = (key: string) => source(key) === "own"
  const sourceText = (key: string) => {
    const s = source(key)
    // An own choice set aside while the option is locked is kept: say so.
    if (s === "enforced") return space().own(props.prefs(), target(), key) !== undefined ? metaCopy(t, space(), "opt.enforced.kept") : metaCopy(t, space(), "opt.enforced")
    return s === "own" ? metaCopy(t, space(), "opt.own") : s === "family" ? metaCopy(t, space(), "opt.family") : s === "every" ? metaCopy(t, space(), "opt.every") : t("opt.default")
  }

  return (
    <div class="osb-opts" data-inline="">
      <Show when={props.providers && props.providers().length > 0}>
        <div class="osb-opt osb-opts-scope">
          <span class="osb-opt-name">{t("opt.scope")}</span>
          <span class="osb-opt-control">
            <ui.Select
              label={t("opt.scope")}
              value={target()}
              options={[{ value: props.id, label: t("opt.scope.all") }, ...props.providers!().map(p => ({ value: `${props.id}:${p.id}`, label: p.name }))]}
              onChange={setTarget}
            />
            <NoReset ctx={ctx} />
          </span>
        </div>
      </Show>
      <div class="osb-opts-list">
        {props.before}
        <For each={listed()}>
          {(def, i) => {
            const label = () => optionCopy(t, family(), def.key)
            const enforced = () => source(def.key) === "enforced"
            // The first option of each group after the first starts a little apart.
            const starts = () => i() > 0 && listed()[i() - 1]?.group !== def.group
            return (
              <div
                class="osb-opt"
                data-option={def.key}
                data-own={own(def.key) ? "" : undefined}
                data-enforced={enforced() ? "" : undefined}
                data-kind={def.kind}
                data-starts={starts() ? "" : undefined}
              >
                <span class="osb-opt-name" title={[helpOf(t, family(), def.key), sourceText(def.key)].filter(Boolean).join(" · ")}>
                  {label()}
                  <Show when={enforced()}>
                    <span class="osb-opt-locked">{t("opt.locked")}</span>
                  </Show>
                </span>
                <span class="osb-opt-control">
                  <Control ctx={ctx} t={t} family={family()} def={def} value={space().optionOf(props.prefs(), target(), def.key)!} disabled={enforced()} onChange={v => set(def.key, v)} />
                  <Show
                    when={!enforced()}
                    fallback={
                      <span class="osb-opt-reset" title={metaCopy(t, space(), "opt.enforced")}>
                        <ui.IconButton icon="lock" size="small" variant="ghost" label={metaCopy(t, space(), "opt.enforced.named", { option: label() })} disabled />
                      </span>
                    }
                  >
                    <span class="osb-opt-reset" data-hidden={own(def.key) ? undefined : ""}>
                      <ui.IconButton icon="reset" size="small" variant="ghost" label={t("opt.resetOne", { option: label() })} disabled={!own(def.key)} onClick={() => set(def.key, undefined)} />
                    </span>
                  </Show>
                </span>
              </div>
            )
          }}
        </For>
      </div>
    </div>
  )
}

/**
 * Overrides: the defaults every widget takes where it has no choice of its own, each with a lock that applies it to
 * every widget whatever its own choice; unlocking gives each widget its own choice back (it is never overwritten). The
 * gap between items is the bar's own, so it has no lock. Rows are the host's settings rows, listed as they apply to
 * the widgets in the bar. For the detail views, the same for every view (no gap).
 */
export function Overrides(props: { ctx: Context; t: T; prefs: () => Prefs; save: (patch: Partial<Prefs>) => void; space?: OptionSpace; title?: string; footer?: string; idPrefix?: string }) {
  const { ctx, t } = props
  const ui = ctx.ui
  const space = () => props.space ?? WIDGET_SPACE
  const detail = () => space() !== WIDGET_SPACE
  const family = () => copyFamily(space(), "every")
  const setDefault = (key: string, value: OptionValue | undefined) => props.save(space().setDefault(props.prefs(), key, value))
  const setLocked = (key: string, on: boolean) => props.save(space().setLocked(props.prefs(), key, on))
  const listed = createMemo(() => space().globals().filter(d => space().everyApplies(props.prefs(), d)))
  // Font, size and padding first, then the gap (the bar's own), then the rest.
  const first = (d: OptionDef) => d.key === "font" || d.key === "scale" || d.key === "padding"
  const Row = (r: { def: OptionDef }) => {
    const label = () => optionCopy(t, family(), r.def.key)
    const set = () => space().globalOf(props.prefs(), r.def.key) !== undefined
    const locked = () => space().isEnforced(props.prefs(), r.def.key)
    return (
      <ui.SettingsRow id={`${props.idPrefix ?? "override"}-${r.def.key}`} title={label()} description={helpOf(t, family(), r.def.key)}>
        <span class="osb-override" data-locked={locked() ? "" : undefined}>
          <Control ctx={ctx} t={t} family={family()} def={r.def} value={space().globalValue(props.prefs(), r.def.key)!} onChange={v => setDefault(r.def.key, v)} />
          <span class="osb-opt-reset osb-lock">
            <ui.IconButton
              icon="lock"
              size="small"
              variant="ghost"
              pressed={locked()}
              label={metaCopy(t, space(), locked() ? "opt.every.release" : "opt.every.enforce", { option: label() })}
              onClick={() => setLocked(r.def.key, !locked())}
            />
          </span>
          <span class="osb-opt-reset" data-hidden={set() ? undefined : ""}>
            <ui.IconButton icon="reset" size="small" variant="ghost" label={t("opt.resetOne", { option: label() })} disabled={!set()} onClick={() => setDefault(r.def.key, undefined)} />
          </span>
        </span>
      </ui.SettingsRow>
    )
  }
  return (
    <ui.SettingsSection title={props.title ?? t("settings.section.overrides")} footer={<span>{props.footer ?? t("settings.overrides.footer")}</span>}>
      <For each={listed().filter(first)}>{def => <Row def={def} />}</For>
      <Show when={!detail()}>
        <ui.SettingsRow id="override-gap" title={t("layout.gap")} description={t("layout.gap.description")}>
          <span class="osb-override">
            <Slider label={t("layout.gap")} value={props.prefs().gap} range={GAP_RANGE} format={v => t("layout.px", { count: v })} onChange={gap => props.save({ gap })} />
            <NoReset ctx={ctx} />
            <span class="osb-opt-reset" data-hidden={props.prefs().gap !== GAP ? undefined : ""}>
              <ui.IconButton icon="reset" size="small" variant="ghost" label={t("opt.resetOne", { option: t("layout.gap") })} disabled={props.prefs().gap === GAP} onClick={() => props.save({ gap: GAP })} />
            </span>
          </span>
        </ui.SettingsRow>
      </Show>
      <For each={listed().filter(d => !first(d))}>{def => <Row def={def} />}</For>
    </ui.SettingsSection>
  )
}
