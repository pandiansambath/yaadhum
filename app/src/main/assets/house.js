'use strict';
/* The street. Every collection is a painted Tamil house, drawn in code so it stays sharp and tiny.
   house(field, opts) returns one SVG. The .door group is what the door-opening move grows out of. */

const EMBLEM = {
  '': '<path d="M0-9C7-9 9-7 9 0S7 9 0 9-9 7-9 0-7-9 0-9zM0-4.500C10-4.500-10 4.500 0 4.500S10-4.500 0-4.500"/><circle r=".8"/>',
  science: '<circle r="2.2"/><ellipse rx="10" ry="4"/><ellipse rx="10" ry="4" transform="rotate(60)"/><ellipse rx="10" ry="4" transform="rotate(120)"/>',
  space: '<circle r="5.5"/><path d="M-11 4C-14 9 13-2 11-6"/>',
  tech: '<rect x="-6" y="-6" width="12" height="12" rx="1.5"/><path d="M-3-10v4M3-10v4M-3 6v4M3 6v4M-10-3h4M-10 3h4M6-3h4M6 3h4"/>',
  ai: '<rect x="-8" y="-5" width="16" height="12" rx="3"/><path d="M0-5v-5M-3 1v1M3 1v1M-11 0v3M11 0v3"/>',
  animals: '<path d="M-9 7c-1-8 2-12 8-12 7 0 10 3 10 8v4h-3v-4M-3 7V2M-9-1c-3 0-3 5-1 8"/><circle cx="-4" cy="-1" r=".6"/>',
  history: '<path d="M-9 9h18M-7 9V4H7v5M-5 4V0H5v4M-3 0v-4h6v4M0-4v-6"/>',
  earth: '<path d="M-11 8L-3-5l4 6 3-4 7 11z"/><circle cx="6" cy="-7" r="2.2"/>',
  body: '<path d="M0 9C-12 1-10-8-4-8c3 0 4 3 4 3s1-3 4-3c6 0 8 9-4 17z"/>',
  making: '<circle r="4"/><path d="M0-10v4M0 6v4M-10 0h4M6 0h4M-7-7l3 3M4 4l3 3M-7 7l3-3M4-4l3-3"/>',
  world: '<circle r="9.5"/><path d="M-9.5 0h19M0-9.5c-6 6-6 13 0 19M0-9.5c6 6 6 13 0 19"/>',
  money: '<circle r="9.5"/><path d="M-4-5h8M-4-1.500h8M-3-5c7 0 7 7 0 7l5 5"/>',
  thinking: '<path d="M-3 6c0-3-4-4-4-8a7 7 0 0114 0c0 4-4 5-4 8zM-2 9.500h4"/>'
};

function pediment(f) {
  const w = f.wall, t = f.trim;
  switch (f.roof) {
    case 'step': return `<path d="M8 58V46h16V34h14V22h44v12h14v12h16v12z" fill="${w}"/><path d="M8 58V46h16V34h14V22h44v12h14v12h16v12" fill="none" stroke="${t}" stroke-width="4" stroke-linejoin="miter"/>`;
    case 'arch': return `<path d="M8 58V46h14a38 30 0 0176 0h14v12z" fill="${w}"/><path d="M8 58V46h14a38 30 0 0176 0h14v12" fill="none" stroke="${t}" stroke-width="4"/>`;
    case 'tile': return `<path d="M0 58L22 20h76l22 38z" fill="#a8462a"/>${[0, 1, 2].map(r => `<path d="M${5 + r * 6} ${50 - r * 11}${'q4.500 6 9 0'.repeat(Math.round((110 - r * 12) / 9))}" fill="none" stroke="#7c2b17" stroke-width="2"/>`).join('')}<path d="M36 58V38a24 20 0 0148 0v20z" fill="${w}" stroke="${t}" stroke-width="3"/>`;
    case 'temple': return `<path d="M8 58V42h104v16z" fill="${w}"/><path d="M30 42V22h60v20" fill="${w}" stroke="${t}" stroke-width="4"/><path d="M8 42h104" stroke="${t}" stroke-width="4"/>${[18, 102].map(x => `<path d="M${x - 6} 40a6 7 0 0112 0z" fill="${t}"/><path d="M${x} 33v-6" stroke="${t}" stroke-width="2"/>`).join('')}<path d="M44 20a16 9 0 0132 0z" fill="${t}"/><path d="M60 11V4" stroke="${t}" stroke-width="2.500"/>`;
    default: return `<path d="M8 58V34h104v24z" fill="${w}"/><path d="M6 34h108" stroke="${t}" stroke-width="5"/>${Array.from({ length: 9 }, (_, i) => `<path d="M${14 + i * 11.5} 32V22" stroke="${t}" stroke-width="5"/>`).join('')}<path d="M6 20h108" stroke="${t}" stroke-width="4"/>`;
  }
}

// A sikku kolam: loops round a grid of dots. Neighbouring loops share a crossing, so they join into one line.
function loopPath(c, r, on) {
  const S = [[0, -1], [1, 0], [0, 1], [-1, 0]], flat = [[1, 0], [0, 1], [-1, 0], [0, -1]], q = Math.SQRT1_2;
  const open = S.map(d => on(c + d[0], r + d[1]));
  const pt = i => { const k = open[i] ? .5 : .32; return [c + S[i][0] * k, r + S[i][1] * k]; };
  let d = '';
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, a = pt(i), b = pt(j), dir = [(S[j][0] - S[i][0]) * q, (S[j][1] - S[i][1]) * q];
    const ta = open[i] ? dir : flat[i], tb = open[j] ? dir : flat[j], k = .2;
    if (!i) d = `M${a[0]} ${a[1]}`;
    d += `C${a[0] + ta[0] * k} ${a[1] + ta[1] * k} ${b[0] - tb[0] * k} ${b[1] - tb[1] * k} ${b[0]} ${b[1]}`;
  }
  return d + 'Z';
}
function doorstepKolam(cls) {
  const on = (c, r) => r >= 0 && r < 3 && c >= 0 && c < 5 && !((r === 0 || r === 2) && (c === 0 || c === 4));
  let s = '';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) if (on(c, r)) s += `<path pathLength="1" d="${loopPath(c, r, on)}"/><circle cx="${c}" cy="${r}" r=".07"/>`;
  return `<g class="kolam ${cls || ''}" transform="translate(32 170) scale(14 6.500)">${s}</g>`;
}

