// Lab reports, prescriptions, vital readings: searchable and compared over time.
import { state, update, uid, putFile, getFile, deleteFile } from '../store.js';
import { actions, forms, view, $, esc, icon, empty, errorBox, loading, dialog, api, markdown, aiConsent, fileToDataUrl, toast } from '../ui.js';
import { dayKey, vitalStatus } from '../logic.js';

let draft = { text: '', file: null, title: '' };
let openReport = '';

const VITALS = { bp: ['Blood pressure', 'mmHg'], sugar: ['Blood sugar', 'mg/dL'], pulse: ['Pulse', 'bpm'], spo2: ['Oxygen (SpO2)', '%'], temp: ['Temperature', '°F'], weight: ['Weight', 'kg'] };
const vitalText = v => v.type === 'bp' ? `${v.v1}/${v.v2}` : `${v.v1}`;

const rangeText = v => v.low != null && v.high != null ? `${v.low} to ${v.high}` : v.high != null ? `below ${v.high}` : v.low != null ? `above ${v.low}` : 'not available';
const statusBadge = s => ({ high: '<span class="badge warn">High ▲</span>', low: '<span class="badge warn">Low ▼</span>', normal: '<span class="badge good">In range</span>' }[s] || '<span class="badge">Not judged</span>');

// Previous result for the same test with the same unit.
function previous(report, value) {
  const older = state.reports.filter(r => r.id !== report.id && r.date <= report.date).sort((a, b) => b.date.localeCompare(a.date));
  for (const r of older) {
    const hit = r.values.find(v => v.key === value.key && (v.unit || '').toLowerCase() === (value.unit || '').toLowerCase());
    if (hit) return { ...hit, date: r.date };
  }
  return null;
}

// Picture of where a value sits against its range. The status text carries the meaning.
function rangeBar(v) {
  if (v.low == null && v.high == null) return '';
  const low = v.low ?? 0, high = v.high ?? v.low * 2;
  const span = (high - low) || Math.abs(high) || 1;
  const min = v.low == null ? 0 : low - span / 2, max = v.high == null ? high : high + span / 2;
  const at = n => Math.round(Math.min(100, Math.max(0, ((n - min) / (max - min || 1)) * 100)));
  const from = v.low == null ? 0 : at(low), to = v.high == null ? 100 : at(high);
  return `<span class="range" aria-hidden="true"><i style="left:${from}%;width:${to - from}%"></i><b style="left:${at(v.value)}%"></b></span>`;
}

function reportHtml(r) {
  const flagged = r.values.filter(v => v.status === 'high' || v.status === 'low').length;
  const rows = r.values.map(v => {
    const p = previous(r, v);
    const diff = p ? Math.round((v.value - p.value) * 100) / 100 : 0;
    return `<tr><th>${esc(v.name)}<br><span class="small muted">${esc(v.about)}</span></th>
      <td><strong>${esc(v.value)}</strong> ${esc(v.unit)}<br>${statusBadge(v.status)}${rangeBar(v)}</td>
      <td data-label="Normal range">${esc(rangeText(v))}<br><span class="small muted">${v.basis === 'report' ? 'from your report' : v.basis === 'general' ? 'general adult range' : ''}</span></td>
      <td data-label="Change" class="small">${p ? `${diff > 0 ? '▲ up ' + diff : diff < 0 ? '▼ down ' + -diff : 'no change'}<br><span class="muted">was ${esc(p.value)} on ${esc(p.date)}</span>` : '<span class="muted">first record</span>'}</td></tr>`;
  }).join('');
  return `<details ${openReport === r.id ? 'open' : ''}><summary>${esc(r.date)} · ${esc(r.title)} ${flagged ? `<span class="badge warn">${flagged} outside range</span>` : '<span class="badge good">all in range or not judged</span>'}</summary>
    ${r.method === 'basic' ? '<p class="note warn">Read without AI: only simple lines were picked up. Compare with your report.</p>' : ''}
    <div class="table-wrap"><table class="report-table"><tr><th>Test</th><th>Your value</th><th>Normal range</th><th>Change</th></tr>${rows}</table></div>
    ${r.summary ? `<h3>In plain words</h3>${markdown(r.summary)}` : ''}
    <p class="small muted">Ranges differ between labs, ages and conditions. Only your doctor can say what these mean for you.</p>
    <div class="row">${r.fileId ? `<button class="btn btn-small" data-action="file-view" data-id="${r.fileId}">View original</button>` : ''}
    <button class="btn btn-small" data-action="report-delete" data-id="${r.id}">Delete</button></div></details>`;
}

