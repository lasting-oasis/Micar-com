"""What the EPA measured on each catalogue car: rated power, test weight, axle ratio, engine turns per mile an hour and
road load, off its yearly lists of the cars it tested for fuel economy, matched to the fueleconomy.gov record of
each model year (src/world/core/identity.json).

  1. download the yearly files for 2005 on (05tstcar.csv ... 27-testcar-*.xlsx) into one folder, from
     https://www.epa.gov/compliance-and-fuel-economy-data/data-cars-used-testing-fuel-economy
  2. in apps/sim: pnpm exec tsx scripts/build-identity.ts                 (every model year's record)
  3. then: python3 -I scripts/build_testcars.py <folder>                  (needs openpyxl)

It ends by dropping, from all three files, each year that changed nothing: the same engine, drive, gearbox and gears as the
year before, the same power, and a weight within one 125 lb step.

A record is matched on make, model name, displacement, cylinders and driven wheels, within two years either way; a test car
with the same gearbox is preferred, then the closest name. When only the same car with
other wheels driven, or under another badge, was tested, its power and weight are taken and marked (kin: the last
figure is 1). A record with no such car is left out, never guessed.
Written to src/world/core/testcars.json: record -> [hp, test weight lb, axle ratio, engine rpm per mph in top gear, A lbf, B lbf/mph, C lbf/mph2, kin]
with 0 for what the list leaves blank; the axle, rpm per mph and road load only from cars with the record's own gearbox."""
import collections, csv, glob, json, os, re, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
NEW = dict(year='Model Year', mfr='Vehicle Manufacturer Name', make='Represented Test Veh Make', model='Represented Test Veh Model', size='Test Veh Displacement (L)', hp='Rated Horsepower', cyl='# of Cylinders and Rotors',
           box='Tested Transmission Type Code', gears='# of Gears', drive='Drive System Code', etw='Equivalent Test Weight (lbs.)', axle='Axle Ratio', nv='N/V Ratio', a='Target Coef A (lbf)', b='Target Coef B (lbf/mph)', c='Target Coef C (lbf/mph**2)', police='Police - Emergency Vehicle?', fuel='Test Fuel Type Description')
OLD = dict(year='MDLYR_DT', mfr='VI_MFR_NM', model='CL_NM', size='GBE_CID_MSR', hp='VC_RTD_HP_MSR', box='TRNS', drive='DRV_SYS_CD', etw='VC_DSN_ETW_MSR', axle='VC_AXLE_RAT_MSR', nv='VC_NV_RAT_MSR', a='TPF_DYN_TRK_A_MSR', b='TPF_DYN_TRK_B_MSR', c='TPF_DYN_TRK_C_MSR', police='GBE_PLC_IND_CD', fuel='VEH_FL_TYP_CD')
DRIVE = {'F': 'FWD', 'R': 'RWD', '4': 'AWD', 'A': 'AWD', 'P': 'AWD'}
# words that say nothing of which model it is
NOISE = set('2WD 4WD AWD FWD RWD 4X4 4X2 4MATIC QUATTRO XDRIVE SDRIVE FFV FLEX FUEL HYBRID PHEV PLUG IN DOOR DR 2DR 4DR 5DR SEDAN COUPE CONVERTIBLE WAGON HATCHBACK HATCH CAB PICKUP TRUCK AUTO MANUAL THE NEW SERIES CLASS MODEL'.split())
# who the older lists name for each make (they have no make of their own)
MAKER = {'gm': 'chevrolet gmc buick cadillac pontiac saturn hummer', 'general': 'chevrolet gmc buick cadillac pontiac saturn hummer', 'ford': 'ford lincoln mercury mazda', 'chrysler': 'chrysler dodge jeep ram', 'daimlerchrysler': 'chrysler dodge jeep ram mercedes-benz', 'toyota': 'toyota lexus scion', 'honda': 'honda acura', 'nissan': 'nissan infiniti',
         'volkswagen': 'volkswagen audi bentley lamborghini', 'audi': 'audi', 'bmw': 'bmw mini rolls-royce', 'mercedes': 'mercedes-benz maybach smart', 'hyundai': 'hyundai genesis', 'fuji': 'subaru', 'jaguar': 'jaguar land-rover', 'land': 'land-rover', 'ferrari': 'ferrari maserati', 'fiat': 'fiat alfa-romeo chrysler dodge jeep ram maserati', 'fca': 'chrysler dodge jeep ram fiat alfa-romeo'}

