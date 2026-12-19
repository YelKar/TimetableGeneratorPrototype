"""Алгоритм оптимизации расписания на базе Google OR-Tools CP-SAT."""
import os
from collections import defaultdict
from ortools.sat.python import cp_model

from models import (
    DAY_NAMES,
    DAY_SHORT,
    ROOM_TYPE_NAMES,
    Lesson,
    ScheduleConfig,
    Subject,
    Teacher,
)


class ScheduleSolver:
    def __init__(self, cfg: ScheduleConfig):
        self.cfg = cfg
        self.D = cfg.days
        self.S = len(cfg.slots)

        self.groups = {g.id: g for g in cfg.groups}
        self.teachers = {t.id: t for t in cfg.teachers}
        self.rooms = {r.id: r for r in cfg.rooms}
        self.lessons = {l.id: l for l in cfg.lessons}
        self.subjects = {s.id: s for s in cfg.subjects}
        self.slots = {s.id: s for s in cfg.slots}
        self.slot_order = [s.id for s in cfg.slots]
        self.sidx = {s.id: i for i, s in enumerate(cfg.slots)}

        self.unav = {
            t.id: {(r.day, self.sidx[r.slot_id]) for r in t.unavailable if r.slot_id in self.sidx}
            for t in cfg.teachers
        }
        self.pref = {
            t.id: {(r.day, self.sidx[r.slot_id]) for r in t.preferred if r.slot_id in self.sidx}
            for t in cfg.teachers
        }

    def eff_days(self, l: Lesson, subj: Subject) -> list[int]:
        days = set(range(self.D))
        if subj.allowed_days:
            days &= set(subj.allowed_days)
        if l.allowed_days:
            days &= set(l.allowed_days)
        return sorted(days)

    def eff_room_type(self, l: Lesson, subj: Subject) -> str:
        return l.room_type or subj.room_type

    @staticmethod
    def type_name(t: str) -> str:
        return ROOM_TYPE_NAMES.get(t, t)

    def lesson_title(self, l: Lesson) -> str:
        s = self.subjects.get(l.subject_id)
        g = self.groups.get(l.group_id)
        t = self.teachers.get(l.teacher_id)
        return f"«{s.name if s else '?'}» ({g.name if g else '?'}, {t.name if t else '?'})"

    def validate_refs(self) -> list[str]:
        errs: list[str] = []
        for name, items in [("слоты", self.cfg.slots), ("аудитории", self.cfg.rooms),
                            ("группы", self.cfg.groups), ("преподаватели", self.cfg.teachers),
                            ("предметы", self.cfg.subjects), ("нагрузка", self.cfg.lessons)]:
            ids = [i.id for i in items]
            if len(ids) != len(set(ids)):
                errs.append(f"Повторяющиеся ID в разделе «{name}».")

        if not self.cfg.slots:
            errs.append("Не задано ни одного слота звонков.")

        for s in self.cfg.subjects:
            if any(not 0 <= d < self.D for d in s.allowed_days):
                errs.append(f"Предмет «{s.name}»: день вне диапазона недели.")

        for l in self.cfg.lessons:
            if l.subject_id not in self.subjects:
                errs.append(f"Нагрузка ID {l.id}: предмет ID {l.subject_id} не существует.")
            if l.group_id not in self.groups:
                errs.append(f"Нагрузка ID {l.id}: группа ID {l.group_id} не существует.")
            if l.teacher_id not in self.teachers:
                errs.append(f"Нагрузка ID {l.id}: преподаватель ID {l.teacher_id} не существует.")
            if any(not 0 <= d < self.D for d in l.allowed_days or []):
                errs.append(f"Нагрузка ID {l.id}: день вне диапазона недели.")

        slot_ids = set(self.slots.keys())
        for t in self.cfg.teachers:
            for ref in t.unavailable + t.preferred:
                if ref.slot_id not in slot_ids or ref.day >= self.D:
                    errs.append(f"Преподаватель {t.name}: ссылка на несуществующий слот (день {ref.day}, слот {ref.slot_id}).")
                    break

        room_ids = set(self.rooms.keys())
        for p in self.cfg.pins:
            if p.lesson_id not in self.lessons or p.slot_id not in slot_ids or p.room_id not in room_ids or p.day >= self.D:
                errs.append("Есть закреплённое занятие, ссылающееся на удалённый объект. Удалите его.")
                break
        return errs

    def check_pins(self) -> list[str]:
        errs: list[str] = []
        unav = {t.id: {(r.day, r.slot_id) for r in t.unavailable} for t in self.cfg.teachers}
        per_lesson = defaultdict(int)
        seen = set()
        occupied = defaultdict(list)

        for p in self.cfg.pins:
            l = self.lessons[p.lesson_id]
            g, t, r, s = self.groups[l.group_id], self.teachers[l.teacher_id], self.rooms[p.room_id], self.subjects[l.subject_id]
            where = f"{DAY_SHORT[p.day]}, {self.slots[p.slot_id].name}, ауд. {r.name}"
            head = f"Закреплено {self.lesson_title(l)} — {where}"

            if (p.lesson_id, p.day, p.slot_id) in seen:
                errs.append(f"{head}: дубликат закрепления.")
            seen.add((p.lesson_id, p.day, p.slot_id))
            per_lesson[l.id] += 1

            reasons = []
            if p.day not in self.eff_days(l, s):
                reasons.append("это занятие нельзя ставить в этот день")
            if (p.day, p.slot_id) in unav[t.id]:
                reasons.append("преподаватель в это время недоступен")
            if r.capacity < g.size:
                reasons.append(f"в аудитории {r.capacity} мест, а в группе {g.size}")
            if r.type != self.eff_room_type(l, s):
                reasons.append(f"нужна аудитория типа «{self.type_name(self.eff_room_type(l, s))}»")
            if reasons:
                errs.append(f"{head}: " + "; ".join(reasons) + ".")

            occupied[("teacher", t.id, p.day, p.slot_id)].append((p, f"преподаватель {t.name}"))
            occupied[("group", g.id, p.day, p.slot_id)].append((p, f"группа {g.name}"))
            occupied[("room", r.id, p.day, p.slot_id)].append((p, f"аудитория {r.name}"))

        for l in self.cfg.lessons:
            if per_lesson[l.id] > l.per_week:
                errs.append(f"{self.lesson_title(l)}: закреплено {per_lesson[l.id]} пар, а в плане их {l.per_week}.")

        for (kind, _id, d, sid), items in occupied.items():
            if len(items) > 1:
                errs.append(f"Два закреплённых занятия одновременно ({DAY_SHORT[d]}, {self.slots[sid].name}): {items[0][1]}.")
        return errs

    def precheck(self) -> list[str]:
        errs: list[str] = []

        def free_in_day(t: Teacher, d: int) -> int:
            return sum(1 for sid in self.slot_order if (d, sid) not in self.unav[t.id])

        def teacher_day_cap(t: Teacher, d: int) -> int:
            return min(free_in_day(t, d), t.max_per_day or self.S)

        group_load, teacher_load, type_load = defaultdict(int), defaultdict(int), defaultdict(int)
        for l in self.cfg.lessons:
            g, t, s = self.groups[l.group_id], self.teachers[l.teacher_id], self.subjects[l.subject_id]
            group_load[g.id] += l.per_week
            teacher_load[t.id] += l.per_week
            title = self.lesson_title(l)
            rtype = self.eff_room_type(l, s)

            rooms_ok = [r for r in self.cfg.rooms if r.type == rtype and r.capacity >= g.size]
            if not rooms_ok:
                errs.append(f"{title}: нет аудитории типа «{self.type_name(rtype)}» вместимостью >= {g.size} (группа {g.name}).")
                continue
            type_load[rtype] += l.per_week

            cap = sum(teacher_day_cap(t, d) for d in self.eff_days(l, s))
            if cap < l.per_week:
                errs.append(f"{title}: нужно {l.per_week} пар в неделю, но доступно максимум {cap}.")

        for gid, load in group_load.items():
            if load > self.D * self.S:
                errs.append(f"Группа {self.groups[gid].name}: нагрузка {load} пар, а слотов только {self.D * self.S}.")

        for tid, load in teacher_load.items():
            t = self.teachers[tid]
            cap = sum(teacher_day_cap(t, d) for d in range(self.D))
            if load > cap:
                errs.append(f"Преподаватель {t.name}: нагрузка {load} пар, но доступно максимум {cap}.")

        for rtype, load in type_load.items():
            n_rooms = sum(1 for r in self.cfg.rooms if r.type == rtype)
            if load > n_rooms * self.D * self.S:
                errs.append(f"Аудитории типа «{self.type_name(rtype)}»: нужно {load} пар, а доступно только {n_rooms * self.D * self.S}.")

        errs += self.check_pins()
        return errs

    def build_model(self, with_assumptions: bool = False):
        model = cp_model.CpModel()
        day_pen = (list(self.cfg.weights.day_penalty) + [0] * 7)[:7]

        x: dict[tuple, cp_model.IntVar] = {}
        by_lesson = defaultdict(list)
        by_teacher, by_teacher_day = defaultdict(list), defaultdict(list)
        by_group, by_room = defaultdict(list), defaultdict(list)
        pref_vars, day_terms = [], []

        for l in self.cfg.lessons:
            g, t, s = self.groups[l.group_id], self.teachers[l.teacher_id], self.subjects[l.subject_id]
            rooms_ok = [r for r in self.cfg.rooms if r.type == self.eff_room_type(l, s) and r.capacity >= g.size]

            for d in self.eff_days(l, s):
                for sl in range(self.S):
                    if (d, sl) in self.unav[t.id]:
                        continue
                    for r in rooms_ok:
                        v = model.NewBoolVar(f"x_{l.id}_{d}_{sl}_{r.id}")
                        x[(l.id, d, sl, r.id)] = v
                        by_lesson[l.id].append(v)
                        by_teacher[(t.id, d, sl)].append(v)
                        by_teacher_day[(t.id, d)].append(v)
                        by_group[(g.id, d, sl)].append(v)
                        by_room[(r.id, d, sl)].append(v)

                        if (d, sl) in self.pref[t.id]:
                            pref_vars.append(v)
                        if day_pen[d]:
                            day_terms.append(day_pen[d] * v)

        for p in self.cfg.pins:
            v = x.get((p.lesson_id, p.day, self.sidx[p.slot_id], p.room_id))
            if v is not None:
                model.Add(v == 1)

        assumption_lits: dict[int, Lesson] = {}
        lits = []
        for l in self.cfg.lessons:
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

        for vs in by_teacher.values():
            model.AddAtMostOne(vs)
        for vs in by_group.values():
            model.AddAtMostOne(vs)
        for vs in by_room.values():
            model.AddAtMostOne(vs)

        for (tid, d), vs in by_teacher_day.items():
            mx = self.teachers[tid].max_per_day
            if mx is not None and len(vs) > mx:
                model.Add(sum(vs) <= mx)

        window_vars = []
        for g in self.cfg.groups:
            for d in range(self.D):
                busy = []
                for sl in range(self.S):
                    b = model.NewBoolVar(f"busy_{g.id}_{d}_{sl}")
                    model.Add(b == sum(by_group.get((g.id, d, sl), [])))
                    busy.append(b)
                if self.S < 3:
                    continue

                before = [model.NewBoolVar(f"bf_{g.id}_{d}_{sl}") for sl in range(self.S)]
                after = [model.NewBoolVar(f"af_{g.id}_{d}_{sl}") for sl in range(self.S)]
                for sl in range(1, self.S):
                    model.Add(before[sl] >= busy[sl - 1])
                    if sl >= 2:
                        model.Add(before[sl] >= before[sl - 1])
                for sl in range(self.S - 1):
                    model.Add(after[sl] >= busy[sl + 1])
                    if sl <= self.S - 3:
                        model.Add(after[sl] >= after[sl + 1])

                for sl in range(1, self.S - 1):
                    w = model.NewBoolVar(f"win_{g.id}_{d}_{sl}")
                    model.Add(w >= before[sl] + after[sl] - busy[sl] - 1)
                    window_vars.append(w)

        model.Minimize(
            self.cfg.weights.windows * sum(window_vars)
            - self.cfg.weights.preferences * sum(pref_vars)
            + sum(day_terms)
        )
        return model, x, window_vars, pref_vars, assumption_lits

    def diagnose(self) -> list[str]:
        model, _, _, _, lits = self.build_model(with_assumptions=True)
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
        for idx in list(core_set):
            trial = [i for i in core_set if i != idx]
            if not trial:
                continue
            st, sub = solve_with([model.GetBoolVarFromProtoIndex(i) for i in trial])
            if st == cp_model.INFEASIBLE:
                core_set = sub or trial

        conflicting_lessons = [lits[i] for i in core_set if i in lits]
        if not conflicting_lessons:
            return []

        names = "; ".join(self.lesson_title(l) for l in conflicting_lessons)
        pins_note = " Учтите, что закреплённые занятия тоже участвуют в конфликте." if self.cfg.pins else ""
        return [
            f"Конфликтующий набор нагрузки: {names}. По отдельности каждое занятие можно разместить, "
            f"а вместе — нет (конфликт за время, группы или аудитории). "
            f"Ослабьте ограничения или уменьшите количество пар.{pins_note}"
        ]

    def solve(self) -> dict:
        meta = {
            "days": self.D,
            "day_names": DAY_NAMES[:self.D],
            "slots": [s.model_dump() for s in self.cfg.slots],
            "groups": [{"id": g.id, "name": g.name} for g in self.cfg.groups],
            "teachers": [{"id": t.id, "name": t.name} for t in self.cfg.teachers],
            "rooms": [{"id": r.id, "name": r.name} for r in self.cfg.rooms],
        }
        res = {
            "status": "", "solve_time_ms": 0, "objective": None, "schedule": [],
            "errors": [], "warnings": [], "stats": {}, "meta": meta
        }

        pre_errors = self.precheck()
        if pre_errors:
            res.update(status="INFEASIBLE", errors=pre_errors)
            return res

        model, x, window_vars, pref_vars, _ = self.build_model()
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = self.cfg.time_limit_sec
        solver.parameters.num_workers = min(8, os.cpu_count() or 1)
        solver.parameters.random_seed = 1

        status = solver.Solve(model)
        status_name = solver.StatusName(status)
        res.update(status=status_name, solve_time_ms=round(solver.WallTime() * 1000))

        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            schedule = []
            for (lid, d, sl, rid), v in x.items():
                if solver.Value(v):
                    l = self.lessons[lid]
                    schedule.append({
                        "lesson_id": lid,
                        "subject_id": l.subject_id, "subject": self.subjects[l.subject_id].name,
                        "group_id": l.group_id, "group": self.groups[l.group_id].name,
                        "teacher_id": l.teacher_id, "teacher": self.teachers[l.teacher_id].name,
                        "room_id": rid, "room": self.rooms[rid].name,
                        "day": d, "slot_id": self.slot_order[sl],
                    })
            schedule.sort(key=lambda a: (a["day"], self.slot_order.index(a["slot_id"])))
            res["schedule"] = schedule
            res["objective"] = solver.ObjectiveValue()
            res["stats"] = {
                "windows": sum(solver.Value(w) for w in window_vars),
                "preferred_hits": sum(solver.Value(v) for v in pref_vars),
                "lessons_placed": len(schedule)
            }
            if status == cp_model.FEASIBLE:
                res["warnings"].append(
                    f"Лимит времени ({self.cfg.time_limit_sec:g} с) истёк: расписание корректное, "
                    f"но оптимальность не доказана."
                )
        elif status == cp_model.INFEASIBLE:
            res["errors"] = self.diagnose() or [
                "Расписание составить невозможно: ограничения противоречат друг другу. "
                "Проверьте доступность преподавателей, аудитории и закреплённые занятия."
            ]
        elif status == cp_model.UNKNOWN:
            res["errors"] = [f"Солвер не успел найти решение за {self.cfg.time_limit_sec:g} с."]
        else:
            res["errors"] = [f"Модель некорректна (статус {status_name})."]

        return res
