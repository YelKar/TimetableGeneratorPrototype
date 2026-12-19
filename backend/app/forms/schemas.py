"""Модели форм для преподавателей."""
from typing import Literal, Optional

from pydantic import BaseModel, Field

from ..schemas import RoomCriteria, Slot, SlotScore


class FormLesson(BaseModel):
    lesson_id: int
    subject: str
    group: str
    group_size: int
    per_week: int
    # текущие значения проекта (для предзаполнения)
    slot_scores: list[SlotScore] = Field(default_factory=list)
    rooms_preferred: RoomCriteria = Field(default_factory=RoomCriteria)
    spread: Literal["even", "min_gap", "off"] = "even"
    min_gap_days: int = 1
    block: int = Field(default=1, ge=1, le=8)


class FormTeacher(BaseModel):
    teacher_id: int
    name: str
    max_per_day: Optional[int] = None
    scores: list[SlotScore] = Field(default_factory=list)
    lessons: list[FormLesson] = Field(default_factory=list)


class FormRoom(BaseModel):
    id: int
    name: str
    capacity: int
    tags: list[str] = Field(default_factory=list)


class FormCreate(BaseModel):
    title: str
    days: int = 6
    slots: list[Slot]
    rooms: list[FormRoom]
    tags: list[str] = Field(default_factory=list)
    teachers: list[FormTeacher]


class LessonAnswer(BaseModel):
    lesson_id: int
    slot_scores: list[SlotScore] = Field(default_factory=list)
    rooms_preferred: RoomCriteria = Field(default_factory=RoomCriteria)
    spread: Literal["even", "min_gap", "off"] = "even"
    min_gap_days: int = Field(default=1, ge=1, le=3)
    block: int = Field(default=1, ge=1, le=8)
    comment: str = ""


class TeacherAnswer(BaseModel):
    scores: list[SlotScore] = Field(default_factory=list)
    max_per_day: Optional[int] = Field(default=None, ge=1)
    lessons: list[LessonAnswer] = Field(default_factory=list)
    comment: str = ""
