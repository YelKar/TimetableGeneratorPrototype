import { h } from '../utils.js';
import { nextId, byId } from '../utils.js';
import { commit } from '../store.js';
import { entityView, fieldBox } from '../ui/components.js';
import { openModal } from '../ui/modal.js';
import { register } from '../ui/actions.js';
import { cfg, removeWithUndo } from './shared.js';

export const render = () => entityView({
  addLabel: 'Добавить звонок', addAction: 'slot-add', editAction: 'slot-edit', deleteAction: 'slot-del',
  columns: ['Название', 'Начало', 'Конец'], items: cfg().slots, searchOf: s => s.name,
  rowCells: s => [s.name, s.start, s.end],
  empty: { title: 'Нет звонков', text: 'Добавьте время пар: например, 4 пары в день.' },
});

function edit(id) {
  const s = id ? byId(cfg().slots, +id) : { name: `${cfg().slots.length + 1} пара`, start: '16:00', end: '17:30' };
  openModal({
    title: id ? 'Звонок' : 'Новый звонок', size: 'sm',
    body: h`${fieldBox('Название', h`<input class="input" name="name" value="${s.name}" required>`)}
      <div class="grid-2">${fieldBox('Начало', h`<input class="input" type="time" name="start" value="${s.start}" required>`)}
      ${fieldBox('Конец', h`<input class="input" type="time" name="end" value="${s.end}" required>`)}</div>
      <p class="note">Порядок звонков определяет, какие пары идут подряд и что считать «окном».</p>`,
    onSubmit: fd => commit(p => {
      const data = { name: fd.get('name').trim(), start: fd.get('start'), end: fd.get('end') };
      if (id) Object.assign(byId(p.config.slots, +id), data);
      else p.config.slots.push({ id: nextId(p.config.slots), ...data });
      p.config.slots.sort((a, b) => a.start.localeCompare(b.start));
    }),
  });
}
register({
  'slot-add': () => edit(null), 'slot-edit': d => edit(d.id),
  'slot-del': d => {
    if (cfg().slots.length <= 1) return;
    removeWithUndo({ title: 'Удалить звонок?', text: 'Оценки времени и закрепления на этот звонок тоже исчезнут.', apply: c => { c.slots = c.slots.filter(s => s.id !== +d.id); } });
  },
});