function house(f, o) {
  o = o || {};
  const t = f.trim, lit = o.night ? '#ffd76a' : '#24303a';
  const win = x => `<rect x="${x}" y="98" width="20" height="28" fill="${t}"/><rect class="pane" x="${x + 3}" y="101" width="14" height="22" fill="${lit}"/><path d="M${x + 7.600} 101v22M${x + 12.400} 101v22M${x + 3} 112h14" stroke="${t}" stroke-width="1.600"/><path d="M${x - 2} 96h24" stroke="${t}" stroke-width="3"/>`;
  return `<svg class="house" viewBox="0 0 120 190" aria-hidden="true">
    ${pediment(f)}<rect x="8" y="57" width="104" height="95" fill="${f.wall}"/>
    <path d="M8 60h104M8 66h104" stroke="${t}" stroke-width="2"/>
    <path d="M12 68v82M108 68v82" stroke="${t}" stroke-width="6"/>
    <path d="M20 76h80M20 82h80" stroke="${t}" stroke-width="1.500" stroke-dasharray="5 4"/>
    <g transform="translate(60 ${f.roof === 'flat' ? 47 : 42}) scale(${f.roof === 'tile' ? .85 : 1})" fill="none" stroke="${t}" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round">${EMBLEM[f.id] || ''}</g>
    ${win(20)}${win(80)}
    <path d="M42 152V98a18 14 0 0136 0v54z" fill="${t}"/>
    <g class="door"><path d="M46 152V100a14 11 0 0128 0v52z" fill="${f.door}"/><path d="M60 90v62" stroke="#0004" stroke-width="1.400"/><path d="M49.500 106h7v14h-7zM63.500 106h7v14h-7zM49.500 126h7v18h-7zM63.500 126h7v18h-7z" fill="none" stroke="#fff5" stroke-width="1"/><circle cx="57.500" cy="123" r="1.200" fill="#f5b51e"/><circle cx="62.500" cy="123" r="1.200" fill="#f5b51e"/></g>
    <rect x="4" y="150" width="112" height="7" fill="${t}"/><rect x="4" y="157" width="112" height="5" fill="#0002"/><rect x="40" y="156" width="40" height="7" fill="${t}"/>
    ${o.kolam ? doorstepKolam(o.fresh ? 'fresh' : '') : ''}</svg>`;
}

const AUTO = `<svg class="auto" viewBox="0 0 96 64" aria-hidden="true"><path d="M10 50V28C10 14 20 8 34 8h26c10 0 14 8 18 20l8 6c4 3 5 8 5 16z" fill="#f5b51e"/><path d="M14 28c0-10 7-15 20-15h24c8 0 11 6 15 15z" fill="#101c18"/><path d="M36 13v15M56 13l4 15" stroke="#f5b51e" stroke-width="3"/><path d="M62 16c5 1 7 6 9 12H62z" fill="#bfe3ee"/><path d="M30 28h26v22H30z" fill="#0d6456"/><path d="M84 38h6" stroke="#fff" stroke-width="3" stroke-linecap="round"/><g class="wheel" style="transform-origin:24px 51px"><circle cx="24" cy="51" r="9" fill="#15241f"/><path d="M24 44v14M17 51h14" stroke="#cfdad4" stroke-width="2"/></g><g class="wheel" style="transform-origin:76px 51px"><circle cx="76" cy="51" r="9" fill="#15241f"/><path d="M76 44v14M69 51h14" stroke="#cfdad4" stroke-width="2"/></g></svg>`;

const PALM = `<svg class="palm" viewBox="0 0 60 150" aria-hidden="true"><path d="M31 150C28 110 33 80 30 46" stroke="#6b4a2c" stroke-width="5" fill="none"/><path d="M30 46C14 30 6 38 0 52c10-8 20-8 30-6zM30 46C46 28 56 36 60 52c-10-8-20-8-30-6zM30 46C22 24 10 20 2 26c12 2 20 10 28 20zM30 46C38 22 52 20 58 26c-12 2-20 10-28 20zM30 46c-2-18 2-28 6-34 2 12 0 24-6 34z" fill="#2f7a4a"/></svg>`;

/* The sky follows the real clock. ink is the text colour that reads on it. */
function sky(h) {
  h = h === undefined ? new Date().getHours() + new Date().getMinutes() / 60 : h;
  if (h < 5 || h >= 19) return { id: 'night', a: '#0e1b3d', b: '#33477f', ink: '#fff', orb: '#f3ecd0' };
  if (h < 8) return { id: 'dawn', a: '#f7b591', b: '#fde9c8', ink: '#15241f', orb: '#fff6dd' };
  if (h < 16.5) return { id: 'day', a: '#8fd0e6', b: '#e8f5ec', ink: '#15241f', orb: '#fff3b8' };
  return { id: 'dusk', a: '#5a3685', b: '#f0875c', ink: '#fff', orb: '#ffd08a' };
}
if (typeof module !== 'undefined') module.exports = { house, sky, loopPath };
