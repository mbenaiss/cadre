// Guesses the config of the dashboard from what Home Assistant knows. A wrong guess is worse than a missing block:
// what is not certain is left out, and config.json has the last word.
import type { Json } from "./config.ts";

export interface State { entity_id: string; state: string; attributes: Json }
export interface Area { area_id: string; name: string }
export interface Device { id: string; area_id?: string | null; name?: string | null; name_by_user?: string | null }
export interface Entity {
  entity_id: string; area_id?: string | null; device_id?: string | null; platform?: string; config_entry_id?: string | null;
  entity_category?: string | null; disabled_by?: string | null; hidden_by?: string | null; name?: string | null; translation_key?: string | null;
}
export interface House { states: State[]; areas: Area[]; devices: Device[]; entities: Entity[] }

interface Item {
  id: string; domain: string; kind: string; state: string; attrs: Json; reg?: Entity; device?: Device; area?: string;
  name: string; text: string; up: boolean;
}

/** Lower case, no accent, words separated by spaces: names are compared in French and in English. */
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const words = (list: string) => new RegExp(`\\b(?:${list})\\b`);

const BEDROOM = words("chambres?|bedrooms?|nursery|dortoir|suite parentale|guest room|kids? room|master suite");
// Temperatures that are not the one of the air of the room.
const NOT_AIR = words("cpu|processor|processeur|chip|puce|board|disk|disque|nvme|ssd|gpu|batter(?:y|ie)|fridge|refrigerat(?:or|eur)|frigo|freezer|congel\\w*|" +
  "oven|four|kettle|bouilloire|water|eau|pool|piscine|aquarium|bed|nozzle|buse|flow|target|consigne|setpoint|outdoor|outside|exterieure?|dehors|" +
  "device|appareil|printer|imprimante|radiator|radiateur|boiler|chaudiere|dew point|point de rosee|feels like|ressentie?|soil|sol");
const EVERY_LIGHT = /\b(?:all (?:the )?lights?|every light|toutes? (?:les )?(?:lumieres?|lampes?)|tout(?:es)? eclairage)\b/;
const MAIN_LIGHT = words("plafonniers?|ceiling|suspension|lustre|main|principale?");
const CUPBOARD = words("fridge|refrigerat(?:or|eur)|frigo|freezer|congel\\w*|wash\\w*|lave \\w+|dishwasher|dryer|seche linge|oven|four|microwave|micro ondes|" +
  "cabinet|closet|wardrobe|armoire|placard|cupboard|drawer|tiroir|mailbox|boite aux lettres|boite a lettres|car|voiture|safe|coffre");
const OUTWARD = words("porte fenetre|baies?|patio|balcon|balcony|terrasse|terrace|jardin|garden|garage|entree|entrance|entry|front|back|exterieure?|outside");
const INNER_ROOM = words("chambres?|bedrooms?|bureau|office|salle de bains?|bathroom|wc|toilettes?|toilet|dressing");
const OPEN_AIR = words("jardin|garden|yard|cour|balcon|balcony|terrasse|terrace|patio|exterieure?|outdoors?|outside|dehors");
const DOOR = words("portes?|doors?|portail|gate");
const NOT_LEAK = words("rain|pluie|soil|sol|terre|plante?s?|pot");
const SHOPPING = words("achats?|courses|shopping|grocer(?:y|ies)|supermarche");
const REMINDERS = words("rappels?|reminders?|taches?|tasks?|to ?do|a faire");
const SCENE_ICONS: [RegExp, string][] = [
  [words("nuit|night|dormir|sleep|coucher|bedtime"), "moon"], [words("sors|sortie|depart|partir|leave|leaving|away|absent|goodbye"), "door"],
  [words("maison|home|arrivee?|retour|welcome"), "home"], [words("film|movie|cinema|tv|tele"), "film"],
  [words("diner|dinner|repas|meal|cuisine|cooking"), "utensils"], [words("matin|morning|reveil|wake|lever"), "sunrise"],
  [words("musique|music|fete|party"), "music"],
];
// Told apart from each other, and readable on the light and the dark theme.
export const PALETTE = ["#D9382C", "#2F6FED", "#16875A", "#8E4EC6", "#C26A00", "#0B87A0", "#C93A82", "#6F7580", "#7D7A12", "#A65A3A", "#5B63D6", "#4C8A1D"];
const MAX_SCENES = 8;

