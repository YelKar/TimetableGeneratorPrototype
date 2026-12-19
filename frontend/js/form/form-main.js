// Страница формы для преподавателя: пошаговое заполнение по своим предметам.
import * as api from '../api.js';
import { h, raw, $, clone, pluralize } from '../utils.js';
import { BLOCK_OPTIONS, SPREAD_MODES, WEEK_NOTE } from '../config.js';
import { wireComponents, chipChecks, fieldBox, multiPicker, selectBox, stepper } from '../ui/components.js';
import { mountScoreGrid } from '../ui/score-grid.js';
import { icon } from '../ui/icons.js';

const token = new URLSearchParams(location.search).get('t') || '';
const app = $('#app');
let data = null, ans = null, step = 0, sent = false, busy = false, error = '';

function initAnswer() {
  const t = data.teacher, prev = data.answer;
  ans = {
    scores: clone(prev?.scores ?? t.scores), max_per_day: prev ? prev.max_per_day : t.max_per_day, comment: prev?.comment || '',
    lessons: t.lessons.map(l => {
      const p = prev?.lessons.find(x => x.lesson_id === l.lesson_id);
      const src = p || { slot_scores: l.slot_scores, rooms_preferred: l.rooms_preferred, spread: l.spread, min_gap_days: l.min_gap_days, block: l.block, comment: '' };
      return { lesson_id: l.lesson_id, slot_scores: clone(src.slot_scores), tags: [...(src.rooms_preferred.tags || [])], rooms: [...(src.rooms_preferred.rooms || [])],
        spread: src.spread, min_gap_days: src.min_gap_days || 1, block: src.block || 1, comment: src.comment || '' };
    }),
  };
}

const total = () => data.teacher.lessons.length + 2;        // вступление + предметы + итог
const dots = () => h`<div class="steps">${Array.from({ length: total() }, (_, i) => h`<button class="step-dot ${i < step ? 'done' : ''} ${i === step ? 'current' : ''}" data-go="${i}" aria-label="Шаг ${i + 1}"></button>`)}</div>`;

function stepIntro() {
  const t = data.teacher, n = t.lessons.length;
  return h`<h1>Здравствуйте, ${t.name}</h1>
    <p class="muted" style="margin:6px 0 18px">${data.title}. У вас ${n} ${pluralize(n, ['предмет', 'предмета', 'предметов'])} в расписании. Сначала отметьте общее время, затем пройдёмся по каждому предмету. Это займёт несколько минут.</p>
    <div class="callout" style="margin-bottom:20px">Оценки: <b>Желательно</b> — очень хочу сюда; <b>Нейтрально</b> — всё равно; <b>Не желательно</b> — лучше избежать; <b>Занят</b> — поставить нельзя. Всё, что вы не трогаете, считается нейтральным.</div>
    <div class="sub-title" style="margin-bottom:8px">Когда вам удобно работать</div><div id="grid" data-no-autofocus></div>
    <div class="grid-2" style="margin-top:18px">${fieldBox('Максимум пар в день', h`<input class="input" type="number" min="1" id="maxpd" value="${ans.max_per_day ?? ''}" placeholder="без ограничений">`)}
      ${fieldBox('Комментарий (необязательно)', h`<textarea class="textarea" id="comment" placeholder="Например, приезжаю из другого города по четвергам">${ans.comment}</textarea>`)}</div>`;
}

function stepLesson(i) {
  const l = data.teacher.lessons[i], a = ans.lessons[i];
  const roomOpts = data.rooms.map(r => [r.id, r.name, `${r.capacity} мест`]);
  return h`<div class="lesson-head"><h1>${l.subject}</h1><span class="muted">${l.group} · ${l.group_size} чел. · ${l.per_week} ${pluralize(l.per_week, ['пара', 'пары', 'пар'])} в неделю</span></div>
    <div class="stack" style="gap:22px;margin-top:18px">
      <section><div class="sub-title" style="margin-bottom:6px">Время для этого предмета</div>
        <p class="note" style="margin-bottom:8px">Необязательно. Если для предмета время особенно важно (например, лекции лучше утром) — отметьте. Иначе оставьте как есть: учтётся общее время из первого шага.</p><div id="grid" data-no-autofocus></div></section>
      <section><div class="sub-title" style="margin-bottom:6px">Аудитория</div>
        ${data.tags.length ? fieldBox('Что нужно в аудитории (желательно)', chipChecks('tags', data.tags.map(t => [t, t]), a.tags)) : ''}
        ${fieldBox('Предпочитаемые аудитории', multiPicker('rooms', roomOpts, a.rooms, { placeholder: 'Без предпочтений' }), 'Можно не выбирать.')}</section>
      <section><div class="sub-title" style="margin-bottom:6px">Как разнести пары по неделе</div>
        <div class="segmented vertical">${Object.entries(SPREAD_MODES).map(([k, t]) => h`<label><input type="radio" name="spread" value="${k}" ${a.spread === k ? raw('checked') : ''}>${t}${k === 'even' ? ' (по умолчанию)' : ''}</label>`)}</div>
        <div class="row" style="margin-top:10px"><span class="muted">Минимум дней между занятиями:</span>${stepper('gap', a.min_gap_days, { min: 1, max: 3 })}</div>
        <p class="note" style="margin-top:6px">${WEEK_NOTE}</p>
        ${l.per_week >= 2 ? h`<div style="margin-top:14px">${fieldBox('Пары подряд в один день', selectBox('block', BLOCK_OPTIONS.filter(([n]) => n <= Math.max(1, l.per_week)), a.block), 'Например, «По 2» — хочу, чтобы пары стояли подряд, без окон между ними.')}</div>` : ''}</section>
      <section>${fieldBox('Комментарий по предмету (необязательно)', h`<textarea class="textarea" id="lcomment">${a.comment}</textarea>`)}</section></div>`;
}

