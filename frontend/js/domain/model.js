// Модель проекта: значения по умолчанию, миграция старых файлов, копирование проекта.
import { SCHEMA_VERSION } from '../config.js';
import { clone, nextId } from '../utils.js';

export const defaultWeights = () => ({ windows: 10, teacher_wish: 2, room_wish: 2, spacing: 5, inertia: 2, day_penalty: [0, 0, 0, 0, 0, 8, 0] });
export const emptyCriteria = () => ({ tags: [], min_capacity: null, rooms: [] });
export const defaultSlots = () => [
  { id: 1, name: '1 пара', start: '09:00', end: '10:30' }, { id: 2, name: '2 пара', start: '10:40', end: '12:10' },
  { id: 3, name: '3 пара', start: '12:40', end: '14:10' }, { id: 4, name: '4 пара', start: '14:20', end: '15:50' },
];
export const emptyConfig = () => ({
  days: 6, slots: defaultSlots(), rooms: [], groups: [], teachers: [], subjects: [], lessons: [], pins: [],
  weights: defaultWeights(), time_limit_sec: 10, seed: 1,
});
export const newProject = name => ({ meta: { name, version: SCHEMA_VERSION, createdAt: Date.now() }, config: emptyConfig(), result: null, history: [], form: null });

// ---- фабрики сущностей ----
export const newRoom = (cfg, o = {}) => ({ id: nextId(cfg.rooms), name: '', capacity: 20, tags: [], dedicated: false, score: 0, ...o });
export const newGroup = (cfg, o = {}) => ({ id: nextId(cfg.groups), name: '', size: 20, ...o });
export const newTeacher = (cfg, o = {}) => ({ id: nextId(cfg.teachers), name: '', scores: [], max_per_day: null, ...o });
export const newSubject = (cfg, o = {}) => ({ id: nextId(cfg.subjects), name: '', required_tags: [], allowed_days: [], ...o });
export const newLesson = (cfg, o = {}) => ({
  id: nextId(cfg.lessons), subject_id: null, group_id: null, teacher_id: null, per_week: 1, allowed_days: [],
  rooms_required: emptyCriteria(), rooms_preferred: emptyCriteria(), slot_scores: [],
  spread: 'even', min_gap_days: 1, gap_strict: false, paired: false, paired_strict: false, note: '', ...o,
});

function fillLesson(l) {
  return { ...newLesson({ lessons: [] }, { id: l.id }), ...l,
    rooms_required: { ...emptyCriteria(), ...(l.rooms_required || {}) }, rooms_preferred: { ...emptyCriteria(), ...(l.rooms_preferred || {}) },
    slot_scores: l.slot_scores || [], allowed_days: l.allowed_days || [] };
}

/** Принимает проект любой версии (или «голую» конфигурацию) и приводит к текущей схеме. */
export function normalizeProject(rawData, fallbackName = 'Расписание') {
  const notes = [];
  const src = rawData?.config ? rawData : { config: rawData };
  const oldVersion = (src.version || src.meta?.version || 2) < 3;
  const c = clone(src.config || {});
  const cfg = { ...emptyConfig(), ...c };
  cfg.weights = { ...defaultWeights(), ...(c.weights || {}) };
  if (c.weights?.preferences != null && c.weights.teacher_wish == null) cfg.weights.teacher_wish = c.weights.preferences;
  cfg.weights.day_penalty = [...(cfg.weights.day_penalty || []), 0, 0, 0, 0, 0, 0, 0].slice(0, 7);
  for (const k of ['slots', 'rooms', 'groups', 'teachers', 'subjects', 'lessons', 'pins']) if (!Array.isArray(cfg[k])) cfg[k] = emptyConfig()[k];

  if (oldVersion) {                                    // миграция v2 → v3
    const TYPE_TAG = { gym: 'Спортзал', lab: 'Лаборатория' };
    cfg.rooms = cfg.rooms.map(r => ({ ...newRoom({ rooms: [] }, { id: r.id }), ...r, tags: r.tags || (TYPE_TAG[r.type] ? [TYPE_TAG[r.type]] : []), dedicated: r.dedicated ?? !!TYPE_TAG[r.type] }));
    cfg.subjects = cfg.subjects.map(s => ({ ...s, required_tags: s.required_tags || (TYPE_TAG[s.room_type] ? [TYPE_TAG[s.room_type]] : []) }));
    cfg.teachers = cfg.teachers.map(t => ({ ...t, scores: t.scores || [...(t.unavailable || []).map(u => ({ ...u, score: 0 })), ...(t.preferred || []).map(u => ({ ...u, score: 3 }))] }));
    cfg.lessons = cfg.lessons.map(l => ({ ...l, rooms_required: { ...emptyCriteria(), tags: TYPE_TAG[l.room_type] ? [TYPE_TAG[l.room_type]] : [] } }));
    notes.push('Файл старого формата обновлён: типы аудиторий стали тегами, занятость преподавателей — оценками 0–3. Расписание нужно сгенерировать заново.');
  }
  cfg.rooms = cfg.rooms.map(r => ({ ...newRoom({ rooms: [] }, { id: r.id }), ...r }));
  cfg.teachers = cfg.teachers.map(t => ({ ...newTeacher({ teachers: [] }, { id: t.id }), ...t }));
  cfg.subjects = cfg.subjects.map(s => ({ ...newSubject({ subjects: [] }, { id: s.id }), ...s }));
  cfg.lessons = cfg.lessons.map(fillLesson);
  cfg.seed = cfg.seed || 1;

  const project = {
    meta: { name: src.meta?.name || fallbackName, version: SCHEMA_VERSION, createdAt: src.meta?.createdAt || Date.now() },
    config: cfg, result: oldVersion ? null : (src.result || null), history: oldVersion ? [] : (src.history || []), form: src.form || null,
  };
  if (project.result) project.result.schedule.forEach((a, i) => { a.uid = i; });
  return { project, notes };
}

