// История версий: снимки результата вместе с условиями, при которых он получен.
import { VERSION_LIMIT } from '../config.js';
import { clone, nextId } from '../utils.js';
import { configKey, scheduleSig } from './rules.js';

export function pushVersion(project, label, kind) {
  if (!project.result) return null;
  const last = project.history[0];
  const sig = scheduleSig(project.result.schedule), key = configKey(project.result.cfg);
  if (last && last.kind === kind && scheduleSig(last.result.schedule) === sig && configKey(last.result.cfg) === key) return null;
  const entry = { id: nextId(project.history), ts: Date.now(), label, kind, result: clone(project.result) };
  project.history.unshift(entry);
  if (project.history.length > VERSION_LIMIT) project.history.length = VERSION_LIMIT;
  return entry;
}

/** Если расписание правили вручную (или условия менялись после последней сохранённой версии) — сохранить снимок. */
export function snapshotIfEdited(project, label = 'Ручные правки') {
  const r = project.result; if (!r) return;
  const last = project.history[0];
  if (!last || scheduleSig(last.result.schedule) !== scheduleSig(r.schedule)) pushVersion(project, label, 'manual');
}

export function restoreVersion(project, id) {
  const e = project.history.find(v => v.id === id); if (!e) return false;
  snapshotIfEdited(project, 'Перед откатом');
  project.config = clone(e.result.cfg);
  project.config.seed = e.result.seed ?? project.config.seed;
  project.result = clone(e.result);
  project.result.schedule.forEach((a, i) => { a.uid = i; });
  return true;
}

export function diffCount(a, b) {
  const set = new Set(b.map(x => `${x.lesson_id}|${x.day}|${x.slot_id}`));
  return a.filter(x => !set.has(`${x.lesson_id}|${x.day}|${x.slot_id}`)).length;
}
