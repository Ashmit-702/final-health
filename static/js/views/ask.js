// The assistant: text and voice, any supported language.
import { state, update, save } from '../store.js';
import { actions, forms, view, $, esc, icon, errorBox, api, toast, markdown, emergencyHtml, aiConsent, speak, download, VOICE_LANG } from '../ui.js';

export const LANGS = { auto: 'As I type', en: 'English', hi: 'हिन्दी', hinglish: 'Hinglish', bho: 'भोजपुरी', bn: 'বাংলা', ta: 'தமிழ்', te: 'తెలుగు', mr: 'मराठी', gu: 'ગુજરાતી', kn: 'ಕನ್ನಡ', ml: 'മലയാളം', pa: 'ਪੰਜਾਬੀ' };

const STARTERS = [
  ['wind', 'I have had fever and body ache since yesterday'], ['file', 'What does HbA1c mean?'],
  ['brain', 'I feel dizzy when I stand up'], ['food', 'What food is good for high blood pressure?'],
  ['bed', 'मुझे रात को नींद नहीं आती'], ['bone', 'Questions I should ask my doctor about knee pain'],
];

let busy = false, recognition = null;

const fromDadi = (html, mood = '') => `<div class="turn"><span class="dadi-face ${mood}" aria-hidden="true"></span><div class="msg">${html}</div></div>`;
const thinking = () => fromDadi('<span role="status">Dadi is thinking <span class="typing"><i></i><i></i><i></i></span></span>', 'think');

