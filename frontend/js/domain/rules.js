// Клиентская копия правил допустимости (для подсветки конфликтов при ручных правках). Серверные правила главные.
import { DAYS } from '../config.js';
import { byId } from '../utils.js';

export const normTag = t => String(t).trim().toLowerCase();
export const pinKey = p => `${p.lesson_id}|${p.day}|${p.slot_id}|${p.room_id}`;
export const toPin = a => ({ lesson_id: a.lesson_id, day: a.day, slot_id: a.slot_id, room_id: a.room_id });

export function effDays(cfg, l) {
  let d = [...Array(cfg.days).keys()];
  const s = byId(cfg.subjects, l.subject_id);
  if (s?.allowed_days?.length) d = d.filter(x => s.allowed_days.includes(x));
  if (l.allowed_days?.length) d = d.filter(x => l.allowed_days.includes(x));
  return d;
}
export const requiredTags = (cfg, l) => new Set([...(byId(cfg.subjects, l.subject_id)?.required_tags || []), ...(l.rooms_required?.tags || [])].map(normTag).filter(Boolean));

export function roomProblems(cfg, l, r) {
  const g = byId(cfg.groups, l.group_id), req = l.rooms_required || {}, tags = new Set((r.tags || []).map(normTag)), need = requiredTags(cfg, l), out = [];
  if (g && r.capacity < g.size) out.push(`вместимость ${r.capacity} меньше размера группы (${g.size})`);
  if (req.min_capacity && r.capacity < req.min_capacity) out.push(`вместимость меньше требуемых ${req.min_capacity}`);
  const miss = [...need].filter(t => !tags.has(t));
  if (miss.length) out.push(`нет тегов: ${miss.join(', ')}`);
  if (req.rooms?.length && !req.rooms.includes(r.id)) out.push('не входит в список выбранных аудиторий');
  if (r.dedicated && ![...need].some(t => tags.has(t)) && !req.rooms?.includes(r.id)) out.push('специализированная аудитория');
  return out;
}
export const eligibleRooms = (cfg, l) => cfg.rooms.filter(r => !roomProblems(cfg, l, r).length);

export function scoresAt(cfg, l, day, slotId) {
  const t = byId(cfg.teachers, l.teacher_id);
  const f = (list) => list?.find(s => s.day === day && s.slot_id === slotId)?.score ?? 2;
  return [f(t?.scores), f(l.slot_scores)];
}

export function scheduleSig(schedule) { return schedule.map(a => `${a.lesson_id}|${a.day}|${a.slot_id}|${a.room_id}`).sort().join(';'); }
const stable = o => JSON.stringify(o, (_, v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
export const configKey = cfg => { const { seed, time_limit_sec, baseline, ...rest } = cfg; return stable(rest); };

export function isDirty(project) {
  const r = project?.result;
  return !!r && (configKey(project.config) !== configKey(r.cfg) || scheduleSig(r.schedule) !== r.genSig);
}

export function findConflicts(c, res) {
  const out = {}, add = (uid, m) => (out[uid] ||= []).push(m);
  const dup = (keyFn, label) => {
    const m = {}; res.schedule.forEach(a => (m[keyFn(a)] ||= []).push(a));
    Object.values(m).filter(v => v.length > 1).forEach(v => v.forEach(a => add(a.uid, `${label}: ${v.filter(b => b !== a).map(b => b.subject).join(', ')}`)));
  };
  dup(a => `t${a.teacher_id}|${a.day}|${a.slot_id}`, 'Преподаватель уже занят');
  dup(a => `g${a.group_id}|${a.day}|${a.slot_id}`, 'У группы уже есть пара');
  dup(a => `r${a.room_id}|${a.day}|${a.slot_id}`, 'Аудитория занята');
  res.schedule.forEach(a => {
    const l = byId(c.lessons, a.lesson_id), r = byId(c.rooms, a.room_id);
    if (!l || !r) return;
    roomProblems(c, l, r).forEach(p => add(a.uid, `Аудитория не подходит: ${p}`));
    const [ts, ls] = scoresAt(c, l, a.day, a.slot_id);
    if (ts === 0) add(a.uid, 'Преподаватель в это время занят');
    if (ls === 0) add(a.uid, 'Для этого занятия время помечено как «занят»');
    if (!effDays(c, l).includes(a.day)) add(a.uid, `Занятие нельзя ставить в день «${DAYS[a.day]}»`);
  });
  return out;
}

export function calcStats(c, res) {
  const idx = Object.fromEntries(res.meta.slots.map((s, i) => [s.id, i])), busy = {};
  let windows = 0, liked = 0, disliked = 0;
  res.schedule.forEach(a => {
    (busy[a.group_id + '|' + a.day] ||= new Set()).add(idx[a.slot_id]);
    const l = byId(c.lessons, a.lesson_id); if (!l) return;
    const [ts, ls] = scoresAt(c, l, a.day, a.slot_id); const sum = ts + ls - 4;
    if (sum > 0) liked++; if (sum < 0) disliked++;
  });
  Object.values(busy).forEach(set => { const arr = [...set]; windows += Math.max(...arr) - Math.min(...arr) + 1 - arr.length; });
  return { windows, liked, disliked, changed: res.schedule.filter(a => a.changed).length };
}
