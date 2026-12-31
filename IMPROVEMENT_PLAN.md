# Dadi Ki Dawai: audit and plan (31 Dec 2026)

## Audit

### Broken today
| Problem | Effect |
|---|---|
| `llama-3.3-70b-versatile` retired by Groq (16 Aug 2026) | Chat and every AI tool fail on free/developer keys |
| `llama-4-scout` retired (17 Jul 2026) | Image reading fails |
| PDF reading imports PyMuPDF, which is not in requirements | PDF upload never worked on the server |
| Chat history kept in a cookie (4 KB limit) | Context silently lost after a few long replies |
| Dark-mode button has no dark styles | Does nothing |
| Manifest has no icons | App cannot be installed |
| 1800-599-0019 labelled "NIMHANS" (it is KIRAN) | Wrong information on the emergency screen |

### Unsafe or misleading
- Triage shows invented disease percentages and a 1-10 urgency score.
- "Health score" is a number the model makes up.
- System prompt demands "top 3 likely causes" and home remedies, with no sources.
- Emergency detection depends entirely on the model.
- First-aid steps are generated fresh each time and need a network.
- BMI uses non-Indian cut-offs and calls class III obesity "a medical emergency".

### Security
Default `SECRET_KEY`; raw exception text sent to users; no rate or upload limits;
unescaped values injected into HTML; chat HTML replayed from storage.

## Decisions
- **Remove:** disease-percentage triage, AI health score, calorie estimate, body map and topic lists, AI-written first aid.
- **Replace:** symptom triage becomes a rule-based red-flag check plus guidance; first aid becomes fixed offline text.
- **Keep and improve:** chat, voice, medicine info, lab reading, BMI, reminders, hospitals, emergency numbers, PWA, Groq.
- **Data lives on the device.** No accounts and no health database on the server. Family sharing is opt-in and end-to-end encrypted.

## Priorities
1. **P0** Working models, emergency rules, safe prompts, error handling, security.
2. **P1** Today dashboard, medicines (schedule, history, refill, duplicates, interactions, prescription reading), records, assistant.
3. **P2** Wellness, family care, doctor summary, calendar alarms, accessibility settings.
4. **P3** Tests, browser checks at phone/tablet/desktop, deployment notes.

## Differentiators
1. Prescription decoder (OD / BD / TDS / SOS / before food) with confirm-before-adding.
2. Same-ingredient detector for Indian brand names (Dolo + Crocin).
3. Alarms that ring with the app closed, through calendar export.
4. One-page doctor visit summary.
5. Encrypted family view with "not marked as taken" alerts.
6. Refill warning from remaining tablets.
7. Offline emergency screen and first aid.
