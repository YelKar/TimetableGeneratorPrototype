import { h, byId, nextId, raw } from '../utils.js';
import { DAYS, SPREAD_MODES, WEEK_NOTE } from '../config.js';
import { commit } from '../store.js';
import { chipChecks, dayChips, entityView, fieldBox, selectBox, stepper, tagPicker } from '../ui/components.js';
import { openModal } from '../ui/modal.js';
import { mountScoreGrid } from '../ui/score-grid.js';
import { register } from '../ui/actions.js';
import { newLesson } from '../domain/model.js';
import { cfg, knownTags, num, removeWithUndo } from './shared.js';

function conditions(l) {
  const c = cfg(), out = [];
  const sub = byId(c.subjects, l.subject_id);
  if (l.allowed_days.length) out.push(h`<span class="chip static">${l.allowed_days.map(d => DAYS[d]).join(', ')}</span>`);
  const rq = l.rooms_required;
  if (rq.tags.length || rq.min_capacity || rq.rooms.length) {
    const bits = [...rq.tags, rq.min_capacity ? `≥${rq.min_capacity} мест` : null, rq.rooms.length ? rq.rooms.map(id => byId(c.rooms, id)?.name).join('/') : null].filter(Boolean);
    out.push(h`<span class="chip static">Ауд.: ${bits.join(', ')}</span>`);
  }
  const pf = l.rooms_preferred;
  if (pf.tags.length || pf.min_capacity || pf.rooms.length) out.push(h`<span class="chip accent">Желательно: ${[...pf.tags, pf.min_capacity ? `≥${pf.min_capacity}` : null, ...pf.rooms.map(id => byId(c.rooms, id)?.name)].filter(Boolean).join(', ')}</span>`);
  if (l.spread === 'min_gap') out.push(h`<span class="chip ${l.gap_strict ? 'static' : 'accent'}">Через ≥${l.min_gap_days} дн.${l.gap_strict ? '' : ' (жел.)'}</span>`);
  if (l.spread === 'off') out.push(h`<span class="chip static">Без разноса</span>`);
  if (l.paired) out.push(h`<span class="chip ${l.paired_strict ? 'static' : 'accent'}">Сдвоенные${l.paired_strict ? '' : ' (жел.)'}</span>`);
  if (l.slot_scores.length) out.push(h`<span class="chip accent">Своё время</span>`);
  return out.length ? h`<div class="chips">${out}</div>` : h`<span class="muted">без особых условий</span>`;
}

export const render = () => {
  const c = cfg();
  return entityView({
    addLabel: 'Добавить занятие', addAction: 'lesson-add', editAction: 'lesson-edit', deleteAction: 'lesson-del',
    columns: ['Предмет', 'Группа', 'Преподаватель', 'Пар в неделю', 'Условия'], items: c.lessons,
    searchOf: l => [byId(c.subjects, l.subject_id)?.name, byId(c.groups, l.group_id)?.name, byId(c.teachers, l.teacher_id)?.name].join(' '),
    rowCells: l => [byId(c.subjects, l.subject_id)?.name, byId(c.groups, l.group_id)?.name, byId(c.teachers, l.teacher_id)?.name, l.per_week, conditions(l)],
    empty: { title: 'Занятий пока нет', text: 'Занятие связывает предмет, группу и преподавателя и задаёт число пар в неделю. Сначала добавьте предметы, группы и преподавателей.' },
  });
};

