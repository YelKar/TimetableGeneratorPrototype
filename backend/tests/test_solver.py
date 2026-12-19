from collections import Counter

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.schemas import RoomCriteria

client = TestClient(app)


def demo():
    return client.get("/api/demo-data").json()


def gen(cfg):
    return client.post("/api/generate", json=cfg).json()


def sig(r):
    return tuple((a["lesson_id"], a["day"], a["slot_id"], a["room_id"]) for a in r["schedule"])


def test_demo_is_optimal_and_valid():
    r = gen(demo())
    assert r["status"] == "OPTIMAL"
    S = r["schedule"]
    assert len(S) == 20
    for key in ("teacher_id", "group_id", "room_id"):
        assert max(Counter((a[key], a["day"], a["slot_id"]) for a in S).values()) == 1
    assert all(a["day"] == 1 and a["room"] == "Спортзал" for a in S if a["subject"] == "Физкультура")
    assert not any(a["room"] == "Спортзал" for a in S if a["subject"] != "Физкультура")   # dedicated
    assert not any(a["day"] == 4 for a in S if a["teacher"].startswith("Иванов"))            # балл 0
    assert all(a["room"] in ("202", "305") for a in S if a["subject"] == "Информатика")      # тег «Компьютерный»
    assert all(a["room"] != "101" for a in S if a["group_id"] == 1)                          # вместимость


def test_reproducible_same_input_same_schedule():
    cfg = demo()
    assert len({sig(gen(cfg)) for _ in range(4)}) == 1


def test_other_seed_gives_other_variant():
    cfg = demo()
    variants = set()
    for seed in range(1, 7):
        cfg["seed"] = seed
        variants.add(sig(gen(cfg)))
    assert len(variants) >= 2


def test_update_keeps_most_pairs_after_small_change():
    cfg = demo()
    first = gen(cfg)
    base = [{k: a[k] for k in ("lesson_id", "day", "slot_id", "room_id")} for a in first["schedule"]]
    cfg["teachers"][4]["scores"].append({"day": 0, "slot_id": 3, "score": 3})   # небольшая правка условия
    cfg["baseline"] = base
    upd = gen(cfg)
    assert upd["status"] == "OPTIMAL"
    assert upd["stats"]["changed"] <= 4, upd["stats"]
    cfg["baseline"] = []
    cfg["seed"] = 99
    assert gen(cfg)["status"] == "OPTIMAL"


def test_teacher_busy_score_zero_is_hard_and_one_is_soft():
    cfg = demo()
    for t in cfg["teachers"]:
        t["scores"] = []
    cfg["teachers"][0]["scores"] = [{"day": d, "slot_id": s, "score": 0} for d in range(6) for s in (1, 2, 3, 4) if d != 5]
    r = gen(cfg)                                   # Иванов может только в субботу: 6 пар в 4 слота — невозможно
    assert r["status"] == "INFEASIBLE" and "Иванов" in r["errors"][0]


def test_room_requirements_explained():
    cfg = demo()
    cfg["lessons"][0]["rooms_required"] = {"tags": ["Телепорт"], "min_capacity": None, "rooms": []}
    r = gen(cfg)
    assert r["status"] == "INFEASIBLE" and "нет подходящей аудитории" in r["errors"][0] and "телепорт" in r["errors"][0]


def test_strict_min_gap_and_cyclic_week():
    cfg = demo()
    for l in cfg["lessons"]:
        if l["subject_id"] == 1:
            l.update(spread="min_gap", min_gap_days=1, gap_strict=True)
    r = gen(cfg)
    assert r["status"] in ("OPTIMAL", "FEASIBLE")
    for gid in (1, 2):
        days = sorted({a["day"] for a in r["schedule"] if a["subject"] == "Математика" and a["group_id"] == gid})
        for i, a in enumerate(days):
            for b in days[i + 1:]:
                assert min(b - a, 7 - (b - a)) >= 2, days            # Сб и Пн — соседи через Вс: расстояние 2


def test_block_strict_two_in_a_row():
    cfg = demo()
    for l in cfg["lessons"]:
        if l["subject_id"] == 3:
            l.update(block=2, block_strict=True)
    r = gen(cfg)
    for gid in (1, 2):
        slots = sorted((a["day"], a["slot_id"]) for a in r["schedule"] if a["subject"] == "Информатика" and a["group_id"] == gid)
        assert slots[0][0] == slots[1][0] and abs(slots[0][1] - slots[1][1]) == 1


def test_block_of_three_and_four():
    cfg = demo()
    cfg["teachers"][3]["max_per_day"] = None                                       # у Козловой в демо лимит 3 пары в день
    for l in cfg["lessons"]:
        if l["subject_id"] == 3 and l["group_id"] == 1:
            l.update(per_week=3, block=3, block_strict=True)
        if l["subject_id"] == 3 and l["group_id"] == 2:
            l.update(per_week=4, block=4, block_strict=True)
    r = gen(cfg)
    assert r["status"] in ("OPTIMAL", "FEASIBLE"), r["errors"]
    for gid, n in ((1, 3), (2, 4)):
        slots = sorted((a["day"], a["slot_id"]) for a in r["schedule"] if a["subject"] == "Информатика" and a["group_id"] == gid)
        assert len(slots) == n and len({d for d, _ in slots}) == 1                 # все в один день
        ids = [s for _, s in slots]
        assert ids == list(range(ids[0], ids[0] + n))                               # подряд


