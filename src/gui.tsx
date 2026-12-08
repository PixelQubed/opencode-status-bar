/**
 * The Desktop part: the bar in the window's bottom strip, its Settings page and two palette commands. It has no
 * main-process part; the server part (src/server.ts) supplies allowance figures through src/rpc.ts.
 */
import { Command, Plugin, SettingsPage, Slot, Store, Style, createKeyed } from "@opencode/plugin/gui"
import { Schema } from "effect"
import { createSignal } from "solid-js"
import { Diagnostics } from "./core/ledger"
import { DEFAULT_PREFS, normalise, type Prefs } from "./core/prefs"
import { i18n } from "./i18n"
import { Bar } from "./gui/bar"
import { createContributions } from "./gui/contrib"
import { PAGE, SettingsView, type PrefsStore } from "./gui/settings"
import { createStatus } from "./gui/status"
import { styles } from "./gui/styles"

// Stored loosely and repaired by `normalise`, so a value saved by another version never fails to load. Fields added
// after the first candidate are optional, so values saved before them still decode.
const optional = <S extends Schema.Constraint>(schema: S) => Schema.optionalKey(schema)
const prefsSchema = Schema.Struct({
  visible: Schema.Boolean,
  widgets: Schema.Array(Schema.Struct({ id: Schema.String, on: Schema.Boolean, side: Schema.Literals(["start", "end"]) })),
  warnAt: Schema.Number,
  staleMinutes: Schema.Number,
  allowanceDisplay: Schema.Literals(["used", "left"]),
  allowanceScope: Schema.Literals(["active", "all"]),
  labels: optional(Schema.Boolean),
  contextWarnAt: optional(Schema.Number),
  providerHidden: optional(Schema.Array(Schema.String)),
  density: optional(Schema.Literals(["compact", "detailed"])),
  hideUnavailable: optional(Schema.Boolean),
  hideHostContext: optional(Schema.Boolean),
  contextIcon: optional(Schema.Boolean),
  contextPercent: optional(Schema.Boolean),
  gitStatus: optional(Schema.Boolean),
  gitRefresh: optional(Schema.Literals(["activity", "1m", "5m"])),
  acpRefresh: optional(Schema.Literals(["off", "30s", "1m", "5m"])),
  usageRefresh: optional(Schema.Literals(["manual", "open", "auto"])),
  gauge: optional(Schema.Literals(["bar", "ring"])),
  globalUsage: optional(Schema.Boolean),
  typeface: optional(Schema.Literals(["host", "mono"])),
  size: optional(Schema.Literals(["small", "medium", "large"])),
  spacing: optional(Schema.Literals(["tight", "normal", "loose"])),
  separators: optional(Schema.Boolean),
  labelCase: optional(Schema.Literals(["sentence", "upper"])),
  ringCenter: optional(Schema.Literals(["none", "percent", "icon"])),
  ringWeight: optional(Schema.Literals(["thin", "normal", "bold"])),
  compact: optional(Schema.Boolean),
  providerStyle: optional(Schema.Literals(["name", "icon", "both"])),
  providerNames: optional(Schema.Record(Schema.String, Schema.String)),
  providerIcons: optional(Schema.Record(Schema.String, Schema.String)),
  // Each widget's own options (1.1.0): an optional key, so 1.0.x stores load unchanged and keep their look.
  widgetOptions: optional(Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number, Schema.Boolean])))),
})

