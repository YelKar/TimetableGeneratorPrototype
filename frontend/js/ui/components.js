// Мелкие переиспользуемые UI-компоненты (возвращают Raw-HTML)
import { h, raw, esc, uniq } from '../utils.js';
import { icon } from './icons.js';
import { DAYS } from '../config.js';

export const fieldBox = (label, control, hint = '') =>
  h`<div class="field"><label>${label}</label>${control}${hint ? h`<span class="note">${hint}</span>` : ''}</div>`;

export const stepper = (name, value, { min = 0, max = 99, step = 1 } = {}) => h`
  <div class="stepper" data-stepper data-min="${min}" data-max="${max}" data-step="${step}">
    <button type="button" data-step-dir="-1" aria-label="Меньше">−</button>
    <input type="number" name="${name}" value="${value}" min="${min}" max="${max}" step="${step}">
    <button type="button" data-step-dir="1" aria-label="Больше">+</button></div>`;

export const selectBox = (name, options, value, attrs = '') => h`
  <select class="select" name="${name}" ${raw(attrs)}>${options.map(([v, l]) => h`<option value="${v}" ${String(v) === String(value) ? raw('selected') : ''}>${l}</option>`)}</select>`;

/** Чипы-переключатели (чекбоксы): дни недели, аудитории и т.д. */
export const chipChecks = (name, options, selected) => h`
  <div class="chips">${options.map(([v, l]) => h`<label class="chip"><input type="checkbox" name="${name}" value="${v}" ${selected.map(String).includes(String(v)) ? raw('checked') : ''}>${l}</label>`)}</div>`;

export const dayChips = (name, days, selected) => chipChecks(name, DAYS.slice(0, days).map((d, i) => [i, d]), selected);

/** Выбор тегов: известные теги как чипы + поле для нового тега */
export const tagPicker = (name, selected, known) => {
  const all = uniq([...known, ...selected]);
  return h`<div class="chips tagpicker" data-tagpicker="${name}">
    ${all.map(t => h`<label class="chip"><input type="checkbox" name="${name}" value="${t}" ${selected.includes(t) ? raw('checked') : ''}>${t}</label>`)}
    <input class="chip-input" placeholder="+ новый тег" data-tag-new maxlength="30"></div>`;
};

export const tagBadges = tags => tags?.length ? h`<div class="chips">${tags.map(t => h`<span class="chip static">${t}</span>`)}</div>` : h`<span class="muted">—</span>`;

export const emptyState = (title, text, actionHtml = '') => h`<div class="empty"><h3>${title}</h3><p>${text}</p>${actionHtml}</div>`;

/** Таблица сущностей в стиле референса: поиск + кнопка «Добавить» + строки с действиями */
export function entityView({ addLabel, addAction, columns, items, rowCells, searchOf, editAction, deleteAction, empty }) {
  if (!items.length) {
    return h`<div class="view">${empty ? emptyState(empty.title, empty.text, h`<button class="btn btn-primary" data-action="${addAction}">${icon('plus')} ${addLabel}</button>`) : ''}</div>`;
  }
  return h`<div class="view">
    <div class="toolbar">
      <label class="search">${icon('search')}<input data-search placeholder="Поиск…" aria-label="Поиск"></label>
      <span class="spacer"></span>
      <button class="btn btn-primary" data-action="${addAction}">${icon('plus')} ${addLabel}</button>
    </div>
    <div class="table-wrap"><table class="table">
      <thead><tr>${columns.map(c => h`<th>${c}</th>`)}<th></th></tr></thead>
      <tbody>${items.map(it => h`<tr data-row="${searchOf(it).toLowerCase()}" data-action="${editAction}" data-id="${it.id}">
        ${rowCells(it).map(c => h`<td>${c}</td>`)}
        <td class="row-actions"><button class="icon-btn" data-action="${editAction}" data-id="${it.id}" aria-label="Изменить">${icon('pencil')}</button>
        <button class="icon-btn danger" data-action="${deleteAction}" data-id="${it.id}" aria-label="Удалить">${icon('trash')}</button></td></tr>`)}</tbody>
    </table></div></div>`;
}

/** Подключает поведение компонентов внутри контейнера (степперы, новые теги) */
export function wireComponents(root) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-step-dir]'); if (!b) return;
    const box = b.closest('[data-stepper]'), inp = box.querySelector('input');
    const min = +box.dataset.min, max = +box.dataset.max, step = +box.dataset.step;
    inp.value = Math.max(min, Math.min(max, (+inp.value || 0) + step * +b.dataset.stepDir));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
  root.addEventListener('keydown', e => {
    const inp = e.target.closest('[data-tag-new]');
    if (!inp || (e.key !== 'Enter' && e.key !== ',')) return;
    e.preventDefault();
    const v = inp.value.trim().replace(/,/g, '');
    if (!v) return;
    const picker = inp.closest('[data-tagpicker]'), name = picker.dataset.tagpicker;
    const exists = [...picker.querySelectorAll('input[type=checkbox]')].find(c => c.value.toLowerCase() === v.toLowerCase());
    if (exists) exists.checked = true;
    else inp.insertAdjacentHTML('beforebegin', `<label class="chip"><input type="checkbox" name="${esc(name)}" value="${esc(v)}" checked>${esc(v)}</label>`);
    inp.value = '';
  });
}
