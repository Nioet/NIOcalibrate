// Treiber für X-Rite i1Display Pro / ColorMunki Display (i1d3-Familie) über WebHID.
// Protokoll und Kalibrierverfahren nach ArgyllCMS spectro/i1d3.c (Graeme Gill, AGPL-3.0).
const I1D3 = (() => {
  const VID = 0x0765, PID = 0x5020, CLK = 12e6, SAT_HZ = 250000;
  const CMD = { prodname: 0x0010, firmver: 0x0012, firmdate: 0x0013, locked: 0x0020,
                freqmeas: 0x0100, periodmeas: 0x0200, readextee: 0x1200, getdiff: 0x9400,
                lockchal: 0x9900, lockresp: 0x9a00 };
  const KEYS = [
    ['ColorMunki Display', 0xe01e6e0a, 0x257462de], ['i1Display Pro', 0xe9622e9f, 0x8d63e133],
    ['i1Display Pro OEM', 0xcaa62b2c, 0x30815b61], ['NEC SpectraSensor Pro', 0xa9119479, 0x5b168761],
    ['Quato Silver Haze 3', 0x160eb6ae, 0x14440e70], ['HP DreamColor', 0x291e41d7, 0x51937bdd],
    ['Wacom', 0x1abfae03, 0xf25ac8e8], ['TPA', 0x828c43e9, 0xcbb8a8ed], ['Barco', 0xe8d1a980, 0xd146f7ad],
    ['Crysta', 0x171ae295, 0x2e5c7664], ['ViewSonic', 0x64d8c546, 0x4b24b4a7],
  ];

  class DeviceError extends Error { constructor(msg, code) { super(msg); this.code = code; } }

  function unlockResponse(k, c) {
    const sc = new Uint8Array(8);
    for (let i = 0; i < 8; i++) sc[i] = c[3] ^ c[35 + i];
    const ci0 = ((sc[3] << 24) + (sc[0] << 16) + (sc[4] << 8) + sc[6]) >>> 0;
    const ci1 = ((sc[1] << 24) + (sc[7] << 16) + (sc[2] << 8) + sc[5]) >>> 0;
    const nk0 = (-k[0]) >>> 0, nk1 = (-k[1]) >>> 0;
    const co = [(nk0 - ci1) >>> 0, (nk1 - ci0) >>> 0, Math.imul(ci1, nk0) >>> 0, Math.imul(ci0, nk1) >>> 0];
    let sum = 0; for (let i = 0; i < 8; i++) sum += sc[i];
    for (const v of [nk0, nk1]) sum += (v & 0xff) + (v >>> 8 & 0xff) + (v >>> 16 & 0xff) + (v >>> 24 & 0xff);
    const s0 = sum & 0xff, s1 = (sum >> 8) & 0xff, b = (v, sh) => (v >>> sh) & 0xff;
    const sr = [b(co[0], 16) + s0, b(co[2], 8) - s1, b(co[3], 0) + s1, b(co[1], 16) + s0, b(co[2], 16) - s1, b(co[3], 16) - s0,
                b(co[1], 24) - s0, b(co[0], 0) - s1, b(co[3], 8) + s0, b(co[2], 24) - s1, b(co[0], 8) + s0, b(co[1], 8) - s1,
                b(co[1], 0) + s1, b(co[3], 24) + s1, b(co[2], 0) + s0, b(co[0], 24) - s0].map(x => x & 0xff);
    const r = new Uint8Array(64);
    for (let i = 0; i < 16; i++) r[24 + i] = c[2] ^ sr[i];
    return r;
  }

  // Integration über 380–730 nm (1 nm) wie Argylls xsp2cie, Emission in mW → cd/m²
  const integrate = (a, b) => { let s = 0; for (let i = 0; i < 351; i++) s += a[i] * b[i]; return s; };

  // Kalibriermatrix Sensor-Hz → XYZ aus Spektralproben (Least Squares, wie i1d3_comp_calmat)
  function calMatrix(sens, samples) {
    const X = samples.map(s => [0, 1, 2].map(j => 0.683002 * integrate(s, CMF_1931[j])));
    const R = samples.map(s => [0, 1, 2].map(j => integrate(s, sens[j])));
    const XtR = [0, 1, 2].map(i => [0, 1, 2].map(j => X.reduce((a, x, k) => a + x[i] * R[k][j], 0)));
    const RtR = [0, 1, 2].map(i => [0, 1, 2].map(j => R.reduce((a, r) => a + r[i] * r[j], 0)));
    return Color.mul(XtR, Color.inv(RtR));
  }

  // .ccss (CGATS) einlesen und auf 380–730 nm / 1 nm umrechnen
  function parseCCSS(text) {
    const kw = k => { const m = text.match(new RegExp('^\\s*' + k + '\\s+"?([^"\\n]+)"?', 'm')); return m ? m[1].trim() : null; };
    const start = parseFloat(kw('SPECTRAL_START_NM')), end = parseFloat(kw('SPECTRAL_END_NM')), bands = parseInt(kw('SPECTRAL_BANDS'));
    const fmt = text.match(/BEGIN_DATA_FORMAT([\s\S]*?)END_DATA_FORMAT/)[1].trim().split(/\s+/);
    const rows = text.match(/BEGIN_DATA\s([\s\S]*?)END_DATA/)[1].trim().split('\n').map(l => l.trim().split(/\s+/));
    const specIdx = fmt.map((f, i) => f.startsWith('SPEC_') ? i : -1).filter(i => i >= 0);
    if (!bands || specIdx.length !== bands) throw new Error('CCSS-Datei unvollständig');
    const step = (end - start) / (bands - 1);
    const samples = rows.filter(r => r.length >= fmt.length).map(r => {
      const v = specIdx.map(i => parseFloat(r[i]));
      return Array.from({ length: 351 }, (_, i) => {
        const wl = 380 + i, p = (wl - start) / step;
        if (p <= 0) return wl < start - step ? 0 : v[0];
        if (p >= bands - 1) return wl > end + step ? 0 : v[bands - 1];
        const k = Math.floor(p); return v[k] + (v[k + 1] - v[k]) * (p - k);
      });
    });
    return { name: kw('DISPLAY') || kw('DESCRIPTOR') || 'CCSS', tech: kw('TECHNOLOGY') || '', samples };
  }

  class Device {
    constructor() { this.dev = null; this.pending = null; this.queue = Promise.resolve(); this.reportIds = false; this.log = () => {}; }

    static supported() { return 'hid' in navigator; }

    async connect() {
      let list = (await navigator.hid.getDevices()).filter(d => d.vendorId === VID && d.productId === PID);
      if (!list.length) list = await navigator.hid.requestDevice({ filters: [{ vendorId: VID, productId: PID }] });
      if (!list.length) throw new Error('Kein Messgerät ausgewählt.');
      this.dev = list[0];
      if (!this.dev.opened) await this.dev.open();
      this.reportIds = this.dev.collections.some(c => c.outputReports?.some(r => r.reportId !== 0));
      this.dev.addEventListener('inputreport', e => {
        let d = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
        if (this.reportIds) { const x = new Uint8Array(d.length + 1); x[0] = e.reportId; x.set(d, 1); d = x; }
        if (this.pending) this.pending(d);
      });
      this.name = this.str(await this.cmd(CMD.prodname));
      this.firmware = this.str(await this.cmd(CMD.firmver)) + ' (' + this.str(await this.cmd(CMD.firmdate)) + ')';
      if (await this.isLocked()) await this.unlock();
      await this.readCalibration();
      this.setSamples(null);
      return this;
    }

    str(d) { return new TextDecoder().decode(d.slice(2, 34)).replace(/\0.*$/s, '').trim(); }

    // Ein Befehl/Antwort-Austausch, seriell abgearbeitet
    cmd(cc, payload = new Uint8Array(64), timeout = 3000) {
      const run = () => new Promise(async (resolve, reject) => {
        const buf = new Uint8Array(64); buf.set(payload.slice(0, 64));
        const major = (cc >> 8) & 0xff; buf[0] = major; if (major === 0) buf[1] = cc & 0xff;
        const t = setTimeout(() => { this.pending = null; reject(new DeviceError('Messgerät antwortet nicht', 'timeout')); }, timeout);
        this.pending = d => {
          // Antwort muss den Befehl zurückmelden (wie ArgyllCMS prüft). Verspätete Antworten
          // eines früheren Befehls werden verworfen, sonst geraten Befehl und Antwort aus dem Takt.
          if (cc !== CMD.getdiff && d[1] !== major && ![0x81, 0x83].includes(d[0])) { this.log('Fremde/verspätete Antwort verworfen (' + Array.from(d.slice(0, 4), x => x.toString(16).padStart(2, '0')).join(' ') + ')'); return; }
          clearTimeout(t); this.pending = null;
          if (d[0] !== 0) { this.log('Gerät meldet 0x' + d[0].toString(16) + ' bei Befehl 0x' + cc.toString(16)); return reject(new DeviceError('Gerätefehler 0x' + d[0].toString(16) + ' bei Befehl 0x' + cc.toString(16), d[0])); }
          resolve(d);
        };
        try { if (this.reportIds) await this.dev.sendReport(buf[0], buf.slice(1)); else await this.dev.sendReport(0, buf); }
        catch (e) { clearTimeout(t); this.pending = null; reject(e); }
      });
      const retry = () => run().catch(e => {
        if (e.code === 0x83 || e.code === 0x81) throw e;
        this.log('Wiederhole Befehl 0x' + cc.toString(16) + ' nach: ' + e.message);
        return new Promise(r => setTimeout(r, 150)).then(run);
      });
      const p = this.queue.then(retry, retry); this.queue = p.catch(() => {}); return p;
    }

    async isLocked() { const d = await this.cmd(CMD.locked); return !(d[2] !== 0 || d[3] === 0); }

    async unlock() {
      for (const [label, k0, k1] of KEYS) {
        const chal = await this.cmd(CMD.lockchal);
        const resp = await this.cmd(CMD.lockresp, unlockResponse([k0, k1], chal));
        if (resp[2] === 0x77 && !(await this.isLocked())) { this.variant = label; this.log('Entsperrt: ' + label); return; }
      }
      throw new Error('Messgerät ließ sich nicht entsperren.');
    }

    async readCalibration() {
      const ee = new Uint8Array(8192);
      for (let addr = 0; addr < 8192; addr += 59) {
        const len = Math.min(59, 8192 - addr), p = new Uint8Array(64);
        p[1] = addr >> 8; p[2] = addr & 0xff; p[3] = len;
        const d = await this.cmd(CMD.readextee, p);
        ee.set(d.slice(5, 5 + len), addr);
      }
      const dv = new DataView(ee.buffer);
      this.sens = [0, 1, 2].map(j => Array.from({ length: 351 }, (_, i) => dv.getFloat32(0x26 + (j * 351 + i) * 4, true) / 1000));
      if (!this.sens.every(s => s.every(Number.isFinite)) || Math.max(...this.sens[1]) <= 0)
        throw new Error('Sensordaten im Gerät nicht lesbar.');
    }

    // samples = null → Standard (Sensorkurven selbst, „MIbLSr“ wie ArgyllCMS), sonst Spektren aus .ccss
    setSamples(samples) { this.matrix = calMatrix(this.sens, samples && samples.length >= 3 ? samples : this.sens); }

    async diffuserOpen() { const d = await this.cmd(CMD.getdiff); return d[1] !== 0; }

    async freqMeasure(sec) {
      const clks = Math.round(sec * CLK), p = new Uint8Array(64);
      p[1] = clks & 0xff; p[2] = clks >> 8 & 0xff; p[3] = clks >> 16 & 0xff; p[4] = clks >>> 24 & 0xff;
      const d = await this.cmd(CMD.freqmeas, p, sec * 1000 + 3000);
      const t = clks / CLK, u = o => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
      return { counts: [u(2), u(6), u(10)], hz: [u(2), u(6), u(10)].map(c => 0.5 * (c + 0.5) / t) };
    }

    async periodMeasure(edgec, mask) {
      const p = new Uint8Array(64);
      for (let i = 0; i < 3; i++) { p[1 + 2 * i] = edgec[i] & 0xff; p[2 + 2 * i] = edgec[i] >> 8; }
      p[7] = mask;
      try {
        const d = await this.cmd(CMD.periodmeas, p, 25000);
        const u = o => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
        return [u(2), u(6), u(10)];
      } catch (e) { if (e.code === 0x83) return [0, 0, 0]; throw e; }
    }

    // Adaptive Messung: Frequenzmessung, bei dunklen Feldern Periodenmessung (wie ArgyllCMS)
    async measureRaw() {
      const T = 0.2;
      let f = await this.freqMeasure(T);
      if (f.hz.some(h => h > SAT_HZ)) {           // einmal wiederholen, falls ein Ausreißer
        this.log('Sehr hoher Messwert ' + f.hz.map(h => Math.round(h)).join('/') + ' Hz, wiederhole');
        f = await this.freqMeasure(T);
      }
      const hz = f.hz.slice();
      if (hz.some(h => h > SAT_HZ)) throw new Error(`Zu hell für das Messgerät (${hz.map(h => Math.round(h)).join(' / ')} Hz). Liegt das Gerät flach auf, ist HDR aus und die Helligkeit nicht maximal?`);
      let mask = 0; const edgec = [0, 0, 0];
      for (let i = 0; i < 3; i++) {
        if (f.counts[i] < 400) {
          mask |= 1 << i;
          const expected = f.counts[i] / T * 0.6;   // Kanten in ca. 0,6 s
          edgec[i] = Math.max(2, Math.min(65534, 2 * Math.round(expected / 2)));
        }
      }
      if (mask) {
        const per = await this.periodMeasure(edgec, mask);
        for (let i = 0; i < 3; i++) if (mask & (1 << i)) hz[i] = per[i] > 0 ? CLK * 0.5 * edgec[i] / per[i] : 0;
      }
      return hz;
    }

    async measureXYZ() {
      const hz = await this.measureRaw();
      return { hz, XYZ: Color.mulv(this.matrix, hz) };
    }
  }

  return { Device, parseCCSS, calMatrix, unlockResponse, supported: Device.supported };
})();
