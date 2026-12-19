"""Работа с сохраненными проектами расписаний на диске."""
import json
import os
import re
from pathlib import Path
from fastapi import HTTPException

BASE_DIR = Path(__file__).parent
DATA_DIR = Path(os.environ.get("SCHEDULER_DATA_DIR", BASE_DIR / "projects")).resolve()
NAME_RE = re.compile(r"^[\w\- .]{1,64}$")


def project_path(name: str) -> Path:
    if not NAME_RE.fullmatch(name) or name.startswith(".") or name != name.strip():
        raise HTTPException(400, "Недопустимое имя проекта: буквы, цифры, пробел, точка, дефис, до 64 символов.")
    path = (DATA_DIR / f"{name}.json").resolve()
    if path.parent != DATA_DIR:
        raise HTTPException(400, "Недопустимое имя проекта.")
    return path


def list_projects() -> dict:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    items = sorted(DATA_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    return {"dir": str(DATA_DIR), "projects": [{"name": p.stem, "modified": p.stat().st_mtime} for p in items]}


def get_project_data(name: str) -> dict:
    path = project_path(name)
    if not path.exists():
        raise HTTPException(404, "Проект не найден.")
    return json.loads(path.read_text(encoding="utf-8"))


def save_project_data(name: str, data: dict) -> dict:
    path = project_path(name)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)
    return {"ok": True, "path": str(path), "modified": path.stat().st_mtime}


def delete_project_data(name: str) -> dict:
    path = project_path(name)
    if path.exists():
        path.unlink()
    return {"ok": True}
