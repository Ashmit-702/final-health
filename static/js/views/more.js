// Appointments, doctor summary, settings and the "More" menu.
import { state, update, uid, save, wipe, importData } from '../store.js';
import { actions, forms, view, esc, icon, empty, toast, download } from '../ui.js';
import { dayKey, nice12, adherence, buildCalendar } from '../logic.js';
import { stopSharing } from './care.js';
import { decorate } from '../guide.js';

const redecorate = () => decorate('settings', view());

export function more() {
  const tiles = [['wellness', 'heart', 'Wellness'], ['appointments', 'calendar', 'Appointments'], ['family', 'users', 'Family care'],
    ['summary', 'print', 'Doctor summary'], ['firstaid', 'aid', 'First aid'], ['help', 'phone', 'Free help'], ['settings', 'settings', 'Settings and privacy']];
  const hints = { wellness: 'Water, sleep, food', appointments: 'Doctor visits', family: 'Contacts and sharing', summary: 'One page for the doctor', firstaid: 'Works offline', help: 'Government services', settings: 'Text size, privacy' };
  view().innerHTML = `<div class="page-head"><div><h1>More</h1><p>Everything else, beta.</p></div></div>
    <div class="tiles big">${tiles.map(([h, i, t]) => `<a class="tile" href="#/${h}">${icon(i)}<span>${t}<br><small>${hints[h]}</small></span></a>`).join('')}</div>`;
}

export function appointments() {
  const today = dayKey();
  const sorted = [...state.appts].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const row = a => `<li class="item"><span class="date-tile"><b>${Number(a.date.slice(8))}</b>${new Date(`${a.date}T12:00`).toLocaleDateString('en-IN', { month: 'short' })}</span><span class="grow"><strong>${esc(a.title)}</strong><br><span class="small">${esc(a.date)} ${nice12(a.time)} ${esc(a.place)}</span>
    ${a.notes ? `<br><span class="small muted">${esc(a.notes)}</span>` : ''}</span><button class="btn btn-small" data-action="appt-delete" data-id="${a.id}">Delete</button></li>`;
  const upcoming = sorted.filter(a => a.date >= today), past = sorted.filter(a => a.date < today).reverse();
  view().innerHTML = `<div class="page-head"><div><h1>Appointments</h1><p>Doctor visits and tests.</p></div></div>
  <div class="grid">
    <section class="card"><h2>${icon('plus')} New appointment</h2><form data-form="appt">
      <label class="field">Doctor or test<input name="title" required maxlength="80" placeholder="Dr. Sharma, eye check"></label>
      <div class="cols"><label class="field">Date<input type="date" name="date" required min="${today}"></label><label class="field">Time<input type="time" name="time"></label></div>
      <label class="field">Place<input name="place" maxlength="100"></label>
      <label class="field">Questions to ask<textarea name="notes" maxlength="500"></textarea></label>
      <button class="btn btn-primary btn-block">Save</button></form></section>
    <section class="card"><h2>${icon('calendar')} Upcoming</h2>
      ${upcoming.length ? `<ul class="list">${upcoming.map(row).join('')}</ul><button class="btn btn-block" data-action="ics-appts">Add to phone calendar</button>` : empty('calendar', 'Nothing booked.')}
      ${past.length ? `<details><summary>Past (${past.length})</summary><ul class="list">${past.map(row).join('')}</ul></details>` : ''}
    </section>
  </div>`;
}
forms.appt = f => { update(s => { s.appts.push({ id: uid(), title: f.elements.title.value.trim(), date: f.date.value, time: f.time.value, place: f.place.value.trim(), notes: f.notes.value.trim() }); }); toast('Saved.'); };
actions['appt-delete'] = el => update(s => { s.appts = s.appts.filter(a => a.id !== el.dataset.id); });
actions['ics-appts'] = () => download('dadi-calendar.ics', buildCalendar(state), 'text/calendar');

