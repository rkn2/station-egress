const S = require('../core.js'), St = require('../station.js');
const P = { check: { N: 420, frontShare: 0, preMin: 0, preMax: 0 }, s1: { frontShare: 0 }, s2: {}, s3: { interiorDoor: 1.7 }, n500d80: { N: 500, sideDoor: 0.8, interiorDoor: 0.8 } };
for (const [n, p] of Object.entries(P)) {
  const r = []; let bad = 0, wall = 0, outside = 0, maxNudge = 0, fixes = 0;
  for (let seed = 1; seed <= 20; seed++) { const sim = St.create(S, Object.assign({ seed }, p)); let a90 = null;
    while (!sim.done()) { St.step(sim); if (a90 === null && sim.t >= 90) a90 = sim.N - sim.exited;
      if (Math.round(sim.t * 10) % 10 === 0) for (let k = 0; k < sim.N; k++) if (sim.status[k] === 1) { const x = sim.x[k] - 1.5, y = sim.y[k] - 1.5;
        if (sim.V.base[Math.floor(sim.y[k] / 0.1) * sim.V.W + Math.floor(sim.x[k] / 0.1)] === 1) wall++; if (x < -0.31 || x > 24.51 || y < -0.31 || y > 14.6) outside++; } }
    if (sim.exited < sim.N) bad++; r.push([Math.max(...Array.from(sim.exitT).filter(v => !isNaN(v))), a90]); maxNudge = Math.max(maxNudge, sim.station.nudge.count); fixes += sim.station.wallFixes; }
  const T = r.map(x => x[0]).sort((a, b) => a - b), A = r.map(x => x[1]).sort((a, b) => a - b);
  console.log(n.padEnd(8), 'all out', T[0].toFixed(0), 'median', T[10].toFixed(0), 'max', T[19].toFixed(0), ' @90', A[0], '-', A[19], ' stuck runs', bad, ' in-wall', wall, ' outside', outside, ' most nudges in a run', maxNudge, ' wall fixes', fixes);
}
