"""Builds data/bogo.json: ESTIMATED values for a few dishes from Bogø Sandwich, worked out from tools/bogo.txt.
  python -I tools/build-bogo.py      (run again after build-rema.py: some ingredients come from that list)
Out: [[ref, name, kcal, protein, carb, fat, fiber, sugar, salt, estimated weight of the whole dish in g]], values per 100 g."""
import json, os, sys
sys.stdout.reconfigure(encoding='utf8')
here = os.path.dirname(os.path.abspath(__file__))
read = lambda f: json.load(open(os.path.join(here, '..', 'data', f), encoding='utf8'))
food = {r[0]: r for r in read('foods.json')['foods'] + read('rema.json')}
out = []
def parts(text):
    for p in text.split(','):
        ref, g = p.split()
        assert ref in food, f'{ref} is no longer in the lists: pick another ingredient'
        yield ref, float(g)
for line in open(os.path.join(here, 'bogo.txt'), encoding='utf8'):
    if not line.strip() or line[0] == '#': continue
    cells = [c.strip() for c in line.split('|')]
    items = list(parts(cells[2])); weight = sum(g for _, g in items)
    values = [round(sum((food[r][i] or 0) * g for r, g in items) / weight, 1) for i in range(2, 9)]
    out.append([f'bogo:{cells[0]}', f'{cells[1]}, Bogø (anslået)', round(values[0]), *values[1:], round(weight)])
assert len({r[0] for r in out}) == len(out)
with open(os.path.join(here, '..', 'data', 'bogo.json'), 'w', encoding='utf8', newline='') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
for r in out: print(r[1], r[2], 'kcal/100 g,', r[9], 'g =', round(r[2] * r[9] / 100), 'kcal')
