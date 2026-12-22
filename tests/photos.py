# Fabrique des photos difficiles de comptes rendus fictifs : python3 tests/photos.py DOSSIER
import json, os, sys
import cv2, numpy as np
from playwright.sync_api import sync_playwright
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D = sys.argv[1]; os.makedirs(D, exist_ok=True)
LONG = """RÉSULTATS :
Étage thoracique :
Au niveau du lobe supérieur droit, nodule spiculé de 17 x 13 mm (IM 42), en légère majoration par rapport à l'examen antérieur où il mesurait 14 x 11 mm. SUVmax à 6,8 contre 4,9.
Micronodule sous-pleural du lobe inférieur gauche de 4 mm (IM 87), stable.
Adénopathie hilaire droite de 12 mm de petit axe, SUVmax 5,3 ; adénopathie sous-carinaire (station 7) de 9 mm, SUVmax 3,1.
Pas d'épanchement pleural ou péricardique. Emphysème centrolobulaire prédominant aux sommets.
Étage abdomino-pelvien :
Foie de taille normale, siège d'une lésion hypodense du segment IV de 11 mm, inchangée, évoquant un kyste biliaire simple.
Nodule surrénalien gauche de 16 mm, de densité graisseuse (-8 UH), évocateur d'un adénome. Rate, pancréas et reins sans particularité.
Diverticulose sigmoïdienne non compliquée. Prostate augmentée de volume, 52 cm3.
Cadre osseux :
Lésion condensante du corps vertébral de L2 de 7 mm, non hypermétabolique, stable depuis 2024.
Tassement ancien du plateau supérieur de T12, sans recul du mur postérieur."""
CONC = """CONCLUSION :
Majoration en taille et en métabolisme du nodule du lobe supérieur droit (17 mm, SUVmax 6,8).
Apparition d'adénopathies hilaire droite et sous-carinaire hypermétaboliques.
Pas d'argument pour une localisation secondaire à distance.
Dossier à présenter en réunion de concertation pluridisciplinaire."""


def page(titre, corps, police, pt):
    return f"""<style>*{{margin:0;box-sizing:border-box}}body{{width:1654px;height:2339px;background:#fff;color:#1a1a1a;font:{pt * 200 / 72:.1f}px/1.38 {police};padding:110px 130px}}
    .e{{display:flex;justify-content:space-between;border-bottom:3px solid #27659b;padding-bottom:22px;margin-bottom:30px;font-size:.82em}}.l{{color:#27659b;font-weight:700;font-size:1.5em}}h1{{font-size:1.18em;text-align:center;margin:26px 0;border:2px solid #333;padding:12px}}p{{margin-bottom:9px;text-align:justify}}.s{{margin-top:50px;text-align:right}}</style>
    <div class=e><div><div class=l>Centre d'imagerie des Tilleuls</div>Scanner - IRM - TEP - Échographie<br>12 allée fictive, 00000 Exempleville</div><div style="text-align:right">Dr A. EXEMPLE<br>Dr B. MODÈLE<br>Tél. 01 00 00 00 00</div></div>{titre}{''.join(f'<p>{x}</p>' for x in corps.split(chr(10)) if x.strip())}<div class=s>Dr A. EXEMPLE</div>"""


