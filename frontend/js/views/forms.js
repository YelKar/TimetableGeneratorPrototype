// Формы для преподавателей: создать ссылки, собрать ответы и применить их к проекту.
import * as api from '../api.js';
import { h, byId, fmtDateTime, raw } from '../utils.js';
import { commit, emit, state } from '../store.js';
import { icon } from '../ui/icons.js';
import { confirmDialog, openModal } from '../ui/modal.js';
import { fieldBox } from '../ui/components.js';
import { toast } from '../ui/toast.js';
import { register } from '../ui/actions.js';
import { applyAnswer, buildFormSpec } from '../domain/forms.js';

const link = (f, token) => `${f.baseUrl.replace(/\/$/, '')}/form.html?t=${token}`;
const statusOf = (f, t, s) => {
  if (!s) return { text: 'Нет данных', cls: '' };
  if (s.submitted_at) { const applied = t.appliedAt && t.appliedAt > s.submitted_at * 1000;
    return { text: `Заполнено ${fmtDateTime(s.submitted_at * 1000)}${applied ? ' · применено' : ''}`, cls: applied ? '' : 'orange', fresh: !applied }; }
  return s.opened_at ? { text: 'Открывали, не отправили', cls: '' } : { text: 'Ещё не открывали', cls: '' };
};

function createBody() {
  const p = state.project;
  return h`<p>Каждый преподаватель получит свою ссылку и пройдёт по своим предметам: отметит удобное время (оценки 0–3), пожелания по аудиториям и расстановке пар. Ответы придут сюда, и вы примените их к проекту одним нажатием.</p>
    ${fieldBox('Название формы', h`<input class="input" name="title" required value="Пожелания: ${p.meta.name}">`)}
    ${fieldBox('Адрес сайта для ссылок', h`<input class="input" name="base" required value="${location.origin}">`, 'Преподаватели должны видеть этот адрес. Для локальной сети запустите сервер с --host 0.0.0.0 и укажите http://IP-компьютера:8000.')}`;
}

function listBody() {
  const p = state.project, f = p.form, st = state.ui.formStatus;
  const rows = f.teachers.map(t => {
    const tr = byId(p.config.teachers, t.teacher_id), s = st?.teachers.find(x => x.token === t.token), info = statusOf(f, t, s);
    const comments = s?.answer ? [s.answer.comment, ...s.answer.lessons.map(l => l.comment)].filter(Boolean) : [];
    return h`<tr><td>${tr?.name || '(удалён)'}</td><td><span class="badge ${info.cls}">${info.text}</span>${comments.length ? h`<div class="note" style="margin-top:4px">«${comments.join(' · ')}»</div>` : ''}</td>
      <td><input class="input sm" readonly value="${link(f, t.token)}" style="min-width:250px" onfocus="this.select()"></td>
      <td class="row-actions" style="opacity:1"><button type="button" class="btn btn-sm" data-action="form-copy" data-token="${t.token}">${icon('copy')}</button>
        ${info.fresh ? h`<button type="button" class="btn btn-sm btn-primary" data-action="form-apply" data-token="${t.token}">Применить</button>` : ''}</td></tr>`;
  });
  return h`<div class="table-wrap"><table class="table" style="--x:0"><thead><tr><th>Преподаватель</th><th>Статус</th><th>Ссылка</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note">${f.title} · создана ${fmtDateTime(f.createdAt)}. Ссылку можно открыть повторно и изменить ответ.</p>`;
}

/** Сколько ответов преподавателей пришло и ещё не применено. */
export function freshCount() {
  const f = state.project?.form, st = state.ui.formStatus;
  if (!f || !st?.teachers) return 0;
  return st.teachers.filter(s => s.submitted_at && statusOf(f, f.teachers.find(t => t.token === s.token) || {}, s).fresh).length;
}
/** Тихо проверяет сервер на новые ответы; при появлении — подсказка и значок на кнопке «Формы». */
export async function pollForms() {
  const f = state.project?.form; if (!f) return;
  const before = freshCount();
  try { state.ui.formStatus = await api.formStatus(f.id, f.key); } catch { state.ui.formStatus = state.ui.formStatus || { teachers: [] }; return; }
  const now = freshCount();
  if (now !== before) emit();
  if (now > before) toast(`Новые ответы преподавателей: ${now}`, { action: { label: 'Открыть', fn: openFormsModal }, ms: 9000 });
}

