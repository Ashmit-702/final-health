// Water, sleep, walking, food guidance and BMI.
import { state, update } from '../store.js';
import { actions, forms, view, $, esc, icon, ring, toast } from '../ui.js';
import { dayKey, addDays, bmi } from '../logic.js';
import { MOODS, calmCard } from './corner.js';

const HABITS = [['fruitveg', 'Ate fruit or vegetables twice or more'], ['balance', 'Did balance or stretching exercises'], ['social', 'Talked with family or a friend'], ['notobacco', 'No tobacco or alcohol today']];

const setDaily = (key, value) => update(s => { const d = dayKey(); s.daily[d] ||= {}; s.daily[d][key] = value; });

function weekTable() {
  const rows = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(new Date(), -i), d = state.daily[dayKey(date)] || {};
    rows.push(`<tr><th>${date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })}</th><td>${d.water || '–'}</td><td>${d.sleep ?? '–'}</td><td>${d.walk || '–'}</td><td>${MOODS.find(m => m[0] === d.mood)?.[1] || '–'}</td></tr>`);
  }
  return `<div class="table-wrap"><table><tr><th>Day</th><th>Water (glasses)</th><th>Sleep (hours)</th><th>Walk (min)</th><th>Mood</th></tr>${rows.join('')}</table></div>`;
}

export function wellness() {
  const d = state.daily[dayKey()] || {}, water = d.water || 0, goal = state.settings.waterGoal, habits = d.habits || {};
  view().innerHTML = `
  <div class="page-head"><div><h1>Daily wellness</h1><p>Small habits, noted by you.</p></div></div>
  <div class="grid">
    <section class="card"><h2>${icon('drop')} Water</h2>
      <div class="row between"><button class="btn" data-action="water" data-n="-1" aria-label="Remove a glass">−</button>
        <span class="counter">${water} <span class="small muted">of ${goal} glasses</span></span>
        <button class="btn btn-primary" data-action="water" data-n="1" aria-label="Add a glass">+</button></div>
      <div class="glasses" role="group" aria-label="Tap a glass to set how many you drank">${Array.from({ length: goal }, (_, i) =>
        `<button class="glass ${i < water ? 'full' : ''}" data-action="water" data-n="${i + 1 - water}" aria-label="Set to ${i + 1} glasses" aria-pressed="${i < water}"></button>`).join('')}</div>
      <p class="small note warn">If a doctor has limited your fluids (heart or kidney disease), follow their limit, not this one.</p>
    </section>
    <section class="card"><h2>${icon('bed')} Sleep and walking</h2>
      <div class="row" style="margin-bottom:14px">${ring((d.sleep || 0) / 8, 'blue', 'bed')}<span class="grow"><strong>${d.sleep ?? '–'} hours</strong><br><span class="small muted">sleep</span></span>
        ${ring((d.walk || 0) / state.settings.walkGoal, 'teal', 'walk')}<span class="grow"><strong>${d.walk || 0} min</strong><br><span class="small muted">walked</span></span></div>
      <form data-form="daily">
        <div class="cols"><label class="field">Hours slept last night<input type="number" name="sleep" min="0" max="24" step="0.5" value="${esc(d.sleep ?? '')}"></label>
        <label class="field">Minutes walked today<input type="number" name="walk" min="0" max="1000" value="${esc(d.walk ?? '')}"></label></div>
        <button class="btn btn-primary btn-block">Save</button>
      </form>
      <p class="small muted">Walking goal: ${state.settings.walkGoal} minutes. Adults over 65 usually need 7 to 8 hours of sleep.</p>
    </section>
    ${calmCard()}
    <section class="card"><h2>${icon('check')} Healthy habits</h2>
      ${HABITS.map(([k, label]) => `<label class="check"><input type="checkbox" data-action="habit" data-key="${k}" ${habits[k] ? 'checked' : ''}> ${label}</label>`).join('')}
    </section>
    <section class="card"><h2>${icon('food')} A balanced Indian plate</h2>
      <ul><li>Half: vegetables and some fruit.</li><li>A quarter: roti, rice or millets; prefer whole grains.</li>
      <li>A quarter: dal, beans, curd, paneer, egg or fish.</li><li>Less salt, sugar, fried food and packaged snacks.</li></ul>
      <p class="small note warn">With diabetes, kidney disease or swallowing trouble, ask a doctor or dietitian before changing your diet.</p>
      <p class="small muted">Based on the <a href="https://www.nin.res.in/" target="_blank" rel="noopener">ICMR-NIN Dietary Guidelines for Indians</a>.</p>
    </section>
    <section class="card"><h2>${icon('heart')} Body weight check (BMI)</h2>
      <form data-form="bmi"><div class="cols"><label class="field">Height (cm)<input type="number" name="height" min="90" max="250" required></label>
        <label class="field">Weight (kg)<input type="number" name="weight" min="20" max="300" step="0.1" required></label></div>
        <button class="btn btn-block">Check</button></form>
      <div id="bmi-out"></div>
    </section>
    <section class="card"><h2>${icon('calendar')} This week</h2>${weekTable()}</section>
  </div>`;
}

actions.habit = el => update(s => { const d = dayKey(); s.daily[d] ||= {}; s.daily[d].habits ||= {}; s.daily[d].habits[el.dataset.key] = el.checked; });
forms.daily = f => {
  if (f.sleep.value !== '') setDaily('sleep', Number(f.sleep.value));
  if (f.walk.value !== '') setDaily('walk', Number(f.walk.value));
  toast('Saved.', 2000);
};
forms.bmi = f => {
  const r = bmi(f.height.value, f.weight.value);
  $('#bmi-out').innerHTML = r
    ? `<div class="note ${r.category === 'Healthy range' ? 'good' : 'warn'}"><strong>BMI ${r.value}: ${r.category}</strong><br>
       For your height, ${r.low} to ${r.high} kg is the healthy range used for Indian adults. BMI is a rough guide, less reliable in old age.
       Do not try to lose weight quickly; talk to a doctor if weight is changing without reason.</div>`
    : '<div class="note bad">Please check the height and weight.</div>';
};
