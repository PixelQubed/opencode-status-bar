/**
 * The Desktop part: the bar in the window's bottom strip, its Settings page and two palette commands. It has no
 * main-process part; the server part (src/server.ts) supplies allowance figures through src/rpc.ts.
 */
import { Command, Plugin, SettingsPage, Slot, Store, Style, createKeyed } from "@opencode/plugin/gui"
import { Schema } from "effect"
import { createSignal } from "solid-js"
import { Diagnostics } from "./core/ledger"
import { prefsFor } from "./core/placement"
import { DEFAULT_PREFS, normalise, stored, type Prefs } from "./core/prefs"
import { i18n } from "./i18n"
import { Bar } from "./gui/bar"
import { HOST_PLACEMENTS } from "./gui/placements"
import { createContributions } from "./gui/contrib"
import { PAGE, SettingsView, type PrefsStore } from "./gui/settings"
import { createStatus } from "./gui/status"
import { styles } from "./gui/styles"

// Stored loosely and repaired by `normalise`, so a value saved by another version never fails to load. Fields added
// after the first candidate are optional, so values saved before them still decode.
const optional = <S extends Schema.Constraint>(schema: S) => Schema.optionalKey(schema)
const prefsSchema = Schema.Struct({
  visible: Schema.Boolean,
  // A centred widget (1.1.0) is stored as the end side with `centre: true`: versions before it read the end side.
  widgets: Schema.Array(Schema.Struct({ id: Schema.String, on: Schema.Boolean, side: Schema.Literals(["start", "end"]), centre: optional(Schema.Boolean) })),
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
  // Revision 2 (1.1.0): widget-specific settings moved into widget options, and size, spacing and ring weight became
  // percentages. The earlier fields above are still written, from the current choices, for earlier versions.
  revision: optional(Schema.Number),
  sizePct: optional(Schema.Number),
  spacingPct: optional(Schema.Number),
  ringWeightPct: optional(Schema.Number),
  // Revision 3: every item in order, placed dividers and spacers included. Earlier versions ignore it and read
  // `widgets`, which holds the widgets alone.
  layout: optional(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        on: Schema.Boolean,
        side: Schema.Literals(["start", "centre", "end"]),
        width: optional(Schema.Number),
        flex: optional(Schema.Boolean),
      }),
    ),
  ),
  // Revision 4: the typeface chosen (a custom one is written to `typeface` as the host's, which earlier versions know)
  // and the custom font's names.
  face: optional(Schema.Literals(["host", "mono", "custom"])),
  font: optional(Schema.String),
  // Revision 5: Density (where Spacing was) and the gap between items; the defaults for every widget and the options
  // enforced for every widget.
  densityPct: optional(Schema.Number),
  gapPx: optional(Schema.Number),
  widgetDefaults: optional(Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number, Schema.Boolean]))),
  widgetEnforced: optional(Schema.Array(Schema.String)),
  // Revision 6: Developer mode (settings show technical detail).
  developer: optional(Schema.Boolean),
  // The detail views' own options, their defaults and the options locked for every view.
  detailOptions: optional(Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number, Schema.Boolean])))),
  detailDefaults: optional(Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number, Schema.Boolean]))),
  detailEnforced: optional(Schema.Array(Schema.String)),
})

