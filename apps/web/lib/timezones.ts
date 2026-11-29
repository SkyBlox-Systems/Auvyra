/**
 * Built on the server and passed down as a prop: Node and browsers ship different
 * time zone data, so building this list in both places would break hydration.
 */
export function timezoneOptions(...ensure: string[]): string[] {
  return Array.from(new Set(["UTC", ...ensure, ...Intl.supportedValuesOf("timeZone")]));
}
