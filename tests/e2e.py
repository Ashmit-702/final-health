"""Browser test of the real app with a fake AI model.

    pip install -r requirements-dev.txt
    python tests/e2e.py [screenshot-folder] [phone|tablet|desktop] [main|tours]     # uses installed Google Chrome

Name a size, and a part, to run it alone; separate runs can go at the same time.
"""
import json
import os
import sys
import tempfile
import threading

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from playwright.sync_api import expect, sync_playwright  # noqa: E402
from werkzeug.serving import make_server  # noqa: E402

import app as app_module  # noqa: E402
from dadi import knowledge, llm  # noqa: E402
from dadi.family import FamilyStore  # noqa: E402

SHOTS = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
ONLY = sys.argv[2] if len(sys.argv) > 2 else ""
PART = sys.argv[3] if len(sys.argv) > 3 else ""
assert PART in ("", "main", "tours"), "unknown part: " + PART
SIZES = [s for s in (("phone", (360, 780)), ("tablet", (820, 1100)), ("desktop", (1366, 850))) if ONLY in ("", s[0])]
assert SIZES, "unknown size: " + ONLY


def fake_complete(messages, **kwargs):
    text = json.dumps(messages)
    if "medicines" in text and kwargs.get("json_mode"):
        return json.dumps({"medicines": [{"name": "Glycomet", "strength": "500 mg", "frequency": "BD", "instructions": "PC"}]})
    if kwargs.get("json_mode"):
        return json.dumps({"values": [{"name": "Haemoglobin", "value": "10.2", "unit": "g/dL", "range": "12-15"},
                                      {"name": "TSH", "value": "6.5", "unit": "mIU/L", "range": ""}]})
    if kwargs.get("model") == llm.VISION_MODEL:
        return "Haemoglobin: 10.2 g/dL (12-15)\nTSH: 6.5 mIU/L"
    return "## In short\n- **Rest** and drink fluids.\n- <img src=x onerror=window.hacked=1>"


llm.complete = fake_complete
knowledge.medlineplus = lambda t: {"title": t.title(), "url": "https://medlineplus.gov/", "publisher": "MedlinePlus", "text": "ref"}
knowledge.openfda_label = lambda n: {"title": "label", "publisher": "openFDA", "url": "https://dailymed.nlm.nih.gov/",
                                     "sections": {"uses": "Pain relief."}}

application = app_module.create_app(FamilyStore(os.path.join(tempfile.mkdtemp(), "f.db")))
server = make_server("127.0.0.1", 0, application, threaded=True)
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = "http://127.0.0.1:%d" % server.server_port

PAGES = ["today", "medicines", "ask", "records", "wellness", "appointments", "family", "summary", "firstaid", "help", "settings", "more"]
problems = []


def watch(page, label):
    page.on("pageerror", lambda e: problems.append(f"{label} page error: {e}"))
    page.on("console", lambda m: m.type == "error" and problems.append(f"{label} console: {m.text}"))
    page.on("dialog", lambda d: d.accept())


def overflow(page):
    return page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


AUDIT = """() => {
  const out = [];
  // Paint the colour and read it back: works for every CSS colour format.
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const known = {};
  const rgb = c => known[c] ||= (() => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = c; pen.fillRect(0, 0, 1, 1);
    const d = pen.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; })();
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
    return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  // Solid background behind an element; gradients are judged by eye from the screenshots.
  const behind = el => { for (; el; el = el.parentElement) { const s = getComputedStyle(el);
      if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c && c[3] > .9) return c; }
    return rgb(getComputedStyle(document.body).backgroundColor); };
  const seen = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  for (const el of document.querySelectorAll('button, a[href], input, select, textarea, summary')) {
    if (!seen(el) || el.classList.contains('skip-link')) continue;
    const name = el.getAttribute('aria-label') || el.textContent.trim() || el.labels?.[0]?.innerText || el.getAttribute('placeholder');
    if (!name) out.push('control without a name: ' + el.outerHTML.slice(0, 80));
    const r = el.getBoundingClientRect();
    if (el.matches('button, .btn, select') && (r.height < 38 || r.width < 38)) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${el.outerHTML.slice(0, 80)}`);
  }
  for (const el of document.querySelectorAll('#view *, .nav *, .topbar *, dialog[open] *')) {
    if (!seen(el) || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const fg = rgb(getComputedStyle(el).color), bg = behind(el);
    if (!fg || !bg || el.closest('.nav [aria-current=page], .skip-link, option')) continue;
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const ratio = (a + .05) / (b + .05);
    if (ratio < 4.3) out.push(`low contrast ${ratio.toFixed(2)}: "${el.textContent.trim().slice(0, 40)}"`);
  }
  return [...new Set(out)];
}"""


