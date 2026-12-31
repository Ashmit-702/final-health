// Schedule, history, safety checks, prescription reading and medicine information.
import { state, update, uid, putFile } from '../store.js';
import { actions, forms, view, $, esc, icon, empty, errorBox, loading, dialog, closeDialog, api, toast, markdown, aiConsent, fileToDataUrl, download } from '../ui.js';
import { dayKey, addDays, dosesFor, daysOfStock, nice12, buildCalendar } from '../logic.js';
import { medicineWarnings, markDose } from './today.js';

let infoResult = '';
let pending = null; // prescription lines waiting for the user to check

function medCard(m) {
  const stock = daysOfStock(m);
  const when = m.asNeeded ? ['Only when needed'] : [...(m.weekly ? ['Weekly'] : []), ...m.times.map(nice12)];
  return `<li class="item"><span class="pill-tile">${icon('pill')}</span><span class="grow"><strong>${esc(m.name)}</strong> ${esc(m.strength)}<br>
      <span class="small">${esc([m.food, m.doseText].filter(Boolean).join(' · '))}</span><br>${when.map(t => `<span class="time-chip">${esc(t)}</span>`).join('')}
      ${m.notes ? `<br><span class="small muted">${esc(m.notes)}</span>` : ''}
      ${stock !== null ? `<br><span class="badge ${stock <= 5 ? 'warn' : ''}">${esc(m.stock)} left · about ${stock} days</span>` : ''}</span>
    <span class="med-actions">${m.asNeeded ? `<button class="btn btn-primary btn-small" data-action="med-sos" data-id="${m.id}">Took one now</button>` : ''}
    <button class="btn btn-small" data-action="med-info-for" data-name="${esc(m.name)}">About</button>
    <button class="btn btn-small" data-action="med-edit" data-id="${m.id}">Edit</button>
    <button class="btn btn-small" data-action="med-stop" data-id="${m.id}">Finished</button></span></li>`;
}

export function medForm(m = {}) {
  const times = (m.times || ['08:00']).join(', ');
  dialog(m.id ? 'Edit medicine' : 'Add medicine', `
    <p class="note">Enter it exactly as your doctor wrote it. This app never decides your dose.</p>
    <form data-form="med">
      <input type="hidden" name="id" value="${esc(m.id || '')}">
      <label class="field">Medicine name<input name="name" required maxlength="100" value="${esc(m.name || '')}" placeholder="e.g. Glycomet"></label>
      <div class="cols">
        <label class="field">Strength<input name="strength" maxlength="40" value="${esc(m.strength || '')}" placeholder="500 mg"></label>
        <label class="field">How much<input name="doseText" maxlength="40" value="${esc(m.doseText || '1 tablet')}"></label>
      </div>
      <label class="field">Times <small>24-hour clock, separated by commas</small><input name="times" value="${esc(times)}" placeholder="08:00, 20:00"></label>
      <div class="cols">
        <label class="field">With food?<select name="food">${['', 'Before food', 'After food', 'With food', 'At bedtime'].map(f => `<option value="${f}" ${m.food === f ? 'selected' : ''}>${f || 'Not stated'}</option>`).join('')}</select></label>
        <label class="field">How often<select name="pattern">
          <option value="daily">Every day</option><option value="weekly" ${m.weekly ? 'selected' : ''}>Once a week (same day as start)</option>
          <option value="sos" ${m.asNeeded ? 'selected' : ''}>Only when needed</option></select></label>
        <label class="field">Start date<input type="date" name="start" value="${esc(m.start || dayKey())}" required></label>
        <label class="field">End date <small>if a short course</small><input type="date" name="end" value="${esc(m.end || '')}"></label>
        <label class="field">Tablets you have <small>for refill warning</small><input type="number" name="stock" min="0" step="any" value="${esc(m.stock ?? '')}"></label>
        <label class="field">Tablets each time<input type="number" name="perDose" min="0.25" step="0.25" value="${esc(m.perDose || 1)}"></label>
      </div>
      <label class="field">Notes<input name="notes" maxlength="200" value="${esc(m.notes || '')}" placeholder="Doctor, reason..."></label>
      <button class="btn btn-primary btn-block">Save medicine</button>
    </form>`);
}

forms.med = f => {
  const asNeeded = f.pattern.value === 'sos';
  const times = [...new Set(f.times.value.split(',').map(t => t.trim()).filter(Boolean))];
  const bad = times.find(t => !/^([01]?\d|2[0-3]):[0-5]\d$/.test(t));
  if (!asNeeded && (!times.length || bad)) return toast('Please write times like 08:00, 20:00');
  if (f.end.value && f.end.value < f.start.value) return toast('The end date is before the start date.');
  update(s => {
    const med = s.meds.find(m => m.id === f.elements.id.value) || { id: uid(), createdAt: Date.now() };
    Object.assign(med, {
      name: f.elements.name.value.trim(), strength: f.strength.value.trim(), doseText: f.doseText.value.trim(),
      times: asNeeded ? [] : times.map(t => t.padStart(5, '0')).sort(), food: f.food.value, asNeeded, weekly: f.pattern.value === 'weekly',
      start: f.start.value, end: f.end.value, stock: f.stock.value === '' ? '' : Number(f.stock.value), perDose: Number(f.perDose.value) || 1, notes: f.notes.value.trim(),
    });
    if (!s.meds.includes(med)) s.meds.push(med);
  });
  closeDialog();
  toast('Medicine saved.');
};

