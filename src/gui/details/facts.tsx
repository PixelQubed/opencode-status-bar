/** Short lists of facts, all from data the window already holds; and a widget another plugin contributes. */
import { ErrorBoundary, For, Match, Show, Switch } from "solid-js"
import { cleanDetail } from "../../core/contrib"
import { dateFormat, usd } from "../../core/format"
import { total } from "../../core/session-stats"
import { Row } from "../parts"
import type { Detail, DetailScope } from "./scope"

export function createFactViews(scope: DetailScope) {
  const { env, n } = scope
  const { ctx, status, t, locale } = env
  const { contrib } = scope

  const stamp = (at: number) => dateFormat(locale(), { dateStyle: "medium", timeStyle: "short" }).format(at)
  const factDetail = (id: string): Detail => ({
    label: t(`widget.${id}`),
    body: () => (
      <>
        <dl class="osb-dl">
          <Switch>
            <Match when={id === "cost"}>
              <Show when={status.tokens()}>
                {k => (
                  <>
                    <Row k={t("tokens.cost")}>
                      <b>{usd(k().cost, locale())}</b>
                    </Row>
                    <Row k={t("tokens.total")}>{n(total(k().tokens))}</Row>
                    <Row k={t("detail.sessions")}>{k().count}</Row>
                  </>
                )}
              </Show>
            </Match>
            <Match when={id === "directory"}>
              <Row k={t("detail.directory")}>{status.directory() ?? t("na")}</Row>
              <Show when={status.vcs()}>{v => <Row k={t("branch.current")}>{v().branch.current ?? t("branch.detached")}</Row>}</Show>
              <Show when={status.worktree()}>
                <Row k={t("detail.worktree")}>{t("detail.yes")}</Row>
              </Show>
            </Match>
            <Match when={id === "title"}>
              <Row k={t("widget.title")}>{status.facts()?.title ?? t("na")}</Row>
              <Show when={status.activity()?.agent}>{a => <Row k={t("detail.agent")}>{a()}</Row>}</Show>
            </Match>
            <Match when={id === "duration"}>
              <Show when={status.facts()}>
                {f => (
                  <>
                    <Row k={t("detail.started")}>{stamp(f().created)}</Row>
                    <Row k={t("detail.updated")}>{stamp(f().updated)}</Row>
                    <Show when={f().busy !== undefined && status.activity()?.state === "running"}>
                      <Row k={t("detail.busySince")}>{stamp(f().busy!)}</Row>
                    </Show>
                  </>
                )}
              </Show>
            </Match>
            <Match when={id === "clock"}>
              <Row k={t("detail.now")}>{dateFormat(locale(), { dateStyle: "full", timeStyle: "medium" }).format(status.now())}</Row>
              <Row k={t("detail.zone")}>{Intl.DateTimeFormat().resolvedOptions().timeZone}</Row>
            </Match>
            <Match when={id === "mcp"}>
              <Show when={status.mcp()} fallback={<Row k={t("server.mcp")}>{t("server.mcp.none")}</Row>}>
                {m => (
                  <>
                    <Row k={t("server.mcp")}>{t("server.mcp.count", { connected: m().connected, total: m().total })}</Row>
                    <For each={m().failed}>{f => <Row k={f.name}>{t("server.mcp.failed")}</Row>}</For>
                    <For each={m().needsAuth}>{name => <Row k={name}>{t("server.mcp.auth")}</Row>}</For>
                  </>
                )}
              </Show>
            </Match>
            <Match when={id === "requests"}>
              <Row k={t("requests.waiting.label")}>{status.activity()?.waiting ?? 0}</Row>
              <Row k={t("requests.queued.label")}>{status.activity()?.queued ?? 0}</Row>
            </Match>
          </Switch>
        </dl>
      </>
    ),
  })

  // ---- A widget another plugin contributes: a title, rows, a note and up to three actions, all as data.
  const contributedDetail = (id: string): Detail => ({
    label: contrib.registry.get(id)?.label ?? id,
    body: () => (
      <ErrorBoundary
        fallback={error => {
          contrib.registry.fail(id, error)
          return <p class="osb-note">{t("contrib.error")}</p>
        }}
      >
        {(() => {
          const entry = () => (contrib.version(), contrib.registry.get(id))
          const model = () => (status.now(), cleanDetail(contrib.registry.call<unknown>(id, w => w.detail?.(), undefined)))
          return (
            <>
              <h2>{model()?.title || entry()?.label || id}</h2>
              <Show when={model()?.rows?.length} fallback={<Show when={!model()?.note}><p class="osb-note">{t("contrib.nodetail")}</p></Show>}>
                <dl class="osb-dl">
                  <For each={model()!.rows}>{r => <Row k={r.label}>{r.value}</Row>}</For>
                </dl>
              </Show>
              <Show when={model()?.note}>
                <p class="osb-note">{model()!.note}</p>
              </Show>
              <p class="osb-meta">{t("contrib.from", { owner: entry()?.owner ?? "" })}</p>
              <div class="osb-actions">
                <For each={model()?.actions ?? []}>
                  {a => (
                    <ctx.ui.Button size="small" variant="ghost" onClick={() => contrib.registry.call(id, () => a.run(), undefined)}>
                      {a.label}
                    </ctx.ui.Button>
                  )}
                </For>
              </div>
            </>
          )
        })()}
      </ErrorBoundary>
    ),
  })

  return { factDetail, contributedDetail }
}