export default Plugin.define({
  i18n,
  stores: {
    prefs: Store.global(prefsSchema, stored(DEFAULT_PREFS) as typeof prefsSchema.Type),
    // 0.1.x kept readings here; its contents go to the server part once, and it then stays empty.
    usage: Store.global(Schema.Array(Schema.Unknown), [] as readonly unknown[]),
  },
  setup(ctx) {
    const store = ctx.stores.prefs
    const prefs = (): Prefs => normalise(store.value as Parameters<typeof normalise>[0])
    const prefsStore: PrefsStore = {
      get value() {
        return prefs()
      },
      set: next => store.set(stored(next) as typeof prefsSchema.Type),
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
    // A bar at every placement the host has a slot for (the bottom only, in OpenCode 2.4.5: gui/placements.ts). Every
    // bar draws from the one status, so another bar would add no request of its own.
    for (const { placement, at } of HOST_PLACEMENTS)
      ctx.add(Slot, {
        at,
        render: () => <Bar ctx={ctx} status={status} prefs={() => prefsFor(prefs(), placement)} placement={placement} openSettings={openSettings} diag={diagnostics} contrib={contrib} previewing={previewing} />,
      })
    ctx.add(SettingsPage, (): SettingsPage => ({
      id: PAGE,
      title: ctx.t("title"),
      icon: "layout-bottom",
      entries: [
        { id: PAGE, title: ctx.t("title"), description: ctx.t("settings.description"), keywords: "status bar quota allowance usage context tokens branch footer" },
        { id: "visible", title: ctx.t("settings.visible"), keywords: "status bar hide show" },
        { id: "override-font", title: ctx.t("opt.font"), keywords: "status bar font type typeface monospace custom family overrides" },
        { id: "override-scale", title: ctx.t("opt.scale"), keywords: "status bar size scale text larger smaller overrides" },
        { id: "override-padding", title: ctx.t("opt.padding"), keywords: "status bar padding density compact spacing height overrides" },
        { id: "override-gap", title: ctx.t("layout.gap"), keywords: "status bar gap spacing between widgets overrides" },
        { id: "override-presentation", title: ctx.t("opt.presentation"), keywords: "status bar presentation compact detailed standard overrides lock" },
        { id: "override-gauge", title: ctx.t("opt.gauge"), keywords: "status bar gauge ring arc bar style overrides lock" },
        { id: "sources", title: ctx.t("settings.sources"), keywords: "status bar usage telemetry sources providers endpoint balance credits limits automatic retrieve" },
        { id: "sources-now", title: ctx.t("settings.sources.now"), keywords: "status bar usage refresh now read again" },
        { id: "developer", title: ctx.t("settings.developer"), keywords: "status bar developer mode diagnostics debug telemetry sources technical" },
        { id: "hide-unavailable", title: ctx.t("settings.hideUnavailable"), keywords: "status bar hide unavailable unknown" },
        { id: "widgets-add", title: ctx.t("settings.tab.widgets"), keywords: "status bar widgets layout arrangement add remove order reorder drag move side left centre center right divider separator line spacer space gap options context branch git allowance warning gauge ring arc needle presentation compact detailed label style padding" },
        { id: "detail-view", title: ctx.t("settings.tab.detail"), keywords: "status bar detail view popover graph chart history projection pace hover tooltip crosshair layout cards combined stacked compare width preview" },
        { id: "detail-override-width", title: ctx.t("opt.detail.width"), keywords: "status bar detail view width wide narrow popover overrides lock" },
        { id: "detail-override-font", title: ctx.t("settings.section.detailOverrides"), keywords: "status bar detail view font size padding spacing colour motion animation overrides lock" },
        { id: "scope", title: ctx.t("settings.scope"), keywords: "quota allowance provider" },
        { id: "stale", title: ctx.t("settings.stale"), keywords: "quota allowance stale age" },
        { id: "git-refresh", title: ctx.t("settings.gitRefresh"), keywords: "git refresh interval" },
        { id: "acp-refresh", title: ctx.t("settings.acpRefresh"), keywords: "antigravity refresh interval cooldown" },
        { id: "usage-refresh", title: ctx.t("settings.usageRefresh"), keywords: "opencode go usage refresh" },
        { id: "diag-status", title: ctx.t("diag.status"), keywords: "diagnostics resources timers listeners" },
      ],
      render: () => (
        <SettingsView
          ctx={ctx}
          prefs={prefsStore}
          status={status}
          diag={diagnostics}
          extra={contrib.extra(forget)}
          contrib={contrib}
          onPreview={setPreviewing}
          preview={() => <Bar ctx={ctx} status={status} prefs={prefs} openSettings={openSettings} diag={diagnostics} contrib={contrib} previewing={() => true} />}
        />
      ),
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