export function summary() {
  const p = state.profile, a = adherence(state, 30);
  const meds = state.meds.filter(m => !m.stoppedOn);
  const flagged = [...state.reports].sort((x, y) => y.date.localeCompare(x.date)).slice(0, 4);
  view().innerHTML = `
  <div class="page-head no-print"><div><h1>Doctor visit summary</h1><p>One page to show or print.</p></div>
    <button class="btn btn-primary" data-action="print">${icon('print')} Print or save as PDF</button></div>
  <div class="card summary-sheet">
    <h2>Health summary: ${esc(p.name || 'Name not set')}</h2>
    <p class="muted">Prepared ${new Date().toLocaleDateString('en-IN', { dateStyle: 'long' })} from records entered by the patient or family. Not a medical record.</p>
    <table>${[['Age / sex', [p.age, p.sex].filter(Boolean).join(' / ')], ['Blood group', p.bloodGroup], ['Conditions', p.conditions], ['Allergies', p.allergies]].map(r => `<tr><th>${r[0]}</th><td>${esc(r[1] || 'not given')}</td></tr>`).join('')}</table>
    <h3>Current medicines</h3>
    ${meds.length ? `<table><tr><th>Medicine</th><th>Dose</th><th>When</th></tr>${meds.map(m => `<tr><td>${esc(m.name)} ${esc(m.strength)}</td><td>${esc(m.doseText)}</td><td>${esc(m.asNeeded ? 'when needed' : m.times.map(nice12).join(', '))} ${esc(m.food)}${m.weekly ? ' (weekly)' : ''}</td></tr>`).join('')}</table>` : '<p>None entered.</p>'}
    <p>Doses marked taken, last 30 days: ${a.total ? `${a.taken} of ${a.total} (${a.percent}%)` : 'no data'}</p>
    ${state.vitals.length ? `<h3>Recent readings</h3><table>${state.vitals.slice(0, 10).map(v => `<tr><td>${new Date(v.at).toLocaleDateString('en-IN')}</td><td>${esc({ bp: 'Blood pressure', sugar: 'Sugar', pulse: 'Pulse', spo2: 'SpO2', temp: 'Temperature °F', weight: 'Weight kg' }[v.type])} ${esc(v.context || '')}</td><td>${esc(v.type === 'bp' ? v.v1 + '/' + v.v2 : v.v1)}</td></tr>`).join('')}</table>` : ''}
    ${flagged.length ? `<h3>Recent lab values outside range</h3><table>${flagged.flatMap(r => r.values.filter(v => v.status === 'high' || v.status === 'low').map(v => `<tr><td>${esc(r.date)}</td><td>${esc(v.name)}</td><td>${esc(v.value)} ${esc(v.unit)} (${v.status})</td></tr>`)).join('') || '<tr><td>None flagged.</td></tr>'}</table>` : ''}
    <h3>My questions</h3>
    <ul>${state.appts.filter(x => x.date >= dayKey() && x.notes).map(x => `<li>${esc(x.notes)}</li>`).join('') || '<li>&nbsp;</li><li>&nbsp;</li>'}</ul>
  </div>`;
}
actions.print = () => window.print();

