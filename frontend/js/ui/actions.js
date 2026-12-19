// Делегирование событий: элементы объявляют data-action="имя", модули регистрируют обработчики.
const registry = {};
export const register = handlers => Object.assign(registry, handlers);
export function initActions() {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = registry[el.dataset.action];
    if (fn) { fn(el.dataset, el, e); }
  });
  document.addEventListener('input', e => {
    if (e.target.matches('[data-search]')) filterRows(e.target);
  });
  document.addEventListener('change', e => {
    const el = e.target.closest('[data-change]');
    if (el && registry[el.dataset.change]) registry[el.dataset.change](el.dataset, el, e);
  });
}
function filterRows(input) {
  const q = input.value.trim().toLowerCase();
  const root = input.closest('.view') || document;
  root.querySelectorAll('[data-row]').forEach(r => { r.classList.toggle('hidden', !!q && !r.dataset.row.includes(q)); });
}
