// Routing, event delegation and reminders.
import { state, onChange } from './store.js';
import { actions, forms, view, $, toast, closeDialog, speak } from './ui.js';
import { dayKey, dosesFor, nice12 } from './logic.js';
import { today } from './views/today.js';
import { medicines, readPrescription } from './views/medicines.js';
import { ask } from './views/ask.js';
import { records, readReportFile, vitalTypeChanged } from './views/records.js';
import { wellness } from './views/wellness.js';
import { family, careView, stopCareView, syncFamily } from './views/care.js';
import { more, appointments, summary, settings, applySettings, restore } from './views/more.js';
import { firstaid } from './views/firstaid.js';
import { help } from './views/help.js';
import { decorate, endTour } from './guide.js';

const routes = { today, medicines, ask, records, wellness, family, more, appointments, summary, settings, firstaid, help };
const show = name => { routes[name](); decorate(name, view()); };
let current = 'today';
let entering;

function route(moved = true) {
  if (location.hash && !location.hash.startsWith('#/')) return; // in-page anchor such as "skip to content"
  const [, name = 'today', ...args] = location.hash.split('/');
  stopCareView();
  closeDialog();
  endTour();
  current = routes[name] || name === 'care' ? name : 'today';
  document.querySelectorAll('[data-nav]').forEach(a => {
    const on = a.dataset.nav === current;
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  document.body.dataset.section = current;
  movePill();
  if (current === 'care') careView(args[0], args[1]);
  else show(current);
  if (moved) {
    window.scrollTo(0, 0);
    view().classList.remove('enter');
    void view().offsetWidth;
    view().classList.add('enter');
    clearTimeout(entering);
    entering = setTimeout(() => view().classList.remove('enter'), 900);
  }
}

function movePill() {
  const nav = $('.nav');
  const link = nav.querySelector('[aria-current=page]');
  const pill = $('.nav-pill');
  // Ask Dadi has its own highlight; hidden links have no size.
  const show = link && link.offsetWidth && link.dataset.nav !== 'ask';
  pill.style.setProperty('--w', show ? `${link.offsetWidth}px` : '0px');
  pill.style.setProperty('--h', show ? `${link.offsetHeight}px` : '0px');
  if (show) {
    pill.style.setProperty('--x', `${link.offsetLeft}px`);
    pill.style.setProperty('--y', `${link.offsetTop}px`);
  }
}
window.addEventListener('resize', movePill);
// Text size changes move the links too.
new ResizeObserver(movePill).observe(document.querySelector('.nav'));

// Redraw after data changes, but never under someone who is typing.
const liveViews = new Set(['today', 'medicines', 'records', 'wellness', 'family', 'appointments']);
let queued = false;
onChange(() => {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    if (!liveViews.has(current)) return;
    const y = window.scrollY;
    const open = [...document.querySelectorAll('#view details')].map(d => d.open);
    show(current);
    document.querySelectorAll('#view details').forEach((d, i) => { if (open[i] !== undefined) d.open = open[i]; });
    window.scrollTo(0, y);
  });
});

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  if (el.dataset.action === 'close-dialog') return closeDialog();
  actions[el.dataset.action]?.(el, e);
});
document.addEventListener('submit', e => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  forms[form.dataset.form]?.(form);
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const file = el.files?.[0];
  switch (el.dataset.change) {
    case 'rx-file': readPrescription(file, $('#rx-status')); break;
    case 'report-file': readReportFile(file); break;
    case 'vital-type': vitalTypeChanged(el); break;
    case 'import': restore(file); break;
    case 'lang': state.settings.lang = el.value; import('./store.js').then(s => s.save()); break;
  }
});

// Reminders while the app is open. Calendar export covers the closed case.
const reminded = new Set(JSON.parse(sessionStorage.getItem('dadi_reminded') || '[]'));
function checkReminders() {
  const day = dayKey();
  const due = dosesFor(state, day).filter(d => d.status === 'due' && !reminded.has(`${day}|${d.key}`));
  if (!due.length) return;
  due.forEach(d => reminded.add(`${day}|${d.key}`));
  sessionStorage.setItem('dadi_reminded', JSON.stringify([...reminded].slice(-100)));
  const text = `Time for: ${due.map(d => `${d.med.name} (${nice12(d.time)})`).join(', ')}`;
  toast(text, 15000);
  if (state.settings.speak) speak(text);
  if (state.settings.notify && window.Notification?.permission === 'granted') {
    navigator.serviceWorker?.ready.then(r => r.showNotification('Medicine time', { body: text, icon: '/static/icons/icon-192.png', tag: 'dose' }));
  }
}

let shownDay = dayKey();
setInterval(() => {
  checkReminders();
  if (current === 'today' && !document.activeElement?.matches('input,textarea,select') && !$('#dialog').open) {
    if (dayKey() !== shownDay) shownDay = dayKey();
    show('today');
  }
}, 60000);

window.addEventListener('hashchange', () => route());
window.addEventListener('offline', () => toast('You are offline. Medicines and records still work.'));
document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkReminders(); syncFamily(); } });

applySettings();
if (location.hash && !location.hash.startsWith('#/')) location.hash = '#/today';
route();
checkReminders();
syncFamily();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