def settle(page):
    """Wait until pictures are loaded and entrance animations are over."""
    page.mouse.move(0, 0)  # no hover effects in measurements
    page.wait_for_timeout(120)
    page.evaluate("""() => Promise.all([
      ...[...document.images].map(i => i.decode().catch(() => { throw new Error('broken picture: ' + i.src); })),
      ...document.getAnimations().filter(a => a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {})),
    ])""")


def audit(page, where):
    problems.extend(f"{where}: {issue}" for issue in page.evaluate(AUDIT))


def interactions(page, label):
    """The new home-screen and wellness controls really do something."""
    for theme in ("light", "dark"):
        page.goto(BASE + "/#/medicines")
        for action, file in (("sos", "sos"), ("med-add", "addmed")):
            page.click(f"[data-action={action}]")
            settle(page)
            audit(page, f"{label} {theme} dialog {file}")
            page.screenshot(path=os.path.join(SHOTS, f"{label}-{theme}-{file}.png"))
            page.click("[data-action=close-dialog]")
        page.click("[data-action=theme]")
    page.goto(BASE + "/#/today")
    before = page.locator("#dadi-speech").inner_text()
    page.click("[data-action=dadi-says]")
    expect(page.locator("#dadi-speech")).not_to_have_text(before)
    page.click("[data-action=quick-ask] >> nth=0")
    expect(page.locator(".msg.user").last).to_contain_text("tired")
    expect(page.locator("#chat .turn").last).to_contain_text("In short")
    page.goto(BASE + "/#/wellness")
    page.click(".glass >> nth=3")
    expect(page.locator(".glass.full")).to_have_count(4)
    page.emulate_media(reduced_motion="reduce")
    page.goto(BASE + "/#/today")
    assert page.evaluate("getComputedStyle(document.querySelector('.stalk')).animationName") == "none", label
    page.emulate_media(reduced_motion="no-preference")

    # Mood, plant, question and breathing.
    grown = page.locator(".ticks .done").count()
    page.click("[data-mood=low]")
    expect(page.locator(".mood")).to_contain_text("14416")
    expect(page.locator(".ticks .done")).to_have_count(grown + 1)
    page.click("[data-action=quiz] >> nth=0")
    expect(page.locator(".quiz")).to_contain_text("Source:")
    page.locator(".mood").scroll_into_view_if_needed()
    settle(page)
    audit(page, f"{label} mood")
    page.screenshot(path=os.path.join(SHOTS, f"{label}-corner.png"), full_page=True)
    page.click("[data-action=breathe]")
    page.click("[data-min='1']")
    expect(page.locator(".breath-word")).to_contain_text("Breathe in")
    expect(page.locator(".breath-word")).to_contain_text("Breathe out", timeout=9000)
    page.screenshot(path=os.path.join(SHOTS, f"{label}-breath.png"))
    page.click("[data-action=close-dialog]")


def tours(page, label):
    """Every tour step must point at something visible, uncovered by its own explanation."""
    for name in PAGES:
        page.goto(f"{BASE}/#/{name}")
        settle(page)
        if not page.locator("[data-action=tour]").count():
            continue
        page.click("[data-action=tour]")
        page.click("[data-action=tour-lang]")
        assert any("\u0900" <= c <= "\u097f" for c in page.locator(".tour-text").inner_text()), name
        page.click("[data-action=tour-lang]")
        n = 0
        while page.locator(".tour").count():
            n += 1
            settle(page)
            spot, box = page.locator(".tour-spot").bounding_box(), page.locator(".tour-box").bounding_box()
            top, bottom = max(spot["y"], box["y"]), min(spot["y"] + spot["height"], box["y"] + box["height"])
            if spot["height"] < 20 or (bottom - top) > spot["height"] * 0.35:
                problems.append(f"{label} tour {name} step {n}: target hidden (spot {spot}, box {box})")
            if box["y"] < 0 or box["y"] + box["height"] > page.viewport_size["height"]:
                problems.append(f"{label} tour {name} step {n}: explanation off screen")
            if n == 2 or name == "medicines":
                page.screenshot(path=os.path.join(SHOTS, f"{label}-tour-{name}-{n}.png"))
            page.click("[data-action=tour-next]")
        assert not page.locator(".layout").evaluate("e => e.inert"), "page left locked after the tour"
    page.goto(BASE + "/#/today")
    page.click("[data-action=tour]")
    page.keyboard.press("Escape")
    expect(page.locator(".tour")).to_have_count(0)


