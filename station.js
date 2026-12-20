/* The Station nightclub (West Warwick, RI, 2003) for the egress engine in core.js.
 * Plan simplified from NIST NCSTAR 2 Vol. 1, Figure 1-5; exit widths from Table 7-6; occupant densities
 * from Chapter 6 (2.17 people/m2 on the dance floor and around the platform, 1.56 in the sunroom,
 * 0.72 in the main bar room). Coordinates in metres with the front wall at y = 0, as in the notebook.
 * Runs in the browser (window.Station) and in Node (require('./station.js')). */
(function (root) {
  'use strict';
  const OFF = 1.5;              // grid offset so the doors outside the walls stay on the grid
  const CS = 0.1;
  const WM = 27.5, HM = 17.5;   // grid size, m

  const SETTINGS = {
    N: 440,                     // news reports put 440 to 458 inside; code limit about 420
    frontShare: 0.60,           // NIST: 56% to 66% tried the front entrance
    interiorDoor: 0.91,         // single door from the vestibule into the club, m (max 1.7)
    sideDoor: 0.91,             // bar, platform and kitchen doors, m
    kitchenOpen: false,
    preMin: 20, preMax: 40,     // s before each person starts to move (NIST: first noticed ~24 s, most left ~30 s)
    model: 'social',            // 'social' (each person pushes and is pushed) or 'sfpe' (SFPE hydraulic model, as Pathfinder's SFPE mode)
    platformSwingIn: false,     // NIST: the platform exit had a second, inner leaf that swung into the club (as built)
    interiorSwingIn: false,     // what if the interior front door had swung into the club (NIST: it swung outward)
    aset: 90,                   // s, NIST: "most occupants likely would have had less than 90 seconds"
    seed: 1
  };

  function rng32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function build(s) {
    const W = Math.round(WM / CS), H = Math.round(HM / CS), n = W * H;
    const base = new Uint8Array(n).fill(1), zone = new Uint8Array(n).fill(2), room = new Int32Array(n).fill(-1);
    const vmul = new Float32Array(n).fill(1), kcell = new Float32Array(n).fill(1.40);
    const gates = [], doors = [];
    const cells = (x0, y0, x1, y1) => {
      const out = [];
      for (let j = Math.round((y0 + OFF) / CS); j < Math.round((y1 + OFF) / CS); j++)
        for (let i = Math.round((x0 + OFF) / CS); i < Math.round((x1 + OFF) / CS); i++) if (i >= 0 && j >= 0 && i < W && j < H) out.push(j * W + i);
      return out;
    };
    const roomArea = [];
    const floor = (x0, y0, x1, y1, r) => { for (const c of cells(x0, y0, x1, y1)) { base[c] = 0; if (r != null) room[c] = r; } };
    const ROOMS = { bar: 0, vestibule: 1, main: 2, kitchen: 3 };
    const solid = fn => { for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (fn((i + 0.5) * CS - OFF, (j + 0.5) * CS - OFF)) base[j * W + i] = 1; };
    const door = (x0, y0, x1, y1, width, label) => { const cs_ = cells(x0, y0, x1, y1); for (const c of cs_) base[c] = 0; const d = { cells: cs_, width, label }; doors.push(d); return d; };
    const exit = (x0, y0, x1, y1, label, width) => {
      const cs_ = cells(x0, y0, x1, y1); for (const c of cs_) { base[c] = 2; zone[c] = 3; }
      gates.push({ id: gates.length, label, x: (x0 + x1) / 2 + OFF, y: (y0 + y1) / 2 + OFF, tx: 1, ty: 0, width, open: true, cells: cs_, apron: cs_, main: true });
    };
    const iw = Math.min(s.interiorDoor, 1.7), sw = s.sideDoor;
    floor(0, 0, 8.5, 7.6, ROOMS.bar);           // main bar room, 8.5 x 7.6 m
    floor(8.7, 0, 10.4, 4.4, ROOMS.vestibule);  // vestibule behind the front double doors
    floor(8.5, 4.6, 24.2, 14.5, ROOMS.main);    // ticket area, dance floor, platform area
    floor(10.6, 0, 21.5, 4.6, ROOMS.main);      // sunroom, open to the main room
    const dIn = door(9.55 - iw / 2, 4.4, 9.55 + iw / 2, 4.6, iw, 'interior door');
    door(8.7, -0.3, 10.4, 0, 1.7, 'front doors');
    door(-0.3, 3.6, 0, 3.6 + sw, sw, 'bar door');
    const dPl = door(24.2, 5.0, 24.5, 5.0 + sw, sw, 'platform door');
    // A leaf that swings into the club sweeps a square as wide as the door on the club side. Hinge (hx, hy), the
    // leaf's closed end (cx, cy) and its open end (ox, oy), in plan metres, for drawing.
    const swing = [];
    if (s.interiorSwingIn) swing.push(Object.assign(dIn, { gate: 0, sweep: [9.55 - iw / 2, 4.6, 9.55 + iw / 2, 4.6 + iw],
      hx: 9.55 - iw / 2, hy: 4.5, cx: 9.55 + iw / 2, cy: 4.5, ox: 9.55 - iw / 2, oy: 4.5 + iw }));
    if (s.platformSwingIn) swing.push(Object.assign(dPl, { gate: 2, sweep: [24.2 - sw, 5.0, 24.2, 5.0 + sw],
      hx: 24.35, hy: 5.0, cx: 24.35, cy: 5.0 + sw, ox: 24.35 - sw, oy: 5.0 }));
    exit(8.7, -1.45, 10.4, -0.3, 'front', 1.7);   // exits 1.15 m deep: the wall behind a shallow one pushed people back
    exit(-1.45, 3.6, -0.3, 3.6 + sw, 'bar', sw);
    exit(24.5, 5.0, 25.65, 5.0 + sw, 'platform', sw);
    if (s.kitchenOpen) {
      floor(0, 7.8, 7.4, 9.6, ROOMS.kitchen); floor(7.4, 8.4, 8.5, 8.4 + sw, ROOMS.kitchen);
      door(-0.3, 8.3, 0, 8.3 + sw, sw, 'kitchen door'); exit(-1.45, 8.3, -0.3, 8.3 + sw, 'kitchen', sw);
    }
    // horseshoe bar against the kitchen wall, and the raised platform
    solid((x, y) => (x > 2.0 && x < 6.7 && y > 5.0 && y < 7.6) || ((x - 4.35) ** 2 + (y - 5.0) ** 2 < 2.35 ** 2 && y < 7.6 && x > 0 && x < 8.5));
    solid((x, y) => x > 20.6 && x < 24.2 && y > 7.2 && y < 12.4);
    // SFPE density is people per walkable area of each room (the obstacles don't count)
    for (let r = 0; r < 4; r++) roomArea.push(0);
    for (let c = 0; c < n; c++) if (room[c] >= 0 && base[c] === 0) roomArea[room[c]] += CS * CS;
    for (let c = 0; c < n; c++) if (room[c] >= 0 && base[c] !== 0) room[c] = -1;
    const V = { W, H, cs: CS, base, zone, gateCell: new Int8Array(n).fill(-1), gates, portals: [], outline: [], cams: [], room, roomArea, vmul, kcell, doors, swing, off: OFF };
    return V;
  }

  // start zones and NIST densities
  function zones() {
    return [
      { name: 'dance floor and platform area', d: 2.17, inside: (x, y) => x > 8.8 && x < 24.0 && y > 4.8 && y < 14.3 && !(x < 10.8 && y < 7.6) && !(x > 20.3 && x < 24.2 && y > 6.9 && y < 12.7) },
      { name: 'sunroom', d: 1.56, inside: (x, y) => x > 10.8 && x < 21.3 && y > 0.2 && y < 4.4 },
      { name: 'main bar room', d: 0.72, inside: (x, y) => x > 0.2 && x < 8.3 && y > 0.2 && y < 7.4 && !((x > 1.6 && x < 7.1 && y > 4.6) || ((x - 4.35) ** 2 + (y - 5.0) ** 2 < 2.75 ** 2)) }
    ];
  }

  function place(s, V, S) {
    const rng = rng32(s.seed * 7919 + 13);
    const Z = zones();
    // zone areas from the grid
    const area = Z.map(z => { let a = 0; for (let j = 0; j < V.H; j++) for (let i = 0; i < V.W; i++) if (V.base[j * V.W + i] === 0 && z.inside((i + 0.5) * CS - OFF, (j + 0.5) * CS - OFF)) a += CS * CS; return a; });
    const w = Z.map((z, i) => area[i] * z.d), tot = w.reduce((a, b) => a + b, 0);
    const cnt = w.map(v => Math.round(s.N * v / tot)); cnt[0] += s.N - cnt.reduce((a, b) => a + b, 0);
    // people at least 0.5 m apart, closer if the crowd is too big to fit
    let pts = [];
    for (const dmin of [0.5, 0.45, 0.4, 0.36, 0.33]) { pts = []; let ok = true;
    Z.forEach((z, zi) => { if (!ok) return;
      let got = 0, tries = 0;
      while (got < cnt[zi] && tries++ < 400000) {
        const x = rng() * 25 - 0.5, y = rng() * 15 - 0.5;
        if (!z.inside(x, y)) continue;
        const c = Math.floor((y + OFF) / CS) * V.W + Math.floor((x + OFF) / CS); if (V.base[c] !== 0) continue;
        let ok = true; for (const p of pts) if ((p.x - x - OFF) ** 2 + (p.y - y - OFF) ** 2 < dmin * dmin) { ok = false; break; }
        if (ok) { pts.push({ x: x + OFF, y: y + OFF, zone: zi }); got++; }
      }
      if (got < cnt[zi]) ok = false;
    });
    if (ok) break; }
    if (pts.length < s.N) throw new Error('too many people to fit in the club');
    // walking distance to each exit, from the engine's own distance maps
    const D = V.gates.map(g => S.dijkstra(V, g.apron, null));
    const dAt = (g, p) => D[g][Math.floor(p.y / CS) * V.W + Math.floor(p.x / CS)];
    const detour = pts.map(p => dAt(0, p) - Math.min(...V.gates.map((g, k) => dAt(k, p))));
    const order = pts.map((p, i) => i).sort((a, b) => detour[a] - detour[b]);
    const nFront = Math.round(s.frontShare * s.N);
    const front = new Set(order.slice(0, nFront));
    // free walking speed: normal, mean 1.34 m/s, sd 0.26 (the engine's default), but no slower than 0.8 m/s. At the
    // engine's own floor of 0.6 m/s the push from the two jambs of a 0.91 m door balanced a lone walker's drive and
    // they stopped 0.4 m short of the interior door for good (seed 2, 2026-12-19)
    const gauss = () => { let u = 0; while (u === 0) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); };
    return pts.map((p, i) => ({ x: p.x, y: p.y, v0: Math.max(0.8, Math.min(2.0, 1.34 + 0.26 * gauss())),
      tDep: s.preMin + rng() * (s.preMax - s.preMin), pref: front.has(i) ? 0 : -1, zone: p.zone }));
  }

  function create(S, settings) {
    const s = Object.assign({}, SETTINGS, settings || {});
    const V = build(s);
    const agents = place(s, V, S);
    // queueSight 0: everyone keeps the exit they picked. With switching toward shorter lines on, people in the
    // vestibule turned back through the 0.91 m door and the crowd locked (2026-12-19 tests)
    const sim = S.createSim(Object.assign({ _venue: V, _agents: agents, cams: [], seed: s.seed, tMax: 900, prefBonus: 1e4, queueSight: 0,
      mode: s.model === 'sfpe' ? 'sfpe' : 'social',
      // wall push range 0.15 m (engine default 0.2). At 0.2 nobody got through 0.8 m doors and slow walkers stalled in
      // the kitchen passage; at 0.15 the NIST check gives 185-192 s against NIST's 188-202 s and nobody enters a wall
      wallB: 0.15 }, settings && settings._engine || {}));
    sim.station = { s, agents, V, S };
    // doors that swing into the club start shut, held by their closers
    for (const d of V.swing) { d.open = false; d.holdT = 0; d.emptyT = 0; d.pinnedT = 0; d.timesOpened = 0; for (const c of d.cells) sim.solid[c] = 1; }
    return sim;
  }

  // One step of the engine, plus a nudge for anyone stuck. Every 2 s, a person who has moved less than 0.1 m gets a
  // small push (0.4 m/s) in a random direction, the shuffling real people do in a jam. Without it a 14-person arch at
  // the interior door froze for 400 s in one run in five (scenario 1, seed 3, 2026-12-19); the engine has no noise term.
  function step(sim) {
    const st = sim.station, V = st.V;
    if (!st.prev) { st.prev = { x: new Float32Array(sim.N), y: new Float32Array(sim.N) }; st.wallFixes = 0; }
    st.prev.x.set(sim.x); st.prev.y.set(sim.y);
    sim.step();
    // The engine's wall-overlap correction once carried a person 1.3 m east through the wall in one step, in a packed
    // corner under the platform (scenario 2, seed 10, 1 run in 100, 2026-12-19). Anyone who ends a step inside a wall
    // goes back to where they were, and the count is kept in sim.station.wallFixes.
    for (let k = 0; k < sim.N; k++) {
      if (sim.status[k] !== 1) continue;
      const c = Math.floor(sim.y[k] / CS) * V.W + Math.floor(sim.x[k] / CS);
      if (sim.solid[c]) { sim.x[k] = st.prev.x[k]; sim.y[k] = st.prev.y[k]; sim.vx[k] = 0; sim.vy[k] = 0; st.wallFixes++; }
    }
    if (V.swing.length) swingDoors(sim);
    if (!st.nudge) { st.nudge = { next: 2, x: Float32Array.from(sim.x), y: Float32Array.from(sim.y), rng: rng32(st.s.seed * 104729 + 7), count: 0 }; }
    const nd = st.nudge;
    if (st.s.nudge !== false && sim.t >= nd.next - 1e-6) {
      nd.next += 2;
      for (let k = 0; k < sim.N; k++) {
        if (sim.status[k] === 1 && (sim.x[k] - nd.x[k]) ** 2 + (sim.y[k] - nd.y[k]) ** 2 < 0.01) {
          const a = 2 * Math.PI * nd.rng(); sim.vx[k] += 0.4 * Math.cos(a); sim.vy[k] += 0.4 * Math.sin(a); nd.count++;
        }
        nd.x[k] = sim.x[k]; nd.y[k] = sim.y[k];
      }
    }
  }

  // Doors that swing into the club (against the way out). Such a door has to be pulled back toward the crowd to open,
  // so it opens only when at most one person, the one pulling it, stands in the square its leaf sweeps; it takes them
  // 1 s. A closer shuts it once the doorway and that square have been empty for 3 s. While it is shut, each person
  // waiting within 5 m of it, close enough to see it isn't opening, gives up after 10 to 30 s (their own patience) and heads for their next nearest exit.
  const OPEN_T = 1.0, CLOSER_T = 3.0, WAIT_R = 5, PAT_MIN = 10, PAT_MAX = 30;
  function swingDoors(sim) {
    const st = sim.station, V = st.V, S = st.S, dt = sim.cfg.dt;
    if (!st.wait) { const r = rng32(st.s.seed * 7907 + 3); st.wait = new Float32Array(sim.N); st.patience = Float32Array.from({ length: sim.N }, () => PAT_MIN + r() * (PAT_MAX - PAT_MIN)); st.gaveUp = 0; }
    for (const d of V.swing) {
      const [a0, b0, a1, b1] = d.sweep, mx = (d.hx + d.cx) / 2 + OFF, my = (d.hy + d.cy) / 2 + OFF;
      let inSweep = 0, nearDoor = 0;
      for (let k = 0; k < sim.N; k++) {
        if (sim.status[k] !== 1) continue;
        const x = sim.x[k] - OFF, y = sim.y[k] - OFF;
        if (x > a0 && x < a1 && y > b0 && y < b1) inSweep++;
        if ((sim.x[k] - mx) ** 2 + (sim.y[k] - my) ** 2 < 0.8 * 0.8) nearDoor++;
      }
      if (!d.open) {
        if (inSweep === 1) { d.holdT += dt; if (d.holdT >= OPEN_T) { d.open = true; d.timesOpened++; d.emptyT = 0; for (const c of d.cells) sim.solid[c] = 0; } }
        else { d.holdT = 0; if (inSweep > 1) d.pinnedT += dt; }
      } else if (nearDoor === 0 && inSweep === 0) {
        d.emptyT += dt; if (d.emptyT >= CLOSER_T) { d.open = false; d.holdT = 0; for (const c of d.cells) sim.solid[c] = 1; }
      } else d.emptyT = 0;
      const bit = 1 << d.gate;
      if (d.open) {
        // anyone near the door when it opens sees it and takes it. People who had given up and turned back stood
        // in the doorway against the crowd going through, and three were locked there for good (NIST check, interior
        // door swinging in, seed 1, 2026-12-19)
        for (let k = 0; k < sim.N; k++) if (sim.status[k] === 1 && (sim.knownClosed[k] & bit) && (sim.x[k] - mx) ** 2 + (sim.y[k] - my) ** 2 < WAIT_R * WAIT_R) {
          sim.knownClosed[k] &= ~bit; sim.target[k] = d.gate; st.wait[k] = 0;
        }
        continue;
      }
      for (let k = 0; k < sim.N; k++) {
        if (sim.status[k] !== 1 || sim.target[k] !== d.gate || (sim.x[k] - mx) ** 2 + (sim.y[k] - my) ** 2 > WAIT_R * WAIT_R) continue;
        st.wait[k] += dt;
        if (st.wait[k] < st.patience[k]) continue;
        sim.knownClosed[k] |= bit;
        let best = -1, bd = Infinity;
        for (let g = 0; g < V.gates.length; g++) {
          if (sim.knownClosed[k] & (1 << g)) continue;
          const f = S.sampleField(V, sim.nominal[g], sim.x[k], sim.y[k]);
          if (f && f.d < bd) { bd = f.d; best = g; }
        }
        if (best >= 0) { sim.target[k] = best; st.gaveUp++; }
      }
    }
  }

  const API = { SETTINGS, build, zones, place, create, step, OFF, CS };
  root.Station = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
