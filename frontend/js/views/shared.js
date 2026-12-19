import { PRESET_TAGS } from '../config.js';
import { clone, uniq } from '../utils.js';
import { commit, state } from '../store.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';

export const cfg = () => state.project.config;
export const knownTags = c => uniq([...PRESET_TAGS, ...c.rooms.flatMap(r => r.tags), ...c.subjects.flatMap(s => s.required_tags),
  ...c.lessons.flatMap(l => [...l.rooms_required.tags, ...l.rooms_preferred.tags])]);

/** Убирает «висячие» ссылки после удаления сущностей / смены недели. */
export function cleanupConfig(c) {
  const ids = k => new Set(c[k].map(x => x.id));
  const S = ids('subjects'), G = ids('groups'), T = ids('teachers'), R = ids('rooms'), SL = ids('slots');
  c.lessons = c.lessons.filter(l => S.has(l.subject_id) && G.has(l.group_id) && T.has(l.teacher_id));
  const L = new Set(c.lessons.map(l => l.id));
  const okScore = s => s.day < c.days && SL.has(s.slot_id);
  c.lessons.forEach(l => {
    l.rooms_required.rooms = l.rooms_required.rooms.filter(r => R.has(r));
    l.rooms_preferred.rooms = l.rooms_preferred.rooms.filter(r => R.has(r));
    l.allowed_days = (l.allowed_days || []).filter(d => d < c.days);
    l.slot_scores = (l.slot_scores || []).filter(okScore);
  });
  c.subjects.forEach(s => { s.allowed_days = (s.allowed_days || []).filter(d => d < c.days); });
  c.teachers.forEach(t => { t.scores = t.scores.filter(okScore); });
  c.pins = c.pins.filter(p => L.has(p.lesson_id) && R.has(p.room_id) && SL.has(p.slot_id) && p.day < c.days);
}

export async function removeWithUndo({ title, text, apply, doneText = 'Удалено' }) {
  if (!(await confirmDialog({ title, text }))) return;
  const before = clone(state.project.config);
  commit(p => { apply(p.config); cleanupConfig(p.config); });
  toast(doneText, { action: { label: 'Отменить', fn: () => commit(p => { p.config = before; }) } });
}

export const num = (v, d = null) => (v === '' || v == null || Number.isNaN(+v) ? d : +v);