export function openFormsModal() {
  const p = state.project, f = p.form;
  if (!f) {
    if (!p.config.teachers.length || !p.config.lessons.length) { toast('Сначала добавьте преподавателей и занятия'); return; }
    openModal({ title: 'Форма для преподавателей', body: createBody(), submitLabel: 'Создать форму и ссылки', size: 'md',
      onSubmit: async fd => {
        try {
          const spec = buildFormSpec(p, fd.get('title').trim());
          const res = await api.createForm(spec);
          commit(pr => { pr.form = { id: res.form_id, key: res.owner_key, title: spec.title, baseUrl: fd.get('base').trim(), createdAt: Date.now(),
            teachers: res.teachers.map(t => ({ teacher_id: t.teacher_id, token: t.token, appliedAt: null })) }; });
          setTimeout(openFormsModal, 50);
        } catch (e) { toast(e.message, { kind: 'error' }); return false; }
      } });
    return;
  }
  const fresh = (state.ui.formStatus?.teachers || []).filter(s => s.submitted_at && statusOf(f, f.teachers.find(t => t.token === s.token) || {}, s).fresh).length;
  openModal({ title: 'Формы для преподавателей', size: 'xl', body: listBody(), cancelLabel: 'Закрыть',
    footerLeft: h`<button type="button" class="btn" data-action="form-refresh">${icon('refresh')} Обновить ответы</button>
      <button type="button" class="btn" data-action="form-copy-all">${icon('link')} Скопировать все ссылки</button>
      <button type="button" class="btn btn-danger" data-action="form-close">Закрыть форму</button>`,
    submitLabel: fresh ? `Применить новые ответы (${fresh})` : 'Применить новые ответы',
    onSubmit: () => { if (!fresh) { toast('Новых ответов пока нет'); return false; } applyFresh(); } });
  if (!state.ui.formStatus) refresh(false);
}

async function refresh(showToast = true) {
  const f = state.project.form; if (!f) return;
  try { state.ui.formStatus = await api.formStatus(f.id, f.key); if (showToast) toast('Ответы обновлены'); }
  catch (e) { toast(e.message, { kind: 'error' }); return; }
  document.querySelectorAll('dialog.modal').forEach(d => d.remove());
  openFormsModal();
}

function applyFresh(onlyToken = null) {
  const f = state.project.form, st = state.ui.formStatus; if (!st) return;
  const done = [];
  commit(p => {
    for (const s of st.teachers) {
      const t = p.form.teachers.find(x => x.token === s.token);
      if (!t || !s.submitted_at || (onlyToken && s.token !== onlyToken)) continue;
      if (t.appliedAt && t.appliedAt > s.submitted_at * 1000) continue;
      const sum = applyAnswer(p.config, s.teacher_id, s.answer);
      if (sum) { t.appliedAt = Date.now(); done.push(sum); }
    }
  });
  if (done.length) toast(`Применено: ${done.map(d => d.teacher).join(', ')}. Нажмите «Обновить», чтобы пересчитать расписание.`, { ms: 7000 });
  document.querySelectorAll('dialog.modal').forEach(d => d.remove());
  openFormsModal();
}

register({
  'open-forms': openFormsModal,
  'form-refresh': () => refresh(true),
  'form-apply': d => applyFresh(d.token),
  'form-copy': async d => { await navigator.clipboard?.writeText(link(state.project.form, d.token)); toast('Ссылка скопирована'); },
  'form-copy-all': async () => {
    const p = state.project, f = p.form;
    const text = f.teachers.map(t => `${byId(p.config.teachers, t.teacher_id)?.name}: ${link(f, t.token)}`).join('\n');
    await navigator.clipboard?.writeText(text); toast('Все ссылки скопированы');
  },
  'form-close': async () => {
    if (!(await confirmDialog({ title: 'Закрыть форму?', text: 'Ссылки перестанут работать, непримёненные ответы будут потеряны. Уже применённые данные в проекте останутся.', confirmLabel: 'Закрыть форму' }))) return;
    const f = state.project.form;
    try { await api.closeForm(f.id, f.key); } catch { /* форма уже недоступна — не страшно */ }
    state.ui.formStatus = null; commit(p => { p.form = null; });
    document.querySelectorAll('dialog.modal').forEach(x => x.remove());
    toast('Форма закрыта');
  },
});
