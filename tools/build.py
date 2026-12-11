#!/usr/bin/env python3
"""Baut index.html: alle Skripte aus src/ in eine einzige Datei (funktioniert per Doppelklick, ohne Server)."""
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = root / 'src'
order = ['cmf.js', 'ccss-builtin.js', 'color.js', 'i1d3.js', 'calib.js', 'icc.js', 'iphone.js', 'app.js', 'app-iphone.js', 'iphone-page.js']
scripts = '\n'.join(f'<script>\n// ---- {n} ----\n{(src / n).read_text()}\n</script>' for n in order)
import datetime
version = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=1))).strftime('%d.%m.%Y %H:%M')
html = (src / 'index.html').read_text().replace('<!--SCRIPTS-->', scripts).replace('<!--VERSION-->', version)
(root / 'index.html').write_text(html)
print('index.html', len(html), 'Bytes')
