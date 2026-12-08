/**
 * A percentage on a slider, for settings that are a matter of degree (size, spacing, ring weight, warning levels). The
 * host has no slider of its own, so this is a native range input in the host's colours: it works with the keyboard
 * (arrows, Page Up and Down, Home and End) and reads its value to screen readers. Each change applies at once.
 */
import type { Range } from "../core/prefs"

export function Slider(props: { label: string; value: number; range: Range; onChange: (value: number) => void; disabled?: boolean; format?: (value: number) => string }) {
  const text = () => (props.format ? props.format(props.value) : `${props.value} %`)
  return (
    <div class="osb-slider" data-disabled={props.disabled ? "" : undefined}>
      <input
        type="range"
        min={props.range.min}
        max={props.range.max}
        step={props.range.step}
        value={props.value}
        disabled={props.disabled}
        aria-label={props.label}
        aria-valuetext={text()}
        onInput={event => {
          const value = Number((event.currentTarget as HTMLInputElement).value)
          if (Number.isFinite(value) && value !== props.value) props.onChange(value)
        }}
      />
      <output aria-hidden="true">{text()}</output>
    </div>
  )
}
