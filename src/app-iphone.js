// Mac-Seite des iPhone-Modus: Weiß- und Gamma-Abgleich per Auge, Abspielen der Kamera-Sequenz, Profil.
(() => {
  if ((/[?&](iphone|ref)\b/.test(location.search) || (/iPhone|iPad|iPod|Android/.test(navigator.userAgent) && !/[?&]desktop\b/.test(location.search)))) return;
  const $ = id => document.getElementById(id);
  const C = Color, IP = IPhoneMode;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const fmt = (v, d = 2) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const url = location.origin.startsWith('http') ? location.origin + location.pathname + '?iphone' : 'nioet.github.io/NIOcalibrate/?iphone';
  $('phUrl1').textContent = $('phUrl2').textContent = url.replace(/^https?:\/\//, '');
  for (const [k, g] of Object.entries(IP.GAMUTS)) $('phGamut').add(new Option(g.name, k));

  const state = JSON.parse(localStorage.getItem('nio-iphone') || '{}');
  const save = () => { localStorage.setItem('nio-iphone', JSON.stringify(state)); refresh(); };
  function refresh() {
    if (state.whiteMul) $('phWhiteRes').textContent = '✔ R ' + fmt(state.whiteMul[0], 3) + ' · G ' + fmt(state.whiteMul[1], 3) + ' · B ' + fmt(state.whiteMul[2], 3);
    if (state.gammas) $('phGammaRes').textContent = '✔ Gamma R ' + fmt(state.gammas[0]) + ' · G ' + fmt(state.gammas[1]) + ' · B ' + fmt(state.gammas[2]);
    $('phBuild').disabled = !(state.whiteMul && state.gammas);
  }
  refresh();

  // Vollbild-Fläche mit Canvas in Gerätepixeln
  const overlay = $('overlay'), patch = $('patch');
  let canvas = null;
  async function open() {
    overlay.className = 'full'; overlay.style.display = 'block'; overlay.style.cursor = 'none';
    try { await document.documentElement.requestFullscreen(); } catch {}
    await sleep(400);
    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    canvas.width = Math.round(innerWidth * devicePixelRatio); canvas.height = Math.round(innerHeight * devicePixelRatio);
    overlay.appendChild(canvas);
    return canvas.getContext('2d');
  }
  async function close() {
    canvas?.remove(); canvas = null; overlay.style.display = 'none';
    if (document.fullscreenElement) try { await document.exitFullscreen(); } catch {}
  }
  const rgbCss = v => `rgb(${v.map(x => Math.max(0, Math.min(255, Math.round(x * 255)))).join(',')})`;
  function hint(ctx, text) {
    const s = devicePixelRatio; ctx.font = `${13 * s}px system-ui`; ctx.fillStyle = '#777';
    ctx.fillText(text, 16 * s, canvas.height - 16 * s);
  }
  const keyLoop = handler => new Promise(resolve => {
    const on = e => { const r = handler(e); if (r !== undefined) { removeEventListener('keydown', on, true); resolve(r); } e.preventDefault(); };
    addEventListener('keydown', on, true);
  });

  // 1. Weiß gegen das iPhone abgleichen
  $('phWhite').onclick = async () => {
    const ctx = await open();
    let u = 0, v = 0;
    const mul = () => { const m = [1 + u, 1 + v, 1 - u]; const k = Math.max(...m); return m.map(x => x / k); };
    const draw = () => {
      ctx.fillStyle = rgbCss(mul()); ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#000'; ctx.fillRect(0, canvas.height - 40 * devicePixelRatio, canvas.width, 40 * devicePixelRatio);
      hint(ctx, `← wärmer   → kälter   ↑ mehr Grün   ↓ mehr Magenta   (Shift = größere Schritte)   Enter = fertig, Esc = abbrechen     R ${fmt(mul()[0], 3)}  G ${fmt(mul()[1], 3)}  B ${fmt(mul()[2], 3)}`);
    };
    draw();
    const r = await keyLoop(e => {
      const st = e.shiftKey ? 0.02 : 0.004;
      if (e.key === 'ArrowLeft') u += st; else if (e.key === 'ArrowRight') u -= st;
      else if (e.key === 'ArrowUp') v += st; else if (e.key === 'ArrowDown') v -= st;
      else if (e.key === 'Enter') return 'ok'; else if (e.key === 'Escape') return 'esc';
      u = Math.max(-0.4, Math.min(0.4, u)); v = Math.max(-0.3, Math.min(0.3, v)); draw();
    });
    await close();
    if (r === 'ok') { state.whiteMul = mul(); save(); }
  };

  // 2. Gamma je Kanal: Streifen (50 % Licht) gegen Vollfläche
  $('phGamma').onclick = async () => {
    const ctx = await open();
    const chans = [['Grau', [1, 1, 1]], ['Rot', [1, 0, 0]], ['Grün', [0, 1, 0]], ['Blau', [0, 0, 1]]];
    const res = [];
    for (const [name, ch] of chans) {
      let val = 0.73;
      const W = canvas.width, H = canvas.height, img = ctx.createImageData(W, H);
      for (let y = 0; y < H; y++) if (y % 2 === 0) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; img.data[o] = ch[0] * 255; img.data[o + 1] = ch[1] * 255; img.data[o + 2] = ch[2] * 255; }
      for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
      const draw = () => {
        ctx.putImageData(img, 0, 0);
        const s = Math.min(W, H) * 0.3;
        ctx.fillStyle = rgbCss(ch.map(c => c * val)); ctx.fillRect(W / 2 - s / 2, H / 2 - s / 2, s, s);
        ctx.fillStyle = '#000'; ctx.fillRect(0, H - 40 * devicePixelRatio, W, 40 * devicePixelRatio);
        hint(ctx, `${name}: Feld mit ← → angleichen, bis es aus der Entfernung mit den Streifen verschmilzt (Shift = größere Schritte). Enter = weiter, Esc = abbrechen`);
      };
      draw();
      const r = await keyLoop(e => {
        const st = (e.shiftKey ? 5 : 1) / 255;
        if (e.key === 'ArrowLeft') val -= st; else if (e.key === 'ArrowRight') val += st;
        else if (e.key === 'Enter') return 'ok'; else if (e.key === 'Escape') return 'esc';
        val = Math.max(0.3, Math.min(0.95, val)); draw();
      });
      if (r === 'esc') { await close(); return; }
      res.push(Math.log(0.5) / Math.log(val));
    }
    await close();
    state.gammas = res.slice(1); state.grayGamma = res[0]; save();
  };

  const baseOpts = () => ({ whiteMul: state.whiteMul, gammas: state.gammas, trc: $('trc').value });

  // 3. Kamera-Sequenz abspielen (Zeitplan identisch mit der iPhone-Seite)
  $('phCam').onclick = async () => {
    if (!(state.whiteMul && state.gammas)) { $('phCodeRes').textContent = 'Bitte zuerst Weiß und Gamma abgleichen.'; return; }
    const base = Calib.buildManualVCGT(baseOpts(), 1024);
    const at = x => base.curves.map(cv => Calib.applyCurve(cv, x));
    const ctx = await open(); const W = canvas.width, H = canvas.height;
    const fill = (l, r) => { ctx.fillStyle = rgbCss(l); ctx.fillRect(0, 0, W / 2, H); ctx.fillStyle = rgbCss(r); ctx.fillRect(W / 2, 0, W / 2, H); };
    let aborted = false; const esc = e => { if (e.key === 'Escape') aborted = true; }; addEventListener('keydown', esc);
    fill([0, 0, 0], [0, 0, 0]); hint(ctx, 'Start in 3 Sekunden … iPhone ruhig halten. Esc bricht ab.');
    await sleep(IP.LEAD * 1000);
    const t0 = performance.now();
    const white = at(1);
    await new Promise(resolve => {
      const frame = () => {
        if (aborted) return resolve();
        const t = (performance.now() - t0) / 1000;
        if (t < IP.SYNC_LEN) {
          let acc = 0, col = 'k'; for (const [c, d] of IP.SYNC) { if (t < acc + d) { col = c; break; } acc += d; }
          const v = col === 'w' ? white : [0, 0, 0]; fill(v, v);
        } else {
          const k = Math.floor((t - IP.SYNC_LEN) / IP.STEP);
          if (k >= IP.STEPS.length) return resolve();
          const s = IP.STEPS[k], g = at(s.level);
          fill(white, [g[0] * (1 + s.dr), g[1], g[2] * (1 + s.db)]);
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    removeEventListener('keydown', esc);
    await close();
    $('phCodeRes').textContent = aborted ? 'Abgebrochen.' : 'Fertig. Jetzt den Code vom iPhone eingeben.';
    $('phCode').focus();
  };

  $('phCode').oninput = () => {
    const v = $('phCode').value.trim();
    if (!v) { $('phCodeRes').textContent = ''; return; }
    try {
      const c = IP.decode(v);
      $('phCodeRes').innerHTML = '<span class="ok">✔ gültig</span>'; state.corrections = c; save();
    } catch (e) { $('phCodeRes').innerHTML = `<span class="bad">${e.message}</span>`; }
  };

  // 4. Profil erstellen
  $('phBuild').onclick = () => {
    const vcgt = Calib.buildManualVCGT({ ...baseOpts(), corrections: state.corrections || [] });
    const g = IP.GAMUTS[$('phGamut').value];
    const profile = Calib.syntheticProfile(g.xy, $('trc').value);
    const mon = ($('monName').value.trim() || 'Monitor').replace(/[^\w\- äöüÄÖÜß]/g, '').trim();
    const name = `${mon} ${new Date().toISOString().slice(0, 10)} iPhone`;
    const icc = ICC.build({ description: `${name} (NIOcalibrate ohne Messgerät, D65)`, copyright: 'Kein Copyright, freie Nutzung', profile, vcgt });
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([icc], { type: 'application/vnd.iccprofile' })); a.download = name + '.icc'; a.click();
    $('phBuildRes').innerHTML = `<span class="ok">✔ ${name}.icc</span> – Installation wie in Schritt 6 beschrieben${state.corrections ? '' : ' (ohne Kamera-Graubalance)'}.`;
  };
})();
