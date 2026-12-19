"""Математическая модель CP-SAT.

Переменные: x[lesson, day, slot, room] ∈ {0,1}. Создаются только для допустимых комбинаций, поэтому
вместимость, теги/требования к аудитории, дни и «занят» (оценка 0) выполняются по построению.
"""
from collections import defaultdict
from dataclasses import dataclass, field

from ortools.sat.python import cp_model

from .context import Ctx

WEEK = 7  # неделя замкнутая: Пн..Вс; между Пт и Пн два дня (Сб, Вс)


def cyc(a: int, b: int) -> int:
    """Расстояние между днями по замкнутой неделе (1 = соседние дни)."""
    d = abs(a - b)
    return min(d, WEEK - d)


@dataclass
class Built:
    model: cp_model.CpModel
    x: dict
    window_vars: list = field(default_factory=list)
    spacing_viol: list = field(default_factory=list)   # булевы переменные нарушений мягкого разноса/сдвоенности
    lits: dict = field(default_factory=dict)           # индекс литерала -> занятие (для поиска причин)


def build_model(c: Ctx, with_assumptions: bool = False) -> Built:
    cfg, w = c.cfg, c.cfg.weights
    model = cp_model.CpModel()
    D, S = cfg.days, len(cfg.slots)
    slot_ids = [s.id for s in cfg.slots]
    day_pen = (list(w.day_penalty) + [0] * 7)[:7]

    base_time = {(b.lesson_id, b.day, b.slot_id) for b in cfg.baseline}
    base_full = {(b.lesson_id, b.day, b.slot_id, b.room_id) for b in cfg.baseline}

    x: dict[tuple, cp_model.IntVar] = {}
    by_lesson = defaultdict(list)
    by_lesson_day, by_lesson_slot = defaultdict(list), defaultdict(list)
    by_teacher, by_teacher_day = defaultdict(list), defaultdict(list)
    by_group, by_room = defaultdict(list), defaultdict(list)
    obj_terms = []  # (коэффициент * переменная) — линейные части цели

    for l in cfg.lessons:
        t = c.teachers[l.teacher_id]
        rooms_ok = c.eligible_rooms(l)
        for d in c.eff_days(l):
            for sl in range(S):
                sid = slot_ids[sl]
                if c.blocked(l, d, sid):
                    continue
                ts, ls = c.scores(l, d, sid)
                delta = (ts - 2) + (ls - 2)           # >0 желательно, <0 не желательно
                for r in rooms_ok:
                    v = model.NewBoolVar(f"x_{l.id}_{d}_{sl}_{r.id}")
                    x[(l.id, d, sl, r.id)] = v
                    by_lesson[l.id].append(v)
                    by_lesson_day[(l.id, d)].append(v)
                    by_lesson_slot[(l.id, d, sl)].append(v)
                    by_teacher[(t.id, d, sl)].append(v)
                    by_teacher_day[(t.id, d)].append(v)
                    by_group[(l.group_id, d, sl)].append(v)
                    by_room[(r.id, d, sl)].append(v)

                    coef = day_pen[d] - r.score - w.teacher_wish * delta - w.room_wish * c.room_wish_hits(l, r)
                    if w.inertia and (l.id, d, sid) in base_time:   # награда за «осталось на месте»
                        coef -= w.inertia
                        if (l.id, d, sid, r.id) in base_full:
                            coef -= 1
                    if coef:
                        obj_terms.append(coef * v)

    # Закреплённые пары: жёстко == 1
    for p in cfg.pins:
        v = x.get((p.lesson_id, p.day, c.slot_idx[p.slot_id], p.room_id))
        if v is not None:
            model.Add(v == 1)

    # Покрытие нагрузки: ровно per_week пар за неделю
    built = Built(model, x)
    lits = []
    for l in cfg.lessons:
        vs = by_lesson[l.id]
        if with_assumptions:
            a = model.NewBoolVar(f"a_{l.id}")
            lits.append(a)
            built.lits[a.Index()] = l
            if vs:
                model.Add(sum(vs) == l.per_week).OnlyEnforceIf(a)
            else:
                model.Add(a == 0)
        elif vs:
            model.Add(sum(vs) == l.per_week)
        else:
            model.AddBoolOr([])
    if with_assumptions:
        model.AddAssumptions(lits)

    # Конфликты преподавателя, группы (заодно «одно занятие — один раз в слот») и аудитории
    for group in (by_teacher, by_group, by_room):
        for vs in group.values():
            model.AddAtMostOne(vs)
    for (tid, _d), vs in by_teacher_day.items():
        mx = c.teachers[tid].max_per_day
        if mx is not None and len(vs) > mx:
            model.Add(sum(vs) <= mx)

    # ---- Разнос занятий по неделе (замкнутая неделя) ----
    spacing_terms = []
    for l in cfg.lessons:
        if l.spread != "off" and l.per_week >= 2:
            used = {}
            for d in range(D):
                vs = by_lesson_day.get((l.id, d))
                if vs:
                    u = model.NewBoolVar(f"used_{l.id}_{d}")
                    model.AddMaxEquality(u, vs)
                    used[d] = u
            days = sorted(used)
            for i, d1 in enumerate(days):
                for d2 in days[i + 1:]:
                    dist = cyc(d1, d2)
                    u1, u2 = used[d1], used[d2]
                    if l.spread == "even":
                        pen = {1: 2, 2: 1}.get(dist, 0)           # чем ближе дни, тем больше штраф
                        if pen:
                            viol = model.NewBoolVar(f"gap_{l.id}_{d1}_{d2}")
                            model.Add(viol >= u1 + u2 - 1)
                            spacing_terms.append(pen * viol)
                            built.spacing_viol.append(viol)
                    elif dist <= l.min_gap_days:                   # между днями меньше N свободных дней
                        if l.gap_strict:
                            model.AddBoolOr([u1.Not(), u2.Not()])
                        else:
                            viol = model.NewBoolVar(f"gap_{l.id}_{d1}_{d2}")
                            model.Add(viol >= u1 + u2 - 1)
                            spacing_terms.append(viol)
                            built.spacing_viol.append(viol)
        if l.paired:
            for d in range(D):
                for sl in range(S):
                    cur = by_lesson_slot.get((l.id, d, sl))
                    if not cur:
                        continue
                    nb = []
                    for n in (sl - 1, sl + 1):
                        if 0 <= n < S:
                            nb += by_lesson_slot.get((l.id, d, n), [])
                    if l.paired_strict:
                        model.Add(sum(cur) <= sum(nb))
                    else:
                        lonely = model.NewBoolVar(f"lonely_{l.id}_{d}_{sl}")
                        model.Add(lonely >= sum(cur) - sum(nb))
                        spacing_terms.append(lonely)
                        built.spacing_viol.append(lonely)

    # ---- Окна у групп ----
    for g in cfg.groups:
        for d in range(D):
            busy = []
            for sl in range(S):
                b = model.NewBoolVar(f"busy_{g.id}_{d}_{sl}")
                model.Add(b == sum(by_group.get((g.id, d, sl), [])))
                busy.append(b)
            if S < 3:
                continue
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
                win = model.NewBoolVar(f"win_{g.id}_{d}_{sl}")
                model.Add(win >= before[sl] + after[sl] - busy[sl] - 1)
                built.window_vars.append(win)

    model.Minimize(w.windows * sum(built.window_vars) + w.spacing * sum(spacing_terms) + sum(obj_terms))
    return built
