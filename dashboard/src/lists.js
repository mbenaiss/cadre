// HA to-do lists shown on the frame: the reminders and the shopping list.
import * as ha from './ha.js';
import { REMINDERS, SHOPPING } from './config.js';
import { emit } from './app.js';
import { tr } from './i18n.js';

export const LISTS = [
  { id: REMINDERS, name: tr('Reminders', 'Rappels'), icon: 'bell' },
  { id: SHOPPING, name: tr('Shopping', 'Courses'), icon: 'cart' },
].filter((l) => l.id);
export const items = {};

export async function loadList(id) {
  if (!ha.ok(id)) return;
  try {
    const r = await ha.rpc({ type: 'todo/item/list', entity_id: id });
    items[id] = (r.items || []).filter((i) => i.status === 'needs_action')
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    emit('lists', id);
  } catch (e) { console.warn('todo', id, e); }
}

export const addItem = (id, summary) => ha.call('todo', 'add_item', { item: summary }, { entity_id: id });
export const completeItem = (id, uid) => ha.call('todo', 'update_item', { item: uid, status: 'completed' }, { entity_id: id });

// Due dates come as "YYYY-MM-DD" (all-day) or a datetime; read both in local time.
export const dueDate = (due) => new Date(due.length === 10 ? due + 'T12:00:00' : due);

// Reminders for today: due today or overdue (undated ones stay in the Agenda tab).
export function dueToday() {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  return (items[REMINDERS] || []).filter((i) => i.due && dueDate(i.due) <= end);
}

// Reminders due on a given day; overdue ones are shown on today.
export function dueOn(day, isToday) {
  const start = new Date(day); start.setHours(0, 0, 0, 0);
  const end = new Date(day); end.setHours(23, 59, 59, 999);
  return (items[REMINDERS] || []).filter((i) => i.due && dueDate(i.due) <= end && (isToday || dueDate(i.due) >= start));
}

ha.onConnect(() => LISTS.forEach((l) => loadList(l.id)));
// The list state is the open-item count, so any change to it means the items changed.
ha.onChange((id) => { if (LISTS.some((l) => l.id === id)) loadList(id); });
