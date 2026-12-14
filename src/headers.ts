/**
 * Request headers: `defaults`, then the caller's own on top. `HeadersInit` may be a plain object,
 * a Headers or a list of pairs; spreading the last two into an object loses them.
 */
export function withDefaults(defaults: Record<string, string>, given?: HeadersInit): Headers {
  const out = new Headers(defaults);
  new Headers(given).forEach((value, name) => out.set(name, value));
  return out;
}
