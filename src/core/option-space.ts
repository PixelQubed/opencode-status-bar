/**
 * The rules the widgets' options (widget-options.ts) and the detail views' (detail-options.ts) share. An option space
 * is a set of option definitions by item (a widget, a detail view) and three stored records:
 *
 * - the items' own choices, stored sparsely (item id → option → value), an id of one provider's allowance
 *   (`allowance:<provider>`) over the choices for every allowance (`allowance`);
 * - the defaults for every item (shown as Overrides), for the options the items share;
 * - the shared options enforced (locked) for every item, the items' own choices set aside but kept.
 *
 * An option's value is, in order: the value enforced for every item, else the item's own choice, else its family's,
 * else the default for every item, else the option's own default. A stored value counts only where the option's
 * definition accepts it. What differs between the spaces (their definitions, which options they share, the records'
 * names) is given to `createOptionSpace`; everything here is the same for both.
 *
 * Nothing here imports the preferences at run time: prefs.ts imports both spaces, which build their definitions with
 * the builders below as they load.
 */
import { cleanFont, MAX_FONT } from "./font-name"
import type { Prefs } from "./prefs"

export type OptionValue = string | number | boolean
export type WidgetOptions = Readonly<Record<string, OptionValue>>

export interface OptionDef {
  readonly key: string
  /** A switch, one of a few choices, a percentage on a slider, or a font (`host`, `mono` or font names). */
  readonly kind: "bool" | "choice" | "range" | "font"
  readonly choices?: readonly OptionValue[]
  /** For a slider: its range and step. */
  readonly range?: { readonly min: number; readonly max: number; readonly step: number }
  /** What a slider's figure counts: a percentage (the default), pixels, or a number of things. */
  readonly unit?: "%" | "px" | "count"
  /** Whether the option applies, given the item's other options (a gauge's shape, say); settings list only those. */
  readonly when?: (option: (key: string) => OptionValue | undefined) => boolean
  /** The value while the user has not chosen one: a fixed value, or read from the bar's own settings. */
  default(prefs: Prefs): OptionValue
  /** Whether that default is one of the bar's own settings (else a fixed value). */
  readonly follows: boolean
  /** The settings group it is listed under. */
  readonly group: "show" | "gauge" | "layout" | "judge"
}

type Group = OptionDef["group"]
type When = OptionDef["when"]

/** A switch. Its default may follow one of the bar's settings. */
export const bool = (key: string, group: Group, d: boolean | ((p: Prefs) => boolean), when?: When): OptionDef => ({
  key,
  kind: "bool",
  when,
  group,
  default: typeof d === "function" ? d : () => d,
  follows: typeof d === "function",
})

/**
 * One of a few choices. `choices` may be a function, read when used: prefs.ts imports the spaces, so lists it holds
 * are not there yet while they load.
 */
export const choice = <T extends OptionValue>(key: string, group: Group, choices: readonly T[] | (() => readonly T[]), d: T | ((p: Prefs) => T), when?: When): OptionDef => ({
  key,
  kind: "choice",
  when,
  get choices() {
    return typeof choices === "function" ? choices() : choices
  },
  group,
  default: typeof d === "function" ? (d as (p: Prefs) => T) : () => d,
  follows: typeof d === "function",
})

/** A figure on a slider, with a fixed default: a percentage unless `unit` says otherwise. */
export const range = (key: string, group: Group, min: number, max: number, step: number, d: number, unit?: OptionDef["unit"], when?: When): OptionDef => ({
  key,
  kind: "range",
  range: { min, max, step },
  unit,
  when,
  group,
  default: () => d,
  follows: false,
})

/** A typeface: the app's own (`host`), its code font (`mono`), or fonts installed on the computer, by name. */
export const font = (key: string, group: Group): OptionDef => ({ key, kind: "font", group, default: () => "host", follows: false })

/** Whether a font option's value is one the bar can use: the app's type, its code font, or cleaned font names. */
export const isFontValue = (value: unknown): value is string =>
  value === "host" || value === "mono" || (typeof value === "string" && value.length > 0 && value.length <= MAX_FONT && cleanFont(value) === value)

/** Whether a stored value is one the definition accepts: a slider's value must be on one of its steps. */
export function valid(def: OptionDef, value: unknown): value is OptionValue {
  if (def.kind === "bool") return typeof value === "boolean"
  if (def.kind === "font") return isFontValue(value)
  if (def.kind === "range") {
    const r = def.range!
    return typeof value === "number" && Number.isInteger(value) && value >= r.min && value <= r.max && (value - r.min) % r.step === 0
  }
  return (def.choices ?? []).includes(value as OptionValue)
}

