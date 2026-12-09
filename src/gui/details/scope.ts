/**
 * What every detail view is built from: the plugin's environment, the views' look from their options, and the parts
 * several views share. details.tsx builds one scope for the views it creates; each view module reads from it.
 */
import type { JSX } from "solid-js"
import { whole } from "../../core/format"
import type { Contributions } from "../contrib"
import { createDetailLook, type DetailLook } from "../detail-look"
import type { Env } from "../env"
import { createDetailParts, type DetailParts } from "./parts"

export interface DetailActions {
  /** Closes the open detail view. */
  close(refocus: boolean): void
  openSettings(): void
}

export interface Detail {
  readonly label: string
  readonly body: () => JSX.Element
}

export interface DetailOptions {
  /** True while the views show demonstration figures (the Detail View settings' preview): no history is theirs. */
  readonly demo?: () => boolean
}

export interface DetailScope {
  readonly env: Env
  readonly look: DetailLook
  readonly contrib: Contributions
  /** A whole number in the user's locale. */
  readonly n: (value: number) => string
  /** True while the views show demonstration figures (the Detail View settings' preview). */
  readonly demo: () => boolean
  readonly parts: DetailParts
}

export function createDetailScope(env: Env, contrib: Contributions, options: DetailOptions): DetailScope {
  const base = { env, look: createDetailLook(env), contrib, n: (value: number) => whole(value, env.locale()), demo: () => options.demo?.() === true }
  return { ...base, parts: createDetailParts(base) }
}
