import { parseState, type TelemetryState } from "../core/telemetry"

// One subscription per active location. Never ask the owner to refresh a provider.
export function observe(
  read: (signal: AbortSignal) => Promise<unknown>,
  listen: (invalidate: (revision?: number) => void) => () => void,
  accept: (state?: TelemetryState) => void,
) {
  const lifetime = new AbortController()
  let busy = false
  let dirty = false
  let revision: number | undefined

  function invalidate(next?: number) {
    if (lifetime.signal.aborted || (next !== undefined && next === revision)) return
    if (busy) {
      dirty = true
      return
    }
    busy = true
    void load()
  }

  async function load() {
    let state: TelemetryState | undefined
    try {
      state = parseState(await read(AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)])))
    } catch {
      // An attached server may not have this plugin. Session widgets still work.
    }
    busy = false
    if (lifetime.signal.aborted) return
    if (dirty) {
      dirty = false
      invalidate()
      return
    }
    revision = state?.revision
    // Older services cannot attest which principal supplied the readings.
    accept(state && !state.nativeGeneration ? {
      ...state, providers: state.providers.map(p => ({ ...p, account: { ...p.account, unverified: true } })),
    } : state)
  }

  const stop = listen(invalidate)
  invalidate()
  return {
    retry: () => { if (!busy) invalidate() },
    dispose() { lifetime.abort(); stop() },
  }
}