function edit(id) {
  const c = cfg();
  if (!id && (!c.subjects.length || !c.groups.length || !c.teachers.length)) {
    openModal({ title: 'Сначала добавьте данные', size: 'sm', hideFooter: false, cancelLabel: 'Понятно',
      body: h`<p>Для занятия нужны хотя бы один <b>предмет</b>, одна <b>группа</b> и один <b>преподаватель</b>. Добавьте их на соседних вкладках.</p>` });
    return;
  }
  const l = id ? byId(c.lessons, +id) : newLesson(c, { subject_id: c.subjects[0].id, group_id: c.groups[0].id, teacher_id: c.teachers[0].id });
  const roomOpts = c.rooms.map(r => [r.id, `${r.name} · ${r.capacity}`]);
  const tags = knownTags(c);
  const rq = l.rooms_required, pf = l.rooms_preferred;
  const roomsSection = h`<details class="section" ${(rq.tags.length || rq.min_capacity || rq.rooms.length || pf.tags.length || pf.min_capacity || pf.rooms.length) ? raw('open') : ''}>
      <summary>Аудитория</summary><div class="section-body">
        <div class="sub-title">Обязательно</div>
        ${fieldBox('Теги', tagPicker('req_tags', rq.tags, tags), 'Дополняют теги предмета.')}
        <div class="grid-2">${fieldBox('Вместимость не меньше', h`<input class="input" type="number" min="1" name="req_cap" value="${rq.min_capacity ?? ''}" placeholder="по размеру группы">`)}</div>
        ${fieldBox('Только эти аудитории', c.rooms.length ? chipChecks('req_rooms', roomOpts, rq.rooms) : h`<span class="muted">Добавьте аудитории</span>`, 'Если ничего не выбрано — любая подходящая.')}
        <div class="sub-title">Желательно</div>
        ${fieldBox('Теги', tagPicker('pref_tags', pf.tags, tags))}
        <div class="grid-2">${fieldBox('Вместимость не меньше', h`<input class="input" type="number" min="1" name="pref_cap" value="${pf.min_capacity ?? ''}">`)}</div>
        ${fieldBox('Предпочтительные аудитории', c.rooms.length ? chipChecks('pref_rooms', roomOpts, pf.rooms) : h`<span class="muted">—</span>`)}
      </div></details>`;
  const spreadSection = h`<details class="section" ${(l.spread !== 'even' || l.paired) ? raw('open') : ''}>
      <summary>Расположение пар в неделе</summary><div class="section-body">
        ${fieldBox('Разнос по дням', h`<div class="segmented vertical">${Object.entries(SPREAD_MODES).map(([k, t]) => h`<label><input type="radio" name="spread" value="${k}" ${l.spread === k ? raw('checked') : ''}>${t}</label>`)}</div>`, WEEK_NOTE)}
        <div class="row">${fieldBox('Минимум дней между занятиями', stepper('min_gap_days', l.min_gap_days, { min: 1, max: 3 }))}
          <label class="switch" style="margin-top:20px"><input type="checkbox" name="gap_strict" ${l.gap_strict ? raw('checked') : ''}> Обязательно</label></div>
        <hr style="border:0;border-top:1px solid var(--line);width:100%">
        <div class="row"><label class="switch"><input type="checkbox" name="paired" ${l.paired ? raw('checked') : ''}> Сдвоенные пары (подряд в один день)</label>
          <label class="switch"><input type="checkbox" name="paired_strict" ${l.paired_strict ? raw('checked') : ''}> Обязательно</label></div>
      </div></details>`;
  let grid;
  openModal({
    title: id ? 'Занятие' : 'Новое занятие', subtitle: 'Предмет, группа и преподаватель с условиями', size: 'lg',
    body: h`<div class="grid-3">
        ${fieldBox('Предмет', selectBox('subject_id', c.subjects.map(s => [s.id, s.name]), l.subject_id, 'required'))}
        ${fieldBox('Группа', selectBox('group_id', c.groups.map(g => [g.id, `${g.name} · ${g.size} чел.`]), l.group_id, 'required'))}
        ${fieldBox('Преподаватель', selectBox('teacher_id', c.teachers.map(t => [t.id, t.name]), l.teacher_id, 'required'))}</div>
      <div class="grid-2">${fieldBox('Пар в неделю', stepper('per_week', l.per_week, { min: 1, max: 20 }), 'Пары могут стоять и в один день.')}
        ${fieldBox('Только в дни', dayChips('days', c.days, l.allowed_days), 'Пусто — любой день (с учётом дней предмета).')}</div>
      ${roomsSection}${spreadSection}
      <details class="section"><summary>Своё время для этого занятия</summary><div class="section-body">
        <p class="section-hint">Необязательно. Оценки добавляются к общим оценкам преподавателя; «Занят» запрещает именно это занятие.</p><div data-grid data-no-autofocus></div></div></details>`,
    onMount: dlg => {
      const holder = dlg.querySelector('[data-grid]');
      let mounted = false;
      dlg.querySelector('details:last-of-type').addEventListener('toggle', e => { if (e.target.open && !mounted) { grid = mountScoreGrid(holder, { days: c.days, slots: c.slots, scores: l.slot_scores }); mounted = true; } });
      if (l.slot_scores.length) { dlg.querySelector('details:last-of-type').open = true; }
      dlg._getGrid = () => (mounted ? grid.get() : l.slot_scores);
    },
    onSubmit: (fd, dlg) => commit(p => {
      const data = {
        subject_id: +fd.get('subject_id'), group_id: +fd.get('group_id'), teacher_id: +fd.get('teacher_id'),
        per_week: Math.max(1, +fd.get('per_week') || 1), allowed_days: fd.getAll('days').map(Number).sort(),
        rooms_required: { tags: fd.getAll('req_tags'), min_capacity: num(fd.get('req_cap')), rooms: fd.getAll('req_rooms').map(Number) },
        rooms_preferred: { tags: fd.getAll('pref_tags'), min_capacity: num(fd.get('pref_cap')), rooms: fd.getAll('pref_rooms').map(Number) },
        spread: fd.get('spread') || 'even', min_gap_days: Math.max(1, Math.min(3, +fd.get('min_gap_days') || 1)), gap_strict: fd.get('gap_strict') === 'on',
        paired: fd.get('paired') === 'on', paired_strict: fd.get('paired_strict') === 'on', slot_scores: dlg._getGrid(),
      };
      if (id) Object.assign(byId(p.config.lessons, +id), data); else p.config.lessons.push({ ...newLesson(p.config), ...data, id: nextId(p.config.lessons) });
    }),
  });
}
register({
  'lesson-add': () => edit(null), 'lesson-edit': d => edit(d.id),
  'lesson-del': d => removeWithUndo({ title: 'Удалить занятие?', text: 'Закрепления этого занятия тоже будут убраны.', apply: c => { c.lessons = c.lessons.filter(l => l.id !== +d.id); } }),
});
