"""Pydantic-модели: конфигурация расписания (вход) и вспомогательные сущности."""
from typing import Literal, Optional

from pydantic import BaseModel, Field


class Slot(BaseModel):
    id: int
    name: str
    start: str  # "09:00"
    end: str    # "10:30"
    penalty: int = Field(default=0, ge=0, le=100)     # штраф за каждую пару в этом слоте («меньше первых пар»)


class Room(BaseModel):
    id: int
    name: str
    capacity: int = Field(gt=0)                       # вместимость, человек
    tags: list[str] = Field(default_factory=list)     # «Проектор», «Компьютерный», ...
    dedicated: bool = False                           # только для занятий, которым нужен один из её тегов
    score: int = Field(default=0, ge=-10, le=10)      # >0 награда, <0 штраф за каждую пару в этой аудитории


class Group(BaseModel):
    id: int
    name: str
    size: int = Field(gt=0)                           # количество студентов


class SlotScore(BaseModel):
    """Оценка времени: 0 занят (нельзя) · 1 не желательно · 2 нейтрально (по умолчанию) · 3 желательно."""
    day: int = Field(ge=0, le=6)                      # 0 = понедельник
    slot_id: int
    score: int = Field(ge=0, le=3)


class Teacher(BaseModel):
    id: int
    name: str
    scores: list[SlotScore] = Field(default_factory=list)     # только отличные от нейтральной (2) оценки
    max_per_day: Optional[int] = Field(default=None, ge=1)    # жёстко: макс. пар в день


class Subject(BaseModel):
    id: int
    name: str
    required_tags: list[str] = Field(default_factory=list)    # какие теги обязательны у аудитории


class RoomCriteria(BaseModel):
    """Критерии выбора аудитории. Пустое поле = критерий не задан."""
    tags: list[str] = Field(default_factory=list)
    min_capacity: Optional[int] = Field(default=None, ge=1)
    rooms: list[int] = Field(default_factory=list)            # конкретные аудитории


class Lesson(BaseModel):
    """Связка «предмет — группа — преподаватель» + пожелания к ней."""
    id: int
    subject_id: int
    group_id: int
    teacher_id: int
    per_week: int = Field(ge=1)
    allowed_days: Optional[list[int]] = None                  # ограничение по дням недели (пусто = любой день)

    rooms_required: RoomCriteria = Field(default_factory=RoomCriteria)   # жёстко
    rooms_preferred: RoomCriteria = Field(default_factory=RoomCriteria)  # мягко

    slot_scores: list[SlotScore] = Field(default_factory=list)  # оценки времени именно для этого занятия (0 = нельзя)

    # Разнос по неделе. Неделя замкнутая (7 дней): между пятницей и понедельником два дня — сб и вс.
    spread: Literal["even", "min_gap", "off"] = "even"        # even = максимально разнести; min_gap = не ближе N дней
    min_gap_days: int = Field(default=1, ge=1, le=3)          # сколько дней минимум между занятиями (для min_gap)
    gap_strict: bool = False                                  # min_gap как жёсткое условие
    block: int = Field(default=1, ge=1, le=8)                 # пары идут подряд блоками не короче N (1 = не важно)
    block_strict: bool = False


class Pin(BaseModel):
    """Закреплённая/прежняя пара: lesson_id ровно в этот день, слот и аудиторию."""
    lesson_id: int
    day: int = Field(ge=0, le=6)
    slot_id: int
    room_id: int


class Weights(BaseModel):
    windows: int = Field(default=10, ge=0)        # штраф за «окно» у группы
    teacher_wish: int = Field(default=2, ge=0)    # награда за желаемый слот преподавателя
    room_wish: int = Field(default=2, ge=0)       # награда за каждое выполненное пожелание по аудитории
    spacing: int = Field(default=5, ge=0)         # штраф за нарушение мягкого разноса / сдвоенности
    inertia: int = Field(default=2, ge=0)         # награда за то, что пара осталась на прежнем месте
    # штраф за каждую пару в этот день недели (Пн..Вс); суббота «нежелательна», но не запрещена
    day_penalty: list[int] = Field(default_factory=lambda: [0, 0, 0, 0, 0, 8, 0])
    # штраф за день у группы с N парами (индекс = N): 3 пары — ок, 4 — ещё нормально, 5 — не очень, 6 — избегаем
    load_penalty: list[int] = Field(default_factory=lambda: [0, 0, 0, 0, 1, 4, 10, 20, 30])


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
    seed: int = Field(default=1, ge=0)
    # Прежнее расписание: если задано, пары получают награду за то, что остались на месте
    baseline: list[Pin] = Field(default_factory=list)
