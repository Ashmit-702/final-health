"""Backend tests. The language model and public APIs are faked: no network."""
import base64
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app as app_module  # noqa: E402
from dadi import knowledge, llm, medicines, reports, safety  # noqa: E402
from dadi.family import FamilyStore  # noqa: E402


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(knowledge, "medlineplus", lambda topic: {
        "title": topic.title(), "url": "https://medlineplus.gov/x.html", "publisher": "MedlinePlus", "text": "ref"})
    monkeypatch.setattr(knowledge, "openfda_label", lambda name: None)
    application = app_module.create_app(FamilyStore(str(tmp_path / "f.db")))
    return application.test_client()


def fake_llm(monkeypatch, reply):
    calls = []

    def complete(messages, **kwargs):
        calls.append(messages)
        if isinstance(reply, Exception):
            raise reply
        return reply(messages, **kwargs) if callable(reply) else reply

    monkeypatch.setattr(llm, "complete", complete)
    return calls


@pytest.mark.parametrize("text,rule", [
    ("I have chest pain and sweating", "cardiac"),
    ("seene mein dard ho raha hai", "cardiac"),
    ("सीने में दर्द है", "cardiac"),
    ("papa can't breathe properly", "breathing"),
    ("her face is drooping and speech odd, is it a stroke", "stroke"),
    ("I want to die", "suicide"),
    ("saanp ne kaata", "snakebite"),
    ("my 2 month old baby has fever", "infant_fever"),
    ("he took too many tablets", "poisoning"),
])
def test_red_flags_detected(text, rule):
    assert rule in [e["id"] for e in safety.detect_emergency(text)]


@pytest.mark.parametrize("text", ["I have a mild cold", "no chest pain, just a cough", "what is a healthy breakfast"])
def test_ordinary_messages_not_flagged(text):
    assert safety.detect_emergency(text) == []


def test_dose_advice_gets_a_warning_but_refusals_do_not():
    assert safety.DOSE_WARNING in safety.guard_reply("You can stop taking your BP tablet.")
    assert safety.DOSE_WARNING in safety.guard_reply("Increase the dose to two.")
    assert safety.DOSE_WARNING not in safety.guard_reply("Do not increase your dose without asking.")


@pytest.mark.parametrize("text,code,food,times", [
    ("BD AC", "BD", "Before food", 2), ("1-0-1 after food", "BD", "After food", 2), ("TDS", "TDS", "", 3),
    ("OD", "OD", "", 1), ("HS", "HS", "", 1), ("SOS", "SOS", "", 0), ("0-0-1", "HS", "", 1), ("as directed", "", "", 0),
])
def test_prescription_shorthand(text, code, food, times):
    result = medicines.decode_frequency(text)
    assert (result["code"], result["food"], len(result["times"])) == (code, food, times)


def test_same_ingredient_under_two_brands():
    result = medicines.check_medicines(["Dolo 650", "Crocin Advance"])
    assert result["duplicates"][0]["ingredient"] == "paracetamol"


@pytest.mark.parametrize("pair", [["Acitrom 2", "Combiflam"], ["Sildenafil 50 mg", "Sorbitrate"],
                                  ["Telma 40", "Aldactone"], ["Thyronorm 50", "Shelcal 500"], ["Brufen", "Voveran"]])
def test_known_interactions(pair):
    assert medicines.check_medicines(pair)["interactions"]


def test_unknown_medicine_is_reported_not_passed_as_safe():
    result = medicines.check_medicines(["Zzyzx 10", "Dolo"])
    assert result["unrecognised"] == ["Zzyzx 10"]


