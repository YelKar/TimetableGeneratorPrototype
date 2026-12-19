import { h, byId, fmtDateTime, raw } from '../utils.js';
import { commit, state } from '../store.js';
import { icon } from '../ui/icons.js';
import { confirmDialog, openModal } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { register } from '../ui/actions.js';
import { calcStats, configKey, scheduleSig } from '../domain/rules.js';
import { diffCount, pushVersion, restoreVersion } from '../domain/history.js';

function body() {
  const p = state.project, cur = p.result;
  if (!p.history.length) return h`<p class="muted">Версий пока нет. Первая появится после генерации.</p>`;
  return h`<div>${p.history.map(v => {
    const st = calcStats(v.result.cfg, v.result);
    const same = cur && scheduleSig(cur.schedule) === scheduleSig(v.result.schedule) && configKey(p.config) === configKey(v.result.cfg);
    const diff = cur ? diffCount(v.result.schedule, cur.schedule) : null;
    return h`<div class="version ${same ? 'current' : ''}">
      <div><input class="input sm" style="max-width:380px;font-weight:500" value="${v.label}" data-change="version-rename" data-id="${v.id}" aria-label="Название версии">
        <div class="note" style="margin-top:6px">${fmtDateTime(v.ts)} · пар ${v.result.schedule.length} · окон ${st.windows} · пожелания +${st.liked}/−${st.disliked}
        ${same ? ' · ' : diff != null ? ` · отличается от текущей: ${diff}` : ''}${same ? h`<span class="badge orange">текущая</span>` : ''}</div></div>
      <div class="actions"><button type="button" class="btn btn-sm" data-action="version-restore" data-id="${v.id}" ${same ? raw('disabled') : ''}>${icon('history')} Вернуться</button>
        <button type="button" class="icon-btn danger" data-action="version-del" data-id="${v.id}" aria-label="Удалить версию">${icon('trash')}</button></div></div>`;
  })}</div>`;
}

let current = null;
const refresh = () => { if (current?.dlg.isConnected) current.dlg.querySelector('.modal-body').innerHTML = String(body()); };

export function openHistory() {
  current = openModal({
    title: 'История версий', subtitle: 'Каждая генерация и ручные правки сохраняются. Можно вернуться к любой версии вместе с её условиями.', size: 'lg',
    body: body(), cancelLabel: 'Закрыть',
    footerLeft: h`<button type="button" class="btn" data-action="version-save">${icon('save')} Сохранить текущую как версию</button>`,
  });
  current.dlg.addEventListener('close', () => { current = null; });
}

register({
  'open-history': openHistory,
  'version-save': () => {
    if (!state.project.result) { toast('Сначала сгенерируйте расписание'); return; }
    let saved = false;
    commit(p => { saved = !!pushVersion(p, 'Сохранено вручную', 'manual-save'); });
    refresh(); toast(saved ? 'Версия сохранена' : 'Такая версия уже есть в истории');
  },
  'version-restore': async d => {
    if (!(await confirmDialog({ title: 'Вернуться к этой версии?', text: 'Условия и расписание заменятся версией из истории. Текущее состояние сохранится в историю, если в нём были правки.', confirmLabel: 'Вернуться', danger: false }))) return;
    commit(p => { restoreVersion(p, +d.id); });
    current?.close(); toast('Версия восстановлена');
  },
  'version-del': d => { commit(p => { p.history = p.history.filter(v => v.id !== +d.id); }); refresh(); },
  'version-rename': (d, el) => commit(p => { const v = byId(p.history, +d.id); if (v) v.label = el.value.trim() || v.label; }, { render: false }),
});
