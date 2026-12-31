// Family contacts and consent-based, end-to-end encrypted sharing.
import { state, update, uid, onChange } from '../store.js';
import { actions, forms, view, $, esc, icon, empty, errorBox, loading, api, toast } from '../ui.js';
import { familySnapshot, GRACE_MIN, nice12 } from '../logic.js';

const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const random = n => b64(crypto.getRandomValues(new Uint8Array(n)));
const importKey = raw => crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);

async function encrypt(data, rawKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(rawKey), new TextEncoder().encode(JSON.stringify(data)));
  return `${b64(iv)}.${b64(cipher)}`;
}
async function decrypt(blob, rawKey) {
  const [iv, cipher] = blob.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await importKey(rawKey), unb64(cipher));
  return JSON.parse(new TextDecoder().decode(plain));
}

const link = f => `${location.origin}/#/care/${f.id}/${f.key}`;

let timer, lastError = '';
export async function syncFamily() {
  const f = state.family;
  if (!f) return;
  try {
    const blob = await encrypt(familySnapshot(state, f.share), f.key);
    if (state.family?.id !== f.id) return; // sharing stopped while encrypting
    await api(`/api/family/${f.id}`, { token: f.token, blob }, 'PUT');
    lastError = '';
  } catch (e) { lastError = e.message; }
  const el = $('#sync-status');
  if (el) el.textContent = lastError ? `Not updated: ${lastError}` : `Updated at ${new Date().toLocaleTimeString('en-IN', { timeStyle: 'short' })}`;
}
onChange(() => { clearTimeout(timer); timer = setTimeout(syncFamily, 1500); });

function missedText() {
  const late = familySnapshot(state, {}).doses.filter(d => !d.status && Date.now() - d.at > GRACE_MIN * 60000 && Date.now() - d.at < 86400000);
  return late.length ? `I have not marked these medicines as taken: ${late.map(d => d.name).join(', ')}. Please check on me.` : 'I am fine. Just checking in from Dadi Ki Dawai.';
}

export function family() {
  const f = state.family;
  view().innerHTML = `
  <div class="page-head"><div><h1>Family care</h1><p>Emergency contacts and sharing with people you trust.</p></div></div>
  <div class="grid">
    <section class="card"><h2>${icon('phone')} Emergency contacts</h2>
      ${state.contacts.length ? `<ul class="list">${state.contacts.map(c => `<li class="item"><span class="grow"><strong>${esc(c.name)}</strong> <span class="muted">${esc(c.relation)}</span><br>${esc(c.phone)}</span>
        <a class="btn btn-small btn-primary" href="tel:${esc(c.phone)}">Call</a>
        <a class="btn btn-small" target="_blank" rel="noopener" href="https://wa.me/${esc(waNumber(c.phone))}?text=${encodeURIComponent(missedText())}">WhatsApp</a>
        <button class="btn btn-small" data-action="contact-delete" data-id="${c.id}">Delete</button></li>`).join('')}</ul>` : empty('users', 'No contacts yet.')}
      <form data-form="contact"><div class="cols">
        <label class="field">Name<input name="name" required maxlength="60"></label>
        <label class="field">Relation<input name="relation" maxlength="40" placeholder="Son, daughter..."></label>
        <label class="field">Phone<input name="phone" type="tel" required pattern="\\+?[0-9 \\-]{3,16}" maxlength="16"></label></div>
        <button class="btn btn-block">Add contact</button></form>
    </section>
    <section class="card"><h2>${icon('users')} Share with family</h2>
      ${f ? `
        <div class="note good"><strong>Sharing is on.</strong> <span id="sync-status">${lastError ? 'Not updated: ' + esc(lastError) : ''}</span></div>
        <p>Send this private link only to people you trust. <strong>Anyone who has it can see what you share.</strong></p>
        <label class="field">Family link<input readonly value="${esc(link(f))}" id="family-link"></label>
        <div class="row"><button class="btn btn-primary" data-action="family-copy">Copy link</button>
          <a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('My medicine status (private link): ' + link(f))}">Send on WhatsApp</a>
          <button class="btn btn-caution" data-action="family-stop">Stop sharing</button></div>
        <p class="small muted">Your family sees updates only after your app has been opened and is online.</p>`
      : `
        <p>A family member can see your medicines and whether each dose was marked. It is encrypted on this phone, so our server cannot read it.</p>
        <ol class="steps"><li>Choose what to share</li><li>Send the private link to someone you trust</li><li>Stop sharing whenever you like</li></ol>
        <form data-form="share">
          <p><strong>Always shared:</strong> your name, medicine list and whether doses were marked.</p>
          <label class="check"><input type="checkbox" name="medical"> Also share medical details and emergency contacts</label>
          <label class="check"><input type="checkbox" name="appts"> Also share appointments</label>
          <label class="check"><input type="checkbox" name="consent" required> I am the person whose information this is (or they asked me to set it up), and I agree to share it.</label>
          <button class="btn btn-primary btn-block">Create private link</button>
        </form>`}
    </section>
  </div>`;
  if (f) syncFamily();
}

const waNumber = phone => { const d = phone.replace(/\D/g, ''); return d.length === 10 ? '91' + d : d; };