// ---- копирование проекта с выбором, что переносить ----
export const COPY_OPTIONS = [
  { key: 'slots', label: 'Звонки', hint: 'Расписание пар' },
  { key: 'rooms', label: 'Аудитории', hint: 'Названия, вместимость, теги' },
  { key: 'roomScores', label: 'Штрафы и награды аудиторий', hint: 'Приоритеты аудиторий' },
  { key: 'groups', label: 'Группы', hint: 'Названия и количество студентов' },
  { key: 'teachers', label: 'Преподаватели', hint: 'Только имена' },
  { key: 'teacherTime', label: 'Оценки времени преподавателей', hint: 'Баллы 0–3 и лимиты пар в день' },
  { key: 'subjects', label: 'Предметы', hint: 'Названия и обязательные теги аудитории' },
  { key: 'subjectDays', label: 'Дни недели у предметов и занятий', hint: 'Например, физкультура только по вторникам' },
  { key: 'lessons', label: 'Занятия', hint: 'Связки предмет — группа — преподаватель и число пар' },
  { key: 'lessonWishes', label: 'Пожелания к занятиям', hint: 'Аудитории, разнос, сдвоенные пары, своё время' },
  { key: 'weights', label: 'Параметры и важность критериев', hint: 'Окна, суббота, инерция…' },
  { key: 'result', label: 'Расписание, закрепления и история версий', hint: 'Требует копирования всего остального' },
];
export const COPY_PRESETS = {
  full: Object.fromEntries(COPY_OPTIONS.map(o => [o.key, true])),
  clean: { slots: true, rooms: true, groups: true, teachers: true, subjects: true, lessons: true },
};

export function copyProject(project, opts, name) {
  const o = { ...opts };
  if (o.result) Object.keys(COPY_PRESETS.full).forEach(k => { o[k] = true; });
  if (o.lessons) { o.subjects = o.groups = o.teachers = true; }
  const src = clone(project), cfg = emptyConfig();
  const keepCfg = k => { cfg[k] = src.config[k]; };
  cfg.days = src.config.days; cfg.time_limit_sec = src.config.time_limit_sec; cfg.seed = src.config.seed;
  if (o.slots) keepCfg('slots');
  if (o.rooms) { cfg.rooms = src.config.rooms.map(r => ({ ...r, score: o.roomScores ? r.score : 0 })); }
  if (o.groups) keepCfg('groups');
  if (o.teachers) {
    cfg.teachers = src.config.teachers.map(t => ({ ...t, scores: o.teacherTime && o.slots ? t.scores : [], max_per_day: o.teacherTime ? t.max_per_day : null }));
  }
  if (o.subjects) cfg.subjects = src.config.subjects.map(s => ({ ...s, allowed_days: o.subjectDays ? s.allowed_days : [] }));
  if (o.lessons) {
    cfg.lessons = src.config.lessons.map(l => {
      const base = { ...newLesson({ lessons: [] }, { id: l.id, subject_id: l.subject_id, group_id: l.group_id, teacher_id: l.teacher_id, per_week: l.per_week }) };
      if (o.subjectDays) base.allowed_days = l.allowed_days;
      if (o.lessonWishes) Object.assign(base, { ...l, allowed_days: o.subjectDays ? l.allowed_days : [], slot_scores: o.slots ? l.slot_scores : [] });
      return base;
    });
  }
  if (o.weights) cfg.weights = src.config.weights;
  if (o.result) { cfg.pins = src.config.pins; }
  return {
    meta: { name, version: SCHEMA_VERSION, createdAt: Date.now(), copiedFrom: project.meta.name },
    config: cfg, result: o.result ? src.result : null, history: o.result ? src.history : [], form: null,
  };
}