/** A family's definitions, in order and by key. */
export interface Family {
  readonly list: readonly OptionDef[]
  readonly byKey: ReadonlyMap<string, OptionDef>
}
export const familyOfList = (list: readonly OptionDef[]): Family => ({ list, byKey: new Map(list.map(d => [d.key, d])) })

/** Sets one item's option, or removes the choice (`undefined`), returning the new record. */
export function setOption(all: Readonly<Record<string, WidgetOptions>> | undefined, id: string, key: string, value: OptionValue | undefined): Record<string, WidgetOptions> {
  const next: Record<string, WidgetOptions> = { ...(all ?? {}) }
  const own = { ...(next[id] ?? {}) }
  if (value === undefined) delete own[key]
  else own[key] = value
  if (Object.keys(own).length > 0) next[id] = own
  else delete next[id]
  return next
}

/** Removes every choice of one item (`id`), or of every item (no id). */
export function resetOptions(all: Readonly<Record<string, WidgetOptions>> | undefined, id?: string): Record<string, WidgetOptions> {
  if (id === undefined) return {}
  const next: Record<string, WidgetOptions> = { ...(all ?? {}) }
  delete next[id]
  return next
}

const OPTION_ID = /^[a-z0-9][a-z0-9._:-]{0,120}$/i
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

export type Source = "enforced" | "own" | "family" | "every" | "default"

export interface SpaceSpec {
  /** Where the space's records are kept in the preferences. */
  readonly stored: { readonly options: "widgetOptions" | "detailOptions"; readonly defaults: "widgetDefaults" | "detailDefaults"; readonly enforced: "widgetEnforced" | "detailEnforced" }
  /** The id whose choices an item falls back to: every allowance's for one provider's; else the item's own. */
  familyOf(id: string): string
  /** An item's definitions. Built once per family by the space; must not change while the plugin runs. */
  definitions(id: string): Family
  /** The definitions the defaults for every item list, and that can be enforced, in order. */
  globals(): readonly OptionDef[]
  /** Whether an item takes the defaults for every item at all (placed dividers and spacers do not). */
  takesGlobals?(id: string): boolean
}

/**
 * An option space over the preferences. Resolved values are kept per Prefs object: preferences are never changed in
 * place (prefs.ts), so a value holds for as long as its Prefs object is current, and a change starts afresh.
 */
