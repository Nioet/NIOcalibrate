# NIOcalibrate

Monitor-Kalibrierung im Browser (Chrome/Edge) mit X-Rite ColorMunki Display oder i1Display Pro. Ergebnis: ICC-Profil v2.2 mit Kalibrierkurven (vcgt).

- **Benutzen:** `index.html` in Chrome oder Edge öffnen, oder online über GitHub Pages: https://nioet.github.io/NIOcalibrate/
- **Quellcode:** `src/` (cmf, color, i1d3, calib, icc, app). Nach Änderungen `python3 tools/build.py` ausführen, das erzeugt `index.html`.
- **Lizenz-Hinweis:** Gerätesteuerung und Sensor-Kalibrierung folgen ArgyllCMS (spectro/i1d3.c, AGPL-3.0). Darum steht dieses Projekt unter AGPL-3.0 (siehe LICENSE).
