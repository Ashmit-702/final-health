"""Retrieval from trusted public sources.

Only generic topic or drug names leave the server: never the user's message.
"""
import html
import json
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

TIMEOUT = 6
_TTL = 24 * 3600
_cache = {}

# MedlinePlus topic -> words (English and romanised/Devanagari Hindi) that suggest it.
TOPICS = {
    "diabetes": r"diabet|blood sugar|sugar (level|ki)|hba1c|मधुमेह|शुगर",
    "high blood pressure": r"blood pressure|hypertension|\bbp\b|रक्तचाप",
    "low blood pressure": r"low (bp|blood pressure)|hypotension",
    "heart attack": r"heart attack|chest pain|angina",
    "stroke": r"\bstroke\b|lakwa|लकवा",
    "asthma": r"asthma|wheez|दमा",
    "copd": r"copd|chronic bronchitis",
    "common cold": r"\bcold\b|runny nose|sardi|जुकाम|सर्दी",
    "cough": r"cough|khaa?nsi|खांसी|खाँसी",
    "fever": r"fever|bukhaa?r|बुखार",
    "dengue": r"dengue|डेंगू",
    "malaria": r"malaria|मलेरिया",
    "typhoid fever": r"typhoid|टाइफाइड",
    "tuberculosis": r"tuberculosis|\btb\b",
    "headache": r"head ?ache|migraine|sar ?dard|सिर ?दर्द",
    "back pain": r"back ?(pain|ache)|kamar (me|mein)? ?dard|कमर",
    "arthritis": r"arthritis|joint pain|knee pain|ghutn|घुटन|जोड़",
    "osteoporosis": r"osteoporosis|weak bones",
    "thyroid diseases": r"thyroid|थायराइड",
    "anemia": r"an(a)?emia|h(a)?emoglobin|खून की कमी",
    "kidney diseases": r"kidney|creatinine|urea|गुर्द|किडनी",
    "kidney stones": r"kidney stone|पथरी",
    "liver diseases": r"liver|bilirubin|sgpt|sgot|jaundice|पीलिया",
    "cholesterol": r"cholesterol|\bldl\b|\bhdl\b|triglyceride",
    "indigestion": r"indigestion|acidity|heart ?burn|\bgas\b|एसिडिटी",
    "constipation": r"constipation|kabz|कब्ज",
    "diarrhea": r"diarrh|loose motion|dast\b|दस्त",
    "dehydration": r"dehydrat",
    "urinary tract infections": r"urine infection|\buti\b|burning urin",
    "insomnia": r"insomnia|cannot sleep|can'?t sleep|neend|नींद",
    "anxiety": r"anxiety|panic|ghabrahat|घबराहट",
    "depression": r"depress|udaas|उदास",
    "dementia": r"dementia|memory loss|forgetful",
    "cataract": r"cataract|motiyabind|मोतियाबिंद",
    "polycystic ovary syndrome": r"pcos|pcod",
    "menopause": r"menopause",
    "pregnancy": r"pregnan|गर्भ",
    "skin conditions": r"rash|eczema|acne|itch|खुजली",
    "allergy": r"allerg",
    "vitamin d deficiency": r"vitamin d\b",
    "vitamin b12": r"b ?12",
    "falls": r"\bfall(s|en)?\b.*(old|elder)|elderly.*\bfall",
    "heat illness": r"heat ?stroke|heat exhaustion|loo lag",
}
_TOPIC_RE = [(t, re.compile(p, re.IGNORECASE)) for t, p in TOPICS.items()]


def find_topics(text, limit=2):
    return [t for t, p in _TOPIC_RE if p.search(text or "")][:limit]


def _fetch(url):
    hit = _cache.get(url)
    if hit and time.time() - hit[0] < _TTL:
        return hit[1]
    req = urllib.request.Request(url, headers={"User-Agent": "health-info-app/2.0"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        body = resp.read(2_000_000)
    if len(_cache) > 300:
        _cache.clear()
    _cache[url] = (time.time(), body)
    return body


def _plain(markup):
    text = html.unescape(re.sub(r"<[^>]+>", " ", html.unescape(markup or "")))
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", text)).strip()


def medlineplus(topic, chars=1400):
    query = urllib.parse.urlencode({"db": "healthTopics", "term": topic, "retmax": 10})
    try:
        root = ET.fromstring(_fetch("https://wsearch.nlm.nih.gov/ws/query?" + query))
        docs = root.findall(".//document")
        if not docs:
            return None
        parsed = [(d, {c.get("name"): "".join(c.itertext()) for c in d.findall("content")}) for d in docs]
        # Prefer the page named exactly after the topic over the search engine's first guess.
        doc, fields = next((p for p in parsed if _plain(p[1].get("title")).lower() == topic.lower()), parsed[0])
        return {"title": _plain(fields.get("title")), "url": doc.get("url"),
                "publisher": "MedlinePlus (US National Library of Medicine)",
                "text": _plain(fields.get("FullSummary"))[:chars]}
    except Exception:  # retrieval is best-effort
        return None


def openfda_label(generic):
    """Selected sections of a US drug label, or None."""
    name = re.sub(r"[^a-z0-9 \-]", "", (generic or "").lower()).strip()
    if not name:
        return None
    query = urllib.parse.urlencode({"search": 'openfda.generic_name.exact:"%s"' % name.upper(), "limit": 1})
    try:
        try:
            body = _fetch("https://api.fda.gov/drug/label.json?" + query)
        except Exception:
            query = urllib.parse.urlencode({"search": 'openfda.generic_name:"%s"' % name, "limit": 1})
            body = _fetch("https://api.fda.gov/drug/label.json?" + query)
        label = json.loads(body)["results"][0]
    except Exception:
        return None

    def section(*keys, chars=900):
        for key in keys:
            if label.get(key):
                return " ".join(label[key])[:chars]
        return ""

    set_id = label.get("set_id", "")
    return {
        "title": "US drug label: " + ", ".join(label.get("openfda", {}).get("generic_name", [name])[:1]).title(),
        "publisher": "openFDA / DailyMed (US label; Indian brands may differ)",
        "url": "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=" + urllib.parse.quote(set_id),
        "sections": {
            "uses": section("indications_and_usage", "purpose"),
            "warnings": section("boxed_warning", "warnings_and_cautions", "warnings"),
            "side_effects": section("adverse_reactions", "stop_use"),
            "interactions": section("drug_interactions", "ask_doctor_or_pharmacist"),
            "do_not_use": section("contraindications", "do_not_use"),
        },
    }
