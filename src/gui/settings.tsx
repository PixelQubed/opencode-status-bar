/**
 * The bar's settings, on its own Settings page built from the host's settings components, so it looks and searches
 * like the app's own pages. Every change applies at once; nothing needs a restart.
 */
import { For } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import { DEFAULT_PREFS, STALE_CHOICES, WARN_CHOICES, move, normalise, type Prefs, type Side, type WidgetPref } from "../core/prefs"
import type { Status } from "./status"

export const PAGE = "status-bar"

export interface PrefsStore {
  readonly value: Prefs
  set(next: Prefs): void
}

export function SettingsView(props: { ctx: Context; prefs: PrefsStore; status: Status }) {
  const { ctx } = props
  const t = (key: string, params?: Record<string, string | number>) => ctx.t(key, params)
  const p = () => normalise(props.prefs.value)
  const save = (patch: Partial<Prefs>) => props.prefs.set(normalise({ ...p(), ...patch }))
  const setWidget = (id: string, patch: Partial<WidgetPref>) => save({ widgets: p().widgets.map(w => (w.id === id ? { ...w, ...patch } : w)) })

  const captureNote = () =>
    props.status.link() === "unavailable" ? t("settings.capture.unavailable") : props.status.capture() ? t("settings.capture.on") : t("settings.capture.off")

  return (
    <ctx.ui.SettingsLayout
      title={t("title")}
      description={t("settings.description")}
      actions={
        <ctx.ui.Button size="small" variant="ghost" icon="reset" onClick={() => props.prefs.set(DEFAULT_PREFS)}>
          {t("settings.reset")}
        </ctx.ui.Button>
      }
    >
      <ctx.ui.SettingsSection title={t("settings.section.bar")}>
        <ctx.ui.SettingsRow id="visible" title={t("settings.visible")} description={t("settings.visible.description")}>
          <ctx.ui.Switch checked={p().visible} label={t("settings.visible")} hideLabel onChange={visible => save({ visible })} />
        </ctx.ui.SettingsRow>
        <ctx.ui.SettingsRow id="labels" title={t("settings.labels")} description={t("settings.labels.description")}>
          <ctx.ui.Switch checked={p().density === "detailed"} label={t("settings.labels")} hideLabel onChange={detailed => save({ density: detailed ? "detailed" : "compact" })} />
        </ctx.ui.SettingsRow>
      </ctx.ui.SettingsSection>

      <ctx.ui.SettingsSection title={t("settings.section.widgets")} footer={<span>{t("settings.widgets.footer")}</span>}>
        <For each={p().widgets}>
          {(w, index) => {
            const name = () => t(`widget.${w.id}`)
            return (
              <ctx.ui.SettingsRow id={`widget-${w.id}`} title={name()} description={t(`widget.${w.id}.description`)}>
                <div class="osb-order">
                  <ctx.ui.IconButton
                    icon="arrow-up"
                    size="small"
                    variant="ghost"
                    label={t("settings.up", { widget: name() })}
                    disabled={index() === 0}
                    onClick={() => save({ widgets: move(p().widgets, w.id, -1) })}
                  />
                  <ctx.ui.IconButton
                    icon="chevron-down"
                    size="small"
                    variant="ghost"
                    label={t("settings.down", { widget: name() })}
                    disabled={index() === p().widgets.length - 1}
                    onClick={() => save({ widgets: move(p().widgets, w.id, 1) })}
                  />
                  <ctx.ui.Select<Side>
                    label={t("settings.side", { widget: name() })}
                    value={w.side}
                    options={[
                      { value: "start", label: t("settings.side.start") },
                      { value: "end", label: t("settings.side.end") },
                    ]}
                    onChange={side => setWidget(w.id, { side })}
                  />
                  <ctx.ui.Switch checked={w.on} label={name()} hideLabel onChange={on => setWidget(w.id, { on })} />
                </div>
              </ctx.ui.SettingsRow>
            )
          }}
        </For>
      </ctx.ui.SettingsSection>

      <ctx.ui.SettingsSection title={t("settings.section.allowances")} footer={<span>{captureNote()}</span>}>
        <ctx.ui.SettingsRow id="scope" title={t("settings.scope")} description={t("settings.scope.description")}>
          <ctx.ui.Select<Prefs["allowanceScope"]>
            label={t("settings.scope")}
            value={p().allowanceScope}
            options={[
              { value: "active", label: t("settings.scope.active") },
              { value: "all", label: t("settings.scope.all") },
            ]}
            onChange={allowanceScope => save({ allowanceScope })}
          />
        </ctx.ui.SettingsRow>
        <ctx.ui.SettingsRow id="display" title={t("settings.display")} description={t("settings.display.description")}>
          <ctx.ui.Select<Prefs["allowanceDisplay"]>
            label={t("settings.display")}
            value={p().allowanceDisplay}
            options={[
              { value: "used", label: t("settings.display.used") },
              { value: "left", label: t("settings.display.left") },
            ]}
            onChange={allowanceDisplay => save({ allowanceDisplay })}
          />
        </ctx.ui.SettingsRow>
        <ctx.ui.SettingsRow id="warn" title={t("settings.warn")} description={t("settings.warn.description")}>
          <ctx.ui.Select
            label={t("settings.warn")}
            value={String(p().warnAt)}
            options={WARN_CHOICES.map(v => ({ value: String(v), label: `${v} %` }))}
            onChange={value => save({ warnAt: Number(value) })}
          />
        </ctx.ui.SettingsRow>
        <ctx.ui.SettingsRow id="stale" title={t("settings.stale")} description={t("settings.stale.description")}>
          <ctx.ui.Select
            label={t("settings.stale")}
            value={String(p().staleMinutes)}
            options={STALE_CHOICES.map(v => ({ value: String(v), label: v < 60 ? t("settings.minutes", { count: v }) : t("settings.hours", { count: v / 60 }) }))}
            onChange={value => save({ staleMinutes: Number(value) })}
          />
        </ctx.ui.SettingsRow>
      </ctx.ui.SettingsSection>
    </ctx.ui.SettingsLayout>
  )
}