# the same car under another badge: the makers tested one of the two
TWIN = {('gmc', 'terrain'): ('chevrolet', 'Equinox'), ('gmc', 'yukon'): ('chevrolet', 'Tahoe'), ('gmc', 'sierra'): ('chevrolet', 'Silverado'), ('gmc', 'canyon'): ('chevrolet', 'Colorado'), ('gmc', 'acadia'): ('chevrolet', 'Traverse'),
        ('mercury', 'mountaineer'): ('ford', 'Explorer'), ('lincoln', 'mkt'): ('ford', 'Flex'), ('lincoln', 'mkc'): ('ford', 'Escape'), ('jeep', 'patriot'): ('jeep', 'Compass'), ('jeep', 'compass'): ('jeep', 'Patriot'), ('chrysler', '200'): ('dodge', 'Avenger')}


# The listed cars of scripts/listed-cars.ts whose rows go by a name of their own. The list gives the wheels the machine turned, not the car's: an all-wheel drive
# RAV4 or Pilot stands there as front drive, an X5 as rear drive, so for these the name alone says which it is.
NAMED = {'toyota-rav4': r'RAV4 (LIMITED )?(AWD|4WD)', 'toyota-supra': r'(GR )?SUPRA( 3\.0)?', 'ford-ranger': r'RANGER( - SUPER CREW CAB| 4WD)?', 'ford-explorer': r'EXPLORER (4WD|AWD)', 'honda-pilot': r'PILOT (4WD|AWD).*',
         'honda-accord': r'ACCORD( LX.*SEDAN)?', 'chevrolet-silverado': r'K1[05](00)? SILVERADO( K1[05])?( 4WD)?|SILVERADO (K1[05] )?4WD', 'bmw-m4': r'M4 COUPE', 'bmw-x5': r'X5 XDRIVE ?(30|35|40)I'}


def misprint(c):
    """GM's five-cylinder 3.7 of 2007 and 2008 stands in some rows with 190 hp and in the others, and in 2009, with 245: the same engine."""
    return c['mfr'].startswith('general') and abs(c['size'] - 3.65) < 0.06 and c['hp'] == 190


def named(rec, pattern, box, gears, cars):
    """The rows of a listed car by its name, of the nearest year that has any (a car stays the same for as long as five: the list has the M4 coupe of 2015 alone, for all to 2020); of those the ones with its own gearbox, if there are."""
    year = int(rec['year']); size = num(rec['displ']); figure = re.search(r'(\d\d)I$', rec['model'].upper()); want = 'manual' if box == 'manual' else 'cvt' if box in ('cvt', 'ecvt') else 'auto'
    for y in sorted(range(year - 5, year + 3), key=lambda y: (abs(y - year), y)):
        mine = [c for c in cars[y] if same_make(slug(rec['make']), c) or (c['make'] or c['mfr']).startswith('bmw') and rec['model'].startswith('GR ')]   # BMW tests the Supra
        mine = [c for c in mine if abs(c['size'] - size) <= 0.06 and re.fullmatch(pattern, re.sub(r'\s+', ' ', c['model'].upper().strip())) and (not figure or figure.group(1) + 'I' in c['model'].upper())]
        for keep, exact in ((lambda c: box_kind(c['box']) == want and (want == 'cvt' or c['gears'] == gears), True), (lambda c: box_kind(c['box']) == want, False)):
            if any(map(keep, mine)): return [c for c in mine if keep(c)], exact, False
    return None


def num(x):
    try: return float(str(x).strip())
    except ValueError: return 0.0


def slug(x): return re.sub(r'[^a-z0-9]+', '-', str(x).lower()).strip('-')


def words(name, make):
    """The words of a model's name that tell it from others, split between letters and figures: "F150 Pickup 4WD" -> F, 150. (What is in brackets is a wheel size or a battery.)"""
    t = re.findall(r'[A-Z]+|\d+(?:\.\d+)?', re.sub(r'\(.*', '', str(name).upper())); drop = NOISE | set(re.findall(r'[A-Z]+', make.upper()))
    return [w for w in t if w not in drop] or t


def rows_of(path):
    if path.endswith('.csv'): return csv.reader(open(path, encoding='latin-1'))
    import openpyxl
    return openpyxl.load_workbook(path, read_only=True).worksheets[0].iter_rows(values_only=True)