export function records() {
  const reports = [...state.reports].sort((a, b) => b.date.localeCompare(a.date));
  view().innerHTML = `
  <div class="page-head"><div><h1>Health records</h1><p>Stored only on this device.</p></div></div>
  <div class="stack">
    <div class="grid">
      <section class="card"><h2>${icon('file')} Understand a lab report</h2>
        <label class="drop">${icon('camera')}<strong>Photo or PDF of the report</strong><span class="small muted">Tap to choose, or drop a file here</span><input type="file" accept="image/*,application/pdf" data-change="report-file"></label>
        <div id="report-status"></div>
        <form data-form="report">
          <label class="field">Report text <small>check it against your paper, or type values one per line</small>
            <textarea name="text" id="report-text" maxlength="12000" required placeholder="Haemoglobin: 10.2 g/dL (12-15)&#10;HbA1c: 7.1 %&#10;TSH: 6.5 mIU/L">${esc(draft.text)}</textarea></label>
          <div class="cols"><label class="field">Name this report<input name="title" maxlength="60" value="${esc(draft.title || 'Blood test')}"></label>
            <label class="field">Test date<input type="date" name="date" max="${dayKey()}" value="${dayKey()}"></label></div>
          <button class="btn btn-primary btn-block">Explain my results</button>
        </form>
      </section>
      <section class="card"><h2>${icon('heart')} My readings</h2>
        <form data-form="vital">
          <label class="field">What did you measure?<select name="type" data-change="vital-type">${Object.entries(VITALS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select></label>
          <div class="cols"><label class="field"><span id="v1-label">Upper number</span><input type="number" name="v1" step="any" min="1" max="1000" required></label>
            <label class="field" id="v2-field">Lower number<input type="number" name="v2" step="any" min="1" max="300" required></label>
            <label class="field" id="ctx-field" hidden>When?<select name="context"><option value="fasting">Before food (fasting)</option><option value="after">After food</option></select></label></div>
          <button class="btn btn-block">Save reading</button>
        </form>
        <ul class="list">${state.vitals.slice(0, 8).map(v => { const s = vitalStatus(v); return `<li class="item"><span class="grow"><strong>${VITALS[v.type][0]}: ${esc(vitalText(v))}</strong> ${VITALS[v.type][1]} ${v.context ? '(' + (v.context === 'fasting' ? 'fasting' : 'after food') + ')' : ''}
          <br><span class="small muted">${new Date(v.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
          ${s.level && s.level !== 'good' ? `<br><span class="small">${esc(s.text)}</span>` : ''}</span>
          ${s.level ? `<span class="badge ${s.level}">${s.level === 'good' ? 'OK' : s.level === 'warn' ? 'Watch' : 'Act now'}</span>` : ''}
          <button class="btn btn-small" data-action="vital-delete" data-id="${v.id}">Delete</button></li>`; }).join('')}</ul>
      </section>
    </div>
    <section class="card"><h2>${icon('file')} My reports and prescriptions</h2>
      <label class="field">Search<input type="search" id="record-search" placeholder="e.g. haemoglobin, thyroid, Dolo"></label>
      <div class="stack" id="record-list">
        ${reports.map(r => `<div data-search="${esc((r.title + ' ' + r.date + ' ' + r.values.map(v => v.name + ' ' + v.printed_name).join(' ')).toLowerCase())}">${reportHtml(r)}</div>`).join('')}
        ${state.prescriptions.map(p => `<div data-search="${esc(('prescription ' + p.date + ' ' + p.medicines.map(m => m.name).join(' ')).toLowerCase())}"><details><summary>${esc(p.date)} · Prescription</summary>
          <ul>${p.medicines.map(m => `<li>${esc(m.name)} ${esc(m.strength)} <span class="muted">${esc(m.frequency)} ${esc(m.instructions)}</span></li>`).join('')}</ul>
          <div class="row"><button class="btn btn-small" data-action="file-view" data-id="${p.id}">View original</button>
          <button class="btn btn-small" data-action="rx-delete" data-id="${p.id}">Delete</button></div></details></div>`).join('')}
        ${reports.length || state.prescriptions.length ? '' : empty('file', 'No records yet. Your reports and prescriptions will appear here.')}
      </div>
    </section>
  </div>`;
  // Keep half-typed text when the screen redraws.
  $('#report-text').addEventListener('input', e => { draft.text = e.target.value; });
  $('#record-search').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll('#record-list [data-search]').forEach(el => { el.hidden = !el.dataset.search.includes(q); });
  });
}

