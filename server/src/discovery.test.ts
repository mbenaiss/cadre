import { describe, expect, test } from "bun:test";
import { check } from "./config.ts";
import { type Entity, type House, PALETTE, discover } from "./discovery.ts";

type Row = [id: string, name: string, more?: Partial<Entity> & { state?: string; kind?: string; attrs?: Record<string, unknown> }];
const AREAS = { salon: "Salon", chambre: "Chambre", zoe: "Chambre de Zoe", cuisine: "Cuisine", couloir: "Couloir", jardin: "Jardin" };

function house(rows: Row[], devices: House["devices"] = [], areas: Record<string, string> = AREAS): House {
  return {
    areas: Object.entries(areas).map(([area_id, name]) => ({ area_id, name })), devices,
    states: rows.map(([entity_id, friendly_name, { state = "on", kind, attrs } = {}]) => ({ entity_id, state, attributes: { friendly_name, ...(kind ? { device_class: kind } : {}), ...attrs } })),
    // Without a platform, an entity comes from YAML: the registry does not know it.
    entities: rows.filter(([, , more]) => more?.platform).map(([entity_id, , { state, kind, attrs, ...entity } = {}]) => ({ entity_id, ...entity })),
  };
}
const matter = { platform: "matter" };

describe("rooms", () => {
  test("an area with the temperature of its air, and the best sensor of each kind", () => {
    const { rooms } = discover(house([
      ["sensor.prise_salon_temperature", "Prise salon Température", { ...matter, area_id: "salon", kind: "temperature", state: "31.2" }],
      ["sensor.air_salon_temperature", "Air salon Température", { ...matter, device_id: "air-salon", kind: "temperature", state: "21.4" }],
      ["sensor.air_salon_humidite", "Air salon Humidité", { ...matter, device_id: "air-salon", kind: "humidity", state: "46" }],
      ["sensor.air_salon_co2", "Air salon CO₂", { ...matter, device_id: "air-salon", kind: "carbon_dioxide", state: "712" }],
      ["sensor.air_salon_pm2_5", "Air salon PM2.5", { ...matter, device_id: "air-salon", kind: "pm25", state: "3" }],
      ["sensor.tv_salon_cpu", "TV Température du processeur", { ...matter, area_id: "salon", kind: "temperature", state: "58" }],
      ["sensor.box_salon", "Box", { ...matter, area_id: "salon", kind: "temperature", state: "44", entity_category: "diagnostic" }],
      ["sensor.frigo_temperature", "Frigo Température", { ...matter, area_id: "cuisine", kind: "temperature", state: "4" }],
      ["sensor.jardin_temperature", "Sonde Température", { ...matter, area_id: "jardin", kind: "temperature", state: "9" }],
    ], [{ id: "air-salon", area_id: "salon", name: "Air salon" }]));
    expect(rooms).toEqual([{
      name: "Salon", areas: ["salon"], temp: "sensor.air_salon_temperature", hum: "sensor.air_salon_humidite", co2: "sensor.air_salon_co2", pm: "sensor.air_salon_pm2_5",
    }]);
  });

  test("the area of an entity wins over the one of its device, and a working sensor over a silent one", () => {
    const { rooms } = discover(house([
      ["sensor.a_temperature", "Sonde A", { ...matter, device_id: "sonde", area_id: "chambre", kind: "temperature", state: "unavailable" }],
      ["sensor.b_temperature", "Sonde B", { ...matter, area_id: "chambre", kind: "temperature", state: "19.5" }],
      ["sensor.c_temperature", "Sonde C", { ...matter, area_id: "zoe", kind: "temperature", state: "unavailable" }],
      ["sensor.d_temperature", "Sonde D", { ...matter, area_id: "couloir", kind: "temperature", disabled_by: "user" }],
    ], [{ id: "sonde", area_id: "salon", name: "Sonde" }]));
    expect(rooms).toEqual([
      { name: "Chambre", areas: ["chambre"], temp: "sensor.b_temperature", bedroom: true },
      { name: "Chambre de Zoe", areas: ["zoe"], temp: "sensor.c_temperature", bedroom: true },
    ]);
  });

  test("knows a bedroom in both languages", () => {
    const names = { a: "Master bedroom", b: "Kids' room", c: "Chambre d’amis", d: "Living room", e: "Salle de bain" };
    const { rooms } = discover(house(Object.keys(names).map((area_id) => [`sensor.${area_id}`, "Air", { ...matter, area_id, kind: "temperature", state: "20" }]), [], names));
    expect(rooms.filter((r: any) => r.bedroom).map((r: any) => r.name)).toEqual(["Master bedroom", "Kids' room", "Chambre d’amis"]);
  });
});