function historyHtml() {
  const rows = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(new Date(), -i), day = dayKey(date);
    const doses = dosesFor(state, day).filter(d => !['later', 'due'].includes(d.status));
    const extra = Object.keys(state.doses[day] || {}).filter(k => k.includes('@sos-')).map(k => state.meds.find(m => m.id === k.split('@')[0])?.name).filter(Boolean);
    if (!doses.length && !extra.length) continue;
    rows.push(`<tr><th>${date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</th>
      <td>${doses.map(d => `<span class="badge ${d.status === 'taken' ? 'good' : d.status === 'missed' ? 'warn' : ''}">${nice12(d.time)} ${esc(d.med.name)}: ${d.status === 'missed' ? 'not marked' : d.status}</span>`).join(' ')}
      ${extra.map(n => `<span class="badge good">${esc(n)} (when needed)</span>`).join(' ')}</td></tr>`);
  }
  return rows.length ? `<div class="table-wrap"><table>${rows.join('')}</table></div>` : '<p class="muted">Your history will appear here.</p>';
}

export function medicines() {
  const active = state.meds.filter(m => !m.stoppedOn), past = state.meds.filter(m => m.stoppedOn);
  view().innerHTML = `
  <div class="page-head"><div><h1>Medicines</h1><p>Your schedule, safety checks and prescriptions.</p></div>
    <button class="btn btn-primary" data-action="med-add">${icon('plus')} Add medicine</button></div>
  <div class="stack">
    <div id="med-warnings"></div>
    <div id="rx-review">${pending ? reviewHtml() : ''}</div>
    <div class="grid">
      <section class="card"><h2>${icon('pill')} My medicines</h2>
        ${active.length ? `<ul class="list">${active.map(medCard).join('')}</ul>` : empty('pill', 'No medicines added yet.')}
        ${active.length ? `<button class="btn btn-block" data-action="ics">${icon('calendar')} Add alarms to my phone calendar</button>
          <p class="small muted">Reminders inside this app only work while it is open. Calendar alarms ring even when it is closed. Download again after changing medicines.</p>` : ''}
      </section>
      <div class="stack">
        <section class="card"><h2>${icon('camera')} Read a prescription</h2>
          <p class="muted small">Take a clear photo. Dadi lists the medicines and explains short forms like BD or TDS. You check every line before anything is added.</p>
          <label class="drop">${icon('camera')}<strong>Photo or PDF of your prescription</strong><span class="small muted">Tap to choose, or drop a file here</span><input type="file" accept="image/*,application/pdf" data-change="rx-file"></label>
          <div id="rx-status"></div>
        </section>
        <section class="card"><h2>${icon('file')} About a medicine</h2>
          <form data-form="med-info" class="row"><input class="grow" name="name" required maxlength="100" placeholder="e.g. Dolo 650, Metformin" aria-label="Medicine name">
            <button class="btn btn-primary">Look up</button></form>
          <div id="med-info">${infoResult}</div>
        </section>
      </div>
    </div>
    <section class="card"><h2>${icon('calendar')} Last 7 days</h2>${historyHtml()}</section>
    ${past.length ? `<details><summary>Past medicines (${past.length})</summary><ul class="list">${past.map(m => `<li class="item"><span class="grow"><strong>${esc(m.name)}</strong> ${esc(m.strength)}<br>
      <span class="muted small">${esc(m.start)} to ${esc(m.stoppedOn)}</span></span><button class="btn btn-small" data-action="med-delete" data-id="${m.id}">Delete</button></li>`).join('')}</ul></details>` : ''}
  </div>`;
  renderWarnings();
}

async function renderWarnings() {
  const active = state.meds.filter(m => !m.stoppedOn);
  if (active.length < 2) return;
  let r;
  try { r = await medicineWarnings(); } catch { r = null; }
  const box = $('#med-warnings');
  if (!box) return;
  if (!r) { box.innerHTML = '<div class="note warn">Safety check unavailable while offline.</div>'; return; }
  const dup = r.duplicates.map(d => `<div class="note bad"><strong>Same ingredient twice: ${esc(d.ingredient)}</strong><br>
    It is in ${d.medicines.map(esc).join(' and ')}. Taking both can be an overdose. Please ask your doctor or pharmacist before the next dose.</div>`);
  const inter = r.interactions.map(i => `<div class="note ${i.severity === 'major' ? 'bad' : 'warn'}"><strong>${i.severity === 'major' ? 'Important' : 'Caution'}: ${esc(i.a)} + ${esc(i.b)}</strong><br>
    ${esc(i.effect)} Show this to your doctor or pharmacist. Do not stop a medicine on your own.<br>
    <span class="small">Basis: <a href="${esc(i.source.url)}" target="_blank" rel="noopener">${esc(i.source.name)}</a></span></div>`);
  const unknown = r.unrecognised.length ? `<p class="small muted">Not covered by this check: ${r.unrecognised.map(esc).join(', ')}.</p>` : '';
  box.innerHTML = dup.join('') + inter.join('') +
    (dup.length || inter.length ? '' : '<div class="note">No warnings found in our short list.</div>') +
    `<p class="small muted">This checks only common, well-known problems. No warning does not mean a combination is safe; ask your pharmacist.</p>` + unknown;
}

