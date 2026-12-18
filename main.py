"""Генератор расписания на неделю: FastAPI + OR-Tools CP-SAT.

Запуск:  uvicorn main:app --reload
Открыть: http://127.0.0.1:8000  (Swagger: /docs)

Проекты (конфигурация + результат) автосохраняются в папку ./projects
(другая папка: переменная окружения SCHEDULER_DATA_DIR).
"""
import json
import os
import re
from collections import defaultdict
from pathlib import Path
from typing import Optional

from fastapi import Body, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from ortools.sat.python import cp_model
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).parent
DATA_DIR = Path(os.environ.get("SCHEDULER_DATA_DIR", BASE_DIR / "projects")).resolve()
DAY_NAMES = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"]
DAY_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
ROOM_TYPE_NAMES = {"classroom": "обычная", "lab": "лаборатория", "gym": "спортзал"}


# --------------------------------------------------------------------------- #
# Pydantic-модели
# --------------------------------------------------------------------------- #
class Slot(BaseModel):
    id: int
    name: str
    start: str
    end: str


class Room(BaseModel):
    id: int
    name: str
    capacity: int = Field(gt=0)
    type: str = "classroom"  # classroom | lab | gym


class Group(BaseModel):
    id: int
    name: str
    size: int = Field(gt=0)


class SlotRef(BaseModel):
    day: int = Field(ge=0, le=6)
    slot_id: int


class Teacher(BaseModel):
    id: int
    name: str
    unavailable: list[SlotRef] = Field(default_factory=list)  # жёстко: нельзя
    preferred: list[SlotRef] = Field(default_factory=list)    # мягко: желательно
    max_per_day: Optional[int] = Field(default=None, ge=1)    # жёстко: макс. пар в день


class Subject(BaseModel):
    id: int
    name: str
    room_type: str = "classroom"  # какой тип аудитории нужен предмету
    allowed_days: list[int] = Field(default_factory=list)  # пусто = любой день


class Lesson(BaseModel):
    id: int
    subject_id: int
    group_id: int
    teacher_id: int
    per_week: int = Field(ge=1)
    allowed_days: Optional[list[int]] = None  # доп. ограничение (пересекается с днями предмета)
    room_type: Optional[str] = None           # None = как у предмета


class Pin(BaseModel):
    """Закреплённое занятие: одна пара lesson_id точно в этот день/слот/аудиторию."""
    lesson_id: int
    day: int = Field(ge=0, le=6)
    slot_id: int
    room_id: int


class Weights(BaseModel):
    windows: int = Field(default=10, ge=0)     # штраф за «окно» группы
    preferences: int = Field(default=1, ge=0)  # награда за попадание в желаемый слот
    # штраф за каждую пару в этот день недели (Пн..Вс); суббота по умолчанию «нежелательна»
    day_penalty: list[int] = Field(default_factory=lambda: [0, 0, 0, 0, 0, 3, 0])


class ScheduleConfig(BaseModel):
    days: int = Field(default=6, ge=1, le=7)
    slots: list[Slot]
    rooms: list[Room]
    groups: list[Group]
    teachers: list[Teacher]
    subjects: list[Subject]
    lessons: list[Lesson]
    pins: list[Pin] = Field(default_factory=list)
    weights: Weights = Field(default_factory=Weights)
    time_limit_sec: float = Field(default=10.0, gt=0, le=300)


# --------------------------------------------------------------------------- #
# Вспомогательное
# --------------------------------------------------------------------------- #
def eff_days(cfg: ScheduleConfig, l: Lesson, subj: Subject) -> list[int]:
    days = set(range(cfg.days))
    if subj.allowed_days:
        days &= set(subj.allowed_days)
    if l.allowed_days:
        days &= set(l.allowed_days)
    return sorted(days)


def eff_room_type(l: Lesson, subj: Subject) -> str:
    return l.room_type or subj.room_type


def type_name(t: str) -> str:
    return ROOM_TYPE_NAMES.get(t, t)


