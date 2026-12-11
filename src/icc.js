// ICC-Profil v2.2 für Monitore (Matrix + Kurven, mit vcgt-Kalibrierkurven, chad und lumi).
const ICC = (() => {
  const enc = s => Array.from(s, ch => ch.charCodeAt(0) & 0x7f);
  const s15 = v => { const x = Math.round(v * 65536); return [(x >> 24) & 0xff, (x >> 16) & 0xff, (x >> 8) & 0xff, x & 0xff]; };
  const u32 = v => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
  const u16 = v => [(v >> 8) & 0xff, v & 0xff];
  const sig = s => enc(s.padEnd(4, ' ').slice(0, 4));

  const tagXYZ = XYZ => [...sig('XYZ '), 0, 0, 0, 0, ...XYZ.flatMap(s15)];
  const tagText = t => [...sig('text'), 0, 0, 0, 0, ...enc(t), 0];
  const tagDesc = t => {
    const a = enc(t);
    return [...sig('desc'), 0, 0, 0, 0, ...u32(a.length + 1), ...a, 0,
            0, 0, 0, 0, 0, 0, 0, 0,            // Unicode: Sprache, Anzahl 0
            0, 0, 0, ...new Array(67).fill(0)]; // ScriptCode: Code, Anzahl 0, 67 Bytes
  };
  const tagCurv = (f, n = 1024) => [...sig('curv'), 0, 0, 0, 0, ...u32(n),
    ...Array.from({ length: n }, (_, i) => u16(Math.round(Math.max(0, Math.min(1, f(i / (n - 1)))) * 65535))).flat()];
  const tagSf32 = M => [...sig('sf32'), 0, 0, 0, 0, ...M.flat().flatMap(s15)];
  const tagVcgt = curves => [...sig('vcgt'), 0, 0, 0, 0, ...u32(0), ...u16(3), ...u16(curves[0].length), ...u16(2),
    ...curves.flatMap(cv => Array.from(cv, v => u16(Math.round(Math.max(0, Math.min(1, v)) * 65535))).flat())];

  // profile: Ergebnis von Calib.buildProfile, vcgt: Ergebnis von Calib.buildVCGT
  function build({ description, copyright, profile, vcgt }) {
    const tags = [
      ['desc', tagDesc(description)],
      ['cprt', tagText(copyright)],
      ['wtpt', tagXYZ(profile.white)],
      ['lumi', tagXYZ([0, profile.luminance, 0])],
      ['rXYZ', tagXYZ(profile.colD50[0])],
      ['gXYZ', tagXYZ(profile.colD50[1])],
      ['bXYZ', tagXYZ(profile.colD50[2])],
      ['rTRC', tagCurv(profile.trc[0])],
      ['gTRC', tagCurv(profile.trc[1])],
      ['bTRC', tagCurv(profile.trc[2])],
      ['chad', tagSf32(profile.chad)],
    ];
    if (vcgt) tags.push(['vcgt', tagVcgt(vcgt.curves)]);

    const pad4 = a => { while (a.length % 4) a.push(0); return a; };
    let offset = 128 + 4 + 12 * tags.length;
    const table = [], data = [];
    for (const [s, body] of tags) {
      pad4(body);
      table.push(...sig(s), ...u32(offset), ...u32(body.length));
      data.push(...body); offset += body.length;
    }
    const size = offset;
    const d = new Date();
    const header = [
      ...u32(size), ...sig('NIOc'), 0x02, 0x20, 0, 0, ...sig('mntr'), ...sig('RGB '), ...sig('XYZ '),
      ...u16(d.getUTCFullYear()), ...u16(d.getUTCMonth() + 1), ...u16(d.getUTCDate()),
      ...u16(d.getUTCHours()), ...u16(d.getUTCMinutes()), ...u16(d.getUTCSeconds()),
      ...sig('acsp'), ...sig('APPL'), ...u32(0), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // Flags, Hersteller, Modell, Attribute
      ...u32(0),                                   // Rendering Intent: perzeptiv
      ...[0.9642, 1.0, 0.8249].flatMap(s15),       // PCS-Lichtart D50
      ...sig('NIOc'),                              // Ersteller
    ];
    while (header.length < 128) header.push(0);
    return new Uint8Array([...header, ...u32(tags.length), ...table, ...data]);
  }

  return { build };
})();