function reviewHtml() {
  return `<section class="card"><h2>Check what Dadi read</h2>
    <p class="note warn">Reading handwriting can go wrong. Compare every line with your paper prescription. If unsure, ask your pharmacist.</p>
    <ul class="list">${pending.items.map((m, i) => `<li class="item"><span class="grow"><strong>${esc(m.name)}</strong> ${esc(m.strength)}<br>
      <span class="small">Written: ${esc([m.frequency, m.instructions, m.duration].filter(Boolean).join(' · ') || 'no timing found')}</span><br>
      <span class="small">Meaning: <strong>${esc([m.decoded.meaning, m.decoded.food].filter(Boolean).join(', ') || 'not recognised, ask your pharmacist')}</strong></span>
      ${m.unclear ? '<br><span class="badge warn">Hard to read: please verify</span>' : ''}</span>
      <button class="btn btn-primary btn-small" data-action="rx-add" data-i="${i}">Check and add</button></li>`).join('')}</ul>
    <button class="btn" data-action="rx-done">Done</button></section>`;
}

export async function readPrescription(file, statusEl) {
  if (!file || !(await aiConsent())) return;
  statusEl.innerHTML = loading('Reading your prescription. This can take half a minute.');
  try {
    const dataUrl = await fileToDataUrl(file);
    const { medicines: items } = await api('/api/prescription/read', { file: dataUrl });
    if (!items.length) throw new Error('No medicines could be read. Try a brighter, straight photo.');
    const id = uid();
    await putFile(id, { name: file.name, dataUrl });
    update(s => { s.prescriptions.unshift({ id, date: dayKey(), title: 'Prescription', medicines: items }); });
    pending = { items };
    location.hash = '#/medicines';
    medicines();
    $('#rx-review').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    statusEl.innerHTML = errorBox(e.message);
  }
}

export async function lookup(name) {
  if (!(await aiConsent())) return;
  const show = html => { infoResult = html; const box = $('#med-info'); if (box) box.innerHTML = html; };
  show(loading(`Looking up ${name}...`));
  try {
    const r = await api('/api/medicines/info', { name, language: state.settings.lang });
    const official = r.labels.map(l => `<details><summary>Official label text: ${esc(l.ingredient)}</summary>
      ${Object.entries(l.sections).filter(x => x[1]).map(([k, v]) => `<h3>${esc(k.replace(/_/g, ' '))}</h3><p class="small">${esc(v)}</p>`).join('')}
      <p class="small"><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.publisher)}</a></p></details>`).join('');
    show(`<h3>${esc(r.name)}</h3>${r.ingredients.length ? `<p class="small muted">Ingredient: ${r.ingredients.map(esc).join(', ')}</p>` : ''}
      ${r.grounded ? '<p class="badge good">Based on an official US drug label</p>' : '<p class="note warn">No official label was found for this name. Treat this as unverified and confirm with a pharmacist.</p>'}
      ${r.ai_error ? errorBox(r.ai_error) : ''}<div>${markdown(r.reply)}</div>${official}`);
  } catch (e) {
    show(errorBox(e.message));
  }
  $('#med-info')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

forms['med-info'] = f => lookup(f.elements.name.value.trim());
actions['med-info-for'] = el => lookup(el.dataset.name);
actions['med-add'] = () => medForm();
actions['med-edit'] = el => medForm(state.meds.find(m => m.id === el.dataset.id));
actions['med-stop'] = el => {
  if (confirm('Move this to past medicines? Only do this if your course is over or your doctor stopped it.'))
    update(s => { s.meds.find(m => m.id === el.dataset.id).stoppedOn = dayKey(); });
};
actions['med-delete'] = el => { if (confirm('Delete this medicine and remove it from history?')) update(s => { s.meds = s.meds.filter(m => m.id !== el.dataset.id); }); };
actions['med-sos'] = el => { markDose(dayKey(), `${el.dataset.id}@sos-${Date.now()}`, 'taken'); toast('Noted.'); };
actions.ics = () => download('dadi-medicine-alarms.ics', buildCalendar(state), 'text/calendar');
actions['rx-add'] = el => {
  const m = pending.items[Number(el.dataset.i)];
  medForm({
    name: m.name === '[unclear]' ? '' : m.name, strength: m.strength, food: m.decoded.food,
    times: m.decoded.times.length ? m.decoded.times : [], asNeeded: m.decoded.code === 'SOS', weekly: m.decoded.code === 'WEEKLY',
    notes: [m.frequency, m.instructions, m.duration].filter(Boolean).join(' · ').slice(0, 200),
  });
};
actions['rx-done'] = () => { pending = null; medicines(); };