def journey(page):
    """Core flows, asserting on what the user would see."""
    page.goto(BASE + "/#/medicines")
    for name, times in (("Dolo 650", "00:01, 23:59"), ("Crocin", "23:59")):
        page.click("[data-action=med-add]")
        page.fill("#dialog [name=name]", name)
        page.fill("#dialog [name=times]", times)
        page.fill("#dialog [name=stock]", "8")
        page.click("#dialog form button")
    expect(page.locator("#med-warnings")).to_contain_text("Same ingredient twice")

    page.fill("[data-form=med-info] input", "Dolo 650")
    page.click("[data-form=med-info] button")
    page.click("#consent-yes")
    expect(page.locator("#med-info")).to_contain_text("official US drug label")

    page.set_input_files("[data-change=rx-file]", files=[{"name": "rx.pdf", "mimeType": "image/png", "buffer": b"\x89PNG0000"}])
    expect(page.locator("#rx-review")).to_contain_text("Twice a day, After food")
    page.click("[data-action=rx-add]")
    expect(page.locator("#dialog [name=times]")).to_have_value("08:00, 20:00")
    page.click("#dialog form button")
    expect(page.locator("#view")).to_contain_text("Glycomet")

    page.goto(BASE + "/#/today")
    expect(page.locator("#today-warnings")).to_contain_text("safety warning")
    before = page.locator(".stat b").first.inner_text()
    page.locator("[data-action=dose][data-status=taken]").first.click()
    expect(page.locator(".stat b").first).not_to_have_text(before)
    page.fill("[data-form=task] [name=text]", "Check BP")
    page.click("[data-form=task] button")
    expect(page.locator("#view")).to_contain_text("Check BP")
    page.locator("[data-action=water]").first.click()
    expect(page.locator(".stats")).to_contain_text("1/8")

    page.goto(BASE + "/#/records")
    page.locator(".skip-link").focus()
    page.keyboard.press("Enter")
    expect(page.locator("#view h1")).to_have_text("Health records")
    page.evaluate("localStorage.setItem('dadi_v2', JSON.stringify({...JSON.parse(localStorage.getItem('dadi_v2')), settings: {...JSON.parse(localStorage.getItem('dadi_v2')).settings, aiConsent: false}}))")
    page.goto(BASE + "/#/ask")
    page.reload()
    page.fill("#ask-input", "severe chest pain")
    page.click("[aria-label=Send]")
    expect(page.locator("#dialog")).to_contain_text("heart emergency")
    page.click("#consent-yes")
    expect(page.locator(".msg.user")).to_have_count(1)
    expect(page.locator(".sources")).to_have_count(1)
    page.click("[data-action=chat-clear]")
    page.fill("#ask-input", "I have chest pain and fever")
    page.click("[aria-label=Send]")
    expect(page.locator("#chat .emergency")).to_contain_text("heart emergency")
    expect(page.locator(".sources")).to_contain_text("MedlinePlus")
    assert page.evaluate("window.hacked") is None and page.locator(".msg img").count() == 0, "model output was run as HTML"
    page.reload()
    expect(page.locator(".msg.user")).to_contain_text("chest pain")

    page.goto(BASE + "/#/records")
    page.set_input_files("[data-change=report-file]", files=[{"name": "r.png", "mimeType": "image/png", "buffer": b"\x89PNG0000"}])
    expect(page.locator("#report-text")).to_have_value("Haemoglobin: 10.2 g/dL (12-15)\nTSH: 6.5 mIU/L")
    page.click("[data-form=report] button")
    expect(page.locator("#record-list")).to_contain_text("2 outside range")
    page.locator("#record-list details").first.evaluate("d => { d.open = true; d.scrollIntoView({behavior: 'instant', block: 'center'}); }")
    settle(page)
    audit(page, "open report")
    page.screenshot(path=os.path.join(SHOTS, f"report-{page.viewport_size['width']}.png"))
    page.fill("#record-search", "zzz")
    expect(page.locator("#record-list details").first).to_be_hidden()
    page.fill("#record-search", "tsh")
    expect(page.locator("#record-list details").first).to_be_visible()
    expect(page.locator("#ctx-field")).to_be_hidden()
    page.select_option("[data-form=vital] [name=type]", "sugar")
    page.fill("[data-form=vital] [name=v1]", "60")
    page.click("[data-form=vital] button")
    expect(page.locator("#dialog")).to_contain_text("Low sugar")
    page.click("[data-action=close-dialog]")

    page.goto(BASE + "/#/appointments")
    page.fill("[data-form=appt] [name=title]", "Dr. Sharma")
    page.fill("[data-form=appt] [name=date]", "2099-01-01")
    page.click("[data-form=appt] button")
    with page.expect_download() as dl:
        page.click("[data-action=ics-appts]")
    assert "BEGIN:VCALENDAR" in open(dl.value.path(), encoding="utf-8").read()

    page.goto(BASE + "/#/wellness")
    page.fill("[data-form=bmi] [name=height]", "160")
    page.fill("[data-form=bmi] [name=weight]", "61")
    page.click("[data-form=bmi] button")
    expect(page.locator("#bmi-out")).to_contain_text("Overweight")

    page.goto(BASE + "/#/settings")
    page.fill("[data-form=profile] [name=name]", "Kamla")
    page.click("[data-form=profile] button")
    page.select_option("[data-form=prefs] [name=theme]", "dark")
    page.click("[data-form=prefs] button")
    assert page.evaluate("document.documentElement.dataset.theme") == "dark"
    page.select_option("[data-form=prefs] [name=theme]", "light")
    page.click("[data-form=prefs] button")

    page.click("[data-action=sos]")
    expect(page.locator("#dialog")).to_contain_text("14416")
    page.click("[data-action=close-dialog]")


