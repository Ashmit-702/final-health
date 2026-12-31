// Small moments with Dadi: mood, the tulsi plant, breathing and a daily question.
import { state, update } from '../store.js';
import { actions, $, esc, icon, dialog } from '../ui.js';
import { dayKey, gardenSteps } from '../logic.js';

const setToday = (key, value) => update(s => { const d = dayKey(); s.daily[d] ||= {}; s.daily[d][key] = value; });

// ---------- mood ----------
// name, label, face colour, mouth, what Dadi says
export const MOODS = [
  ['great', 'Very good', '#ffc93c', 'M13 23q7 9 14 0Z', 'Wah! Seeing you happy, I am happy too.'],
  ['good', 'Good', '#ffd873', 'M13 24q7 6 14 0', 'Good, beta. Keep the day light and easy.'],
  ['okay', 'So-so', '#f7c59a', 'M14 26h12', 'Some days are like that. Have some water and rest a little.'],
  ['low', 'Sad', '#a9c8e8', 'M13 28q7-7 14 0', 'Come, sit with me. You do not have to carry it alone.'],
  ['worried', 'Worried', '#d3b7e6', 'M12 27q3-4 5 0t5 0 5 0', 'Take one slow breath, beta. Then tell me, or call someone you trust.'],
];
const face = ([, , colour, mouth]) => `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="${colour}"/><g fill="#4a2c1c"><circle cx="14" cy="16" r="2.200"/><circle cx="26" cy="16" r="2.200"/></g><path d="${mouth}" fill="${mouth.endsWith('Z') ? '#4a2c1c' : 'none'}" stroke="#4a2c1c" stroke-width="2.200" stroke-linecap="round"/></svg>`;

export function moodCard() {
  const chosen = MOODS.find(m => m[0] === state.daily[dayKey()]?.mood);
  const heavy = chosen && ['low', 'worried'].includes(chosen[0]);
  const family = state.contacts[0];
  return `<section class="card mood"><h2>${icon('smile')} Mann kaisa hai? <span class="small muted">How do you feel?</span></h2>
    <div class="moods" role="group" aria-label="How do you feel today">${MOODS.map(m => `<button data-action="mood" data-mood="${m[0]}" aria-pressed="${m === chosen}">${face(m)}<span>${m[1]}</span></button>`).join('')}</div>
    ${chosen ? `<p class="dadi-line"><span class="dadi-face ${heavy ? 'care' : 'happy'}" aria-hidden="true"></span><span>${chosen[4]}</span></p>` : ''}
    ${heavy ? `<div class="row"><button class="btn btn-primary" data-action="breathe">${icon('wind')} Breathe with Dadi</button>
      <button class="btn" data-action="quick-ask" data-text="I am feeling ${chosen[0] === 'low' ? 'sad' : 'worried'} today">Talk to Dadi</button>
      ${family ? `<a class="btn" href="tel:${esc(family.phone)}">${icon('phone')} Call ${esc(family.name)}</a>` : ''}
      <a class="btn" href="tel:14416">${icon('phone')} Tele-MANAS 14416</a></div>
      <p class="small muted">Tele-MANAS is the free government mental health line, open day and night.</p>` : ''}</section>`;
}
actions.mood = el => setToday('mood', el.dataset.mood);

// ---------- the tulsi plant ----------
const LEAF = 'M0 0C6-12 22-14 34-2 24 10 8 10 0 0Z';
function plant(level) { // 0 to 1
  const height = 26 + level * 62, top = 104 - height, pairs = 1 + Math.round(level * 4);
  let leaves = '';
  for (let i = 0; i < pairs; i++) {
    const y = 98 - ((i + 0.6) / pairs) * (height - 8), size = 0.95 - i * 0.09;
    leaves += `<path class="leaf" style="--i:${i}" transform="translate(70 ${y}) rotate(-28) scale(${size})" d="${LEAF}"/><path class="leaf" style="--i:${i}" transform="translate(70 ${y}) rotate(-152) scale(${size})" d="${LEAF}"/>`;
  }
  const bloom = level === 1 ? `<path d="M70 ${top}v-18M62 ${top + 6}l-5-13M78 ${top + 6}l5-13" stroke="#8a6390" stroke-width="5" stroke-linecap="round"/>` : '';
  return `<svg class="plant" viewBox="0 -8 140 176" aria-hidden="true"><ellipse cx="70" cy="162" rx="54" ry="6" opacity=".15"/>
    <g class="stalk"><path d="M70 106V${top}" stroke="#4d6b3c" stroke-width="5" stroke-linecap="round"/>${bloom}<g fill="#3f8f5b">${leaves}</g></g>
    <path d="M32 100h76v11H32ZM40 111h60v38H40ZM30 149h80v12H30Z" fill="#c96b42"/><path d="M40 111h60v7H40Z" fill="#a9522d"/><path d="M70 143c-10 0-13-8-8-13 2-3 6-4 8-8 2 4 6 5 8 8 5 5 2 13-8 13Z" fill="#ffd27a"/></svg>`;
}