export function createOptionSpace(spec: SpaceSpec) {
  let globalByKey: ReadonlyMap<string, OptionDef> | undefined
  const globalDefinition = (key: string) => (globalByKey ??= new Map(spec.globals().map(d => [d.key, d]))).get(key)
  const definition = (id: string, key: string) => spec.definitions(id).byKey.get(key)
  const options = (prefs: Prefs) => prefs[spec.stored.options] ?? {}

  const isEnforced = (prefs: Prefs, key: string) => globalDefinition(key) !== undefined && (prefs[spec.stored.enforced] ?? []).includes(key)
  /** The value the defaults for every item give an option, when they give one. */
  const globalOf = (prefs: Prefs, key: string): OptionValue | undefined => {
    const d = globalDefinition(key)
    const value = prefs[spec.stored.defaults]?.[key]
    return d && valid(d, value) ? value : undefined
  }
  /** The value every item is given for a shared option, unless it has its own. */
  const globalValue = (prefs: Prefs, key: string) => globalOf(prefs, key) ?? globalDefinition(key)?.default(prefs)

  /** The value every item is given for an option, where it applies to this one and its definition accepts it. */
  const every = (prefs: Prefs, id: string, d: OptionDef): OptionValue | undefined => {
    if (spec.takesGlobals?.(id) === false || !globalDefinition(d.key)) return undefined
    const value = globalOf(prefs, d.key) ?? (isEnforced(prefs, d.key) ? globalDefinition(d.key)!.default(prefs) : undefined)
    return value !== undefined && valid(d, value) ? value : undefined
  }

  function resolve(prefs: Prefs, id: string, key: string): OptionValue | undefined {
    const d = definition(id, key)
    if (!d) return undefined
    const all = every(prefs, id, d)
    if (all !== undefined && isEnforced(prefs, key)) return all
    const own = options(prefs)[id]?.[key]
    if (valid(d, own)) return own
    const family = spec.familyOf(id)
    if (id !== family) {
      const theirs = options(prefs)[family]?.[key]
      if (valid(d, theirs)) return theirs
    }
    return all ?? d.default(prefs)
  }

  const resolved = new WeakMap<Prefs, Map<string, OptionValue | undefined>>()
  /** One option of one item, resolved as the module comment says. */
  function optionOf(prefs: Prefs, id: string, key: string): OptionValue | undefined {
    let values = resolved.get(prefs)
    if (!values) resolved.set(prefs, (values = new Map()))
    const at = `${id}\n${key}`
    if (values.has(at)) return values.get(at)
    const value = resolve(prefs, id, key)
    values.set(at, value)
    return value
  }

  /** Where an option's value comes from. */
  function sourceOf(prefs: Prefs, id: string, key: string): Source {
    const d = definition(id, key)
    if (!d) return "default"
    const all = every(prefs, id, d)
    if (all !== undefined && isEnforced(prefs, key)) return "enforced"
    if (valid(d, options(prefs)[id]?.[key])) return "own"
    const family = spec.familyOf(id)
    if (id !== family && valid(d, options(prefs)[family]?.[key])) return "family"
    return all !== undefined ? "every" : "default"
  }

  /** Whether an option applies to an item as its other options stand (settings list only those). */
  const applies = (prefs: Prefs, id: string, d: OptionDef) => !d.when || d.when(key => optionOf(prefs, id, key))

  return {
    familyOf: spec.familyOf,
    definitionsFor: (id: string): readonly OptionDef[] => spec.definitions(id).list,
    definition,
    globals: spec.globals,
    globalDefinition,
    isEnforced,
    globalOf,
    globalValue,
    optionOf,
    sourceOf,
    applies,
    /** An item's own stored choice of an option, valid or not. */
    own: (prefs: Prefs, id: string, key: string): OptionValue | undefined => options(prefs)[id]?.[key],
    /** Whether an item has any choice of its own. */
    hasChoices: (prefs: Prefs, id: string) => Object.keys(options(prefs)[id] ?? {}).length > 0,
    /** The preferences' change that sets (or, with `undefined`, removes) an item's own choice. */
    set: (prefs: Prefs, id: string, key: string, value: OptionValue | undefined): Partial<Prefs> => ({ [spec.stored.options]: setOption(options(prefs), id, key, value) }),
    /** The change that sets (or removes) a default for every item. */
    setDefault: (prefs: Prefs, key: string, value: OptionValue | undefined): Partial<Prefs> => {
      const next: Record<string, OptionValue> = { ...(prefs[spec.stored.defaults] ?? {}) }
      if (value === undefined) delete next[key]
      else next[key] = value
      return { [spec.stored.defaults]: next }
    },
    /** The change that enforces an option for every item, or stops enforcing it. */
    setLocked: (prefs: Prefs, key: string, on: boolean): Partial<Prefs> => {
      const was = (prefs[spec.stored.enforced] ?? []).filter(k => k !== key)
      return { [spec.stored.enforced]: on ? [...was, key] : was }
    },

    /**
     * Stored choices, repaired: ids that could be an item's (a built-in one, an allowance or one provider's, a
     * contribution's), options the item has, values their definitions accept, bounded in size. Anything else is
     * dropped, so a newer or hand-edited store never breaks the bar.
     */
    normaliseOptions(saved: unknown): Record<string, WidgetOptions> {
      const out: Record<string, WidgetOptions> = {}
      if (!isRecord(saved)) return out
      for (const [id, raw] of Object.entries(saved).slice(0, 128)) {
        if (!OPTION_ID.test(id) || !isRecord(raw)) continue
        const own: Record<string, OptionValue> = {}
        for (const [key, value] of Object.entries(raw)) {
          const d = definition(id, key)
          if (d && valid(d, value)) own[key] = value
        }
        if (Object.keys(own).length > 0) out[id] = own
      }
      return out
    },
    /** The defaults for every item, repaired: shared options with a value their definition accepts. */
    normaliseDefaults(saved: unknown): WidgetOptions {
      const out: Record<string, OptionValue> = {}
      if (!isRecord(saved)) return out
      for (const [key, value] of Object.entries(saved)) {
        const d = globalDefinition(key)
        if (d && valid(d, value)) out[key] = value
      }
      return out
    },
    /** The enforced options, repaired: shared ones, each once. */
    normaliseEnforced: (saved: unknown): string[] =>
      Array.isArray(saved) ? [...new Set(saved.filter((k): k is string => typeof k === "string" && globalDefinition(k) !== undefined))] : [],
  }
}

export type OptionSpace = ReturnType<typeof createOptionSpace>
