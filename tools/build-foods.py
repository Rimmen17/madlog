"""Builds data/foods.json from DTU's Frida 5.5 dataset (CC BY 4.0, doi 10.11583/DTU.29500682).
Usage: python -I tools/build-foods.py Frida_5.5_Dataset.xlsx data/foods.json
Row: [id, name, kcal, protein, carb, fat, fiber, sugar, salt] per 100 g; null = not known."""
import json, sys
import openpyxl
sys.stdout.reconfigure(encoding='utf8')
rows = list(openpyxl.load_workbook(sys.argv[1], read_only=True)['Data_Table'].iter_rows(values_only=True))
ids = {str(v): i for i, v in enumerate(rows[3])}
cols = [ids[k] for k in ('356', '218', '172', '141', '168', '245', '327')]
def num(v):
    return round(float(v), 2) if isinstance(v, (int, float)) else None
foods, skipped = [], 0
for r in rows[4:]:
    if not r[0]:
        continue
    vals = [num(r[c]) for c in cols]
    if vals[0] is None:
        skipped += 1
        continue
    foods.append([int(r[2]), str(r[0]).strip(), *vals])
with open(sys.argv[2], 'w', encoding='utf8', newline='') as f:
    json.dump(foods, f, ensure_ascii=False, separators=(',', ':'))
print(len(foods), 'foods,', skipped, 'skipped without kcal')
for f in foods:
    if f[1].split(',')[0] in ('Banan', 'Rugbrød', 'Havregryn', 'Kartoffel', 'Smør', 'Skyr'): print(f)