test("lights: the group of the room, else its main one, and the group of the whole home apart", () => {
  const { rooms, lights, allLights } = discover(house([
    ["sensor.air_salon", "Air", { ...matter, area_id: "salon", kind: "temperature", state: "21" }],
    ["light.canape", "Canapé", { platform: "hue", area_id: "salon" }],
    ["light.lampadaire", "Lampadaire", { platform: "hue", area_id: "salon" }],
    // Made by hand, in no area.
    ["light.lumiere_salon", "Lumière salon", { platform: "group", attrs: { entity_id: ["light.canape", "light.lampadaire"] } }],
    ["light.applique", "Applique", { platform: "hue", area_id: "chambre" }],
    ["light.plafonnier_chambre", "Plafonnier", { platform: "hue", area_id: "chambre" }],
    ["light.toutes_les_lumieres", "Toutes les lumières", { platform: "group", area_id: "salon", attrs: { entity_id: ["light.canape", "light.applique"] } }],
    ["light.led_prise", "Prise LED", { platform: "hue", area_id: "cuisine", entity_category: "config" }],
  ]));
  expect(rooms[0].light).toBe("light.lumiere_salon");
  expect(lights).toEqual([{ id: "light.lumiere_salon", name: "Salon" }, { id: "light.plafonnier_chambre", name: "Chambre" }]);
  expect(allLights).toBe("light.toutes_les_lumieres");
});

test("doors that lead outside, not the ones of a cupboard or a bedroom", () => {
  const door = (id: string, name: string, kind: string): Row => [`binary_sensor.${id}`, name, { platform: "mqtt", kind, state: "off" }];
  const { doors } = discover(house([
    door("porte_entree_contact", "Porte d’entrée", "door"), door("porte_fenetre_salon_contact", "Porte-fenêtre salon", "opening"),
    door("baie_vitree", "Baie vitrée", "window"), door("garage", "Garage", "garage_door"), door("front_door", "Front door", "door"),
    door("fenetre_cuisine", "Fenêtre cuisine", "window"), door("velux", "Velux", "opening"), door("porte_chambre", "Porte chambre", "door"),
    door("frigo_porte", "Frigo Porte", "door"), door("placard_entree", "Placard entrée", "door"), door("boite", "Boîte aux lettres", "opening"),
  ]));
  expect(doors.map((d: any) => d.name).sort()).toEqual(["Baie vitrée", "Front door", "Garage", "Porte d’entrée", "Porte-fenêtre salon"]);
});

test("alarms are named after their place, silent ones included", () => {
  const { leaks, smoke, presence } = discover(house([
    ["binary_sensor.eau_1", "Capteur d’eau Fuite", { platform: "mqtt", device_id: "eau-1", kind: "moisture", state: "unavailable" }],
    ["binary_sensor.eau_2", "Capteur d’eau 2 Fuite", { platform: "mqtt", device_id: "eau-2", kind: "moisture", state: "off" }],
    ["binary_sensor.eau_3", "Capteur d’eau 3 Fuite", { platform: "mqtt", device_id: "eau-3", kind: "moisture", state: "off" }],
    ["binary_sensor.pluie", "Pluie", { platform: "mqtt", kind: "moisture", state: "on" }],
    ["binary_sensor.fumee", "Détecteur Fumée", { platform: "mqtt", area_id: "couloir", kind: "smoke", state: "off" }],
    ["binary_sensor.presence_salon", "Présence", { platform: "mqtt", area_id: "salon", kind: "occupancy", state: "off" }],
    ["binary_sensor.jardin_chat", "Jardin chat", { platform: "frigate", kind: "occupancy", state: "on" }],
  ], [{ id: "eau-1", area_id: "cuisine", name: "0x00aa" }, { id: "eau-2", area_id: "salon", name: "Capteur d’eau 2" }, { id: "eau-3", area_id: "salon", name: "0x00bb", name_by_user: "Sous l’aquarium" }]));
  expect(leaks.map((l: any) => l.name)).toEqual(["Cuisine", "Capteur d’eau 2", "Sous l’aquarium"]);
  expect(smoke).toEqual([{ id: "binary_sensor.fumee", name: "Couloir" }]);
  expect(presence).toEqual(["binary_sensor.presence_salon"]);
});

