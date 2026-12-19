import { h, raw, byId } from '../utils.js';
import { DAYS } from '../config.js';
import { commit, isConfigDirty, state } from '../store.js';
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
  const m = r.meta, conflicts = findConflicts(c, r), nConf = Object.keys(conflicts).length, st = calcStats(c, r), dirty = isConfigDirty();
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
    ${dirty ? h`<div class="banner warn row"><span>Условия или параметры изменились. Нажмите «Обновить» — расписание пересчитается, уже стоящие пары по возможности останутся на местах.</span>
      <span class="spacer"></span><button class="btn btn-primary btn-sm" data-action="gen-update" ${ui.loading ? raw('disabled') : ''}>${icon('refresh')} Обновить</button></div>` : ''}
    <div class="sch-toolbar">
      <div class="segmented">${Object.entries(MODES).map(([k, t]) => h`<button type="button" class="${ui.mode === k ? 'active' : ''}" data-action="sch-mode" data-mode="${k}">${t}</button>`)}</div>
      <select class="select sm" style="width:auto;min-width:180px" data-change="sch-entity" aria-label="Что показать">${list.map(e => h`<option value="${e.id}" ${e.id === ui.entity ? raw('selected') : ''}>${e.name}</option>`)}</select>
      <span class="spacer"></span>
      <span class="stat" title="Сколько занятий стоит в расписании">Пар: <b>${r.schedule.length}</b></span>
      <span class="stat" title="Пустые пары между занятиями групп в один день. Чем меньше, тем плотнее расписание у студентов.">Окон: <b>${st.windows}</b></span>
      <span class="stat" title="Занятия в желаемое время (+) и в нежелательное (−) по оценкам преподавателей и занятий">Пожелания: <b>+${st.liked} / −${st.disliked}</b></span>
      ${st.changed ? h`<span class="stat" title="Сколько пар сменили день или слот после «Обновить»">Сдвинуто: <b>${st.changed}</b></span>` : ''}
      ${nConf ? h`<span class="badge danger" title="Пары, нарушающие жёсткие правила. Появляются после ручных правок.">Конфликтов: ${nConf}</span>` : h`<span class="badge" title="Жёсткие правила соблюдены">Без конфликтов</span>`}
      <span class="badge" title="Номер варианта генерации: те же условия и тот же seed дают то же расписание">seed ${c.seed}</span>
      <button class="icon-btn" data-action="stats-help" aria-label="Что значат показатели">${icon('help')}</button>
      <button class="btn btn-sm btn-ghost" data-action="pin-all">Закрепить всё</button>
      <button class="btn btn-sm btn-ghost" data-action="unpin-all">Открепить всё</button>
    </div>
    <p class="note" style="margin-bottom:10px">Перетаскивайте пары между ячейками. Булавка закрепляет пару: при пересчёте она останется на месте.</p>
    ${grid}</div>`;
}

function statsHelp() {
  openModal({
    title: 'Что значат показатели', size: 'md', cancelLabel: 'Понятно',
    body: h`<div class="stack" style="gap:14px">
      <div><b>Пар</b><div class="muted">Сколько занятий стоит в расписании.</div></div>
      <div><b>Окон</b><div class="muted">«Окно» — пустая пара между двумя занятиями группы в один день. Показатель — сумма окон по всем группам; чем меньше, тем плотнее расписание у студентов.</div></div>
      <div><b>Пожелания +N / −M</b><div class="muted">+N занятий стоят в желаемое время (оценка «Желательно» у преподавателя или занятия), −M — в нежелательное («Не желательно»). Занятия, где плюсы и минусы гасят друг друга, не считаются.</div></div>
      <div><b>Сдвинуто</b><div class="muted">Сколько пар сменили день или слот после кнопки «Обновить». Показывается только после обновления. Оранжевая точка на карточке отмечает такую пару.</div></div>
      <div><b>Конфликтов</b><div class="muted">Пары, нарушающие жёсткие правила: преподаватель или группа заняты одновременно, аудитория занята, мала или не подходит, преподаватель в это время «занят». Только что сгенерированное расписание конфликтов не содержит; они появляются после ручных правок.</div></div>
      <div><b>seed</b><div class="muted">Номер варианта генерации. Те же условия и тот же seed всегда дают то же расписание. «Перегенерировать» берёт новый seed и строит другой вариант.</div></div></div>`,
  });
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
  'stats-help': statsHelp,
  'sch-mode': d => { state.ui.mode = d.mode; state.ui.entity = null; document.dispatchEvent(new Event('app:render')); },
  'sch-entity': (d, el) => { state.ui.entity = +el.value; document.dispatchEvent(new Event('app:render')); },
  'open-card': d => openCard(+d.uid),
  'pin-all': () => commit(p => { p.config.pins = p.result.schedule.map(toPin); }),
  'unpin-all': () => commit(p => { p.config.pins = []; }),
});
