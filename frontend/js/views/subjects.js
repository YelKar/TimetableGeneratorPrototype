import { h, byId, nextId, pluralize } from '../utils.js';
import { DAYS } from '../config.js';
import { commit } from '../store.js';
import { entityView, fieldBox, tagPicker, tagBadges, dayChips } from '../ui/components.js';
import { openModal } from '../ui/modal.js';
import { register } from '../ui/actions.js';
import { newSubject } from '../domain/model.js';
import { cfg, knownTags, removeWithUndo } from './shared.js';

export const render = () => entityView({
  addLabel: 'Добавить предмет', addAction: 'subject-add', editAction: 'subject-edit', deleteAction: 'subject-del',
  columns: ['Предмет', 'Требования к аудитории', 'Дни недели', 'Занятий'], items: cfg().subjects,
  searchOf: s => s.name,
  rowCells: s => [s.name, tagBadges(s.required_tags), s.allowed_days.length ? s.allowed_days.map(d => DAYS[d]).join(', ') : h`<span class="muted">любые</span>`,
    cfg().lessons.filter(l => l.subject_id === s.id).length],
  empty: { title: 'Предметов пока нет', text: 'Предмет — это название дисциплины. Группа и преподаватель задаются в «Занятиях».' },
});

function edit(id) {
  const s = id ? byId(cfg().subjects, +id) : newSubject(cfg());
  openModal({
    title: id ? 'Предмет' : 'Новый предмет',
    body: h`${fieldBox('Название', h`<input class="input" name="name" value="${s.name}" required placeholder="Например, Физкультура">`)}
      ${fieldBox('Нужные теги аудитории', tagPicker('tags', s.required_tags, knownTags(cfg())), 'Аудитория должна иметь все отмеченные теги. Например, для информатики — «Компьютерный».')}
      ${fieldBox('Проводить только в дни', dayChips('days', cfg().days, s.allowed_days), 'Если ничего не выбрано — в любой день.')}`,
    onSubmit: fd => commit(p => {
      const data = { name: fd.get('name').trim(), required_tags: fd.getAll('tags'), allowed_days: fd.getAll('days').map(Number).sort() };
      if (id) Object.assign(byId(p.config.subjects, +id), data); else p.config.subjects.push({ id: nextId(p.config.subjects), ...data });
    }),
  });
}
register({
  'subject-add': () => edit(null), 'subject-edit': d => edit(d.id),
  'subject-del': d => {
    const n = cfg().lessons.filter(l => l.subject_id === +d.id).length;
    removeWithUndo({ title: 'Удалить предмет?', text: n ? `Вместе с ним удалится ${n} ${pluralize(n, ['занятие', 'занятия', 'занятий'])} из нагрузки.` : 'Предмет будет удалён.', apply: c => { c.subjects = c.subjects.filter(s => s.id !== +d.id); } });
  },
});