export function gardenCard() {
  const steps = gardenSteps(state), done = steps.filter(s => s.done).length;
  const line = done === steps.length ? 'Look, it has flowered! Shabash, beta.' : done ? 'It is growing, a little at a time.' : 'A small plant today. Every bit of care helps it grow.';
  return `<section class="card garden"><h2>${icon('leaf')} Aangan ki tulsi</h2>
    <div class="garden-body">${plant(done / steps.length)}
      <div class="grow"><p class="garden-line">${line}</p>
        <ul class="ticks">${steps.map(s => `<li class="${s.done ? 'done' : ''}">${icon(s.done ? 'check' : s.icon)}<span>${s.label}<span class="sr">${s.done ? ': done' : ': not yet'}</span></span></li>`).join('')}</ul>
        <button class="btn btn-small" data-action="water" data-n="1">${icon('drop')} I drank water</button></div></div></section>`;
}

// ---------- breathing ----------
let breathing = null;
export const calmCard = () => `<section class="card calm"><h2>${icon('wind')} Breathe with Dadi</h2>
  <div class="row"><span class="dadi-face big" aria-hidden="true"></span><p class="grow">Sit comfortably. We breathe in for 5 counts and out for 5 counts, together.</p></div>
  <button class="btn btn-primary btn-block" data-action="breathe">Start</button></section>`;

actions.breathe = () => {
  const dlg = dialog('Breathe with Dadi', `<div class="breath"><div class="breath-ball"><span class="dadi-face" aria-hidden="true"></span></div>
      <p class="breath-word" aria-live="polite">Sit comfortably, beta.</p><p class="breath-count" aria-hidden="true">&nbsp;</p>
      <div class="row" id="breath-times">${[1, 3, 5].map(n => `<button class="btn ${n === 1 ? 'btn-primary' : ''}" data-action="breathe-start" data-min="${n}">${n} minute${n > 1 ? 's' : ''}</button>`).join('')}</div>
      <p class="small muted">Do not force it. Stop if you feel dizzy or short of breath. The <a href="https://www.nhs.uk/mental-health/self-help/guides-tools-and-activities/breathing-exercises-for-stress/" target="_blank" rel="noopener">NHS</a> suggests about 5 minutes, as a daily habit.</p></div>`);
  dlg.addEventListener('close', () => clearInterval(breathing), { once: true });
};
actions['breathe-start'] = el => {
  clearInterval(breathing);
  const beats = Number(el.dataset.min) * 60;
  const ball = $('.breath-ball'), word = $('.breath-word'), count = $('.breath-count');
  $('#breath-times').hidden = true;
  let t = 0;
  const beat = () => {
    if (t >= beats) {
      clearInterval(breathing);
      ball.classList.remove('in');
      word.textContent = 'Shabash, beta. Sit quietly for a moment.';
      count.innerHTML = '&nbsp;';
      $('#breath-times').hidden = false;
      return;
    }
    const inhale = t % 10 < 5;
    if (t % 5 === 0) {
      ball.classList.toggle('in', inhale);
      word.textContent = inhale ? 'Breathe in through your nose' : 'Breathe out through your mouth';
    }
    count.textContent = (t % 5) + 1;
    t++;
  };
  beat();
  breathing = setInterval(beat, 1000);
};

// ---------- true or not ----------
const WHO = 'https://www.who.int/news-room/fact-sheets/detail/';
const QUESTIONS = [ // statement, true?, explanation, source, link
  ['Antibiotics cure a cold or flu quickly.', false, 'Colds and flu are caused by viruses, and antibiotics do not work on viruses.', 'NHS', 'https://www.nhs.uk/conditions/antibiotics/'],
  ['If my blood pressure were high, I would feel it.', false, 'Most people with high blood pressure feel nothing. The only way to know is to measure it.', 'WHO', WHO + 'hypertension'],
  ['Falling is part of old age. Nothing can be done.', false, 'Exercises for balance reduce falls, and so can making the home safer. Ask your doctor which exercises suit you.', 'WHO', WHO + 'falls'],
  ['The salt in pickle and papad also counts.', true, 'Yes! Aim for less than one level teaspoon (5 g) of salt in the whole day, from all food together.', 'WHO', WHO + 'salt-reduction'],
  ['A short walk is useless. It must be an hour.', false, 'Some movement is better than none. Small amounts add up.', 'WHO', WHO + 'physical-activity'],
  ['Every older person should take vitamin D to stop falls.', false, 'It is not advised as a routine way to prevent falls for everyone. If a doctor gave it to you, ask them before changing anything.', 'WHO', WHO + 'falls'],
];
export function quizCard() {
  const q = QUESTIONS[Math.floor(Date.now() / 86400000) % QUESTIONS.length];
  const answer = state.daily[dayKey()]?.quiz;
  return `<section class="card quiz"><h2>${icon('spark')} Sach ya jhooth?</h2>
    <p class="quiz-q"><img src="/static/img/gudiya-face.svg" alt="" width="56" height="56"><span>“${q[0]}”<br><span class="small muted">Gudiya asks: true or not true?</span></span></p>
    ${answer === undefined ? `<div class="row"><button class="btn grow" data-action="quiz" data-answer="1">Sach (true)</button><button class="btn grow" data-action="quiz" data-answer="0">Jhooth (not true)</button></div>`
      : `<div class="note ${answer === q[1] ? 'good' : ''}"><strong>${answer === q[1] ? 'Shabash! ' : 'Good try! '}It is ${q[1] ? 'true' : 'not true'}.</strong> ${q[2]}
        <br><span class="small">Source: <a href="${q[4]}" target="_blank" rel="noopener">${q[3]}</a></span></div><p class="small muted">A new question tomorrow.</p>`}</section>`;
}
actions.quiz = el => setToday('quiz', el.dataset.answer === '1');