def test_report_flagging_prefers_printed_range():
    rows = reports.parse_lines("Haemoglobin: 10.2 g/dL (12-15)\nHbA1c: 7.1 %\nTSH: 2.0 mIU/L\nPlatelet count: 2.5 lakh")
    result = {v["key"]: v for v in reports.evaluate(rows)}
    assert (result["hemoglobin"]["status"], result["hemoglobin"]["basis"]) == ("low", "report")
    assert (result["hba1c"]["status"], result["hba1c"]["basis"]) == ("high", "general")
    assert result["tsh"]["status"] == "normal"
    assert result["platelets"]["status"] == "unknown"  # unit cannot be compared safely


def test_different_unit_is_not_judged():
    assert reports.evaluate([{"name": "Fasting glucose", "value": "5.4", "unit": "mmol/L"}])[0]["status"] == "unknown"


def test_invented_values_and_ranges_are_dropped():
    rows = [{"name": "TSH", "value": "6.5", "range": "0.4-4.0"}, {"name": "LDL", "value": "190"}]
    kept = reports.verify_against_source(rows, "TSH 6.5 mIU/L")
    assert [r["name"] for r in kept] == ["TSH"] and kept[0]["range"] == ""


def test_chat_returns_sources_and_keeps_history_bounded(client, monkeypatch):
    calls = fake_llm(monkeypatch, "Drink fluids.")
    r = client.post("/api/chat", json={"message": "I have fever", "history": [{"role": "system", "content": "x"}] +
                                       [{"role": "user", "content": "hi"}] * 30, "language": "hi"})
    assert r.json["reply"] == "Drink fluids." and r.json["sources"][0]["title"] == "Fever"
    assert len(calls[0]) <= 12 and [m["role"] for m in calls[0]].count("system") == 1
    assert "Hindi" in calls[0][0]["content"]


def test_emergency_warning_survives_model_failure(client, monkeypatch):
    fake_llm(monkeypatch, llm.LLMError("busy", 429))
    r = client.post("/api/chat", json={"message": "severe chest pain"})
    assert r.status_code == 429 and r.json["emergency"][0]["id"] == "cardiac"


