/** Browser checks against the production classes. Run from the motion preview. */
export async function runStageInitiativeMotionChecks() {
  const { GLUniverseInitiativeOverlay } = await import('../scripts/features/initiative/gluniverse-initiative.mjs');
  const results = [];
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
    results.push(message);
  };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  // The new Stage has no DOM motion to race: its director is pure and
  // tools/stage-check.mjs drives it.

  const initiative = new GLUniverseInitiativeOverlay();
  initiative.root = document.createElement('div');
  initiative.root.className = 'gluni-initiative';
  initiative.root.style.setProperty('--gl-motion-scale', '0.1');
  document.body.append(initiative.root);
  try {
    initiative.root.innerHTML = '<div class="gluni-card" data-gluni-key="a" style="width:100px;height:80px"></div>';
    const card = initiative.root.firstElementChild;
    const rect = card.getBoundingClientRect();
    initiative.animateTurnChange(new Map([['a', { ...rect.toJSON(), left: rect.left + 120 }]]));
    await wait(25);
    check(card.classList.contains('gluni-anime-motion'), 'Initiative FLIP owns the moving card');
    initiative.clearPresentationMotion();
    check(!card.style.getPropertyValue('--gluni-flip-x'), 'Initiative cancellation restores FLIP variables');
    // Magic move: the frame travels as real geometry, the art on its own tweens,
    // and nothing is left behind on the card once it lands.
    initiative.root.innerHTML = '<div class="gluni-card" data-gluni-key="m" data-combatant-id="m"><div class="gluni-card-surface" style="min-height:0;height:40px"><h3>M</h3></div></div>';
    const oldCard = initiative.root.firstElementChild;
    const snapshots = initiative.captureItemRects();
    check(snapshots.get("m")?.combatantId === "m" && snapshots.get("m")?.surface, "Initiative snapshots carry the surface and the combatant");
    initiative.root.innerHTML = '<div class="gluni-card gluni-card--active" data-gluni-key="m:next" data-combatant-id="m"><div class="gluni-card-surface" style="min-height:0;height:120px"><h3>M</h3></div></div>';
    const grown = initiative.root.firstElementChild;
    const grownSurface = grown.firstElementChild;
    initiative.animateTurnChange(snapshots);
    initiative._magicTimeline?.pause();
    initiative._magicTimeline?.seek(0);
    check(grown.classList.contains("gluni-card--morphing") && Math.round(grownSurface.getBoundingClientRect().height) === 40,
      "Initiative magic move pairs a re-keyed card by combatant and starts from its old frame");
    check(grown.style.height && !oldCard.isConnected, "Initiative magic move locks the row while the frame travels");
    initiative._magicTimeline?.seek(initiative._magicTimeline.duration);
    check(!grown.classList.contains("gluni-card--morphing") && !grown.style.height && grownSurface.style.position !== "absolute"
      && grownSurface.style.height === "120px" && !initiative.magicMoveLive,
      "Initiative magic move hands the card back to the stylesheet when it lands");
    // A render keeps every card the new markup leaves as it was, and only those:
    // one that changed, or still wears something the rail put on it, is new.
    const { patchRail } = await import('../scripts/features/initiative/rail-patch.mjs');
    const entry = (key, name, classes = '') => `<article class="gluni-card ${classes}" data-gluni-key="${key}" data-combatant-id="${key}"><div class="gluni-card-surface"><h3>${name}</h3></div></article>`;
    const order = cards => `<div class="gluni-shell"><header class="gluni-header">${cards.length}</header><div class="gluni-rail">${cards.join('')}</div></div>`;
    initiative.root.innerHTML = '';
    patchRail(initiative.root, order([entry('a', 'A', 'gluni-card--active'), entry('b', 'B'), entry('c', 'C'), entry('d', 'D'), entry('e', 'E')]));
    await wait(20);
    const cardOf = key => initiative.root.querySelector(`[data-gluni-key="${key}"]`);
    const was = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map(key => [key, cardOf(key)]));
    was.d.style.setProperty('--gluni-flip-x', '4px'); was.d.style.removeProperty('--gluni-flip-x');
    was.e.classList.add('gluni-card--down-entering');
    const slots = initiative.captureItemRects();
    const turned = order([entry('b', 'B', 'gluni-card--active'), entry('d', 'D'), entry('c', 'C'), entry('e', 'E'), entry('a2', 'A')]);
    patchRail(initiative.root, turned);
    check([...initiative.root.querySelectorAll('[data-gluni-key]')].map(node => node.dataset.gluniKey).join() === 'b,d,c,e,a2'
      && !was.a.isConnected && initiative.root.querySelector('.gluni-header').textContent === '5',
      'Initiative render puts the cards in the order the markup gives');
    check(cardOf('c') === was.c && cardOf('d') === was.d && cardOf('b') !== was.b && cardOf('e') !== was.e && !cardOf('e').classList.contains('gluni-card--down-entering'),
      'Initiative render keeps an unchanged card and rebuilds one that changed or is mid-effect');
    initiative.animateTurnChange(slots);
    check(cardOf('d').classList.contains('gluni-anime-motion') && !cardOf('d').classList.contains('gluni-card--morphing') && cardOf('b').classList.contains('gluni-card--morphing'),
      'Initiative card that only changes slot is carried whole; the one taking the turn morphs');
    initiative.clearPresentationMotion();
    check(![...initiative.root.querySelectorAll('[data-gluni-key]')].some(node => node.style.length || /anime-motion|morphing/.test(node.className))
      && !cardOf('d').getAnimations().length, 'Initiative move cut short leaves a kept card at rest, with no transition running');
    initiative.root.replaceChildren(grown);
    initiative.root.style.setProperty("--gl-motion-scale", "0");
    initiative.animateTurnChange(initiative.captureItemRects());
    check(!grown.classList.contains("gluni-card--morphing"), "Initiative magic move stands down at motion tier none");
    initiative.root.style.setProperty("--gl-motion-scale", "0.1");
    const leaving = document.createElement('div');
    leaving.innerHTML = '<div class="gluni-card" id="duplicate-id">A</div>';
    initiative.spawnLeaveGhosts([{ node: leaving.firstElementChild, rect, surface: rect }], 'right');
    check(document.querySelector('.gluni-card-ghost')?.inert && !document.querySelector('.gluni-card-ghost [id]'), 'Initiative leave ghosts are inert and have no duplicate IDs');
    initiative.clearPresentationMotion();
    check(!document.querySelector('.gluni-card-ghost-layer'), 'Initiative teardown removes leave layers immediately');
    // A cinematic-start arrival: a card flies in from the rect the intro handed
    // over, as real geometry, and lands with nothing left on it.
    initiative.root.innerHTML = '<div class="gluni-rail"><div class="gluni-card gluni-card--active" data-gluni-key="combatant:z:round:0" data-combatant-id="z"><div class="gluni-card-surface" style="min-height:0;height:100px;width:200px"><h3>Z</h3></div></div></div>';
    const arriving = initiative.root.querySelector('.gluni-card');
    const arrived = initiative.playArrival([{ combatantId: 'z', rect: { left: 300, top: 300, width: 160, height: 220 } }]);
    initiative._arrivalTimeline?.pause();
    initiative._arrivalTimeline?.seek(0);
    const startBox = arriving.firstElementChild.getBoundingClientRect();
    check(arrived === 1 && Math.round(startBox.width) === 160 && Math.round(startBox.height) === 220,
      'Initiative arrival starts each card at the rect the intro handed over');
    initiative._arrivalTimeline?.seek(initiative._arrivalTimeline.duration);
    check(!arriving.classList.contains('gluni-card--morphing') && !arriving.style.height && arriving.firstElementChild.style.position !== 'absolute',
      'Initiative arrival hands the card back to the stylesheet when it lands');
    const splash = () => {
      const el = document.createElement('div');
      el.style.setProperty('--gl-motion-scale', '0.1');
      el.innerHTML = '<div class="gluni-round-rule"></div><div class="gluni-round-splash-inner"><div class="gluni-round-label"><span class="tick"></span><span>ROUND</span></div><span class="d">2</span><div class="gluni-round-sub"><span>Cycle</span></div></div>';
      document.body.append(el);
      return el;
    };
    const first = splash();
    let cleaned = 0;
    initiative.playSplashMotion(first, 'round', () => cleaned++);
    const second = splash();
    initiative.playSplashMotion(second, 'round', () => cleaned++);
    check(!first.isConnected && cleaned === 1, 'Initiative replacement disposes the previous splash once');
    await wait(300);
    check(!second.isConnected && cleaned === 2 && !initiative._splashes.size, 'Initiative splash timeline completes and releases ownership');
    const instant = splash();
    instant.style.setProperty('--gl-motion-scale', '0');
    initiative.playSplashMotion(instant, 'round');
    await wait(80);
    check(!instant.isConnected && !initiative._splashes.size, 'Initiative zero duration releases the splash');
    // Each client resolves the broken creature's name through its own view, so
    // the payload must not carry one: a masked name sent over the socket is on
    // every player's console.
    const source = await fetch('/scripts/features/initiative/gluniverse-initiative.mjs').then(r => r.text());
    const payload = source.match(/emitSocket\(FEATURE_ID, \{ type: "breakSplash"[^}]*\}/)?.[0] ?? '';
    check(payload && !/\bname\b/.test(payload), 'Initiative break splash broadcasts ids, never a name');
    // Everything beside the rail is placed by one measured pass. Delayed cards
    // dock UNDER the stack, inside the rail's own column (the side column is
    // gone); the turn controls ride the header, clear of the active card and
    // the condition chips hung under it; and a stack taller than the screen is
    // scaled to fit. Nothing reports an overlap or a row off the bottom of the
    // screen, so the boxes are measured.
    const row = (classes = '', extra = '') => '<article class="gluni-card ' + classes + '"><div class="gluni-card-surface"></div>' + extra + '</article>';
    const chips = '<div class="gluni-card-condition-labels"><span class="gluni-card-condition-label">FRIGHTENED 2</span><span class="gluni-card-condition-label">OFF-GUARD</span></div>';
    const rail = count => '<div class="gluni-shell"><header class="gluni-header"><div class="gluni-round-chip"></div>'
      + '<div class="gluni-floating-turn-controls"><div class="gluni-turn-controls"><button type="button">PREV</button><button type="button" class="gluni-turn-primary">END TURN</button></div></div></header>'
      + '<div class="gluni-rail">' + row('gluni-card--active', chips) + Array.from({ length: count }, () => row()).join('') + '</div>'
      + '<section class="gluni-delayed-section"><div class="gluni-delayed-list">' + row('gluni-card--delayed') + '</div></section></div>';
    initiative.root.className = 'gluni-initiative gluni-initiative--right';
    Object.assign(initiative.root.style, { top: '40px' });
    initiative.root.innerHTML = rail(3);
    initiative.applyFloatingControls(initiative.measureFloatingControls());
    const box = selector => initiative.root.querySelector(selector).getBoundingClientRect();
    const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const column = initiative.root.getBoundingClientRect();
    check(box('.gluni-delayed-section').top >= box('.gluni-rail').bottom
      && box('.gluni-card--delayed').left >= column.left - 1 && box('.gluni-card--delayed').right <= column.right + 1 && column.right <= innerWidth,
      'Initiative delayed cards dock under the stack, inside the rail');
    check(!overlaps(box('.gluni-floating-turn-controls'), box('.gluni-card-condition-labels'))
      && !overlaps(box('.gluni-floating-turn-controls'), box('.gluni-card--active .gluni-card-surface'))
      && box('.gluni-floating-turn-controls').right <= innerWidth,
      'Initiative turn controls ride the header, clear of the active card and its condition chips');
    const shell = initiative.root.querySelector('.gluni-shell');
    check(!shell.style.getPropertyValue('--gluni-fit') && box('.gluni-shell').bottom <= innerHeight,
      'Initiative rail that fits the screen is left at full size');
    initiative.root.innerHTML = rail(Math.ceil(innerHeight / 38) + 2);
    initiative.applyFloatingControls(initiative.measureFloatingControls());
    const fit = Number(initiative.root.querySelector('.gluni-shell').style.getPropertyValue('--gluni-fit'));
    check(fit > 0 && fit < 1 && box('.gluni-shell').bottom <= innerHeight && box('.gluni-card--delayed').bottom <= innerHeight,
      'Initiative rail taller than the screen is scaled to fit, delayed dock included');
    // Every render rebuilds the shell, so the fit is measured again on a shell
    // drawn at full size: it must come out the same, not shrink once more.
    initiative.root.innerHTML = rail(Math.ceil(innerHeight / 38) + 2);
    initiative.applyFloatingControls(initiative.measureFloatingControls());
    const again = Number(initiative.root.querySelector('.gluni-shell').style.getPropertyValue('--gluni-fit'));
    check(Math.abs(again - fit) < 0.002, 'Initiative rail keeps the same fit when a render rebuilds the shell');
    // The window changing size runs refit(): placed and fitted again from the
    // markup already there, with no render.
    const tall = initiative.root.querySelector('.gluni-shell');
    tall.style.removeProperty('--gluni-fit');
    initiative.lastMarkup = initiative.root.innerHTML;
    initiative.refit();
    const refit = Number(tall.style.getPropertyValue('--gluni-fit'));
    check(initiative.root.querySelector('.gluni-shell') === tall && refit > 0 && refit < 1 && box('.gluni-shell').bottom <= innerHeight,
      'Initiative rail re-fits without a render when the window changes size');
    // The Resource Trackers dock hangs in the same corner by default: an
    // undragged rail drops under it instead of drawing its round block behind it.
    const dock = document.createElement('div');
    dock.id = 'glct-tracker-hud';
    Object.assign(dock.style, { position: 'fixed', top: '96px', right: '14px', width: '292px', height: '95px' });
    document.body.append(dock);
    try {
      initiative.refit();
      check(box('.gluni-header').top >= dock.getBoundingClientRect().bottom,
        'Initiative rail drops under the Resource Trackers dock when they share a corner');
    } finally {
      dock.remove();
      initiative.watchDock(null);
    }
    // Stat Block Import styles a .gluni-header of its own in a later sheet. The
    // rail's header keeps its layout beside it: the round block is not squeezed
    // by the GM's turn controls.
    const foreign = document.createElement('link');
    foreign.rel = 'stylesheet';
    foreign.href = '/styles/statsblock-import.css';
    await new Promise((resolve, reject) => { foreign.onload = resolve; foreign.onerror = reject; document.head.append(foreign); });
    try {
      initiative.root.innerHTML = '<div class="gluni-shell"><header class="gluni-header"><div class="gluni-round-chip">'
        + '<span class="gluni-round-chip-label"><span>ROUND</span><em class="gluni-round-chip-turn">1 / 8</em></span>'
        + '<strong class="gluni-round-chip-num"><span class="gluni-round-chip-roll">01</span></strong></div>'
        + '<div class="gluni-floating-turn-controls"><div class="gluni-turn-controls"><button type="button">PREV</button><button type="button" class="gluni-turn-primary">END TURN</button><button type="button" class="gluni-turn-add">+</button></div></div></header></div>';
      const header = initiative.root.querySelector('.gluni-header');
      const chip = initiative.root.querySelector('.gluni-round-chip');
      const numeral = initiative.root.querySelector('.gluni-round-chip-num');
      check(getComputedStyle(header).display === 'flex' && getComputedStyle(header, '::after').content === 'none'
        && chip.scrollWidth <= chip.clientWidth + 1 && numeral.scrollWidth <= numeral.clientWidth + 1
        && box('.gluni-round-chip-label').right <= box('.gluni-round-chip-num').left + 1
        && !overlaps(box('.gluni-round-chip'), box('.gluni-floating-turn-controls')),
        'Initiative round block stays whole beside the GM turn controls, with Stat Block Import\'s sheet loaded');
    } finally {
      foreign.remove();
    }
  } finally {
    initiative.clearPresentationMotion();
    initiative.root.remove();
  }
  return results;
}
