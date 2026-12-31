// Gudiya and Dadi: a friendly explainer on every page and a step-by-step tour
// that points at the real buttons.
import { state } from './store.js';
import { actions, $, esc, icon, speak } from './ui.js';

// page: { say, steps: [selector, who, English, Hindi] }
const GUIDE = {
  today: { steps: [
    ['.ask-bar', 'dadi', 'Not feeling well, or have a question? Tap here and tell me, by typing or by speaking.', 'तबीयत ठीक नहीं है या कुछ पूछना है? यहाँ दबाओ और मुझे बताओ, लिखकर या बोलकर।'],
    ['.stats', 'gudiya', 'These circles fill up during the day: medicines, water and walking.', 'ये गोले दिन भर में भरते हैं: दवाई, पानी और टहलना।'],
    ['.mood', 'dadi', 'Tell me how your heart feels today. It stays on this phone.', 'आज मन कैसा है, मुझे बताओ। यह बात इसी फ़ोन में रहती है।'],
    ['.garden', 'gudiya', 'This is our tulsi plant! It grows when you take care of yourself.', 'यह हमारी तुलसी है! जब आप अपना ख्याल रखते हैं, यह बढ़ती है।'],
    ['[data-action=sos]', 'dadi', 'In an emergency press this red button. Ambulance and family numbers are inside.', 'आपातकाल में यह लाल बटन दबाओ। एम्बुलेंस और परिवार के नंबर अंदर हैं।'],
    ['.nav', 'gudiya', 'Use this menu to go anywhere. I am on every page if you need help!', 'इस मेनू से कहीं भी जा सकते हैं। मदद चाहिए तो मैं हर पेज पर हूँ!'],
  ] },
  medicines: { say: 'Add your medicines here and we will remind you while the app is open.', steps: [
    ['[data-action=med-add]', 'gudiya', 'Tap here to add a medicine. Copy the name and times from your doctor’s paper.', 'दवाई जोड़ने के लिए यहाँ दबाएँ। नाम और समय डॉक्टर के पर्चे से देखकर लिखें।'],
    ['.drop', 'gudiya', 'Or take a photo of the prescription. Check every line before you add it.', 'या पर्चे की फ़ोटो लें। जोड़ने से पहले हर लाइन जाँच लें।'],
    ['[data-form=med-info]', 'dadi', 'Want to know what a medicine is for? Write its name here.', 'दवाई किस काम की है, जानना है? उसका नाम यहाँ लिखो।'],
  ] },
  ask: { steps: [
    ['[data-change=lang]', 'gudiya', 'Choose the language you want Dadi to answer in.', 'दादी किस भाषा में जवाब दें, यहाँ चुनें।'],
    ['#mic', 'dadi', 'Press the microphone and speak. Then check the words before sending.', 'माइक दबाओ और बोलो। भेजने से पहले शब्द देख लो।'],
    ['#ask-input', 'dadi', 'Or type here. I give general information, beta. Your doctor decides the treatment.', 'या यहाँ लिखो। मैं सामान्य जानकारी देती हूँ, बेटा। इलाज डॉक्टर ही तय करेंगे।'],
  ] },
  records: { say: 'Keep your reports and BP or sugar readings in one place.', steps: [
    ['.drop', 'gudiya', 'Take a photo of your lab report here. We will read the numbers for you to check.', 'यहाँ लैब रिपोर्ट की फ़ोटो लें। हम नंबर पढ़ेंगे, आप उन्हें जाँच लें।'],
    ['[data-form=vital]', 'dadi', 'Measured your BP or sugar at home? Write it here.', 'घर पर बीपी या शुगर नापी? यहाँ लिख दो।'],
    ['#record-list', 'gudiya', 'All your old reports are kept here.', 'आपकी सारी पुरानी रिपोर्ट यहाँ रहती हैं।'],
  ] },
  wellness: { say: 'Water, sleep, walking and a few quiet breaths. Little by little!', steps: [
    ['.glasses', 'gudiya', 'Drank a glass of water? Tap a glass and it fills up!', 'एक गिलास पानी पिया? गिलास दबाइए, वह भर जाएगा!'],
    ['.calm', 'dadi', 'Feeling tense? Sit with me and breathe slowly for a minute.', 'घबराहट हो रही है? मेरे साथ बैठो और एक मिनट धीरे-धीरे साँस लो।'],
    ['[data-form=daily]', 'gudiya', 'Write your sleep and walking here, then press Save.', 'नींद और टहलने का समय यहाँ लिखें, फिर सेव दबाएँ।'],
  ] },
  appointments: { say: 'Write down doctor visits, and questions you do not want to forget.', steps: [
    ['[data-form=appt]', 'gudiya', 'Write the doctor’s name and the date, then press Save.', 'डॉक्टर का नाम और तारीख लिखें, फिर सेव दबाएँ।'],
    ['[data-form=appt] [name=notes]', 'dadi', 'Write your questions now. In front of the doctor we all forget!', 'सवाल अभी लिख लो। डॉक्टर के सामने हम सब भूल जाते हैं!'],
  ] },
  family: { say: 'Add phone numbers here, so help is one tap away.', steps: [
    ['[data-form=contact]', 'gudiya', 'Add your son, daughter or neighbour. They will show in the red Emergency button.', 'बेटे, बेटी या पड़ोसी का नंबर जोड़ें। वे लाल इमरजेंसी बटन में दिखेंगे।'],
    ['[data-form=share], #family-link', 'dadi', 'You can let someone you trust see your medicines. Only if you want, beta.', 'किसी भरोसेमंद को अपनी दवाइयाँ दिखा सकते हो। सिर्फ़ तुम्हारी मर्ज़ी से, बेटा।'],
  ] },
  summary: { say: 'One page to show your doctor. No need to remember everything!', steps: [
    ['[data-action=print]', 'gudiya', 'Press here to print this page or save it as a PDF.', 'यह पेज प्रिंट करने या पीडीएफ़ बनाने के लिए यहाँ दबाएँ।'],
  ] },
  firstaid: { say: 'What to do until help comes. This page works without internet too.', steps: [
    ['.aid-list details', 'gudiya', 'Tap a problem to open its steps.', 'जो परेशानी है उस पर दबाएँ, क्या करना है दिख जाएगा।'],
    ['[data-action=sos]', 'dadi', 'If it is serious, do not read. Call first!', 'बात गंभीर हो तो पढ़ो मत, पहले फ़ोन करो!'],
  ] },
  help: { say: 'Free government help that many families do not know about.', steps: [
    ['.help-card', 'gudiya', 'Each card says who it is for. Press the green button to call.', 'हर कार्ड पर लिखा है कि वह किसके लिए है। फ़ोन करने के लिए हरा बटन दबाएँ।'],
  ] },
  settings: { say: 'Make the letters bigger and tell us your name.', steps: [
    ['[data-form=profile]', 'gudiya', 'Write your name, allergies and blood group. They help in an emergency.', 'नाम, एलर्जी और ब्लड ग्रुप लिखें। आपातकाल में काम आते हैं।'],
    ['[data-form=prefs]', 'dadi', 'Are the letters too small? Choose “Extra large” here.', 'अक्षर छोटे लग रहे हैं? यहाँ “Extra large” चुनो।'],
  ] },
  more: { say: 'Everything else lives here. Pick a card!', steps: [] },
};

