/**
 * Motion is decoration only: it never delays a value, never moves the application layout (the bar keeps its height),
 * and is off when the system or the host asks for reduced motion.
 */
export const LEAVE_MS = 160
export const CLOSE_MS = 120

export function reducedMotion(): boolean {
  if (typeof window === "undefined") return true
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true || document.documentElement.dataset.motion === "reduce"
  } catch {
    return true
  }
}

/** Restarts a CSS animation tied to an attribute, without waiting for anything. */
export function flash(el: HTMLElement | undefined, attribute: string) {
  if (!el || reducedMotion()) return
  el.removeAttribute(attribute)
  void el.offsetWidth
  el.setAttribute(attribute, "")
}
