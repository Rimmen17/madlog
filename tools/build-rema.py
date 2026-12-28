"""Builds data/rema.json from the product list behind shop.rema1000.dk (open, no login).
  python -I tools/build-rema.py            fetches the list and rebuilds the file
Out: [[ref, name, kcal, protein, carb, fat, fiber, sugar, salt, drink 0/1]], values per 100 g, or per 100 ml for drinks, as printed in the shop.
"< 0,5" is stored as 0. Goods without a nutrition label (fruit, some meat, spices) are left out: DTU's list has them."""
import json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.stdout.reconfigure(encoding='utf8')
BASE = 'https://api.digital.rema1000.dk/api/v3/departments'
# Only drinks are entered in ml; ice cream, oil and sauce in ml packs are weighed.
DRINKS = {'Drikkevarer', 'Mejeri'}
DRINK_WORD = r'juice|smoothie|shake|drik|saft|kakao|kaffe|latte|shot|sodavand|, rtd'
NOT_FOOD = {'Husholdning', 'Personlig pleje', 'Kiosk'}
def get(url):
    for attempt in range(3):
        try:
            return json.load(urllib.request.urlopen(url, timeout=25))
        except OSError:
            if attempt == 2: raise
            time.sleep(2)
def department(d):
    out, page = [], 1
    while True:
        r = get(f"{BASE}/{d['id']}/products?per_page=100&include=declaration,nutrition_info&page={page}")
        out += [{**p, 'dep': d['name']} for p in r['data']]; at = r['meta']['pagination']
        if page >= at['last_page']:
            assert len(out) == at['total'], (d['name'], len(out), at['total'])
            return out
        page += 1; time.sleep(.3)
def number(text):
    text = text.strip()
    if text.startswith('<'): return 0
    m = re.match(r'[\d.,]+', text)
    return float(m[0].replace('.', '').replace(',', '.')) if m else None
def words(text):  # RUGBRØD -> Rugbrød, but REMA 1000 stays
    text = re.sub(r'\s+', ' ', text).strip()
    return text[:1].upper() + text[1:].lower() if text.isupper() else text
def convert(p):
    n = {x['name']: x['value'] for x in p.get('nutrition_info') or []}
    if 'Energi' not in n: return None, 'no label'
    kj = number(n['Energi']); kcal = number(n['Energi'].split('/')[1])
    v = [number(n[k]) for k in ('Protein', 'Kulhydrat', 'Fedt', 'Kostfibre', 'Heraf sukkerarter', 'Salt')]
    if kcal is None or kcal > 950 or any(x is not None and x > 100 for x in v): return None, 'impossible value'
    # kcal typed wrong in the shop: kJ and the nutrients agree with each other but not with kcal.
    est = 4 * v[0] + 4 * v[1] + 9 * v[2] + 2 * v[3]
    if kj and abs(kj / 4.184 - kcal) > max(15, .12 * kcal):
        if abs(est - kcal) > max(15, .15 * kcal):
            if abs(est - kj / 4.184) > max(15, .15 * est): return None, 'numbers disagree'
            kcal = round(kj / 4.184)
    if kcal == 0 and est > 15: return None, 'numbers disagree'
    size, _, rest = (p.get('underline') or '').partition('/')
    drink = bool(re.search(r'\d\s*(ML|CL|DL|LTR|L)\b', size.upper())) and (p['dep'] in DRINKS or bool(re.search(DRINK_WORD, (p['name'] + ' ' + (p.get('underline') or '')).lower())))
    size = re.sub(r'\bGR\b\.?', 'g', size.strip().upper()); size = re.sub(r'\bLTR\b\.?', 'l', size)
    size = re.sub(r'\b(KG|ML|CL|DL|STK|PK)\b\.?', lambda m: m[1].lower(), size).replace('.', ',').strip(' ,')
    rest = ' '.join(w if w in ('REMA', 'ØKO', 'ØKO.') or any(c.isdigit() for c in w) else w.capitalize() for w in rest.split())
    name = ', '.join(x for x in (words(p['name']), rest, size) if x)
    return [f"rema:{p['id']}", name[:120], kcal, *v, 1 if drink else 0], None
if __name__ == '__main__':
    deps = [d for d in get(BASE)['data'] if d['name'] not in NOT_FOOD]
    with ThreadPoolExecutor(2) as pool:
        goods = [p for part in pool.map(department, deps) for p in part]
    rows, out = {}, {}
    for p in goods:
        r, why = convert(p)
        if r: rows[r[0]] = r
        else: out.setdefault(why, []).append(p['name'])
    assert len(rows) > 1500, 'far fewer goods than expected: has the shop changed?'
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'rema.json'), 'w', encoding='utf8', newline='') as f:
        json.dump(list(rows.values()), f, ensure_ascii=False, separators=(',', ':'))
    print(len(rows), 'goods,', sum(r[-1] for r in rows.values()), 'in ml. Left out:', {k: len(v) for k, v in out.items()}, out.get('numbers disagree'), out.get('impossible value'))
