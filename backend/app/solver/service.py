"""Запуск решателя и сборка ответа."""
import os

from ortools.sat.python import cp_model

from .. import schemas as s
from .context import DAY_NAMES, Ctx
from .diagnose import diagnose
from .model import build_model
from .prechecks import precheck


def solve(cfg: s.ScheduleConfig) -> dict:
    c = Ctx(cfg)
    meta = {
        "days": cfg.days, "day_names": DAY_NAMES[:cfg.days],
        "slots": [x.model_dump() for x in cfg.slots],
        "groups": [{"id": g.id, "name": g.name} for g in cfg.groups],
        "teachers": [{"id": t.id, "name": t.name} for t in cfg.teachers],
        "rooms": [{"id": r.id, "name": r.name} for r in cfg.rooms],
    }
    base = {"status": "", "seed": cfg.seed, "solve_time_ms": 0, "objective": None, "schedule": [],
            "errors": [], "warnings": [], "stats": {}, "meta": meta}

    pre = precheck(c)
    if pre:
        return {**base, "status": "INFEASIBLE", "errors": pre}

    built = build_model(c)
    solver = cp_model.CpSolver()
    p = solver.parameters
    p.max_time_in_seconds = cfg.time_limit_sec
    p.random_seed = cfg.seed
    # Детерминированный режим: одинаковые данные + одинаковый seed => одинаковое расписание.
    p.num_workers = min(8, os.cpu_count() or 1)
    p.interleave_search = p.num_workers > 1
    status = solver.Solve(built.model)
    name = solver.StatusName(status)
    base.update(status=name, solve_time_ms=round(solver.WallTime() * 1000))

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        slot_ids = [x.id for x in cfg.slots]
        base_time = {(b.lesson_id, b.day, b.slot_id) for b in cfg.baseline}
        schedule, liked, disliked, changed = [], 0, 0, 0
        for (lid, d, sl, rid), v in built.x.items():
            if not solver.Value(v):
                continue
            l = c.lessons[lid]
            sid = slot_ids[sl]
            ts, ls = c.scores(l, d, sid)
            liked += (ts + ls - 4) > 0
            disliked += (ts + ls - 4) < 0
            moved = bool(base_time) and (lid, d, sid) not in base_time
            changed += moved
            schedule.append({
                "lesson_id": lid, "subject_id": l.subject_id, "subject": c.subjects[l.subject_id].name,
                "group_id": l.group_id, "group": c.groups[l.group_id].name,
                "teacher_id": l.teacher_id, "teacher": c.teachers[l.teacher_id].name,
                "room_id": rid, "room": c.rooms[rid].name, "day": d, "slot_id": sid, "changed": moved,
            })
        schedule.sort(key=lambda a: (a["day"], slot_ids.index(a["slot_id"])))
        base["schedule"] = schedule
        base["objective"] = solver.ObjectiveValue()
        base["stats"] = {
            "windows": sum(solver.Value(w) for w in built.window_vars),
            "liked": liked, "disliked": disliked,
            "spacing_violations": sum(solver.Value(v) for v in built.spacing_viol),
            "changed": changed if base_time else None,
            "lessons_placed": len(schedule),
        }
        if status == cp_model.FEASIBLE:
            base["warnings"].append(f"Лимит времени ({cfg.time_limit_sec:g} с) истёк: расписание корректное, "
                                    f"но оптимальность не доказана. Увеличьте лимит в «Параметрах».")
    elif status == cp_model.INFEASIBLE:
        base["errors"] = diagnose(c) or [
            "Расписание составить невозможно: жёсткие условия противоречат друг другу, причину автоматически "
            "определить не удалось. Проверьте нагрузку, занятость преподавателей, аудитории и закреплённые пары."]
    elif status == cp_model.UNKNOWN:
        base["errors"] = [f"Решение не найдено за {cfg.time_limit_sec:g} с. Увеличьте лимит времени или ослабьте условия."]
    else:
        base["errors"] = [f"Модель некорректна (статус {name})."]
    return base
