import * as fs from '../fs.js';
import { h, fmtDateTime } from '../utils.js';
import { icon } from '../ui/icons.js';

let recent = [], draft = null;
export async function loadStartData() { recent = await fs.listRecent().catch(() => []); draft = await fs.loadDraft().catch(() => null); }

export const render = () => h`<div class="page"><div class="card start">
  <h1>Генератор расписания</h1>
  <p class="muted">Задайте аудитории, группы, преподавателей и занятия — получите расписание, которое можно подправить и пересчитать.</p>
  <div class="actions">
    <button class="btn btn-primary" data-action="start-new">${icon('plus')} Создать расписание</button>
    <button class="btn" data-action="start-open">${icon('folder')} Открыть файл…</button>
    <button class="btn btn-ghost" data-action="start-demo">Посмотреть на демо</button>
  </div>
  ${fs.fsSupported ? '' : h`<div class="banner warn" style="margin-top:16px">Ваш браузер не умеет сохранять в файл автоматически (это умеют Chrome, Edge, Opera). Работа пойдёт в черновике внутри браузера; файл можно скачать из меню проекта.</div>`}
  ${recent.length ? h`<div class="recent-list">${recent.map(r => h`<button class="recent-item" data-action="start-recent" data-name="${r.name}">${icon('file')}<b>${r.name}</b><span class="spacer"></span><span class="note">${fmtDateTime(r.ts)}</span></button>`)}</div>` : ''}
  ${draft?.text ? h`<div class="recent-list"><button class="recent-item" data-action="start-draft">${icon('history')}<b>Продолжить черновик из браузера</b><span class="spacer"></span><span class="note">${fmtDateTime(draft.ts)}</span></button></div>` : ''}
</div></div>`;