def photo(p, sortie, *, courbe=0, coins, flou=0, bruit=6, ombre=.45, large=3000, q=85, bouge=0, chaud=.88):
    h, w = p.shape[:2]; W, H = 3000, 4000; g = cv2.resize(p, None, fx=1.6, fy=1.6, interpolation=cv2.INTER_CUBIC); gh, gw = g.shape[:2]
    if courbe:  # papier bombé : les lignes montent puis descendent
        x = np.linspace(0, 1, gw, dtype=np.float32); y = np.arange(gh, dtype=np.float32)[:, None]; m = courbe * gh
        f = np.sin(x * np.pi * 1.15 + .2) * m * (.55 + .45 * y / gh) + np.sin(x * 7) * m * .12; s = x * gw + np.sin(x * np.pi * 2) * gw * courbe * .25
        pad = int(m * 1.4) + 4; g = cv2.copyMakeBorder(g, pad, pad, 0, 0, cv2.BORDER_CONSTANT, value=(1, 2, 3)); yy = np.arange(g.shape[0], dtype=np.float32)[:, None]
        g = cv2.remap(g, np.repeat(s[None], g.shape[0], 0).astype(np.float32), (yy + np.interp(yy, [0, g.shape[0]], [.55, 1]) * (np.sin(x * np.pi * 1.15 + .2) * m + np.sin(x * 7) * m * .12)).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(1, 2, 3)); gh = g.shape[0]
        pente = np.gradient(np.sin(x * np.pi * 1.15 + .2)); lum = 1 - .28 * np.clip(pente / np.abs(pente).max(), -1, 1); g = np.where((g == (1, 2, 3)).all(2, keepdims=True), g, np.clip(g * lum[None, :, None], 4, 255).astype(np.uint8))
    M = cv2.getPerspectiveTransform(np.float32([[0, 0], [gw, 0], [gw, gh], [0, gh]]), np.float32(coins)); f = cv2.warpPerspective(g, M, (W, H), flags=cv2.INTER_AREA, borderValue=(1, 2, 3))
    r = np.random.default_rng(3); t = np.full((H, W, 3), (62, 84, 118), np.float32); t += cv2.resize(r.normal(0, 14, (H // 6, 6)).astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR)[..., None]
    fond = (np.abs(f.astype(int) - (1, 2, 3)).sum(2) < 6)[..., None]; im = np.where(fond, t, f.astype(np.float32))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); o = 1 - ombre * (1 / (1 + np.exp((xx * .8 + yy * .5 - 2100) / 260))); im *= o[..., None] * np.array([chaud * .93, .97, 1.0], np.float32)
    if flou: im = cv2.GaussianBlur(im, (0, 0), flou)
    if bouge: k = np.zeros((bouge, bouge), np.float32); np.fill_diagonal(k, 1 / bouge); im = cv2.filter2D(im, -1, k)
    im += r.normal(0, bruit, im.shape); im = np.clip(im, 0, 255).astype(np.uint8)
    if large != W: im = cv2.resize(im, (large, large * 4 // 3), interpolation=cv2.INTER_AREA)
    cv2.imwrite(sortie, im, [cv2.IMWRITE_JPEG_QUALITY, q])


DROIT = [(300, 260), (2720, 240), (2760, 3700), (250, 3720)]; BIAIS = [(560, 560), (2480, 380), (2830, 3560), (220, 3680)]
CAS = {'1-nette': dict(coins=DROIT), '2-biais-ombre': dict(coins=BIAIS, ombre=.6, flou=1.2, bruit=10), '3-bombee': dict(coins=DROIT, courbe=.035, flou=1),
       '4-tres-bombee': dict(coins=BIAIS, courbe=.06, flou=1.2, ombre=.55), '5-whatsapp': dict(coins=DROIT, large=1200, q=55, flou=1.6), '6-whatsapp-bombee': dict(coins=BIAIS, large=1500, q=60, courbe=.035, flou=1.4, ombre=.5),
       '7-floue': dict(coins=DROIT, flou=3.6, bruit=9), '8-bougee': dict(coins=DROIT, bouge=9, flou=1.2), '9-sombre': dict(coins=BIAIS, ombre=.8, bruit=22, flou=1.4, courbe=.02)}
vrai = 'TEP-TDM AU 18F-FDG DU 09/11/2026\nINDICATION : bilan d\'un nodule pulmonaire découvert au scanner du 28/08/2026.\nTECHNIQUE : injection de 248 MBq de 18F-FDG, glycémie 0,94 g/L.\n' + LONG + '\n' + CONC
with sync_playwright() as w:
    b = w.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); g = b.new_page(viewport=dict(width=1654, height=2339))
    l = vrai.split('\n')
    for nom, (pol, pt) in {'arial': ('Arial,Liberation Sans', 9.5), 'times': ('Times New Roman,Liberation Serif', 10)}.items():
        g.set_content(page(f'<h1>{l[0]}</h1>', '\n'.join(l[1:]), pol, pt)); g.screenshot(path=f'{D}/page-{nom}.png')
    b.close()
json.dump(vrai, open(D + '/vrai.json', 'w'))
for nom in ('arial', 'times'):
    p = cv2.imread(f'{D}/page-{nom}.png')
    for c, a in CAS.items(): photo(p, f'{D}/{c}-{nom}.jpg', **a)
