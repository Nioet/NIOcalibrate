// iPhone-Modus: gemeinsamer Ablaufplan (Mac zeigt, iPhone filmt), Auswertung und Ergebniscode.
const IPhoneMode = (() => {
  const LEVELS = [0.25, 0.4, 0.55, 0.7, 0.85];
  const GRID = [-0.03, -0.015, 0, 0.015, 0.03];
  const STEP = 0.45;                                        // Sekunden pro Feld
  const LEAD = 3.0;                                         // Schwarz vor dem Startsignal
  const SYNC = [['w', 0.5], ['k', 0.5], ['w', 0.5], ['k', 0.8]];
  const SYNC_LEN = SYNC.reduce((a, s) => a + s[1], 0);

  // Feldfolge: pro Graustufe 2 Einschwingfelder, dann 5×5 Farbstiche (Rot- und Blau-Multiplikator)
  const STEPS = [];
  for (const level of LEVELS) {
    STEPS.push({ level, dr: 0, db: 0, skip: true }, { level, dr: 0, db: 0, skip: true });
    for (const dr of GRID) for (const db of GRID) STEPS.push({ level, dr, db });
  }
  const DURATION = SYNC_LEN + STEPS.length * STEP;

  // Kleinste Quadrate: y = c0 + c1·x1 + c2·x2
  function fitPlane(pts) {
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    for (const [x1, x2, y] of pts) {
      const v = [1, x1, x2];
      for (let i = 0; i < 3; i++) { b[i] += v[i] * y; for (let j = 0; j < 3; j++) A[i][j] += v[i] * v[j]; }
    }
    return Color.mulv(Color.inv(A), b);
  }

  // samples: [{step, left:[r,g,b], right:[r,g,b]}] gemittelt pro Feld → Korrektur je Graustufe
  function analyse(samples) {
    return LEVELS.map(level => {
      const pts = samples.filter(s => s.step.level === level && !s.step.skip);
      if (pts.length < 15) return { level, ok: false, dr: 0, db: 0, why: 'zu wenige Bilder' };
      const dR = [], dB = [];
      for (const s of pts) {
        const [rl, gl, bl] = s.left, [rr, gr, br] = s.right;
        dR.push([s.step.dr, s.step.db, Math.log((rr / gr) / (rl / gl))]);
        dB.push([s.step.dr, s.step.db, Math.log((br / gr) / (bl / gl))]);
      }
      const a = fitPlane(dR), b = fitPlane(dB);
      // Erwartung: mehr Rot → Rot/Grün steigt (a1 > 0), mehr Blau → Blau/Grün steigt (b2 > 0)
      if (!(a[1] > 0.05 && b[2] > 0.05)) return { level, ok: false, dr: 0, db: 0, why: 'Kamera reagiert nicht' };
      const sol = Color.mulv(Color.inv([[a[1], a[2], 0], [b[1], b[2], 0], [0, 0, 1]]), [-a[0], -b[0], 0]);
      const clamp = v => Math.max(-0.08, Math.min(0.08, v));
      return { level, ok: true, dr: clamp(sol[0]), db: clamp(sol[1]) };
    });
  }

  // Ergebniscode: pro Stufe zwei Werte in 0,1-%-Schritten, je 2 Zeichen Basis 36, plus Prüfzeichen
  const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function encode(res) {
    let s = '';
    for (const r of res) for (const v of [r.dr, r.db]) { const n = Math.round(v * 1000) + 648; s += B36[Math.floor(n / 36)] + B36[n % 36]; }
    const sum = [...s].reduce((a, c) => a + B36.indexOf(c), 0) % 36;
    return (s + B36[sum]).replace(/(.{4})/g, '$1-').replace(/-$/, '');
  }
  function decode(code) {
    const s = code.toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (s.length !== LEVELS.length * 4 + 1) throw new Error('Code hat die falsche Länge.');
    const body = s.slice(0, -1), sum = [...body].reduce((a, c) => a + B36.indexOf(c), 0) % 36;
    if (B36[sum] !== s.slice(-1)) throw new Error('Code ist fehlerhaft (Tippfehler?).');
    const vals = []; for (let i = 0; i < body.length; i += 2) vals.push((B36.indexOf(body[i]) * 36 + B36.indexOf(body[i + 1]) - 648) / 1000);
    return LEVELS.map((level, i) => ({ level, dr: vals[2 * i], db: vals[2 * i + 1] }));
  }

  // Annahmen für das Profil (ohne Messgerät sind die Primärfarben nicht messbar)
  const GAMUTS = {
    p3: { name: 'Display P3 / DCI-P3 (Wide-Gamut, z. B. Eve Spectrum nativ)', xy: [[0.680, 0.320], [0.265, 0.690], [0.150, 0.060]] },
    srgb: { name: 'sRGB (Standard-Monitor oder sRGB-Modus)', xy: [[0.640, 0.330], [0.300, 0.600], [0.150, 0.060]] },
    adobe: { name: 'Adobe RGB', xy: [[0.640, 0.330], [0.210, 0.710], [0.150, 0.060]] },
  };

  return { LEVELS, GRID, STEP, LEAD, SYNC, SYNC_LEN, STEPS, DURATION, analyse, encode, decode, GAMUTS };
})();