def read(folder):
    by = collections.defaultdict(list)
    for path in sorted(glob.glob(os.path.join(folder, '*.csv')) + glob.glob(os.path.join(folder, '*.xlsx'))):
        it = iter(rows_of(path)); head = [str(x or '').strip() for x in next(it)]; names = NEW if 'Model Year' in head else OLD; at = {k: head.index(v) for k, v in names.items() if v in head}
        for r in it:
            q = {k: r[i] if i < len(r) and r[i] is not None else '' for k, i in at.items()}; year = int(num(q['year']))
            if year < 2005 or str(q.get('police', '')).strip().upper() in ('Y', '1', 'YES'): continue
            if str(q.get('fuel', '')).strip() == '41' or 'NATURAL GAS' in str(q.get('fuel', '')).upper(): continue   # no catalogue car runs on it: the gas Civic makes 100 hp, the petrol one 117
            if names is OLD:
                q['size'] = num(q['size']) * 0.016387064; m = re.match(r'([A-Z]+)-?(\d*)', str(q['box']).strip()); q['box'], q['gears'] = (m.group(1), m.group(2)) if m else ('', '')
            car = dict(year=year, make=slug(q.get('make') or ''), mfr=slug(q['mfr']), model=str(q['model']), size=num(q['size']), hp=num(q['hp']), cyl=int(num(q.get('cyl', 0))), box=str(q['box']).strip().upper(), gears=int(num(q['gears'])),
                       drive=DRIVE.get(str(q['drive']).strip().upper()[:1], ''), etw=num(q['etw']), axle=num(q['axle']), nv=num(q['nv']), a=num(q['a']), b=num(q['b']), c=num(q['c']))
            if car['size'] < 0.15 or car['size'] > 90: car['size'] = 0   # how the lists write a battery car: 0.001, 0.01, 99.999
            if 40 <= car['hp'] <= 2100 and car['hp'] != 999 and car['etw'] > 0 and not misprint(car): by[year].append(car)
    return by


def same_make(make, car):
    if car['make']: return car['make'] == make or car['make'].startswith(make) or make.startswith(car['make'])
    first = car['mfr'].split('-')[0]
    return make.split('-')[0] in car['mfr'] or make in MAKER.get(first, '').split()


def box_kind(code): return 'manual' if code.startswith('M') else 'cvt' if 'V' in code else 'auto'


def match(rec, drive, box, gears, powertrain, cars):
    got = look(rec, slug(rec['make']), words(re.sub('GOLF GTI', 'GTI', rec['model'].upper()), rec['make']), drive, box, gears, powertrain, cars)
    twin = TWIN.get((slug(rec['make']), str(rec['model']).lower().split()[0]))
    return got or (look(rec, twin[0], words(twin[1], ''), drive, box, gears, powertrain, cars, True) if twin else None)


def look(rec, make, mine, drive, box, gears, powertrain, cars, twin=False):
    year = int(rec['year']); size = num(rec['displ']); cyl = int(num(rec['cylinders'])); electric = powertrain == 'electric'
    want = 'manual' if box == 'manual' else 'cvt' if box in ('cvt', 'ecvt') else 'auto'; found = []
    for y in (year, year - 1, year + 1, year - 2, year + 2):
        for c in cars[y]:
            if not same_make(make, c): continue
            if electric != (c['size'] == 0) or (not electric and abs(c['size'] - size) > 0.06): continue
            if c['cyl'] and cyl and c['cyl'] != cyl and not electric: continue
            # a part-time four-wheel drive is tested, and listed, as rear drive: its name says it is a 4x4
            driven = 'AWD' if c['drive'] == 'RWD' and re.search(r'4X4|4WD|AWD|4XE', c['model'].upper()) else c['drive']; other = driven != ('AWD' if drive in ('AWD', '4WD') else drive)
            theirs = words(c['model'], rec['make'])
            if not theirs or mine[0] != theirs[0] or (len(mine) > 1 and mine[1][0].isdigit() and theirs[1:2] != mine[1:2]): continue
            alike = len(set(mine) & set(theirs)) / len(set(mine) | set(theirs)); kind = electric or box_kind(c['box']) == want; exact = kind and (electric or want == 'cvt' or c['gears'] == gears)
            found.append(((other, -round(alike, 2), abs(y - year), not exact, not kind), exact and not other and not twin, other or twin, c))
    if not found: return None
    best = min(f[0] for f in found); tier = [f for f in found if f[0] == best]; return [f[3] for f in tier], tier[0][1], tier[0][2]


def middle(xs, digits=4):
    xs = [x for x in xs if x]; return round(statistics.median_low(xs), digits) if xs else 0


TURBO_HP_PER_LITRE = 85   # between a family car's unboosted engine (55 to 80) and a boosted one (90 up)


