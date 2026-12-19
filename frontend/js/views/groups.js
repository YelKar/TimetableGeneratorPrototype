import { h, byId, nextId, pluralize } from '../utils.js';
import { commit } from '../store.js';
import { entityView, fieldBox, stepper } from '../ui/components.js';
import { openModal } from '../ui/modal.js';
import { register } from '../ui/actions.js';
import { newGroup } from '../domain/model.js';
import { cfg, removeWithUndo } from './shared.js';

export const render = () => entityView({
  addLabel: 'Добавить группу', addAction: 'group-add', editAction: 'group-edit', deleteAction: 'group-del',
  columns: ['Группа', 'Количество студентов', 'Занятий в нагрузке'], items: cfg().groups, searchOf: g => g.name,
  rowCells: g => [g.name, g.size, cfg().lessons.filter(l => l.group_id === g.id).length],
  empty: { title: 'Групп пока нет', text: 'Группа нужна, чтобы подбирать аудитории по вместимости.' },
});

function edit(id) {
  const g = id ? byId(cfg().groups, +id) : newGroup(cfg(), { name: '' });
  openModal({
    title: id ? 'Группа' : 'Новая группа', size: 'sm',
    body: h`${fieldBox('Название', h`<input class="input" name="name" value="${g.name}" required placeholder="Например, ИС-21">`)}
      ${fieldBox('Количество студентов', stepper('size', g.size, { min: 1, max: 500 }), 'Аудитория должна вмещать всю группу.')}`,
    onSubmit: fd => commit(p => {
      const data = { name: fd.get('name').trim(), size: Math.max(1, +fd.get('size') || 1) };
      if (id) Object.assign(byId(p.config.groups, +id), data); else p.config.groups.push({ id: nextId(p.config.groups), ...data });
    }),
  });
}
register({
  'group-add': () => edit(null), 'group-edit': d => edit(d.id),
  'group-del': d => {
    const n = cfg().lessons.filter(l => l.group_id === +d.id).length;
    removeWithUndo({ title: 'Удалить группу?', text: n ? `Вместе с группой удалится ${n} ${pluralize(n, ['занятие', 'занятия', 'занятий'])} из нагрузки.` : 'Группа будет удалена.', apply: c => { c.groups = c.groups.filter(g => g.id !== +d.id); } });
  },
});
