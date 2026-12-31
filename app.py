"""Dadi Ki Dawai: Flask backend.

Health records live on the user's device. This server only processes what it
is sent, keeps nothing from AI requests and never logs request bodies.
"""
import base64
import binascii
import io
import logging
import os
import time
from collections import defaultdict, deque

from flask import Flask, jsonify, render_template, request, send_from_directory
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

from dadi import knowledge, llm, medicines, prompts, reports, safety
from dadi.family import MAX_BLOB, FamilyStore

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("dadi")

MAX_FILE_BYTES = 6 * 1024 * 1024
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}


class BadRequest(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise BadRequest("The request was not understood.")
    return data


def text_field(data, key, limit, required=True):
    value = data.get(key)
    value = value.strip() if isinstance(value, str) else ""
    if required and not value:
        raise BadRequest("Please type something first.")
    if len(value) > limit:
        raise BadRequest("That is too long. Please send a shorter piece.")
    return value


def decode_upload(data):
    """Return (bytes, mime) from a data URL, checking the real file type."""
    raw = data.get("file")
    if not isinstance(raw, str) or not raw.startswith("data:") or "," not in raw:
        raise BadRequest("Please choose a photo or PDF.")
    try:
        blob = base64.b64decode(raw.split(",", 1)[1], validate=True)
    except (binascii.Error, ValueError):
        raise BadRequest("That file could not be read.") from None
    if len(blob) > MAX_FILE_BYTES:
        raise BadRequest("That file is too large. Please use one under 6 MB.", 413)
    if blob.startswith(b"%PDF"):
        return blob, "application/pdf"
    if blob.startswith(b"\xff\xd8\xff"):
        return blob, "image/jpeg"
    if blob.startswith(b"\x89PNG"):
        return blob, "image/png"
    if blob[:4] == b"RIFF" and blob[8:12] == b"WEBP":
        return blob, "image/webp"
    raise BadRequest("Only JPG, PNG, WEBP photos and PDF files can be read.")


def pdf_text(blob):
    from pypdf import PdfReader
    try:
        pages = PdfReader(io.BytesIO(blob)).pages[:10]
        text = "\n".join(p.extract_text() or "" for p in pages).strip()
    except Exception:
        raise BadRequest("That PDF could not be opened. Is it password protected?") from None
    if not text:
        raise BadRequest("This PDF is a scanned picture. Please upload a photo or screenshot of the page instead.")
    return text[:12000]


def vision_messages(prompt, blob, mime):
    url = "data:%s;base64,%s" % (mime, base64.b64encode(blob).decode())
    return [{"role": "user", "content": [{"type": "text", "text": prompt},
                                         {"type": "image_url", "image_url": {"url": url}}]}]


def create_app(store=None):
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 9 * 1024 * 1024
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
    family = store or FamilyStore()
    hits = defaultdict(deque)

    def limit(bucket, per_minute):
        now = time.time()
        queue = hits[(bucket, request.remote_addr)]
        while queue and now - queue[0] > 60:
            queue.popleft()
        if len(queue) >= per_minute:
            raise BadRequest("Too many requests. Please wait a minute.", 429)
        queue.append(now)
        if len(hits) > 5000:
            hits.clear()

    @app.before_request
    def guard():
        if request.method in ("POST", "PUT", "DELETE"):
            origin = request.headers.get("Origin")
            if origin and origin.split("//", 1)[-1] != request.host:
                raise BadRequest("Request blocked.", 403)

    @app.after_request
    def headers(resp):
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["X-Frame-Options"] = "DENY"
        resp.headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=()"
        resp.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
            "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        if request.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.errorhandler(BadRequest)
    @app.errorhandler(llm.LLMError)
    def known_error(exc):
        return jsonify({"error": str(exc)}), exc.status

    @app.errorhandler(Exception)
    def unknown_error(exc):
        if isinstance(exc, HTTPException):
            message = "That file is too large." if exc.code == 413 else exc.description
            return jsonify({"error": message}), exc.code
        log.error("Unhandled %s on %s", type(exc).__name__, request.path)
        return jsonify({"error": "Something went wrong. Please try again."}), 500

    # ---------- pages ----------
    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/manifest.json")
    def manifest():
        return app.send_static_file("manifest.json")

    @app.get("/sw.js")
    def service_worker():
        resp = send_from_directory(app.static_folder, "sw.js")
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    @app.get("/healthz")
    def healthz():
        return jsonify({"ok": True, "ai": llm.available()})

    # ---------- assistant ----------
    @app.post("/api/safety-check")
    def safety_check():
        limit("safety", 60)
        return jsonify({"emergency": safety.detect_emergency(text_field(body(), "text", 4000))})

    @app.post("/api/chat")
    def chat():
        limit("ai", 20)
        data = body()
        message = text_field(data, "message", 2000)
        history = []
        for item in (data.get("history") if isinstance(data.get("history"), list) else [])[-10:]:
            if isinstance(item, dict) and item.get("role") in ("user", "assistant") and isinstance(item.get("content"), str):
                history.append({"role": item["role"], "content": item["content"][:2000]})
        profile = text_field(data, "profile", 600, required=False)

        recent = " ".join([h["content"] for h in history if h["role"] == "user"][-2:] + [message])
        topics = knowledge.find_topics(message) or knowledge.find_topics(recent)
        sources = [s for s in (knowledge.medlineplus(t) for t in topics) if s]

        system = prompts.chat_system(data.get("language"), sources, profile)
        emergency = safety.detect_emergency(message)
        try:
            reply = llm.complete([{"role": "system", "content": system}] + history +
                                 [{"role": "user", "content": message}])
        except llm.LLMError as exc:
            # The warning must reach the user even when the model cannot.
            return jsonify({"error": str(exc), "emergency": emergency}), exc.status
        return jsonify({
            "reply": safety.guard_reply(reply),
            "emergency": emergency,
            "sources": [{k: s[k] for k in ("title", "url", "publisher")} for s in sources],
        })

    # ---------- medicines ----------
    @app.post("/api/medicines/check")
    def medicines_check():
        limit("check", 60)
        names = body().get("medicines")
        if not isinstance(names, list):
            raise BadRequest("Send a list of medicines.")
        return jsonify(medicines.check_medicines([str(n)[:100] for n in names[:40]]))

    @app.post("/api/medicines/info")
    def medicine_info():
        limit("ai", 20)
        data = body()
        name = text_field(data, "name", 100)
        ingredients, _ = medicines.ingredients_for(name)
        labels = []
        for ingredient in ingredients[:3]:
            label = knowledge.openfda_label(medicines.US_NAMES.get(ingredient, ingredient))
            if label:
                labels.append((ingredient, label))

        reply, ai_error = "", ""
        try:
            if labels:
                text = "\n\n".join(
                    "INGREDIENT: %s\n%s" % (i, "\n".join("%s: %s" % kv for kv in l["sections"].items() if kv[1]))
                    for i, l in labels)
                reply = llm.complete([{"role": "system", "content": prompts.medicine_system(data.get("language"))},
                                      {"role": "user", "content": text}])
            else:
                reply = llm.complete([{"role": "system", "content": prompts.medicine_unverified_system(data.get("language"))},
                                      {"role": "user", "content": "Medicine name: " + name}], max_tokens=700)
            reply = safety.guard_reply(reply)
        except llm.LLMError as exc:
            if not labels:
                raise
            ai_error = str(exc)
        return jsonify({
            "name": name, "ingredients": ingredients, "reply": reply, "ai_error": ai_error,
            "grounded": bool(labels),
            "labels": [{"ingredient": i, **l} for i, l in labels],
        })

    # ---------- documents ----------
    @app.post("/api/documents/read")
    def read_document():
        """Turn a photo or PDF into text that the user checks before analysis."""
        limit("upload", 10)
        blob, mime = decode_upload(body())
        if mime == "application/pdf":
            return jsonify({"text": pdf_text(blob), "method": "pdf"})
        text = llm.complete(vision_messages(prompts.READ_IMAGE, blob, mime), model=llm.VISION_MODEL,
                            max_tokens=2000, temperature=0)
        return jsonify({"text": text[:12000], "method": "photo"})

    @app.post("/api/prescription/read")
    def read_prescription():
        limit("upload", 10)
        data = body()
        if data.get("file"):
            blob, mime = decode_upload(data)
            if mime == "application/pdf":
                messages, model = [{"role": "user", "content": prompts.READ_PRESCRIPTION + "\n\n" + pdf_text(blob)}], None
            else:
                messages, model = vision_messages(prompts.READ_PRESCRIPTION, blob, mime), llm.VISION_MODEL
        else:
            text = text_field(data, "text", 6000)
            messages, model = [{"role": "user", "content": prompts.READ_PRESCRIPTION + "\n\n" + text}], None
        parsed = llm.parse_json(llm.complete(messages, model=model, max_tokens=2000, temperature=0, json_mode=True))

        found = []
        for item in (parsed.get("medicines") or [])[:20]:
            if not isinstance(item, dict):
                continue
            clean = {k: str(item.get(k) or "")[:150] for k in ("name", "strength", "frequency", "instructions", "duration")}
            clean["decoded"] = medicines.decode_frequency(clean["frequency"] + " " + clean["instructions"])
            clean["unclear"] = bool(item.get("unclear")) or "[unclear]" in " ".join(
                v for v in clean.values() if isinstance(v, str)).lower()
            if clean["name"]:
                found.append(clean)
        return jsonify({"medicines": found})

    @app.post("/api/reports/analyse")
    def analyse_report():
        limit("ai", 20)
        data = body()
        source = text_field(data, "text", 12000)
        rows, date, method = [], "", "ai"
        try:
            parsed = llm.parse_json(llm.complete(
                [{"role": "system", "content": prompts.EXTRACT_VALUES}, {"role": "user", "content": source}],
                max_tokens=3000, temperature=0, json_mode=True))
            candidates = [r for r in (parsed.get("values") or []) if isinstance(r, dict)]
            rows = reports.verify_against_source(candidates, source)
            date = str(parsed.get("date") or "")[:10]
        except llm.LLMError:
            method = "basic"
        if not rows:
            rows, method = reports.parse_lines(source), "basic"
        values = reports.evaluate(rows)
        if not values:
            raise BadRequest("No test values were found. Type one per line, like: Haemoglobin: 10.2 g/dL (12-15)", 422)

        summary = ""
        lines = "\n".join("%s: %s %s (%s)" % (v["name"], v["value"], v["unit"], v["status"]) for v in values)
        try:
            summary = safety.guard_reply(llm.complete(
                [{"role": "system", "content": prompts.report_summary_system(data.get("language"))},
                 {"role": "user", "content": lines}], max_tokens=900))
        except llm.LLMError:
            pass
        return jsonify({"values": values, "date": date, "summary": summary, "method": method})

    # ---------- family sharing (encrypted on the device) ----------
    def share_args(share_id):
        if not family.valid_id(share_id):
            raise BadRequest("That sharing link is not valid.", 404)

    @app.put("/api/family/<share_id>")
    def family_put(share_id):
        limit("family-write", 60)
        share_args(share_id)
        data = body()
        token = text_field(data, "token", 200)
        blob = text_field(data, "blob", MAX_BLOB)
        if len(token) < 20:
            raise BadRequest("That sharing link is not valid.")
        if not family.put(share_id, token, blob):
            raise BadRequest("Not allowed.", 403)
        return jsonify({"ok": True})

    @app.get("/api/family/<share_id>")
    def family_get(share_id):
        limit("family-read", 60)
        share_args(share_id)
        record = family.get(share_id)
        if not record:
            raise BadRequest("Nothing is shared at this link right now.", 404)
        return jsonify(record)

    @app.delete("/api/family/<share_id>")
    def family_delete(share_id):
        limit("family-write", 60)
        share_args(share_id)
        family.delete(share_id, text_field(body(), "token", 200))
        return jsonify({"ok": True})

    return app


app = create_app()

if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", 5000)), debug=False)