test("weather: Météo-France with its own sensors, another one alone", () => {
  const meteo = { platform: "meteo_france", config_entry_id: "vincennes", state: "3" };
  const rows: Row[] = [
    ["weather.forecast_maison", "Forecast Maison", { platform: "met", state: "sunny" }], ["weather.vincennes", "Vincennes", { ...meteo, state: "rainy" }],
    ["sensor.vincennes_next_rain", "Vincennes Next rain", meteo], ["sensor.94_weather_alert", "94 Weather alert", meteo], ["sensor.vincennes_uv", "Vincennes UV", meteo],
    ["sensor.vincennes_rain_chance", "Vincennes Rain chance", meteo], ["sensor.vincennes_daily_precipitation", "Vincennes Daily precipitation", meteo], ["sensor.vincennes_cloud_cover", "Vincennes Cloud cover", meteo],
    ["sensor.lille_uv", "Lille UV", { ...meteo, config_entry_id: "lille" }],
  ];
  expect(discover(house(rows)).weather).toEqual({
    entity: "weather.vincennes", place: "Vincennes", nextRain: "sensor.vincennes_next_rain", alert: "sensor.94_weather_alert", uv: "sensor.vincennes_uv",
    rainChance: "sensor.vincennes_rain_chance", dailyRain: "sensor.vincennes_daily_precipitation", clouds: "sensor.vincennes_cloud_cover",
  });
  expect(discover(house(rows.slice(0, 1))).weather).toEqual({ entity: "weather.forecast_maison", place: "Maison" });
});

test("scenes: a scene that never ran counts, the dozens of Hue do not", () => {
  const own: Row[] = [["scene.bonne_nuit", "Bonne nuit", { state: "unknown" }], ["scene.je_sors", "Je sors", { platform: "homeassistant", state: "unknown" }]];
  const hue: Row[] = Array.from({ length: 12 }, (_, i) => [`scene.salon_${i}`, `Salon ambiance ${i}`, { platform: "hue" }]);
  expect(discover(house([...own, ...hue])).scenes).toEqual([{ id: "scene.bonne_nuit", name: "Bonne nuit", icon: "moon" }, { id: "scene.je_sors", name: "Je sors", icon: "door" }]);
  expect(discover(house(hue)).scenes).toHaveLength(8);
});

test("music, lists, vacuum and backup", () => {
  const found = discover(house([
    ["media_player.salon", "Salon", { platform: "music_assistant", config_entry_id: "01HZX3", state: "idle" }],
    ["media_player.chambre", "Chambre", { platform: "music_assistant", config_entry_id: "01HZX3", state: "idle", hidden_by: "user" }],
    ["media_player.television", "Télévision", { platform: "cast", config_entry_id: "cast" }],
    ["todo.liste_de_courses", "Liste de courses", { platform: "local_todo", state: "3" }], ["todo.famille", "Famille", { platform: "local_todo", state: "1" }],
    ["vacuum.ancien", "Ancien", { platform: "mqtt", state: "unavailable" }], ["vacuum.robot", "Robot", { platform: "mqtt", state: "docked" }],
    ["sensor.sauvegarde", "Sauvegarde", { platform: "backup", translation_key: "last_successful_automatic_backup", state: "2026-11-14T03:45:00+00:00", kind: "timestamp" }],
    ["stt.home_assistant_cloud", "Cloud", { platform: "cloud", state: "unknown" }],
  ]));
  expect(found.music).toEqual({ configEntry: "01HZX3", players: [{ id: "media_player.salon", name: "Salon" }] });
  expect(found.todo).toEqual({ shopping: "todo.liste_de_courses", reminders: "todo.famille" });
  expect(found.vacuum).toBe("vacuum.robot");
  expect(found.health).toEqual({ backup: "sensor.sauvegarde" });
  expect(found.voice).toEqual({ stt: "stt.home_assistant_cloud" });
  expect(check(found).problems).toEqual([]);
});

test("the order of Home Assistant changes nothing, and an empty house has no block to show", () => {
  const h = house([["calendar.travail", "Travail"], ["calendar.famille", "Famille"], ["weather.b", "B", { state: "sunny" }], ["weather.a", "A", { state: "sunny" }]]);
  expect(discover({ ...h, states: h.states.toReversed() })).toEqual(discover(h));
  expect(discover(h).calendars.map((c: any) => c.name)).toEqual(["Famille", "Travail"]);
  const empty = discover({ states: [], areas: [], devices: [], entities: [] });
  expect(Object.values(empty).flat()).toEqual([]);
});

test("the colours differ and can be read on a white and on a dark page", () => {
  const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  expect(new Set(PALETTE).size).toBe(PALETTE.length);
  for (const c of PALETTE) {
    expect([c, 1.05 / (light(c) + 0.05) >= 3]).toEqual([c, true]);
    expect([c, (light(c) + 0.05) / (light("#141414") + 0.05) >= 3]).toEqual([c, true]);
  }
});
