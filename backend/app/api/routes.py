"""HTTP-эндпоинты: расчёт, демо-данные, формы для преподавателей."""
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from ..demo import demo_config
from ..forms import store
from ..forms.schemas import FormCreate, TeacherAnswer
from ..schemas import ScheduleConfig
from ..solver import solve
from ..solver.validation import validate_refs

router = APIRouter(prefix="/api")


@router.get("/health")
def health():
    return {"ok": True}


@router.get("/demo-data")
def demo_data() -> ScheduleConfig:
    return demo_config()


@router.post("/generate")
def generate(cfg: ScheduleConfig):
    # Обычный `def`: FastAPI выполнит его в пуле потоков, тяжёлый solve не блокирует event loop.
    errs = validate_refs(cfg)
    if errs:
        return JSONResponse(status_code=422, content={"status": "INVALID_INPUT", "errors": errs})
    return solve(cfg)


# ------------------------------ формы для преподавателей ------------------------------
def _teacher_link_info(token: str, entry: dict) -> dict:
    return {"teacher_id": entry["spec"]["teacher_id"], "name": entry["spec"]["name"], "token": token,
            "opened_at": entry["opened_at"], "submitted_at": entry["submitted_at"], "answer": entry["answer"]}


@router.post("/forms")
def create_form(body: FormCreate):
    form = store.create(body.model_dump())
    return {"form_id": form["id"], "owner_key": form["owner_key"],
            "teachers": [{"teacher_id": e["spec"]["teacher_id"], "token": tok} for tok, e in form["teachers"].items()]}


@router.get("/forms/t/{token}")
def teacher_form(token: str):
    try:
        form, entry = store.by_token(token, touch_open=True)
    except KeyError:
        raise HTTPException(404, "Ссылка недействительна или форма закрыта.")
    return {"title": form["title"], "days": form["days"], "slots": form["slots"], "rooms": form["rooms"],
            "tags": form["tags"], "teacher": entry["spec"], "answer": entry["answer"],
            "submitted_at": entry["submitted_at"]}


@router.put("/forms/t/{token}")
def submit_form(token: str, answer: TeacherAnswer):
    try:
        entry = store.submit(token, answer.model_dump())
    except KeyError:
        raise HTTPException(404, "Ссылка недействительна или форма закрыта.")
    return {"ok": True, "submitted_at": entry["submitted_at"]}


@router.get("/forms/{form_id}")
def form_status(form_id: str, key: Optional[str] = None):
    try:
        form = store.get_owned(form_id, key or "")
    except KeyError:
        raise HTTPException(404, "Форма не найдена.")
    except PermissionError:
        raise HTTPException(403, "Неверный ключ формы.")
    return {"title": form["title"], "created_at": form["created_at"],
            "teachers": [_teacher_link_info(tok, e) for tok, e in form["teachers"].items()]}


@router.delete("/forms/{form_id}")
def close_form(form_id: str, key: Optional[str] = None):
    try:
        store.delete(form_id, key or "")
    except KeyError:
        return {"ok": True}
    except PermissionError:
        raise HTTPException(403, "Неверный ключ формы.")
    return {"ok": True}
