// Pure functions: no DOM, no storage. Tested with `node --test`.
export const GRACE_MIN = 60;

export const pad = n => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const atTime = (day, time) => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
};
export const nice12 = time => {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};

export function isScheduledOn(med, day) {
  if (med.asNeeded || !med.times?.length) return false;
  if (med.start && day < med.start) return false;
  if (med.end && day > med.end) return false;
  if (med.stoppedOn && day >= med.stoppedOn) return false;
  if (med.weekly) return atTime(day, '12:00').getDay() === atTime(med.start, '12:00').getDay();
  return true;
}

export function dosesFor(state, day, now = new Date()) {
  const log = state.doses[day] || {};
  const out = [];
  for (const med of state.meds) {
    if (!isScheduledOn(med, day)) continue;
    for (const time of med.times) {
      const key = `${med.id}@${time}`;
      const due = atTime(day, time);
      // A medicine added at 3 PM has not "missed" its 8 AM dose that day.
      if (!log[key] && med.createdAt && due.getTime() < med.createdAt - GRACE_MIN * 60000) continue;
      let status = log[key]?.status;
      if (!status) {
        const late = (now - due) / 60000;
        status = late > GRACE_MIN ? 'missed' : late >= 0 ? 'due' : 'later';
      }
      out.push({ key, med, time, due, status });
    }
  }
  return out.sort((a, b) => a.time.localeCompare(b.time) || a.med.name.localeCompare(b.med.name));
}

export function adherence(state, days = 7, now = new Date()) {
  let taken = 0, total = 0;
  for (let i = 0; i < days; i++) {
    for (const d of dosesFor(state, dayKey(addDays(now, -i)), now)) {
      if (d.status === 'later' || d.status === 'due') continue;
      total++;
      if (d.status === 'taken') taken++;
    }
  }
  return { taken, total, percent: total ? Math.round((taken / total) * 100) : null };
}

export function daysOfStock(med) {
  if (med.stock === '' || med.stock == null || med.asNeeded || !med.times?.length) return null;
  const perWeek = med.times.length * (med.weekly ? 1 : 7) * (Number(med.perDose) || 1);
  return perWeek ? Math.floor((Number(med.stock) * 7) / perWeek) : null;
}

export function vitalStatus(v) {
  const a = Number(v.v1), b = Number(v.v2);
  const r = (level, text) => ({ level, text });
  switch (v.type) {
    case 'bp':
      if (a >= 180 || b >= 120) return r('bad', 'Very high. Rest 5 minutes and check again. If still this high, contact a doctor now. With chest pain, breathlessness, weakness or blurred vision, call 112.');
      if (a >= 140 || b >= 90) return r('warn', 'Above the usual range. Note it and tell your doctor.');
      if (a < 90 || b < 60) return r('warn', 'Low. If you feel dizzy or faint, lie down and contact a doctor.');
      return r('good', a >= 120 || b >= 80 ? 'Slightly above ideal.' : 'In the usual range.');
    case 'sugar':
      if (a < 70) return r('bad', 'Low sugar. Take glucose, sugar or juice now if able to swallow, recheck in 15 minutes. If drowsy or confused, call 112.');
      if (a > 300) return r('bad', 'Very high. Contact your doctor today. With vomiting, deep breathing or confusion, call 112.');
      if (v.context === 'fasting') return a >= 126 ? r('warn', 'High for a fasting reading.') : a >= 100 ? r('warn', 'Slightly high for fasting.') : r('good', 'In the usual fasting range.');
      return a >= 200 ? r('warn', 'High.') : a >= 140 ? r('warn', 'Slightly high after food.') : r('good', 'In the usual range.');
    case 'spo2':
      if (a < 92) return r('bad', 'Low oxygen. Sit upright and check again. If it stays low or breathing is hard, call 112.');
      return a < 95 ? r('warn', 'Slightly low. Check again and watch your breathing.') : r('good', 'In the usual range.');
    case 'pulse':
      if (a < 45 || a > 130) return r('bad', 'Far outside the usual resting range. Contact a doctor now; call 112 if faint or in pain.');
      return a < 60 || a > 100 ? r('warn', 'Outside the usual resting range of 60 to 100.') : r('good', 'In the usual resting range.');
    case 'temp':
      if (a >= 103) return r('bad', 'High fever. Contact a doctor today.');
      if (a < 95) return r('bad', 'Very low temperature. Warm up and contact a doctor now.');
      return a >= 100.4 ? r('warn', 'Fever.') : r('good', 'In the usual range.');
    default:
      return r('', '');
  }
}

