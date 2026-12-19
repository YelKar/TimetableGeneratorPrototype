"""Производные данные поверх конфигурации: индексы и правила допустимости."""
from .. import schemas as s

DAY_NAMES = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"]
DAY_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]


def norm_tag(tag: str) -> str:
    return tag.strip().casefold()


class Ctx:
    def __init__(self, cfg: s.ScheduleConfig):
        self.cfg = cfg
        self.slots = {x.id: x for x in cfg.slots}
        self.slot_idx = {x.id: i for i, x in enumerate(cfg.slots)}
        self.rooms = {x.id: x for x in cfg.rooms}
        self.groups = {x.id: x for x in cfg.groups}
        self.teachers = {x.id: x for x in cfg.teachers}
        self.subjects = {x.id: x for x in cfg.subjects}
        self.lessons = {x.id: x for x in cfg.lessons}
        self.t_score = {t.id: {(sc.day, sc.slot_id): sc.score for sc in t.scores} for t in cfg.teachers}
        self.l_score = {l.id: {(sc.day, sc.slot_id): sc.score for sc in l.slot_scores} for l in cfg.lessons}

    # ---- заголовки для сообщений ----
    def title(self, l: s.Lesson) -> str:
        sub, g, t = self.subjects.get(l.subject_id), self.groups.get(l.group_id), self.teachers.get(l.teacher_id)
        return f"«{sub.name if sub else '?'}» ({g.name if g else '?'}, {t.name if t else '?'})"

    # ---- оценки времени ----
    def scores(self, l: s.Lesson, day: int, slot_id: int) -> tuple[int, int]:
        """(оценка преподавателя, оценка занятия); по умолчанию 2 = нейтрально."""
        return (self.t_score[l.teacher_id].get((day, slot_id), 2), self.l_score[l.id].get((day, slot_id), 2))

    def blocked(self, l: s.Lesson, day: int, slot_id: int) -> bool:
        ts, ls = self.scores(l, day, slot_id)
        return ts == 0 or ls == 0

    # ---- дни ----
    def eff_days(self, l: s.Lesson) -> list[int]:
        days = set(range(self.cfg.days))
        sub = self.subjects[l.subject_id]
        if sub.allowed_days:
            days &= set(sub.allowed_days)
        if l.allowed_days:
            days &= set(l.allowed_days)
        return sorted(days)

    # ---- аудитории ----
    def required_tags(self, l: s.Lesson) -> set[str]:
        sub = self.subjects[l.subject_id]
        return {norm_tag(t) for t in sub.required_tags + l.rooms_required.tags if t.strip()}

    def room_problems(self, l: s.Lesson, r: s.Room) -> list[str]:
        """Почему аудитория не подходит занятию (пустой список = подходит)."""
        g = self.groups[l.group_id]
        req = l.rooms_required
        tags = {norm_tag(t) for t in r.tags}
        need = self.required_tags(l)
        out = []
        if r.capacity < g.size:
            out.append(f"вместимость {r.capacity} меньше размера группы ({g.size})")
        if req.min_capacity and r.capacity < req.min_capacity:
            out.append(f"вместимость {r.capacity} меньше требуемых {req.min_capacity}")
        if not need <= tags:
            out.append("нет тегов: " + ", ".join(sorted(need - tags)))
        if req.rooms and r.id not in req.rooms:
            out.append("не входит в список выбранных аудиторий")
        if r.dedicated and not (need & tags) and r.id not in req.rooms:
            out.append("специализированная: нужен один из её тегов")
        return out

    def eligible_rooms(self, l: s.Lesson) -> list[s.Room]:
        return [r for r in self.cfg.rooms if not self.room_problems(l, r)]

    def room_wish_hits(self, l: s.Lesson, r: s.Room) -> int:
        """Сколько пожеланий по аудитории выполнено (теги, вместимость, конкретная аудитория)."""
        p = l.rooms_preferred
        tags = {norm_tag(t) for t in r.tags}
        hits = 0
        if p.tags and {norm_tag(t) for t in p.tags} <= tags:
            hits += 1
        if p.min_capacity and r.capacity >= p.min_capacity:
            hits += 1
        if p.rooms and r.id in p.rooms:
            hits += 1
        return hits
