"""Pydantic-схемы данных и общие константы предметной области."""
from typing import Optional
from pydantic import BaseModel, Field

DAY_NAMES = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"]
DAY_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
ROOM_TYPE_NAMES = {"classroom": "обычная", "lab": "лаборатория", "gym": "спортзал"}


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
    room_type: str = "classroom"
    allowed_days: list[int] = Field(default_factory=list)  # пусто = любой день


class Lesson(BaseModel):
    id: int
    subject_id: int
    group_id: int
    teacher_id: int
    per_week: int = Field(ge=1)
    allowed_days: Optional[list[int]] = None
    room_type: Optional[str] = None


class Pin(BaseModel):
    """Закреплённое занятие: пара точно в этот день/слот/аудиторию."""
    lesson_id: int
    day: int = Field(ge=0, le=6)
    slot_id: int
    room_id: int


class Weights(BaseModel):
    windows: int = Field(default=10, ge=0)     # штраф за «окно» группы
    preferences: int = Field(default=1, ge=0)  # награда за попадание в желаемый слот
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
