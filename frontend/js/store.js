// Единое состояние приложения + автосохранение в файл на диске (через браузерный File System Access API).
import * as fs from './fs.js';
import { debounce, fmtTime } from './utils.js';
import { isConfigDirty as configDirtyOf, isDirty as dirtyOf, isScheduleEdited as editedOf } from './domain/rules.js';
import { SCHEMA_VERSION } from './config.js';

export const state = {
  project: null, handle: null, fileName: null, lastJson: '', saveStatus: '', saveWarn: false,
  ui: { tab: 'lessons', mode: 'group', entity: null, loading: false, banner: null, search: '', formStatus: null },
};
const subs = new Set();
export const subscribe = fn => subs.add(fn);
export const emit = () => subs.forEach(fn => fn());
export const isDirty = () => dirtyOf(state.project);
export const isConfigDirty = () => configDirtyOf(state.project);
export const isScheduleEdited = () => editedOf(state.project);

const payload = () => JSON.stringify({ version: SCHEMA_VERSION, meta: state.project.meta, config: state.project.config, result: state.project.result,
  history: state.project.history, form: state.project.form });

function setStatus(text, warn = false) { state.saveStatus = text; state.saveWarn = warn; const el = document.getElementById('save-status'); if (el) { el.textContent = text; el.classList.toggle('warn', warn); } }

export async function saveNow() {
  if (!state.project) return;
  const json = payload();
  if (json === state.lastJson) return;
  try {
    if (state.handle) {
      if (!(await fs.ensurePermission(state.handle))) { setStatus('Нет доступа к файлу. Нажмите «Сохранить как…» в меню проекта', true); return; }
      await fs.writeFile(state.handle, json);
      setStatus(`Сохранено в «${state.fileName}» · ${fmtTime(Date.now())}`);
    } else {
      await fs.saveDraft(json);
      setStatus(fs.fsSupported ? 'Черновик в браузере (файл не выбран)' : 'Черновик в браузере. Нажмите «Сохранить», чтобы скачать файл');
    }
    state.lastJson = json;
  } catch (e) { setStatus(`Не удалось сохранить: ${e.message}`, true); }
}
const scheduleSave = debounce(saveNow, 600);

/** Изменить проект: mutator получает проект, затем перерисовка и автосохранение. */
export function commit(mutator, { render = true } = {}) {
  mutator(state.project);
  state.project.meta.updatedAt = Date.now();
  if (render) emit();
  setStatus('Сохранение…');
  scheduleSave();
}

export async function setProject(project, { handle = null, name = null } = {}) {
  await saveNow();
  state.project = project; state.handle = handle; state.fileName = name || (handle && handle.name) || null;
  state.lastJson = ''; state.ui.banner = null; state.ui.entity = null; state.ui.search = '';
  state.ui.tab = project.result ? 'schedule' : 'lessons';
  if (handle) await fs.addRecent(handle, state.fileName);
  setStatus(handle ? 'Проект открыт' : 'Черновик в браузере (файл не выбран)');
  await saveNow();
  emit();
}
export const serialize = project => JSON.stringify({ version: SCHEMA_VERSION, meta: project.meta, config: project.config, result: project.result, history: project.history, form: project.form });
/** Привязать открытый проект к другому файлу («Сохранить как…»). */
export async function rebind(handle, name) { state.handle = handle; state.fileName = name; state.lastJson = ''; if (handle) await fs.addRecent(handle, name); await saveNow(); emit(); }
export function closeProject() { state.project = null; state.handle = null; state.fileName = null; state.lastJson = ''; emit(); }
