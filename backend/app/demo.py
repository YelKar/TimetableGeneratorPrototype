"""Демо-сценарий, на котором сразу видна работа ограничений."""
from .schemas import (Group, Lesson, Room, RoomCriteria, ScheduleConfig, Slot, SlotScore, Subject, Teacher)


def demo_config() -> ScheduleConfig:
    slots = [
        Slot(id=1, name="1 пара", start="09:00", end="10:30"),
        Slot(id=2, name="2 пара", start="10:40", end="12:10"),
        Slot(id=3, name="3 пара", start="12:40", end="14:10"),
        Slot(id=4, name="4 пара", start="14:20", end="15:50"),
    ]
    rooms = [
        Room(id=1, name="101", capacity=15, tags=["Проектор"]),
        Room(id=2, name="202", capacity=30, tags=["Проектор", "Компьютерный"]),
        Room(id=3, name="305", capacity=20, tags=["Компьютерный"], score=1),
        Room(id=4, name="Спортзал", capacity=40, tags=["Спортзал"], dedicated=True),
    ]
    groups = [Group(id=1, name="Группа А", size=25), Group(id=2, name="Группа Б", size=10)]

    def block(day, slot_ids, score):
        return [SlotScore(day=day, slot_id=sid, score=score) for sid in slot_ids]

    all_slots = [s.id for s in slots]
    teachers = [
        # Иванов: пятница занята, максимум 2 пары в день, утро пн–ср желательно, 4-я пара не желательна
        Teacher(id=1, name="Иванов И.И.", max_per_day=2,
                scores=block(4, all_slots, 0) + [x for d in (0, 1, 2) for x in block(d, [1, 2], 3)]
                + [x for d in (0, 1, 2, 3) for x in block(d, [4], 1)]),
        Teacher(id=2, name="Петрова А.С.", scores=block(2, all_slots, 0) + [x for d in (0, 1, 3) for x in block(d, [2], 3)]),
        Teacher(id=3, name="Сидоров П.Н."),
        Teacher(id=4, name="Козлова Е.В.", max_per_day=3, scores=block(0, [1, 2], 0)),
        Teacher(id=5, name="Смирнова О.Д.", scores=[x for d in (3,) for x in block(d, [1, 2], 3)]),
    ]
    subjects = [
        Subject(id=1, name="Математика"),
        Subject(id=2, name="Физика"),
        Subject(id=3, name="Информатика", required_tags=["Компьютерный"]),
        Subject(id=4, name="Литература"),
        Subject(id=5, name="Физкультура", required_tags=["Спортзал"]),
    ]
    plan = [(1, 1, 3), (2, 2, 2), (3, 4, 2), (4, 5, 2), (5, 3, 1)]  # (предмет, преподаватель, пар/нед)
    lessons, lid = [], 0
    for gid in (1, 2):
        for subj, tid, n in plan:
            lid += 1
            l = Lesson(id=lid, subject_id=subj, group_id=gid, teacher_id=tid, per_week=n)
            if subj == 3:
                l.block = 2                                       # информатика — по 2 пары подряд
            if subj == 5:
                l.allowed_days = [1]                              # физкультура — строго во вторник
            if subj == 1 and gid == 2:
                l.rooms_preferred = RoomCriteria(rooms=[1])       # мат. группа Б — желательно ауд. 101
            lessons.append(l)
    return ScheduleConfig(days=6, slots=slots, rooms=rooms, groups=groups, teachers=teachers,
                          subjects=subjects, lessons=lessons)