function stepReview() {
  const n = (k, arr) => arr.filter(s => s.score === k).length;
  return h`<h1>Проверьте и отправьте</h1>
    <p class="muted" style="margin:6px 0 16px">После отправки вы сможете вернуться по этой же ссылке и изменить ответы.</p>
    <div class="stack" style="gap:8px">
      <div>Общее время: <span class="badge dark">занят ${n(0, ans.scores)}</span> <span class="badge">не желательно ${n(1, ans.scores)}</span> <span class="badge orange">желательно ${n(3, ans.scores)}</span></div>
      ${ans.lessons.map((a, i) => { const l = data.teacher.lessons[i]; return h`<div><b>${l.subject}</b> · ${l.group}: ${SPREAD_MODES[a.spread]}${a.spread === 'min_gap' ? ` (≥${a.min_gap_days} дн.)` : ''}${a.block > 1 ? `, по ${a.block} подряд` : ''}${a.tags.length ? `, теги: ${a.tags.join(', ')}` : ''}${a.slot_scores.length ? ', своё время задано' : ''}</div>`; })}
    </div>${error ? h`<div class="banner error" style="margin-top:16px">${error}</div>` : ''}`;
}

function render() {
  if (!data) return;
  if (sent) {
    app.innerHTML = String(h`<div class="card form-card"><h1>Спасибо!</h1><p class="muted" style="margin:8px 0 20px">Ваши пожелания сохранены и переданы составителю расписания.</p>
      <button class="btn" id="again">Изменить ответы</button></div>`);
    $('#again').onclick = () => { sent = false; step = 0; render(); };
    return;
  }
  const last = step === total() - 1;
  const body = step === 0 ? stepIntro() : last ? stepReview() : stepLesson(step - 1);
  app.innerHTML = String(h`<div class="card form-card">${dots()}<div id="step">${body}</div>
    <div class="form-foot"><button class="btn" id="back" ${step === 0 ? raw('disabled') : ''}>Назад</button>
      ${last ? h`<button class="btn btn-primary" id="send" ${busy ? raw('disabled') : ''}>${icon('check')} Отправить</button>` : h`<button class="btn btn-primary" id="next">Далее</button>`}</div></div>`);
  wireStep();
}

function wireStep() {
  const card = $('.form-card');
  wireComponents(card);
  card.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { step = +b.dataset.go; render(); window.scrollTo(0, 0); });
  $('#back').onclick = () => { step--; render(); window.scrollTo(0, 0); };
  const next = $('#next'); if (next) next.onclick = () => { step++; render(); window.scrollTo(0, 0); };
  const send = $('#send'); if (send) send.onclick = submit;
  const grid = $('#grid');
  if (step === 0) {
    mountScoreGrid(grid, { days: data.days, slots: data.slots, scores: ans.scores, onChange: s => { ans.scores = s; } });
    $('#maxpd').onchange = e => { ans.max_per_day = e.target.value ? Math.max(1, +e.target.value) : null; };
    $('#comment').oninput = e => { ans.comment = e.target.value; };
  } else if (step < total() - 1) {
    const a = ans.lessons[step - 1];
    mountScoreGrid(grid, { days: data.days, slots: data.slots, scores: a.slot_scores, onChange: s => { a.slot_scores = s; } });
    card.addEventListener('pickerchange', e => { if (e.detail.name === 'rooms') a.rooms = e.detail.values.map(Number); });
    card.addEventListener('change', e => {
      const el = e.target;
      if (el.name === 'tags') a.tags = [...card.querySelectorAll('input[name=tags]:checked')].map(x => x.value);
      if (el.name === 'spread') a.spread = el.value;
      if (el.name === 'gap') a.min_gap_days = Math.max(1, Math.min(3, +el.value || 1));
      if (el.name === 'block') a.block = Math.max(1, +el.value || 1);
    });
    $('#lcomment').oninput = e => { a.comment = e.target.value; };
  }
}

async function submit() {
  busy = true; error = ''; render();
  const body = { scores: ans.scores, max_per_day: ans.max_per_day, comment: ans.comment,
    lessons: ans.lessons.map(a => ({ lesson_id: a.lesson_id, slot_scores: a.slot_scores, rooms_preferred: { tags: a.tags, rooms: a.rooms, min_capacity: null },
      spread: a.spread, min_gap_days: a.min_gap_days, block: a.block, comment: a.comment })) };
  try { await api.submitTeacherForm(token, body); sent = true; } catch (e) { error = e.message; }
  busy = false; render();
}

(async () => {
  if (!token) { app.innerHTML = String(h`<div class="card form-card"><h1>Ссылка неполная</h1><p class="muted">Откройте форму по ссылке, которую вам прислали.</p></div>`); return; }
  try { data = await api.teacherForm(token); initAnswer(); render(); }
  catch (e) { app.innerHTML = String(h`<div class="card form-card"><h1>Форма недоступна</h1><p class="muted" style="margin-top:8px">${e.message}</p></div>`); }
})();