def test_block_larger_than_week_explained():
    cfg = demo()
    for l in cfg["lessons"]:
        if l["subject_id"] == 3:
            l.update(per_week=2, block=3, block_strict=True)
    r = gen(cfg)
    assert r["status"] == "INFEASIBLE" and "подряд" in r["errors"][0]


def test_block_vs_teacher_limit_explained():
    cfg = demo()                                                                   # у Козловой максимум 3 пары в день
    for l in cfg["lessons"]:
        if l["subject_id"] == 3 and l["group_id"] == 2:
            l.update(per_week=4, block=4, block_strict=True)
    r = gen(cfg)
    assert r["status"] == "INFEASIBLE" and "Козлова" in r["errors"][0] and "не больше 3" in r["errors"][0]


def test_lesson_days_only_on_lesson():
    cfg = demo()
    assert all("allowed_days" not in s for s in cfg["subjects"])
    r = gen(cfg)
    assert all(a["day"] == 1 for a in r["schedule"] if a["subject"] == "Физкультура")


def test_slot_penalty_reduces_first_pairs():
    cfg = demo()
    before = sum(a["slot_id"] == 1 for a in gen(cfg)["schedule"])
    cfg["slots"][0]["penalty"] = 50
    after = sum(a["slot_id"] == 1 for a in gen(cfg)["schedule"])
    assert after < before and after <= 1, (before, after)


def test_group_load_penalty_avoids_long_days():
    cfg = demo()
    cfg["weights"]["load_penalty"] = [0, 0, 0, 0, 60, 120, 200, 300, 400]           # 4 пары в день — почти запрет
    cfg["weights"]["day_penalty"] = [0] * 7
    r = gen(cfg)
    per_day = Counter((a["group_id"], a["day"]) for a in r["schedule"])
    assert max(per_day.values()) <= 3, per_day


def test_pins_and_pin_errors():
    cfg = demo()
    cfg["pins"] = [{"lesson_id": 1, "day": 5, "slot_id": 1, "room_id": 2}]
    r = gen(cfg)
    assert any(a["lesson_id"] == 1 and a["day"] == 5 and a["slot_id"] == 1 and a["room_id"] == 2 for a in r["schedule"])
    cfg["pins"] = [{"lesson_id": 1, "day": 4, "slot_id": 1, "room_id": 2}]
    errs = gen(cfg)["errors"]
    assert errs and "занят" in errs[0]


def test_saturday_penalty_and_room_score():
    cfg = demo()
    r = gen(cfg)
    assert not any(a["day"] == 5 for a in r["schedule"])
    cfg["weights"]["day_penalty"] = [0] * 7
    cfg["rooms"][0]["score"] = -10                     # 101 крайне нежелательна
    r2 = gen(cfg)
    assert sum(a["room"] == "101" for a in r2["schedule"]) <= sum(a["room"] == "101" for a in r["schedule"])


def test_forms_roundtrip():
    spec = {"title": "Осень", "days": 6, "slots": demo()["slots"],
            "rooms": [{"id": 1, "name": "101", "capacity": 15, "tags": ["Проектор"]}], "tags": ["Проектор"],
            "teachers": [{"teacher_id": 1, "name": "Иванов", "lessons": [
                {"lesson_id": 1, "subject": "Математика", "group": "А", "group_size": 25, "per_week": 3}]}]}
    created = client.post("/api/forms", json=spec).json()
    tok = created["teachers"][0]["token"]
    t = client.get(f"/api/forms/t/{tok}").json()
    assert t["teacher"]["name"] == "Иванов" and t["answer"] is None
    ans = {"scores": [{"day": 0, "slot_id": 1, "score": 3}], "max_per_day": 2, "comment": "ок",
           "lessons": [{"lesson_id": 1, "spread": "min_gap", "min_gap_days": 2,
                        "rooms_preferred": {"tags": ["Проектор"], "rooms": [], "min_capacity": None}}]}
    assert client.put(f"/api/forms/t/{tok}", json=ans).json()["ok"]
    st = client.get(f"/api/forms/{created['form_id']}", params={"key": created["owner_key"]}).json()
    assert st["teachers"][0]["answer"]["max_per_day"] == 2 and st["teachers"][0]["submitted_at"]
    assert client.get(f"/api/forms/{created['form_id']}", params={"key": "x"}).status_code == 403
    assert client.get("/api/forms/t/bad.token").status_code == 404
    client.delete(f"/api/forms/{created['form_id']}", params={"key": created["owner_key"]})
    assert client.get(f"/api/forms/t/{tok}").status_code == 404