def test_missing_key_gives_clear_message(client, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    r = client.post("/api/chat", json={"message": "hello"})
    assert r.status_code == 503 and "GROQ_API_KEY" in r.json["error"]


def test_unexpected_errors_do_not_leak(client, monkeypatch):
    fake_llm(monkeypatch, RuntimeError("secret-internal-detail"))
    r = client.post("/api/chat", json={"message": "hello"})
    assert r.status_code == 500 and "secret" not in r.get_data(as_text=True)


def test_report_analysis_works_without_ai(client, monkeypatch):
    fake_llm(monkeypatch, llm.LLMError("no key", 503))
    r = client.post("/api/reports/analyse", json={"text": "TSH: 6.5 mIU/L"})
    assert r.json["method"] == "basic" and r.json["values"][0]["status"] == "high"


def test_report_analysis_rejects_hallucinated_rows(client, monkeypatch):
    extraction = json.dumps({"values": [{"name": "TSH", "value": "6.5"}, {"name": "HbA1c", "value": "9.9"}]})
    fake_llm(monkeypatch, lambda messages, **kw: extraction if kw.get("json_mode") else "summary")
    r = client.post("/api/reports/analyse", json={"text": "TSH 6.5"})
    assert [v["key"] for v in r.json["values"]] == ["tsh"]


def test_prescription_is_decoded_and_unclear_lines_marked(client, monkeypatch):
    fake_llm(monkeypatch, json.dumps({"medicines": [
        {"name": "Glycomet", "strength": "500", "frequency": "BD", "instructions": "PC"},
        {"name": "[unclear]", "frequency": "OD"}]}))
    meds = client.post("/api/prescription/read", json={"text": "Rx"}).json["medicines"]
    assert meds[0]["decoded"]["meaning"] == "Twice a day" and meds[0]["decoded"]["food"] == "After food"
    assert meds[1]["unclear"] is True


def test_uploads_are_checked_by_content(client, monkeypatch):
    fake_llm(monkeypatch, "TSH: 6.5")
    fake = "data:image/jpeg;base64," + base64.b64encode(b"<html>").decode()
    assert client.post("/api/documents/read", json={"file": fake}).status_code == 400
    png = "data:image/png;base64," + base64.b64encode(b"\x89PNG0000").decode()
    assert client.post("/api/documents/read", json={"file": png}).json["text"] == "TSH: 6.5"


def test_medicine_info_without_label_is_marked_unverified(client, monkeypatch):
    fake_llm(monkeypatch, "Basic info")
    r = client.post("/api/medicines/info", json={"name": "Dolo 650"})
    assert r.json["grounded"] is False and r.json["ingredients"] == ["paracetamol"]


def test_family_blob_is_protected_by_token(client):
    share = "a" * 24
    good, bad = "t" * 32, "u" * 32
    assert client.put("/api/family/" + share, json={"token": good, "blob": "iv.cipher"}).status_code == 200
    assert client.put("/api/family/" + share, json={"token": bad, "blob": "evil"}).status_code == 403
    assert client.get("/api/family/" + share).json["blob"] == "iv.cipher"
    client.delete("/api/family/" + share, json={"token": bad})
    assert client.get("/api/family/" + share).status_code == 200
    client.delete("/api/family/" + share, json={"token": good})
    assert client.get("/api/family/" + share).status_code == 404


def test_security_headers_origin_check_and_rate_limit(client, monkeypatch):
    page = client.get("/")
    assert "script-src 'self'" in page.headers["Content-Security-Policy"]
    assert client.post("/api/safety-check", json={"text": "x"}, headers={"Origin": "https://evil.example"}).status_code == 403
    fake_llm(monkeypatch, "ok")
    codes = [client.post("/api/chat", json={"message": "hi"}).status_code for _ in range(21)]
    assert codes[-1] == 429


def test_page_has_no_inline_scripts_and_assets_exist(client):
    html = client.get("/").get_data(as_text=True)
    assert "onclick=" not in html
    for path in ("/static/js/app.js", "/static/css/app.css", "/sw.js", "/manifest.json", "/static/icons/icon-512.png"):
        assert client.get(path).status_code == 200


@pytest.mark.parametrize("name", ["Mean Corpuscular Hemoglobin", "MCHC", "Urine creatinine", "Cholesterol/HDL ratio",
                                  "Non-HDL cholesterol", "Blood Urea Nitrogen", "Direct Bilirubin", "Mean platelet volume"])
def test_lookalike_tests_do_not_borrow_ranges(name):
    assert reports.evaluate([{"name": name, "value": "5"}])[0]["status"] == "unknown"


@pytest.mark.parametrize("text", ["I think I have heat stroke", "symptoms of food poisoning"])
def test_lookalike_phrases_do_not_raise_the_wrong_alarm(text):
    ids = [e["id"] for e in safety.detect_emergency(text)]
    assert "stroke" not in ids and "poisoning" not in ids


@pytest.mark.parametrize("language", ["auto", None])
def test_reply_language_follows_the_latest_message_by_default(client, monkeypatch, language):
    calls = fake_llm(monkeypatch, "ok")
    client.post("/api/chat", json={"message": "mujhe bukhar hai", "language": language})
    assert "LATEST message" in calls[0][0]["content"]


@pytest.mark.parametrize("text,rule", [
    ("हमार छाती में बहुत दरद होता", "cardiac"),
    ("बाबूजी के साँस नइखे आवत", "breathing"),
    ("अब जिए के मन नइखे", "suicide"),
    ("hamra chhati me darad ba", "cardiac"),
])
def test_bhojpuri_red_flags(text, rule):
    assert rule in [e["id"] for e in safety.detect_emergency(text)]


def test_bhojpuri_can_be_chosen(client, monkeypatch):
    calls = fake_llm(monkeypatch, "ok")
    client.post("/api/chat", json={"message": "नमस्ते", "language": "bho"})
    assert "Reply in Bhojpuri" in calls[0][0]["content"]