// Indian (Asian) BMI cut-offs.
export function bmi(heightCm, weightKg) {
  const h = Number(heightCm) / 100, w = Number(weightKg);
  if (!(h >= 0.9 && h <= 2.5 && w >= 20 && w <= 300)) return null;
  const value = Math.round((w / (h * h)) * 10) / 10;
  const category = value < 18.5 ? 'Underweight' : value < 23 ? 'Healthy range' : value < 25 ? 'Overweight' : 'Obese range';
  return { value, category, low: Math.round(18.5 * h * h), high: Math.round(22.9 * h * h) };
}

const icsText = s => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, '\\$&');
const icsStamp = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

// Calendar file so the phone's own alarm rings even when this app is closed.
export function buildCalendar(state, now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dadi Ki Dawai//EN'];
  const event = (uidValue, start, title, note, rule) => {
    lines.push('BEGIN:VEVENT', `UID:${uidValue}@dadikidawai`, `DTSTAMP:${icsStamp(now)}`, `DTSTART:${icsStamp(start)}`,
      'DURATION:PT10M', `SUMMARY:${icsText(title)}`);
    if (note) lines.push(`DESCRIPTION:${icsText(note)}`);
    if (rule) lines.push(rule);
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
  };
  const today = dayKey(now);
  for (const med of state.meds) {
    if (med.asNeeded || med.stoppedOn || (med.end && med.end < today)) continue;
    const first = med.start && med.start > today && !med.weekly ? med.start : med.weekly ? med.start : today;
    const until = med.end ? `;UNTIL=${med.end.replace(/-/g, '')}T235959` : '';
    for (const time of med.times || []) {
      event(`${med.id}-${time.replace(':', '')}`, atTime(first, time), `Medicine: ${med.name} ${med.strength || ''}`.trim(),
        [med.doseText, med.food].filter(Boolean).join(', '), `RRULE:FREQ=${med.weekly ? 'WEEKLY' : 'DAILY'}${until}`);
    }
  }
  for (const a of state.appts) {
    if (a.date >= today) event(a.id, atTime(a.date, a.time || '09:00'), `Appointment: ${a.title}`, [a.place, a.notes].filter(Boolean).join(', '));
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

// What family members receive. Absolute times keep it independent of time zones.
export function familySnapshot(state, share, now = new Date()) {
  const doses = [];
  for (let i = -1; i <= 7; i++) {
    for (const d of dosesFor(state, dayKey(addDays(now, i)), now)) {
      doses.push({ id: `${dayKey(d.due)}|${d.key}`, at: d.due.getTime(), name: `${d.med.name} ${d.med.strength || ''}`.trim(),
        status: ['taken', 'skipped'].includes(d.status) ? d.status : '' });
    }
  }
  const p = state.profile;
  return {
    name: p.name || 'Your family member', sentAt: now.getTime(), doses,
    meds: state.meds.filter(m => !m.stoppedOn).map(m => ({ name: m.name, strength: m.strength, dose: m.doseText, times: m.times, food: m.food, asNeeded: m.asNeeded })),
    medical: share.medical ? { age: p.age, bloodGroup: p.bloodGroup, conditions: p.conditions, allergies: p.allergies, doctor: p.doctor } : null,
    contacts: share.medical ? state.contacts.map(c => ({ name: c.name, relation: c.relation, phone: c.phone })) : [],
    appts: share.appts ? state.appts.filter(a => a.date >= dayKey(now)).map(a => ({ title: a.title, date: a.date, time: a.time, place: a.place })) : [],
  };
}

// What makes the tulsi plant grow today. Skipped doses are not held against
// anyone: a doctor may have told them to skip.
export function gardenSteps(state, now = new Date()) {
  const day = dayKey(now), d = state.daily[day] || {}, doses = dosesFor(state, day, now);
  const waiting = doses.some(x => x.status === 'due' || x.status === 'missed');
  const marked = doses.some(x => x.status === 'taken' || x.status === 'skipped');
  return [
    ...(doses.length ? [{ label: 'Medicines marked', icon: 'pill', done: marked && !waiting }] : []),
    { label: 'Water', icon: 'drop', done: (d.water || 0) >= state.settings.waterGoal },
    { label: 'Walking', icon: 'walk', done: (d.walk || 0) >= state.settings.walkGoal },
    { label: 'A healthy habit', icon: 'check', done: Object.values(d.habits || {}).some(Boolean) },
    { label: 'Told Dadi your mood', icon: 'smile', done: Boolean(d.mood) },
  ];
}
