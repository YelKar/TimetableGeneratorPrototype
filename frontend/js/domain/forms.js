// Формы для преподавателей: подготовка данных для публикации и применение полученных ответов.
import { byId, clone } from '../utils.js';
import { emptyCriteria } from './model.js';

export function buildFormSpec(project, title) {
  const cfg = project.config;
  const tags = [...new Set([...cfg.rooms.flatMap(r => r.tags), ...cfg.subjects.flatMap(s => s.required_tags)])];
  const teachers = cfg.teachers.map(t => ({
    teacher_id: t.id, name: t.name, max_per_day: t.max_per_day, scores: t.scores,
    lessons: cfg.lessons.filter(l => l.teacher_id === t.id).map(l => ({
      lesson_id: l.id, subject: byId(cfg.subjects, l.subject_id)?.name || '?', group: byId(cfg.groups, l.group_id)?.name || '?',
      group_size: byId(cfg.groups, l.group_id)?.size || 0, per_week: l.per_week, slot_scores: l.slot_scores,
      rooms_preferred: { ...emptyCriteria(), ...l.rooms_preferred }, spread: l.spread, min_gap_days: l.min_gap_days, paired: l.paired,
    })),
  })).filter(t => t.lessons.length);
  return { title, days: cfg.days, slots: cfg.slots, rooms: cfg.rooms.map(r => ({ id: r.id, name: r.name, capacity: r.capacity, tags: r.tags })), tags, teachers };
}

/** Переносит ответ преподавателя в конфигурацию. Возвращает краткую сводку. */
export function applyAnswer(cfg, teacherId, ans) {
  const t = byId(cfg.teachers, teacherId); if (!t) return null;
  const sum = { teacher: t.name, lessons: 0, cells: ans.scores.length };
  t.scores = clone(ans.scores);
  t.max_per_day = ans.max_per_day ?? null;
  if (ans.comment) t.note = ans.comment;
  for (const la of ans.lessons) {
    const l = byId(cfg.lessons, la.lesson_id);
    if (!l || l.teacher_id !== teacherId) continue;
    l.slot_scores = clone(la.slot_scores);
    l.rooms_preferred = { tags: la.rooms_preferred.tags || [], min_capacity: la.rooms_preferred.min_capacity ?? null, rooms: la.rooms_preferred.rooms || [] };
    l.spread = la.spread; l.min_gap_days = la.min_gap_days; l.gap_strict = false;
    l.paired = la.paired; l.paired_strict = false;
    if (la.comment) l.note = la.comment;
    sum.lessons++;
  }
  return sum;
}
