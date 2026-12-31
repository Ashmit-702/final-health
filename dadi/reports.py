"""Lab report handling: extraction checks and deterministic flagging.

Numbers are never judged by the model. A value is compared with the range
printed on the report, or with a general adult range when none is printed.
"""
import re

# key: (display name, aliases, unit, low, high, plain explanation)
TESTS = {
    "hemoglobin": ("Haemoglobin", r"h(a)?emoglobin|\bhb\b|\bhgb\b", "g/dL", 12.0, 17.0,
                   "The protein in red blood cells that carries oxygen."),
    "fasting_glucose": ("Fasting blood sugar", r"fasting.*(sugar|glucose)|\bfbs\b|(sugar|glucose).*fasting", "mg/dL", 70, 99,
                        "Sugar in the blood after not eating overnight."),
    "pp_glucose": ("Blood sugar after food", r"post ?prandial|\bppbs\b|after (food|meal)|2 ?hr? ?pp", "mg/dL", None, 140,
                   "Sugar in the blood two hours after eating."),
    "hba1c": ("HbA1c", r"hba1c|a1c|glycated|glycosylated", "%", None, 5.6,
              "Your average blood sugar over about three months."),
    "tsh": ("TSH (thyroid)", r"\btsh\b|thyroid stimulating", "mIU/L", 0.4, 4.0,
            "The signal that tells the thyroid gland how hard to work."),
    "creatinine": ("Creatinine", r"creatinine", "mg/dL", 0.6, 1.3,
                   "A waste product the kidneys should clear."),
    "urea": ("Blood urea", r"\burea\b(?!.*nitrogen)", "mg/dL", 15, 40, "A waste product linked to kidney function and hydration."),
    "uric_acid": ("Uric acid", r"uric acid", "mg/dL", 2.5, 7.0, "High levels are linked to gout and kidney stones."),
    "total_cholesterol": ("Total cholesterol", r"total cholesterol|^cholesterol", "mg/dL", None, 200,
                          "All the cholesterol in your blood."),
    "ldl": ("LDL cholesterol", r"\bldl\b", "mg/dL", None, 100, "Often called bad cholesterol; it can clog blood vessels."),
    "hdl": ("HDL cholesterol", r"\bhdl\b", "mg/dL", 40, None, "Often called good cholesterol; higher is usually better."),
    "triglycerides": ("Triglycerides", r"triglyceride", "mg/dL", None, 150, "A type of fat in the blood."),
    "vitamin_d": ("Vitamin D", r"vitamin ?d|25[- ]?oh", "ng/mL", 30, 100, "Needed for strong bones and muscles."),
    "vitamin_b12": ("Vitamin B12", r"b ?-?12|cobalamin", "pg/mL", 200, 900, "Needed for nerves and healthy blood."),
    "platelets": ("Platelet count", r"platelet", "", 150000, 450000, "Cells that help blood to clot."),
    "wbc": ("White cell count", r"\bwbc\b|white (blood )?cell|total leu[ck]ocyte|\btlc\b", "", 4000, 11000,
            "Cells that fight infection."),
    "sodium": ("Sodium", r"sodium", "mmol/L", 135, 145, "A salt that balances body water."),
    "potassium": ("Potassium", r"potassium", "mmol/L", 3.5, 5.1, "A salt important for heart rhythm."),
    "sgpt": ("SGPT / ALT", r"sgpt|\balt\b|alanine", "U/L", None, 45, "A liver enzyme."),
    "sgot": ("SGOT / AST", r"sgot|\bast\b|aspartate", "U/L", None, 40, "An enzyme found in liver and muscle."),
    "bilirubin": ("Total bilirubin", r"^(?!.*direct).*bilirubin", "mg/dL", 0.2, 1.2,
                  "A yellow pigment processed by the liver."),
}

_NUMBER = r"\d[\d,]*(?:\.\d+)?"


