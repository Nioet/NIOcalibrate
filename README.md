# NIOcalibrate

**Monitor-Kalibrierung direkt im Browser.** NIOcalibrate steuert ein X-Rite **ColorMunki Display** oder **i1Display Pro** über USB an, misst den Monitor, berechnet Kalibrierkurven und erzeugt ein **ICC-Profil** für macOS und Windows. Eine Installation ist nicht nötig.

👉 **Online starten:** https://nioet.github.io/NIOcalibrate/ (in Google Chrome oder Microsoft Edge)

## Funktionen

- **Messgerät per WebHID:** ColorMunki Display, i1Display Pro und baugleiche OEM-Varianten. Freischaltung und Sensor-Kalibrierung funktionieren wie bei ArgyllCMS.
- **Spektralkorrektur:** Standard oder eingebaute PFS/KSF-Korrektur für Wide-Gamut-LCDs (z. B. Eve Spectrum). Eigene `.ccss`-Dateien lassen sich laden.
- **Ziele:** Weißpunkt D65, D50, 5500 K oder nativ. Tonwertkurve Gamma 2,2, sRGB, 2,4 oder 1,8.
- **Vorab einstellen:** Live-Anzeige von Helligkeit (cd/m²), Farbtemperatur und RGB-Balance, um den Monitor über sein eigenes Menü vorzujustieren.
- **Kalibrieren und profilieren:** Zwei Messdurchgänge, danach eine Prüfung mit 24 Testfarben (ΔE2000). Am Ende ertönt ein Signalton.
- **ICC-Profil v2.2:** Matrix und Kurven mit `vcgt` (Kalibrierkurven), `chad` und `lumi`. Dazu eine Installationsanleitung für Mac und Windows.
- **Prüfung der Farbverwaltung:** Die App erkennt, ob der Browser die Messfarben über das aktive Monitorprofil umrechnet, und sagt dann Bescheid.
- **iPhone-Modus ohne Messgerät (Notlösung):** Den Weißpunkt gleichst du mit dem Auge gegen das iPhone-Display ab, das Gamma per Streifenmuster. Die Graubalance misst die iPhone-Kamera. Das Ergebnis ist deutlich ungenauer als mit Messgerät.

## So geht's

1. Monitor 30 Minuten warmlaufen lassen. Während der Messung das Systemprofil des Monitors auf **sRGB IEC61966-2.1** stellen, True Tone und Night Shift aus.
2. https://nioet.github.io/NIOcalibrate/ in Chrome oder Edge öffnen und das Fenster auf den zu kalibrierenden Monitor schieben.
3. Messgerät verbinden, Ziele wählen, Messung starten (3 bis 5 Minuten).
4. ICC-Profil herunterladen und installieren. Die App zeigt die Schritte für Mac und Windows.

Auf iPhone oder Android zeigt dieselbe Adresse automatisch den iPhone-Modus (Referenzweiß und Kamera). Safari und Firefox sowie alle Browser auf iOS können nicht auf USB-Messgeräte zugreifen.

## Grenzen

- Nur Chromium-Browser (Chrome, Edge) auf Mac und Windows, weil nur sie WebHID unterstützen.
- Der Browser kann die Kalibrierkurven nicht live in die Grafikkarte laden. Der Weißpunkt wird deshalb vorab über das Monitormenü eingestellt, die Feinkorrektur steckt im Profil.
- Profiltyp ist Matrix mit Kurven, wie „Einzelkurve + Matrix“ in DisplayCAL. Für höchste Ansprüche bleibt [DisplayCAL](https://github.com/eoyilmaz/displaycal-py3) mit [ArgyllCMS](https://argyllcms.com) die Referenz.

## Entwicklung

Der Quellcode liegt in `src/`:

| Datei | Inhalt |
| --- | --- |
| `i1d3.js` | Gerätetreiber (WebHID, Freischaltung, EEPROM, adaptive Messung) |
| `color.js`, `cmf.js` | Farbmathematik, CIE-1931-Normalbeobachter |
| `calib.js` | Kalibrierkurven, Profilmodell, Prüfung |
| `icc.js` | ICC-Profil-Schreiber |
| `iphone.js`, `app-iphone.js`, `iphone-page.js` | iPhone-Modus |
| `app.js`, `index.html` | Oberfläche |

`python3 tools/build.py` fasst alles in einer `index.html` zusammen. Die funktioniert auch per Doppelklick ohne Server und wird über GitHub Pages ausgeliefert.

## Lizenz und Dank

AGPL-3.0, siehe [LICENSE](LICENSE). Gerätesteuerung und Sensor-Kalibrierung folgen [ArgyllCMS](https://argyllcms.com) von Graeme Gill (`spectro/i1d3.c`, AGPL-3.0). Die eingebauten PFS-Spektren stammen aus [PGenerator+](https://github.com/BigShoots/PGenerator-Plus), die CIE-Daten aus [colour-science](https://www.colour-science.org).
