// Клиент бэкенда: расчёт расписания и формы для преподавателей.
const BASE = (typeof localStorage !== 'undefined' && localStorage.getItem('apiBase')) || '';

async function call(path, opts = {}) {
  let r;
  try {
    r = await fetch(BASE + path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  } catch {
    throw new Error('Нет связи с сервером. Запустите бэкенд: uvicorn app.main:app --reload (папка backend).');
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const lines = data.errors || (Array.isArray(data.detail) ? data.detail.map(d => `${d.loc.slice(1).join(' → ')}: ${d.msg}`) : [data.detail || `Ошибка ${r.status}`]);
    throw Object.assign(new Error(lines[0]), { lines, status: r.status });
  }
  return data;
}
const post = (p, body) => call(p, { method: 'POST', body: JSON.stringify(body) });

export const generate = cfg => post('/api/generate', cfg);
export const demoData = () => call('/api/demo-data');
export const createForm = spec => post('/api/forms', spec);
export const formStatus = (id, key) => call(`/api/forms/${id}?key=${encodeURIComponent(key)}`);
export const closeForm = (id, key) => call(`/api/forms/${id}?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
export const teacherForm = token => call(`/api/forms/t/${encodeURIComponent(token)}`);
export const submitTeacherForm = (token, answer) => call(`/api/forms/t/${encodeURIComponent(token)}`, { method: 'PUT', body: JSON.stringify(answer) });
