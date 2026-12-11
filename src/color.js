// Farbmathematik: Matrizen, XYZ/Lab, ΔE2000, Bradford, Weißpunkte, Kurven.
const Color = (() => {
  const D50 = [0.96422, 1.0, 0.82521];
  const D65xy = [0.3127, 0.3290];

  const mul = (A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const mulv = (A, v) => A.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const T = A => [0, 1, 2].map(i => [A[0][i], A[1][i], A[2][i]]);
  function inv(m) {
    const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-30) throw new Error('Matrix nicht invertierbar');
    return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
            [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
            [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
  }
  const cols = (c0, c1, c2) => [[c0[0], c1[0], c2[0]], [c0[1], c1[1], c2[1]], [c0[2], c1[2], c2[2]]];
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const scale = (a, s) => a.map(x => x * s);

  const xy = XYZ => { const s = XYZ[0] + XYZ[1] + XYZ[2]; return s > 0 ? [XYZ[0] / s, XYZ[1] / s] : [0, 0]; };
  const xyY2XYZ = (x, y, Y = 1) => [x * Y / y, Y, (1 - x - y) * Y / y];

  // Farbtemperatur nach McCamy (Näherung, gut im Bereich 3000–10000 K)
  function cct(XYZ) {
    const [x, y] = xy(XYZ); const n = (x - 0.3320) / (0.1858 - y);
    return 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33;
  }
  // Tageslichtkurve (CIE) für 4000–25000 K
  function daylightXY(K) {
    const t = K;
    const x = t <= 7000
      ? -4.6070e9 / t ** 3 + 2.9678e6 / t ** 2 + 0.09911e3 / t + 0.244063
      : -2.0064e9 / t ** 3 + 1.9018e6 / t ** 2 + 0.24748e3 / t + 0.237040;
    return [x, -3.000 * x * x + 2.870 * x - 0.275];
  }

  const BFD = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]];
  function bradford(srcWhite, dstWhite) {
    const s = mulv(BFD, srcWhite), d = mulv(BFD, dstWhite);
    const D = [[d[0] / s[0], 0, 0], [0, d[1] / s[1], 0], [0, 0, d[2] / s[2]]];
    return mul(inv(BFD), mul(D, BFD));
  }

  function lab(XYZ, white) {
    const f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
    const [fx, fy, fz] = [0, 1, 2].map(i => f(XYZ[i] / white[i]));
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function dE2000(l1, l2) {
    const [L1, a1, b1] = l1, [L2, a2, b2] = l2, rad = Math.PI / 180;
    const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
    const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
    const a1p = a1 * (1 + G), a2p = a2 * (1 + G);
    const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
    const h = (b, a) => { if (a === 0 && b === 0) return 0; const v = Math.atan2(b, a) / rad; return v < 0 ? v + 360 : v; };
    const h1p = h(b1, a1p), h2p = h(b2, a2p);
    const dLp = L2 - L1, dCp = C2p - C1p;
    let dhp = 0;
    if (C1p * C2p !== 0) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp / 2 * rad);
    const Lpm = (L1 + L2) / 2, Cpm = (C1p + C2p) / 2;
    let hpm = h1p + h2p;
    if (C1p * C2p !== 0) { hpm = Math.abs(h1p - h2p) > 180 ? (h1p + h2p + (h1p + h2p < 360 ? 360 : -360)) / 2 : (h1p + h2p) / 2; }
    const Tt = 1 - 0.17 * Math.cos((hpm - 30) * rad) + 0.24 * Math.cos(2 * hpm * rad) + 0.32 * Math.cos((3 * hpm + 6) * rad) - 0.20 * Math.cos((4 * hpm - 63) * rad);
    const dTh = 30 * Math.exp(-(((hpm - 275) / 25) ** 2));
    const Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
    const Sl = 1 + 0.015 * (Lpm - 50) ** 2 / Math.sqrt(20 + (Lpm - 50) ** 2), Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * Tt;
    const Rt = -Math.sin(2 * dTh * rad) * Rc;
    return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
  }

  // sRGB (D65) → XYZ, Weiß Y = 1
  const SRGB_M = [[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]];
  const srgbEotf = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const srgb2XYZ = rgb => mulv(SRGB_M, rgb.map(srgbEotf));

  // Monotone kubische Interpolation (Fritsch–Carlson) über Stützstellen xs (aufsteigend)
  function monotoneSpline(xs, ys) {
    const n = xs.length, d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    return x => {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0; while (x > xs[i + 1]) i++;
      const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  }
  // Erzwingt eine steigende Folge (Pool Adjacent Violators)
  function makeMonotone(ys) {
    const blocks = ys.map(y => ({ v: y, n: 1 }));
    for (let i = 0; i < blocks.length - 1;) {
      if (blocks[i].v > blocks[i + 1].v) {
        const a = blocks[i], b = blocks[i + 1];
        blocks.splice(i, 2, { v: (a.v * a.n + b.v * b.n) / (a.n + b.n), n: a.n + b.n });
        if (i > 0) i--;
      } else i++;
    }
    return blocks.flatMap(b => new Array(b.n).fill(b.v));
  }
  // Umkehrfunktion einer steigenden Funktion f auf [0,1] (Bisektion)
  function inverse(f, y) {
    let lo = 0, hi = 1;
    if (y <= f(0)) return 0; if (y >= f(1)) return 1;
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (f(mid) < y) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  return { D50, D65xy, mul, mulv, inv, T, cols, sub, scale, xy, xyY2XYZ, cct, daylightXY, bradford, lab, dE2000,
           srgb2XYZ, srgbEotf, monotoneSpline, makeMonotone, inverse };
})();
