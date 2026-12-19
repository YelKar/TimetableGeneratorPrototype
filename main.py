"""FastAPI сервис генератора расписания.

Запуск:
    uvicorn main:app --reload
"""
from pathlib import Path
from fastapi import Body, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from models import (
    Group,
    Lesson,
    Room,
    ScheduleConfig,
    Slot,
    SlotRef,
    Subject,
    Teacher,
)
from solver import ScheduleSolver
import storage

BASE_DIR = Path(__file__).parent
app = FastAPI(title="Генератор расписания")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.post("/api/generate")
def generate(cfg: ScheduleConfig):
    solver = ScheduleSolver(cfg)
    validation_errs = solver.validate_refs()
    if validation_errs:
        return JSONResponse(status_code=422, content={"status": "INVALID_INPUT", "errors": validation_errs})
    return solver.solve()


@app.get("/api/projects")
def get_projects():
    return storage.list_projects()


@app.get("/api/projects/{name}")
def get_project(name: str):
    return storage.get_project_data(name)


@app.put("/api/projects/{name}")
def save_project(name: str, data: dict = Body(...)):
    return storage.save_project_data(name, data)


@app.delete("/api/projects/{name}")
def delete_project(name: str):
    return storage.delete_project_data(name)


@app.get("/api/demo-data")
def demo_data() -> ScheduleConfig:
    slots = [
        Slot(id=1, name="1 пара", start="09:00", end="10:30"),
        Slot(id=2, name="2 пара", start="10:40", end="12:10"),
        Slot(id=3, name="3 пара", start="12:40", end="14:10"),
        Slot(id=4, name="4 пара", start="14:20", end="15:50"),
    ]
    rooms = [
        Room(id=1, name="101", capacity=15, type="classroom"),
        Room(id=2, name="202", capacity=30, type="classroom"),
        Room(id=3, name="Спортзал", capacity=40, type="gym"),
    ]
    groups = [
        Group(id=1, name="Группа А", size=25),
        Group(id=2, name="Группа Б", size=10)
    ]
    friday = 4
    teachers = [
        Teacher(id=1, name="Иванов И.И.", max_per_day=2,
                unavailable=[SlotRef(day=friday, slot_id=s.id) for s in slots],
                preferred=[SlotRef(day=d, slot_id=sid) for d in (0, 1, 2) for sid in (1, 2)]),
        Teacher(id=2, name="Петрова А.С.",
                unavailable=[SlotRef(day=2, slot_id=s.id) for s in slots],
                preferred=[SlotRef(day=d, slot_id=2) for d in (0, 1, 3)]),
        Teacher(id=3, name="Сидоров П.Н."),
        Teacher(id=4, name="Козлова Е.В.", max_per_day=3,
                unavailable=[SlotRef(day=0, slot_id=1), SlotRef(day=0, slot_id=2)]),
        Teacher(id=5, name="Смирнова О.Д.", preferred=[SlotRef(day=3, slot_id=s) for s in (1, 2)]),
    ]
    subjects = [
        Subject(id=1, name="Математика"),
        Subject(id=2, name="Физика"),
        Subject(id=3, name="Информатика"),
        Subject(id=4, name="Литература"),
        Subject(id=5, name="Физкультура", room_type="gym", allowed_days=[1]),
    ]
    plan = [(1, 1, 3), (2, 2, 2), (3, 4, 2), (4, 5, 2), (5, 3, 1)]
    lessons, lid = [], 0
    for gid in (1, 2):
        for subj, tid, n in plan:
            lid += 1
            lessons.append(Lesson(id=lid, subject_id=subj, group_id=gid, teacher_id=tid, per_week=n))

    return ScheduleConfig(days=6, slots=slots, rooms=rooms, groups=groups, teachers=teachers,
                          subjects=subjects, lessons=lessons)


@app.get("/")
def index():
    return FileResponse(BASE_DIR / "index.html")
