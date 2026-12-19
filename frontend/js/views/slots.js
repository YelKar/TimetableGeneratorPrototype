import { h, nextId } from '../utils.js';
import { commit } from '../store.js';
import { icon } from '../ui/icons.js';
import { openModal } from '../ui/modal.js';
import { register } from '../ui/actions.js';
import { cfg, removeWithUndo } from './shared.js';

const rows = () => cfg().slots.map(s => h`<tr data-slot="${s.id}">
  <td><input class="input sm" value="${s.name}" data-change="slot-field" data-id="${s.id}" data-field="name" aria-label="Название слота"></td>
  <td style="width:130px"><input class="input sm" type="time" value="${s.start}" data-change="slot-field" data-id="${s.id}" data-field="start" aria-label="Начало"></td>
  <td style="width:130px"><input class="input sm" type="time" value="${s.end}" data-change="slot-field" data-id="${s.id}" data-field="end" aria-label="Конец"></td>
  <td class="row-actions"><button class="icon-btn danger" data-action="slot-del" data-id="${s.id}" aria-label="Удалить слот">${icon('trash')}</button></td></tr>`);
const body = () => h`<table class="table slots-table"><thead><tr><th>Название</th><th>Начало</th><th>Конец</th><th></th></tr></thead><tbody>${rows()}</tbody></table>
  <div><button class="btn btn-sm" data-action="slot-add">${icon('plus')} Добавить слот</button></div>
  <p class="note">Правки сохраняются сразу. Порядок слотов в дне задаёт, какие пары идут подряд и что считается «окном»; слоты сортируются по времени начала.</p>`;

let current = null;
const redraw = () => { if (current?.dlg.isConnected) current.dlg.querySelector('.modal-body').innerHTML = String(body()); };

export function openSlotsModal() {
  current = openModal({ title: 'Слоты', subtitle: 'Время пар в течение дня', size: 'md', cancelLabel: 'Готово', body: body() });
}

register({
  'slots-open': openSlotsModal,
  'slot-add': () => {
    const last = cfg().slots.at(-1);
    commit(p => p.config.slots.push({ id: nextId(p.config.slots), name: `${p.config.slots.length + 1} пара`, start: last?.end || '09:00', end: last?.end || '10:30', penalty: 0 }));
    redraw();
  },
  'slot-field': (d, el) => {
    commit(p => { const s = p.config.slots.find(x => x.id === +d.id); if (s) s[d.field] = d.field === 'name' ? el.value.trim() || s.name : el.value; if (d.field === 'start') p.config.slots.sort((a, b) => a.start.localeCompare(b.start)); });
    if (d.field === 'start') redraw();
  },
  'slot-del': async d => {
    if (cfg().slots.length <= 1) return;
    await removeWithUndo({ title: 'Удалить слот?', text: 'Оценки времени и закрепления на этот слот тоже исчезнут.', apply: c => { c.slots = c.slots.filter(s => s.id !== +d.id); } });
    redraw();
  },
});
