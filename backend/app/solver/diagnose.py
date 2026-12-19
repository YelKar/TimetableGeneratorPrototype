"""Поиск минимального конфликтующего набора занятий, если предпроверки ничего не нашли."""
from ortools.sat.python import cp_model

from .context import Ctx
from .model import build_model


def diagnose(c: Ctx) -> list[str]:
    built = build_model(c, with_assumptions=True)
    model = built.model
    all_lits = [model.GetBoolVarFromProtoIndex(i) for i in built.lits]

    def solve_with(subset):
        model.ClearAssumptions()
        model.AddAssumptions(subset)
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = 3.0
        solver.parameters.num_workers = 1
        st = solver.Solve(model)
        return st, (list(solver.SufficientAssumptionsForInfeasibility()) if st == cp_model.INFEASIBLE else [])

    st, core = solve_with(all_lits)
    if st != cp_model.INFEASIBLE or not core:
        return []
    core_set = list(core)
    for idx in list(core_set):          # сжатие ядра до минимального
        trial = [i for i in core_set if i != idx]
        if not trial:
            continue
        st, sub = solve_with([model.GetBoolVarFromProtoIndex(i) for i in trial])
        if st == cp_model.INFEASIBLE:
            core_set = sub or trial
    lessons = [built.lits[i] for i in core_set if i in built.lits]
    if not lessons:
        return []
    if len(lessons) == 1:
        return [f"Занятие {c.title(lessons[0])} невозможно разместить при его собственных условиях "
                f"(дни, аудитории, блок подряд, занятость и лимит преподавателя). Ослабьте эти условия."]
    names = "; ".join(c.title(l) for l in lessons)
    pins = " Закреплённые пары тоже участвуют в конфликте." if c.cfg.pins else ""
    return [f"Конфликтует набор занятий: {names}. По отдельности каждое можно разместить, а вместе — нет "
            f"(общие преподаватели, группы, аудитории или слоты). Ослабьте условия у этих занятий "
            f"или уменьшите нагрузку.{pins}"]
