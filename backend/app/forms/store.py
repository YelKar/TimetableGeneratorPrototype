"""Файловое хранилище форм: один JSON-файл на форму. Прототип: без БД и без серьёзной защиты."""
import json
import os
import secrets
import threading
import time
from pathlib import Path
from typing import Optional

DATA_DIR = Path(os.environ.get("SCHEDULER_DATA_DIR", Path(__file__).resolve().parents[2] / "data")) / "forms"
_lock = threading.Lock()


def _path(form_id: str) -> Path:
    if not form_id.isalnum():
        raise KeyError(form_id)
    return DATA_DIR / f"{form_id}.json"


def _read(form_id: str) -> dict:
    try:
        return json.loads(_path(form_id).read_text(encoding="utf-8"))
    except (FileNotFoundError, KeyError):
        raise KeyError(form_id)


def _write(form: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    path = _path(form["id"])
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(form, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def create(payload: dict) -> dict:
    form_id = secrets.token_hex(6)
    teachers = {}
    for t in payload["teachers"]:
        token = f"{form_id}.{secrets.token_urlsafe(9)}"
        teachers[token] = {"spec": t, "answer": None, "opened_at": None, "submitted_at": None}
    form = {"id": form_id, "owner_key": secrets.token_urlsafe(12), "created_at": time.time(),
            "title": payload["title"], "days": payload["days"], "slots": payload["slots"],
            "rooms": payload["rooms"], "tags": payload["tags"], "teachers": teachers}
    with _lock:
        _write(form)
    return form


def get_owned(form_id: str, key: str) -> dict:
    with _lock:
        form = _read(form_id)
    if not secrets.compare_digest(form["owner_key"], key or ""):
        raise PermissionError
    return form


def delete(form_id: str, key: str) -> None:
    with _lock:
        form = _read(form_id)
        if not secrets.compare_digest(form["owner_key"], key or ""):
            raise PermissionError
        _path(form_id).unlink(missing_ok=True)


def by_token(token: str, touch_open: bool = False) -> tuple[dict, dict]:
    form_id = token.split(".", 1)[0]
    with _lock:
        form = _read(form_id)
        entry = form["teachers"].get(token)
        if entry is None:
            raise KeyError(token)
        if touch_open and not entry["opened_at"]:
            entry["opened_at"] = time.time()
            _write(form)
    return form, entry


def submit(token: str, answer: dict) -> dict:
    form_id = token.split(".", 1)[0]
    with _lock:
        form = _read(form_id)
        entry = form["teachers"].get(token)
        if entry is None:
            raise KeyError(token)
        entry["answer"] = answer
        entry["submitted_at"] = time.time()
        _write(form)
        return entry