export async function readReportFile(file) {
  if (!file || !(await aiConsent())) return;
  const status = $('#report-status');
  status.innerHTML = loading('Reading the file...');
  try {
    const dataUrl = await fileToDataUrl(file);
    const r = await api('/api/documents/read', { file: dataUrl });
    draft = { text: r.text, file: { name: file.name, dataUrl }, title: '' };
    $('#report-text').value = r.text;
    status.innerHTML = `<div class="note warn">Please compare the text below with your report before continuing${r.method === 'photo' ? '; photo reading can make mistakes' : ''}.</div>`;
  } catch (e) {
    status.innerHTML = errorBox(e.message);
  }
}

forms.report = async f => {
  if (!(await aiConsent())) return;
  const status = $('#report-status'), button = f.querySelector('button');
  const text = f.text.value.trim(), title = f.elements.title.value.trim() || 'Report', picked = f.date.value;
  draft.text = text; draft.title = title;
  button.disabled = true;
  status.innerHTML = loading('Dadi is reading your results...');
  try {
    const r = await api('/api/reports/analyse', { text, language: state.settings.lang });
    const id = uid();
    let fileId = '';
    if (draft.file) { fileId = id; await putFile(id, draft.file); }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= dayKey() ? r.date : picked || dayKey();
    update(s => { s.reports.push({ id, date, title, values: r.values, summary: r.summary, method: r.method, fileId }); });
    draft = { text: '', file: null, title: '' };
    openReport = id;
    records();
    $('#record-list details[open]')?.scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    status.innerHTML = errorBox(e.message);
    button.disabled = false;
  }
};

forms.vital = f => {
  const type = f.type.value;
  const entry = { id: uid(), type, v1: Number(f.v1.value), v2: type === 'bp' ? Number(f.v2.value) : null, context: type === 'sugar' ? f.context.value : '', at: Date.now() };
  update(s => { s.vitals.unshift(entry); s.vitals = s.vitals.slice(0, 500); });
  const s = vitalStatus(entry);
  if (s.level === 'bad') dialog('Please take care', `<div class="note bad">${esc(s.text)}</div><a class="btn btn-danger btn-block" href="tel:112">Call 112</a>`);
  else toast(s.text || 'Saved.');
};

export function vitalTypeChanged(select) {
  const type = select.value, bp = type === 'bp';
  $('#v1-label').textContent = bp ? 'Upper number' : `Value (${VITALS[type][1]})`;
  $('#v2-field').hidden = !bp;
  $('#v2-field input').required = bp;
  $('#ctx-field').hidden = type !== 'sugar';
}

actions['vital-delete'] = el => update(s => { s.vitals = s.vitals.filter(v => v.id !== el.dataset.id); });
actions['report-delete'] = async el => {
  if (!confirm('Delete this report?')) return;
  await deleteFile(el.dataset.id);
  update(s => { s.reports = s.reports.filter(r => r.id !== el.dataset.id); });
};
actions['rx-delete'] = async el => {
  if (!confirm('Delete this prescription?')) return;
  await deleteFile(el.dataset.id);
  update(s => { s.prescriptions = s.prescriptions.filter(r => r.id !== el.dataset.id); });
};
actions['file-view'] = async el => {
  const file = await getFile(el.dataset.id);
  if (!file) return toast('The original is not saved on this device.');
  dialog(file.name, file.dataUrl.startsWith('data:image/')
    ? `<img class="preview" style="max-height:none" src="${esc(file.dataUrl)}" alt="Original document">`
    : `<a class="btn btn-primary" download="${esc(file.name)}" href="${esc(file.dataUrl)}">Download PDF</a>`);
};
