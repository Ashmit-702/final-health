// Home dashboard: what needs doing today.
import { state, update, uid } from '../store.js';
import { actions, forms, view, $, esc, icon, ring, empty, dialog, api, toast } from '../ui.js';
import { dayKey, dosesFor, adherence, daysOfStock, nice12, addDays } from '../logic.js';

const TIPS = [
  ['Aim for less than one level teaspoon (5 g) of salt in a whole day, including pickle and papad.', 'WHO', 'https://www.who.int/news-room/fact-sheets/detail/salt-reduction'],
  ['Fill about half your plate with vegetables and fruit.', 'ICMR-NIN dietary guidelines', 'https://www.nin.res.in/'],
  ['Regular walking helps blood pressure, sugar, mood and sleep. Small amounts count.', 'WHO', 'https://www.who.int/news-room/fact-sheets/detail/physical-activity'],
  ['Older adults benefit from balance and strength exercises to help prevent falls.', 'WHO', 'https://www.who.int/news-room/fact-sheets/detail/falls'],
  ['High blood pressure often has no symptoms. Get it checked even when you feel well.', 'WHO', 'https://www.who.int/news-room/fact-sheets/detail/hypertension'],
  ['Carry an up-to-date list of your medicines to every doctor visit.', 'NHS', 'https://www.nhs.uk/medicines/'],
  ['Wash hands with soap before eating and after using the toilet.', 'WHO', 'https://www.who.int/health-topics/hand-hygiene'],
];

export const doseRow = (d, day) => {
  const label = { taken: ['good', 'Taken'], skipped: ['', 'Skipped'], missed: ['warn', 'Not marked'], due: ['warn', 'Due now'], later: ['', 'Later'] }[d.status];
  const done = d.status === 'taken' || d.status === 'skipped';
  return `<li class="item ${d.status}"><span class="time">${nice12(d.time)}</span>
    <span class="grow"><strong>${esc(d.med.name)}</strong> ${esc(d.med.strength)}<br>
    <span class="muted small">${esc([d.med.doseText, d.med.food].filter(Boolean).join(' · '))}</span></span>
    <span class="badge ${label[0]}">${label[1]}</span>
    ${done
      ? `<button class="btn btn-small" data-action="dose" data-day="${day}" data-key="${esc(d.key)}" data-status="">Undo</button>`
      : `<button class="btn btn-primary" data-action="dose" data-day="${day}" data-key="${esc(d.key)}" data-status="taken">${icon('check')} Taken</button>
         <button class="btn btn-small" data-action="dose" data-day="${day}" data-key="${esc(d.key)}" data-status="skipped">Skip</button>`}</li>`;
};

export function markDose(day, key, status) {
  update(s => {
    s.doses[day] ||= {};
    const med = s.meds.find(m => m.id === key.split('@')[0]);
    const was = s.doses[day][key]?.status;
    if (status) s.doses[day][key] = { status, at: Date.now() };
    else delete s.doses[day][key];
    // Keep the tablet count honest for refill warnings.
    if (med && med.stock !== '' && med.stock != null) {
      const per = Number(med.perDose) || 1;
      if (status === 'taken' && was !== 'taken') med.stock = Math.max(0, Number(med.stock) - per);
      if (was === 'taken' && status !== 'taken') med.stock = Number(med.stock) + per;
    }
  });
}

let safetyCache = { names: '', result: null };

export async function medicineWarnings() {
  const names = state.meds.filter(m => !m.stoppedOn).map(m => m.name);
  const sig = names.join('|');
  if (names.length < 2) return null;
  if (safetyCache.names !== sig) safetyCache = { names: sig, result: await api('/api/medicines/check', { medicines: names }) };
  return safetyCache.result;
}

