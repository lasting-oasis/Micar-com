"""Art direction for MiCar's fictional model families. Lengths are modeling targets in metres."""
# length, body width excluding mirrors, height, wheelbase, front overhang, tyre radius,
# windscreen foot, windscreen header, rear roof break, backlight foot (fractions of length).
DESIGNS = {
    'toyota-rav4': ('suv', 4.60,1.855,1.69,2.69,.91,.365, .26,.39,.80,.94),
    'toyota-prius': ('hatchback', 4.60,1.78,1.43,2.75,.94,.325, .215,.46,.63,.935),
    'toyota-supra': ('sports', 4.38,1.855,1.29,2.47,.94,.334, .365,.495,.68,.855),
    'ford-ranger': ('truck', 5.35,1.92,1.86,3.27,.89,.395, .265,.365,.570,.610),
    'ford-mustang': ('coupe', 4.81,1.92,1.40,2.72,.96,.346, .355,.475,.625,.85),
    'ford-explorer': ('suv', 5.05,2.00,1.78,3.025,.94,.385, .28,.425,.82,.945),
    'honda-accord': ('sedan', 4.97,1.86,1.45,2.83,1.00,.335, .27,.432,.675,.876),
    'honda-pilot': ('suv', 5.08,2.00,1.81,2.89,1.015,.383, .265,.40,.84,.955),
    'chevrolet-silverado': ('truck', 5.89,2.06,1.92,3.75,.96,.414, .26,.36,.565,.605),
    'chevrolet-colorado': ('truck', 5.41,1.93,1.81,3.34,.88,.391, .268,.37,.563,.607),
    'chevrolet-corvette': ('sports', 4.63,1.935,1.23,2.72,.98,.337, .248,.424,.565,.775),
    'bmw-x5': ('suv', 4.94,2.00,1.75,2.975,.90,.38, .307,.438,.805,.938),
    'bmw-m4': ('coupe', 4.79,1.89,1.395,2.86,.87,.343, .34,.47,.651,.855),
}

RENTALS = {
    'rental-civet-r': 'volkswagen-golf-gti',
    'rental-kanjo-s': 'honda-fit',
    'rental-ronin-gt': 'nissan-370z',
    'rental-tsubasa-r4': 'mitsubishi-lancer',
    'rental-brute-440': 'chevrolet-camaro',
}

WAGONS = {'volvo-v50','volvo-v60','volvo-v70','volvo-v90','volvo-xc70','mercedes-benz-r-class','ford-flex','mini-clubman','mazda-5'}
TWO_DOOR = {'chevrolet-camaro','bentley-brooklands','lexus-rc','lexus-rc-f','scion-tc','mitsubishi-eclipse','mercedes-benz-amg-gt','audi-a5','audi-s5','mini-cooper','mini-john-cooper-works','fiat-500','fiat-500e','smart-fortwo','honda-cr-z','volvo-c30','rolls-royce-spectre'}
FOUR_DOOR = {'aston-martin-rapide','ferrari-purosangue','porsche-panamera','porsche-taycan','maserati-ghibli','kia-stinger','audi-e-tron-gt','audi-rs-e-tron-gt','mercedes-benz-cls-class','mazda-rx-8'}
ROADSTERS = {'bmw-z4','bentley-azure','volvo-c70','ferrari-california','ferrari-california-t','ferrari-portofino','mercedes-benz-sl-class','audi-r8-spyder','ferrari-812-gts','ferrari-296-gts'}
MID_ENGINE = {'alfa-romeo-4c','audi-r8','audi-r8-spyder','bmw-i8','chevrolet-corvette','ford-gt','lotus-evora','maserati-gt2-stradale'}
BOXES = {'ford-bronco','honda-element','hummer-h3','jeep-wrangler','jeep-commander','jeep-patriot','jeep-renegade','kia-soul','kia-ev9','nissan-cube','scion-xb','toyota-fj-cruiser','toyota-4runner','ford-flex','mercedes-benz-eqb','land-rover-lr2'}
ELECTRIC = {'bmw-i3','bmw-i4','bmw-i5','cadillac-celestiq','cadillac-lyriq','chevrolet-bolt-euv','chevrolet-bolt-ev','fiat-500e','hyundai-ioniq-5','hyundai-ioniq-6','jaguar-i-pace','kia-ev9','lexus-rz','nissan-ariya','rolls-royce-spectre','toyota-bz4x','volkswagen-id-4','volvo-ex40','volvo-ex90','mercedes-benz-eqb','mercedes-benz-eqe','mercedes-benz-eqs','porsche-taycan'}

