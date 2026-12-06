/**
 * The host checks every RPC answer as a JSON value, and JSON has no `undefined`: a property that is merely absent in
 * our own types (a window with no reset time, a provider with no throttle) would make the whole answer invalid and the
 * call fail with HTTP 500. A round trip through JSON drops those properties.
 */
export const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>
