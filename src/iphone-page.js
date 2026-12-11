// iPhone-Seite: Referenzweiß und Kamera-Auswertung der Graubalance-Sequenz.
(() => {
  if (!(/[?&](iphone|ref)\b/.test(location.search) || (/iPhone|iPad|iPod|Android/.test(navigator.userAgent) && !/[?&]desktop\b/.test(location.search)))) return;
  const $ = id => document.getElementById(id);
  const IP = IPhoneMode;
  $('mainApp').hidden = true; $('phone').hidden = false;

  const tab = which => {
    $('paneRef').hidden = which !== 'ref'; $('paneCam').hidden = which !== 'cam';
    $('tabRef').classList.toggle('on', which === 'ref'); $('tabCam').classList.toggle('on', which === 'cam');
  };
  $('tabRef').onclick = () => tab('ref'); $('tabCam').onclick = () => tab('cam');

  // Referenzweiß (sRGB-Weiß = D65 auf dem iPhone-Display)
  let wakeLock = null;
  $('refGo').onclick = async () => { $('refWhite').style.display = 'block'; try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {} };
  $('refWhite').onclick = () => { $('refWhite').style.display = 'none'; wakeLock?.release?.(); };

  // Kamera
  const video = $('camVideo'), status = m => $('camStatus').innerHTML = m;
  const cv = document.createElement('canvas'); cv.width = 96; cv.height = 54;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  let track = null;

  $('camStart').onclick = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      video.srcObject = stream; track = stream.getVideoTracks()[0];
      await video.play();
      $('camReady').disabled = false;
      status('Auf den Monitor richten. Am Mac sollte jetzt links Weiß zu sehen sein. Dann „Bereit“.');
    } catch (e) { status(`<span class="bad">Kamera nicht verfügbar: ${e.message}</span>`); }
  };

  // Mittelwerte zweier Bildbereiche (links: Referenzweiß, rechts: Graufeld) und der Bildmitte
  function readFrame() {
    ctx.drawImage(video, 0, 0, cv.width, cv.height);
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const box = (x0, x1, y0, y1) => {
      const s = [0, 0, 0]; let n = 0;
      for (let y = Math.floor(y0 * cv.height); y < y1 * cv.height; y++)
        for (let x = Math.floor(x0 * cv.width); x < x1 * cv.width; x++) { const o = (y * cv.width + x) * 4; s[0] += d[o]; s[1] += d[o + 1]; s[2] += d[o + 2]; n++; }
      return s.map(v => v / n);
    };
    const left = box(0.12, 0.38, 0.3, 0.7), right = box(0.62, 0.88, 0.3, 0.7), all = box(0.1, 0.9, 0.2, 0.8);
    return { left, right, lum: (all[0] + all[1] + all[2]) / 3 };
  }

  $('camReady').onclick = async () => {
    $('camReady').disabled = true; $('camResult').innerHTML = '';
    // Weißabgleich und Belichtung festhalten, wo Safari das erlaubt
    try { await track.applyConstraints({ advanced: [{ whiteBalanceMode: 'manual' }, { exposureMode: 'manual' }, { focusMode: 'manual' }] }); } catch {}
    status('Warte auf das Startsignal vom Mac …');
    let base = null, t0 = null; const frames = [];
    const steps = IP.STEPS.map(step => ({ step, n: 0, left: [0, 0, 0], right: [0, 0, 0] }));
    const t1 = performance.now();
    await new Promise(resolve => {
      const tick = () => {
        const now = performance.now(), f = readFrame();
        if (t0 === null) {
          base = base === null ? f.lum : Math.min(base * 1.02, f.lum * 0.2 + base * 0.8);
          if (now - t1 > 800 && f.lum > Math.max(base * 1.8, base + 35)) { t0 = now; status('Startsignal erkannt, messe …'); }
          if (now - t1 > 120000) { status('<span class="bad">Kein Startsignal erkannt.</span>'); return resolve(); }
        } else {
          const t = (now - t0) / 1000 - IP.SYNC_LEN;
          if (t > IP.STEPS.length * IP.STEP + 0.3) return resolve();
          if (t >= 0) {
            const k = Math.floor(t / IP.STEP), ph = t / IP.STEP - k;
            if (k < steps.length && ph > 0.3 && ph < 0.9) {
              const clipped = f.left.some(v => v > 250) || f.right.some(v => v < 3);
              if (!clipped) { const s = steps[k]; s.n++; for (let i = 0; i < 3; i++) { s.left[i] += f.left[i]; s.right[i] += f.right[i]; } }
            }
            status(`Messe … ${Math.min(100, Math.round(t / (IP.STEPS.length * IP.STEP) * 100))} %`);
          }
        }
        (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick));
      };
      video.requestVideoFrameCallback ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    });
    $('camReady').disabled = false;
    if (t0 === null) return;
    const samples = steps.filter(s => s.n > 0).map(s => ({ step: s.step, left: s.left.map(v => v / s.n), right: s.right.map(v => v / s.n) }));
    const res = IP.analyse(samples), okN = res.filter(r => r.ok).length;
    const code = IP.encode(res);
    status(okN >= 3 ? '<span class="ok">✔ Fertig.</span> Diesen Code am Mac eingeben:' : '<span class="warn">Messung unsicher</span> (zu wenig verwertbare Stufen). Code trotzdem nutzbar, besser aber wiederholen:');
    $('camResult').innerHTML = `<div style="font:600 26px ui-monospace,monospace;letter-spacing:.06em;margin:10px 0;user-select:all">${code}</div>
      <table><tr><th>Graustufe</th><th>Rot</th><th>Blau</th><th></th></tr>${res.map(r => `<tr><td>${Math.round(r.level * 100)} %</td><td>${(r.dr * 100).toFixed(1)} %</td><td>${(r.db * 100).toFixed(1)} %</td><td>${r.ok ? '✔' : '✘ ' + (r.why || '')}</td></tr>`).join('')}</table>`;
  };
})();