const GOODBYE = ['Dhyan rakhna, beta.', 'Eat on time, sleep on time.', 'One small step today is enough.', 'Call someone you love today.', 'I am always here, beta.'];

// Added after each page is drawn, so the pages themselves stay simple.
export function decorate(page, root) {
  const guide = GUIDE[page];
  if (!guide) return;
  if (guide.say && state.settings.helper) {
    // First aid steps come before anything else on that page.
    const above = page === 'firstaid' ? '.aid-list' : '.page-head';
    root.querySelector(above)?.insertAdjacentHTML('afterend', `<aside class="helper no-print" aria-label="Help from Gudiya">
      <img src="/static/img/gudiya.svg" alt="" width="66" height="108">
      <p><strong>Gudiya</strong>${esc(guide.say)}</p>
      ${guide.steps.length ? `<button class="btn" data-action="tour">${icon('spark')} Show me how</button>` : ''}</aside>`);
  }
  if (page !== 'ask') {
    root.insertAdjacentHTML('beforeend', `<div class="page-foot no-print"><p><span class="dadi-face happy" aria-hidden="true"></span>${GOODBYE[new Date().getDate() % GOODBYE.length]}</p></div>`);
  }
}

// ---------- the tour ----------
let tour = null;
const seen = el => el && el.getClientRects().length > 0;
const find = selector => [...document.querySelectorAll(selector)].find(seen);
const outside = () => document.querySelectorAll('.topbar, .layout');

