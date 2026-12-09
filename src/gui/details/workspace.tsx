/** The server and Git detail views. */
import { For, Show } from "solid-js"
import { age, middle } from "../../core/format"
import { Row } from "../parts"
import type { Detail, DetailScope } from "./scope"

export function createWorkspaceViews(scope: DetailScope) {
  const { env, look, n } = scope
  const { ctx, status, t, tn } = env
  const { Refresh } = scope.parts

  // ---- Server and runtime health
  const serverDetail = (): Detail => ({
    label: t("widget.server"),
    body: () => (
      <Show when={status.connection()} fallback={<p class="osb-note">{t("server.none")}</p>}>
        {c => (
          <>
            <h2>{c().name}</h2>
            <dl class="osb-dl">
              <Row k={t("server.state")}>{t(!c().connected ? "server.disconnected" : !c().compatible ? "server.incompatible" : "server.connected")}</Row>
              <Row k={t("server.kind")}>{c().builtin ? t("server.builtin") : t(c().local ? "server.local" : "server.remote")}</Row>
              <Row k={t("server.url")}>
                <span class="osb-mono">{c().url}</span>
              </Row>
              <Show when={status.mcp()}>
                {m => (
                  <Row k={t("server.mcp")}>
                    {m().total === 0 ? t("server.mcp.none") : t("server.mcp.count", { connected: m().connected, total: m().total })}
                  </Row>
                )}
              </Show>
            </dl>
            <Show when={status.mcp()}>
              {m => (
                <>
                  <Show when={m().failed.length > 0}>
                    <h3>{t("server.mcp.failed")}</h3>
                    <ul class="osb-list">
                      <For each={m().failed.slice(0, 5)}>
                        {f => (
                          <li data-tone="danger">
                            <ctx.ui.Icon name="circle-exclamation" size="small" />
                            <span title={f.error}>{f.error ? `${f.name}: ${middle(f.error, 60)}` : f.name}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                  <Show when={m().needsAuth.length > 0}>
                    <h3>{t("server.mcp.auth")}</h3>
                    <ul class="osb-list">
                      <For each={m().needsAuth.slice(0, 5)}>
                        {name => (
                          <li data-tone="warning">
                            <ctx.ui.Icon name="key" size="small" />
                            <span>{name}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </>
              )}
            </Show>
            <p class="osb-note">{t("server.note")}</p>
          </>
        )}
      </Show>
    ),
  })

  // ---- Git
  const branchDetail = (): Detail => ({
    label: t("widget.branch"),
    body: () => (
      <Show when={status.vcs()} fallback={<p class="osb-note">{t("branch.none")}</p>}>
        {v => (
          <>
            <div class="osb-head">
              <h2 class="osb-mono">{v().branch.current ?? t("branch.detached")}</h2>
              <Show when={env.flag("branch", "status") || env.flag("branch", "sync")}>
                <Refresh label={t("branch.refresh")} note={t("branch.refresh.note")} run={() => status.refreshGit()} />
              </Show>
            </div>
            <dl class="osb-dl">
              <Show when={v().branch.default}>
                <Row k={t("branch.default")}>
                  <span class="osb-mono">{v().branch.default}</span>
                </Row>
              </Show>
              <Row k={t("branch.workspace")}>{t(status.worktree() ? "branch.worktree" : "branch.root")}</Row>
              <Row k={t("branch.directory")}>
                <span class="osb-mono" title={status.directory()}>
                  {middle(status.directory() ?? "", 44)}
                </span>
              </Row>
              <Show when={look.on("branch", "sync")}>
              <Row k={t("branch.sync")}>
                <Show
                  when={env.flag("branch", "sync")}
                  fallback={<span class="osb-faint">{t("branch.sync.off")}</span>}
                >
                  <Show
                    when={status.sync()}
                    fallback={<span class="osb-faint">{status.syncProblem() === "no-upstream" ? t("branch.sync.none") : t("branch.sync.unavailable")}</span>}
                  >
                    {s => (
                      <span title={t("branch.sync.note")}>
                        {s().ahead === 0 && s().behind === 0 ? t("branch.sync.even", { upstream: s().upstream ?? "" }) : t("branch.sync.value", { ahead: s().ahead, behind: s().behind, upstream: s().upstream ?? "" })}
                      </span>
                    )}
                  </Show>
                </Show>
              </Row>
              </Show>
            </dl>
            <Show when={env.flag("branch", "status")}>
              <h3>{t("branch.tree")}</h3>
              <Show when={status.tree()} fallback={<p class="osb-note">{t("branch.tree.reading")}</p>}>
                {tree => (
                  <Show when={tree().files > 0} fallback={<p class="osb-ok">{t("branch.tree.clean")}</p>}>
                    <dl class="osb-dl">
                      <Row k={t("branch.tree.changed")}>{tn("branch.tree.files", tree().files)}</Row>
                      <Show when={look.on("branch", "lines")}>
                        <Row k={t("branch.tree.lines")}>
                          <span class="osb-add">+{n(tree().additions)}</span> <span class="osb-del">−{n(tree().deletions)}</span>
                        </Row>
                      </Show>
                      <Row k={t("branch.tree.kinds")}>{t("branch.tree.kinds.value", { modified: tree().modified, added: tree().added, deleted: tree().deleted })}</Row>
                    </dl>
                    <Show when={look.on("branch", "files")}>
                      <ul class="osb-list osb-files">
                        <For each={tree().top.slice(0, look.num("branch", "fileCount", 8))}>
                          {f => (
                            <li>
                              <span class="osb-mono" data-kind={f.status} title={f.file}>
                                {middle(f.file, 34)}
                              </span>
                              <Show when={look.on("branch", "lines")}>
                                <span class="osb-mono">
                                  <span class="osb-add">+{f.additions}</span> <span class="osb-del">−{f.deletions}</span>
                                </span>
                              </Show>
                            </li>
                          )}
                        </For>
                      </ul>
                      <Show when={tree().files > Math.min(tree().top.length, look.num("branch", "fileCount", 8))}>
                        <p class="osb-note">{t("branch.tree.more", { count: tree().files - Math.min(tree().top.length, look.num("branch", "fileCount", 8)) })}</p>
                      </Show>
                    </Show>
                  </Show>
                )}
              </Show>
              <p class="osb-meta">{status.treeAt() !== undefined ? t("branch.tree.read", { age: age(status.now() - status.treeAt()!) }) : ""}</p>
            </Show>
          </>
        )}
      </Show>
    ),
  })

  return { serverDetail, branchDetail }
}
