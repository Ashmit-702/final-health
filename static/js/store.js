// All personal data lives in this browser: structured data in localStorage,
// photos and PDFs in IndexedDB. Nothing here talks to the server.
const KEY = 'dadi_v2';

const defaults = () => ({
  version: 2,
  profile: { name: '', age: '', sex: '', bloodGroup: '', conditions: '', allergies: '', doctor: '', shareWithAI: false },
  contacts: [], meds: [], doses: {}, appts: [], tasks: [], taskDone: {}, daily: {}, vitals: [],
  reports: [], prescriptions: [], chat: [], family: null,
  settings: { lang: 'auto', textSize: 'large', theme: 'light', notify: false, speak: false, helper: true, waterGoal: 8, walkGoal: 30, aiConsent: false },
});

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function merge(saved) {
  const base = defaults();
  const out = { ...base, ...saved };
  out.profile = { ...base.profile, ...saved.profile };
  out.settings = { ...base.settings, ...saved.settings };
  return out;
}

// Carry reminders over from the previous version of the app.
function migrate(data) {
  try {
    const old = JSON.parse(localStorage.getItem('dadi_rem') || 'null');
    if (Array.isArray(old)) {
      data.tasks = old.filter(r => r && r.txt).map(r => ({ id: uid(), text: String(r.txt).slice(0, 120), time: r.time || '' }));
    }
    if (localStorage.getItem('dadi_dark') === '1') data.settings.theme = 'dark';
    ['dadi_rem', 'dadi_chat', 'dadi_dark'].forEach(k => localStorage.removeItem(k));
  } catch { /* nothing to migrate */ }
  return data;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return merge(JSON.parse(raw));
  } catch { /* corrupted data: keep a copy and start clean */
    try { localStorage.setItem(KEY + '_corrupt', localStorage.getItem(KEY)); } catch { /* full */ }
  }
  return migrate(defaults());
}

export let state = load();
const listeners = new Set();
export const onChange = fn => listeners.add(fn);

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    alert('Your phone storage for this app is full. Please export a backup and delete old records.');
  }
  listeners.forEach(fn => fn());
}

export function update(fn) { const result = fn(state); save(); return result; }

export function importData(data) {
  if (!data || data.version !== 2 || !Array.isArray(data.meds)) throw new Error('This is not a Dadi Ki Dawai backup file.');
  state = merge(data);
  save();
}

export async function wipe() {
  localStorage.removeItem(KEY);
  state = defaults();
  await new Promise(resolve => {
    const req = indexedDB.deleteDatabase('dadi_files');
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('dadi_files', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const conn = await db();
  return new Promise((resolve, reject) => {
    const t = conn.transaction('files', mode);
    const req = fn(t.objectStore('files'));
    t.oncomplete = () => { conn.close(); resolve(req.result); };
    t.onerror = () => { conn.close(); reject(t.error); };
  });
}

export const putFile = (id, value) => tx('readwrite', s => s.put(value, id));
export const getFile = id => tx('readonly', s => s.get(id));
export const deleteFile = id => tx('readwrite', s => s.delete(id));