def lesson_title(cfg: ScheduleConfig, l: Lesson) -> str:
    s = next((x for x in cfg.subjects if x.id == l.subject_id), None)
    g = next((x for x in cfg.groups if x.id == l.group_id), None)
    t = next((x for x in cfg.teachers if x.id == l.teacher_id), None)
    return f"«{s.name if s else '?'}» ({g.name if g else '?'}, {t.name if t else '?'})"


# --------------------------------------------------------------------------- #
# Валидация ссылок и предпроверки (понятные причины неразрешимости)
# --------------------------------------------------------------------------- #
def validate_refs(cfg: ScheduleConfig) -> list[str]:
    errs: list[str] = []
    for name, items in [("слоты", cfg.slots), ("аудитории", cfg.rooms), ("группы", cfg.groups),
                        ("преподаватели", cfg.teachers), ("предметы", cfg.subjects), ("нагрузка", cfg.lessons)]:
        ids = [i.id for i in items]
        if len(ids) != len(set(ids)):
            errs.append(f"Повторяющиеся ID в разделе «{name}».")
    if not cfg.slots:
        errs.append("Не задано ни одного слота звонков.")
    group_ids = {g.id for g in cfg.groups}
    teacher_ids = {t.id for t in cfg.teachers}
    subject_ids = {s.id for s in cfg.subjects}
    slot_ids = {s.id for s in cfg.slots}
    room_ids = {r.id for r in cfg.rooms}
    lesson_ids = {l.id for l in cfg.lessons}
    for s in cfg.subjects:
        if any(not 0 <= d < cfg.days for d in s.allowed_days):
            errs.append(f"Предмет «{s.name}»: день вне диапазона недели.")
    for l in cfg.lessons:
        if l.subject_id not in subject_ids:
            errs.append(f"Нагрузка с ID {l.id}: предмет с ID {l.subject_id} не существует.")
        if l.group_id not in group_ids:
            errs.append(f"Нагрузка с ID {l.id}: группа с ID {l.group_id} не существует.")
        if l.teacher_id not in teacher_ids:
            errs.append(f"Нагрузка с ID {l.id}: преподаватель с ID {l.teacher_id} не существует.")
        if any(not 0 <= d < cfg.days for d in l.allowed_days or []):
            errs.append(f"Нагрузка с ID {l.id}: день вне диапазона недели.")
    for t in cfg.teachers:
        for ref in t.unavailable + t.preferred:
            if ref.slot_id not in slot_ids or ref.day >= cfg.days:
                errs.append(f"Преподаватель {t.name}: ссылка на несуществующий слот (день {ref.day}, слот {ref.slot_id}).")
                break
    for p in cfg.pins:
        if p.lesson_id not in lesson_ids or p.slot_id not in slot_ids or p.room_id not in room_ids or p.day >= cfg.days:
            errs.append("Есть закреплённое занятие, ссылающееся на удалённое занятие, слот, аудиторию или день. "
                        "Удалите его из списка закреплённых.")
            break
    return errs


