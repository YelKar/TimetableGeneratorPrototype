import { h, raw, byId } from '../utils.js';
import { DAYS } from '../config.js';
import { commit, isDirty, state } from '../store.js';
import { emptyState } from '../ui/components.js';
import { icon, pinIcon } from '../ui/icons.js';
import { openModal } from '../ui/modal.js';
import { register } from '../ui/actions.js';
import { calcStats, eligibleRooms, findConflicts, pinKey, roomProblems, toPin } from '../domain/rules.js';
import { runGeneration } from '../generation.js';

const MODES = { group: 'По группам', teacher: 'По преподавателям', room: 'По аудиториям' };
let dragUid = null;

export function render() {
  const p = state.project, ui = state.ui, c = p.config, r = p.result;
  if (!r) {
    return h`<div class="view">${emptyState('Расписания ещё нет', 'Задайте условия на соседних вкладках и нажмите «Сгенерировать».',
      h`<button class="btn btn-primary" data-action="gen-first">${icon('play')} Сгенерировать</button>`)}</div>`;
  }
  const m = r.meta, conflicts = findConflicts(c, r), nConf = Object.keys(conflicts).length, st = calcStats(c, r), dirty = isDirty();
  const lists = { group: m.groups, teacher: m.teachers, room: m.rooms };
  const list = lists[ui.mode];
  if (!list.some(e => e.id === ui.entity)) ui.entity = list[0]?.id ?? null;
  const pinned = new Set(c.pins.map(pinKey));
  const items = r.schedule.filter(a => a[ui.mode + '_id'] === ui.entity);

  const grid = h`<div class="sch-wrap"><table class="sch"><thead><tr><th></th>${m.day_names.map(d => h`<th>${d}</th>`)}</tr></thead><tbody>
    ${m.slots.map(s => h`<tr><td class="slot"><b>${s.name}</b><div class="note">${s.start}–${s.end}</div></td>
      ${m.day_names.map((_, d) => h`<td data-drop data-day="${d}" data-slot="${s.id}"><div class="cell-stack">${items.filter(a => a.day === d && a.slot_id === s.id).map(a => card(a, conflicts[a.uid], pinned.has(pinKey(a))))}</div></td>`)}</tr>`)}
  </tbody></table></div>`;

  return h`<div class="view">
    ${dirty ? h`<div class="banner warn row"><span>Условия или расписание изменились. Нажмите «Обновить» — расписание пересчитается, уже стоящие пары по возможности останутся на местах.</span>
      <span class="spacer"></span><button class="btn btn-primary btn-sm" data-action="gen-update" ${ui.loading ? raw('disabled') : ''}>${icon('refresh')} Обновить</button></div>` : ''}
    <div class="sch-toolbar">
      <div class="segmented">${Object.entries(MODES).map(([k, t]) => h`<button type="button" class="${ui.mode === k ? 'active' : ''}" data-action="sch-mode" data-mode="${k}">${t}</button>`)}</div>
      <select class="select sm" style="width:auto;min-width:180px" data-change="sch-entity" aria-label="Что показать">${list.map(e => h`<option value="${e.id}" ${e.id === ui.entity ? raw('selected') : ''}>${e.name}</option>`)}</select>
      <span class="spacer"></span>
      <span class="stat">Пар: <b>${r.schedule.length}</b></span>
      <span class="stat">Окон: <b>${st.windows}</b></span>
      <span class="stat" title="Занятия в желаемое / нежелательное время">Пожелания: <b>+${st.liked} / −${st.disliked}</b></span>
      ${st.changed ? h`<span class="stat" title="Сдвинуто относительно предыдущего расписания">Сдвинуто: <b>${st.changed}</b></span>` : ''}
      ${nConf ? h`<span class="badge danger">Конфликтов: ${nConf}</span>` : h`<span class="badge">Без конфликтов</span>`}
      <span class="badge" title="Одни условия и один seed дают одно и то же расписание">seed ${c.seed}</span>
      <button class="btn btn-sm btn-ghost" data-action="pin-all">Закрепить всё</button>
      <button class="btn btn-sm btn-ghost" data-action="unpin-all">Открепить всё</button>
    </div>
    <p class="note" style="margin-bottom:10px">Перетаскивайте пары между ячейками. Булавка закрепляет пару: при пересчёте она останется на месте.</p>
    ${grid}</div>`;
}

