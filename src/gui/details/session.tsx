/** The session's detail views: what is running, the model, the context window and the tokens used. */
import { For, Show } from "solid-js"
import { age, pct, usd } from "../../core/format"
import { Row } from "../parts"
import type { Detail, DetailScope } from "./scope"

export function createSessionViews(scope: DetailScope) {
  const { env, look, n } = scope
  const { ctx, status, t, tn, locale } = env
  const { TokenRows, ShareBar } = scope.parts

  // ---- Activity
  const activityDetail = (): Detail => ({
    label: t("widget.sessions"),
    body: () => (
      <Show when={status.sessions()}>
        {s => (
          <>
            <Show when={status.activity()}>
              {a => (
                <>
                  <h2>{t(`activity.state.${a().state}`)}</h2>
                  <dl class="osb-dl">
                    <Show when={a().agent}>
                      <Row k={t("activity.agent")}>{a().agent}</Row>
                    </Show>
                    <Show when={a().waiting > 0}>
                      <Row k={t("activity.waiting")}>{a().waiting}</Row>
                    </Show>
                    <Show when={a().queued > 0}>
                      <Row k={t("activity.queued")}>{a().queued}</Row>
                    </Show>
                    <Row k={t("sessions.running")}>{s().sessions}</Row>
                    <Row k={t("sessions.subagents")}>{s().subagents}</Row>
                  </dl>
                </>
              )}
            </Show>
            <Show when={s().items.length > 0} fallback={<p class="osb-note">{t("sessions.idle")}</p>}>
              <h3>{t("sessions.running")}</h3>
              <ul class="osb-list">
                <For each={s().items.slice(0, 8)}>
                  {item => (
                    <li data-child={item.parentID ? "" : undefined}>
                      <ctx.ui.Icon name={item.parentID ? "fork" : "speech-bubble"} size="small" />
                      <span>{item.title || t("sessions.untitled")}</span>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={s().items.length > 8}>
                <p class="osb-note">{t("sessions.more", { count: s().items.length - 8 })}</p>
              </Show>
            </Show>
            <Show when={s().background.length > 0}>
              <h3>{t("sessions.background")}</h3>
              <ul class="osb-list">
                <For each={s().background.slice(0, 8)}>
                  {task => (
                    <li>
                      <ctx.ui.Icon name={task.type === "subagent" ? "fork" : "terminal"} size="small" />
                      <span>{task.agent ? `${task.agent}: ${task.label}` : task.label}</span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </>
        )}
      </Show>
    ),
  })

  // ---- Model, context, tokens
  const modelDetail = (): Detail => ({
    label: t("widget.model"),
    body: () => (
      <Show when={status.model()} fallback={<p class="osb-note">{t("model.none")}</p>}>
        {m => {
          const differs = () => m().observed && m().selected && (m().selected!.id !== m().id || m().selected!.variant !== m().observedVariant)
          return (
            <>
              <h2>{m().name}</h2>
              <dl class="osb-dl">
                <Row k={t("model.provider")}>{m().provider}</Row>
                <Show when={m().observed}>
                  <Row k={`${t("model.observed")} · ${t("model.variant")}`}>{m().observedVariant ?? t("model.variant.default")}</Row>
                  <Row k={t("model.reasoning")}>{n(m().reasoning)}</Row>
                </Show>
                <Show when={m().selected}>
                  {sel => (
                    <Row k={t("model.selected")}>
                      {sel().id}
                      {sel().variant ? ` · ${sel().variant}` : ""}
                    </Row>
                  )}
                </Show>
                <Show when={m().limit}>
                  {l => (
                    <>
                      <Row k={t("model.limit")}>{n(l().context)}</Row>
                      <Row k={t("model.output")}>{n(l().output)}</Row>
                    </>
                  )}
                </Show>
              </dl>
              <Show when={differs()}>
                <p class="osb-note">{t("model.differs")}</p>
              </Show>
              </>
          )
        }}
      </Show>
    ),
  })

  const contextDetail = (): Detail => ({
    label: t("widget.context"),
    body: () => (
      <Show when={status.context()} fallback={<p class="osb-note">{t("context.none")}</p>}>
        {c => (
          <>
            <h2>
              {t("widget.context")}
              {c().percent !== undefined ? ` · ${pct(c().percent!, locale())}` : ""}
            </h2>
            <Show when={c().percent !== undefined && look.dopt("context", "graph") !== "none"}>
              <div class="osb-win" data-tone={c().percent! >= 95 ? "danger" : c().percent! >= Number(env.opt("context", "warnAt")) ? "warning" : "success"}>
                <ShareBar id="context" value={c().percent!} />
              </div>
            </Show>
            <dl class="osb-dl">
              <Row k={t("context.used")}>{n(c().used)}</Row>
              <Show when={c().limit} fallback={<Row k={t("context.limit")}>{t("na")}</Row>}>
                <Row k={t("context.limit")}>{n(c().limit!)}</Row>
                <Row k={t("context.free")}>{n(Math.max(0, c().limit! - c().used))}</Row>
              </Show>
              <Show when={look.on("context", "compactions") && status.compaction()}>
                {k => (
                  <Row k={t("context.compactions")}>
                    {k().running
                      ? t("context.compacting")
                      : k().count === 0
                        ? t("context.compactions.none")
                        : `${tn("context.compactions.count", k().count)}${k().lastAt !== undefined ? ` · ${t(k().lastReason === "manual" ? "context.compactions.manual" : "context.compactions.auto", { age: age(status.now() - k().lastAt!) })}` : ""}`}
                  </Row>
                )}
              </Show>
            </dl>
            <Show when={look.on("context", "tokens")}>
              <h3>{t("tokens.last")}</h3>
              <TokenRows tokens={c().tokens} />
            </Show>
            <p class="osb-note">{c().limit ? t("context.note") : t("context.unknown")}</p>
          </>
        )}
      </Show>
    ),
  })

  const tokensDetail = (): Detail => ({
    label: t("widget.tokens"),
    body: () => (
      <Show when={status.tokens()}>
        {k => (
          <>
            <h2>{k().count > 1 ? t("tokens.tree.other", { count: k().count - 1 }) : t("tokens.tree.one")}</h2>
            <TokenRows tokens={k().tokens} id="tokens" />
            <Show when={k().cost > 0 && look.on("tokens", "cost")}>
              <dl class="osb-dl" style={{ "margin-top": "4px" }}>
                <Row k={t("tokens.cost")}>{usd(k().cost, locale())}</Row>
              </dl>
            </Show>
            <p class="osb-note">{t("tokens.note")}</p>
          </>
        )}
      </Show>
    ),
  })

  return { activityDetail, modelDetail, contextDetail, tokensDetail }
}