def check_pins(cfg: ScheduleConfig) -> list[str]:
    errs: list[str] = []
    lessons = {l.id: l for l in cfg.lessons}
    subjects = {s.id: s for s in cfg.subjects}
    groups = {g.id: g for g in cfg.groups}
    rooms = {r.id: r for r in cfg.rooms}
    slots = {s.id: s for s in cfg.slots}
    teachers = {t.id: t for t in cfg.teachers}
    unav = {t.id: {(r.day, r.slot_id) for r in t.unavailable} for t in cfg.teachers}

    per_lesson = defaultdict(int)
    seen = set()
    occupied = defaultdict(list)  # (вид, id, day, slot) -> [pin]
    for p in cfg.pins:
        l = lessons[p.lesson_id]
        g, t, r, s = groups[l.group_id], teachers[l.teacher_id], rooms[p.room_id], subjects[l.subject_id]
        where = f"{DAY_SHORT[p.day]}, {slots[p.slot_id].name}, ауд. {r.name}"
        head = f"Закреплено {lesson_title(cfg, l)} — {where}"
        if (p.lesson_id, p.day, p.slot_id) in seen:
            errs.append(f"{head}: дубликат закрепления.")
        seen.add((p.lesson_id, p.day, p.slot_id))
        per_lesson[l.id] += 1
        reasons = []
        if p.day not in eff_days(cfg, l, s):
            reasons.append("это занятие нельзя ставить в этот день")
        if (p.day, p.slot_id) in unav[t.id]:
            reasons.append("преподаватель в это время недоступен")
        if r.capacity < g.size:
            reasons.append(f"в аудитории {r.capacity} мест, а в группе {g.size}")
        if r.type != eff_room_type(l, s):
            reasons.append(f"нужна аудитория типа «{type_name(eff_room_type(l, s))}»")
        if reasons:
            errs.append(f"{head}: " + "; ".join(reasons) + ".")
        occupied[("teacher", t.id, p.day, p.slot_id)].append((p, f"преподаватель {t.name}"))
        occupied[("group", g.id, p.day, p.slot_id)].append((p, f"группа {g.name}"))
        occupied[("room", r.id, p.day, p.slot_id)].append((p, f"аудитория {r.name}"))
    for l in cfg.lessons:
        if per_lesson[l.id] > l.per_week:
            errs.append(f"{lesson_title(cfg, l)}: закреплено {per_lesson[l.id]} пар, а в неделе их {l.per_week}.")
    for (kind, _id, d, sid), items in occupied.items():
        if len(items) > 1:
            errs.append(f"Два закреплённых занятия одновременно ({DAY_SHORT[d]}, {slots[sid].name}): {items[0][1]}.")
    return errs


def precheck(cfg: ScheduleConfig) -> list[str]:
    """Дешёвые проверки, которые находят большинство причин неразрешимости до запуска солвера."""
    errs: list[str] = []
    D, S = cfg.days, len(cfg.slots)
    slot_ids = [s.id for s in cfg.slots]
    groups = {g.id: g for g in cfg.groups}
    teachers = {t.id: t for t in cfg.teachers}
    subjects = {s.id: s for s in cfg.subjects}
    unav = {t.id: {(r.day, r.slot_id) for r in t.unavailable} for t in cfg.teachers}

    def free_in_day(t: Teacher, d: int) -> int:
        return sum(1 for sid in slot_ids if (d, sid) not in unav[t.id])

    def teacher_day_cap(t: Teacher, d: int) -> int:
        return min(free_in_day(t, d), t.max_per_day or S)

    group_load, teacher_load, type_load = defaultdict(int), defaultdict(int), defaultdict(int)
    for l in cfg.lessons:
        g, t, s = groups[l.group_id], teachers[l.teacher_id], subjects[l.subject_id]
        group_load[g.id] += l.per_week
        teacher_load[t.id] += l.per_week
        title = lesson_title(cfg, l)
        rtype = eff_room_type(l, s)

        rooms_ok = [r for r in cfg.rooms if r.type == rtype and r.capacity >= g.size]
        if not rooms_ok:
            errs.append(f"{title}: нет аудитории типа «{type_name(rtype)}» вместимостью не меньше {g.size} "
                        f"(размер группы {g.name}).")
            continue
        type_load[rtype] += l.per_week

        cap = sum(teacher_day_cap(t, d) for d in eff_days(cfg, l, s))
        if cap < l.per_week:
            errs.append(f"{title}: нужно {l.per_week} пар в неделю, но с учётом разрешённых дней, "
                        f"недоступности преподавателя и его лимита «в день» помещается максимум {cap}.")

    for gid, load in group_load.items():
        if load > D * S:
            errs.append(f"Группа {groups[gid].name}: нагрузка {load} пар, а в неделе только {D * S} слотов.")
    for tid, load in teacher_load.items():
        t = teachers[tid]
        cap = sum(teacher_day_cap(t, d) for d in range(D))
        if load > cap:
            errs.append(f"Преподаватель {t.name}: нагрузка {load} пар, но с учётом недоступности и лимита "
                        f"«в день» доступно максимум {cap}.")
    for rtype, load in type_load.items():
        n_rooms = sum(1 for r in cfg.rooms if r.type == rtype)
        if load > n_rooms * D * S:
            errs.append(f"Аудитории типа «{type_name(rtype)}»: нужно {load} пар, "
                        f"а суммарно доступно {n_rooms * D * S} слотов.")
    errs += check_pins(cfg)
    return errs


