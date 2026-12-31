// Free official services for older people in India. Checked December 2026.
import { state } from '../store.js';
import { view, esc, icon } from '../ui.js';

const HELP = [
  { name: 'Elderline', icon: 'users', what: 'A national helpline for senior citizens: information, pension and legal guidance, emotional support, and help in cases of abuse or neglect.',
    who: 'Anyone aged 60 or above, or someone calling for them. Every day, 8 am to 8 pm.', keep: 'Your city or district, and what you need help with.',
    call: '14567', source: ['Ministry of Social Justice', 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2314163'] },
  { name: 'Ayushman Vay Vandana card', icon: 'heart', what: 'Hospital treatment cover of up to ₹5 lakh a year in listed hospitals.',
    who: 'Everyone aged 70 or above, whatever their income.', keep: 'Aadhaar card, and the phone linked to it.', age: 70,
    call: '14555', site: ['Official website', 'https://pmjay.gov.in/'], source: ['Reply in Parliament', 'https://eparlib.sansad.in/bitstream/123456789/2987394/1/AU4176_BWwTm8.pdf'] },
  { name: 'eSanjeevani', icon: 'chat', what: 'Talk to a government doctor by video, free, from home.',
    who: 'Anyone with a phone and internet. Doctors and timings differ by state. Not for emergencies.', keep: 'Old prescriptions, reports and your medicine list.',
    site: ['Open eSanjeevani', 'https://esanjeevani.mohfw.gov.in/'], source: ['Vikaspedia', 'https://en.vikaspedia.in/health/health-care-innovations/how-to-use-esanjeevani-opd-portal'] },
  { name: 'Jan Aushadhi shops', icon: 'pill', what: 'Government shops that sell generic medicines at lower prices.',
    who: 'Anyone with a prescription. Ask your doctor before changing from one brand to another.', keep: 'Your prescription.',
    call: '1800-180-8080', site: ['Find a shop', 'https://janaushadhi.gov.in/'], source: ['Vikaspedia', 'https://vikaspedia.in/health/health-campaigns/pradhan-mantri-bhartiya-janaushadhi-pariyojana'] },
  { name: 'Tele-MANAS', icon: 'smile', what: 'Free support for sadness, worry, sleep trouble or any thought of harming yourself.',
    who: 'Anyone, day or night, in many Indian languages.', keep: 'Nothing. Just call.',
    call: '14416', site: ['Official website', 'https://telemanas.mohfw.gov.in/'] },
];

export function help() {
  const age = Number(state.profile.age);
  view().innerHTML = `
  <div class="page-head"><div><h1>Free help</h1><p>Government services for you and your family.</p></div></div>
  <div class="grid">${HELP.map(h => `<section class="card help-card"><h2>${icon(h.icon)} ${h.name}</h2>
    ${h.age && age >= h.age ? '<p><span class="badge good">At your age, you may qualify</span></p>' : ''}
    <p>${h.what}</p>
    <dl><dt>Who it is for</dt><dd>${h.who}</dd><dt>Keep ready</dt><dd>${h.keep}</dd></dl>
    <div class="row">${h.call ? `<a class="btn btn-primary" href="tel:${h.call.replace(/-/g, '')}">${icon('phone')} Call ${h.call}</a>` : ''}
      ${h.site ? `<a class="btn" href="${h.site[1]}" target="_blank" rel="noopener">${h.site[0]}</a>` : ''}</div>
    ${h.source ? `<p class="small muted">Source: <a href="${h.source[1]}" target="_blank" rel="noopener">${esc(h.source[0])}</a></p>` : ''}</section>`).join('')}
    <section class="card help-card safe"><h2>${icon('alert')} Stay safe from fraud</h2>
      <p>These services are free to call. Never share an OTP, PIN or bank password with a caller, even if they say they are from the government.</p>
      <p class="small muted">This app is not run by the government. Rules and timings can change, so confirm on the official number or website.</p></section>
  </div>`;
}