export function settings() {
  const p = state.profile, s = state.settings;
  const input = (name, label, value, attrs = '') => `<label class="field">${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
  const select = (name, label, value, options) => `<label class="field">${label}<select name="${name}">${options.map(([v, t]) => `<option value="${v}" ${String(value) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  view().innerHTML = `<div class="page-head"><div><h1>Settings and privacy</h1></div></div>
  <div class="grid">
    <section class="card"><h2>${icon('users')} My details</h2><form data-form="profile">
      <div class="cols">${input('name', 'Name', p.name, 'maxlength="60"')}${input('age', 'Age', p.age, 'type="number" min="0" max="120"')}
      ${select('sex', 'Sex', p.sex, [['', 'Not stated'], ['female', 'Female'], ['male', 'Male'], ['other', 'Other']])}
      ${select('bloodGroup', 'Blood group', p.bloodGroup, ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map(x => [x, x || 'Not known']))}</div>
      ${input('conditions', 'Health conditions', p.conditions, 'maxlength="200" placeholder="Diabetes, BP..."')}
      ${input('allergies', 'Allergies', p.allergies, 'maxlength="200" placeholder="e.g. penicillin"')}
      ${input('doctor', 'Doctor name and phone', p.doctor, 'maxlength="100"')}
      <label class="check"><input type="checkbox" name="shareWithAI" ${p.shareWithAI ? 'checked' : ''}> Let Dadi use my age, conditions, allergies and medicine names when answering (they are sent with each question)</label>
      <button class="btn btn-primary btn-block">Save my details</button></form></section>
    <section class="card"><h2>${icon('settings')} Easy reading and reminders</h2><form data-form="prefs">
      ${select('textSize', 'Text size', s.textSize, [['normal', 'Normal'], ['large', 'Large'], ['xlarge', 'Extra large']])}
      ${select('theme', 'Colours', s.theme, [['light', 'Light'], ['dark', 'Dark']])}
      <div class="cols">${input('waterGoal', 'Water goal (glasses)', s.waterGoal, 'type="number" min="1" max="20"')}${input('walkGoal', 'Walking goal (minutes)', s.walkGoal, 'type="number" min="5" max="180"')}</div>
      <label class="check"><input type="checkbox" name="notify" ${s.notify ? 'checked' : ''}> Show a notification when medicine is due (while the app is open)</label>
      <label class="check"><input type="checkbox" name="speak" ${s.speak ? 'checked' : ''}> Read Dadi's answers aloud automatically</label>
      <label class="check"><input type="checkbox" name="helper" ${s.helper ? 'checked' : ''}> Show Gudiya's help on every page</label>
      <button class="btn btn-primary btn-block">Save</button></form></section>
    <section class="card"><h2>${icon('file')} My data and privacy</h2>
      <ul class="small"><li>Records stay in this browser. There is no account.</li>
      <li>Questions and uploads you send to Dadi are processed by an AI company (Groq) and are not saved by this app's server.</li>
      <li>To ground answers, only a topic or medicine name is sent to MedlinePlus or openFDA.</li>
      <li>Family sharing is off unless you turn it on.</li>
      <li>Anyone who can unlock this phone can read your records.</li>
      <li>Clearing browser data deletes everything, so keep a backup.</li></ul>
      <div class="row"><button class="btn" data-action="export">Download backup</button>
        <label class="btn">Restore backup<input type="file" accept="application/json" data-change="import" hidden></label>
        <button class="btn btn-danger" data-action="wipe">Delete all my data</button></div>
      <p class="small muted">The backup is a plain file with your health information (photos not included). Keep it private.</p>
    </section>
    <section class="card"><div class="about"><span class="dadi-face happy" aria-hidden="true"></span><h2>About</h2></div>
      <p>Dadi Ki Dawai gives reminders, record keeping and general health information. It is not a doctor or a medical device, and it does not diagnose or prescribe.</p>
      <p class="small muted">Information sources: MedlinePlus, openFDA / DailyMed, WHO, NHS, ICMR-NIN. AI answers can still be wrong.</p></section>
  </div>`;
}

actions.theme = () => {
  state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  applySettings();
  save();
};

export const applySettings = () => {
  document.documentElement.dataset.size = state.settings.textSize;
  document.documentElement.dataset.theme = state.settings.theme;
};
forms.profile = f => {
  update(s => { for (const k of ['name', 'age', 'sex', 'bloodGroup', 'conditions', 'allergies', 'doctor']) s.profile[k] = f.elements[k].value.trim(); s.profile.shareWithAI = f.shareWithAI.checked; });
  toast('Saved.');
};
forms.prefs = async f => {
  let notify = f.notify.checked;
  if (notify && window.Notification?.permission !== 'granted') {
    notify = window.Notification ? (await Notification.requestPermission()) === 'granted' : false;
    if (!notify) toast('Notifications are blocked. Use calendar alarms from the Medicines page instead.');
  }
  Object.assign(state.settings, { textSize: f.textSize.value, theme: f.theme.value, notify, speak: f.speak.checked, helper: f.helper.checked, waterGoal: Number(f.waterGoal.value) || 8, walkGoal: Number(f.walkGoal.value) || 30 });
  applySettings();
  save();
  settings();
  redecorate();
  toast('Saved.');
};
actions.export = () => {
  const { family, ...data } = state; // sharing secrets never leave the device in a backup
  download(`dadi-backup-${dayKey()}.json`, JSON.stringify(data), 'application/json');
};
export async function restore(file) {
  if (!file || !confirm('Replace everything on this device with the backup?')) return;
  try {
    const family = state.family;
    importData({ ...JSON.parse(await file.text()), family });
    applySettings();
    toast('Backup restored.');
  } catch (e) { toast(e.message.startsWith('This is not') ? e.message : 'That file could not be read.'); }
}
actions.wipe = async () => {
  if (!confirm('Delete all medicines, records and chats from this device? This cannot be undone.')) return;
  try { await stopSharing(); }
  catch { if (!confirm('The family link could not be removed from the server (it expires after 30 days without updates). Delete local data anyway?')) return; }
  await wipe();
  applySettings();
  location.hash = '#/today';
  location.reload();
};