def family_flow(browser, page):
    page.goto(BASE + "/#/family")
    page.fill("[data-form=contact] [name=name]", "Ravi")
    page.fill("[data-form=contact] [name=phone]", "98765 43210")
    page.click("[data-form=contact] button")
    expect(page.locator("#view")).to_contain_text("Ravi")
    page.check("[data-form=share] [name=consent]")
    page.click("[data-form=share] button")
    expect(page.locator("#sync-status")).to_contain_text("Updated at")
    link = page.input_value("#family-link")

    other = browser.new_context().new_page()
    watch(other, "caregiver")
    other.goto(link)
    expect(other.locator("#care")).to_contain_text("Kamla")
    expect(other.locator("#care")).to_contain_text("Dolo 650")
    assert "98765" not in other.inner_text("#care"), "medical details shared without consent"
    settle(other)
    audit(other, "family view")
    other.screenshot(path=os.path.join(SHOTS, f"family-view-{page.viewport_size['width']}.png"))

    record = page.request.get(BASE + "/api/family/" + link.split("/")[-2]).json()
    assert "Dolo" not in record["blob"] and "Kamla" not in record["blob"], "server can read shared data"

    page.click("[data-action=family-stop]")
    expect(page.locator("[data-form=share]")).to_be_visible()
    seen = len(problems)
    other.reload()
    expect(other.locator("#care")).to_contain_text("Nothing is shared")
    del problems[seen:]  # the expected 404 is logged by the browser
    other.context.close()


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    for label, size in SIZES:
        context = browser.new_context(viewport={"width": size[0], "height": size[1]}, accept_downloads=True)
        page = context.new_page()
        watch(page, label)
        if PART != "main":
            tours(page, label)
        if PART == "tours":
            context.close()
            print(label, "tours ok")
            continue
        for name in PAGES:  # empty states
            page.goto(f"{BASE}/#/{name}")
            expect(page.locator("#view h1, #view h2").first).to_be_visible()
            if name in ("today", "ask", "medicines"):
                settle(page)
                page.screenshot(path=os.path.join(SHOTS, f"{label}-empty-{name}.png"))
        journey(page)
        family_flow(browser, page)
        for name in PAGES:  # with data
            page.goto(f"{BASE}/#/{name}")
            page.evaluate("document.getElementById('toasts').replaceChildren()")
            settle(page)
            audit(page, f"{label} {name}")
            if overflow(page) > 1:
                problems.append(f"{label} {name}: scrolls sideways by {overflow(page)}px")
            page.screenshot(path=os.path.join(SHOTS, f"{label}-{name}.png"), full_page=False)
        page.click("[data-action=theme]")
        assert page.evaluate("document.documentElement.dataset.theme") == "dark"
        for name in PAGES:
            page.goto(f"{BASE}/#/{name}")
            page.evaluate("document.getElementById('toasts').replaceChildren()")
            settle(page)
            audit(page, f"{label} dark {name}")
            if overflow(page) > 1:
                problems.append(f"{label} dark {name}: scrolls sideways")
            page.screenshot(path=os.path.join(SHOTS, f"{label}-dark-{name}.png"), full_page=False)
        page.click("[data-action=theme]")
        interactions(page, label)
        if label == "phone":
            page.evaluate("navigator.serviceWorker.ready")
            page.reload()
            seen = len(problems)
            context.set_offline(True)
            page.goto(BASE + "/#/firstaid")
            page.reload()
            expect(page.locator("#view")).to_contain_text("CPR")
            context.set_offline(False)
            del problems[seen:]
        context.close()
        print(label, "ok")
    browser.close()
server.shutdown()

print("screenshots:", SHOTS)
if problems:
    print("\n".join(problems))
    sys.exit(1)
print("ALL BROWSER CHECKS PASSED")