# --------------------------------------------------------------------------- #
# CP-SAT модель
# --------------------------------------------------------------------------- #
def build_model(cfg: ScheduleConfig, with_assumptions: bool = False):
    model = cp_model.CpModel()
    D, S = cfg.days, len(cfg.slots)
    sidx = {s.id: i for i, s in enumerate(cfg.slots)}
    groups = {g.id: g for g in cfg.groups}
    teachers = {t.id: t for t in cfg.teachers}
    subjects = {s.id: s for s in cfg.subjects}
    unav = {t.id: {(r.day, sidx[r.slot_id]) for r in t.unavailable} for t in cfg.teachers}
    pref = {t.id: {(r.day, sidx[r.slot_id]) for r in t.preferred} for t in cfg.teachers}
    day_pen = (list(cfg.weights.day_penalty) + [0] * 7)[:7]

    # Переменные x[lesson, day, slot, room] создаются ТОЛЬКО для допустимых комбинаций:
    # вместимость, тип аудитории, дни предмета/занятия и недоступность преподавателя
    # выполняются по построению (недопустимых переменных просто нет, то есть они == 0).
    x: dict[tuple, cp_model.IntVar] = {}
    by_lesson = defaultdict(list)
    by_teacher, by_teacher_day = defaultdict(list), defaultdict(list)
    by_group, by_room = defaultdict(list), defaultdict(list)
    pref_vars, day_terms = [], []

    for l in cfg.lessons:
        g, t, s = groups[l.group_id], teachers[l.teacher_id], subjects[l.subject_id]
        rooms_ok = [r for r in cfg.rooms if r.type == eff_room_type(l, s) and r.capacity >= g.size]
        for d in eff_days(cfg, l, s):
            for sl in range(S):
                if (d, sl) in unav[t.id]:
                    continue
                for r in rooms_ok:
                    v = model.NewBoolVar(f"x_{l.id}_{d}_{sl}_{r.id}")
                    x[(l.id, d, sl, r.id)] = v
                    by_lesson[l.id].append(v)
                    by_teacher[(t.id, d, sl)].append(v)
                    by_teacher_day[(t.id, d)].append(v)
                    by_group[(g.id, d, sl)].append(v)
                    by_room[(r.id, d, sl)].append(v)
                    if (d, sl) in pref[t.id]:
                        pref_vars.append(v)
                    if day_pen[d]:
                        day_terms.append(day_pen[d] * v)

    # Закреплённые занятия: жёстко == 1
    for p in cfg.pins:
        v = x.get((p.lesson_id, p.day, sidx[p.slot_id], p.room_id))
        if v is not None:
            model.Add(v == 1)

    # Покрытие нагрузки: ровно per_week занятий за неделю.
    assumption_lits: dict[int, Lesson] = {}
    lits = []
    for l in cfg.lessons:
        vs = by_lesson[l.id]
        if with_assumptions:
            a = model.NewBoolVar(f"a_{l.id}")
            lits.append(a)
            assumption_lits[a.Index()] = l
            if vs:
                model.Add(sum(vs) == l.per_week).OnlyEnforceIf(a)
            else:
                model.Add(a == 0)
        else:
            if vs:
                model.Add(sum(vs) == l.per_week)
            else:
                model.AddBoolOr([])
    if with_assumptions:
        model.AddAssumptions(lits)

    # Конфликты преподавателя, группы (заодно «один урок — один раз в слот»), аудитории.
    for vs in by_teacher.values():
        model.AddAtMostOne(vs)
    for vs in by_group.values():
        model.AddAtMostOne(vs)
    for vs in by_room.values():
        model.AddAtMostOne(vs)

    # Лимит пар преподавателя в день.
    for (tid, d), vs in by_teacher_day.items():
        mx = teachers[tid].max_per_day
        if mx is not None and len(vs) > mx:
            model.Add(sum(vs) <= mx)

    # ---- Мягкие ограничения: окна групп ----
    window_vars = []
    for g in cfg.groups:
        for d in range(D):
            busy = []
            for sl in range(S):
                b = model.NewBoolVar(f"busy_{g.id}_{d}_{sl}")
                model.Add(b == sum(by_group.get((g.id, d, sl), [])))
                busy.append(b)
            if S < 3:
                continue
            # before[s] = «до слота s была пара», after[s] = «после слота s будет пара».
            # Хватает нижних границ: минимизация сама не завышает эти переменные.
            before = [model.NewBoolVar(f"bf_{g.id}_{d}_{sl}") for sl in range(S)]
            after = [model.NewBoolVar(f"af_{g.id}_{d}_{sl}") for sl in range(S)]
            for sl in range(1, S):
                model.Add(before[sl] >= busy[sl - 1])
                if sl >= 2:
                    model.Add(before[sl] >= before[sl - 1])
            for sl in range(S - 1):
                model.Add(after[sl] >= busy[sl + 1])
                if sl <= S - 3:
                    model.Add(after[sl] >= after[sl + 1])
            for sl in range(1, S - 1):
                w = model.NewBoolVar(f"win_{g.id}_{d}_{sl}")
                model.Add(w >= before[sl] + after[sl] - busy[sl] - 1)
                window_vars.append(w)

    # ---- Целевая функция ----
    model.Minimize(cfg.weights.windows * sum(window_vars)
                   - cfg.weights.preferences * sum(pref_vars)
                   + sum(day_terms))
    return model, x, window_vars, pref_vars, assumption_lits


