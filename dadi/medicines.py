"""Deterministic medicine logic: brand names, duplicates, interactions, shorthand.

The tables are deliberately small and conservative. A missing match never
means "safe", and the interface says so.
"""
import itertools
import re

# Common Indian brand names -> active ingredients.
BRANDS = {
    "dolo": ["paracetamol"], "crocin": ["paracetamol"], "calpol": ["paracetamol"],
    "combiflam": ["ibuprofen", "paracetamol"], "brufen": ["ibuprofen"], "voveran": ["diclofenac"],
    "zerodol-p": ["aceclofenac", "paracetamol"], "zerodol p": ["aceclofenac", "paracetamol"],
    "zerodol": ["aceclofenac"], "nise": ["nimesulide"], "meftal": ["mefenamic acid"],
    "disprin": ["aspirin"], "ecosprin-av": ["aspirin", "atorvastatin"], "ecosprin av": ["aspirin", "atorvastatin"],
    "ecosprin": ["aspirin"], "ultracet": ["tramadol", "paracetamol"], "saridon": ["paracetamol"],
    "glycomet gp": ["metformin", "glimepiride"], "glycomet-gp": ["metformin", "glimepiride"],
    "glycomet": ["metformin"], "amaryl": ["glimepiride"], "amlong": ["amlodipine"],
    "telma-h": ["telmisartan", "hydrochlorothiazide"], "telma h": ["telmisartan", "hydrochlorothiazide"],
    "telma": ["telmisartan"], "losar": ["losartan"], "concor": ["bisoprolol"], "met xl": ["metoprolol"],
    "aldactone": ["spironolactone"], "lasix": ["furosemide"], "thyronorm": ["levothyroxine"],
    "eltroxin": ["levothyroxine"], "pantocid": ["pantoprazole"], "pan 40": ["pantoprazole"],
    "pan-d": ["pantoprazole", "domperidone"], "omez": ["omeprazole"], "atorva": ["atorvastatin"],
    "rosuvas": ["rosuvastatin"], "shelcal": ["calcium", "vitamin d3"], "clopilet": ["clopidogrel"],
    "augmentin": ["amoxicillin", "clavulanic acid"], "azithral": ["azithromycin"], "ciplox": ["ciprofloxacin"],
    "allegra": ["fexofenadine"], "cetzine": ["cetirizine"], "okacet": ["cetirizine"],
    "warf": ["warfarin"], "acitrom": ["acenocoumarol"], "sorbitrate": ["isosorbide dinitrate"],
    "monotrate": ["isosorbide mononitrate"], "alprax": ["alprazolam"], "wysolone": ["prednisolone"],
}

GROUPS = {
    "nsaid": {"ibuprofen", "diclofenac", "aceclofenac", "naproxen", "nimesulide", "mefenamic acid",
              "indomethacin", "ketorolac", "piroxicam", "etoricoxib", "celecoxib"},
    "anticoagulant": {"warfarin", "acenocoumarol", "rivaroxaban", "apixaban", "dabigatran"},
    "nitrate": {"nitroglycerin", "isosorbide mononitrate", "isosorbide dinitrate"},
    "pde5": {"sildenafil", "tadalafil", "vardenafil"},
    "acei": {"ramipril", "enalapril", "lisinopril", "perindopril"},
    "arb": {"telmisartan", "losartan", "olmesartan", "valsartan"},
    "k_raiser": {"spironolactone", "eplerenone", "potassium chloride"},
    "ssri": {"sertraline", "fluoxetine", "escitalopram", "paroxetine", "citalopram"},
    "benzo": {"alprazolam", "clonazepam", "lorazepam", "diazepam"},
    "opioid": {"tramadol", "codeine", "morphine", "tapentadol"},
    "quinolone_tetracycline": {"ciprofloxacin", "levofloxacin", "ofloxacin", "doxycycline"},
    "binder": {"calcium", "iron", "ferrous sulfate", "ferrous ascorbate", "magnesium hydroxide",
               "aluminium hydroxide", "zinc"},
    "ppi_binder": {"calcium", "iron", "ferrous sulfate", "ferrous ascorbate", "pantoprazole", "omeprazole"},
    "steroid": {"prednisolone", "dexamethasone", "methylprednisolone", "deflazacort"},
    "sugar_med": {"insulin", "glimepiride", "gliclazide", "glibenclamide", "glipizide"},
}

_SRC_FDA = {"name": "US FDA drug labels (DailyMed)", "url": "https://dailymed.nlm.nih.gov/dailymed/"}
_SRC_NHS = {"name": "NHS Medicines guide", "url": "https://www.nhs.uk/medicines/"}