export function today() {
  const now = new Date(), day = dayKey(now);
  const doses = dosesFor(state, day, now);
  const taken = doses.filter(d => d.status === 'taken').length;
  const daily = state.daily[day] || {};
  const tasksDone = state.taskDone[day] || {};
  const week = adherence(state);
  const appts = state.appts.filter(a => a.date >= day && a.date <= dayKey(addDays(now, 30))).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 3);
  const low = state.meds.filter(m => !m.stoppedOn && daysOfStock(m) !== null && daysOfStock(m) <= 5);
  const hour = now.getHours();
  const time = hour < 5 || hour >= 21 ? 'night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
  const greet = { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', night: 'Good evening' }[time];
  const namaste = { morning: 'Suprabhat', afternoon: 'Namaste', evening: 'Shubh sandhya', night: 'Shubh ratri' }[time];
  const tip = TIPS[Math.floor(now.getTime() / 86400000) % TIPS.length];

  // What Dadi says is decided by today's real records and the time of day.
  const waiting = doses.filter(d => d.status === 'due' || d.status === 'missed').length;
  const allDone = doses.length > 0 && taken === doses.length;
  const says = waiting ? 'Beta, your medicine is waiting. Please check the list below.'
    : allDone ? 'Shabash, beta! All of today\u2019s medicines are marked.'
    : time === 'night' ? 'It is late, beta. Keep the phone away soon and rest well.'
    : (daily.water || 0) < 3 ? 'Beta, have a glass of water. Small sips through the day.'
    : time === 'morning' ? 'Aao beta, did you have your breakfast?'
    : 'Aao beta, how are you feeling today?';
  const mood = waiting ? 'care' : allDone ? 'happy' : '';
  const next = doses.find(d => d.status === 'due' || d.status === 'missed') || doses.find(d => d.status === 'later');
  const water = daily.water || 0, walk = daily.walk || 0;

  view().innerHTML = `
  <div class="stack">
    <section class="card hero" data-time="${time}">
      <div class="hero-main">
        <button class="dadi-btn halo" data-action="dadi-says" aria-label="Hear a word from Dadi"><span class="dadi-face big ${mood}"></span></button>
        <div class="grow">
          <p class="eyebrow">${namaste} · ${now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>${greet}${state.profile.name ? ', ' + esc(state.profile.name) : ''}</h1>
          <p class="speech" id="dadi-speech" aria-live="polite">${says}</p>
          <a class="ask-bar" href="#/ask"><span>Tell me what is troubling you…</span><b>${icon('mic')}</b></a>
          <div class="hero-chips">${['I feel tired today', 'I cannot sleep well', 'What should I eat?'].map(q => `<button data-action="quick-ask" data-text="${q}">${q}</button>`).join('')}</div>
        </div>
      </div>
    </section>
    <section class="stats" aria-label="Today at a glance">
      <a class="stat" href="#/medicines">${ring(doses.length ? taken / doses.length : 0, 'green', 'pill')}<span><b>${taken}/${doses.length}</b>medicines taken</span></a>
      <a class="stat" href="#/wellness">${ring(water / state.settings.waterGoal, 'teal', 'drop')}<span><b>${water}/${state.settings.waterGoal}</b>glasses of water</span></a>
      <a class="stat" href="#/wellness">${ring(walk / state.settings.walkGoal, 'sage', 'walk')}<span><b>${walk}</b>minutes walked</span></a>
      <a class="stat" href="#/medicines">${ring((week.percent || 0) / 100, 'dadi', 'check')}<span><b>${week.percent === null ? '–' : week.percent + '%'}</b>doses taken this week</span></a>
    </section>
    ${next ? `<section class="card next-dose"><span class="pill-tile">${icon('pill')}</span>
      <div class="grow"><p class="kicker">${next.status === 'later' ? 'Next medicine' : 'Waiting for you'}</p>
        <h2>${esc(next.med.name)} ${esc(next.med.strength)}</h2>
        <span class="muted">${nice12(next.time)}${next.med.food ? ' · ' + esc(next.med.food) : ''}</span></div>
      <button class="btn btn-primary" data-action="dose" data-day="${day}" data-key="${esc(next.key)}" data-status="taken">${icon('check')} I took it</button></section>` : ''}
    ${!state.profile.name && !state.meds.length ? `<div class="note"><strong>Welcome!</strong> Start by adding your medicines, then your emergency contacts.
      <div class="row"><a class="btn btn-primary" href="#/medicines">Add medicines</a><a class="btn" href="#/settings">Add my details</a></div></div>` : ''}
    <div id="today-warnings"></div>
    ${low.map(m => `<div class="note warn"><strong>Refill soon:</strong> ${esc(m.name)} has about ${daysOfStock(m)} day(s) left.</div>`).join('')}
    <div class="grid">
      <div class="stack">
        <section class="card"><h2>${icon('pill')} Today's medicines</h2>
          ${doses.length ? `<ul class="list">${doses.map(d => doseRow(d, day)).join('')}</ul>`
            : empty('pill', 'No medicines scheduled for today.', '<a class="btn" href="#/medicines">Add a medicine</a>')}
        </section>
        <section class="card"><h2>${icon('check')} Today's checklist</h2>
          ${state.tasks.length ? `<ul class="list">${state.tasks.map(t => `<li class="item ${tasksDone[t.id] ? 'taken' : ''}">
              <input type="checkbox" id="t-${t.id}" data-action="task" data-id="${t.id}" ${tasksDone[t.id] ? 'checked' : ''}>
              <label class="grow" for="t-${t.id}">${esc(t.text)} <span class="muted small">${nice12(t.time)}</span></label>
              <button class="btn btn-small" data-action="task-delete" data-id="${t.id}" aria-label="Delete ${esc(t.text)}">Delete</button></li>`).join('')}</ul>`
            : '<p class="muted">Add daily things to remember, like checking blood pressure.</p>'}
          <form data-form="task" class="row"><input class="grow" name="text" maxlength="120" required placeholder="e.g. Check blood pressure" aria-label="New task">
            <input type="time" name="time" aria-label="Time" style="width:auto"><button class="btn">${icon('plus')} Add</button></form>
        </section>
      </div>
      <div class="stack">
        <section class="card"><h2>Quick actions</h2><div class="tiles">
          <a class="tile" href="#/ask">${icon('mic')}Ask Dadi</a>
          <a class="tile" href="#/records">${icon('file')}Read a report</a>
          <button class="tile" data-action="water" data-n="1">${icon('drop')}Drank water</button>
          <a class="tile" href="#/firstaid">${icon('aid')}First aid</a>
        </div></section>
        <section class="card"><h2>${icon('calendar')} Coming up</h2>
          ${appts.length ? `<ul class="list">${appts.map(a => `<li class="item"><span class="grow"><strong>${esc(a.title)}</strong><br>
            <span class="muted small">${esc(a.date)} ${nice12(a.time)} ${esc(a.place)}</span></span></li>`).join('')}</ul>` : '<p class="muted">No appointments in the next 30 days.</p>'}
          <a class="btn btn-small" href="#/appointments">Manage appointments</a>
        </section>
        <section class="card tip"><h2>${icon('leaf')} Today's tip</h2><p>${esc(tip[0])}</p>
          <p class="small muted">Source: <a href="${tip[2]}" target="_blank" rel="noopener">${esc(tip[1])}</a></p></section>
      </div>
    </div>
  </div>`;

  medicineWarnings().then(r => {
    const box = document.getElementById('today-warnings');
    if (!box || !r) return;
    const n = r.duplicates.length + r.interactions.length;
    if (n) box.innerHTML = `<div class="note bad"><strong>${n} medicine safety warning${n > 1 ? 's' : ''}.</strong>
      Please show your doctor or pharmacist. Do not stop a medicine on your own. <a href="#/medicines">See details</a></div>`;
  }).catch(() => {});
}

