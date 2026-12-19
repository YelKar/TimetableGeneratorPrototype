// Сценарии расчёта: первая генерация, «Перегенерировать» (новый seed), «Обновить» (близко к текущему).
import * as api from './api.js';
import { pushVersion, snapshotIfEdited } from './domain/history.js';
import { scheduleSig, toPin } from './domain/rules.js';
import { clone, randomSeed } from './utils.js';
import { commit, emit, state } from './store.js';
import { toast } from './ui/toast.js';

const LABELS = { first: 'Первая генерация', regen: 'Перегенерация', update: 'Обновление' };

export async function runGeneration(kind) {
  const ui = state.ui;
  if (ui.loading || !state.project) return;
  const p = state.project;
  if (!p.config.lessons.length) { ui.banner = { kind: 'warn', title: 'Пока нечего расписывать', lines: ['Добавьте хотя бы одно занятие: предмет, группу и преподавателя.'] }; emit(); return; }
  const cfg = clone(p.config);
  if (kind === 'regen') cfg.seed = randomSeed();
  cfg.baseline = kind === 'update' && p.result ? p.result.schedule.map(toPin) : [];
  ui.loading = true; ui.banner = null; emit();
  try {
    const data = await api.generate(cfg);
    if (data.status === 'OPTIMAL' || data.status === 'FEASIBLE') {
      const before = p.result ? scheduleSig(p.result.schedule) : null;
      commit(pr => {
        snapshotIfEdited(pr);
        pr.config.seed = cfg.seed;
        pr.result = { ...data, cfg: clone(pr.config), genSig: scheduleSig(data.schedule), kind, generatedAt: Date.now() };
        pr.result.schedule.forEach((a, i) => { a.uid = i; });
        pushVersion(pr, `${LABELS[kind]} · seed ${cfg.seed}`, kind);
      }, { render: false });
      ui.tab = 'schedule';
      if (data.warnings?.length) ui.banner = { kind: 'warn', title: 'Расписание построено', lines: data.warnings };
      if (kind === 'update' && before === state.project.result.genSig) toast('Расписание не изменилось: текущее уже учитывает все условия');
      else if (kind === 'update') toast(`Обновлено: сдвинуто пар — ${data.stats.changed}`);
    } else {
      ui.banner = { kind: 'error', title: data.status === 'INFEASIBLE' ? 'Расписание составить невозможно' : 'Расписание не построено', lines: data.errors };
    }
  } catch (e) {
    ui.banner = { kind: 'error', title: 'Не удалось построить расписание', lines: e.lines || [e.message] };
  } finally { ui.loading = false; emit(); }
}
