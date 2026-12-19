import { h, byId, nextId, pluralize, raw } from '../utils.js';
import { commit } from '../store.js';
import { entityView, fieldBox } from '../ui/components.js';
import { openModal } from '../ui/modal.js';
import { mountScoreGrid } from '../ui/score-grid.js';
import { register } from '../ui/actions.js';
import { newTeacher } from '../domain/model.js';
import { cfg, num, removeWithUndo } from './shared.js';

function scoreSummary(t) {
  const n = k => t.scores.filter(s => s.score === k).length;
  const parts = [[0, 'dark', 'занят'], [1, '', 'не жел.'], [3, 'orange', 'желат.']].filter(([k]) => n(k));
  return parts.length ? h`<div class="chips">${parts.map(([k, cls, l]) => h`<span class="badge ${cls}">${l}: ${n(k)}</span>`)}</div>` : h`<span class="muted">без пожеланий</span>`;
}

export const render = () => entityView({
  addLabel: 'Добавить преподавателя', addAction: 'teacher-add', editAction: 'teacher-edit', deleteAction: 'teacher-del',
  columns: ['Преподаватель', 'Занятий', 'Макс. пар в день', 'Оценки времени'], items: cfg().teachers, searchOf: t => t.name,
  rowCells: t => [t.name, cfg().lessons.filter(l => l.teacher_id === t.id).length, t.max_per_day ?? h`<span class="muted">без лимита</span>`, scoreSummary(t)],
  empty: { title: 'Преподавателей пока нет', text: 'Добавьте преподавателей и отметьте, когда им удобно работать.' },
});

function edit(id) {
  const c = cfg(), t = id ? byId(c.teachers, +id) : newTeacher(c);
  let grid;
  openModal({
    title: id ? 'Преподаватель' : 'Новый преподаватель', size: 'lg',
    body: h`<div class="grid-2">${fieldBox('ФИО', h`<input class="input" name="name" value="${t.name}" required placeholder="Иванов И. И.">`)}
        ${fieldBox('Максимум пар в день', h`<input class="input" type="number" min="1" name="max_per_day" value="${t.max_per_day ?? ''}" placeholder="без лимита">`, 'Жёсткое ограничение. Пусто — без лимита.')}</div>
      <div><div class="sub-title" style="margin-bottom:8px">Когда удобно работать</div>
        <div data-grid data-no-autofocus></div>
        <div class="row" style="margin-top:10px"><button type="button" class="btn btn-sm" data-only-desired>Только желательные</button>
        <button type="button" class="btn btn-sm btn-ghost" data-reset>Сбросить всё</button></div>
        <p class="note" style="margin-top:6px">«Только желательные»: всё, что не отмечено оранжевым, станет «Занят».</p></div>`,
    onMount: dlg => {
      grid = mountScoreGrid(dlg.querySelector('[data-grid]'), { days: c.days, slots: c.slots, scores: t.scores });
      dlg.querySelector('[data-only-desired]').onclick = () => grid.onlyDesired();
      dlg.querySelector('[data-reset]').onclick = () => grid.reset();
    },
    onSubmit: fd => commit(p => {
      const data = { name: fd.get('name').trim(), max_per_day: num(fd.get('max_per_day')), scores: grid.get() };
      if (id) Object.assign(byId(p.config.teachers, +id), data); else p.config.teachers.push({ ...newTeacher(p.config), ...data, id: nextId(p.config.teachers) });
    }),
  });
}
register({
  'teacher-add': () => edit(null), 'teacher-edit': d => edit(d.id),
  'teacher-del': d => {
    const n = cfg().lessons.filter(l => l.teacher_id === +d.id).length;
    removeWithUndo({ title: 'Удалить преподавателя?', text: n ? `Вместе с ним удалится ${n} ${pluralize(n, ['занятие', 'занятия', 'занятий'])} из нагрузки.` : 'Преподаватель будет удалён.', apply: c => { c.teachers = c.teachers.filter(t => t.id !== +d.id); } });
  },
});
