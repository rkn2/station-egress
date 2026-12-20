// The Station traced in plans/the-station.json against the hand-built plan in station.js: same settings, N seeds.
const S = require('../core.js'), St = require('../station.js');
const J = require('../plans/the-station.json');
const seeds = +process.argv[2] || 5;
function run(o) { const m = St.create(S, o); let a90; while (!m.done()) { St.step(m); if (a90 == null && m.t >= 90 - 1e-6) a90 = m.N - m.exited; }
  return { all: m.exited === m.N ? Math.max(...m.exitT) : NaN, a90, gt: S.summarize(m).gateTotals, wf: m.station.wallFixes, stuck: m.N - m.exited }; }
const P = St.fromJSON(J); const V = St.build(P); const ch = St.check(V, S);
console.log('check:', ch.errors.map(e => e.msg), ch.warnings.map(e => e.msg));
for (const [n, o] of [['check', { N: 420, frontShare: 0, preMin: 0, preMax: 0 }], ['s1', { N: 440, frontShare: 0 }], ['s2', { N: 440, frontShare: 0.6 }]])
  for (const [k, extra] of [['hand', {}], ['traced', { plan: P }], ['traced sfpe', { plan: P, model: 'sfpe' }]]) {
    const R = []; for (let seed = 1; seed <= seeds; seed++) R.push(run({ ...o, ...extra, seed }));
    const A = R.map(r => r.all), Q = R.map(r => r.a90);
    console.log(n.padEnd(6), k.padEnd(12), 'all', Math.round(Math.min(...A)), '-', Math.round(Math.max(...A)), '@90', Math.min(...Q), '-', Math.max(...Q), 'stuck', R.filter(r => r.stuck).length, 'wf', R.reduce((a, r) => a + r.wf, 0), 'exits', R[0].gt.join(','));
  }