export default Plugin.define({
  i18n,
  stores: {
    prefs: Store.global(prefsSchema, DEFAULT_PREFS as typeof prefsSchema.Type),
    // 0.1.x kept readings here; its contents go to the server part once, and it then stays empty.
    usage: Store.global(Schema.Array(Schema.Unknown), [] as readonly unknown[]),
  },
  setup(ctx) {
    const store = ctx.stores.prefs
    const prefs = (): Prefs => normalise(store.value as Prefs)
    const prefsStore: PrefsStore = {
      get value() {
        return prefs()
      },
      set: next => store.set(next as typeof prefsSchema.Type),
    }
    const diagnostics = new Diagnostics()
    const status = createStatus(ctx, prefs, diagnostics, { read: () => ctx.stores.usage.value, clear: () => ctx.stores.usage.set([]) })
    const contrib = createContributions(diagnostics, (key, params) => ctx.t(key, params))
    const forget = (id: string) => prefsStore.set({ ...prefs(), widgets: prefs().widgets.filter(w => w.id !== id) })
    // A widget another plugin contributes gets a place in the preferences the first time it appears.
    createKeyed(
      () => contrib.version(),
      () => {
        const fresh = contrib.fresh(prefs)
        if (fresh.length > 0) prefsStore.set({ ...prefs(), widgets: [...prefs().widgets, ...fresh.map(c => ({ id: c.id, on: true, side: c.side }))] })
      },
    )
    const openSettings = () => ctx.layout.settings(PAGE)
    // True while the Status bar settings page is open: the bar then previews itself with sample figures.
    const [previewing, setPreviewing] = createSignal(false)

    ctx.add(Style, styles)
    ctx.add(Slot, {
      at: "window.bottom",
      render: () => <Bar ctx={ctx} status={status} prefs={prefs} openSettings={openSettings} diag={diagnostics} contrib={contrib} previewing={previewing} />,
    })
    ctx.add(SettingsPage, (): SettingsPage => ({
      id: PAGE,
      title: ctx.t("title"),
      icon: "layout-bottom",
      entries: [
        { id: PAGE, title: ctx.t("title"), description: ctx.t("settings.description"), keywords: "status bar quota allowance usage context tokens branch footer" },
        { id: "visible", title: ctx.t("settings.visible"), keywords: "status bar hide show" },
        { id: "gauge", title: ctx.t("settings.gauge"), keywords: "status bar ring wheel circle gauge meter usage" },
        { id: "compact", title: ctx.t("settings.compact"), keywords: "status bar compact dense small short minimal" },
        { id: "provider-style", title: ctx.t("settings.providerStyle"), keywords: "status bar provider name icon logo label" },
        { id: "typeface", title: ctx.t("settings.typeface"), keywords: "status bar font type monospace sans text style host native" },
        { id: "size", title: ctx.t("settings.size"), keywords: "status bar size height small large text" },
        { id: "spacing", title: ctx.t("settings.spacing"), keywords: "status bar spacing gap padding tight loose" },
        { id: "separators", title: ctx.t("settings.separators"), keywords: "status bar divider separator line" },
        { id: "label-case", title: ctx.t("settings.labelCase"), keywords: "status bar labels uppercase sentence case" },
        { id: "ring-center", title: ctx.t("settings.ringCenter"), keywords: "status bar ring wheel centre center icon percent" },
        { id: "ring-weight", title: ctx.t("settings.ringWeight"), keywords: "status bar ring thickness stroke" },
        { id: "sources", title: ctx.t("settings.sources"), keywords: "status bar usage telemetry sources providers endpoint balance credits limits health" },
        { id: "tools", title: ctx.t("settings.tools"), keywords: "status bar codex antigravity local tool cli usage limits" },
        { id: "density", title: ctx.t("settings.density"), keywords: "status bar compact detailed labels" },
        { id: "hide-unavailable", title: ctx.t("settings.hideUnavailable"), keywords: "status bar hide unavailable unknown" },
        { id: "hide-host-context", title: ctx.t("settings.hideHostContext"), keywords: "status bar context window ring header duplicate opencode built-in" },
        { id: "widget-server", title: ctx.t("settings.section.widgets"), keywords: "status bar widgets order reorder drag move side left right on off" },
        { id: "scope", title: ctx.t("settings.scope"), keywords: "quota allowance provider" },
        { id: "display", title: ctx.t("settings.display"), keywords: "quota allowance used left" },
        { id: "warn", title: ctx.t("settings.warn"), keywords: "quota allowance threshold warning" },
        { id: "context-warn", title: ctx.t("settings.contextWarn"), keywords: "context threshold warning" },
        { id: "stale", title: ctx.t("settings.stale"), keywords: "quota allowance stale age" },
        { id: "context-icon", title: ctx.t("settings.contextIcon"), keywords: "status bar context window icon logo symbol" },
        { id: "context-percent", title: ctx.t("settings.contextPercent"), keywords: "status bar context window percentage percent number figure" },
        { id: "git-status", title: ctx.t("settings.gitStatus"), keywords: "git working tree changes branch" },
        { id: "git-refresh", title: ctx.t("settings.gitRefresh"), keywords: "git refresh interval" },
        { id: "acp-refresh", title: ctx.t("settings.acpRefresh"), keywords: "antigravity refresh interval cooldown" },
        { id: "usage-refresh", title: ctx.t("settings.usageRefresh"), keywords: "opencode go usage refresh" },
        { id: "diag-status", title: ctx.t("diag.status"), keywords: "diagnostics resources timers listeners" },
      ],
      render: () => <SettingsView ctx={ctx} prefs={prefsStore} status={status} diag={diagnostics} extra={contrib.extra(forget)} onPreview={setPreviewing} />,
    }))
    ctx.add(Command, (): Command => ({
      id: "toggle",
      title: ctx.t("command.toggle"),
      description: ctx.t("command.toggle.description"),
      keywords: "status bar footer quota usage",
      run: () => prefsStore.set({ ...prefs(), visible: !prefs().visible }),
    }))
    ctx.add(Command, (): Command => ({
      id: "settings",
      title: ctx.t("command.settings"),
      keywords: "status bar footer quota usage settings",
      run: openSettings,
    }))
  },
})
