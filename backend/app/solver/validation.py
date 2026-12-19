"""Проверка целостности ссылок во входных данных."""
from .. import schemas as s
from .context import Ctx


def validate_refs(cfg: s.ScheduleConfig) -> list[str]:
    errs: list[str] = []
    for name, items in [("звонки", cfg.slots), ("аудитории", cfg.rooms), ("группы", cfg.groups),
                        ("преподаватели", cfg.teachers), ("предметы", cfg.subjects), ("занятия", cfg.lessons)]:
        ids = [i.id for i in items]
        if len(ids) != len(set(ids)):
            errs.append(f"Повторяющиеся ID в разделе «{name}».")
    if not cfg.slots:
        errs.append("Не задано ни одного звонка (слота).")
    c = Ctx(cfg)
    for sub in cfg.subjects:
        if any(not 0 <= d < cfg.days for d in sub.allowed_days):
            errs.append(f"Предмет «{sub.name}»: день вне диапазона недели.")
    for l in cfg.lessons:
        label = f"Занятие №{l.id}"
        if l.subject_id not in c.subjects:
            errs.append(f"{label}: предмет не найден.")
        if l.group_id not in c.groups:
            errs.append(f"{label}: группа не найдена.")
        if l.teacher_id not in c.teachers:
            errs.append(f"{label}: преподаватель не найден.")
        if any(not 0 <= d < cfg.days for d in l.allowed_days or []):
            errs.append(f"{label}: день вне диапазона недели.")
        for rid in l.rooms_required.rooms + l.rooms_preferred.rooms:
            if rid not in c.rooms:
                errs.append(f"{label}: выбранная аудитория не найдена.")
                break
    for t in cfg.teachers:
        if any(ref.slot_id not in c.slots or ref.day >= cfg.days for ref in t.scores):
            errs.append(f"Преподаватель {t.name}: оценка времени ссылается на несуществующий день или звонок.")
    for l in cfg.lessons:
        if any(ref.slot_id not in c.slots or ref.day >= cfg.days for ref in l.slot_scores):
            errs.append(f"Занятие №{l.id}: оценка времени ссылается на несуществующий день или звонок.")
    for p in cfg.pins:
        if p.lesson_id not in c.lessons or p.slot_id not in c.slots or p.room_id not in c.rooms or p.day >= cfg.days:
            errs.append("Есть закреплённая пара, ссылающаяся на удалённое занятие, звонок, аудиторию или день.")
            break
    return errs