NATURAL_HP_PER_LITRE = 130   # the most a road car's unboosted engine makes (911 GT3, 458): past it the test car was the turbo of the same size


def power(cars, size, boosted):
    """The rated power most of the cars that match have (the lower, of two as common). One size of engine can come with and
    without a turbo, and the list does not say which: then only those that make what the record's own kind of engine makes."""
    seen = collections.Counter(c['hp'] for c in cars); lo, hi = min(seen), max(seen)
    if hi > lo * 1.15 and size: seen = {h: n for h, n in seen.items() if (h > TURBO_HP_PER_LITRE * size) == boosted} or seen
    return min(seen, key=lambda h: (-seen[h], h))


def same_car(engine, ids, out, a, b):
    """Whether two years' records drive alike. A year nobody tested is taken for the year before it."""
    if engine[a] != engine[b] or ids[a] != ids[b]: return False
    x, y = out.get(a), out.get(b)
    return y is None or (x is not None and x[0] == y[0] and abs(x[1] - y[1]) <= 125)


def main(folder):
    cars = read(folder); out = {}; core = os.path.join(HERE, '../src/world/core')
    ids = json.load(open(os.path.join(core, 'identity.json'))); recs = {r['id']: r for r in csv.DictReader(open(os.path.join(HERE, '../../value/data/epa/vehicles.csv'), encoding='utf-8'))}
    voices = json.load(open(os.path.join(HERE, '../src/sound/catalogVoices.json'))); years = json.load(open(os.path.join(core, 'catalogYears.json')))
    sound = lambda k, y: [e for at, e, _ in voices[k][1] if at <= y][-1]
    engine = {str(i): sound(k, y) for k, es in years.items() for y, i in es}
    whose = {str(i): k for k, es in years.items() for _, i in es}
    for i, (drive, box, gears, pt) in ids.items():
        got = whose[i] in NAMED and named(recs[i], NAMED[whose[i]], box, gears, cars) or match(recs[i], drive, box, gears, pt, cars)
        if not got: continue
        same, exact, kin = got; size = num(recs[i]['displ']); boosted = bool(re.search('Turbo|Supercharged', engine[i]))
        if size and not boosted and 'hybrid' not in pt: same = [c for c in same if c['hp'] <= NATURAL_HP_PER_LITRE * size * (2 if 'rx' in recs[i]['model'].lower() else 1)]   # a rotary counts twice its size
        if not same: continue
        hp = power(same, size, boosted); mine = [c for c in same if c['hp'] == hp]
        if pt == 'electric' and slug(recs[i]['make']) in ('toyota', 'lexus', 'subaru'): hp = 0   # these list what the motors hold for half an hour (RZ 450e: 177 hp, sold as 308)
        coef = sorted((c['a'], c['b'], c['c']) for c in mine if c['a'] > 0 and c['c'] > 0) if exact else []
        out[i] = [hp, middle([c['etw'] for c in mine], 0), *((middle([c['axle'] for c in mine], 2), middle([c['nv'] for c in mine], 1)) if exact and pt != 'electric' else (0, 0)), *([round(x, 5) for x in coef[len(coef) // 2]] if coef else (0, 0, 0)), int(kin)]
    for k, es in years.items():
        kept = []
        for y, i in es:
            if kept and same_car(engine, ids, out, str(kept[-1][1]), str(i)): continue
            kept.append([y, i])
        years[k] = kept
    use = {str(i) for es in years.values() for _, i in es}; ids = {i: v for i, v in ids.items() if i in use}; out = {i: v for i, v in out.items() if i in use}
    for name, rows in (('catalogYears', years), ('identity', ids)):
        with open(os.path.join(core, name + '.json'), 'w') as f: f.write('{\n' + ',\n'.join(json.dumps(k) + ':' + json.dumps(v, separators=(',', ':')) for k, v in rows.items()) + '\n}\n')
    with open(os.path.join(core, 'testcars.json'), 'w') as f: f.write('{\n' + ',\n'.join(json.dumps(k) + ':' + json.dumps([int(x) if x == int(x) else x for x in v], separators=(',', ':')) for k, v in out.items()) + '\n}\n')
    print(len(out), 'of', len(ids), 'records')
    return ids, recs, out


if __name__ == '__main__':
    ids, recs, out = main(sys.argv[1])
    if '-v' in sys.argv:
        for i in ids:
            r = recs[i]; print(i, r['year'], r['make'], r['model'], r['displ'], r['trany'], r['drive'][:5], out.get(i, 'NONE'))
