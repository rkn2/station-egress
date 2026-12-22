const S = require('../core.js'), St = require('../station.js');
const base = { check: { N: 420, frontShare: 0, preMin: 0, preMax: 0 }, s1: { frontShare: 0 }, s2: {}, s3: { interiorDoor: 1.7 } };
const odd = { allFront: { frontShare: 1 }, n500: { N: 500 }, narrow: { sideDoor: 0.8, interiorDoor: 0.8 }, kitchenNear: { kitchenOpen: true, frontShare: 0 }, wideAll: { sideDoor: 1.8, interiorDoor: 1.7 }, wide: { sideDoor: 1.5 }, kitchen: { kitchenOpen: true }, rearNear: { rearOpen: true, frontShare: 0 }, rear: { rearOpen: true }, rearKit: { rearOpen: true, kitchenOpen: true }, noPre: { preMin: 0, preMax: 0 }, longPre: { preMin: 0, preMax: 120 }, n200: { N: 200 } };
const out = {};
for (const model of ['social', 'sfpe']) for (const [name, p] of Object.entries(Object.assign({}, base, odd))) {
  const seeds = name in base ? [1, 2, 3, 4, 5] : [1, 2, 3];
  const r = seeds.map(seed => { const sim = St.create(S, Object.assign({ seed, model }, p)); let at90 = null;
    while (!sim.done()) { St.step(sim); if (at90 === null && sim.t >= 90) at90 = sim.N - sim.exited; }
    const sm = S.summarize(sim); return { all: sm.Tall, at90, g: sm.gateTotals, left: sim.N - sim.exited }; });
  const all = r.map(x => x.all), stuck = r.filter(x => x.left).length;
  console.log(model.padEnd(6), name.padEnd(8), 'all out', Math.min(...all).toFixed(0), '-', Math.max(...all).toFixed(0), 's  @90', Math.min(...r.map(x => x.at90)), '-', Math.max(...r.map(x => x.at90)), ' exits', JSON.stringify(r[0].g), stuck ? ' STUCK in ' + stuck + ' runs' : '');
}
