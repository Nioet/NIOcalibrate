// Oberfläche und Messablauf
(() => {
  const $ = id => document.getElementById(id);
  const C = Color;
  const logEl = $('log');
  const log = m => { logEl.textContent += new Date().toLocaleTimeString() + '  ' + m + '\n'; logEl.scrollTop = 1e9; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const fmt = (v, d = 1) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

  let dev = null, ccss = null, abort = false, result = null;

  // Betriebssystem-Reiter
  const isWin = /Win/.test(navigator.userAgentData?.platform || navigator.platform);
  function setOS(os) {
    document.querySelectorAll('[data-for]').forEach(e => e.hidden = e.dataset.for !== os);
    document.querySelectorAll('[data-os]').forEach(b => b.classList.toggle('on', b.dataset.os === os));
  }
  document.querySelectorAll('[data-os]').forEach(b => b.onclick = () => setOS(b.dataset.os));
  setOS(isWin ? 'win' : 'mac');

  if (!I1D3.supported()) { $('unsupported').hidden = false; $('btnConnect').disabled = true; }

  const enable = (...ids) => ids.forEach(id => $(id).classList.remove('off'));
  const done = id => $(id).classList.add('done');

  // ---------- Gerät ----------
  $('btnConnect').onclick = async () => {
    $('devStatus').textContent = 'Verbinde und lese Sensordaten …';
    try {
      dev = new I1D3.Device(); dev.log = log;
      await dev.connect();
      log(`Gerät: ${dev.name}, Firmware ${dev.firmware}, ${dev.variant || 'bereits entsperrt'}`);
      $('devStatus').innerHTML = `<span class="ok">✔ ${dev.name} bereit</span> <span class="note">Firmware ${dev.firmware}</span>`;
      applyCorrection();
      done('s1'); done('s2'); enable('s3', 's4', 's5');
    } catch (e) {
      log('Verbindung: ' + e.name + ': ' + e.message);
      const blocked = e.name === 'SecurityError' || /policy|permissions policy|disallowed/i.test(e.message);
      $('devStatus').innerHTML = blocked
        ? '<span class="bad">✘ Der Browser darf hier nicht auf USB-Geräte zugreifen.</span> <span class="note">Auf Firmenrechnern sperrt die IT das oft per Richtlinie („WebHID“). Ohne Messgerät geht der iPhone-Modus unten, oder die IT gibt WebHID für diese Seite frei (Richtlinie WebHidAskForUrls).</span>'
        : `<span class="bad">✘ ${e.message}</span>`;
    }
  };

  // Spektralkorrektur: eingebaut, Standard oder eigene Datei
  function applyCorrection() {
    const mode = $('ccssMode').value;
    $('ccssFile').hidden = mode !== 'file';
    if (mode === 'std') { ccss = null; $('ccssInfo').textContent = 'Standard-Kalibrierung des Messgeräts.'; }
    else if (mode === 'pfs') { ccss = CCSS_BUILTIN.pfs; $('ccssInfo').innerHTML = '<span class="ok">✔</span> eingebaute Korrektur aktiv'; }
    else if (!ccss || ccss.builtin) { ccss = null; $('ccssInfo').textContent = 'Bitte .ccss-Datei auswählen.'; }
    try { dev?.setSamples(ccss?.samples || null); } catch (e) { log('Korrektur: ' + e.message); }
  }
  CCSS_BUILTIN.pfs.builtin = true;
  $('ccssMode').onchange = applyCorrection;
  $('ccssFile').onchange = async () => {
    const f = $('ccssFile').files[0]; if (!f) return;
    try {
      ccss = I1D3.parseCCSS(await f.text());
      $('ccssInfo').innerHTML = `<span class="ok">✔</span> ${ccss.name} ${ccss.tech ? '(' + ccss.tech + ')' : ''}, ${ccss.samples.length} Spektren`;
      dev?.setSamples(ccss.samples);
      log('Spektralkorrektur geladen: ' + f.name);
    } catch (e) { ccss = null; $('ccssInfo').innerHTML = `<span class="bad">✘ ${e.message}</span>`; }
  };
  applyCorrection();

  function targetXY() {
    const v = $('whitept').value;
    return v === 'native' ? null : v === '6500' ? C.D65xy : C.daylightXY(+v);
  }

  // ---------- Messfeld ----------
  const overlay = $('overlay'), patch = $('patch');
  document.addEventListener('keydown', e => { if (e.key === 'Escape') abort = true; });
  let wakeLock = null;
  async function showOverlay() {
    abort = false;
    overlay.className = $('patchMode').value; overlay.style.display = 'block';
    try { await document.documentElement.requestFullscreen(); } catch {}
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
    await sleep(600);
  }
  async function hideOverlay() {
    overlay.style.display = 'none';
    if (document.fullscreenElement) try { await document.exitFullscreen(); } catch {}
    try { await wakeLock?.release(); } catch {}
  }
  const to8 = v => Math.max(0, Math.min(255, Math.round(v * 255)));
  let lastColor = null;
  async function measurePatch(rgb, label, css) {
    if (abort) throw new Error('Abgebrochen');
    const c = rgb.map(to8);
    patch.style.background = css || `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
    $('ovInfo').textContent = label || '';
    const big = lastColor === null || Math.abs(c.reduce((a, b) => a + b) - lastColor) > 300;
    await sleep(big ? 1200 : 500);
    lastColor = c.reduce((a, b) => a + b);
    const r = await dev.measureXYZ();
    if (abort) throw new Error('Abgebrochen');
    return r.XYZ;
  }

  // Prüft, ob der Browser die Messfarben über ein Monitorprofil umrechnet.
  // Bei sRGB-Systemprofil landen sRGB-Rot und Display-P3-Rot beide auf vollem Geräterot.
  // Ist ein Wide-Gamut-Profil aktiv, ist sRGB-Rot deutlich weniger gesättigt als P3-Rot.
  async function checkColorManagement() {
    let worst = 0;
    for (const [rgb, css] of [[[1, 0, 0], 'color(display-p3 1 0 0)'], [[0, 1, 0], 'color(display-p3 0 1 0)']]) {
      const a = await measurePatch(rgb, 'Prüfe Farbverwaltung'), b = await measurePatch(rgb, 'Prüfe Farbverwaltung', css);
      const [xa, ya] = C.xy(a), [xb, yb] = C.xy(b);
      worst = Math.max(worst, Math.hypot(xa - xb, ya - yb), Math.abs(a[1] - b[1]) / Math.max(b[1], 1e-6) * 0.1);
    }
    log('Farbverwaltungs-Test: Abweichung ' + worst.toFixed(4));
    if (worst > 0.004) throw new Error('Der Browser rechnet die Messfarben über das aktive Monitorprofil um. Bitte für die Messung das Systemprofil auf „sRGB IEC61966-2.1“ stellen (siehe Schritt 1) und erneut starten.');
  }

  async function measureSet(transform, progress) {
    const m = { black: null, red: null, green: null, blue: null, ramp: [] };
    const list = [['black', [0, 0, 0]], ['red', [1, 0, 0]], ['green', [0, 1, 0]], ['blue', [0, 0, 1]],
                  ...Calib.RAMP.map(v => ['ramp', [v, v, v], v])];
    for (const [k, rgb, v] of list) {
      const XYZ = await measurePatch(transform(rgb), k === 'ramp' ? `Grau ${Math.round(v * 100)} %` : k);
      if (k === 'ramp') m.ramp.push({ v, XYZ }); else m[k] = XYZ;
      progress();
    }
    return m;
  }

  // ---------- Vorab einstellen ----------
  $('btnAdjust').onclick = async () => {
    if (!dev) return;
    if (await dev.diffuserOpen()) return alertMsg('s4', 'Bitte den Diffusor (Umgebungslicht-Kappe) vom Sensor wegdrehen.');
    await showOverlay();
    const panel = document.createElement('div');
    panel.style.cssText = 'position:absolute;right:20px;bottom:20px;width:380px;background:#111;color:#ddd;padding:14px 16px;border-radius:10px;font:14px system-ui;cursor:default';
    overlay.appendChild(panel);
    try {
      panel.textContent = 'Messe Schwarz und Grundfarben …';
      const K = await measurePatch([0, 0, 0]), R = await measurePatch([1, 0, 0]), G = await measurePatch([0, 1, 0]), B = await measurePatch([0, 0, 1]);
      const iM0 = C.inv(C.cols(C.sub(R, K), C.sub(G, K), C.sub(B, K)));
      const txy = targetXY();
      while (!abort) {
        const W = await measurePatch([1, 1, 1], '');
        const l = C.mulv(iM0, C.sub(W, K));
        const t = txy ? C.mulv(iM0, C.xyY2XYZ(txy[0], txy[1], 1)) : l;
        const ratio = l.map((x, i) => x / t[i]), mean = (ratio[0] + ratio[1] + ratio[2]) / 3;
        const dev3 = ratio.map(r => (r / mean - 1) * 100);
        const [x, y] = C.xy(W);
        panel.innerHTML = `<div style="display:flex;justify-content:space-between"><b style="font-size:22px">${fmt(W[1], 0)} cd/m²</b><span>${fmt(C.cct(W), 0)} K · x ${fmt(x, 4)} y ${fmt(y, 4)}</span></div>
          <div class="bars">${['Rot', 'Grün', 'Blau'].map((n, i) => {
            const d = Math.max(-20, Math.min(20, dev3[i])), w = Math.abs(d) / 20 * 50;
            const col = ['#ef4444', '#22c55e', '#3b82f6'][i];
            return `<span>${n}</span><div class="bar"><i style="background:${col};${d >= 0 ? 'left:50%' : 'right:50%'};width:${w}%"></i></div><span>${d >= 0 ? '+' : ''}${fmt(dev3[i])} %</span>`;
          }).join('')}</div>
          <div class="note">Ziel: alle Balken in der Mitte (±1 %). ${txy ? '' : 'Weißpunkt „nativ“: nur Helligkeit einstellen.'} Esc beendet.</div>`;
      }
      done('s4');
    } catch (e) { if (e.message !== 'Abgebrochen') log('Einstellen: ' + e.message); }
    finally { panel.remove(); await hideOverlay(); }
  };

  function alertMsg(sec, msg) { const el = $(sec).querySelector('.status') || $(sec); const d = document.createElement('div'); d.className = 'warn'; d.textContent = msg; el.appendChild(d); setTimeout(() => d.remove(), 8000); }

  // Signalton (Web Audio): ok = zwei steigende Töne, Fehler = tiefer Ton
  let audio = null;
  const primeAudio = () => { try { audio = audio || new AudioContext(); audio.resume(); } catch {} };
  function beep(ok = true) {
    if (!audio) return;
    const notes = ok ? [[880, 0], [1320, 0.18]] : [[330, 0], [247, 0.25]];
    for (const [f, t0] of notes) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + t0;
      o.frequency.value = f; o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.start(t); o.stop(t + 0.4);
    }
  }

  // ---------- Kalibrieren ----------
  $('btnRun').onclick = async () => {
    if (!dev) return;
    if (await dev.diffuserOpen()) return alertMsg('s5', 'Bitte den Diffusor (Umgebungslicht-Kappe) vom Sensor wegdrehen.');
    primeAudio();
    const opts = { whiteXY: targetXY(), trc: $('trc').value };
    const total = 2 * (4 + Calib.RAMP.length) + Calib.VERIFY.length + 4;
    let n = 0; const prog = $('prog'); prog.hidden = false; prog.value = 0;
    const step = () => { prog.value = ++n / total; };
    $('runStatus').textContent = 'Messe …';
    await showOverlay(); lastColor = null;
    try {
      await checkColorManagement();
      log('Durchgang 1: Monitor im Ausgangszustand');
      const m1 = await measureSet(rgb => rgb, step);
      const model = Calib.channelModel(m1);
      const vcgt = Calib.buildVCGT(model, opts);
      log(`Ausgangszustand: ${fmt(model.W[1])} cd/m², ${fmt(C.cct(model.W), 0)} K, Gamma ${fmt(Calib.effectiveGamma(m1), 2)}`);

      log('Durchgang 2: mit Kalibrierkurven');
      const m2 = await measureSet(rgb => Calib.applyVCGT(vcgt, rgb), step);
      const profile = Calib.buildProfile(m2);

      log('Prüfung mit Testfarben');
      const verify = [];
      for (const [name, r, g, b] of Calib.VERIFY) {
        const target = Calib.verifyTarget(profile, [r, g, b]);
        const inv = Calib.profileInverse(profile, target);
        const XYZ = await measurePatch(Calib.applyVCGT(vcgt, inv.rgb), name);
        const expected = Calib.profileForward(profile, inv.rgb);
        verify.push({ name, srgb: [r, g, b], dE: Calib.deltaE(profile, expected, XYZ), dEtarget: Calib.deltaE(profile, target, XYZ), clipped: inv.clipped });
        step();
      }
      await hideOverlay();
      result = { date: new Date().toISOString(), device: { name: dev.name, firmware: dev.firmware, ccss: ccss?.name || null },
                 settings: { white: $('whitept').value, trc: opts.trc, patch: $('patchMode').value },
                 m1, m2, vcgt: vcgt.curves.map(c => Array.from(c)), profile, vcgtObj: vcgt, verify };
      showResult();
      done('s5'); enable('s6');
      $('runStatus').innerHTML = '<span class="ok">✔ Fertig.</span>';
      beep(true);
      $('s6').scrollIntoView({ behavior: 'smooth' });
    } catch (e) {
      await hideOverlay();
      log('Messung: ' + e.message);
      if (e.message !== 'Abgebrochen') beep(false);
      $('runStatus').innerHTML = `<span class="bad">✘ ${e.message}</span>`;
    }
  };

  function showResult() {
    const { m1, m2, profile: p, verify } = result;
    const before = Calib.channelModel(m1);
    const kpi = (v, l) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`;
    const W2 = C.scale(p.white, p.luminance), K2 = m2.black;
    const mean = verify.reduce((a, v) => a + v.dE, 0) / verify.length, max = Math.max(...verify.map(v => v.dE));
    const grade = mean < 1 && max < 3 ? ['ok', 'sehr gut'] : mean < 2 && max < 5 ? ['warn', 'brauchbar'] : ['bad', 'ungenau'];
    $('result').innerHTML = `
      <div class="kpis">
        ${kpi(fmt(W2[1], 0) + ' cd/m²', 'Weiß-Helligkeit')}
        ${kpi(fmt(C.cct(W2), 0) + ' K', 'Weißpunkt (vorher ' + fmt(C.cct(before.W), 0) + ' K)')}
        ${kpi(fmt(Calib.effectiveGamma(m2), 2), 'Gamma (vorher ' + fmt(Calib.effectiveGamma(m1), 2) + ')')}
        ${kpi(K2[1] > 0 ? fmt(W2[1] / K2[1], 0) + ':1' : '—', 'Kontrast')}
      </div>
      <p>Prüfung mit ${verify.length} Testfarben: <b class="${grade[0]}">ΔE₀₀ Mittel ${fmt(mean, 2)}, Maximum ${fmt(max, 2)} – ${grade[1]}</b>.
      <span class="note">Unter 1 ist für das Auge nicht unterscheidbar, unter 3 gilt als gut.</span></p>
      <details><summary>Alle Testfarben</summary><table><tr><th>Farbe</th><th>ΔE₀₀ Profil</th><th>ΔE₀₀ zu sRGB</th></tr>
        ${verify.map(v => `<tr><td><span class="sw" style="background:rgb(${v.srgb})"></span>${v.name}${v.clipped ? ' <span class="note">(außerhalb Farbraum)</span>' : ''}</td><td>${fmt(v.dE, 2)}</td><td>${fmt(v.dEtarget, 2)}</td></tr>`).join('')}
      </table></details>`;
  }

  function download(name, data, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const fileBase = () => {
    const mon = ($('monName').value.trim() || 'Monitor').replace(/[^\w\- äöüÄÖÜß]/g, '').trim();
    return `${mon} ${new Date().toISOString().slice(0, 10)}`;
  };
  $('btnDownload').onclick = () => {
    if (!result) return;
    const desc = `${fileBase()} (NIOcalibrate, ${$('whitept').selectedOptions[0].text.split(' –')[0]}, ${$('trc').selectedOptions[0].text.split(' –')[0]})`;
    const icc = ICC.build({ description: desc, copyright: 'Kein Copyright, freie Nutzung', profile: result.profile, vcgt: result.vcgtObj });
    download(fileBase() + '.icc', icc, 'application/vnd.iccprofile');
    done('s6');
  };
  $('btnJson').onclick = () => {
    if (!result) return;
    const { profile, vcgtObj, ...rest } = result;
    download(fileBase() + ' Messdaten.json', JSON.stringify({ ...rest, white: profile.white, luminance: profile.luminance, colorantsD50: profile.colD50 }, null, 1), 'application/json');
  };
})();
