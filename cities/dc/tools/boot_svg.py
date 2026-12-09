"""Draw cities/dc/boot.svg, the loading-screen line art: five DC landmarks as one left-to-right line on the
baseline y=128 of a 560 by 150 box. The loader draws the "ink" copy over the faint "ghost" one as tiles arrive.

  python3 cities/dc/tools/boot_svg.py            rewrite cities/dc/boot.svg
  python3 cities/dc/tools/boot_svg.py out.svg    write somewhere else

West to east, roughly as they stand on the Mall: Lincoln Memorial, Jefferson Memorial, Washington Monument,
White House, U.S. Capitol. Proportions follow the real buildings; the low ones are exaggerated in height only.
The Monument is to scale: 555 ft on a 55 ft base, 34.5 ft wide at 500 ft where the pyramidion starts."""
import os, sys
G = 128.0
def f(v): return ('%.2f' % v).rstrip('0').rstrip('.')
P = []
def m(*pts):  # polyline subpath
    P.append('M' + ' L'.join(f(x) + ' ' + f(y) for x, y in pts))
def raw(s): P.append(s)
def bez(p0, p1, p2, p3, t):
    u = 1 - t; return u**3*p0 + 3*u*u*t*p1 + 3*u*t*t*p2 + t**3*p3

# ---- Lincoln Memorial: flat attic (no pediment), 12 Doric columns on the long side, wide steps
m((0, G), (21, G))
m((21, G), (21, 121), (118, 121), (118, G))                 # terrace
m((44, 124.5), (95, 124.5)); m((40, 126.5), (99, 126.5))    # steps
m((27, 121), (27, 119), (112, 119), (112, 121))             # stylobate
for i in range(12): x = 31 + 7 * i; m((x, 119), (x, 103))   # colonnade
m((27, 103), (27, 98.5), (112, 98.5), (112, 103), (27, 103)) # entablature
m((35, 98.5), (35, 91), (104, 91), (104, 98.5)); m((33.5, 91), (105.5, 91))  # attic and cornice
m((118, G), (132, G))

# ---- Jefferson Memorial: shallow dome over a ring colonnade, pedimented portico in front
m((132, G), (132, 121), (212, 121), (212, G))
m((158, 124.5), (186, 124.5)); m((154, 126.5), (190, 126.5))
for i in range(13): x = 136 + 6 * i; m((x, 121), (x, 108))
m((134, 108), (210, 108))
a, b = 152, 192; apx, apy = 172, 97.5
xl = a + (108 - 104) / (108 - apy) * (apx - a); xr = 2 * apx - xl
m((138, 108), (138, 104), (xl, 104)); m((xr, 104), (206, 104), (206, 108))   # attic, hidden behind the pediment
m((a, 108), (apx, apy), (b, 108))
raw('M142 104 C146 90.5 159 85.5 172 85.5 C185 85.5 198 90.5 202 104')
m((212, G), (226, G))

# ---- Washington Monument: 555 ft, 55 ft base, 34.5 ft at the top of the shaft (500 ft), pyramidion, on its knoll
x0, x1 = 226, 278; c = 252
K = (x0, G), (238, 124.5), (244, 123.5), (c, 123.5)
raw('M%s %s C238 124.5 244 123.5 252 123.5 C260 123.5 266 124.5 278 128' % (x0, f(G)))
def knoll(x):  # y of the knoll at x, either half
    side = (x0, 238, 244, c) if x <= c else (c, 260, 266, x1)
    ys = (G, 124.5, 123.5, 123.5) if x <= c else (123.5, 123.5, 124.5, G)
    lo, hi = 0.0, 1.0
    for _ in range(40):
        t = (lo + hi) / 2; (lo, hi) = (t, hi) if bez(*side, t) < x else (lo, t)
    return bez(*ys, (lo + hi) / 2)
