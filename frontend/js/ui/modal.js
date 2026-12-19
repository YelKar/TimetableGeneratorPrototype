import { h } from '../utils.js';
import { icon } from './icons.js';
import { wireComponents } from './components.js';

/** Модальное окно с формой. onSubmit(formData, dialog) → false оставляет окно открытым. */
export function openModal({ title, subtitle = '', body, submitLabel = 'Сохранить', cancelLabel = 'Отмена', onSubmit = null,
  onMount = null, size = 'md', footerLeft = '', danger = false, hideFooter = false }) {
  const dlg = document.createElement('dialog');
  dlg.className = `modal modal-${size}`;
  dlg.innerHTML = String(h`
    <form class="modal-card" method="dialog" novalidate>
      <div class="modal-head"><div><h2>${title}</h2>${subtitle ? h`<p class="note">${subtitle}</p>` : ''}</div>
        <span class="spacer"></span><button type="button" class="icon-btn" data-close aria-label="Закрыть">${icon('x')}</button></div>
      <div class="modal-body">${body}</div>
      ${hideFooter ? '' : h`<div class="modal-foot"><span class="left">${footerLeft}</span>
        <button type="button" class="btn" data-close>${cancelLabel}</button>
        ${onSubmit ? h`<button type="submit" class="btn ${danger ? 'btn-dark' : 'btn-primary'}">${submitLabel}</button>` : ''}</div>`}
    </form>`);
  document.body.appendChild(dlg);
  const form = dlg.querySelector('form');
  const close = () => { try { dlg.close(); } catch { /* уже закрыт */ } dlg.remove(); };
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) close(); });
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!onSubmit) return;
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const res = await onSubmit(new FormData(form), dlg);
    if (res !== false) close();
  });
  wireComponents(dlg);
  dlg.showModal();
  if (onMount) onMount(dlg, close);
  const first = dlg.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea');
  if (first && !dlg.querySelector('[data-no-autofocus]')) first.focus();
  return { dlg, close };
}

export function confirmDialog({ title, text, confirmLabel = 'Удалить', danger = true }) {
  return new Promise(resolve => {
    let done = false;
    const { dlg } = openModal({
      title, body: h`<p>${text}</p>`, submitLabel: confirmLabel, danger, size: 'sm',
      onSubmit: () => { done = true; resolve(true); },
    });
    dlg.addEventListener('close', () => { if (!done) resolve(false); });
    new MutationObserver((_, obs) => { if (!dlg.isConnected) { obs.disconnect(); if (!done) resolve(false); } })
      .observe(document.body, { childList: true });
  });
}

/** Всплывающее меню рядом с кнопкой. items: [{label, icon, action, data}] | 'hr' */
export function openMenu(anchor, items) {
  document.querySelectorAll('.menu').forEach(m => m.remove());
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map((it, i) => it === 'hr' ? '<hr>' : String(h`<button type="button" data-i="${i}">${it.icon ? icon(it.icon) : ''}${it.label}</button>`)).join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = `${r.bottom + window.scrollY + 6}px`;
  m.style.left = `${Math.max(8, Math.min(r.left + window.scrollX, window.innerWidth - 250))}px`;
  const off = () => { m.remove(); document.removeEventListener('click', onDoc, true); };
  const onDoc = e => { if (!m.contains(e.target)) off(); };
  setTimeout(() => document.addEventListener('click', onDoc, true));
  m.addEventListener('click', e => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    off(); items[+b.dataset.i].run();
  });
}
