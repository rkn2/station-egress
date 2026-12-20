// Writes plans/the-station.json: The Station traced as walls, doors, exits and start areas, the way a student would
// in the editor. tests/traced.js compares it with the hand-built plan in station.js.
const fs = require('fs'), path = require('path');
const arc = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [+(cx + r * Math.cos(a)).toFixed(3), +(cy + r * Math.sin(a)).toFixed(3)]; });
const W = (a, b) => ({ a, b });
const plan = {
  name: 'The Station (traced)', wallThickness: 0.2,
  walls: [
    W([-0.1, -0.1], [21.6, -0.1]), W([21.6, -0.1], [21.6, 4.5]), W([21.6, 4.5], [24.3, 4.5]), W([24.3, 4.5], [24.3, 14.6]),
    W([24.3, 14.6], [8.4, 14.6]), W([8.4, 14.6], [8.4, 7.7]), W([8.4, 7.7], [-0.1, 7.7]), W([-0.1, 7.7], [-0.1, -0.1]),
    W([8.6, -0.1], [8.6, 4.5]), W([8.6, 4.5], [10.5, 4.5]), W([10.5, 4.5], [10.5, -0.1])
  ],
  doors: [{ a: [9.095, 4.5], b: [10.005, 4.5] }],
  exits: [
    { a: [8.7, -0.1], b: [10.4, -0.1], label: 'front', main: true },
    { a: [-0.1, 3.6], b: [-0.1, 4.51], label: 'bar' },
    { a: [24.3, 5.0], b: [24.3, 5.91], label: 'platform' }
  ],
  obstacles: [
    { poly: [[20.6, 7.2], [24.2, 7.2], [24.2, 12.4], [20.6, 12.4]], name: 'platform' },
    { poly: [[2.0, 7.6], ...arc(4.35, 5.0, 2.35, Math.PI, 2 * Math.PI, 24), [6.7, 7.6]], name: 'bar' }
  ],
  zones: [
    { name: 'dance floor and platform area', density: 2.17, poly: [[10.8, 4.8], [24.0, 4.8], [24.0, 6.9], [20.3, 6.9], [20.3, 12.7], [24.0, 12.7], [24.0, 14.3], [8.8, 14.3], [8.8, 7.6], [10.8, 7.6]] },
    { name: 'sunroom', density: 1.56, poly: [[10.8, 0.2], [21.3, 0.2], [21.3, 4.4], [10.8, 4.4]] },
    { name: 'main bar room', density: 0.72, poly: [[0.2, 0.2], [8.3, 0.2], [8.3, 7.4], [7.1, 7.4], [7.1, 4.6], ...arc(4.35, 5.0, 2.75, Math.asin(-0.4 / 2.75), Math.PI - Math.asin(-0.4 / 2.75) - 2 * Math.PI, 24).slice(0), [1.6, 4.6], [1.6, 7.4], [0.2, 7.4]] }
  ]
};
fs.writeFileSync(path.join(__dirname, '..', 'plans', 'the-station.json'), JSON.stringify(plan, null, 1));
console.log('wrote plans/the-station.json');
