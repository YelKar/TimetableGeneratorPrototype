import { h } from '../utils.js';
let box;
export function toast(text, { kind = 'info', action = null, ms = 4200 } = {}) {
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = String(h`<span>${text}</span>${action ? h`<button type="button">${action.label}</button>` : ''}`);
  if (action) el.querySelector('button').onclick = () => { action.fn(); el.remove(); };
  box.appendChild(el);
  setTimeout(() => el.remove(), ms);
}
