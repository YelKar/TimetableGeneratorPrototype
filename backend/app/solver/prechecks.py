"""Дешёвые проверки, которые объясняют неразрешимость понятными словами ещё до запуска солвера."""
from collections import defaultdict

from .context import DAY_SHORT, Ctx


def explain_no_rooms(c: Ctx, l) -> str:
    g = c.groups[l.group_id]
    reasons = defaultdict(int)
    for r in c.cfg.rooms:
        for p in c.room_problems(l, r):
            reasons["не хватает вместимости" if p.startswith("вместимость") else p] += 1
    if not c.cfg.rooms:
        return f"{c.title(l)}: не добавлено ни одной аудитории."
    details = "; ".join(f"{k} — {v} ауд." for k, v in sorted(reasons.items(), key=lambda kv: -kv[1])[:3])
    return (f"{c.title(l)}: нет подходящей аудитории для группы {g.name} ({g.size} чел.). "
            f"Что мешает: {details}. Ослабьте требования к аудитории или добавьте аудиторию.")


def check_pins(c: Ctx, pins, label="Закреплено") -> list[str]:
    errs: list[str] = []
    per_lesson = defaultdict(int)
    seen = set()
    occupied = defaultdict(list)
    for p in pins:
        l = c.lessons[p.lesson_id]
        g, t, r = c.groups[l.group_id], c.teachers[l.teacher_id], c.rooms[p.room_id]
        where = f"{DAY_SHORT[p.day]}, {c.slots[p.slot_id].name}, ауд. {r.name}"
        head = f"{label} {c.title(l)} — {where}"
        if (p.lesson_id, p.day, p.slot_id) in seen:
            errs.append(f"{head}: дубликат закрепления.")
        seen.add((p.lesson_id, p.day, p.slot_id))
        per_lesson[l.id] += 1
        reasons = []
        if p.day not in c.eff_days(l):
            reasons.append("это занятие нельзя ставить в этот день")
        ts, ls = c.scores(l, p.day, p.slot_id)
        if ts == 0:
            reasons.append("преподаватель в это время занят")
        if ls == 0:
            reasons.append("для этого занятия время помечено как «занят»")
        reasons += c.room_problems(l, r)
        if reasons:
            errs.append(f"{head}: " + "; ".join(reasons) + ".")
        occupied[("teacher", t.id, p.day, p.slot_id)].append(f"преподаватель {t.name}")
        occupied[("group", g.id, p.day, p.slot_id)].append(f"группа {g.name}")
        occupied[("room", r.id, p.day, p.slot_id)].append(f"аудитория {r.name}")
    for l in c.cfg.lessons:
        if per_lesson[l.id] > l.per_week:
            errs.append(f"{c.title(l)}: закреплено {per_lesson[l.id]} пар, а в неделе их {l.per_week}.")
    for (kind, _id, d, sid), who in occupied.items():
        if len(who) > 1:
            errs.append(f"Две закреплённые пары одновременно ({DAY_SHORT[d]}, {c.slots[sid].name}): {who[0]}.")
    return errs


def precheck(c: Ctx) -> list[str]:
    cfg = c.cfg
    errs: list[str] = []
    D, S = cfg.days, len(cfg.slots)
    slot_ids = list(c.slots)

    def teacher_day_cap(t, d):
        free = sum(1 for sid in slot_ids if c.t_score[t.id].get((d, sid), 2) != 0)
        return min(free, t.max_per_day or S)

    def lesson_day_cap(l, d):
        free = sum(1 for sid in slot_ids if not c.blocked(l, d, sid))
        return min(free, c.teachers[l.teacher_id].max_per_day or S)

    group_load, teacher_load = defaultdict(int), defaultdict(int)
    for l in cfg.lessons:
        g, t = c.groups[l.group_id], c.teachers[l.teacher_id]
        group_load[g.id] += l.per_week
        teacher_load[t.id] += l.per_week
        if not c.eligible_rooms(l):
            errs.append(explain_no_rooms(c, l))
            continue
        cap = sum(lesson_day_cap(l, d) for d in c.eff_days(l))
        if cap < l.per_week:
            errs.append(f"{c.title(l)}: нужно {l.per_week} пар в неделю, но с учётом разрешённых дней, "
                        f"занятости преподавателя и лимита «в день» помещается максимум {cap}.")
        if l.block > 1 and l.block_strict:
            if l.per_week < l.block:
                errs.append(f"{c.title(l)}: нельзя поставить {l.block} пар подряд, когда в неделе их {l.per_week}. "
                            f"Уменьшите длину блока или увеличьте число пар.")
            elif l.block > S:
                errs.append(f"{c.title(l)}: блок из {l.block} пар не помещается в день: слотов всего {S}.")
            elif t.max_per_day and l.block > t.max_per_day:
                errs.append(f"{c.title(l)}: блок из {l.block} пар подряд, а {t.name} ведёт не больше {t.max_per_day} пар в день. "
                            f"Уменьшите блок или снимите лимит преподавателя.")

    for gid, load in group_load.items():
        if load > D * S:
            errs.append(f"Группа {c.groups[gid].name}: нагрузка {load} пар, а в неделе только {D * S} слотов.")
    for tid, load in teacher_load.items():
        t = c.teachers[tid]
        cap = sum(teacher_day_cap(t, d) for d in range(D))
        if load > cap:
            errs.append(f"Преподаватель {t.name}: нагрузка {load} пар, но с учётом занятости и лимита «в день» "
                        f"доступно максимум {cap}.")
    total = sum(l.per_week for l in cfg.lessons)
    if cfg.rooms and total > len(cfg.rooms) * D * S:
        errs.append(f"Всего пар {total}, а аудиторных слотов за неделю {len(cfg.rooms) * D * S}. Добавьте аудитории или слоты.")
    errs += check_pins(c, cfg.pins)
    return errs