actions.dose = el => markDose(el.dataset.day, el.dataset.key, el.dataset.status);
actions.task = el => update(s => { const d = dayKey(); s.taskDone[d] ||= {}; if (el.checked) s.taskDone[d][el.dataset.id] = true; else delete s.taskDone[d][el.dataset.id]; });
actions['task-delete'] = el => update(s => { s.tasks = s.tasks.filter(t => t.id !== el.dataset.id); });
forms.task = f => update(s => { s.tasks.push({ id: uid(), text: f.text.value.trim(), time: f.time.value }); s.tasks.sort((a, b) => (a.time || '99').localeCompare(b.time || '99')); });
actions.water = el => {
  update(s => { const d = dayKey(); s.daily[d] ||= {}; s.daily[d].water = Math.max(0, (s.daily[d].water || 0) + Number(el.dataset.n)); });
  if (Number(el.dataset.n) > 0) toast('Water noted.', 2000);
};

const WARM_LINES = [
  'I am right here, beta. Ask me anything.', 'Did you eat on time today?', 'Take one slow, deep breath with me.',
  'Call someone you love today. It is good for the heart.', 'A little walk in the fresh air will do you good.',
  'Do not worry alone, beta. Talking helps.',
];
let line = 0;
actions['dadi-says'] = () => {
  const el = $('#dadi-speech');
  el.textContent = WARM_LINES[line++ % WARM_LINES.length];
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  document.querySelector('.dadi-btn .dadi-face').className = 'dadi-face big happy';
};

export function sos() {
  const family = state.contacts.map(c => `<a class="call" href="tel:${esc(c.phone)}"><span><strong>${esc(c.name)}</strong><br>${esc(c.relation)}</span><b>${esc(c.phone)}</b></a>`).join('');
  const p = state.profile;
  const facts = [['Name', p.name], ['Age', p.age], ['Blood group', p.bloodGroup], ['Conditions', p.conditions], ['Allergies', p.allergies],
    ['Medicines', state.meds.filter(m => !m.stoppedOn).map(m => `${m.name} ${m.strength}`.trim()).join(', ')], ['Doctor', p.doctor]].filter(x => x[1]);
  dialog('Emergency help', `
    <a class="call" href="tel:112"><span><strong>All emergencies</strong><br>Police, ambulance, fire</span><b>112</b></a>
    <a class="call" href="tel:108"><span><strong>Ambulance</strong><br>Available in many states</span><b>108</b></a>
    <a class="call" href="tel:14416"><span><strong>Tele-MANAS</strong><br>Mental health, 24 hours, free</span><b>14416</b></a>
    ${family ? '<h3>My family</h3>' + family : '<p><a href="#/family" data-action="close-dialog">Add family phone numbers</a></p>'}
    ${facts.length ? `<h3>My medical information</h3><table>${facts.map(f => `<tr><th>${f[0]}</th><td>${esc(f[1])}</td></tr>`).join('')}</table>` : ''}
    <p><a class="btn btn-block" href="https://www.google.com/maps/search/hospitals+near+me" target="_blank" rel="noopener">Find hospitals near me</a></p>`);
}
actions.sos = sos;