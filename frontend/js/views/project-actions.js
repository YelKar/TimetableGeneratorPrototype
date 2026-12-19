// Сценарии работы с файлами проекта: создать, открыть, сохранить как, копия.
import * as fs from '../fs.js';
import * as api from '../api.js';
import { h, raw, downloadText, safeFileName } from '../utils.js';
import { COPY_OPTIONS, COPY_PRESETS, copyProject, newProject, normalizeProject } from '../domain/model.js';
import { rebind, serialize, setProject, state } from '../store.js';
import { openModal, openMenu } from '../ui/modal.js';
import { fieldBox } from '../ui/components.js';
import { toast } from '../ui/toast.js';
import { register } from '../ui/actions.js';

const fail = (e, what) => { if (!fs.isAbort(e)) toast(`${what}: ${e.message}`, { kind: 'error' }); };

async function openParsed(text, handle, name) {
  const { project, notes } = normalizeProject(JSON.parse(text), name.replace(/\.json$/i, ''));
  await setProject(project, { handle, name });
  notes.forEach(n => toast(n, { ms: 9000 }));
}

export function createProjectFlow() {
  openModal({
    title: 'Новое расписание', size: 'sm', submitLabel: fs.fsSupported ? 'Выбрать, где сохранить' : 'Создать',
    body: h`${fieldBox('Название', h`<input class="input" name="name" required placeholder="Например, Осенний семестр 2026">`, fs.fsSupported ? 'Дальше браузер предложит выбрать файл: в него будет автоматически сохраняться всё.' : 'Ваш браузер не умеет писать в файлы напрямую: работа идёт в черновике, файл можно скачать.')}`,
    onSubmit: async fd => {
      const name = safeFileName(fd.get('name')), project = newProject(name);
      try {
        const { handle, name: fileName } = await fs.createFile(`${name}.json`, serialize(project));
        await setProject(project, { handle, name: fileName });
      } catch (e) { fail(e, 'Не удалось создать файл'); return false; }
    },
  });
}

export async function openProjectFlow() {
  try { const f = await fs.openFile(); await openParsed(f.text, f.handle, f.name); }
  catch (e) { fail(e, 'Не удалось открыть файл'); }
}

export async function openRecent(name) {
  const rec = (await fs.listRecent()).find(r => r.name === name); if (!rec) return;
  try {
    if (!(await fs.ensurePermission(rec.handle, { request: true }))) { toast('Нужно разрешить доступ к файлу', { kind: 'error' }); return; }
    await openParsed(await fs.readHandle(rec.handle), rec.handle, rec.name);
  } catch (e) { await fs.removeRecent(name); fail(e, 'Файл недоступен'); }
}

export async function tryAutoOpen() {
  try {
    const [rec] = await fs.listRecent(); if (!rec) return false;
    if (!(await fs.ensurePermission(rec.handle))) return false;     // без запроса: только если разрешение уже есть
    await openParsed(await fs.readHandle(rec.handle), rec.handle, rec.name); return true;
  } catch { return false; }
}

export async function restoreDraft() {
  const d = await fs.loadDraft(); if (!d?.text) return;
  await openParsed(d.text, null, 'Черновик');
}

export async function openDemo() {
  try {
    const { project } = normalizeProject({ config: await api.demoData() }, 'Демо-расписание');
    await setProject(project, {});
    toast('Демо открыто как черновик. Чтобы сохранить в файл — «Сохранить как…» в меню проекта.', { ms: 7000 });
  } catch (e) { toast(e.message, { kind: 'error' }); }
}

async function saveAs() {
  const p = state.project;
  try {
    const { handle, name } = await fs.createFile(`${safeFileName(p.meta.name)}.json`, serialize(p));
    if (handle) { await rebind(handle, name); toast(`Теперь проект сохраняется в «${name}»`); }
    else downloadText(`${safeFileName(p.meta.name)}.json`, serialize(p));
  } catch (e) { fail(e, 'Не удалось сохранить'); }
}

function copyModal() {
  const p = state.project;
  openModal({
    title: 'Создать копию проекта', subtitle: 'Выберите, что перенести в новый файл', size: 'md', submitLabel: 'Создать копию',
    body: h`${fieldBox('Название копии', h`<input class="input" name="name" required value="${p.meta.name} (копия)">`)}
      <div class="row"><button type="button" class="btn btn-sm" data-preset="full">Полная копия</button>
        <button type="button" class="btn btn-sm" data-preset="clean">Чистая: только структура</button></div>
      <p class="note" style="margin-top:-8px">«Чистая» копирует звонки, аудитории, группы, преподавателей, предметы и занятия, но без оценок времени, дней недели, пожеланий и расписания.</p>
      <div class="stack" style="gap:8px">${COPY_OPTIONS.map(o => h`<label class="switch"><input type="checkbox" name="opt" value="${o.key}" ${COPY_PRESETS.full[o.key] ? raw('checked') : ''}>
        <span>${o.label}<br><span class="note">${o.hint}</span></span></label>`)}</div>`,
    onMount: dlg => {
      dlg.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
        const preset = COPY_PRESETS[b.dataset.preset];
        dlg.querySelectorAll('input[name=opt]').forEach(i => { i.checked = !!preset[i.value]; });
      });
    },
    onSubmit: async fd => {
      const opts = Object.fromEntries(fd.getAll('opt').map(k => [k, true]));
      const name = safeFileName(fd.get('name')), copy = copyProject(p, opts, name);
      try {
        const { handle, name: fileName } = await fs.createFile(`${name}.json`, serialize(copy));
        if (!handle) downloadText(`${name}.json`, serialize(copy));
        await setProject(copy, { handle, name: fileName });
        toast('Копия создана и открыта');
      } catch (e) { fail(e, 'Не удалось создать копию'); return false; }
    },
  });
}

function renameModal() {
  openModal({ title: 'Название проекта', size: 'sm', body: h`${fieldBox('Название', h`<input class="input" name="name" required value="${state.project.meta.name}">`, 'Имя файла на диске не меняется.')}`,
    onSubmit: async fd => { const { commit } = await import('../store.js'); commit(p => { p.meta.name = fd.get('name').trim(); }); } });
}

register({
  'project-menu': (d, el) => openMenu(el, [
    { label: 'Переименовать', icon: 'pencil', run: renameModal },
    { label: 'Сохранить как…', icon: 'save', run: saveAs },
    { label: 'Создать копию…', icon: 'copy', run: copyModal },
    { label: 'Скачать копию файлом', icon: 'download', run: () => downloadText(`${safeFileName(state.project.meta.name)}.json`, serialize(state.project)) },
    'hr',
    { label: 'Новое расписание…', icon: 'plus', run: createProjectFlow },
    { label: 'Открыть файл…', icon: 'folder', run: openProjectFlow },
  ]),
  'start-new': createProjectFlow, 'start-open': openProjectFlow, 'start-demo': openDemo, 'start-draft': restoreDraft,
  'start-recent': d => openRecent(d.name),
});
