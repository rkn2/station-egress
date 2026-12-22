/* Floor plans for the egress engine in core.js: The Station nightclub (West Warwick, RI, 2003) and plans that students
 * trace in the editor. Both go through the same build(), place(), create() and step().
 * The Station's plan is simplified from NIST NCSTAR 2 Vol. 1, Figure 1-5; exit widths from Table 7-6; occupant
 * densities from Chapter 6 (2.17 people/m2 on the dance floor and around the platform, 1.56 in the sunroom, 0.72 in
 * the main bar room). Coordinates in metres with The Station's front wall at y = 0.
 * Runs in the browser (window.Station) and in Node (require('./station.js')). */
(function (root) {
  'use strict';
  const OFF = 1.5;              // The Station's grid offset, so the exits outside the walls stay on the grid
  const CS = 0.1;               // grid cell, m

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
    rearOpen: false,            // what if: the exit at the end of the rear corridor by the rest rooms was still usable
    platformBlockT: null,       // s, fire closes the platform exit (NIST Table 6-2 scenarios 2 and 2*: 30 s)
    frontBlockT: null,          // s, the crush closes the front entrance and traps the vestibule (NIST scenario 2: 90 s)
    aset: 90,                   // s, NIST: "most occupants likely would have had less than 90 seconds"
    seed: 1
  };

  // The rear corridor and the exit at the end of it, a what-if. NIST NCSTAR 2 Vol. 1 Section 8.2.4 says an exit
  // beside the lavatories at the back had been eliminated in earlier construction, and Section 7.3.10 puts the
  // passage to the rest rooms at a 7.6 m dead end. Figure 1-5 leaves about 6.1 m of building behind the main room's
  // rear wall at y = 14.5, so the corridor runs back to the rear wall at y = 20.6. Where it sits across that wall,
  // and its width, are assumptions; the report doesn't dimension the old exit.
  const REAR = { x: 11.1, w: 1.8, back: 20.6, wall: 0.3 };

  // limits for plans from the editor (the grid stays at 0.1 m, so a big plan is slow)
  const LIMITS = { size: 80, people: 1500, exits: 12, minDoor: 0.8, wallMin: 0.2, exitDepth: 1.15 };

  function rng32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // ---------- geometry helpers (plan metres) ----------
  function inPoly(poly, x, y) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function polyArea(poly) { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]); return Math.abs(a / 2); }
  // position of (x, y) along a segment (0..len) and across it (signed, + to the left of a -> b)
  function segFrame(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1e-9, ux = dx / len, uy = dy / len;
    return { a, b, len, ux, uy, nx: -uy, ny: ux, along: (x, y) => (x - a[0]) * ux + (y - a[1]) * uy, across: (x, y) => (x - a[0]) * -uy + (y - a[1]) * ux };
  }
  function segDist(f, x, y) { const t = Math.max(0, Math.min(f.len, f.along(x, y))); return Math.hypot(x - (f.a[0] + f.ux * t), y - (f.a[1] + f.uy * t)); }

  // ---------- The Station ----------
  function stationPlan(s) {
    const iw = Math.min(s.interiorDoor, 1.7), sw = s.sideDoor;
    const P = {
      name: 'The Station', rearOpen: !!s.rearOpen, rooms: 5,
      grid: { x0: -OFF, y0: -OFF, w: 27.5, h: s.rearOpen ? 24.0 : 17.5 },
      floors: [
        { rect: [0, 0, 8.5, 7.6], room: 0 },        // main bar room, 8.5 x 7.6 m
        { rect: [8.7, 0, 10.4, 4.4], room: 1 },     // vestibule behind the front double doors
        { rect: [8.5, 4.6, 24.2, 14.5], room: 2 },  // ticket area, dance floor, platform area
        { rect: [10.6, 0, 21.5, 4.6], room: 2 }     // sunroom, open to the main room
      ],
      doors: [
        { rect: [9.55 - iw / 2, 4.4, 9.55 + iw / 2, 4.6], width: iw, label: 'interior door' },
        { rect: [8.7, -0.3, 10.4, 0], width: 1.7, label: 'front doors' },
        { rect: [-0.3, 3.6, 0, 3.6 + sw], width: sw, label: 'bar door' },
        { rect: [24.2, 5.0, 24.5, 5.0 + sw], width: sw, label: 'platform door' }
      ],
      exits: [   // 1.15 m deep: the wall behind a shallow exit pushed people back
        { rect: [8.7, -1.45, 10.4, -0.3], label: 'front', width: 1.7 },
        { rect: [-1.45, 3.6, -0.3, 3.6 + sw], label: 'bar', width: sw },
        { rect: [24.5, 5.0, 25.65, 5.0 + sw], label: 'platform', width: sw }
      ],
      solids: [
        // horseshoe bar against the kitchen wall, and the raised platform
        { fn: (x, y) => (x > 2.0 && x < 6.7 && y > 5.0 && y < 7.6) || ((x - 4.35) ** 2 + (y - 5.0) ** 2 < 2.35 ** 2 && y < 7.6 && x > 0 && x < 8.5) },
        { fn: (x, y) => x > 20.6 && x < 24.2 && y > 7.2 && y < 12.4 }
      ],
      zones: zones(), sampleBox: [-0.5, -0.5, 24.5, 14.5]
    };
    if (s.kitchenOpen) {
      P.floors.push({ rect: [0, 7.8, 7.4, 9.6], room: 3 }, { rect: [7.4, 8.4, 8.5, 8.4 + sw], room: 3 });
      P.doors.push({ rect: [-0.3, 8.3, 0, 8.3 + sw], width: sw, label: 'kitchen door' });
      P.exits.push({ rect: [-1.45, 8.3, -0.3, 8.3 + sw], label: 'kitchen', width: sw });
    }
    // The rear corridor: a door out of the main room, the corridor itself, and a door to the outside at the far end.
    // It goes in last so the front stays gate 0 and the platform gate 2, which step() closes by index.
    if (s.rearOpen) {
      const rx = REAR.x + (REAR.w - sw) / 2, back = REAR.back, out = back + REAR.wall;
      P.floors.push({ rect: [REAR.x, 14.8, REAR.x + REAR.w, back], room: 4 });
      P.doors.push({ rect: [rx, 14.5, rx + sw, 14.8], width: sw, label: 'rear corridor door' },
        { rect: [rx, back, rx + sw, out], width: sw, label: 'rear exit door' });
      P.exits.push({ rect: [rx, out, rx + sw, out + LIMITS.exitDepth], label: 'rear', width: sw });
    }
    // A leaf that swings into the club sweeps a square as wide as the door on the club side: hinge h, along the
    // closed leaf u, into the club n
    if (s.interiorSwingIn) Object.assign(P.doors[0], { swingIn: true, gate: 0, hinge: [9.55 - iw / 2, 4.5], u: [1, 0], n: [0, 1] });
    if (s.platformSwingIn) Object.assign(P.doors[3], { swingIn: true, gate: 2, hinge: [24.35, 5.0], u: [0, 1], n: [-1, 0] });
    return P;
  }

  // start zones and NIST densities
  function zones() {
    return [
      { name: 'dance floor and platform area', d: 2.17, inside: (x, y) => x > 8.8 && x < 24.0 && y > 4.8 && y < 14.3 && !(x < 10.8 && y < 7.6) && !(x > 20.3 && x < 24.2 && y > 6.9 && y < 12.7) },
      { name: 'sunroom', d: 1.56, inside: (x, y) => x > 10.8 && x < 21.3 && y > 0.2 && y < 4.4 },
      { name: 'main bar room', d: 0.72, inside: (x, y) => x > 0.2 && x < 8.3 && y > 0.2 && y < 7.4 && !((x > 1.6 && x < 7.1 && y > 4.6) || ((x - 4.35) ** 2 + (y - 5.0) ** 2 < 2.75 ** 2)) }
    ];
  }

  // ---------- plans from the editor ----------
  // A plan the editor saves (JSON, plan metres, y up):
  //   { name, wallThickness, walls: [{a:[x,y], b:[x,y]}], doors: [{a, b}], exits: [{a, b, label, main, swingIn}],
  //     obstacles: [{poly:[[x,y],...]}], zones: [{poly, density, name}] }
  // Walls are lines; doors cut an opening in them; an exit is an opening in an outside wall, and a 1.15 m strip just
  // outside it counts as out. Floor is everything the start zones reach without crossing a wall. check() lists what
  // stops a plan from running.
  function fromJSON(J) {
    const t = Math.max(LIMITS.wallMin, +J.wallThickness || 0.2);
    const pts = [];
    for (const w of J.walls || []) pts.push(w.a, w.b);
    for (const z of J.zones || []) pts.push(...z.poly);
    for (const o of J.obstacles || []) pts.push(...o.poly);
    if (!pts.length) return { error: 'The plan has no walls or people yet.' };
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const M = LIMITS.exitDepth + 1.5;
    // the grid starts on a whole cell, so cell centres sit at x.x5 as in The Station's hand-built grid
    const x0 = Math.floor((Math.min(...xs) - M) / CS) * CS, y0 = Math.floor((Math.min(...ys) - M) / CS) * CS;
    const w = Math.ceil((Math.max(...xs) + M - x0) / CS) * CS, h = Math.ceil((Math.max(...ys) + M - y0) / CS) * CS;
    if (w > LIMITS.size + 2 * M || h > LIMITS.size + 2 * M) return { error: `The plan is ${(w - 2 * M).toFixed(0)} by ${(h - 2 * M).toFixed(0)} m. The simulator takes plans up to ${LIMITS.size} m on a side; check the scale.` };
    const exits = (J.exits || []).slice().sort((p, q) => (q.main ? 1 : 0) - (p.main ? 1 : 0));   // the main entrance is gate 0
    return {
      name: J.name || 'Your plan', grid: { x0, y0, w, h }, traced: true, wallThickness: t,
      walls: J.walls || [], doorSegs: (J.doors || []).map(snapSeg), exitSegs: exits.map(snapSeg), obstacles: J.obstacles || [],
      zones: (J.zones || []).map((z, i) => {
        const bx = z.poly.map(p => p[0]), by = z.poly.map(p => p[1]);
        return { name: z.name || 'area ' + (i + 1), d: Math.max(0, +z.density || 0), poly: z.poly, box: [Math.min(...bx), Math.min(...by), Math.max(...bx), Math.max(...by)], inside: (x, y) => inPoly(z.poly, x, y) };
      })
    };
  }

  // A straight door or exit k cells wide is moved (by under 0.05 m) so its ends fall on cell edges and it opens
  // exactly k cells. Otherwise a 0.91 m door opened 9 or 10 cells depending on where the grid lines fell, and the
  // traced Station ran 10% faster than the hand-built one in scenario 2 (2026-12-20)
  function snapSeg(e) {
    const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1], len = Math.hypot(dx, dy);
    const ax = Math.abs(dy) < 1e-6 * (len || 1) ? 0 : Math.abs(dx) < 1e-6 * (len || 1) ? 1 : -1;
    if (ax < 0 || !len) return e;
    const k = Math.max(1, Math.round(len / CS)), sgn = Math.sign(ax ? dy : dx), mid = ((ax ? e.a[1] : e.a[0]) + (ax ? e.b[1] : e.b[0])) / 2;
    const lo = Math.round((mid - k * CS / 2) / CS) * CS, hi = lo + k * CS;
    const p = sgn > 0 ? [lo, hi] : [hi, lo];
    const a = ax ? [e.a[0], p[0]] : [p[0], e.a[1]], b = ax ? [e.b[0], p[1]] : [p[1], e.b[1]];
    return Object.assign({}, e, { a, b, drawnWidth: len });
  }

  // ---------- build the grid ----------
  function build(P) {
    const g = P.grid, offX = -g.x0, offY = -g.y0;
    const W = Math.round(g.w / CS), H = Math.round(g.h / CS), n = W * H;
    const base = new Uint8Array(n).fill(1), zone = new Uint8Array(n).fill(2), room = new Int32Array(n).fill(-1);
    const vmul = new Float32Array(n).fill(1), kcell = new Float32Array(n).fill(1.40);
    const gates = [], doors = [], problems = [];
    const cx = i => (i + 0.5) * CS - offX, cy = j => (j + 0.5) * CS - offY;   // cell centre in plan metres
    const cells = (x0, y0, x1, y1) => {
      const out = [];
      for (let j = Math.round((y0 + offY) / CS); j < Math.round((y1 + offY) / CS); j++)
        for (let i = Math.round((x0 + offX) / CS); i < Math.round((x1 + offX) / CS); i++) if (i >= 0 && j >= 0 && i < W && j < H) out.push(j * W + i);
      return out;
    };
    const near = (f, r, fn) => {   // cells within r of a segment
      const i0 = Math.max(0, Math.floor((Math.min(f.a[0], f.b[0]) - r + offX) / CS)), i1 = Math.min(W - 1, Math.ceil((Math.max(f.a[0], f.b[0]) + r + offX) / CS));
      const j0 = Math.max(0, Math.floor((Math.min(f.a[1], f.b[1]) - r + offY) / CS)), j1 = Math.min(H - 1, Math.ceil((Math.max(f.a[1], f.b[1]) + r + offY) / CS));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (segDist(f, cx(i), cy(j)) <= r) fn(j * W + i, i, j);
    };
    const addGate = (cs_, label, width, x, y) => { for (const c of cs_) { base[c] = 2; zone[c] = 3; }
      gates.push({ id: gates.length, label, x: x + offX, y: y + offY, tx: 1, ty: 0, width, open: true, cells: cs_, apron: cs_, main: true }); };
    let roomArea = [];

    if (!P.traced) {
      // The Station: floor rectangles carved out of solid
      for (const f of P.floors) for (const c of cells(...f.rect)) { base[c] = 0; if (f.room != null) room[c] = f.room; }
      for (const d of P.doors) { const cs_ = cells(...d.rect); for (const c of cs_) base[c] = 0; doors.push(Object.assign({}, d, { cells: cs_ })); }
      for (const e of P.exits) addGate(cells(...e.rect), e.label, e.width, (e.rect[0] + e.rect[2]) / 2, (e.rect[1] + e.rect[3]) / 2);
      for (const s of P.solids) for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (s.fn(cx(i), cy(j))) base[j * W + i] = 1;
      for (let r = 0; r < P.rooms; r++) roomArea.push(0);
    } else {
      // A traced plan: walls are solid lines, everything the start zones reach is floor
      const t = P.wallThickness, wall = new Uint8Array(n);
      const R = t / 2;   // cells whose centres are within half the thickness; at 0.2 m even a diagonal wall leaves no gap
      for (const w of P.walls) near(segFrame(w.a, w.b), R, c => { wall[c] = 1; });
      for (const o of P.obstacles) {
        const bx = o.poly.map(p => p[0]), by = o.poly.map(p => p[1]);
        for (const c of cells(Math.min(...bx), Math.min(...by), Math.max(...bx), Math.max(...by))) { const i = c % W, j = (c / W) | 0; if (inPoly(o.poly, cx(i), cy(j))) wall[c] = 1; }
      }
      const cut = R + 0.1;   // a door or exit clears the wall a little past its faces
      const doorCells = P.doorSegs.map(d => { const f = segFrame(d.a, d.b), out = []; near(f, cut, (c, i, j) => { const a = f.along(cx(i), cy(j)); if (a > 0 && a < f.len && wall[c]) out.push(c); }); return { f, cells: out, d }; });
      for (const dc of doorCells) for (const c of dc.cells) wall[c] = 0;
      // start-zone cells seed the floor
      const fill = (blockExits) => {
        const inside = new Uint8Array(n), stack = [];
        for (const z of P.zones) for (const c of cells(...z.box)) { const i = c % W, j = (c / W) | 0; if (!wall[c] && !blockExits[c] && z.inside(cx(i), cy(j)) && !inside[c]) { inside[c] = 1; stack.push(c); } }
        let leak = -1;
        while (stack.length) {
          const c = stack.pop(), i = c % W, j = (c / W) | 0;
          if (i === 0 || j === 0 || i === W - 1 || j === H - 1) { leak = c; continue; }
          for (const nb of [c - 1, c + 1, c - W, c + W]) if (!inside[nb] && !wall[nb] && !blockExits[nb]) { inside[nb] = 1; stack.push(nb); }
        }
        return { inside, leak };
      };
      // first pass: exits closed, to tell inside from outside
      const exitF = P.exitSegs.map(e => segFrame(e.a, e.b));
      const shut = new Uint8Array(n);
      exitF.forEach(f => near(f, R, c => { shut[c] = 1; }));
      const f1 = fill(shut);
      if (f1.leak >= 0) {
        // the likely gaps: wall ends that touch no other wall
        const tol = 0.05, loose = [];
        P.walls.forEach((w, wi) => { for (const p of [w.a, w.b]) {
          const joined = P.walls.some((v, vi) => vi !== wi && (Math.hypot(v.a[0] - p[0], v.a[1] - p[1]) < tol || Math.hypot(v.b[0] - p[0], v.b[1] - p[1]) < tol || segDist(segFrame(v.a, v.b), p[0], p[1]) < tol));
          if (!joined) loose.push(p);
        } });
        problems.push({ msg: "The walls don't close, so people can walk out of the building without using an exit. " + (loose.length
          ? `The circles mark wall ends that don't meet another wall. Draw from one end to the next, or start the next wall on the end of the last.`
          : 'Look for an opening drawn as a Door in an outside wall, which should be an Exit, or a people area that reaches outside the walls.') });
        for (const p of loose.slice(0, 20)) problems.push({ msg: '', at: p, quiet: true });
      }
      const at = (x, y) => { const i = Math.floor((x + offX) / CS), j = Math.floor((y + offY) / CS); return i >= 0 && j >= 0 && i < W && j < H ? j * W + i : -1; };
      const exitInfo = exitF.map((f, k) => {
        const mx = (f.a[0] + f.b[0]) / 2, my = (f.a[1] + f.b[1]) / 2, e = P.exitSegs[k];
        const L = (s) => { const c = at(mx + f.nx * s, my + f.ny * s); return c >= 0 && f1.inside[c]; };
        const inLeft = L(0.5) || L(0.8), inRight = L(-0.5) || L(-0.8);
        if (inLeft === inRight) { if (f1.leak < 0) problems.push({ msg: `Exit "${e.label || k + 1}" isn't on an outside wall. Draw it across an opening in a wall that has the building on one side only.`, at: [mx, my] }); return null; }
        return { f, out: inLeft ? -1 : 1 };   // sign of 'across' that points outside
      });
      // final grid
      for (let c = 0; c < n; c++) base[c] = f1.inside[c] ? 0 : 1;
      for (const dc of doorCells) for (const c of dc.cells) if (f1.inside[c] || base[c] === 1) base[c] = 0;
      exitInfo.forEach((x, k) => {
        if (!x) return; const f = x.f, e = P.exitSegs[k];
        const doorway = [], strip = [];
        near(f, R + LIMITS.exitDepth + 0.2, (c, i, j) => {
          const a = f.along(cx(i), cy(j)), s = f.across(cx(i), cy(j)) * x.out;
          if (a <= 0 || a >= f.len) return;
          if (s > -cut && s <= R) doorway.push(c); else if (s > R && s <= R + LIMITS.exitDepth) strip.push(c);
        });
        for (const c of doorway) base[c] = 0;
        doors.push({ cells: doorway, width: f.len, label: (e.label || 'exit ' + (k + 1)) + ' door', exitOf: gates.length,
          swingIn: !!e.swingIn, gate: gates.length, hinge: f.a, u: [f.ux, f.uy], n: [-f.nx * x.out, -f.ny * x.out] });
        const mx = (f.a[0] + f.b[0]) / 2 + f.nx * x.out * (R + LIMITS.exitDepth / 2), my = (f.a[1] + f.b[1]) / 2 + f.ny * x.out * (R + LIMITS.exitDepth / 2);
        addGate(strip, e.label || 'exit ' + (gates.length + 1), f.len, mx, my);
      });
      for (const dc of doorCells) doors.push({ cells: dc.cells.filter(c => base[c] === 0), width: dc.f.len, label: 'door' });
      // rooms for the SFPE model: floor split by the doors
      const isDoor = new Uint8Array(n); for (const d of doors) for (const c of d.cells) isDoor[c] = 1;
      let nr = 0;
      for (let c0 = 0; c0 < n; c0++) {
        if (base[c0] !== 0 || isDoor[c0] || room[c0] >= 0) continue;
        const stack = [c0]; room[c0] = nr;
        while (stack.length) { const c = stack.pop(); for (const nb of [c - 1, c + 1, c - W, c + W]) if (nb >= 0 && nb < n && base[nb] === 0 && !isDoor[nb] && room[nb] < 0) { room[nb] = nr; stack.push(nb); } }
        nr++;
      }
      for (let r = 0; r < nr; r++) roomArea.push(0);
      for (const d of P.doorSegs) { const f = segFrame(d.a, d.b); if (f.len < LIMITS.minDoor - 1e-6) problems.push({ warn: true, msg: `A door is ${f.len.toFixed(2)} m wide. In this model nobody fits through doors under ${LIMITS.minDoor} m.`, at: [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2] }); }
      for (const f of exitF) if (f.len < LIMITS.minDoor - 1e-6) problems.push({ warn: true, msg: `An exit is ${f.len.toFixed(2)} m wide. In this model nobody fits through openings under ${LIMITS.minDoor} m.`, at: [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2] });
      if (!P.exitSegs.length) problems.push({ msg: 'The plan has no exits. Draw at least one across an opening in an outside wall.' });
      if (P.exitSegs.length > LIMITS.exits) problems.push({ msg: `The simulator takes up to ${LIMITS.exits} exits.` });
      if (!P.zones.length) problems.push({ msg: 'Nobody is in the building. Draw an area where people start and give it a density.' });
    }
    // SFPE density is people per walkable area of each room (the obstacles don't count)
    for (let c = 0; c < n; c++) if (room[c] >= 0 && base[c] === 0) roomArea[room[c]] += CS * CS;
    for (let c = 0; c < n; c++) if (room[c] >= 0 && base[c] !== 0) room[c] = -1;
    const swing = doors.filter(d => d.swingIn).map(d => {
      const w = d.width, [hx, hy] = d.hinge, [ux, uy] = d.u, [nx, ny] = d.n;
      return Object.assign(d, { hx, hy, cx: hx + ux * w, cy: hy + uy * w, ox: hx + nx * w, oy: hy + ny * w,
        inSweep: (x, y) => { const a = (x - hx) * ux + (y - hy) * uy, b = (x - hx) * nx + (y - hy) * ny; return a > 0 && a < w && b > 0 && b < w; } });
    });
    return { W, H, cs: CS, base, zone, gateCell: new Int8Array(n).fill(-1), gates, portals: [], outline: [], cams: [], room, roomArea, vmul, kcell, doors, swing,
      off: offX, offX, offY, problems, plan: P };
  }

  // anything that stops a plan from running: errors from build, and start areas that can't reach an exit
  function check(V, S) {
    const errs = V.problems.filter(p => !p.warn), warns = V.problems.filter(p => p.warn);
    if (!errs.length && V.gates.length) {
      const D = V.gates.map(g => S.dijkstra(V, g.apron, null));
      V.plan.zones.forEach(z => {
        let any = false, cut = 0;
        for (let j = 0; j < V.H && !any; j++) for (let i = 0; i < V.W; i++) {
          const c = j * V.W + i, x = (i + 0.5) * CS - V.offX, y = (j + 0.5) * CS - V.offY;
          if (V.base[c] !== 0 || !z.inside(x, y)) continue;
          if (D.some(d => isFinite(d[c]))) { any = true; break; } cut++;
        }
        if (!any && cut) errs.push({ msg: `Nobody in "${z.name}" can reach an exit. Check the doors between that area and the exits.` });
      });
    }
    return { errors: errs, warnings: warns };
  }

  function place(s, V, S) {
    const rng = rng32(s.seed * 7919 + 13);
    const P = V.plan, Z = P.zones, ox = V.offX, oy = V.offY;
    // zone areas from the grid
    const area = Z.map(z => { let a = 0; for (let j = 0; j < V.H; j++) for (let i = 0; i < V.W; i++) if (V.base[j * V.W + i] === 0 && z.inside((i + 0.5) * CS - ox, (j + 0.5) * CS - oy)) a += CS * CS; return a; });
    const w = Z.map((z, i) => area[i] * z.d), tot = w.reduce((a, b) => a + b, 0);
    const N = s.N != null ? s.N : Math.round(tot);
    if (!(tot > 0) || N < 1) throw new Error('nobody to place: give a start area a density above zero');
    const cnt = w.map(v => Math.round(N * v / tot)); cnt[0] += N - cnt.reduce((a, b) => a + b, 0);
    // people at least 0.5 m apart, closer if the crowd is too big to fit
    let pts = [];
    for (const dmin of [0.5, 0.45, 0.4, 0.36, 0.33]) { pts = []; let ok = true;
    Z.forEach((z, zi) => { if (!ok) return;
      const B = P.sampleBox || z.box, bw = B[2] - B[0], bh = B[3] - B[1];
      let got = 0, tries = 0;
      while (got < cnt[zi] && tries++ < 400000) {
        const x = rng() * bw + B[0], y = rng() * bh + B[1];
        if (!z.inside(x, y)) continue;
        const c = Math.floor((y + oy) / CS) * V.W + Math.floor((x + ox) / CS); if (V.base[c] !== 0) continue;
        let ok = true; for (const p of pts) if ((p.x - x - ox) ** 2 + (p.y - y - oy) ** 2 < dmin * dmin) { ok = false; break; }
        if (ok) { pts.push({ x: x + ox, y: y + oy, zone: zi }); got++; }
      }
      if (got < cnt[zi]) ok = false;
    });
    if (ok) break; }
    if (pts.length < N) throw new Error('too many people to fit in the building');
    // walking distance to each exit, from the engine's own distance maps
    const D = V.gates.map(g => S.dijkstra(V, g.apron, null));
    const dAt = (g, p) => D[g][Math.floor(p.y / CS) * V.W + Math.floor(p.x / CS)];
    const detour = pts.map(p => dAt(0, p) - Math.min(...V.gates.map((g, k) => dAt(k, p))));
    const order = pts.map((p, i) => i).sort((a, b) => detour[a] - detour[b]);
    const nFront = Math.round(s.frontShare * N);
    const front = new Set(order.slice(0, nFront));
    // free walking speed: normal, mean 1.34 m/s, sd 0.26 (the engine's default), but no slower than 0.8 m/s. At the
    // engine's own floor of 0.6 m/s the push from the two jambs of a 0.91 m door balanced a lone walker's drive and
    // they stopped 0.4 m short of the interior door for good (seed 2, 2026-12-19)
    const gauss = () => { let u = 0; while (u === 0) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); };
    return pts.map((p, i) => ({ x: p.x, y: p.y, v0: Math.max(0.8, Math.min(2.0, 1.34 + 0.26 * gauss())),
      tDep: s.preMin + rng() * (s.preMax - s.preMin), pref: front.has(i) ? 0 : -1, zone: p.zone }));
  }

  // settings.plan: a plan from fromJSON() (the editor); without it, The Station
  function create(S, settings) {
    const s = Object.assign({}, SETTINGS, settings || {});
    if (s.plan && settings.N == null) s.N = null;   // a traced plan's crowd comes from its densities
    const V = build(s.plan || stationPlan(s));
    if (s.plan) { const ch = check(V, S); if (ch.errors.length) throw new Error(ch.errors.map(e => e.msg).join(' ')); }
    const agents = place(s, V, S);
    // queueSight 0: everyone keeps the exit they picked. With switching toward shorter lines on, people in the
    // vestibule turned back through the 0.91 m door and the crowd locked (2026-12-19 tests)
    const sim = S.createSim(Object.assign({ _venue: V, _agents: agents, cams: [], seed: s.seed, tMax: 900, prefBonus: 1e4, queueSight: 0,
      mode: s.model === 'sfpe' ? 'sfpe' : 'social',
      // wall push range 0.15 m (engine default 0.2). At 0.2 nobody got through 0.8 m doors and slow walkers stalled in
      // the kitchen passage; at 0.15 the NIST check gives 185-192 s against NIST's 188-202 s and nobody enters a wall
      wallB: 0.15 }, settings && settings._engine || {}));
    sim.station = { s, agents, V, S };
    // NIST's scenario 2 closes the front at 90 s and counts everyone then in the vestibule as trapped (21 in
    // buildingEXODUS), as the crush did on the night. step() holds them in place, and the run ends once everyone
    // else is out instead of running to 900 s.
    if (!s.plan && s.frontBlockT != null) {
      const done0 = sim.done;
      sim.done = () => done0() || (sim.station.trapped != null && sim.exited + sim.station.trapped.length >= sim.N);
    }
    // doors that swing in start shut, held by their closers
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
    // exits closed by fire or by the crush at a set time (The Station's gates: 0 front, 2 platform)
    if (!st.s.plan) {
      if (st.s.platformBlockT != null && sim.t >= st.s.platformBlockT && V.gates[2].open) sim.setGate(2, false, 'scenario');
      if (st.s.frontBlockT != null && sim.t >= st.s.frontBlockT && V.gates[0].open) {
        sim.setGate(0, false, 'scenario');
        st.trapped = [];
        for (let k = 0; k < sim.N; k++) if (sim.status[k] !== 2 && sim.x[k] - V.offX > 8.6 && sim.x[k] - V.offX < 10.5 && sim.y[k] - V.offY < 4.5) st.trapped.push(k);
        st.trapAt = st.trapped.map(k => [sim.x[k], sim.y[k]]);
      }
      if (st.trapped) st.trapped.forEach((k, i) => { sim.x[k] = st.trapAt[i][0]; sim.y[k] = st.trapAt[i][1]; sim.vx[k] = 0; sim.vy[k] = 0; });
    }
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

  // Doors that swing in (against the way out). Such a door has to be pulled back toward the crowd to open,
  // so it opens only when at most one person, the one pulling it, stands in the square its leaf sweeps; it takes them
  // 1 s. A closer shuts it once the doorway and that square have been empty for 3 s. While it is shut, each person
  // waiting within 5 m of it, close enough to see it isn't opening, gives up after 10 to 30 s (their own patience) and heads for their next nearest exit.
  const OPEN_T = 1.0, CLOSER_T = 3.0, WAIT_R = 5, PAT_MIN = 10, PAT_MAX = 30;
  function swingDoors(sim) {
    const st = sim.station, V = st.V, S = st.S, dt = sim.cfg.dt, ox = V.offX, oy = V.offY;
    if (!st.wait) { const r = rng32(st.s.seed * 7907 + 3); st.wait = new Float32Array(sim.N); st.patience = Float32Array.from({ length: sim.N }, () => PAT_MIN + r() * (PAT_MAX - PAT_MIN)); st.gaveUp = 0; }
    for (const d of V.swing) {
      const mx = (d.hx + d.cx) / 2 + ox, my = (d.hy + d.cy) / 2 + oy;
      let inSweep = 0, nearDoor = 0;
      for (let k = 0; k < sim.N; k++) {
        if (sim.status[k] !== 1) continue;
        if (d.inSweep(sim.x[k] - ox, sim.y[k] - oy)) inSweep++;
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
        // only people on the club side, who would have to pull the door, give up on it. Someone already through it,
        // in the vestibule a step from the front exit, gave up, turned back for the bar and was shut in by the
        // closer for good (scenario 2, interior door swinging in, seed 9, 2026-12-20)
        if ((sim.x[k] - ox - d.hx) * d.n[0] + (sim.y[k] - oy - d.hy) * d.n[1] <= 0) continue;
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

  const API = { SETTINGS, LIMITS, stationPlan, fromJSON, build, check, zones, place, create, step, inPoly, polyArea, OFF, CS };
  root.Station = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