# (side A, side B, severity, what can happen, source). Sides are group or ingredient names.
INTERACTIONS = [
    ("anticoagulant", "nsaid", "major", "Much higher risk of serious bleeding.", _SRC_FDA),
    ("anticoagulant", "aspirin", "major", "Higher risk of serious bleeding.", _SRC_FDA),
    ("aspirin", "nsaid", "major", "Stomach bleeding risk rises, and ibuprofen can weaken aspirin's heart protection.", _SRC_FDA),
    ("pde5", "nitrate", "major", "Blood pressure can fall dangerously low. These must not be combined.", _SRC_FDA),
    ("clopidogrel", "omeprazole", "major", "Omeprazole can stop clopidogrel working properly.", _SRC_FDA),
    ("clopidogrel", "esomeprazole", "major", "Esomeprazole can stop clopidogrel working properly.", _SRC_FDA),
    ("acei", "arb", "major", "Can harm the kidneys and raise potassium.", _SRC_FDA),
    ("acei", "k_raiser", "major", "Potassium can rise to dangerous levels.", _SRC_FDA),
    ("arb", "k_raiser", "major", "Potassium can rise to dangerous levels.", _SRC_FDA),
    ("acei", "nsaid", "moderate", "Painkiller can raise blood pressure and strain the kidneys.", _SRC_NHS),
    ("arb", "nsaid", "moderate", "Painkiller can raise blood pressure and strain the kidneys.", _SRC_NHS),
    ("ssri", "tramadol", "major", "Risk of serotonin syndrome and seizures.", _SRC_FDA),
    ("benzo", "opioid", "major", "Dangerous sleepiness and slowed breathing.", _SRC_FDA),
    ("simvastatin", "clarithromycin", "major", "Risk of serious muscle damage.", _SRC_FDA),
    ("atorvastatin", "clarithromycin", "moderate", "Raises the risk of muscle damage.", _SRC_FDA),
    ("simvastatin", "amlodipine", "moderate", "Amlodipine raises simvastatin levels; the doctor may limit the dose.", _SRC_FDA),
    ("methotrexate", "nsaid", "major", "Methotrexate can build up to toxic levels.", _SRC_FDA),
    ("ciprofloxacin", "tizanidine", "major", "Severe drowsiness and low blood pressure. These must not be combined.", _SRC_FDA),
    ("digoxin", "amiodarone", "major", "Digoxin can build up to toxic levels.", _SRC_FDA),
    ("steroid", "nsaid", "moderate", "Higher risk of stomach ulcer and bleeding.", _SRC_NHS),
    ("sugar_med", "quinolone_tetracycline", "moderate", "Blood sugar may swing high or low; check it more often.", _SRC_FDA),
    ("levothyroxine", "ppi_binder", "moderate", "Thyroid medicine may be absorbed less. Timing matters.", _SRC_NHS),
    ("quinolone_tetracycline", "binder", "moderate", "The antibiotic may be absorbed much less. Timing matters.", _SRC_NHS),
]

# Prescription shorthand: code -> (plain meaning, suggested reminder times).
FREQUENCIES = {
    "OD": ("Once a day", ["08:00"]),
    "BD": ("Twice a day", ["08:00", "20:00"]),
    "TDS": ("Three times a day", ["08:00", "14:00", "20:00"]),
    "QID": ("Four times a day", ["08:00", "12:00", "16:00", "20:00"]),
    "HS": ("At bedtime", ["21:30"]),
    "SOS": ("Only when needed", []),
    "WEEKLY": ("Once a week", ["08:00"]),
    "STAT": ("Immediately, one time", []),
}
_ALIASES = {
    "OD": r"\bo\.?d\.?(?![a-z])|once (a |per )?(day|daily)|\bqd\b|1-0-0|0-1-0",
    "BD": r"\bb\.?i?\.?d\.?(?![a-z])|twice (a |per )?(day|daily)|1-0-1|1-1-0|0-1-1",
    "TDS": r"\bt\.?d\.?s\.?(?![a-z])|\bt\.?i\.?d\.?(?![a-z])|(three|thrice)( times)? (a |per )?(day|daily)|1-1-1",
    "QID": r"\bq\.?i\.?d\.?(?![a-z])|four times|1-1-1-1",
    "HS": r"\bh\.?s\.?(?![a-z])|bed ?time|at night|0-0-1",
    "SOS": r"\bs\.?o\.?s\.?(?![a-z])|\bprn\b|as needed|when required|if needed",
    "WEEKLY": r"weekly|once a week",
    "STAT": r"\bstat\b",
}
# QID and multi-dose dash patterns are checked before shorter ones.
_ORDER = ["QID", "TDS", "BD", "SOS", "STAT", "WEEKLY", "HS", "OD"]


