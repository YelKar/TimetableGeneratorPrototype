from ortools.sat.python import cp_model

print("Lvl1: Рабочие места")

model = cp_model.CpModel()

mono = model.NewIntVar(0, 20, "mono")
tables = model.NewIntVar(0, 4, "tables")
model.Add(mono * 2 + tables * 6 >= 34)

cost = mono * 30000 + tables * 80000
model.Minimize(cost)

solver = cp_model.CpSolver()
status = solver.Solve(model)

if status == cp_model.OPTIMAL:
    print(f"Купить моноблоков: {solver.Value(mono)} шт.")
    print(f"Купить столов: {solver.Value(tables)} шт.")
    print(f"Итоговые затраты: {solver.ObjectiveValue():,.0f} руб.")

print("-----------------------")

model = cp_model.CpModel()

micro = model.NewIntVar(0, 10, "micro")
liner = model.NewIntVar(0, 3, "liner")

model.Add(micro * 18 + liner * 45 >= 115)

cost = micro * 15_000 + liner * 35_000
model.Minimize(cost)
status = solver.Solve(model)

if status == cp_model.OPTIMAL:
    print(f"Микроавтобусов: {solver.Value(micro)}")
    print(f"Лайнеров: {solver.Value(liner)}")
    print(f"Цена: {solver.ObjectiveValue():,.0f} руб.")


print("-------------------\nlvl2: Студенты")

model = cp_model.CpModel()

students = ["Илюха", "Даша", "МаксМомент"]
topics = ["Нейронки", "БД", "КБ"]

assessment = {
    "Илюха": {"Нейронки": 9, "БД": 6, "КБ": 2},
    "Даша": {"Нейронки": 10, "БД": 7, "КБ": 5},
    "МаксМомент": {"Нейронки": 8, "БД": 4, "КБ": 9},
}

x = {}

for student in students:
    for topic in topics:
        x[(student, topic)] = model.NewBoolVar(f"{student}->{topic}")

for student in students:
    model.Add(sum(x[(student, topic)] for topic in topics) == 1)

for topic in topics:
    model.Add(sum(x[(student, topic)] for student in students) == 1)

model.Add(x[("Илюха", "КБ")] == 0)


total = 0

for student, topic_ass in assessment.items():
    for topic, ass in topic_ass.items():
        total += x[(student, topic)] * ass

model.Maximize(total)

status = solver.Solve(model)
if status == cp_model.OPTIMAL:
    print(f"Балл счастья: {int(solver.ObjectiveValue())}")
    for student in students:
        for topic in topics:
            if solver.Value(x[(student, topic)]) == 1:
                print(f"{student} берёт {topic}")


