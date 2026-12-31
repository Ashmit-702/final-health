"""Rule-based safety checks. These never depend on the language model."""
import re

# Each rule: id, title, patterns (any match), what to do, numbers to call.
# Patterns cover English, romanised Hindi and Devanagari.
_RULES = [
    ("suicide", "You are not alone. Please talk to someone now.",
     [r"suicid", r"kill (myself|my self)", r"end(ing)? my life", r"want to die", r"don'?t want to live",
      r"self[- ]?harm", r"hurt myself", r"marna chaht[ai]", r"jeena nahi", r"khud ?kushi", r"aatmahatya",
      r"आत्महत्या", r"मरल चाहत", r"(जिए|जिये|जीए) के मन (नइखे|नईखे)", r"(jiye|jiy?e) ke man naikhe", r"maral chaaha?t", r"मरना चाहत", r"जीना नहीं"],
     "Call Tele-MANAS on 14416 (free, 24 hours). Stay near another person. If in immediate danger call 112.",
     ["14416", "112"]),
    ("cardiac", "Possible heart emergency",
     [r"chest (pain|pressure|tightness|heaviness)", r"pain in (my |the )?chest", r"heart attack",
      r"(seene|chhati|chati) (me|mein|main) (dard|bhari)", r"सीने में (दर्द|भारी)", r"(छाती|सीना) (में|मे) .{0,12}(दरद|पिरात)", r"(chhati|chati|seena) (me|mein) .{0,12}(darad|pirat)", r"छाती में (दर्द|भारी)"],
     "Call 112 or 108 now. Sit down and rest. Do not drive yourself.", ["112", "108"]),
    ("breathing", "Serious breathing difficulty",
     [r"(can'?t|cannot|unable to|difficulty|difficult to|trouble|hard to) (breath|breathe|breathing)",
      r"short(ness)? of breath", r"breathless", r"choking", r"lips? (are |is |turning )?blue",
      r"saa?ns (nahi|lene me|lene mein|phool|ruk)", r"सांस (नहीं|लेने में|फूल)", r"साँस (नहीं|लेने में|फूल)", r"(साँस|सांस) (नइखे|नईखे|लेवे में)", r"saa?ns (naikhe|leve me)"],
     "Call 112 or 108 now. Sit upright and loosen tight clothing.", ["112", "108"]),
    ("stroke", "Possible stroke: every minute matters",
     [r"face (is )?(droop|drooping)", r"slurr?(ed|ing) (speech|words)", r"(sudden )?(weakness|numbness) (on|of|in) (one side|my (left|right))",
      r"(?<!heat )(?<!sun )\bstroke\b(?! of luck)", r"paralys", r"lakwa", r"लकवा", r"मुँह टेढ़ा", r"मुंह टेढ़ा"],
     "Call 112 or 108 now. Note the time the symptoms started. Give nothing to eat or drink.", ["112", "108"]),
    ("unconscious", "Person not responding",
     [r"unconscious", r"not (waking|responding|breathing)", r"passed out", r"collapsed", r"\bbehosh", r"बेहोश"],
     "Call 112 or 108 now. If they are not breathing normally, start chest compressions.", ["112", "108"]),
    ("bleeding", "Serious bleeding",
     [r"(heavy|severe|lot of|uncontrolled) bleed", r"bleeding (heavily|a lot|won'?t stop|will not stop|not stopping)",
      r"(vomiting|coughing)( up)? blood", r"blood in (the )?(vomit|stool)", r"black stool",
      r"khoon (nahi ruk|bahut)", r"खून (नहीं रुक|बहुत)", r"खून की उल्टी", r"खून (नइखे रुकत|नईखे रुकत|बहुते)"],
     "Call 112 or 108. Press firmly on an outside wound with a clean cloth.", ["112", "108"]),
    ("poisoning", "Possible poisoning or overdose",
     [r"over ?dose", r"(swallowed|drank|ate) (poison|pesticide|acid|kerosene|phenyl)", r"(?<!food )\bpoisoning",
      r"took (too many|all (the|my)) (pills|tablets|medicines)", r"zeher", r"ज़हर", r"जहर"],
     "Call 112 or 108 now. Do not force vomiting. Take the bottle or strip with you.", ["112", "108"]),
    ("allergy", "Possible severe allergic reaction",
     [r"anaphyla", r"(throat|tongue|lips?|face) (is |are )?(swelling|swollen|closing)", r"swelling (of|in) (my )?(throat|tongue|face)"],
     "Call 112 or 108 now. Use an adrenaline pen if one has been prescribed.", ["112", "108"]),
    ("snakebite", "Snake bite",
     [r"snake ?bite", r"bitten by a snake", r"saa?np (ne )?kaa?t", r"साँप (ने )?काट", r"सांप (ने )?काट"],
     "Call 108 and go to a hospital with anti-venom. Keep still. Do not cut, suck or tie the bite.", ["108", "112"]),
    ("seizure", "Seizure or fit",
     [r"seizure", r"convulsion", r"having (a )?fits?\b", r"\bdaura\b", r"दौरा पड़", r"मिर्गी"],
     "Call 112 if it lasts over 5 minutes or is the first one. Turn them on their side. Put nothing in the mouth.", ["112", "108"]),
    ("low_sugar", "Possible very low blood sugar",
     [r"(sugar|glucose) (is |has )?(very |too )?low", r"low (blood )?sugar", r"hypoglyc", r"sugar (kam|gir)", r"शुगर (कम|गिर)"],
     "If awake and able to swallow, give glucose, sugar or juice now and recheck in 15 minutes. If drowsy or confused, call 112.", ["112", "108"]),
    ("infant_fever", "Fever in a baby needs a doctor today",
     [r"(baby|infant|newborn|\b\d{1,2} (month|week)s?[- ]old).{0,40}(fever|temperature)",
      r"(fever|temperature).{0,40}(baby|infant|newborn|\b\d{1,2} (month|week)s?[- ]old)"],
     "See a doctor today. For a baby under 3 months with fever, go to hospital now.", ["108", "112"]),
]

_COMPILED = [(i, t, [re.compile(p, re.IGNORECASE) for p in ps], a, c) for i, t, ps, a, c in _RULES]
_NEGATION = re.compile(r"\b(no|not having|without|never had|don'?t have|do not have)\s+(any\s+)?$", re.IGNORECASE)


def detect_emergency(text):
    """Return matched red-flag rules, most urgent first. Errs towards warning."""
    text = (text or "")[:4000].replace("’", "'")
    found = []
    for rule_id, title, patterns, action, call in _COMPILED:
        for pattern in patterns:
            hit = next((m for m in pattern.finditer(text)
                        if not _NEGATION.search(text[max(0, m.start() - 25):m.start()])), None)
            if hit:
                found.append({"id": rule_id, "title": title, "action": action, "call": call})
                break
    return found


_DOSE_ADVICE = re.compile(
    r"(?<!not )(?<!never )\b(you (can|should|may|could) (stop|start|skip|double|increase|reduce|decrease) "
    r"(taking |your |the |this )|(increase|double|reduce|decrease) (your|the) (dose|dosage))",
    re.IGNORECASE)

DOSE_WARNING = ("\n\n**Please note:** do not start, stop or change any prescription medicine "
                "without speaking to your doctor first.")


def guard_reply(reply):
    """Backstop for the prompt rule against dosage instructions."""
    for match in _DOSE_ADVICE.finditer(reply):
        before = reply[max(0, match.start() - 30):match.start()].lower()
        if not re.search(r"(do not|don't|never|without|whether)\b", before):
            return reply + DOSE_WARNING
    return reply