function bubble(m, i) {
  if (m.role === 'user') return `<div class="msg user">${esc(m.content)}</div>`;
  if (m.error) return `${emergencyHtml(m.emergency)}${fromDadi(`${errorBox(m.content)}<button class="btn" data-action="retry">Try again</button>`, 'care')}`;
  const sources = m.sources?.length
    ? `<div class="sources"><strong>Sources</strong><ol>${m.sources.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>, ${esc(s.publisher)}</li>`).join('')}</ol></div>`
    : '<div class="sources muted">General AI information, not checked against a source. Confirm anything important with a doctor.</div>';
  return `${emergencyHtml(m.emergency)}${fromDadi(`${markdown(m.content)}${sources}
    <div class="row"><button class="btn btn-small" data-action="speak" data-i="${i}">${icon('volume')} Read aloud</button>
    <button class="btn btn-small" data-action="copy" data-i="${i}">Copy</button>
    <button class="btn btn-small" data-action="save-answer" data-i="${i}">Save</button></div>`, m.emergency?.length ? 'care' : '')}`;
}

function renderChat(extra = '') {
  const box = $('#chat');
  if (!box) return;
  box.innerHTML = (state.chat.length ? state.chat.map(bubble).join('') : `<div class="card welcome">
      <img class="welcome-scene" src="/static/img/scene.svg" alt="" width="530" height="344">
      <h2>Aao beta, baitho. What is troubling you?</h2>
      <p class="muted">Type or press the microphone. Dadi gives general health information, not a diagnosis.</p>
      <div class="starters">${STARTERS.map(([i, q]) => `<button data-action="starter" data-text="${esc(q)}">${icon(i)}<span>${esc(q)}</span></button>`).join('')}</div></div>`) + extra;
  const last = box.lastElementChild;
  if (state.chat.length) (extra ? last : box.querySelector('.msg.user:last-of-type') || last)?.scrollIntoView({ behavior: 'smooth', block: extra ? 'end' : 'start' });
}

export function ask() {
  view().innerHTML = `
  <div class="chat-bar"><div class="chat-head"><span class="dadi-face" aria-hidden="true"></span><div><h1>Ask Dadi</h1><p><span class="online"></span>Your AI Dadi, in your language</p></div></div>
    <div class="row">
      <select data-change="lang" aria-label="Answer language" style="width:auto">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${state.settings.lang === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <button class="btn btn-small" data-action="tour">Help</button>
      <button class="btn btn-small" data-action="chat-clear">New chat</button></div></div>
  <div class="chat" id="chat" aria-live="polite"></div>
  <div class="composer"><form data-form="ask">
    <button type="button" class="btn icon-btn" id="mic" data-action="mic" aria-label="Speak your question">${icon('mic')}</button>
    <textarea name="message" id="ask-input" maxlength="2000" rows="1" placeholder="Type your question" aria-label="Your question"></textarea>
    <button class="btn btn-primary icon-btn" aria-label="Send">${icon('send')}</button></form></div>`;
  renderChat();
  $('#ask-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.target.form.requestSubmit(); } });
}

function profileForAI() {
  const p = state.profile;
  if (!p.shareWithAI) return '';
  const meds = state.meds.filter(m => !m.stoppedOn).map(m => m.name).join(', ');
  return [p.age && `Age: ${p.age}`, p.sex && `Sex: ${p.sex}`, p.conditions && `Conditions: ${p.conditions}`, p.allergies && `Allergies: ${p.allergies}`, meds && `Medicines: ${meds}`]
    .filter(Boolean).join('\n').slice(0, 600);
}

async function sendMessage(message) {
  if (busy || !message) return;
  busy = true;
  // The red-flag check runs on our own server, so it does not wait for AI consent.
  const check = api('/api/safety-check', { text: message }).then(r => r.emergency, () => []);
  if (!state.settings.aiConsent && !(await aiConsent(emergencyHtml(await check)))) { busy = false; return; }
  const input = $('#ask-input');
  if (input) input.value = '';
  const history = state.chat.filter(m => !m.error).slice(-10).map(m => ({ role: m.role, content: m.content.slice(0, 2000) }));
  update(s => { s.chat.push({ role: 'user', content: message }); });
  renderChat(thinking());

  // Show any red-flag warning straight away, without waiting for the answer.
  let warned = [];
  check.then(list => {
    warned = list;
    if (busy && warned.length) renderChat(emergencyHtml(warned) + thinking());
  });

  let reply;
  try {
    const r = await api('/api/chat', { message, history, language: state.settings.lang, profile: profileForAI() });
    reply = { role: 'assistant', content: r.reply, sources: r.sources, emergency: r.emergency };
  } catch (e) {
    reply = { role: 'assistant', content: e.message, error: true, emergency: e.data?.emergency || warned };
  }
  busy = false;
  update(s => { s.chat.push(reply); s.chat = s.chat.slice(-40); });
  renderChat();
  if (state.settings.speak && !reply.error) speak(reply.content);
}

forms.ask = f => sendMessage(f.message.value.trim());
actions.starter = el => sendMessage(el.dataset.text);
// From the home screen: open the chat first (routing closes dialogs), then send.
actions['quick-ask'] = el => {
  const text = el.dataset.text;
  location.hash = '#/ask';
  setTimeout(() => sendMessage(text), 80);
};
actions.retry = () => {
  const lastUser = [...state.chat].reverse().find(m => m.role === 'user');
  if (!lastUser) return;
  state.chat.splice(state.chat.lastIndexOf(lastUser));
  save();
  sendMessage(lastUser.content);
};
actions.speak = el => speak(state.chat[el.dataset.i].content);
actions.copy = el => navigator.clipboard.writeText(state.chat[el.dataset.i].content).then(() => toast('Copied.'), () => toast('Could not copy.'));
actions['save-answer'] = el => download('dadi-answer.txt', `Dadi Ki Dawai (general information, not a diagnosis)\n\n${state.chat[el.dataset.i].content}`, 'text/plain');
actions['chat-clear'] = () => { if (!state.chat.length || confirm('Delete this conversation?')) { update(s => { s.chat = []; }); renderChat(); } };

actions.mic = () => {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) return toast('Voice typing is not available in this browser. Try Chrome, or the mic on your keyboard.');
  if (recognition) return recognition.stop();
  speechSynthesis?.cancel();
  const btn = $('#mic');
  recognition = new Rec();
  recognition.lang = VOICE_LANG[state.settings.lang] || 'en-IN';
  recognition.interimResults = true;
  recognition.onresult = e => { const input = $('#ask-input'); if (input) input.value = Array.from(e.results, r => r[0].transcript).join(''); };
  recognition.onerror = e => toast(e.error === 'not-allowed' ? 'Please allow the microphone for this site.' : 'Could not hear you. Please try again.');
  recognition.onend = () => {
    recognition = null;
    btn.classList.remove('listening');
    // Let the person check the words before sending: mishearing matters here.
    if ($('#ask-input')?.value) toast('Check the words, then press send.', 3000);
  };
  btn.classList.add('listening');
  recognition.start();
};
