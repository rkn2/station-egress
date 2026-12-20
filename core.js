/* Stadium egress sim core: agent-based crowd + operator decisions + twin surprise.
 * Runs in the browser (window.StadiumSim) and in Node (require('./core.js')).
 * Schematic venue, not Beaver Stadium geometry. One agent = one person.
 */
(function (root) {
  'use strict';

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(rng) {
    let u = 0; while (u === 0) u = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  }

  const DEFAULTS = {
    W: 260, H: 200, cx: 130, cy: 100,
    pitch: { a: 50, b: 30 },
    bowlWall: { a: 86, b: 62 },
    outerWall: { a: 100, b: 76 },
    wallHalf: 1.0,
    nPortals: 16, portalWidth: 4,
    nGates: 8, gateWidth: 4, gateOffset: 0,
    vomFlowPerM: 1.3,
    vomBlockNear: 8,
    landingHold: 25,            // people a stair or escalator landing holds; the rest wait on the concourse where others can see them
    aisleSpacing: 7,            // m between stair aisles in the stands (assumption, about 14 seats)
    stairSpeed: 0.61,           // m/s, Weidmann (1993) free speed up stairs, horizontal component
    rowSpeed: 0.5,              // m/s shuffling along a row to the aisle
    aisleFlow: 1.32,            // people/s per aisle, 66 people/m/min (Green Guide 5th/6th ed. stepped surfaces) on a 1.2 m aisle            // hold a vomitory queue when more than this many people are within 1.5 m of its mouth           // people per metre per second out of a vomitory
    venueData: null,            // polygon venue (OpenStreetMap); null keeps the schematic oval
    mainGateWidth: 10, portalSpacing: 20, concourseWidth: 15, fieldBuffer: 4,
    N: 10000,
    dt: 0.1,
    radius: 0.25,
    v0Mean: 1.34, v0Sd: 0.26,
    tau: 0.5,
    repA: 2.0, repB: 0.3, repLambda: 0.3,
    wallA: 3.0, wallB: 0.2,
    denseThreshold: 2.2,        // people/m2, Fruin's worst walkway level (F); the model does not reach crush densities
    start: 'postgame',          // 'postgame' (final whistle) | 'ingame' (seated until they learn of trouble) | 'evacuation' (alarm at t = 0)
    // when fans still seated at the whistle get up: lognormal, median 26 s, truncated to 5-70 s, fitted to the
    // percentiles Aucoin et al. (2018, FEMTC) filmed at a 24,000-seat stadium (10% 10 s, 50% 26 s, 90% 57 s)
    postgameMu: 3.26, postgameSigma: 0.7, postgameMin: 5, postgameMax: 70,
    earlyLeave: 0,              // share gone before the whistle (Aucoin 32-34%; MetLife 2026 4% in close games); 0 = full house
    // response to an alarm or announcement while seated: lognormal mu 3.932, sigma 0.44 (mean 55.6 s), from a voice-alarm
    // evacuation of a 1,200-seat theatre (Galea et al. 2017, Fire and Materials 41:467)
    evacMu: 3.932, evacSigma: 0.44,
    pPreferEntryGate: 0.6, prefBonus: 30,
    window: 10,                 // s, twin observation window
    gateSight: 15, incidentSight: 30, queueSight: 25, queueRadius: 12,
    paDelayMin: 5, paDelayMax: 20,  // the message takes 15 s per cycle in Galea et al. (2017)
    paCompliance: 0.55,         // 43-66% followed a redirect to a non-nearest exit in station trials (Galea et al. 2017, FSJ 91:908)
    contagionRate: 0.15,        // per s per informed neighbour within 1.5 m; no published rate exists (assumption, see sensitivity runs)
    rerouteEvery: 5, rerouteMargin: 15,
    fleeBoost: 1.4, fleeTime: 30,
    gateFlowPerM: 1.2,          // used only for route cost, not enforced
    incident: null,             // {t, x, y, r} scheduled incident
    policy: null,               // scripted operator, see makePolicy
    baseline: null,             // {window, mu:[[...]], var:[[...]]}
    cams: null,                 // [{x,y,r}] camera views; default is one per gate plus four on the concourse
    detectMinInside: 0.1,       // the twin only judges windows while at least this share of fans is inside
    tMax: 1800,
    // movement model: 'social' (social force with Weidmann speed-density) or 'sfpe' (SFPE Handbook hydraulic
    // model as Pathfinder runs it: no collisions, speed from room density, door flow limited)
    mode: 'social',
    densitySpeed: false,        // off: it double-counted crowding (corridor test 2026-12-12 ran 3-4x slower than Weidmann). On: also slow the desired speed by Weidmann's density curve (on top of the pushes)
    doorFlowLimit: false,       // limit flow through V.doors (always on in sfpe mode)
    doorSpecificFlow: 1.316,    // people/s per metre of effective width (SFPE max specific flow, as Pathfinder uses)
    doorBoundary: 0.15,         // m lost on each side of a door (SFPE boundary layer)
    sfpeMinFrac: 0.15,          // slowest speed as a share of free speed (Pathfinder default)
    seed: 1
  };

  // ---------- geometry ----------
  function ellDist(x, y, cx, cy, e) {
    const dx = x - cx, dy = y - cy;
    const r = Math.sqrt(dx * dx + dy * dy);
    const q = Math.sqrt((dx / e.a) ** 2 + (dy / e.b) ** 2);
    if (q < 1e-9) return -Math.min(e.a, e.b);
    return (q - 1) * r / q;
  }

  function buildVenue(c) {
    if (c.venueData) {
      const SV = (typeof module !== 'undefined' && module.exports) ? require('./venue_osm.js') : root.StadiumVenue;
      return SV.buildPolygonVenue(c, c.venueData);
    }
    const W = c.W, H = c.H, n = W * H;
    const base = new Uint8Array(n);    // 0 walkable, 1 wall, 2 outside
    const zone = new Uint8Array(n);    // 0 pitch/wall, 1 seating, 2 concourse, 3 outside
    const gateCell = new Int8Array(n).fill(-1);
    const gates = [], portals = [];
    for (let k = 0; k < c.nGates; k++) {
      const t = 2 * Math.PI * k / c.nGates + c.gateOffset;
      const tx = -c.outerWall.a * Math.sin(t), ty = c.outerWall.b * Math.cos(t), tl = Math.hypot(tx, ty);
      gates.push({ id: k, label: 'G' + (k + 1), x: c.cx + c.outerWall.a * Math.cos(t), y: c.cy + c.outerWall.b * Math.sin(t),
        tx: tx / tl, ty: ty / tl, width: c.gateWidth, open: true, cells: [], apron: [] });
    }
    for (let k = 0; k < c.nPortals; k++) {
      const t = 2 * Math.PI * (k + 0.5) / c.nPortals;
      const tx = -c.bowlWall.a * Math.sin(t), ty = c.bowlWall.b * Math.cos(t), tl = Math.hypot(tx, ty);
      portals.push({ x: c.cx + c.bowlWall.a * Math.cos(t), y: c.cy + c.bowlWall.b * Math.sin(t), tx: tx / tl, ty: ty / tl });
    }
    const inOpening = (list, x, y, w) => {
      for (let k = 0; k < list.length; k++) {
        const o = list[k];
        const dx = x - o.x, dy = y - o.y;
        if (Math.abs(dx * o.tx + dy * o.ty) < w / 2 && dx * dx + dy * dy < (w / 2 + c.wallHalf + 1) ** 2) return k;
      }
      return -1;
    };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const idx = j * W + i, x = i + 0.5, y = j + 0.5;
      const dP = ellDist(x, y, c.cx, c.cy, c.pitch);
      const dB = ellDist(x, y, c.cx, c.cy, c.bowlWall);
      const dO = ellDist(x, y, c.cx, c.cy, c.outerWall);
      if (dO > c.wallHalf) { base[idx] = 2; zone[idx] = 3; }
      else if (dP < 0) { base[idx] = 1; }
      else if (Math.abs(dB) <= c.wallHalf) { base[idx] = inOpening(portals, x, y, c.portalWidth) >= 0 ? 0 : 1; zone[idx] = 2; }
      else if (Math.abs(dO) <= c.wallHalf) {
        const g = inOpening(gates, x, y, c.gateWidth);
        if (g >= 0) { base[idx] = 0; gateCell[idx] = g; gates[g].cells.push(idx); } else base[idx] = 1;
        zone[idx] = 2;
      } else { base[idx] = 0; zone[idx] = dB < 0 ? 1 : 2; }
    }
    for (const g of gates) {
      for (let j = Math.max(0, Math.floor(g.y - 5)); j < Math.min(H, Math.ceil(g.y + 5)); j++)
        for (let i = Math.max(0, Math.floor(g.x - 5)); i < Math.min(W, Math.ceil(g.x + 5)); i++) {
          const idx = j * W + i;
          if (base[idx] === 2 && (i + 0.5 - g.x) ** 2 + (j + 0.5 - g.y) ** 2 < 16) g.apron.push(idx);
        }
    }
    return { W, H, base, zone, gateCell, gates, portals };
  }

  // ---------- distance fields ----------
  const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

  function dijkstra(V, seeds, blocked) {
    const W = V.W, H = V.H, n = W * H;
    const dist = new Float32Array(n).fill(Infinity);
    const heapI = new Int32Array(n * 9 + seeds.length), heapD = new Float32Array(n * 9 + seeds.length);   // a cell can be pushed once per neighbour (n * 4 overflowed silently on open fine grids)
    let hs = 0;
    const push = (i, d) => {
      let k = hs++; if (k >= heapI.length) throw new Error('dijkstra heap overflow'); heapI[k] = i; heapD[k] = d;
      while (k > 0) { const p = (k - 1) >> 1; if (heapD[p] <= heapD[k]) break;
        let ti = heapI[p]; heapI[p] = heapI[k]; heapI[k] = ti; let td = heapD[p]; heapD[p] = heapD[k]; heapD[k] = td; k = p; }
    };
    const pop = () => {
      const i = heapI[0], d = heapD[0]; hs--;
      heapI[0] = heapI[hs]; heapD[0] = heapD[hs];
      let k = 0;
      for (;;) { const l = 2 * k + 1, r = l + 1; let m = k;
        if (l < hs && heapD[l] < heapD[m]) m = l; if (r < hs && heapD[r] < heapD[m]) m = r;
        if (m === k) break;
        let ti = heapI[m]; heapI[m] = heapI[k]; heapI[k] = ti; let td = heapD[m]; heapD[m] = heapD[k]; heapD[k] = td; k = m; }
      return [i, d];
    };
    const done = new Uint8Array(n);
    for (const s of seeds) { dist[s] = 0; push(s, 0); }
    const ok = (idx) => V.base[idx] === 0 && !(blocked && blocked[idx]);
    while (hs > 0) {
      const [i, d] = pop();
      if (d > dist[i] || done[i]) continue;
      done[i] = 1;
      const x = i % W, y = (i / W) | 0;
      for (const [dx, dy, w] of NB) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (!ok(ni)) continue;
        if (dx && dy) { // no corner cutting
          const a = y * W + nx, b = ny * W + x;
          if (!(ok(a) || V.base[a] === 2) || !(ok(b) || V.base[b] === 2)) continue;
        }
        const nd = Math.fround(d + w * (V.cs || 1));   // compare in float32 like the stored distances, or rounding up re-queued cells without end
        if (nd < dist[ni]) { dist[ni] = nd; push(ni, nd); }
      }
    }
    return dist;
  }

  function gradient(V, dist) {
    const W = V.W, H = V.H, n = W * H;
    const gx = new Float32Array(n), gy = new Float32Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, dc = dist[i];
      if (!isFinite(dc)) continue;
      let sx = 0, sy = 0, best = dc, bx = 0, by = 0;
      for (const [dx, dy, w] of NB) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const dn = dist[ny * W + nx];
        if (!isFinite(dn)) continue;
        const s = (dc - dn) / w;
        sx += s * dx / w; sy += s * dy / w;
        if (dn < best) { best = dn; bx = dx / w; by = dy / w; }
      }
      let l = Math.hypot(sx, sy);
      if (l < 1e-6) { sx = bx; sy = by; l = Math.hypot(sx, sy) || 1; }
      gx[i] = sx / l; gy[i] = sy / l;
    }
    return { dist, gx, gy };
  }

  function sampleField(V, F, x, y) {
    const W = V.W, CSf = V.cs || 1;
    const fx = x / CSf - 0.5, fy = y / CSf - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    let sx = 0, sy = 0, sw = 0, d = 0, dw = 0;
    for (let k = 0; k < 4; k++) {
      const xi = x0 + (k & 1), yi = y0 + (k >> 1);
      if (xi < 0 || yi < 0 || xi >= W || yi >= V.H) continue;
      const i = yi * W + xi, dc = F.dist[i];
      if (!isFinite(dc)) continue;
      const w = (1 - Math.abs(fx - xi)) * (1 - Math.abs(fy - yi));
      sx += w * F.gx[i]; sy += w * F.gy[i]; sw += w; d += w * dc; dw += w;
    }
    if (dw === 0) return null;
    const l = Math.hypot(sx, sy) || 1;
    return { dx: sx / l, dy: sy / l, d: d / dw };
  }

  function weidmann(rho) {
    if (rho <= 0.19) return 1;
    const v = 1 - Math.exp(-1.913 * (1 / rho - 1 / 5.4));
    return Math.max(0.08, Math.min(1, v));
  }

  // ---------- scripted operator policies (for batch runs) ----------
  // kind: 'none' | 'delay' (act d seconds after incident) | 'surprise' (act when twin surprise crosses threshold)
  function makePolicy(p) {
    if (!p || p.kind === 'none') return null;
    let done = false;
    return function (sim) {
      if (done || !sim.incident) return;
      const tInc = sim.incident.t0;
      let fire = false;
      if (p.kind === 'delay') fire = sim.t >= tInc + p.delay;
      else if (p.kind === 'surprise') { const s = sim.win.twin, n = s.length; fire = n && s[n - 1] > p.threshold && sim.t > tInc && sim.win.inside[n - 1] >= sim.cfg.detectMinInside * sim.N; }
      if (!fire) return;
      done = true;
      const inc = sim.incident;
      if (p.closeNear) for (const g of sim.V.gates) if (Math.hypot(g.x - inc.x, g.y - inc.y) < inc.r + p.closeNear) sim.setGate(g.id, false, 'policy');
      sim.announce('incident', 'policy');
      if (p.closeNear) sim.announce('gates', 'policy');
    };
  }

  // ---------- simulation ----------
  function createSim(opts) {
    const c = Object.assign({}, DEFAULTS, opts || {});
    const rng = mulberry32(c.seed * 2654435761 >>> 0);
    const V = opts && opts._venue ? opts._venue : buildVenue(c);
    const W = V.W, H = V.H, G = V.gates.length;
    if (G > 31) throw new Error('at most 31 gates (bitmask)');
    const CAMS = c.cams || V.cams || V.gates.map(g => ({ x: g.x, y: g.y, r: 20 })).concat([0.5, 2.1, 3.6, 5.2].map(a => ({ x: c.cx + 93 * Math.cos(a), y: c.cy + 69 * Math.sin(a), r: 16 })));
    const solid = new Uint8Array(V.base.length);
    for (let i = 0; i < solid.length; i++) solid[i] = V.base[i] === 1 ? 1 : 0;
    // grid cell size in metres (1 for the stadium; finer for the benchmark rooms)
    const CS = V.cs || 1, WM = W * CS, HM = H * CS, RW = Math.ceil(1 / CS), RF = Math.ceil(2 / CS);
    const cellAt = (px, py) => Math.floor(py / CS) * W + Math.floor(px / CS);
    // cells within 1 m of a wall, so the wall loops can be skipped elsewhere
    const nearWall = new Uint8Array(V.base.length);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (!solid[j * W + i]) continue;
      for (let oy = -RW - 1; oy <= RW + 1; oy++) for (let ox = -RW - 1; ox <= RW + 1; ox++) {
        const a = i + ox, b = j + oy; if (a >= 0 && b >= 0 && a < W && b < H) nearWall[b * W + a] = 1;
      }
    }
    for (const g of V.gates) g.open = true;

    // fields[0] nominal, fields[1] incident-aware
    const nominal = opts && opts._fields ? opts._fields : V.gates.map(g => gradient(V, dijkstra(V, g.apron, null)));
    let aware = nominal;
    let incBlocked = null;

    const N = opts && opts._agents ? opts._agents.length : c.N;
    const x = new Float32Array(N), y = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N);
    const v0 = new Float32Array(N), status = new Uint8Array(N), tDep = new Float32Array(N);
    const pref = new Int8Array(N), target = new Int8Array(N).fill(-1);
    const knownClosed = new Uint32Array(N), knowsInc = new Uint8Array(N);
    const paIncT = new Float32Array(N).fill(Infinity), paGateT = new Float32Array(N).fill(Infinity);
    const boostUntil = new Float32Array(N), nextReroute = new Float32Array(N);
    const exitT = new Float32Array(N).fill(NaN), exitGate = new Int8Array(N).fill(-1);
    const rhoA = new Float32Array(N), surpT = new Float32Array(N).fill(-1e9);

    // place fans in the seating bowl
    const seat = [];
    for (let i = 0; i < V.base.length; i++) if (V.zone[i] === 1 && (V.base[i] === 0 || V.vomitories)) seat.push(i);
    const VOM = V.vomitories ? V.portals : null;
    const vomOf = VOM ? new Int16Array(N) : null;
    // fans walk their row to an aisle, then up the aisle to the vomitory (status stays 0 until they reach the concourse)
    const AIS = V.aisles || null, LARC = V.arcLength || 0;
    const arcD = (a, b) => { const d = Math.abs(a - b) % LARC; return Math.min(d, LARC - d); };
    const seatS = AIS ? new Float32Array(N) : null, seatD = AIS ? new Float32Array(N) : null, aisleOf = AIS ? new Int32Array(N) : null;
    const phase = new Uint8Array(N);   // 0 seated, 1 along the row, 2 on the aisle stairs, 3 at the top waiting for the vomitory
    const aisleList = AIS ? AIS.map(() => []) : null;
    // stairs, escalators and ramps between the upper concourse and the main concourse
    const CONN = V.connectors || null, H1 = V.H1 || V.H;
    const connF = CONN ? (opts && opts._connFields) || CONN.map(cn => gradient(V, dijkstra(V, [Math.floor(cn.top.y) * W + Math.floor(cn.top.x)], null))) : null;
    const ctarget = new Int16Array(N).fill(-1), cq = CONN ? CONN.map(() => []) : null, cqHead = CONN ? new Int32Array(CONN.length) : null;
    const cAcc = CONN ? new Float32Array(CONN.length) : null, ctr = CONN ? CONN.map(() => []) : null, ctrHead = CONN ? new Int32Array(CONN.length) : null;
    const tArr = new Float32Array(N), tLeave = new Float32Array(N);
    const connOut = CONN ? new Int32Array(CONN.length) : null;
    const AGAP = c.stairSpeed / c.aisleFlow, NBIN = 400;      // aisle occupancy in gap-sized bins, to let fans merge only into a free spot
    const aisleOcc = AIS ? new Uint8Array(AIS.length * NBIN) : null;
    const gateD = V.gates.map(() => 0);
    // seat groups: the lower bowl and each upper deck get their share of the crowd
    const groups = V.seatGroups && V.seatGroups.some(g => g.cells) ? V.seatGroups : [{ cells: seat, n: N }];
    let gi = 0, gLeft = groups[0].n;
    for (let k = 0; k < N; k++) {
      while (gLeft <= 0 && gi < groups.length - 1) { gi++; gLeft = groups[gi].n; }
      gLeft--;
      const cells = groups[gi].cells || seat, cell = cells[(rng() * cells.length) | 0];
      x[k] = (cell % W + rng()) * CS; y[k] = (((cell / W) | 0) + rng()) * CS;
      v0[k] = Math.max(0.6, Math.min(2.0, c.v0Mean + c.v0Sd * gauss(rng)));
      if (AIS) {
        const ba = V.aisleFor(x[k], y[k]), A = AIS[ba];
        seatD[k] = Math.max(0, (x[k] - A.x) * A.ux + (y[k] - A.y) * A.uy); seatS[k] = (x[k] - A.x) * A.sx + (y[k] - A.y) * A.sy;
        aisleOf[k] = ba; vomOf[k] = A.vom;
      } else if (VOM) { let bv = 0, bd = Infinity; for (let v = 0; v < VOM.length; v++) { const d = (VOM[v].sx - x[k]) ** 2 + (VOM[v].sy - y[k]) ** 2; if (d < bd) { bd = d; bv = v; } } vomOf[k] = bv; }
      if (c.start === 'postgame') { let v; do { v = Math.exp(c.postgameMu + c.postgameSigma * gauss(rng)); } while (v < c.postgameMin || v > c.postgameMax); tDep[k] = v; }
      else if (c.start === 'ingame') tDep[k] = Infinity;   // watching the game: they get up only if they learn of trouble
      else tDep[k] = Math.exp(c.evacMu + c.evacSigma * gauss(rng));
      // entry gate preference: weighted toward nearer gates
      if (V.vomitories) {
        // Penn State's 2014 evacuation map sends each section to a nearby lettered gate
        let bg = -1, bd = Infinity;
        for (let g = 0; g < G; g++) { if (!V.gates[g].main) continue; const d = (V.gates[g].x - x[k]) ** 2 + (V.gates[g].y - y[k]) ** 2; if (d < bd) { bd = d; bg = g; } }
        pref[k] = bg;
      } else if (rng() < c.pPreferEntryGate) {
        let tot = 0;
        const px = VOM ? VOM[vomOf[k]].x : x[k], py = VOM ? VOM[vomOf[k]].y : y[k];
        for (let g = 0; g < G; g++) { const s = sampleField(V, nominal[g], px, py); gateD[g] = s ? 1 / (s.d + 20) ** 2 : 0; tot += gateD[g]; }
        let u = rng() * tot, g = 0; while (g < G - 1 && (u -= gateD[g]) > 0) g++;
        pref[k] = g;
      } else pref[k] = -1;
      nextReroute[k] = rng() * c.rerouteEvery;
    }

    // benchmark rooms: agents placed by hand, already standing, with their own speed and start time
    if (opts && opts._agents) opts._agents.forEach((a, k) => {
      x[k] = a.x; y[k] = a.y; if (a.v0 != null) v0[k] = a.v0; tDep[k] = a.tDep || 0; pref[k] = a.pref != null ? a.pref : -1;
    });
    const SFPE = c.mode === 'sfpe';
    const VM = V.vmul || null;                       // per-cell speed factor (stairs), 1 elsewhere
    // doors with a flow limit (benchmarks); every passage is logged so flows can be measured
    const DOORS = V.doors || [], doorOf = new Int16Array(V.base.length).fill(-1);
    DOORS.forEach((d, i) => { for (const id of d.cells) doorOf[id] = i; });
    const inDoor = new Int16Array(N).fill(-1), doorTok = new Float32Array(DOORS.length);
    const doorPass = DOORS.map(() => []), doorWho = DOORS.map(() => []);
    const limitDoors = SFPE || c.doorFlowLimit;
    // SFPE density is per room
    const ROOM = V.room || null, NR = V.roomArea ? V.roomArea.length : 0, roomN = new Int32Array(NR);

    // vomitory queues (polygon venues): fans in the stands wait their turn, in order of getting up
    const vq = VOM ? VOM.map(() => []) : null, vqHead = VOM ? new Int32Array(VOM.length) : null, vqAcc = VOM ? new Float32Array(VOM.length) : null;
    const queued = new Uint8Array(N);
    // spatial hash
    const HS = 1.5, HW = Math.ceil(WM / HS), HHh = Math.ceil(HM / HS), HN = HW * HHh;
    const cellStart = new Int32Array(HN + 1), cellItems = new Int32Array(N), cellOf = new Int32Array(N);
    const infCell = new Uint16Array(HN), allCell = new Uint16Array(HN);

    const sim = {
      cfg: c, V, t: 0, N, x, y, vx, vy, status, phase, ctarget, connOut, connQueue: i => cq[i].length - cqHead[i], doorPass, doorWho, exitT, _aisle: () => ({ aisleList, seatD, vq, vqHead }), knowsInc, knownClosed, target, exitT, exitGate, rhoA, surpT, solid,
      incident: null, log: [], events: [],
      exited: 0, crowdPS: 0, agentSurpriseTotal: 0,
      announcedClosedMask: 0,
      queue: new Int32Array(G),
      series: { t: [], exited: [], maxRho: [], moving: [] },
      win: { t: [], outflow: [], sector: [], cam: [], inside: [], agentSurprise: [], twin: [] },
      cams: CAMS,
      _curOut: new Int32Array(G), _curSurp: 0, _nextWin: c.window, _nextSec: 1,
      viewMode: 'twin',
      policy: makePolicy(c.policy),
      nominal, get aware() { return aware; }
    };

    function snapshot() {
      const s = sim.series, w = sim.win;
      return {
        exited: sim.exited, inside: N - sim.exited,
        maxDensity: s.maxRho.length ? +s.maxRho[s.maxRho.length - 1].toFixed(2) : 0,
        twinSurprise: w.twin.length ? +w.twin[w.twin.length - 1].toFixed(1) : null,
        agentSurpriseLastWindow: w.agentSurprise.length ? w.agentSurprise[w.agentSurprise.length - 1] : 0,
        queueNearGates: Array.from(sim.queue),
        gatesOpen: V.gates.map(g => g.open),
        incidentKnownFrac: +(knowsIncCount() / Math.max(1, N - sim.exited)).toFixed(3),
        viewMode: sim.viewMode
      };
    }
    function knowsIncCount() { let n = 0; for (let k = 0; k < N; k++) if (status[k] < 2 && knowsInc[k]) n++; return n; }
    function logAction(action, args, who) {
      sim.log.push({ t: +sim.t.toFixed(1), who: who || 'operator', action, args, saw: snapshot() });
    }

    sim.setGate = function (g, open, who) {
      const gate = V.gates[g]; if (gate.open === open) return;
      gate.open = open;
      if (!open) { // people already in the gateway carry on out through it
        const inGate = new Set(gate.cells);
        for (let k = 0; k < N; k++) if (status[k] === 1 && inGate.has(cellAt(x[k], y[k]))) {
          status[k] = 2; exitT[k] = sim.t; exitGate[k] = g; sim.exited++; sim._curOut[g]++;
        }
      }
      for (const idx of gate.cells) solid[idx] = open ? 0 : 1;
      logAction(open ? 'open_gate' : 'close_gate', { gate: gate.label }, who);
    };
    sim.announce = function (kind, who) {
      if (kind === 'gates') {
        let m = 0; V.gates.forEach((g, k) => { if (!g.open) m |= 1 << k; });
        sim.announcedClosedMask = m;
      }
      if (kind === 'evacuate') {
        // an evacuation call reaches every seated fan, who gets up after the theatre response delays (Galea et al. 2017)
        for (let k = 0; k < N; k++) if (status[k] === 0)
          tDep[k] = Math.min(tDep[k], sim.t + c.paDelayMin + rng() * (c.paDelayMax - c.paDelayMin) + Math.exp(c.evacMu + c.evacSigma * gauss(rng)));
        logAction('announce_evacuate', {}, who); return;
      }
      for (let k = 0; k < N; k++) {
        if (status[k] === 2 || rng() > c.paCompliance) continue;
        const tt = sim.t + c.paDelayMin + rng() * (c.paDelayMax - c.paDelayMin);
        if (kind === 'incident') paIncT[k] = Math.min(paIncT[k], tt); else paGateT[k] = Math.min(paGateT[k], tt);
      }
      logAction('announce_' + kind, kind === 'gates' ? { closed: V.gates.filter(g => !g.open).map(g => g.label) } : {}, who);
    };
    sim.startIncident = function (ix, iy, r, who) {
      sim.incident = { x: ix, y: iy, r: r || 10, t0: sim.t };
      incBlocked = new Uint8Array(V.base.length);
      const rr = sim.incident.r + 2;
      for (let j = Math.max(0, Math.floor(iy - rr)); j < Math.min(H, Math.ceil(iy + rr)); j++)
        for (let i = Math.max(0, Math.floor(ix - rr)); i < Math.min(W, Math.ceil(ix + rr)); i++)
          if ((i + 0.5 - ix) ** 2 + (j + 0.5 - iy) ** 2 < rr * rr) incBlocked[j * W + i] = 1;
      aware = V.gates.map(g => gradient(V, dijkstra(V, g.apron, incBlocked)));
      sim.events.push({ t: sim.t, type: 'incident', x: ix, y: iy, r: sim.incident.r });
      logAction('incident_start', { x: +ix.toFixed(1), y: +iy.toFixed(1), r: sim.incident.r }, who || 'scenario');
    };
    sim.snapshot = snapshot;

    function fieldsFor(k) { return knowsInc[k] && sim.incident ? aware : nominal; }

    function chooseConn(k) {
      let best = -1, bc = Infinity;
      for (let i = 0; i < CONN.length; i++) {
        const cn = CONN[i], s = sampleField(V, connF[i], x[k], y[k]); if (!s) continue;
        // the line waiting at the top, cleared at the stair's rated flow (counting the crowd still walking there
        // sent fans the long way round the ring and gridlocked it, 2026-12-12)
        let cost = s.d / v0[k] + (cq[i].length - cqHead[i]) / cn.rate + cn.travel;
        if (knowsInc[k] && sim.incident && Math.hypot(cn.bot.x - sim.incident.x, cn.bot.y - sim.incident.y) < sim.incident.r + 10) cost += 1e6;
        if (i === ctarget[k]) cost -= c.rerouteMargin;
        if (cost < bc) { bc = cost; best = i; }
      }
      ctarget[k] = best; target[k] = -1;
    }

    function chooseGate(k, force) {
      if (CONN && y[k] >= H1) { chooseConn(k); return; }
      const F = fieldsFor(k);
      let best = -1, bc = Infinity, cur = Infinity;
      // a queue the fan can't see counts the same as the one at the gate they are heading for, so only a visibly
      // shorter queue draws them off (counting unseen queues as empty sent crowds across rooms and gridlocked them)
      const qOf = g => sim.queue[g] / (c.gateFlowPerM * V.gates[g].width);
      const seen = g => (V.gates[g].x - x[k]) ** 2 + (V.gates[g].y - y[k]) ** 2 < c.queueSight * c.queueSight;
      const tq = target[k] >= 0 && seen(target[k]) ? qOf(target[k]) : 0;
      for (let g = 0; g < G; g++) {
        if (knownClosed[k] & (1 << g)) continue;
        // inside the incident zone the aware field is blank; plan on the normal map until out of it
        const s = sampleField(V, F[g], x[k], y[k]) || (F !== nominal && sampleField(V, nominal[g], x[k], y[k])); if (!s) continue;
        const q = seen(g) ? qOf(g) : tq;
        const cost = s.d / v0[k] + q - (g === pref[k] ? c.prefBonus : 0);
        if (g === target[k]) cur = cost;
        if (cost < bc) { bc = cost; best = g; }
      }
      if (best < 0) return;
      if (force || target[k] < 0 || !isFinite(cur) || bc < cur - c.rerouteMargin) target[k] = best;
    }

    function surprise(k, type) {
      sim._curSurp++; sim.agentSurpriseTotal++; surpT[k] = sim.t;
    }

    sim.step = function () {
      const dt = c.dt, t = (sim.t += dt), r2 = 2 * c.radius;
      if (c.incident && !sim.incident && t >= c.incident.t) sim.startIncident(c.incident.x, c.incident.y, c.incident.r, 'scenario');
      const inc = sim.incident;

      if (AIS) {
        const gap = c.stairSpeed / c.aisleFlow;
        for (let a = 0; a < AIS.length; a++) {
          const L = aisleList[a]; aisleOcc.fill(0, a * NBIN, (a + 1) * NBIN); if (!L.length) continue;
          L.sort((i, j) => seatD[i] - seatD[j]);
          let lim = 0, w = 0; const A = AIS[a];
          for (let n = 0; n < L.length; n++) {
            const k = L[n]; if (status[k] !== 0 || (phase[k] !== 2 && phase[k] !== 3)) continue;   // left the aisle (onto a concourse, or later a stair)
            L[w++] = k;
            // the aisle moves as one stream at stair speed; nobody passes on the stairs
            const nd = phase[k] === 3 ? 0 : Math.max(seatD[k] - c.stairSpeed * dt, lim);
            seatD[k] = nd; lim = nd + gap;
            const bi = Math.min(NBIN - 1, (nd / gap) | 0); aisleOcc[a * NBIN + bi] = 1;
            if (phase[k] === 2 && nd <= 1e-4) { phase[k] = 3; queued[k] = 1; vq[vomOf[k]].push(k); }
            x[k] = A.x + A.ux * nd; y[k] = A.y + A.uy * nd;
          }
          L.length = w;
        }
      }
      if (VOM) {
        const cap = c.vomFlowPerM * c.portalWidth * dt;
        for (let v = 0; v < VOM.length; v++) {
          const q = vq[v]; if (vqHead[v] >= q.length) { vqAcc[v] = 0; continue; }
          vqAcc[v] = Math.min(vqAcc[v] + cap, 2);
          const mx = VOM[v].x, my = VOM[v].y;
          while (vqAcc[v] >= 1 && vqHead[v] < q.length) {
            // hold the queue if the concourse at the mouth is jammed
            let near = 0;
            const hx0 = (mx / HS) | 0, hy0 = (my / HS) | 0;
            for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
              const cy = hy0 + oy, cx = hx0 + ox; if (cy < 0 || cy >= HHh || cx < 0 || cx >= HW) continue;
              const ci = cy * HW + cx; for (let p = cellStart[ci]; p < cellStart[ci + 1]; p++) { const j = cellItems[p]; if ((x[j] - mx) ** 2 + (y[j] - my) ** 2 < 2.25) near++; }
            }
            if (near > c.vomBlockNear) { sim.vomBlocked = (sim.vomBlocked || 0) + 1; break; }
            sim.vomReleased = (sim.vomReleased || 0) + 1;
            const k = q[vqHead[v]++]; vqAcc[v] -= 1;
            x[k] = mx + (rng() - 0.5) * 2; y[k] = my + (rng() - 0.5) * 2; vx[k] = 0; vy[k] = 0;
            status[k] = 1; phase[k] = 0; chooseGate(k, true);
          }
        }
      }
      if (CONN) {
        for (let i = 0; i < CONN.length; i++) {
          const cn = CONN[i];
          // onto the stair or escalator at its rated flow
          cAcc[i] = cqHead[i] < cq[i].length ? Math.min(cAcc[i] + cn.rate * dt, 2) : 0;
          while (cAcc[i] >= 1 && cqHead[i] < cq[i].length) {
            const k = cq[i][cqHead[i]++]; cAcc[i] -= 1; phase[k] = 6; tLeave[k] = t; tArr[k] = t + cn.travel; ctr[i].push(k);
          }
          // in transit: drawn between the two landings
          for (let n = ctrHead[i]; n < ctr[i].length; n++) {
            const k = ctr[i][n], f = Math.min(1, (t - tLeave[k]) / cn.travel);
            x[k] = cn.top.x + (cn.bot.x - cn.top.x) * f; y[k] = cn.top.y + (cn.bot.y - cn.top.y) * f;
          }
          // off at the bottom unless the main concourse there is jammed, no faster than the stair's flow
          // (releasing a whole backlog in one step stacked 100+ people on the landing)
          let off = 0, offMax = Math.max(1, Math.ceil(cn.rate * dt * 2));
          while (ctrHead[i] < ctr[i].length && t >= tArr[ctr[i][ctrHead[i]]] && off < offMax) {
            off++;
            let near = 0; const bx = cn.bot.x, by = cn.bot.y;
            const hx0 = (bx / HS) | 0, hy0 = (by / HS) | 0;
            for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
              const cy = hy0 + oy, cx = hx0 + ox; if (cy < 0 || cy >= HHh || cx < 0 || cx >= HW) continue;
              const ci = cy * HW + cx; for (let p = cellStart[ci]; p < cellStart[ci + 1]; p++) { const j = cellItems[p]; if ((x[j] - bx) ** 2 + (y[j] - by) ** 2 < 2.25) near++; }
            }
            if (near > c.vomBlockNear) break;
            const k = ctr[i][ctrHead[i]++];
            status[k] = 1; phase[k] = 0; ctarget[k] = -1; connOut[i]++;
            x[k] = bx + (rng() - 0.5) * 2; y[k] = by + (rng() - 0.5) * 2; vx[k] = 0; vy[k] = 0;
            chooseGate(k, true);
          }
        }
      }
      // hash
      cellStart.fill(0);
      for (let k = 0; k < N; k++) {
        if (status[k] !== 1) { cellOf[k] = -1; continue; }
        const ci = Math.min(HW - 1, Math.max(0, (x[k] / HS) | 0)) + Math.min(HHh - 1, Math.max(0, (y[k] / HS) | 0)) * HW;
        cellOf[k] = ci; cellStart[ci + 1]++;
      }
      for (let i = 0; i < HN; i++) cellStart[i + 1] += cellStart[i];
      const fill = cellStart.slice(0, HN);
      for (let k = 0; k < N; k++) if (cellOf[k] >= 0) cellItems[fill[cellOf[k]]++] = k;

      // who knows about the incident, per hash cell, seated fans included, so word passes along the rows
      if (inc) {
        infCell.fill(0); allCell.fill(0);
        for (let k = 0; k < N; k++) {
          if (status[k] === 2 || phase[k] === 6) continue;
          const ci = Math.min(HW - 1, Math.max(0, (x[k] / HS) | 0)) + Math.min(HHh - 1, Math.max(0, (y[k] / HS) | 0)) * HW;
          allCell[ci]++; if (knowsInc[k]) infCell[ci]++;
        }
      }
      if (ROOM) { roomN.fill(0); for (let k = 0; k < N; k++) if (status[k] === 1) { const r = ROOM[cellAt(x[k], y[k])]; if (r >= 0) roomN[r]++; } }
      for (let d = 0; d < DOORS.length; d++) { const rate = c.doorSpecificFlow * Math.max(0, DOORS[d].width - 2 * c.doorBoundary); doorTok[d] = Math.min(Math.max(1, rate * dt), doorTok[d] + rate * dt); }
      const q = new Int32Array(G);
      let maxRho = 0, moving = 0;
      const ax = new Float32Array(N), ay = new Float32Array(N);
      const wsd = new Float32Array(8), wsx = new Float32Array(8), wsy = new Float32Array(8);

      for (let k = 0; k < N; k++) {
        const st = status[k]; if (st === 2) continue;
        // information
        if (t >= paIncT[k]) { paIncT[k] = Infinity; if (inc && !knowsInc[k]) { knowsInc[k] = 1; if (st === 0) tDep[k] = Math.min(tDep[k], t + Math.exp(c.evacMu + c.evacSigma * gauss(rng))); else chooseGate(k, true); } }
        if (t >= paGateT[k]) { paGateT[k] = Infinity; knownClosed[k] = sim.announcedClosedMask; if (st === 1) chooseGate(k, true); }
        if (inc && !knowsInc[k]) {
          const d = Math.hypot(x[k] - inc.x, y[k] - inc.y);
          if (d < c.incidentSight) {
            knowsInc[k] = 1; surprise(k, 'incident');
            if (d < inc.r + 15) boostUntil[k] = t + c.fleeTime;
            if (st === 0) tDep[k] = t; else chooseGate(k, true);
          }
        }
        if (st === 0 && t >= tDep[k]) {
          if (AIS) {
            if (phase[k] === 0) phase[k] = 1;
            if (phase[k] === 1) {
              const A = AIS[aisleOf[k]], dlt = -seatS[k];
              const step = c.rowSpeed * dt;
              if (Math.abs(dlt) <= step) {
                // step into the aisle only where there is room; otherwise wait at the end of the row
                const a = aisleOf[k], bi = Math.min(NBIN - 1, (seatD[k] / AGAP) | 0);
                if (!aisleOcc[a * NBIN + bi]) {
                  seatS[k] = 0; phase[k] = 2; aisleList[a].push(k); aisleOcc[a * NBIN + bi] = 1;
                }
              } else if (!aisleOcc[aisleOf[k] * NBIN + Math.min(NBIN - 1, (seatD[k] / AGAP) | 0)]) seatS[k] += Math.sign(dlt) * step;   // stand at the seat while the aisle beside the row is full
              x[k] = A.x + A.ux * seatD[k] + A.sx * seatS[k]; y[k] = A.y + A.uy * seatD[k] + A.sy * seatS[k];
            }
          } else if (VOM) { if (!queued[k]) { queued[k] = 1; vq[vomOf[k]].push(k); } }
          else { status[k] = 1; chooseGate(k, true); }
        }

        // a seated fan hears about the incident from fans around them and gets up after the usual response delay
        if (st === 0 && status[k] === 0 && inc && !knowsInc[k] && tDep[k] > t + 30) {
          const hx = Math.min(HW - 1, Math.max(0, (x[k] / HS) | 0)), hy = Math.min(HHh - 1, Math.max(0, (y[k] / HS) | 0));
          let heard = 0, around = 0;
          // the people around them on their own level, and the crowd directly above or below them on the other level
          // (upper-deck fans look down on the lower bowl; without this word never left the lower level, 2026-12-12)
          const hyo = V.H1 ? Math.min(HHh - 1, Math.max(0, ((y[k] >= H1 ? y[k] - H1 : y[k] + H1) / HS) | 0)) : -9;
          for (const hc of V.H1 ? [hy, hyo] : [hy])
            for (let oy = -1; oy <= 1; oy++) { const cy = hc + oy; if (cy < 0 || cy >= HHh) continue;
              for (let ox = -1; ox <= 1; ox++) { const cx = hx + ox; if (cx >= 0 && cx < HW) { heard += infCell[cy * HW + cx]; around += allCell[cy * HW + cx]; } } }
          // a seated fan hears at contagionRate times the share of the people around them who know. Counting informed
          // neighbours, as for walking fans, let ~45 packed neighbours carry word through the stands at 4-7 m/s and had
          // 98% of the stadium up 3 min after a lower-bowl incident (2026-12-12)
          if (heard && rng() < 1 - Math.exp(-c.contagionRate * (heard / around) * dt)) {
            knowsInc[k] = 1; tDep[k] = Math.min(tDep[k], t + Math.exp(c.evacMu + c.evacSigma * gauss(rng)));
          }
        }
        if (status[k] !== 1) continue;
        const xi = x[k], yi = y[k];
        const hx = (xi / HS) | 0, hy = (yi / HS) | 0;
        let cnt = 0, informed = 0, toldClosed = 0, fx = 0, fy = 0;
        const tgBit = target[k] >= 0 ? 1 << target[k] : 0;
        const mv = status[k] === 1;
        let ex = 0, ey = 0;
        if (mv) {
          const tg = target[k];
          if (tg >= 0) {
            const gate = V.gates[tg];
            // distance to the gate opening, not its centre: a crowd queueing at side exits held fans 16 m from the
            // centre of 20 m-wide Gate C, 6 m from the opening, and they never saw it was shut (2026-12-12)
            const gdx = gate.x - xi, gdy = gate.y - yi, gdc = Math.max(0, Math.sqrt(gdx * gdx + gdy * gdy) - (gate.width || 0) / 2), gd2 = gdc * gdc;
            if (!gate.open && !(knownClosed[k] & (1 << tg)) && gd2 < c.gateSight * c.gateSight) {
              knownClosed[k] |= 1 << tg; surprise(k, 'gate'); chooseGate(k, true);
            } else if (gate.open && gd2 < c.gateSight * c.gateSight) knownClosed[k] &= ~(1 << tg);
          }
          if (t >= nextReroute[k]) { nextReroute[k] = t + c.rerouteEvery; chooseGate(k, false); }
          if (target[k] < 0 && ctarget[k] >= 0) {
            const s = sampleField(V, connF[ctarget[k]], xi, yi); if (s) { ex = s.dx; ey = s.dy; }
          }
          if (target[k] >= 0) {
            // inside the incident zone the aware field is blank, so fall back to the normal route
            const s = sampleField(V, fieldsFor(k)[target[k]], xi, yi) || sampleField(V, nominal[target[k]], xi, yi);
            if (s) { ex = s.dx; ey = s.dy; }
          }
        }
        for (let oy = -1; oy <= 1; oy++) {
          const cy = hy + oy; if (cy < 0 || cy >= HHh) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const cxh = hx + ox; if (cxh < 0 || cxh >= HW) continue;
            const ci = cy * HW + cxh;
            for (let p = cellStart[ci]; p < cellStart[ci + 1]; p++) {
              const j = cellItems[p]; if (j === k) continue;
              const dx = xi - x[j], dy = yi - y[j], d2 = dx * dx + dy * dy;
              if (d2 > 2.25) continue;
              cnt++; if (knowsInc[j]) informed++; if (tgBit && (knownClosed[j] & tgBit)) toldClosed++;
              if (mv && !SFPE) {
                const d = Math.sqrt(d2) || 1e-3, nx = dx / d, ny = dy / d;
                const cosphi = -(nx * ex + ny * ey);
                const aniso = c.repLambda + (1 - c.repLambda) * (1 + cosphi) / 2;
                const f = c.repA * Math.exp((r2 - d) / c.repB) * aniso;
                fx += f * nx; fy += f * ny;
              }
            }
          }
        }
        const rho = (cnt + 1) / (Math.PI * 2.25);
        rhoA[k] = rho;
        if (inc && !knowsInc[k] && informed > 0 && rng() < 1 - Math.exp(-c.contagionRate * informed * dt)) {
          knowsInc[k] = 1; if (status[k] === 0) tDep[k] = t; else chooseGate(k, true);
        }
        // word that a gate is closed spreads back through the crowd heading for it, like word of the incident
        if (mv && tgBit && !V.gates[target[k]].open && !(knownClosed[k] & tgBit) && toldClosed > 0 && rng() < 1 - Math.exp(-c.contagionRate * toldClosed * dt)) {
          knownClosed[k] |= tgBit; chooseGate(k, true);
        }
        if (!mv) continue;
        moving++;
        if (rho > maxRho) { maxRho = rho; if (rho > (sim.peakRho || 0)) { sim.peakRho = rho; sim.peakAt = { t, x: xi, y: yi, level: yi >= H1 ? 2 : 1 }; } }
        if (rho > c.denseThreshold) sim.crowdPS += dt;
        // walls
        const cx0 = Math.floor(xi / CS), cy0 = Math.floor(yi / CS);
        // the nearest wall point in each of 8 directions pushes (Helbing's force from each wall's nearest point);
        // summing every wall cell made the push grow with grid resolution and sealed 1 m doors on a 0.1 m grid
        if (!SFPE && nearWall[cy0 * W + cx0]) {
          wsd.fill(2); 
          for (let oy = -RW; oy <= RW; oy++) for (let ox = -RW; ox <= RW; ox++) {
            const wx = cx0 + ox, wy = cy0 + oy;
            if (wx < 0 || wy < 0 || wx >= W || wy >= H || !solid[wy * W + wx]) continue;
            const px = Math.max(wx * CS, Math.min((wx + 1) * CS, xi)), py = Math.max(wy * CS, Math.min((wy + 1) * CS, yi));
            const dx = xi - px, dy = yi - py, d = Math.hypot(dx, dy);
            if (d < 1e-6 || d > 1.0) continue;
            const sct = ((Math.atan2(dy, dx) + Math.PI) / (Math.PI / 4)) & 7;
            if (d < wsd[sct]) { wsd[sct] = d; wsx[sct] = dx / d; wsy[sct] = dy / d; }
          }
          for (let q8 = 0; q8 < 8; q8++) if (wsd[q8] < 2) { const f = c.wallA * Math.exp((c.radius - wsd[q8]) / c.wallB); fx += f * wsx[q8]; fy += f * wsy[q8]; }
        }
        // incident: keep clear of the zone
        if (inc) {
          const dx = xi - inc.x, dy = yi - inc.y, d = Math.hypot(dx, dy) || 1e-3;
          // a push away from the zone's edge; inside it fans just walk out along their route, since a push from
          // the centre pinned fans against the bowl wall at full scale (50 never left)
          if (d >= inc.r && d < inc.r + 3) { const f = 6 * (1 - (d - inc.r) / 3); fx += f * dx / d; fy += f * dy / d; }
        }
        const boost = t < boostUntil[k] ? c.fleeBoost : 1;
        const vmul = VM ? VM[cellAt(xi, yi)] : 1;
        let sp;
        if (SFPE) {
          // SFPE: S = k(1 - 0.266 D), free below 0.54 people/m2; scaled to the agent's own free speed
          const r = ROOM ? ROOM[cellAt(xi, yi)] : -1, D = r >= 0 ? roomN[r] / V.roomArea[r] : rho;
          const frac = D <= 0.54 ? 1 : Math.max(c.sfpeMinFrac, (1 - 0.266 * D) / (1 - 0.266 * 0.54));
          sp = v0[k] * boost * frac * vmul;
          vx[k] = ex * sp; vy[k] = ey * sp; ax[k] = 0; ay[k] = 0;
        } else sp = v0[k] * boost * (c.densitySpeed ? weidmann(rho) : 1) * vmul;
        if (!SFPE) {
        ax[k] = (ex * sp - vx[k]) / c.tau + fx;
        ay[k] = (ey * sp - vy[k]) / c.tau + fy;
        }
        const tg = target[k];
        if (tg >= 0) { const g = V.gates[tg]; if ((g.x - xi) ** 2 + (g.y - yi) ** 2 < c.queueRadius * c.queueRadius) q[tg]++; }
      }
      sim.queue = q;

      // integrate
      const ox_ = new Float32Array(N), oy_ = new Float32Array(N);
      for (let k = 0; k < N; k++) {
        if (status[k] !== 1) continue;
        ox_[k] = x[k]; oy_[k] = y[k];
        let nvx = vx[k] + ax[k] * dt, nvy = vy[k] + ay[k] * dt;
        if (SFPE) { x[k] += vx[k] * dt; y[k] += vy[k] * dt; continue; }
        const vmax = 1.5 * v0[k] * (t < boostUntil[k] ? c.fleeBoost : 1), sp = Math.hypot(nvx, nvy);
        if (sp > vmax) { nvx *= vmax / sp; nvy *= vmax / sp; }
        x[k] += nvx * dt; y[k] += nvy * dt;
      }
      // overlap correction
      for (let k = 0; k < N; k++) {
        if (status[k] !== 1 || SFPE) continue;
        const hx = (ox_[k] / HS) | 0, hy = (oy_[k] / HS) | 0;
        for (let oy = -1; oy <= 1; oy++) {
          const cy = hy + oy; if (cy < 0 || cy >= HHh) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const cxh = hx + ox; if (cxh < 0 || cxh >= HW) continue;
            const ci = cy * HW + cxh;
            for (let p = cellStart[ci]; p < cellStart[ci + 1]; p++) {
              const j = cellItems[p]; if (j === k) continue;
              const jm = true; if (j < k) continue;
              const dx = x[k] - x[j], dy = y[k] - y[j], d2 = dx * dx + dy * dy;
              if (d2 >= r2 * r2) continue;
              const d = Math.sqrt(d2) || 1e-3, o = r2 - d, nx = dx / d, ny = dy / d;
              if (jm) { x[k] += nx * o / 2; y[k] += ny * o / 2; x[j] -= nx * o / 2; y[j] -= ny * o / 2; }
              else { x[k] += nx * o; y[k] += ny * o; }
            }
          }
        }
      }
      // wall correction, velocity, exits
      for (let k = 0; k < N; k++) {
        if (status[k] !== 1) continue;
        let own = cellAt(x[k], y[k]);
        if (solid[own]) { // pushed into a wall by the crowd: step back, or to the nearest free cell
          const prev = cellAt(ox_[k], oy_[k]);
          if (!solid[prev]) { x[k] = ox_[k]; y[k] = oy_[k]; }
          else {
            const cx0 = Math.floor(x[k] / CS), cy0 = Math.floor(y[k] / CS);
            let bd = Infinity, bx = x[k], by = y[k];
            for (let oy = -RF; oy <= RF; oy++) for (let ox = -RF; ox <= RF; ox++) {
              const wx = cx0 + ox, wy = cy0 + oy;
              if (wx < 0 || wy < 0 || wx >= W || wy >= H || solid[wy * W + wx]) continue;
              const d = ((wx + 0.5) * CS - x[k]) ** 2 + ((wy + 0.5) * CS - y[k]) ** 2;
              if (d < bd) { bd = d; bx = (wx + 0.5) * CS; by = (wy + 0.5) * CS; }
            }
            x[k] = bx; y[k] = by;
          }
          own = cellAt(x[k], y[k]);
        }
        if (!solid[own] && nearWall[own]) {
          const cx0 = Math.floor(x[k] / CS), cy0 = Math.floor(y[k] / CS);
          for (let oy = -RW; oy <= RW; oy++) for (let ox = -RW; ox <= RW; ox++) {
            if (!ox && !oy) continue;
            const wx = cx0 + ox, wy = cy0 + oy;
            if (wx < 0 || wy < 0 || wx >= W || wy >= H || !solid[wy * W + wx]) continue;
            const px = Math.max(wx * CS, Math.min((wx + 1) * CS, x[k])), py = Math.max(wy * CS, Math.min((wy + 1) * CS, y[k]));
            const dx = x[k] - px, dy = y[k] - py, d = Math.hypot(dx, dy);
            if (d < c.radius && d > 1e-6) { x[k] += dx / d * (c.radius - d); y[k] += dy / d * (c.radius - d); }
          }
        }
        x[k] = Math.max(0.01, Math.min(WM - 0.01, x[k])); y[k] = Math.max(0.01, Math.min(HM - 0.01, y[k]));
        vx[k] = (x[k] - ox_[k]) / dt; vy[k] = (y[k] - oy_[k]) / dt;
        let cell = cellAt(x[k], y[k]);
        if (DOORS.length) {
          const dc = doorOf[cell];
          if (dc >= 0 && inDoor[k] !== dc) {
            if (!limitDoors || doorTok[dc] >= 1) { if (limitDoors) doorTok[dc] -= 1; inDoor[k] = dc; doorPass[dc].push(t); doorWho[dc].push(k); }
            else { x[k] = ox_[k]; y[k] = oy_[k]; vx[k] = 0; vy[k] = 0; cell = cellAt(x[k], y[k]); }   // wait for the door
          } else if (dc < 0) inDoor[k] = -1;
        }
        if (CONN && ctarget[k] >= 0) {
          // a fan who reaches any flight in the bank they are heading for takes it (two crossing streams
          // between neighbouring Gate C stairs gridlocked otherwise)
          const want = CONN[ctarget[k]].where;
          let took = -1;
          for (let i = 0; i < CONN.length; i++) { const cn = CONN[i]; if (cn.where === want && cq[i].length - cqHead[i] < c.landingHold && (x[k] - cn.top.x) ** 2 + (y[k] - cn.top.y) ** 2 < 4) { took = i; break; } }
          if (took >= 0) { ctarget[k] = took; status[k] = 0; phase[k] = 5; cq[took].push(k); vx[k] = 0; vy[k] = 0; continue; }
        }
        if (V.base[cell] === 2) {
          let bg = 0, bd = Infinity;
          for (let g = 0; g < G; g++) { const d = (V.gates[g].x - x[k]) ** 2 + (V.gates[g].y - y[k]) ** 2; if (d < bd) { bd = d; bg = g; } }
          // an exit kept for one group (benchmark goals) is a wall to everyone else
          if (V.gates[bg].group != null && V.gates[bg].group !== pref[k]) { x[k] = ox_[k]; y[k] = oy_[k]; vx[k] = 0; vy[k] = 0; continue; }
          status[k] = 2; exitT[k] = t; sim.exited++;
          exitGate[k] = bg; sim._curOut[bg]++;
        }
      }

      // per-second series
      if (t >= sim._nextSec - 1e-6) {
        sim._nextSec += 1;
        sim.series.t.push(+t.toFixed(1)); sim.series.exited.push(sim.exited); sim.series.maxRho.push(maxRho); sim.series.moving.push(moving);
      }
      // twin observation window
      if (t >= sim._nextWin - 1e-6) {
        sim._nextWin += c.window;
        const sec = new Array(G).fill(0);
        if (!V.outline) for (let k = 0; k < N; k++) {
          if (status[k] !== 1) continue;
          const cell = cellAt(x[k], y[k]);
          if (V.zone[cell] !== 2) continue;
          let th = Math.atan2((y[k] - c.cy) / c.outerWall.b, (x[k] - c.cx) / c.outerWall.a) + Math.PI / G;
          th = ((th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          sec[Math.min(G - 1, Math.floor(th / (2 * Math.PI / G)))]++;
        }
        // camera analytics: people count and mean velocity in each camera view
        const cam = [];
        for (const cm of CAMS) {
          let n = 0, sx = 0, sy = 0;
          for (let k = 0; k < N; k++) {
            if (status[k] !== 1) continue;
            const dx = x[k] - cm.x, dy = y[k] - cm.y;
            if (dx * dx + dy * dy < cm.r * cm.r) { n++; sx += vx[k]; sy += vy[k]; }
          }
          cam.push(n, n ? sx / n : 0, n ? sy / n : 0);
        }
        const out = Array.from(sim._curOut);
        sim.win.t.push(+t.toFixed(1)); sim.win.outflow.push(out); sim.win.sector.push(sec); sim.win.cam.push(cam); sim.win.agentSurprise.push(sim._curSurp);
        sim.win.inside.push(N - sim.exited);
        sim.win.twin.push(twinSurprise(c.baseline, sim.win.t.length - 1, twinObs(out, cam)));
        sim._curOut.fill(0); sim._curSurp = 0;
      }
      if (sim.policy) sim.policy(sim);
    };

    sim.done = function () { return sim.exited >= N || sim.t >= c.tMax; };
    return sim;
  }

  // Twin surprise: how unlikely this window's gate outflows and concourse loads are under the
  // no-incident forecast, minus what a normal window gives. Each observable is scored with a
  // Student-t (nu = 4) log-loss on its z-score so that a few stragglers cannot dominate.
  const NU = 4;
  const tScore = z => (NU + 1) / 2 * Math.log(1 + z * z / NU);
  const T_EXPECT = (() => { let s = 0, w = 0; for (let z = -8; z <= 8; z += 0.01) { const p = Math.exp(-z * z / 2); s += p * tScore(z); w += p; } return s / w; })();
  // what the twin observes each window: 8 gate counters, then per camera (count, mean vx, mean vy)
  function twinObs(out, cam) { return out.concat(cam); }
  function obsKinds(nG, nCam) { const k = new Array(nG).fill('c'); for (let i = 0; i < nCam; i++) k.push('c', 'v', 'v'); return k; }
  function twinSurprise(B, w, obs) {
    if (!B) return 0;
    const mu = B.mu[w] || B.mu[B.mu.length - 1], va = B.var[w] || B.var[B.var.length - 1];
    const kinds = B.kinds || [];
    // the twin's surprise is its largest surprise at any one counter or camera; a sum over 58 channels let
    // dozens of quiet channels cancel one camera that had clearly gone wrong (scored 0 everywhere at full scale)
    let s = 0;
    for (let k = 0; k < obs.length; k++) {
      const floor = kinds[k] === 'v' ? 0.01 : mu[k] + 1;   // counts get a Poisson-like floor, velocities a 0.1 m/s floor
      s = Math.max(s, tScore((obs[k] - mu[k]) / Math.sqrt(va[k] + floor)));
    }
    return s;
  }

  function runToEnd(sim, onSec) {
    while (!sim.done()) sim.step();
    return sim;
  }

  function summarize(sim) {
    const ts = Array.from(sim.exitT).filter(v => !isNaN(v)).sort((a, b) => a - b);
    const pct = p => ts.length >= Math.ceil(p * sim.N) ? ts[Math.ceil(p * sim.N) - 1] : NaN;
    const inc = sim.incident;
    let firstSurprise = NaN;
    const thr = sim.cfg.baseline && sim.cfg.baseline.threshold != null ? sim.cfg.baseline.threshold : Infinity;
    const minIn = sim.cfg.detectMinInside * sim.N;
    if (inc) for (let w = 0; w < sim.win.t.length; w++) if (sim.win.t[w] > inc.t0 && sim.win.inside[w] >= minIn && sim.win.twin[w] > thr) { firstSurprise = sim.win.t[w] - inc.t0; break; }
    const firstOp = inc ? sim.log.find(l => l.t >= inc.t0 && l.action !== 'incident_start') : null;
    return {
      exited: sim.exited, T50: pct(0.5), T90: pct(0.9), T99: pct(0.99), Tall: ts.length === sim.N ? ts[ts.length - 1] : NaN,
      peakDensity: Math.max(0, ...sim.series.maxRho), denseSecs: +sim.crowdPS.toFixed(1),
      agentSurprises: sim.agentSurpriseTotal, peakTwinSurprise: Math.max(0, ...sim.win.twin),
      twinSurpriseLag: firstSurprise, firstOperatorLag: firstOp ? firstOp.t - inc.t0 : NaN,
      gateTotals: sim.V.gates.map((g, k) => Array.from(sim.exitGate).filter(v => v === k).length)
    };
  }

  const API = { twinObs, obsKinds, DEFAULTS, createSim, buildVenue, dijkstra, gradient, sampleField, weidmann, twinSurprise, summarize, runToEnd, makePolicy, mulberry32 };
  root.StadiumSim = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
