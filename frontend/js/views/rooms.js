import { h, byId, nextId, raw } from '../utils.js';
import { commit } from '../store.js';
import { entityView, fieldBox, stepper, tagPicker, tagBadges } from '../ui/components.js';
import { openModal } from '../ui/modal.js';
import { register } from '../ui/actions.js';
import { newRoom } from '../domain/model.js';
import { cfg, knownTags, removeWithUndo } from './shared.js';

const scoreBadge = s => s > 0 ? h`<span class="badge orange">+${s} награда</span>` : s < 0 ? h`<span class="badge dark">${s} штраф</span>` : h`<span class="muted">—</span>`;

export const render = () => entityView({
  addLabel: 'Добавить аудиторию', addAction: 'room-add', editAction: 'room-edit', deleteAction: 'room-del',
  columns: ['Аудитория', 'Вместимость', 'Теги', 'Приоритет', 'Особенности'], items: cfg().rooms,
  searchOf: r => `${r.name} ${r.tags.join(' ')}`,
  rowCells: r => [r.name, `${r.capacity} чел.`, tagBadges(r.tags), scoreBadge(r.score), r.dedicated ? h`<span class="badge">Специализированная</span>` : ''],
  empty: { title: 'Аудиторий пока нет', text: 'Добавьте аудитории с вместимостью и тегами (проектор, компьютерный класс…).' },
});

function edit(id) {
  const r = id ? byId(cfg().rooms, +id) : newRoom(cfg());
  openModal({
    title: id ? 'Аудитория' : 'Новая аудитория',
    body: h`<div class="grid-2">
        ${fieldBox('Название', h`<input class="input" name="name" value="${r.name}" required placeholder="Например, 202">`)}
        ${fieldBox('Вместимость', stepper('capacity', r.capacity, { min: 1, max: 1000 }), 'Сколько человек помещается.')}</div>
      ${fieldBox('Теги', tagPicker('tags', r.tags, knownTags(cfg())), 'Особенности аудитории. Нужный тег можно потребовать у предмета или занятия. Новый тег — введите и нажмите Enter.')}
      ${fieldBox('Штраф или награда', stepper('score', r.score, { min: -10, max: 10 }), 'Положительное число — аудитория предпочтительнее, отрицательное — её лучше избегать (например, далеко от других).')}
      <label class="switch"><input type="checkbox" name="dedicated" ${r.dedicated ? raw('checked') : ''}> Специализированная аудитория</label>
      <p class="note" style="margin-top:-10px">Занятия без нужных тегов сюда не попадут. Подходит для спортзала или лаборатории.</p>`,
    onSubmit: fd => commit(p => {
      const data = { name: fd.get('name').trim(), capacity: Math.max(1, +fd.get('capacity') || 1), tags: fd.getAll('tags'),
        dedicated: fd.get('dedicated') === 'on', score: Math.max(-10, Math.min(10, +fd.get('score') || 0)) };
      if (id) Object.assign(byId(p.config.rooms, +id), data); else p.config.rooms.push({ id: nextId(p.config.rooms), ...data });
    }),
  });
}
register({
  'room-add': () => edit(null), 'room-edit': d => edit(d.id),
  'room-del': d => removeWithUndo({ title: 'Удалить аудиторию?', text: 'Закрепления в этой аудитории и ссылки на неё в условиях занятий будут убраны.', apply: c => { c.rooms = c.rooms.filter(r => r.id !== +d.id); } }),
});
