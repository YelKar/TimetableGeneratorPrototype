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

/** Выбор из многих вариантов (аудитории): компактное поле + всплывающий список с поиском. */
export const multiPicker = (name, options, selected, { placeholder = 'Любые', searchPlaceholder = 'Найти…' } = {}) => {
  const sel = new Set(selected.map(String));
  const names = options.filter(o => sel.has(String(o[0]))).map(o => o[1]);
  const label = !names.length ? placeholder : names.length <= 2 ? names.join(', ') : `Выбрано: ${names.length}`;
  return h`<div class="picker" data-picker="${name}" data-placeholder="${placeholder}">
    ${[...sel].map(v => h`<input type="hidden" name="${name}" value="${v}">`)}
    <button type="button" class="picker-trigger" data-picker-toggle><span data-picker-label>${label}</span>${icon('chevron')}</button>
    <div class="picker-pop hidden">
      <input class="input sm" data-picker-search placeholder="${searchPlaceholder}" autocomplete="off">
      <div class="picker-list">${options.length ? options.map(([v, l, sub]) => h`<label class="picker-item" data-text="${`${l} ${sub || ''}`.toLowerCase()}">
        <input type="checkbox" data-picker-opt value="${v}" ${sel.has(String(v)) ? raw('checked') : ''}><span class="pi-name">${l}</span>${sub ? h`<span class="note">${sub}</span>` : ''}</label>`) : h`<div class="note" style="padding:8px">Нет вариантов</div>`}</div>
      <div class="picker-foot"><button type="button" class="btn btn-sm btn-ghost" data-picker-clear>Сбросить</button><span class="spacer"></span><button type="button" class="btn btn-sm" data-picker-close>Готово</button></div>
    </div></div>`;
};

function syncPicker(picker) {
  const name = picker.dataset.picker, checked = [...picker.querySelectorAll('[data-picker-opt]:checked')];
  picker.querySelectorAll('input[type=hidden]').forEach(i => i.remove());
  const trigger = picker.querySelector('[data-picker-toggle]');
  checked.forEach(c => trigger.insertAdjacentHTML('beforebegin', `<input type="hidden" name="${esc(name)}" value="${esc(c.value)}">`));
  const names = checked.map(c => c.closest('.picker-item').querySelector('.pi-name').textContent);
  picker.querySelector('[data-picker-label]').textContent = !names.length ? picker.dataset.placeholder : names.length <= 2 ? names.join(', ') : `Выбрано: ${names.length}`;
  picker.dispatchEvent(new CustomEvent('pickerchange', { bubbles: true, detail: { name, values: checked.map(c => c.value) } }));
}
function togglePopover(picker, force) {
  const pop = picker.querySelector('.picker-pop'), open = force ?? pop.classList.contains('hidden');
  document.querySelectorAll('.picker-pop:not(.hidden)').forEach(p => { if (p !== pop) p.classList.add('hidden'); });
  pop.classList.toggle('hidden', !open);
  if (!open) return;
  const r = picker.querySelector('.picker-trigger').getBoundingClientRect();
  const below = window.innerHeight - r.bottom - 12, h = 330;
  Object.assign(pop.style, { width: `${Math.max(r.width, 260)}px`, left: `${r.left}px`, top: below >= h ? `${r.bottom + 4}px` : `${Math.max(8, r.top - h - 4)}px` });
  pop.querySelector('[data-picker-search]').focus();
}

/** Подключает поведение компонентов внутри контейнера (степперы, новые теги, выбор аудиторий) */
let pickerCloserBound = false;
export function wireComponents(root) {
  if (!pickerCloserBound) {
    pickerCloserBound = true;
    document.addEventListener('click', e => { if (!e.target.closest('.picker')) document.querySelectorAll('.picker-pop:not(.hidden)').forEach(p => p.classList.add('hidden')); });
  }
  root.addEventListener('click', e => {
    const picker = e.target.closest('.picker');
    if (picker) {
      if (e.target.closest('[data-picker-toggle]')) togglePopover(picker);
      else if (e.target.closest('[data-picker-close]')) togglePopover(picker, false);
      else if (e.target.closest('[data-picker-clear]')) { picker.querySelectorAll('[data-picker-opt]').forEach(c => { c.checked = false; }); syncPicker(picker); }
      return;
    }
    const b = e.target.closest('[data-step-dir]'); if (!b) return;
    const box = b.closest('[data-stepper]'), inp = box.querySelector('input');
    const min = +box.dataset.min, max = +box.dataset.max, step = +box.dataset.step;
    inp.value = Math.max(min, Math.min(max, (+inp.value || 0) + step * +b.dataset.stepDir));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
  root.addEventListener('change', e => { if (e.target.matches('[data-picker-opt]')) syncPicker(e.target.closest('.picker')); });
  root.addEventListener('input', e => {
    if (!e.target.matches('[data-picker-search]')) return;
    const q = e.target.value.trim().toLowerCase();
    e.target.closest('.picker').querySelectorAll('.picker-item').forEach(i => i.classList.toggle('hidden', !!q && !i.dataset.text.includes(q)));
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
