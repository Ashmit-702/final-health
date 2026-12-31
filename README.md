# Dadi Ki Dawai

A daily health companion for elderly people in India and their families.

- **Today:** medicines due, checklist, appointments, mood check-in, a tulsi plant that grows with self-care, and a daily true-or-not question with its source.
- **Gudiya's help:** a step-by-step tour of each page in English or Hindi, with read aloud.
- **Free help:** official services for older people (Elderline, Ayushman Vay Vandana, eSanjeevani, Jan Aushadhi, Tele-MANAS).
- **Medicines:** schedule, history, refill warning, repeated-ingredient and interaction warnings, prescription reading, calendar alarms.
- **Ask Dadi:** text and voice in 12 languages, including Bhojpuri, with sources where available and rule-based emergency warnings.
- **Records:** lab report explanation and comparison, vital readings, search.
- **Family care:** emergency contacts and end-to-end encrypted read-only sharing.
- **Also:** wellness log, guided breathing, doctor visit summary, offline first aid.

Dadi Ki Dawai is not a doctor or a medical device. It does not diagnose or prescribe.

## Run locally

    pip install -r requirements.txt
    set GROQ_API_KEY=your-key        (PowerShell: $env:GROQ_API_KEY="your-key")
    python app.py                    then open http://localhost:5000

## Test

    pip install -r requirements-dev.txt
    python -m pytest tests
    node --test tests/logic.test.mjs
    python tests/e2e.py              (needs Google Chrome)

The tests use a fake AI model, so they need no key.

## Layout

    app.py            routes
    dadi/             model client, safety rules, retrieval, medicines, reports, family store
    static/js/        screens and on-device storage
    tests/

## Limits

- Data is stored in one browser. Use Settings > Download backup.
- In-app reminders need the app open; use calendar alarms otherwise.
- Family view is read only, and its alerts need the page open.
- The interaction list, brand list, lab ranges, emergency phrases and first-aid text
  have **not been reviewed by a clinician**. Get that review before real-world use.
- Menus are in English; Dadi's answers can be in other languages.
