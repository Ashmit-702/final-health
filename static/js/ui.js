// Small DOM helpers shared by every screen.
import { state, save } from './store.js';

export const view = () => document.getElementById('view');
export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const icon = name => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

export const actions = {};   // data-action="name"
export const forms = {};     // data-form="name"

export function toast(message, ms = 4000) {
  const box = $('#toasts');
  // Never stack repeats or let messages cover the page.
  [...box.children].filter(c => c.textContent === message).forEach(c => c.remove());
  while (box.children.length > 1) box.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), ms);
}

export function dialog(title, html) {
  const dlg = $('#dialog');
  dlg.innerHTML = `<div class="dlg"><div class="dlg-head"><h2>${esc(title)}</h2>
    <button class="btn btn-small" data-action="close-dialog">Close</button></div>${html}</div>`;
  if (!dlg.open) dlg.showModal();
  return dlg;
}
export const closeDialog = () => { const d = $('#dialog'); if (d.open) d.close(); };

export const loading = text => `<div class="loading" role="status"><span class="spinner"></span>${esc(text)}</div><div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div>`;
export const empty = (ico, text, extra = '') => `<div class="empty"><img src="/static/img/gudiya.svg" alt="" width="76" height="124"><p>${esc(text)}</p>${extra}</div>`;
export const ring = (fraction, tone, ico) => {
  const pct = Math.round(Math.min(1, Math.max(0, fraction || 0)) * 100);
  return `<span class="ring" style="--tone:var(--${tone})" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27"/><circle class="${pct ? '' : 'zero'}" cx="32" cy="32" r="27" pathLength="100" stroke-dasharray="${pct} 100"/></svg>${icon(ico)}</span>`;
};
export const errorBox = message => `<div class="note bad" role="alert">${esc(message)}</div>`;

export async function api(path, body, method = 'POST') {
  let res;
  try {
    res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  } catch {
    throw new Error(navigator.onLine ? 'Could not reach the server. Please try again.' : 'You are offline. This needs the internet.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { data, status: res.status });
  return data;
}

// Asked once, before anything is first sent to the AI service.
export function aiConsent(warning = '') {
  if (state.settings.aiConsent) return Promise.resolve(true);
  return new Promise(resolve => {
    const dlg = dialog('Before Dadi helps', `${warning}
      <p>To answer questions and read photos, what you type or upload is sent through our server to an AI company (Groq) to be processed.</p>
      <ul><li>This app's server does not save it.</li><li>Cover names, phone numbers and ID numbers in photos where you can.</li>
      <li>Voice typing uses your browser's speech service, which may also process audio online.</li>
      <li>Dadi can be wrong. It does not replace a doctor.</li></ul>
      <button class="btn btn-primary btn-block" id="consent-yes">I agree, continue</button>`);
    let agreed = false;
    $('#consent-yes', dlg).onclick = () => { agreed = true; state.settings.aiConsent = true; save(); closeDialog(); };
    dlg.addEventListener('close', () => resolve(agreed), { once: true });
  });
}

// Safe markdown subset: everything is escaped before any tag is added.
export function markdown(text) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)\*(?!\s)([^*]+)\*(?=\W|$)/g, '$1<em>$2</em>');
  let html = '', list = '';
  const close = () => { if (list) { html += `</${list}>`; list = ''; } };
  for (const line of String(text || '').split('\n')) {
    const heading = line.match(/^\s*#{1,4}\s+(.*)/), bullet = line.match(/^\s*[-*•]\s+(.*)/), num = line.match(/^\s*(\d+)[.)]\s+(.*)/);
    if (heading) { close(); html += `<h3>${inline(heading[1])}</h3>`; }
    else if (bullet || num) {
      const tag = bullet ? 'ul' : 'ol';
      if (list !== tag) { close(); list = tag; html += tag === 'ol' ? `<ol start="${Number(num[1])}">` : '<ul>'; }
      html += `<li>${inline(bullet ? bullet[1] : num[2])}</li>`;
    } else if (line.trim()) { close(); html += `<p>${inline(line)}</p>`; }
  }
  close();
  return html;
}

export function emergencyHtml(list) {
  return (list || []).map(e => `<div class="emergency" role="alert"><h3>${icon('alert')} ${esc(e.title)}</h3>
    <p><strong>If this is happening now:</strong> ${esc(e.action)}</p>
    <div class="row">${e.call.map(n => `<a class="btn btn-danger" href="tel:${esc(n)}">${icon('phone')} Call ${esc(n)}</a>`).join('')}</div></div>`).join('');
}

export function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Shrink photos on the phone before upload: faster on slow networks.
export async function fileToDataUrl(file) {
  const read = f => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Could not open that file.'));
    r.readAsDataURL(f);
  });
  if (file.type.startsWith('image/')) {
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.85);
    } catch { /* format the browser cannot decode: send as is */ }
  }
  if (file.size > 6 * 1024 * 1024) throw new Error('That file is too large. Please use one under 6 MB.');
  return read(file);
}

export const VOICE_LANG = { en: 'en-IN', hi: 'hi-IN', hinglish: 'hi-IN', bho: 'hi-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', mr: 'mr-IN', gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN', pa: 'pa-IN' };

export function speak(text, lang) {
  if (!('speechSynthesis' in window)) return toast('This phone cannot read aloud.');
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[#*_`]|\[\d+\]/g, ''));
  // With automatic language, pick a Hindi voice when the text is in Devanagari.
  u.lang = lang || VOICE_LANG[state.settings.lang] || (/[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN');
  u.rate = 0.9;
  speechSynthesis.speak(u);
}