def traits(model, make, style):
    name = model.split('-', 1)[-1]
    open_top = model in ROADSTERS or any(word in name for word in ('spider','spyder'))
    mid = model in MID_ENGINE or make in ('Lamborghini','McLaren') or (make == 'Ferrari' and name.startswith(('296','458','488','f8','sf90')))
    if model in WAGONS:
        style = 'wagon'
    elif model in FOUR_DOOR and style in ('sports','coupe'):
        style = 'sedan'
    doors = 2 if open_top or model in TWO_DOOR or style in ('coupe','sports') else 4
    if model in FOUR_DOOR:
        doors = 4
    electric = model in ELECTRIC or make in ('Tesla','Polestar') or 'e-tron' in model
    return dict(style=style, doors=doors, open=open_top, mid=mid, box=model in BOXES, electric=electric)

# The fictional fascias use recognizable light and grille arrangements, without badges.
# lamps, grille, rear graphic. Individual families override a make where its styling changes.
FACES = {
    'Acura':('jewel','shield','hook'), 'Alfa Romeo':('triple','triangle','hook'),
    'Aston Martin':('blade','wide','line'), 'Audi':('check','single','segmented'),
    'Bentley':('quad','mesh','ellipse'), 'BMW':('twin','split','hook'),
    'Buick':('check','shield','wing'), 'Cadillac':('vertical','shield','vertical'),
    'Chevrolet':('split','cross','blocks'), 'Chrysler':('blade','wing','line'),
    'Dodge':('square','cross','track'), 'Ferrari':('spear','intakes','rings'),
    'Fiat':('round','slot','blocks'), 'Ford':('check','hex','blocks'),
    'Genesis':('double','shield','double'), 'GMC':('c','mesh','c'),
    'Honda':('jewel','wing','hook'), 'Hummer':('round','slots','blocks'),
    'Hyundai':('split','hex','segmented'), 'Infiniti':('check','mesh','hook'),
    'Jaguar':('j','mesh','arc'), 'Jeep':('square','slots','blocks'),
    'Kia':('check','wing','hook'), 'Lamborghini':('y','intakes','y'),
    'Land Rover':('twin','bars','blocks'), 'Lexus':('check','spindle','check'),
    'Lincoln':('blade','mesh','line'), 'Lotus':('ellipse','intakes','rings'),
    'Maserati':('spear','oval','arc'), 'Mazda':('ellipse','shield','rings'),
    'McLaren':('arc','intakes','arc'), 'Mercedes-Benz':('double','oval','segmented'),
    'Mercury':('square','vertical','blocks'), 'Mini':('round','oval','blocks'),
    'Mitsubishi':('split','cross','hook'), 'Nissan':('check','vee','check'),
    'Polestar':('hammer','blank','line'), 'Porsche':('oval','intakes','line'),
    'Rolls-Royce':('square','vertical','blocks'), 'Saab':('square','split','arc'),
    'Scion':('square','slot','blocks'), 'Smart':('round','mesh','blocks'),
    'Subaru':('c','hex','c'), 'Suzuki':('square','bars','blocks'),
    'Tesla':('blade','blank','arc'), 'Toyota':('check','wide','hook'),
    'Volkswagen':('double','slot','blocks'), 'Volvo':('hammer','mesh','vertical'),
}
SPECIAL = {
    'ford-mustang':('triple','hex','tribar'), 'chevrolet-camaro':('blade','slot','paired'),
    'chevrolet-corvette':('spear','intakes','paired'), 'ford-gt':('spear','intakes','rings'),
    'ford-ranger':('c','bars','c'), 'ford-f-150':('c','bars','c'),
    'ford-bronco':('round','bars','vertical'), 'ford-maverick':('square','bars','c'),
    'jeep-wrangler':('round','slots','blocks'), 'jeep-renegade':('round','slots','x'),
    'toyota-fj-cruiser':('round','bars','blocks'), 'toyota-supra':('jewel','intakes','arc'),
    'toyota-prius':('hook','blank','line'), 'toyota-rav4':('check','hex','hook'),
    'chevrolet-silverado':('c','cross','c'), 'chevrolet-colorado':('blade','cross','blocks'),
    'bmw-m4':('twin','tall-split','hook'), 'bmw-i4':('twin','tall-split','hook'),
    'bmw-xm':('split','split','hook'), 'bmw-i3':('square','split','hook'),
    'kia-ev9':('vertical','blank','vertical'), 'hyundai-ioniq-5':('pixel','blank','pixel'),
    'hyundai-ioniq-6':('pixel','blank','line'), 'nissan-gt-r':('spear','vee','rings'),
    'nissan-370z':('hook','intakes','hook'), 'nissan-z':('ellipse','wide','paired'),
    'mazda-rx-8':('spear','intakes','rings'), 'volkswagen-golf-gti':('double','slot','hook'),
    'volkswagen-id-4':('arc','blank','line'), 'mitsubishi-lancer':('blade','single','blocks'),
    'ferrari-roma':('blade','mesh','paired'), 'ferrari-296-gtb':('blade','intakes','paired'),
    'ferrari-296-gts':('blade','intakes','paired'), 'ferrari-sf90':('blade','intakes','paired'),
    'ferrari-sf90-spider':('blade','intakes','paired'), 'acura-nsx':('jewel','intakes','blocks'),
}
