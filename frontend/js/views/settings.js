import { h, raw } from '../utils.js';
import { DAYS } from '../config.js';
import { commit } from '../store.js';
import { register } from '../ui/actions.js';
import { cfg, cleanupConfig } from './shared.js';

const WEIGHTS = [
  ['windows', 'Окна у групп', 'Штраф за пустую пару между занятиями группы в один день. Чем больше, тем плотнее расписание.'],
  ['teacher_wish', 'Оценки времени', 'Насколько учитывать «желательно» и «не желательно» у преподавателей и занятий. «Занят» учитывается всегда.'],
  ['room_wish', 'Пожелания по аудиториям', 'Награда за каждое выполненное пожелание: тег, вместимость или конкретная аудитория.'],
  ['spacing', 'Разнос и сдвоенные пары', 'Штраф за нарушение мягких условий: слишком близкие дни, одиночные пары среди сдвоенных.'],
  ['inertia', 'Инерция при «Обновить»', 'Награда за то, что пара осталась на прежнем месте. Больше — меньше пар сдвинется. Слишком большое значение заставит игнорировать новые условия; хватает 1–3.'],
];

export const render = () => {
  const c = cfg(), w = c.weights;
  return h`<div class="view" style="max-width:760px">
    <div class="section-title">Неделя</div>
    <label class="switch"><input type="checkbox" data-change="six-days" ${c.days === 6 ? raw('checked') : ''}> Шестидневная неделя (с субботой)</label>

    <div class="section-title">Важность критериев</div>
    ${WEIGHTS.map(([k, t, d]) => h`<div class="setting"><div><div class="title">${t}</div><div class="note">${d}</div></div>
      <input class="input" type="number" min="0" max="100" value="${w[k]}" data-change="setting" data-path="weights.${k}"></div>`)}

    <div class="section-title">Штраф за пару в день недели</div>
    <p class="note" style="margin-bottom:10px">Суббота по умолчанию «нежелательна»: она разрешена, но используется, только если иначе не получается. Поставьте 0, чтобы день ничем не отличался.</p>
    <div class="grid-4" style="grid-template-columns:repeat(${c.days},minmax(0,1fr))">${DAYS.slice(0, c.days).map((d, i) => h`<div class="field"><label>${d}</label>
      <input class="input" type="number" min="0" max="100" value="${w.day_penalty[i] ?? 0}" data-change="setting" data-path="weights.day_penalty.${i}"></div>`)}</div>

    <div class="section-title">Решатель</div>
    <div class="setting"><div><div class="title">Лимит времени, секунд</div><div class="note">Если за это время оптимум не доказан, берётся лучший найденный вариант.</div></div>
      <input class="input" type="number" min="1" max="300" value="${c.time_limit_sec}" data-change="setting" data-path="time_limit_sec"></div>
    <div class="setting"><div><div class="title">Seed</div><div class="note">Одни и те же условия и тот же seed всегда дают одно и то же расписание. «Перегенерировать» берёт новый seed.</div></div>
      <input class="input" type="number" min="0" value="${c.seed}" data-change="setting" data-path="seed"></div>
  </div>`;
};

function setPath(obj, path, value) {
  const keys = path.split('.'); const last = keys.pop();
  keys.reduce((o, k) => o[k], obj)[last] = value;
}
register({
  setting: (d, el) => commit(p => setPath(p.config, d.path, Math.max(0, Math.round(+el.value || 0)))),
  'six-days': (d, el) => commit(p => { p.config.days = el.checked ? 6 : 5; cleanupConfig(p.config); }),
});
