/** Run from the browser harness with its Foundry ApplicationV2 stub in place. */
export async function runClocksPacerBrowserChecks() {
  const { SignalBand, playPerilSplash } = await import('../scripts/features/stream-pacer/band.js');
  const { perilStageHTML } = await import('../scripts/features/stream-pacer/render.js');
  const checks = [];
  const assert = (condition, label) => { if (!condition) throw new Error(label); checks.push(label); };
  // Stream Pacer: the Dire Peril splash mounts its stage, lets clicks through
  // to the table, and ends once
  let done = 0;
  const splash = playPerilSplash({ html: perilStageHTML({ dire: 'Dire', peril: 'Peril', tag: 'Tag', subtitle: 'Sub', runTop: 'a', runBottom: 'b' }), onDone: () => ++done });
  assert(splash.el.isConnected && splash.el.querySelectorAll('.sp-pk-l').length === 9, 'peril splash mounts one span per title letter');
  assert(getComputedStyle(splash.el).pointerEvents === 'none', 'peril splash never takes a click');
  assert(splash.el.style.getPropertyValue('--sp-peril-stage').endsWith('ms'), 'peril splash writes the stage length its keyframes share');
  splash.finish();
  splash.finish();
  assert(done === 1 && !splash.el.isConnected, 'peril splash ends exactly once and leaves the DOM');

  // Stream Pacer: the band keeps lane order across arrivals, departures and moves.
  // A fresh lane whose slot is last has nextElementSibling === null like an
  // inserted one, and used to be skipped, so the next insert threw.
  const L = (k) => k;
  const lane = (key, kind) => ({ key, stamp: '', kind, tone: 'paper', icon: 'fa-solid fa-hand', label: { raw: key }, title: { raw: key }, ticker: [{ raw: key }], clock: null, count: null, people: [], actions: [], urgent: false, calm: false });
  const band = new SignalBand({ L, onAction() {} });
  const order = () => Array.from(band.list.children, (el) => el.dataset.key).filter((k) => !band.items.get(k)?.leaving);
  band.update([lane('a', 'safety'), lane('b', 'call'), lane('c', 'hands')], 0);
  assert(order().join() === 'a,b,c', 'band draws lanes in the order given');
  band.update([lane('b', 'call'), lane('d', 'mine'), lane('c', 'hands')], 0);
  assert(order().join() === 'b,d,c', 'band inserts, keeps and drops lanes in order');
  band.update([lane('e', 'safety'), lane('c', 'hands'), lane('b', 'call')], 0);
  assert(order().join() === 'e,c,b', 'band reorders kept lanes');
  // The lead is drawn taller than the queue. Exactly one live lane leads, a
  // re-render (which rewrites className) keeps it, a leaving lead exits at its
  // size, and a calm lane never leads, even alone.
  const leads = () => Array.from(band.list.querySelectorAll('.sp-lane.is-lead:not(.is-leaving)'), (el) => el.dataset.key);
  assert(leads().join() === 'e', 'band leads with the first lane');
  band.update([{ ...lane('e', 'safety'), title: { raw: 'e2' } }, lane('c', 'hands'), lane('b', 'call')], 0);
  assert(leads().join() === 'e', 'band keeps the lead across a re-render');
  const calm = { ...lane('f', 'mood'), calm: true };
  band.update([lane('c', 'hands'), calm], 0);
  assert(band.items.get('e').el.classList.contains('is-lead'), 'band lets a leaving lead exit at its size');
  assert(leads().join() === 'c', 'band promotes the next lane to lead');
  band.update([calm], 0);
  assert(leads().length === 0, 'band never leads with a calm lane');
  // except a call everyone answered: the payoff keeps the stage it earned
  const answered = { ...lane('g', 'call'), call: 'ready', tone: 'green', calm: true };
  band.update([answered, calm], 0);
  assert(leads().join() === 'g', 'band leads with a call everyone answered');
  // the lead states its title instead of running it, and its clock moves into the headline
  const clocked = { ...lane('h', 'call'), call: 'countdown', clock: { at: 0, ends: 60000 }, count: { raw: '2/4' } };
  band.update([clocked, calm], 0);
  const lead = band.items.get('h').el;
  assert(getComputedStyle(lead.querySelector('.sp-ticker')).display === 'none' && getComputedStyle(lead.querySelector('.sp-lane-headline')).display !== 'none', 'band lead shows its headline, not its ticker');
  assert(lead.querySelector('.sp-lane-headline [data-sp-clock]')?.textContent === '1:00', 'band lead carries its clock in the headline');
  assert(getComputedStyle(band.items.get('f').el.querySelector('.sp-lane-headline')).display === 'none', 'band queue rows keep their running text');
  band.destroy();
  assert(!document.getElementById('sp-band'), 'band destroy removes its root');
  return checks;
}