def diagnose(cfg: ScheduleConfig) -> list[str]:
    """Если предпроверки ничего не нашли, а солвер сказал INFEASIBLE — ищем минимальное конфликтующее ядро нагрузки."""
    model, _, _, _, lits = build_model(cfg, with_assumptions=True)
    all_lits = [model.GetBoolVarFromProtoIndex(i) for i in lits]

    def solve_with(subset) -> tuple[int, list[int]]:
        model.ClearAssumptions()
        model.AddAssumptions(subset)
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = 3.0
        solver.parameters.num_workers = 1
        st = solver.Solve(model)
        core = solver.SufficientAssumptionsForInfeasibility() if st == cp_model.INFEASIBLE else []
        return st, list(core)

    st, core = solve_with(all_lits)
    if st != cp_model.INFEASIBLE or not core:
        return []
    core_set = list(core)
    for idx in list(core_set):  # сжатие ядра до минимального
        trial = [i for i in core_set if i != idx]
        if not trial:
            continue
        st, sub = solve_with([model.GetBoolVarFromProtoIndex(i) for i in trial])
        if st == cp_model.INFEASIBLE:
            core_set = sub or trial
    lessons = [lits[i] for i in core_set if i in lits]
    if not lessons:
        return []
    names = "; ".join(lesson_title(cfg, l) for l in lessons)
    pins_note = " Учтите, что закреплённые занятия тоже участвуют в конфликте." if cfg.pins else ""
    return [f"Конфликтующий набор нагрузки: {names}. По отдельности каждое занятие можно разместить, "
            f"а вместе — нет (общие преподаватели, группы, аудитории или слоты). "
            f"Ослабьте ограничения у этих занятий или уменьшите их количество.{pins_note}"]


