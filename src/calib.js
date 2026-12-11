// Kalibrier- und Profilmathematik (rein rechnerisch, ohne Gerät testbar).
const Calib = (() => {
  const C = Color;

  // Graustufen für Kalibrierung und Profilierung
  const RAMP = [0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.125, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6,
                0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1];

  const TRC = {
    'gamma22': x => x ** 2.2,
    'gamma24': x => x ** 2.4,
    'srgb': x => C.srgbEotf(x),
    'gamma18': x => x ** 1.8,
  };

  // Modell des Monitors aus Messungen: Schwarz K, Primärfarben R/G/B, Graurampe
  // Liefert pro Kanal die lineare Antwort lin_c(v) in Einheiten, in denen Weiß = (1,1,1) ist.
  function channelModel(m) {
    const K = m.black, M0 = C.cols(C.sub(m.red, K), C.sub(m.green, K), C.sub(m.blue, K));
    const iM0 = C.inv(M0);
    const W = m.ramp[m.ramp.length - 1].XYZ;
    const w = C.mulv(iM0, C.sub(W, K));         // Kanalanteile von Weiß
    const M = C.mul(M0, [[w[0], 0, 0], [0, w[1], 0], [0, 0, w[2]]]);  // normiert: M·(1,1,1) = W − K
    const iM = C.inv(M);
    const vs = m.ramp.map(p => p.v);
    const lin = [0, 1, 2].map(c => {
      const raw = m.ramp.map(p => C.mulv(iM, C.sub(p.XYZ, K))[c]);
      raw[0] = 0; raw[raw.length - 1] = 1;
      return C.makeMonotone(raw.map(x => Math.max(0, Math.min(1, x))));
    });
    const fn = lin.map(ys => C.monotoneSpline(vs, ys));
    return { K, W, M, iM, vs, lin, fn };
  }

  // Ziel-Weiß in Kanaleinheiten: höchste Helligkeit, bei der kein Kanal über 1 muss
  function whiteTarget(model, targetXY) {
    if (!targetXY) return { t: [1, 1, 1], Y: model.W[1] - model.K[1] };
    const d = C.mulv(model.iM, C.xyY2XYZ(targetXY[0], targetXY[1], 1));
    if (d.some(x => x <= 0)) throw new Error('Ziel-Weißpunkt liegt außerhalb dessen, was der Monitor darstellen kann.');
    const k = 1 / Math.max(...d);
    return { t: d.map(x => x * k), Y: k };
  }

  // Kalibrierkurven (VCGT) mit n Stützstellen: vcgt_c(x) = lin_c⁻¹( t_c · trc(x) )
  function buildVCGT(model, opts, n = 256) {
    const trc = TRC[opts.trc] || TRC.gamma22;
    const wt = whiteTarget(model, opts.whiteXY);
    const curves = [0, 1, 2].map(c => Float64Array.from({ length: n }, (_, i) => {
      const x = i / (n - 1);
      return C.inverse(model.fn[c], wt.t[c] * trc(x));
    }));
    for (const cv of curves) { cv[0] = 0; for (let i = 1; i < n; i++) cv[i] = Math.max(cv[i], cv[i - 1]); }
    return { curves, white: wt };
  }

  const applyCurve = (cv, x) => { const p = x * (cv.length - 1), i = Math.min(cv.length - 2, Math.floor(p)); return cv[i] + (cv[i + 1] - cv[i]) * (p - i); };
  const applyVCGT = (vcgt, rgb) => rgb.map((x, c) => applyCurve(vcgt.curves[c], x));

  // Matrix/Kurven-Profil aus Messungen durch die Kalibrierkurven
  // XYZ(v) = M·(lin(v) + kb), damit Schwarz und Weiß exakt stimmen.
  function buildProfile(m) {
    const model = channelModel(m);
    const kb = C.mulv(model.iM, model.K).map(x => Math.max(0, x));
    const colorants = [0, 1, 2].map(c => [0, 1, 2].map(r => model.M[r][c] * (1 + kb[c])));
    const trc = [0, 1, 2].map(c => (v => (model.fn[c](v) + kb[c]) / (1 + kb[c])));
    const Wabs = model.W, Yw = Wabs[1];
    const chad = C.bradford(C.scale(Wabs, 1 / Yw), C.D50);
    // relativ zu Weiß (Y=1) und nach D50 adaptiert
    const colD50 = colorants.map(col => C.mulv(chad, C.scale(col, 1 / Yw)));
    return { model, kb, colorants, colD50, trc, chad, white: C.scale(Wabs, 1 / Yw), luminance: Yw, blackY: model.K[1] };
  }

  // Erwarteter XYZ-Wert (absolut) für Geräte-RGB laut Profil
  function profileForward(p, rgb) {
    const l = rgb.map((v, c) => p.trc[c](v));
    return [0, 1, 2].map(r => p.colorants[0][r] * l[0] + p.colorants[1][r] * l[1] + p.colorants[2][r] * l[2]);
  }

  // Geräte-RGB für einen absoluten Ziel-XYZ-Wert (relativ farbmetrisch, geclippt)
  function profileInverse(p, XYZ) {
    const M = C.cols(p.colorants[0], p.colorants[1], p.colorants[2]);
    const l = C.mulv(C.inv(M), XYZ);
    const clipped = l.some(x => x < -0.01 || x > 1.01);
    const rgb = l.map((x, c) => C.inverse(p.trc[c], Math.max(0, Math.min(1, x))));
    return { rgb, clipped };
  }

  // Testfarben für die Prüfung (sRGB-Werte, 8 Bit)
  const VERIFY = [
    ['Weiß', 255, 255, 255], ['Grau 80 %', 204, 204, 204], ['Grau 60 %', 153, 153, 153], ['Grau 40 %', 102, 102, 102],
    ['Grau 20 %', 51, 51, 51], ['Grau 10 %', 26, 26, 26], ['Hautton dunkel', 115, 82, 68], ['Hautton hell', 194, 150, 130],
    ['Himmelblau', 98, 122, 157], ['Blattgrün', 87, 108, 67], ['Blaublüte', 133, 128, 177], ['Türkis', 103, 189, 170],
    ['Orange', 214, 126, 44], ['Purpurblau', 80, 91, 166], ['Rosa', 193, 90, 99], ['Violett', 94, 60, 108],
    ['Gelbgrün', 157, 188, 64], ['Orangegelb', 224, 163, 46], ['Rot', 175, 54, 60], ['Grün', 70, 148, 73],
    ['Blau', 56, 61, 150], ['Gelb', 231, 199, 31], ['Magenta', 187, 86, 149], ['Cyan', 8, 133, 161],
  ];

  // Zielwert einer sRGB-Farbe auf diesem Monitor: sRGB-Weiß wird auf das Monitorweiß gelegt
  function verifyTarget(p, srgb) {
    const XYZd65 = C.srgb2XYZ(srgb.map(v => v / 255));
    const toW = C.bradford(C.xyY2XYZ(0.3127, 0.3290, 1), p.white);
    return C.scale(C.mulv(toW, XYZd65), p.luminance);
  }

  // ΔE2000 zwischen zwei absoluten XYZ-Werten, bewertet relativ zum Monitorweiß (D50-adaptiert)
  function deltaE(p, XYZa, XYZb) {
    const toLab = X => C.lab(C.mulv(p.chad, C.scale(X, 1 / p.luminance)), C.D50);
    return C.dE2000(toLab(XYZa), toLab(XYZb));
  }

  // Effektives Gamma aus der Graurampe (Mittel über 10–90 %)
  function effectiveGamma(m) {
    const K = m.black[1], W = m.ramp[m.ramp.length - 1].XYZ[1];
    const g = m.ramp.filter(p => p.v >= 0.1 && p.v <= 0.9).map(p => Math.log(Math.max(1e-6, (p.XYZ[1] - K) / (W - K))) / Math.log(p.v));
    return g.reduce((a, b) => a + b, 0) / g.length;
  }


  // ---------- Ohne Messgerät (iPhone-Modus) ----------
  // Kalibrierkurven aus Augenabgleich (Weiß-Multiplikatoren, Gamma je Kanal) und Kamera-Graubalance
  function buildManualVCGT({ whiteMul, gammas, trc, corrections = [] }, n = 256) {
    const f = TRC[trc] || TRC.gamma22;
    const pts = [{ level: 0, dr: 0, db: 0 }, ...corrections.filter(c => c.ok !== false), { level: 1, dr: 0, db: 0 }].sort((a, b) => a.level - b.level);
    const corr = (x, k) => { let i = 0; while (i < pts.length - 2 && x > pts[i + 1].level) i++;
      const a = pts[i], b = pts[i + 1], t = (x - a.level) / (b.level - a.level || 1); return a[k] + (b[k] - a[k]) * Math.max(0, Math.min(1, t)); };
    const curves = [0, 1, 2].map(c => Float64Array.from({ length: n }, (_, i) => {
      const x = i / (n - 1);
      let v = Math.pow(whiteMul[c] * f(x), 1 / gammas[c]);
      if (c === 0) v *= 1 + corr(x, 'dr');
      if (c === 2) v *= 1 + corr(x, 'db');
      return Math.max(0, Math.min(1, v));
    }));
    for (const cv of curves) { cv[0] = 0; for (let i = 1; i < n; i++) cv[i] = Math.max(cv[i], cv[i - 1]); }
    return { curves };
  }

  // Profil aus angenommenen Primärfarben, D65-Weiß (abgeglichen gegen das iPhone) und Zielkurve
  function syntheticProfile(primXY, trc, luminance = 120) {
    const W = C.xyY2XYZ(0.3127, 0.3290, 1);
    const P = C.cols(...primXY.map(([x, y]) => C.xyY2XYZ(x, y, 1)));
    const S = C.mulv(C.inv(P), W);
    const colorants = [0, 1, 2].map(c => [0, 1, 2].map(r => P[r][c] * S[c]));
    const chad = C.bradford(W, C.D50);
    const f = TRC[trc] || TRC.gamma22;
    return { colorants: colorants.map(col => C.scale(col, luminance)), colD50: colorants.map(col => C.mulv(chad, col)),
             trc: [f, f, f], chad, white: W, luminance, blackY: 0 };
  }

  return { buildManualVCGT, syntheticProfile, RAMP, TRC, channelModel, whiteTarget, buildVCGT, applyVCGT, applyCurve, buildProfile, profileForward, profileInverse,
           VERIFY, verifyTarget, deltaE, effectiveGamma };
})();
