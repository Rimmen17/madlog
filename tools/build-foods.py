"""Builds data/foods.json from two open datasets plus our own two lists.
  python -I tools/build-foods.py Frida_5.5_Dataset.xlsx matvaretabellen-foods.json
Sources: DTU Frida 5.5 (CC BY 4.0, doi 10.11583/DTU.29500682) and Matvaretabellen 2026 (Mattilsynet, CC BY 4.0,
https://www.matvaretabellen.no/api/nb/foods.json).
Out: {foods: [[ref, name, kcal, protein, carb, fat, fiber, sugar, salt, density|0, drink 0/1]], common: [[words], [refs]]}
Values are per 100 g, or per 100 ml for drinks (per 100 g x density in g/ml)."""
import json, os, sys
import openpyxl
sys.stdout.reconfigure(encoding='utf8')
here = os.path.dirname(os.path.abspath(__file__))
book = openpyxl.load_workbook(sys.argv[1], read_only=True)
rows = list(book['Data_Table'].iter_rows(values_only=True))
group = {str(r[2]): str(r[10]) for r in book['Food'].iter_rows(min_row=2, values_only=True, max_col=12)}
ids = {str(v): i for i, v in enumerate(rows[3])}
cols = [ids[k] for k in ('356', '218', '172', '141', '168', '245', '327')]
# Food groups that are drunk or measured by volume. Powders, tea leaves and the like stay in grams.
DRINK_GROUPS = {'4', '6', '45', '54', '106', '107', '111', '112', '113', '114', '115', '116', '117', '168', '186', '194'}
DRY = {'1888', '537', '720', '877', '1075', '1079', '1206', '1256'}
ALSO = {'32', '1068', '1153', '1682', '268', '526', '1134'}  # buttermilk, kefir, koldskål, lemon juice, whey, ready formula
# DTU gives no density for these; taken from the closest food that has one, else water.
NEAR = {'468': 1.013, '662': 1.01, '1683': 1.05, '1797': 1.03, '1798': 1.02, '173': 0.99, '467': 1.1, '2385': 1.0,
        '235': 1.0, '240': 1.0, '260': 1.0, '383': 1.0, '416': 1.0}
def row(ref, name, vals, density, drink):
    scale = density if drink else 1
    vals = [None if v is None else round(float(v) * scale, 2) for v in vals]
    return [ref, name, *vals, round(density, 3) if density else 0, 1 if drink else 0]
foods = []
for r in rows[4:]:
    if not r[0]:
        continue
    i = str(r[2])
    drink = (group[i] in DRINK_GROUPS and i not in DRY) or i in ALSO
    density = r[ids['363']] if isinstance(r[ids['363']], (int, float)) else None
    if drink and not density:
        density = NEAR.get(i, 1.0)
        if i not in NEAR: print('density 1.0 assumed:', i, r[0])
    vals = [r[c] if isinstance(r[c], (int, float)) else None for c in cols]
    # Density is only useful in the app where a person might measure the food both ways: drinks and oils.
    foods.append(row(f'd{i}', str(r[0]).strip(), vals, density if drink or group[i] == '94' else None, drink))
table = {f['foodId']: f for f in json.load(open(sys.argv[2], encoding='utf8'))['foods']}
def lines(name):
    for line in open(os.path.join(here, name), encoding='utf8'):
        if line.strip() and not line.startswith('#'):
            yield [p.strip() for p in line.split('|')]
for i, name, *dens in lines('extra-foods.txt'):
    f = table[i]
    n = {c['nutrientId']: c.get('quantity') for c in f['constituents']}
    density = float(dens[0]) if dens else None
    foods.append(row(f'm{i}', name, [f['calories']['quantity'], n['Protein'], n['Karbo'], n['Fett'], n['Fiber'], n['Sukker'], n['NaCl']], density, bool(dens)))
known = {f[0] for f in foods}
common = []
for words, refs in lines('common.txt'):
    refs = refs.split()
    missing = [r for r in refs if r not in known]
    assert not missing, (words, missing)
    common.append([[w.strip() for w in words.split(',')], refs])
assert len(known) == len(foods)
with open(os.path.join(here, '..', 'data', 'foods.json'), 'w', encoding='utf8', newline='') as f:
    json.dump({'foods': foods, 'common': common}, f, ensure_ascii=False, separators=(',', ':'))
print(len(foods), 'foods,', sum(f[-1] for f in foods), 'in ml,', len(common), 'common searches')
names = {f[0]: f for f in foods}
for w, refs in common[:0] or common:
    print(w[0], '->', ' / '.join(names[r][1] for r in refs[:3]))