# --------------------------------------------------------------------------- #
# FastAPI
# --------------------------------------------------------------------------- #
app = FastAPI(title="Генератор расписания")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def solve(cfg: ScheduleConfig) -> dict:
    groups = {g.id: g for g in cfg.groups}
    teachers = {t.id: t for t in cfg.teachers}
    rooms = {r.id: r for r in cfg.rooms}
    lessons = {l.id: l for l in cfg.lessons}
    subjects = {s.id: s for s in cfg.subjects}
    meta = {
        "days": cfg.days,
        "day_names": DAY_NAMES[:cfg.days],
        "slots": [s.model_dump() for s in cfg.slots],
        "groups": [{"id": g.id, "name": g.name} for g in cfg.groups],
        "teachers": [{"id": t.id, "name": t.name} for t in cfg.teachers],
        "rooms": [{"id": r.id, "name": r.name} for r in cfg.rooms],
    }
    base = {"status": "", "solve_time_ms": 0, "objective": None, "schedule": [], "errors": [],
            "warnings": [], "stats": {}, "meta": meta}

    pre = precheck(cfg)
    if pre:
        return {**base, "status": "INFEASIBLE", "errors": pre}

    model, x, window_vars, pref_vars, _ = build_model(cfg)
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = cfg.time_limit_sec
    solver.parameters.num_workers = min(8, os.cpu_count() or 1)
    solver.parameters.random_seed = 1
    status = solver.Solve(model)
    name = solver.StatusName(status)
    base.update(status=name, solve_time_ms=round(solver.WallTime() * 1000))

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        slot_order = [s.id for s in cfg.slots]
        schedule = []
        for (lid, d, sl, rid), v in x.items():
            if solver.Value(v):
                l = lessons[lid]
                schedule.append({
                    "lesson_id": lid, "subject_id": l.subject_id, "subject": subjects[l.subject_id].name,
                    "group_id": l.group_id, "group": groups[l.group_id].name,
                    "teacher_id": l.teacher_id, "teacher": teachers[l.teacher_id].name,
                    "room_id": rid, "room": rooms[rid].name,
                    "day": d, "slot_id": slot_order[sl],
                })
        schedule.sort(key=lambda a: (a["day"], slot_order.index(a["slot_id"])))
        base["schedule"] = schedule
        base["objective"] = solver.ObjectiveValue()
        base["stats"] = {"windows": sum(solver.Value(w) for w in window_vars),
                         "preferred_hits": sum(solver.Value(v) for v in pref_vars),
                         "lessons_placed": len(schedule)}
        if status == cp_model.FEASIBLE:
            base["warnings"].append(f"Лимит времени ({cfg.time_limit_sec:g} с) истёк: расписание корректное, "
                                    f"но оптимальность не доказана. Увеличьте лимит для лучшего результата.")
    elif status == cp_model.INFEASIBLE:
        base["errors"] = diagnose(cfg) or [
            "Расписание составить невозможно: жёсткие ограничения противоречат друг другу, "
            "причину автоматически определить не удалось. Проверьте нагрузку, доступность преподавателей, "
            "аудитории и закреплённые занятия."]
    elif status == cp_model.UNKNOWN:
        base["errors"] = [f"Солвер не нашёл решение за {cfg.time_limit_sec:g} с. "
                          f"Увеличьте лимит времени или ослабьте ограничения."]
    else:
        base["errors"] = [f"Модель некорректна (статус {name})."]
    return base


@app.post("/api/generate")
def generate(cfg: ScheduleConfig):
    # Обычный `def`: FastAPI запустит его в пуле потоков, тяжёлый solve не блокирует event loop.
    errs = validate_refs(cfg)
    if errs:
        return JSONResponse(status_code=422, content={"status": "INVALID_INPUT", "errors": errs})
    return solve(cfg)


# --------------------------------------------------------------------------- #
# Проекты на диске (автосохранение)
# --------------------------------------------------------------------------- #
NAME_RE = re.compile(r"^[\w\- .]{1,64}$")


