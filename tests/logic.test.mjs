import test from 'node:test';
import assert from 'node:assert/strict';
import { dosesFor, adherence, daysOfStock, vitalStatus, bmi, buildCalendar, familySnapshot, dayKey, addDays, gardenSteps } from '../static/js/logic.js';

const now = new Date(2026, 11, 31, 15, 0);
const med = extra => ({ id: 'm1', name: 'Glycomet', strength: '500 mg', times: ['08:00', '20:00'], start: '2026-12-01', createdAt: new Date(2026, 11, 1).getTime(), stock: 10, perDose: 1, ...extra });
const state = extra => ({ meds: [med()], doses: {}, appts: [], contacts: [], profile: { name: 'Kamla', conditions: 'Diabetes' }, ...extra });

test('dose states follow the clock', () => {
  assert.deepEqual(dosesFor(state(), '2026-12-31', now).map(d => d.status), ['missed', 'later']);
  assert.equal(dosesFor(state(), '2026-12-31', new Date(2026, 11, 31, 8, 30))[0].status, 'due');
  const taken = state({ doses: { '2026-12-31': { 'm1@08:00': { status: 'taken' } } } });
  assert.equal(dosesFor(taken, '2026-12-31', now)[0].status, 'taken');
});

test('doses before a medicine was added are not counted as missed', () => {
  const added = state({ meds: [med({ start: '2026-12-31', createdAt: new Date(2026, 11, 31, 14, 0).getTime() })] });
  assert.deepEqual(dosesFor(added, '2026-12-31', now).map(d => d.time), ['20:00']);
});

test('end date, stopped, as-needed and weekly schedules', () => {
  const day = '2026-12-31';
  assert.equal(dosesFor(state({ meds: [med({ end: '2026-12-30' })] }), day, now).length, 0);
  assert.equal(dosesFor(state({ meds: [med({ stoppedOn: day })] }), day, now).length, 0);
  assert.equal(dosesFor(state({ meds: [med({ asNeeded: true })] }), day, now).length, 0);
  const weekly = state({ meds: [med({ weekly: true, start: '2026-12-24' })] });
  assert.equal(dosesFor(weekly, day, now).length, 2);
  assert.equal(dosesFor(weekly, '2026-12-30', now).length, 0);
});

test('adherence and refill estimate', () => {
  const s = state({ doses: { '2026-12-31': { 'm1@08:00': { status: 'taken' } } } });
  assert.deepEqual(adherence(s, 1, now), { taken: 1, total: 1, percent: 100 });
  assert.equal(daysOfStock(med()), 5);
  assert.equal(daysOfStock(med({ stock: '' })), null);
});

test('vital readings and Indian BMI cut-offs', () => {
  assert.equal(vitalStatus({ type: 'bp', v1: 190, v2: 100 }).level, 'bad');
  assert.equal(vitalStatus({ type: 'bp', v1: 118, v2: 76 }).level, 'good');
  assert.equal(vitalStatus({ type: 'sugar', v1: 60 }).level, 'bad');
  assert.equal(vitalStatus({ type: 'sugar', v1: 110, context: 'fasting' }).level, 'warn');
  assert.equal(vitalStatus({ type: 'spo2', v1: 89 }).level, 'bad');
  assert.equal(bmi(160, 61).category, 'Overweight');
  assert.equal(bmi(0, 61), null);
});

test('calendar export escapes text and repeats daily', () => {
  const ics = buildCalendar(state({ meds: [med({ name: 'A, B; C' })] }), now);
  assert.match(ics, /RRULE:FREQ=DAILY/);
  assert.match(ics, /SUMMARY:Medicine: A\\, B\\; C/);
  assert.equal(ics.match(/BEGIN:VALARM/g).length, 2);
});

test('family snapshot shares medical details only with permission', () => {
  const without = familySnapshot(state(), { medical: false }, now);
  assert.equal(without.medical, null);
  assert.equal(without.contacts.length, 0);
  assert.equal(familySnapshot(state(), { medical: true }, now).medical.conditions, 'Diabetes');
  assert.ok(without.doses.some(d => d.id.startsWith(dayKey(addDays(now, 7)))));
});

test('the tulsi plant grows only from what was really recorded', () => {
  const settings = { waterGoal: 8, walkGoal: 30 }, day = '2026-12-31';
  const done = extra => gardenSteps(state({ settings, daily: {}, ...extra }), now).filter(s => s.done).map(s => s.label);
  assert.deepEqual(done(), []);
  assert.equal(gardenSteps(state({ settings, daily: {}, meds: [] }), now).length, 4); // no medicines, no medicine step
  assert.deepEqual(done({ doses: { [day]: { 'm1@08:00': { status: 'skipped' } } } }), ['Medicines marked']);
  assert.deepEqual(done({ daily: { [day]: { water: 7, walk: 30, mood: 'low', habits: { social: false } } } }), ['Walking', 'Told Dadi your mood']);
});