function place() {
  if (!tour) return;
  const target = find(tour.steps[tour.at][0]);
  if (!target) return;
  const r = target.getBoundingClientRect(), pad = 8;
  const top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
  const bottom = Math.min(innerHeight - 4, r.bottom + pad), right = Math.min(innerWidth - 4, r.right + pad);
  Object.assign($('.tour-spot').style, { top: `${top}px`, left: `${left}px`, width: `${Math.max(0, right - left)}px`, height: `${Math.max(0, bottom - top)}px` });
  // Explanation at the bottom, unless that would cover the thing it explains.
  const box = $('.tour-box');
  box.classList.toggle('top', bottom > innerHeight - box.offsetHeight - 24 && top + bottom > innerHeight);
}

function draw() {
  const [selector, who, en, hi] = tour.steps[tour.at];
  const last = tour.at === tour.steps.length - 1;
  const box = $('.tour-box');
  box.innerHTML = `<img src="/static/img/${who === 'dadi' ? 'dadi-namaste' : 'gudiya'}.svg" alt="">
    <div class="grow"><p class="tour-who">${who === 'dadi' ? 'Dadi' : 'Gudiya'} <span class="muted small">${tour.at + 1} of ${tour.steps.length}</span></p>
    <p class="tour-text" aria-live="polite" lang="${tour.hindi ? 'hi' : 'en'}">${esc(tour.hindi ? hi : en)}</p>
    <div class="row"><button class="btn btn-primary" data-action="tour-next">${last ? 'Done' : 'Next'}</button>
      ${tour.at ? '<button class="btn" data-action="tour-back">Back</button>' : ''}
      <button class="btn" data-action="tour-lang">${tour.hindi ? 'English' : 'हिन्दी'}</button>
      <button class="btn icon-only" data-action="tour-speak" aria-label="Read aloud">${icon('volume')}</button>
      ${last ? '' : '<button class="btn" data-action="tour-end">Close</button>'}</div></div>`;
  const target = find(selector);
  if (target && !target.closest('.topbar, .nav')) {
    // Bring it into the free space between the header and the explanation.
    const r = target.getBoundingClientRect(), free = innerHeight - box.offsetHeight - 24;
    window.scrollBy({ top: r.top - Math.max(84, (free - r.height + 66) / 2), behavior: 'instant' });
  }
  place();
  box.querySelector('[data-action=tour-next]').focus({ preventScroll: true });
}

export function endTour() {
  if (!tour) return;
  tour = null;
  window.speechSynthesis?.cancel();
  $('.tour').remove();
  outside().forEach(el => { el.inert = false; });
  find('[data-action=tour]')?.focus({ preventScroll: true });
}

actions.tour = () => {
  endTour();
  const steps = (GUIDE[document.body.dataset.section]?.steps || []).filter(s => find(s[0]));
  if (!steps.length) return;
  tour = { steps, at: 0, hindi: ['hi', 'hinglish', 'bho'].includes(state.settings.lang) };
  document.body.insertAdjacentHTML('beforeend', '<div class="tour"><div class="tour-spot"></div><div class="tour-box" role="dialog" aria-modal="true" aria-label="Guided help"></div></div>');
  outside().forEach(el => { el.inert = true; });
  draw();
};
const step = n => { tour.at += n; window.speechSynthesis?.cancel(); draw(); };
actions['tour-next'] = () => (tour.at === tour.steps.length - 1 ? endTour() : step(1));
actions['tour-back'] = () => step(-1);
actions['tour-end'] = endTour;
actions['tour-lang'] = () => { tour.hindi = !tour.hindi; draw(); };
actions['tour-speak'] = () => speak(tour.steps[tour.at][tour.hindi ? 3 : 2], tour.hindi ? 'hi-IN' : 'en-IN');

document.addEventListener('keydown', e => { if (tour && e.key === 'Escape') endTour(); });
window.addEventListener('scroll', place, { passive: true });
window.addEventListener('resize', place);