export function discover({ states, areas, devices, entities }: House): Json {
  const registry = new Map(entities.map((e) => [e.entity_id, e])), device = new Map(devices.map((d) => [d.id, d]));
  const areaName = new Map(areas.map((a) => [a.area_id, a.name]));
  const all: Item[] = states.map((s) => {
    const reg = registry.get(s.entity_id), dev = reg?.device_id ? device.get(reg.device_id) : undefined;
    const attrs = s.attributes ?? {}, name = String(attrs.friendly_name || reg?.name || s.entity_id.split(".")[1]).trim();
    return {
      id: s.entity_id, domain: s.entity_id.split(".")[0]!, kind: String(attrs.device_class ?? ""), state: s.state, attrs, reg, device: dev,
      area: reg?.area_id || dev?.area_id || undefined, name, text: `${fold(name)} ${fold(s.entity_id.split(".")[1]!)}`,
      up: s.state !== "unavailable" && s.state !== "unknown",
    };
  }).filter((i) => !i.reg?.disabled_by && !i.reg?.hidden_by && !i.reg?.entity_category)
    // Home Assistant lists its entities in the order they started, which changes at every restart.
    .sort((a, b) => a.id.localeCompare(b.id));
  const of = (domain: string, kind?: string) => all.filter((i) => i.domain === domain && (kind === undefined || i.kind === kind));
  const usable = (list: Item[]) => { const up = list.filter((i) => i.up); return up.length ? up : list; };
  const areaOf = new Map(all.map((i) => [i.id, i.area]));

  // ---------------------------------------------------------------- lights
  const members = (i: Item): string[] => (Array.isArray(i.attrs.entity_id) ? i.attrs.entity_id : []);
  const isGroup = (i: Item) => members(i).length > 0 || i.reg?.platform === "group" || i.attrs.is_hue_group === true;
  const lights = of("light"), everyLight = usable(lights.filter((i) => isGroup(i) && EVERY_LIGHT.test(i.text)))[0];
  const areaLight = (area: Area): Item | undefined => {
    const name = fold(area.name);
    // A group made by hand is often in no area: its members tell which one it lights.
    const here = lights.filter((i) => !EVERY_LIGHT.test(i.text) && (i.area === area.area_id ||
      (!i.area && members(i).length > 0 && members(i).every((m) => (areaOf.get(m) ?? registry.get(m)?.area_id) === area.area_id))));
    const score = (i: Item) => (i.up ? 8 : 0) + (isGroup(i) ? 4 : 0) + (MAIN_LIGHT.test(i.text) ? 2 : 0) + (fold(i.name).includes(name) ? 1 : 0);
    return here.sort((a, b) => score(b) - score(a))[0];
  };

  // ---------------------------------------------------------------- rooms
  const AIR = { temp: "temperature", hum: "humidity", co2: "carbon_dioxide", pm: "pm25" } as const;
  const rooms = areas.flatMap((area) => {
    const here = Object.fromEntries(Object.entries(AIR).map(([key, kind]) =>
      [key, of("sensor", kind).filter((i) => i.area === area.area_id && !NOT_AIR.test(i.text))])) as Record<keyof typeof AIR, Item[]>;
    // One monitor that measures everything beats a lone probe, and its values belong together.
    const measures = (i: Item) => (i.reg?.device_id ? Object.values(here).filter((l) => l.some((o) => o.reg?.device_id === i.reg!.device_id && o.up)).length : 0);
    const best = (list: Item[]) => [...list].sort((a, b) => +b.up - +a.up || measures(b) - measures(a))[0];
    if (!here.temp.length || OPEN_AIR.test(fold(area.name))) return [];
    const light = areaLight(area);
    return [{
      name: area.name, areas: [area.area_id],
      ...Object.fromEntries(Object.entries(here).flatMap(([key, list]) => (list.length ? [[key, best(list)!.id]] : []))),
      ...(light ? { light: light.id } : {}), ...(BEDROOM.test(fold(area.name)) ? { bedroom: true } : {}),
    }];
  });

  // ---------------------------------------------------------------- names
  /** The name someone gave, else the area for a sensor that is alone there, else the device: « Water leak » says nothing. */
  const named = (list: Item[], byArea = false) => {
    const alone = (value: string | null | undefined, get: (i: Item) => string | null | undefined) => !!value && list.filter((i) => get(i) === value).length === 1;
    const inArea = (i: Item) => i.area && areaName.get(i.area), onDevice = (i: Item) => i.device?.name_by_user || i.device?.name;
    return list.map((i) => ({
      id: i.id,
      name: i.reg?.name ? i.name : byArea && alone(inArea(i), inArea) ? inArea(i)! : alone(onDevice(i), onDevice) ? onDevice(i)! : i.name,
    }));
  };
  const plain = (list: Item[]) => list.map((i) => ({ id: i.id, name: i.name }));

  // ---------------------------------------------------------------- weather
  const weather = usable(of("weather")).sort((a, b) => +(b.reg?.platform === "meteo_france") - +(a.reg?.platform === "meteo_france"))[0];
  // Météo-France is the one integration whose sensors are known by name.
  const forecast = (suffix: string) => (weather?.reg?.platform === "meteo_france"
    ? all.find((i) => i.domain === "sensor" && i.reg?.platform === "meteo_france" && i.reg.config_entry_id === weather.reg!.config_entry_id && i.id.endsWith(suffix))?.id : undefined);
  const place = weather?.name.replace(/^(?:forecast|weather|météo)(?:\s+|$)/i, "");

  // ---------------------------------------------------------------- doors and alarms
  const contacts = of("binary_sensor").filter((i) => {
    if (!["door", "garage_door", "opening", "window"].includes(i.kind) || CUPBOARD.test(i.text)) return false;
    if (OUTWARD.test(i.text)) return i.kind !== "window" || DOOR.test(i.text) || /\b(?:baies?|patio)\b/.test(i.text);
    // The door of a bedroom can stay open: it is not something to check before leaving.
    return !INNER_ROOM.test(i.text) && (i.kind === "door" || i.kind === "garage_door" || (i.kind === "opening" && DOOR.test(i.text)));
  });

  // ---------------------------------------------------------------- scenes, music, lists
  // A scene that never ran is « unknown », and works.
  let scenes = of("scene").filter((i) => i.state !== "unavailable");
  // Hue brings a dozen scenes per room; the ones made in Home Assistant are the ones of the house.
  if (scenes.length > MAX_SCENES) {
    const own = scenes.filter((i) => !i.reg?.platform || i.reg.platform === "homeassistant");
    scenes = (own.length ? own : scenes).slice(0, MAX_SCENES);
  }
  const speakers = Map.groupBy(of("media_player").filter((i) => i.reg?.platform === "music_assistant" && i.reg.config_entry_id), (i) => i.reg!.config_entry_id!);
  const music = [...speakers].sort((a, b) => b[1].length - a[1].length)[0];
  const todos = of("todo"), shopping = todos.find((i) => i.reg?.platform === "shopping_list" || SHOPPING.test(i.text));
  const others = todos.filter((i) => i !== shopping), reminders = others.find((i) => REMINDERS.test(i.text)) ?? (others.length === 1 ? others[0] : undefined);
  const speech = of("stt");
  const backup = all.find((i) => i.reg?.platform === "backup" && i.reg.translation_key === "last_successful_automatic_backup" && i.up);

  return tidy({
    rooms,
    calendars: of("calendar").map((i, n) => ({ id: i.id, name: i.name, color: PALETTE[n % PALETTE.length] })),
    weather: weather && {
      entity: weather.id, place, nextRain: forecast("_next_rain"), alert: forecast("_weather_alert"), uv: forecast("_uv"), rainChance: forecast("_rain_chance"),
      dailyRain: forecast("_daily_precipitation"), clouds: forecast("_cloud_cover"),
    },
    scenes: scenes.map((i) => ({ id: i.id, name: i.name, icon: SCENE_ICONS.find(([re]) => re.test(i.text))?.[1] ?? "bulb" })),
    lights: areas.flatMap((area) => { const l = areaLight(area); return l ? [{ id: l.id, name: area.name }] : []; }),
    allLights: everyLight?.id,
    doors: named(contacts),
    leaks: named(of("binary_sensor", "moisture").filter((i) => !NOT_LEAK.test(i.text)), true),
    smoke: named(of("binary_sensor", "smoke"), true),
    // The zones of a camera use the same class: they would wake the screen for a cat in the garden.
    presence: of("binary_sensor", "occupancy").filter((i) => i.reg?.platform !== "frigate").map((i) => i.id),
    health: { backup: backup?.id },
    vacuum: usable(of("vacuum"))[0]?.id,
    todo: { reminders: reminders?.id, shopping: shopping?.id },
    music: music && { configEntry: music[0], players: plain(music[1]) },
    voice: { stt: speech.length === 1 ? speech[0]!.id : undefined },
  });
}

/** Without empty values: a missing key is how the dashboard knows that there is nothing to show. */
function tidy(config: Json): Json {
  const out: Json = {};
  for (const [key, v] of Object.entries(config)) {
    if (v == null || v === "") continue;
    const kept = Array.isArray(v) || typeof v !== "object" ? v : tidy(v);
    if (typeof kept !== "object" || Object.keys(kept).length) out[key] = kept;
  }
  return out;
}