def test_key(name):
    low = (name or "").lower()
    # Look-alike tests with different ranges must not borrow another test's range.
    if re.search(r"urine|urinary|ratio|\bmean\b|corpuscular|\bmchc?\b|non[- ]?hdl|distribution|volume|\bbun\b", low):
        return ""
    # Order matters: sugar variants before anything generic.
    for key in ["hba1c", "fasting_glucose", "pp_glucose"] + [k for k in TESTS]:
        if re.search(TESTS[key][1], low):
            return key
    return ""


def to_number(value):
    match = re.search(_NUMBER, str(value if value is not None else ""))
    return float(match.group().replace(",", "")) if match else None


def parse_range(text):
    """'13 - 17', '< 200', 'up to 40', '> 40' -> (low, high)."""
    text = str(text or "").replace("–", "-").replace("—", "-")
    both = re.search(r"(%s)\s*(?:-|to)\s*(%s)" % (_NUMBER, _NUMBER), text)
    if both:
        return to_number(both.group(1)), to_number(both.group(2))
    upper = re.search(r"(?:<|≤|up ?to|below|less than)\s*=?\s*(%s)" % _NUMBER, text, re.IGNORECASE)
    if upper:
        return None, to_number(upper.group(1))
    lower = re.search(r"(?:>|≥|above|more than|greater than)\s*=?\s*(%s)" % _NUMBER, text, re.IGNORECASE)
    if lower:
        return to_number(lower.group(1)), None
    return None, None


def parse_lines(text):
    """Offline extraction for simple 'Name: value unit (low-high)' lines."""
    rows = []
    pattern = re.compile(
        r"^\s*(?P<name>[A-Za-z][A-Za-z0-9 ()/.,'\-]*?)\s*[:=\t]\s*(?P<value>%s)\s*(?P<unit>[^\s()\[\]]*)\s*(?P<rest>.*)$" % _NUMBER)
    for line in (text or "").splitlines():
        match = pattern.match(line)
        if match:
            rest = match.group("rest").strip(" ()[]")
            rows.append({"name": match.group("name").strip(), "value": match.group("value"),
                         "unit": match.group("unit"), "range": rest if parse_range(rest) != (None, None) else ""})
    return rows


def verify_against_source(rows, source):
    """Drop model-extracted values that do not appear in the source text."""
    numbers = {float(n.replace(",", "")) for n in re.findall(_NUMBER, source or "")}
    kept = []
    for row in rows:
        value = to_number(row.get("value"))
        if value is None or value not in numbers:
            continue
        low, high = parse_range(row.get("range"))
        if any(v is not None and v not in numbers for v in (low, high)):
            row = dict(row, range="")
        kept.append(row)
    return kept


def _unit_matches(found, expected):
    norm = lambda u: re.sub(r"[\s.]", "", (u or "").lower()).replace("µ", "u").replace("gm", "g")
    found, expected = norm(found), norm(expected)
    if not found or not expected:
        return True
    same = [{"miu/l", "uiu/ml", "µiu/ml"}, {"mmol/l", "meq/l"}, {"u/l", "iu/l"}]
    return found == expected or any(found in s and expected in s for s in same)


def evaluate(rows):
    """Attach status, range and explanation to each extracted row."""
    results = []
    for row in rows[:60]:
        name = str(row.get("name") or "").strip()[:80]
        value = to_number(row.get("value"))
        if not name or value is None:
            continue
        unit = str(row.get("unit") or "").strip()[:20]
        key = test_key(name)
        info = TESTS.get(key)
        low, high = parse_range(row.get("range"))
        basis = "report" if (low is not None or high is not None) else ""
        if not basis and info and _unit_matches(unit, info[2]):
            # Counts given as "lakh" or "thousand" cannot be compared with absolute ranges.
            if not (key in ("platelets", "wbc") and value < 1000):
                low, high, basis = info[3], info[4], "general"
        if not basis:
            status = "unknown"
        elif low is not None and value < low:
            status = "low"
        elif high is not None and value > high:
            status = "high"
        else:
            status = "normal"
        results.append({
            "key": key or re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_"),
            "name": info[0] if info else name, "printed_name": name,
            "value": value, "unit": unit, "low": low, "high": high,
            "basis": basis, "status": status, "about": info[5] if info else "",
        })
    return results