def project_path(name: str) -> Path:
    if not NAME_RE.fullmatch(name) or name.startswith(".") or name != name.strip():
        raise HTTPException(400, "Недопустимое имя проекта: буквы, цифры, пробел, точка, дефис, до 64 символов.")
    path = (DATA_DIR / f"{name}.json").resolve()
    if path.parent != DATA_DIR:
        raise HTTPException(400, "Недопустимое имя проекта.")
    return path


@app.get("/api/projects")
def list_projects():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    items = sorted(DATA_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    return {"dir": str(DATA_DIR), "projects": [{"name": p.stem, "modified": p.stat().st_mtime} for p in items]}


@app.get("/api/projects/{name}")
def get_project(name: str):
    path = project_path(name)
    if not path.exists():
        raise HTTPException(404, "Проект не найден.")
    return json.loads(path.read_text(encoding="utf-8"))


@app.put("/api/projects/{name}")
def put_project(name: str, data: dict = Body(...)):
    path = project_path(name)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)  # атомарная замена: файл не повредится при сбое
    return {"ok": True, "path": str(path), "modified": path.stat().st_mtime}


@app.delete("/api/projects/{name}")
def delete_project(name: str):
    path = project_path(name)
    if path.exists():
        path.unlink()
    return {"ok": True}


# --------------------------------------------------------------------------- #
# Демо-данные и страница
# --------------------------------------------------------------------------- #
@app.get("/api/demo-data")
def demo_data() -> ScheduleConfig:
    slots = [
        Slot(id=1, name="1 пара", start="09:00", end="10:30"),
        Slot(id=2, name="2 пара", start="10:40", end="12:10"),
        Slot(id=3, name="3 пара", start="12:40", end="14:10"),
        Slot(id=4, name="4 пара", start="14:20", end="15:50"),
    ]
    rooms = [
        Room(id=1, name="101", capacity=15, type="classroom"),
        Room(id=2, name="202", capacity=30, type="classroom"),
        Room(id=3, name="Спортзал", capacity=40, type="gym"),
    ]
    groups = [Group(id=1, name="Группа А", size=25), Group(id=2, name="Группа Б", size=10)]
    friday = 4
    teachers = [
        # Иванов: пятница недоступна, не более 2 пар в день, желательно утро пн-ср
        Teacher(id=1, name="Иванов И.И.", max_per_day=2,
                unavailable=[SlotRef(day=friday, slot_id=s.id) for s in slots],
                preferred=[SlotRef(day=d, slot_id=sid) for d in (0, 1, 2) for sid in (1, 2)]),
        Teacher(id=2, name="Петрова А.С.",
                unavailable=[SlotRef(day=2, slot_id=s.id) for s in slots],
                preferred=[SlotRef(day=d, slot_id=2) for d in (0, 1, 3)]),
        Teacher(id=3, name="Сидоров П.Н."),
        Teacher(id=4, name="Козлова Е.В.", max_per_day=3,
                unavailable=[SlotRef(day=0, slot_id=1), SlotRef(day=0, slot_id=2)]),
        Teacher(id=5, name="Смирнова О.Д.", preferred=[SlotRef(day=3, slot_id=s) for s in (1, 2)]),
    ]
    subjects = [
        Subject(id=1, name="Математика"),
        Subject(id=2, name="Физика"),
        Subject(id=3, name="Информатика"),
        Subject(id=4, name="Литература"),
        # Физкультура: строго во вторник, в спортзале
        Subject(id=5, name="Физкультура", room_type="gym", allowed_days=[1]),
    ]
    plan = [(1, 1, 3), (2, 2, 2), (3, 4, 2), (4, 5, 2), (5, 3, 1)]  # (subject, teacher, пар/нед)
    lessons, lid = [], 0
    for gid in (1, 2):
        for subj, tid, n in plan:
            lid += 1
            lessons.append(Lesson(id=lid, subject_id=subj, group_id=gid, teacher_id=tid, per_week=n))
    return ScheduleConfig(days=6, slots=slots, rooms=rooms, groups=groups, teachers=teachers,
                          subjects=subjects, lessons=lessons)


@app.get("/")
def index():
    return FileResponse(BASE_DIR / "index.html")