function card(a, problems, isPinned) {
  const bad = !!problems;
  return h`<div class="lesson-card lc-${a.subject_id % 6} ${bad ? 'bad' : ''}" draggable="true" data-action="open-card" data-uid="${a.uid}" ${bad ? raw(`title="${problems.join('&#10;').replace(/"/g, '&quot;')}"`) : ''}>
    <div class="subj">${a.subject}</div><div class="meta">${a.teacher}</div><div class="meta">${a.group} · ауд. ${a.room}</div>
    ${isPinned ? h`<span class="pin">${pinIcon(true)}</span>` : ''}${a.changed ? h`<span class="moved" title="Сдвинуто относительно прежнего расписания"></span>` : ''}
    ${bad ? h`<div class="prob">${problems[0]}${problems.length > 1 ? ` (+${problems.length - 1})` : ''}</div>` : ''}</div>`;
}

function patchAssignment(uid, patch, pinOverride = null) {
  commit(p => {
    const a = p.result.schedule.find(x => x.uid === uid), pins = p.config.pins, k = pinKey(a);
    const idx = pins.findIndex(x => pinKey(x) === k);
    Object.assign(a, patch);
    if (idx >= 0) pins[idx] = toPin(a);
    if (pinOverride === true && idx < 0) pins.push(toPin(a));
    if (pinOverride === false && idx >= 0) pins.splice(pins.findIndex(x => pinKey(x) === pinKey(a)), 1);
  });
}

function openCard(uid) {
  const p = state.project, c = p.config, r = p.result, a = r.schedule.find(x => x.uid === uid); if (!a) return;
  const l = byId(c.lessons, a.lesson_id), probs = findConflicts(c, r)[uid] || [];
  const isPinned = c.pins.some(x => pinKey(x) === pinKey(a));
  const eligible = new Set(l ? eligibleRooms(c, l).map(x => x.id) : []);
  const roomOpts = [...c.rooms].sort((x, y) => (eligible.has(y.id) - eligible.has(x.id))).map(rm => {
    const why = l && !eligible.has(rm.id) ? ` — не подходит: ${roomProblems(c, l, rm)[0]}` : '';
    return h`<option value="${rm.id}" ${rm.id === a.room_id ? raw('selected') : ''}>${rm.name} · ${rm.capacity}${why}</option>`;
  });
  openModal({
    title: a.subject, subtitle: `${a.group} · ${a.teacher}`, size: 'sm',
    body: h`${probs.length ? h`<div class="banner error" style="margin:0"><b>Есть проблемы</b><ul>${probs.map(x => h`<li>${x}</li>`)}</ul></div>` : ''}
      <div class="grid-2"><div class="field"><label>День</label><select class="select" name="day">${r.meta.day_names.map((n, i) => h`<option value="${i}" ${i === a.day ? raw('selected') : ''}>${n}</option>`)}</select></div>
        <div class="field"><label>Пара</label><select class="select" name="slot">${r.meta.slots.map(s => h`<option value="${s.id}" ${s.id === a.slot_id ? raw('selected') : ''}>${s.name} · ${s.start}</option>`)}</select></div></div>
      <div class="field"><label>Аудитория</label><select class="select" name="room">${roomOpts}</select></div>
      <label class="switch"><input type="checkbox" name="pin" ${isPinned ? raw('checked') : ''}> Закрепить на этом месте</label>
      <p class="note" style="margin-top:-8px">Закреплённая пара не двигается при пересчёте.</p>`,
    onSubmit: fd => patchAssignment(uid, { day: +fd.get('day'), slot_id: +fd.get('slot'), room_id: +fd.get('room'), room: r.meta.rooms.find(x => x.id === +fd.get('room'))?.name }, fd.get('pin') === 'on'),
  });
}

function drop(td) {
  const a = state.project.result.schedule.find(x => x.uid === dragUid);
  if (!a || (a.day === +td.dataset.day && a.slot_id === +td.dataset.slot)) return;
  patchAssignment(a.uid, { day: +td.dataset.day, slot_id: +td.dataset.slot });
}

export function initScheduleEvents() {
  document.addEventListener('dragstart', e => { const c = e.target.closest?.('.lesson-card'); if (!c) return; dragUid = +c.dataset.uid; e.dataTransfer.setData('text/plain', String(dragUid)); e.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); });
  document.addEventListener('dragend', e => { e.target.closest?.('.lesson-card')?.classList.remove('dragging'); document.querySelectorAll('.dragover').forEach(x => x.classList.remove('dragover')); });
  document.addEventListener('dragover', e => { const td = e.target.closest?.('td[data-drop]'); if (td) { e.preventDefault(); td.classList.add('dragover'); } });
  document.addEventListener('dragleave', e => { e.target.closest?.('td[data-drop]')?.classList.remove('dragover'); });
  document.addEventListener('drop', e => { const td = e.target.closest?.('td[data-drop]'); if (td) { e.preventDefault(); td.classList.remove('dragover'); drop(td); } });
}

register({
  'gen-first': () => runGeneration('first'),
  'sch-mode': d => { state.ui.mode = d.mode; state.ui.entity = null; document.dispatchEvent(new Event('app:render')); },
  'sch-entity': (d, el) => { state.ui.entity = +el.value; document.dispatchEvent(new Event('app:render')); },
  'open-card': d => openCard(+d.uid),
  'pin-all': () => commit(p => { p.config.pins = p.result.schedule.map(toPin); }),
  'unpin-all': () => commit(p => { p.config.pins = []; }),
});