H = 123.5 - 30; base = H / (555 / 55)            # height / base = 10.1
top = base * 34.5 / 55; sh = 123.5 - H * 500 / 555
m((c - base / 2, 123.5), (c - top / 2, sh), (c, 30), (c + top / 2, sh), (c + base / 2, 123.5))
m((c - top / 2, sh), (c + top / 2, sh))
for x in (233, 238.5, 265.5, 271):               # some of the fifty flags round the base
    y = knoll(x); m((x, y), (x, y - 7)); m((x, y - 7), (x + 3, y - 7), (x + 3, y - 5), (x, y - 5))
m((x1, G), (292, G))

# ---- White House, north front: pedimented portico, balustraded roof, flag, low wings
m((292, G), (292, 120), (308, 120))
m((308, G), (308, 104))
px0, px1, pc, py = 327, 357, 342, 102
xl = px0 + (110 - 104) / (110 - py) * (pc - px0); xr = 2 * pc - xl
m((308, 104), (xl, 104)); m((xr, 104), (376, 104))
m((376, 104), (376, G)); m((376, 120), (392, 120), (392, G))
m((308, 104), (308, 100.5), (376, 100.5), (376, 104))
for i in range(11): x = 314 + 5.6 * i; (pc - 15 < x < pc + 15) or m((x, 100.5), (x, 104))
for wx in (313, 319.5, 361.5, 368):
    for wy in (109, 117):
        raw('M%s %s h3.5 v4.5 h-3.5 Z' % (f(wx), f(wy)))
m((324, 124), (360, 124))                         # portico steps
for x in (331, 337, 347, 353): m((x, 124), (x, 110))
m((px0, 110), (px1, 110)); m((px0, 110), (pc, py), (px1, 110))
m((pc, 100.5), (pc, 89)); m((pc, 89), (pc + 6, 89), (pc + 6, 92.5), (pc, 92.5))
m((392, G), (410, G))

# ---- U.S. Capitol, west front: wings with porticoes, central block, peristyle drum, ribbed dome, tholos, Statue of Freedom
cc = 475
m((410, G), (410, 112), (445, 112), (445, G)); m((420, 112), (427.5, 107), (435, 112))
m((445, 108), (505, 108))
m((445, G), (445, 108)); m((505, 108), (505, G))
m((463, 108), (cc, 102), (487, 108))
m((505, G), (505, 112), (540, 112), (540, G)); m((515, 112), (522.5, 107), (530, 112))
m((453, 108), (453, 101), (497, 101), (497, 108))             # attic over the central block
m((456, 101), (456, 97.5), (494, 97.5), (494, 101))           # drum base
for i in range(11): x = 459 + 3.2 * i; m((x, 97.5), (x, 86))   # peristyle
m((455, 86), (495, 86)); m((458, 86), (458, 81.5), (492, 81.5), (492, 86))   # balustrade and upper drum
raw('M459.5 81.5 C459.5 64 465.5 56 475 56 C484.5 56 490.5 64 490.5 81.5')   # dome
raw('M467.5 81.5 C467.5 67 470.5 59.5 475 56 M482.5 81.5 C482.5 67 479.5 59.5 475 56')   # ribs
m((472.5, 56), (472.5, 51), (477.5, 51), (477.5, 56)); raw('M472 51 Q475 48 478 51')   # tholos
m((cc, 49.5), (cc, 43))                                       # Statue of Freedom
m((540, G), (560, G))

d = ' '.join(P)
sea = 'M40 138q14-5 28 0t28 0M150 141q14-5 28 0t28 0 28 0M300 138q14-5 28 0t28 0M420 141q14-5 28 0t28 0 28 0'
svg = f'<svg viewBox="0 0 560 150" aria-hidden="true"><path class="ghost" pathLength="1" d="{d}"/><path class="ink" pathLength="1" d="{d}"/><path class="sea" d="{sea}"/></svg>'
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'boot.svg')
open(OUT, 'w').write(svg + '\n')
print('monument height/base %.2f, top/base %.3f, subpaths %d, bytes %d' % (H / base, top / base, d.count('M'), len(svg)))