forms.contact = f => update(s => { s.contacts.push({ id: uid(), name: f.elements.name.value.trim(), relation: f.relation.value.trim(), phone: f.phone.value.trim() }); });
forms.share = f => {
  if (!crypto.subtle) return toast('Secure sharing needs an https address.');
  update(s => { s.family = { id: random(18), key: random(32), token: random(32), share: { medical: f.medical.checked, appts: f.appts.checked } }; });
  family();
};
actions['contact-delete'] = el => update(s => { s.contacts = s.contacts.filter(c => c.id !== el.dataset.id); });
actions['family-copy'] = () => navigator.clipboard.writeText($('#family-link').value).then(() => toast('Link copied.'), () => $('#family-link').select());
export async function stopSharing() {
  const f = state.family;
  if (!f) return;
  await api(`/api/family/${f.id}`, { token: f.token }, 'DELETE');
  update(s => { s.family = null; });
}
actions['family-stop'] = async () => {
  if (!confirm('Stop sharing? The link will stop working.')) return;
  try { await stopSharing(); toast('Sharing stopped.'); } catch (e) { toast(`Could not stop sharing: ${e.message}`); }
};

// ---------- what the family member sees ----------
let poll;
const notified = new Set();
export const stopCareView = () => clearInterval(poll);

export function careView(id, key) {
  stopCareView();
  view().innerHTML = `<div class="page-head"><div><h1>Family view</h1><p>Read only. Shared with you by your family member.</p></div>
    <button class="btn" data-action="care-notify">Alert me about unmarked doses</button></div><div id="care" class="stack">${loading('Opening...')}</div>`;
  const load = async () => {
    const box = $('#care');
    if (!box) return stopCareView();
    try {
      const record = await api(`/api/family/${encodeURIComponent(id)}`, null, 'GET');
      renderCare(box, await decrypt(record.blob, key), record.updated * 1000);
    } catch (e) {
      box.innerHTML = errorBox(e.status === 404 ? 'Nothing is shared right now. Sharing may have stopped, or their app needs to be opened again.'
        : e.name === 'OperationError' || e.name === 'DataError' ? 'This link is incomplete. Ask for it again.' : e.message);
    }
  };
  load();
  poll = setInterval(load, 60000);
}

function renderCare(box, data, updated) {
  const now = Date.now(), start = new Date().setHours(0, 0, 0, 0), end = start + 86400000;
  const today = data.doses.filter(d => d.at >= start && d.at < end);
  const overdue = data.doses.filter(d => !d.status && now - d.at > GRACE_MIN * 60000 && d.at >= start);
  overdue.forEach(d => {
    if (notified.has(d.id)) return;
    notified.add(d.id);
    if (window.Notification?.permission === 'granted') {
      navigator.serviceWorker?.ready.then(r => r.showNotification('Medicine not marked', { body: `${data.name}: ${d.name}`, tag: d.id, icon: '/static/icons/icon-192.png' }));
    }
  });
  const stale = now - updated > 12 * 3600000;
  const label = d => d.status === 'taken' ? '<span class="badge good">Taken</span>' : d.status === 'skipped' ? '<span class="badge">Skipped</span>'
    : now - d.at > GRACE_MIN * 60000 ? '<span class="badge warn">Not marked</span>' : '<span class="badge">Upcoming</span>';
  const m = data.medical;
  box.innerHTML = `
    <div class="note ${stale ? 'warn' : ''}"><strong>${esc(data.name)}</strong>. Last update: ${new Date(updated).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.
      ${stale ? 'This is old, so doses may have been taken without showing here. Please call to check.' : ''}</div>
    ${overdue.length ? `<div class="note bad"><strong>${overdue.length} dose(s) not marked as taken today.</strong> They may have forgotten to tick it; a phone call is the best check.</div>` : ''}
    <section class="card"><h2>Today</h2>${today.length ? `<ul class="list">${today.map(d => `<li class="item"><span class="time">${new Date(d.at).toLocaleTimeString('en-IN', { timeStyle: 'short' })}</span><span class="grow">${esc(d.name)}</span>${label(d)}</li>`).join('')}</ul>` : '<p class="muted">No doses scheduled today.</p>'}</section>
    <section class="card"><h2>Medicines</h2><ul>${data.meds.map(x => `<li><strong>${esc(x.name)}</strong> ${esc(x.strength)} ${esc(x.dose)} · ${x.asNeeded ? 'when needed' : x.times.map(nice12).join(', ')} ${esc(x.food)}</li>`).join('')}</ul></section>
    ${m ? `<section class="card"><h2>Medical information</h2><table>${[['Age', m.age], ['Blood group', m.bloodGroup], ['Conditions', m.conditions], ['Allergies', m.allergies], ['Doctor', m.doctor]].map(r => `<tr><th>${r[0]}</th><td>${esc(r[1] || 'not given')}</td></tr>`).join('')}</table></section>` : ''}
    ${data.contacts.length ? `<section class="card"><h2>Emergency contacts</h2><ul>${data.contacts.map(c => `<li>${esc(c.name)} (${esc(c.relation)}): <a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></li>`).join('')}</ul></section>` : ''}
    ${data.appts.length ? `<section class="card"><h2>Appointments</h2><ul>${data.appts.map(a => `<li>${esc(a.date)} ${nice12(a.time)} ${esc(a.title)} ${esc(a.place)}</li>`).join('')}</ul></section>` : ''}
    <p class="small muted">Alerts work only while this page stays open.</p>`;
}

actions['care-notify'] = async () => {
  if (!window.Notification) return toast('This browser cannot show alerts.');
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? 'Alerts on. Keep this page open.' : 'Alerts were not allowed.');
};
