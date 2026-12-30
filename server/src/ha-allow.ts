// What a screen may ask Home Assistant through the relay: what the dashboard does and nothing else. The token of the
// server can restart the house or make other tokens, a screen on a wall must not.
const READS = new Set([
  "ping", "supported_features", "subscribe_entities", "unsubscribe_events", "weather/subscribe_forecast", "todo/item/list", "energy/get_prefs",
  "config/area_registry/list", "config/device_registry/list", "config/entity_registry/list_for_display",
  "history/history_during_period", "recorder/statistics_during_period",
]);
const SERVICES: Record<string, RegExp> = {
  light: /^(toggle|turn_on|turn_off)$/,
  switch: /^toggle$/,
  input_boolean: /^toggle$/,
  scene: /^turn_on$/,
  fan: /^(toggle|turn_on|turn_off|set_percentage|set_preset_mode)$/,
  climate: /^(set_hvac_mode|set_temperature)$/,
  vacuum: /^(start|return_to_base)$/,
  media_player: /^(media_play_pause|media_previous_track|media_next_track|volume_set|shuffle_set)$/,
  music_assistant: /^(search|play_media)$/,
  todo: /^(add_item|update_item)$/,
};

/** The message to pass on, written again so that both sides read the same thing, or null when it is refused. */
export function allowed(data: unknown, script?: string): { text: string } | { id: unknown } | null {
  if (typeof data !== "string") return null;
  let m: Record<string, unknown>;
  try { m = JSON.parse(data); } catch { return null; }
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const { type, domain, service } = m;
  const ok = type === "call_service"
    ? typeof domain === "string" && typeof service === "string" &&
      (domain === "script" ? !!script && service === script : Object.hasOwn(SERVICES, domain) && SERVICES[domain]!.test(service))
    : typeof type === "string" && READS.has(type);
  return ok ? { text: JSON.stringify(m) } : { id: m.id };
}