def decode_frequency(text):
    """Turn 'BD AC' or '1-0-1 after food' into plain language. Unknown stays empty."""
    raw = (text or "").strip()
    code = next((c for c in _ORDER if re.search(_ALIASES[c], raw, re.IGNORECASE)), "")
    food = ""
    if re.search(r"\ba\.?c\.?(?![a-z])|before (food|meal|breakfast)|empty stomach|khaane? se pehle", raw, re.IGNORECASE):
        food = "Before food"
    elif re.search(r"\bp\.?c\.?(?![a-z])|after (food|meal|breakfast|lunch|dinner)|khaane? ke baad", raw, re.IGNORECASE):
        food = "After food"
    meaning, times = FREQUENCIES.get(code, ("", []))
    times = list(times)
    dashes = re.search(r"(?<![\d-])([01])-([01])-([01])(?![\d-])", raw)
    if dashes:
        times = [t for flag, t in zip(dashes.groups(), ["08:00", "14:00", "20:00"]) if flag == "1"]
    return {"code": code, "meaning": meaning, "times": times, "food": food}


def ingredients_for(name):
    """Resolve a typed medicine name to ingredient names."""
    text = " " + re.sub(r"\s+", " ", (name or "").lower()) + " "
    for brand in sorted(BRANDS, key=len, reverse=True):
        if re.search(r"(?<![a-z])" + re.escape(brand) + r"(?![a-z])", text):
            return list(BRANDS[brand]), True
    cleaned = re.sub(r"\b(tab(let)?s?|cap(sule)?s?|syp|syrup|inj(ection)?|drops?)\b\.?", " ", text)
    cleaned = re.sub(r"\d+(\.\d+)?\s*(mg|mcg|g|ml|iu|%)?\b", " ", cleaned)
    parts = [re.sub(r"\s+", " ", p).strip(" .-()") for p in re.split(r"\+|/|&|,| and ", cleaned)]
    known = set().union(*GROUPS.values()) | {s for row in INTERACTIONS for s in row[:2]} | {"paracetamol", "aspirin"}
    out = [p for p in parts if p]
    return out, bool(out) and all(p in known for p in out)


def _in_side(ingredient, side):
    return ingredient == side or ingredient in GROUPS.get(side, ())


def check_medicines(names):
    """Find repeated ingredients and known risky pairs across a medicine list."""
    resolved = [(n, *ingredients_for(n)) for n in names if n and n.strip()]
    duplicates, interactions, seen = [], [], {}
    for name, ingredients, _ in resolved:
        for ing in ingredients:
            seen.setdefault(ing, [])
            if name not in seen[ing]:
                seen[ing].append(name)
    duplicates = [{"ingredient": i, "medicines": m} for i, m in seen.items() if len(m) > 1]

    nsaids = sorted({n for n, ings, _ in resolved if any(i in GROUPS["nsaid"] for i in ings)})
    if len(nsaids) > 1:
        interactions.append({"a": nsaids[0], "b": nsaids[1], "severity": "major",
                             "effect": "Two anti-inflammatory painkillers together raise the risk of stomach bleeding and kidney injury.",
                             "source": _SRC_NHS})

    found = set()
    for (name_a, ings_a, _), (name_b, ings_b, _) in itertools.combinations(resolved, 2):
        for left, right, severity, effect, source in INTERACTIONS:
            for x, y in itertools.product(ings_a, ings_b):
                if (_in_side(x, left) and _in_side(y, right)) or (_in_side(y, left) and _in_side(x, right)):
                    key = (name_a, name_b, effect)
                    if key not in found:
                        found.add(key)
                        interactions.append({"a": name_a, "b": name_b, "severity": severity,
                                             "effect": effect, "source": source})
    interactions.sort(key=lambda i: i["severity"] != "major")
    return {
        "duplicates": duplicates,
        "interactions": interactions,
        "unrecognised": [n for n, _, ok in resolved if not ok],
    }


# US labels use different names for some ingredients.
US_NAMES = {"paracetamol": "acetaminophen", "salbutamol": "albuterol", "furosemide": "furosemide",
            "glibenclamide": "glyburide", "levothyroxine": "levothyroxine sodium"}
