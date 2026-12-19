// Точка входа приложения: каркас страницы, вкладки, кнопки генерации.
import { h, raw, $ } from './utils.js';
import { initActions, register } from './ui/actions.js';
import { icon } from './ui/icons.js';
import { state, subscribe, isDirty, isConfigDirty } from './store.js';
import { runGeneration } from './generation.js';
import * as lessons from './views/lessons.js';
import * as teachers from './views/teachers.js';
import * as groups from './views/groups.js';
import * as rooms from './views/rooms.js';
import * as subjects from './views/subjects.js';
import './views/slots.js';
import * as settings from './views/settings.js';
import * as schedule from './views/schedule.js';
import * as start from './views/start.js';
import './views/history.js';
import { freshCount, pollForms } from './views/forms.js';
import { tryAutoOpen } from './views/project-actions.js';

const TABS = [['lessons', 'Занятия', lessons], ['subjects', 'Предметы', subjects], ['teachers', 'Преподаватели', teachers],
  ['groups', 'Группы', groups], ['rooms', 'Аудитории', rooms], ['settings', 'Параметры', settings]];

function actionButtons() {
  const { project: p, ui } = state, busy = ui.loading, spin = busy ? icon('refresh', 'spin') : null;
  const history = h`<button class="btn" data-action="open-history" ${p.history.length ? '' : raw('disabled')}>${icon('history')} История</button>`;
  const fresh = freshCount();
  const forms = h`<button class="btn" data-action="open-forms">${icon('mail')} Формы${fresh ? h` <span class="badge orange">${fresh}</span>` : ''}</button>`;
  const dl = state.handle ? '' : h`<button class="btn" data-action="project-menu">${icon('download')} Сохранить</button>`;
  if (!p.result) return h`${history}${forms}${dl}<button class="btn btn-primary" data-action="gen-first" ${busy ? raw('disabled') : ''}>${spin || icon('play')} ${busy ? 'Считаю…' : 'Сгенерировать'}</button>`;
  const dirty = isDirty();
  return h`${history}${forms}${dl}
    <button class="btn" data-action="gen-regen" ${busy ? raw('disabled') : ''} title="Построить расписание заново с другим seed">${icon('dice')} Перегенерировать</button>
    <button class="btn btn-primary" data-action="gen-update" ${busy || !dirty ? raw('disabled') : ''} title="${dirty ? 'Пересчитать с учётом изменений, сохранив уже стоящие пары' : 'Появится, когда вы измените условия или расписание'}">${spin || icon('refresh')} ${busy ? 'Считаю…' : 'Обновить'}</button>`;
}

function banner() {
  const b = state.ui.banner;
  return b ? h`<div class="banner ${b.kind}" role="alert"><b>${b.title}</b><ul>${b.lines.map(l => h`<li>${l}</li>`)}</ul></div>` : '';
}

export function render() {
  const app = $('#app'), y = window.scrollY;
  if (!state.project) { app.innerHTML = String(start.render()); return; }
  const { project: p, ui } = state, dirty = isConfigDirty();
  const tabBtn = (k, label, extra = '') => h`<button class="tab ${ui.tab === k ? 'active' : ''}" data-action="tab" data-tab="${k}">${label}${extra}</button>`;
  const view = ui.tab === 'schedule' ? schedule.render() : (TABS.find(t => t[0] === ui.tab) || TABS[0])[2].render();
  app.innerHTML = String(h`<div class="page"><div class="card">
    <div class="page-head">
      <h1><button class="btn btn-ghost" data-action="project-menu" style="font-size:22px;font-weight:400;padding:0 8px;height:auto">${p.meta.name} ${icon('chevron')}</button></h1>
      <span id="save-status" class="save-status ${state.saveWarn ? 'warn' : ''}">${state.saveStatus}</span><span class="spacer"></span>
      <div class="row">${actionButtons()}</div></div>
    <div class="tabs">${TABS.map(([k, l]) => tabBtn(k, l))}<span class="sep"></span>${tabBtn('schedule', 'Расписание', dirty ? h`<span class="dot" title="Есть изменения"></span>` : '')}</div>
    ${banner()}${view}</div></div>`);
  window.scrollTo(0, y);
  if (p.form && ui.formStatus == null && !ui.formPolling) { ui.formPolling = true; pollForms().finally(() => { ui.formPolling = false; }); }
  if (ui.search) { const i = $('[data-search]'); if (i) { i.value = ui.search; i.dispatchEvent(new Event('input', { bubbles: true })); } }
}

register({
  tab: d => { state.ui.tab = d.tab; state.ui.search = ''; state.ui.banner = null; render(); },
  'gen-regen': () => runGeneration('regen'),
  'gen-update': () => runGeneration('update'),
});

export async function init() {
  initActions();
  const { initScheduleEvents } = await import('./views/schedule.js');
  initScheduleEvents();
  subscribe(render);
  document.addEventListener('app:render', render);
  document.addEventListener('input', e => { if (e.target.matches('[data-search]')) state.ui.search = e.target.value; });
  setInterval(() => { if (state.project?.form && !document.hidden) pollForms(); }, 20000);
  await start.loadStartData();
  render();
  if (await tryAutoOpen()) return;
  await start.loadStartData();
  render();
}
if (typeof window !== 'undefined' && document.getElementById('app')) init();
