// Compressed state feed of Home Assistant (`subscribe_entities`): only what changed is sent.
const ms = (seconds) => seconds * 1000;

/** Applies one feed event to `states` and returns the ids that changed. */
export function applyEntities(states, ev) {
  const ids = [];
  Object.entries(ev.a || {}).forEach(([id, e]) => {
    states[id] = { entity_id: id, state: e.s, attributes: e.a || {}, last_changed: ms(e.lc) };
    ids.push(id);
  });
  Object.entries(ev.c || {}).forEach(([id, d]) => {
    const old = states[id];
    if (!old) return;
    const add = d['+'] || {}, gone = (d['-'] && d['-'].a) || [];
    const attributes = Object.assign({}, old.attributes, add.a);
    gone.forEach((k) => delete attributes[k]);
    states[id] = { entity_id: id, state: add.s === undefined ? old.state : add.s, attributes, last_changed: add.lc === undefined ? old.last_changed : ms(add.lc) };
    ids.push(id);
  });
  (ev.r || []).forEach((id) => { delete states[id]; ids.push(id); });
  return ids;
}
