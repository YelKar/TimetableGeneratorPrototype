// Сетка оценок времени 0–3 с «кистью». Используется в окне преподавателя, в занятии и на странице формы.
import { h, raw } from '../utils.js';
import { DAYS, SCORES } from '../config.js';

/**
 * mountScoreGrid(el, { days, slots, scores:[{day,slot_id,score}], zeroAllowed, onChange })
 * → { get(): [{day,slot_id,score}] (только оценки ≠ 2), set(list), reset() }
 */
export function mountScoreGrid(el, { days, slots, scores = [], zeroAllowed = true, onChange = () => {}, compact = false }) {
  const map = new Map(scores.map(s => [`${s.day}:${s.slot_id}`, s.score]));
  let brush = 3, painting = false;
  const val = (d, sid) => map.get(`${d}:${sid}`) ?? 2;
  const paint = (d, sid) => { if (brush === 2) map.delete(`${d}:${sid}`); else map.set(`${d}:${sid}`, brush); };
  const levels = zeroAllowed ? [3, 2, 1, 0] : [3, 2, 1];

  function draw() {
    el.innerHTML = String(h`
      <div class="score-tools">
        <span class="label">Кисть:</span>
        ${levels.map(l => h`<button type="button" class="brush ${brush === l ? 'active' : ''}" data-brush="${l}"><span class="swatch score-${l}"></span>${SCORES[l].label}</button>`)}
      </div>
      <div class="table-wrap"><table class="score-grid"><thead><tr><th></th>
        ${Array.from({ length: days }, (_, d) => h`<th class="hd" data-col="${d}" title="Закрасить весь день">${DAYS[d]}</th>`)}</tr></thead>
        <tbody>${slots.map(s => h`<tr><th class="hd rowhd" data-row="${s.id}" title="Закрасить эту пару во всех днях">${s.name}<br><span class="note">${s.start}</span></th>
          ${Array.from({ length: days }, (_, d) => { const v = val(d, s.id); return h`<td><div class="score-cell score-${v}" data-d="${d}" data-s="${s.id}" title="${SCORES[v].label}">${SCORES[v].short}</div></td>`; })}</tr>`)}</tbody></table></div>
      <p class="note" style="margin-top:8px">Выберите кисть и закрашивайте клетки (можно вести мышью). Клик по названию дня или пары закрашивает весь день или всю пару. Занят — пары ставить нельзя.</p>`);
  }
  function refreshCell(c) { const v = val(+c.dataset.d, +c.dataset.s); c.className = `score-cell score-${v}`; c.textContent = SCORES[v].short; c.title = SCORES[v].label; }
  function paintCell(c) { paint(+c.dataset.d, +c.dataset.s); refreshCell(c); }

  el.addEventListener('pointerdown', e => {
    const c = e.target.closest('.score-cell');
    if (c) { painting = true; paintCell(c); e.preventDefault(); }
  });
  el.addEventListener('pointerover', e => { if (!painting) return; const c = e.target.closest('.score-cell'); if (c) paintCell(c); });
  window.addEventListener('pointerup', () => { if (painting) { painting = false; onChange(api.get()); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-brush]');
    if (b) { brush = +b.dataset.brush; el.querySelectorAll('[data-brush]').forEach(x => x.classList.toggle('active', +x.dataset.brush === brush)); return; }
    const col = e.target.closest('[data-col]'), row = e.target.closest('[data-row]');
    if (col) { slots.forEach(s => paint(+col.dataset.col, s.id)); draw(); onChange(api.get()); }
    if (row) { for (let d = 0; d < days; d++) paint(d, +row.dataset.row); draw(); onChange(api.get()); }
  });

  const api = {
    get: () => [...map.entries()].map(([k, score]) => { const [d, s] = k.split(':').map(Number); return { day: d, slot_id: s, score }; }),
    set(list) { map.clear(); list.forEach(s => map.set(`${s.day}:${s.slot_id}`, s.score)); draw(); onChange(api.get()); },
    onlyDesired() { // всё, что не «желательно», становится «занят»
      const desired = new Set([...map.entries()].filter(([, v]) => v === 3).map(([k]) => k));
      map.clear();
      for (let d = 0; d < days; d++) slots.forEach(s => { const k = `${d}:${s.id}`; map.set(k, desired.has(k) ? 3 : 0); });
      draw(); onChange(api.get());
    },
    reset() { map.clear(); draw(); onChange(api.get()); },
  };
  draw();
  return api;
}
