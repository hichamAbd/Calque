# Essai complet de l'écran : python3 tests/ecran.py (après go build -o /tmp/calque .)
import difflib, hashlib, http.server, json, os, random, shutil, subprocess, sys, threading
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from playwright.sync_api import sync_playwright
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S, D = '/tmp/cap', '/tmp/calque-donnees'
EXTRAS = '/tmp/extras-essai'  # la fausse IA et le vrai lecteur (LECTURE = dossier de ses fichiers)
shutil.rmtree(EXTRAS, ignore_errors=True); shutil.copytree(R + '/tests/faux', EXTRAS); os.symlink(os.environ.get('LECTURE', '/tmp/ocr/v6s/lecture'), EXTRAS + '/lecture')
for d in (S, D):
    shutil.rmtree(d, ignore_errors=True)
os.makedirs(S)
blob, vus, errs = os.urandom(6_000_000), [], []


class H(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass

    def do_GET(s):
        r = s.headers.get('Range'); vus.append(r); a = int(r[6:-1]) if r else 0
        s.send_response(206 if r else 200); s.send_header('Content-Length', str(len(blob) - a)); s.end_headers()
        s.wfile.write(blob[a:3_000_000 if not r else len(blob)])  # la première connexion est coupée en route


def ok(c, m):
    print(('ok   ' if c else 'RATE ') + m)
    if not c: errs.append(m)


def attendre(g, js, n=300):
    for _ in range(n):
        if g.evaluate(js): return
        g.wait_for_timeout(200)
    raise Exception('attente : ' + js)


def photo(page_png, sortie, coins, W=3000, Hh=4000, flou=1.1):
    """Une feuille photographiée de travers sur une table, avec une ombre."""
    p = Image.open(page_png).convert('RGB'); w, h = p.size
    # coefficients de la perspective inverse
    import itertools
    A = []; B = []
    for (x, y), (u, v) in zip(coins, [(0, 0), (w, 0), (w, h), (0, h)]):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; B += [u, v]
    n = 8; M = [A[i] + [B[i]] for i in range(n)]
    for i in range(n):
        k = max(range(i, n), key=lambda q: abs(M[q][i])); M[i], M[k] = M[k], M[i]; d = M[i][i]; M[i] = [z / d for z in M[i]]
        for q in range(n):
            if q != i: f = M[q][i]; M[q] = [a - f * b for a, b in zip(M[q], M[i])]
    co = [M[i][8] for i in range(n)]
    table = Image.new('RGB', (W, Hh), (96, 70, 50)); dr = ImageDraw.Draw(table); rnd = random.Random(4)
    for y in range(0, Hh, 9): c = rnd.randint(-13, 13); dr.line([(0, y), (W, y + rnd.randint(-40, 40))], fill=(96 + c, 70 + c, 50 + c), width=8)
    feuille = p.transform((W, Hh), Image.PERSPECTIVE, co, Image.BICUBIC); masque = Image.new('L', p.size, 255).transform((W, Hh), Image.PERSPECTIVE, co, Image.BICUBIC)
    table.paste(feuille, (0, 0), masque)
    ombre = Image.new('L', (60, 80)); ombre.putdata([int(255 * (.55 + .45 * min(1, (x / 60 * .8 + y / 80 * .5)))) for y in range(80) for x in range(60)])
    o = ombre.resize((W, Hh), Image.BICUBIC); table = ImageChops.multiply(table, Image.merge('RGB', (o, o.point(lambda v: int(v * .97)), o.point(lambda v: int(v * .86)))))
    bruit = Image.effect_noise((W, Hh), 14).convert('L'); table = Image.blend(table.filter(ImageFilter.GaussianBlur(flou)), Image.merge('RGB', (bruit,) * 3), .06)
    table.save(sortie, quality=84)


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
mod = dict(Nom='MedGemma 2 (essai)', Fichier='m.gguf', URL=f'http://127.0.0.1:{srv.server_port}/m', Sha256=hashlib.sha256(blob).hexdigest(), Taille=len(blob), Source='essai', Conditions='essai')
p = subprocess.Popen(['/tmp/calque', '-sans-fenetre'], env={**os.environ, 'CALQUE_DONNEES': D, 'CALQUE_EXTRAS': EXTRAS, 'CALQUE_MODELE': json.dumps(mod), 'NO_PROXY': '127.0.0.1'}, stdout=subprocess.PIPE, text=True)
url = p.stdout.readline().strip(); w = sync_playwright().start()
b = w.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--proxy-server=http://127.0.0.1:9'])
g = b.new_context(viewport=dict(width=1240, height=860)).new_page(); g.set_default_timeout(12000)
g.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and '401' not in m.text else None)
g.on('pageerror', lambda e: errs.append('page: ' + str(e)))
dehors = []; g.on('request', lambda r: dehors.append(r.url) if not r.url.startswith(('http://127.0.0.1', 'data:', 'blob:')) else None)
cap = lambda n, full=False: (g.wait_for_timeout(150), g.screenshot(path=f'{S}/{n}.png', full_page=full))
txt = lambda s='main': g.locator(s).first.inner_text()
try:
    g.goto(url); g.fill('#a', 'court'); g.fill('#b', 'court'); g.click('text=Continuer'); ok(g.locator('.err').inner_text() != '', 'mot de passe court refusé')
    g.fill('#a', 'motdepasse1'); g.fill('#b', 'motdepasse1'); g.click('text=Continuer'); g.wait_for_selector('.vide'); cap('01-vide')
    # L'exemple
    g.click('text=Voir un exemple'); g.wait_for_selector('.scene-corps'); cap('02-dernier', True)
    ok(g.locator('.arret').count() == 3 and g.locator('.pt').count() >= 5, 'frise et corps affichés'); ok('À confirmer' not in txt(), 'plus de questions à confirmer')
    g.locator('.arret').nth(0).click(); ok('Ce que le radiologue a vu' in txt(), 'premier examen : ce qui a été vu'); cap('03-premier', True)
    g.locator('.arret').nth(1).click(); t = txt(); ok('a diminué' in t and '22 → 9 mm' in t and 'est nouveau' in t, 'deuxième examen : ce qui a changé'); cap('04-milieu', True)
    g.locator('.fait', has_text='clavicule').click(); ok('Ce qu’écrit le radiologue' in txt() and g.locator('.courbe').count() == 1, 'un élément de près'); cap('05-detail', True)
    n = g.locator('.pt').count(); g.click('text=Ce n’est pas la même chose'); ok(g.locator('.pt').count() >= n, 'éléments séparés'); g.click('text=Annuler'); ok('22 → 9 mm' in txt() or '72 → 41 mm' in txt(), 'séparation annulée')
    g.click('text=Lire le texte du radiologue'); g.locator('mark', has_text='sus-claviculaire').first.click(); cap('06-texte'); ok('Adénopathie' in txt('.volet'), 'mot expliqué dans le texte')
    g.click('text=Quitter l’exemple'); ok(g.locator('.vide').count() == 1, 'exemple quitté sans rien garder')
    # Installer l'IA, avec une coupure en route
    g.click('.haut >> text=Réglages'); g.click('text=Télécharger l’IA'); g.wait_for_selector('text=est installée sur ce PC', timeout=40000); ok(len(vus) >= 2 and vus[-1] == 'bytes=3000000-', 'téléchargement repris après coupure')
    # Un PDF avec du texte
    q = b.new_context().new_page(); t1, t2 = (open(f'{R}/ui/exemple/{n}.txt').read() for n in ('a1', 'a2'))
    q.set_content('<pre style="font:13px Arial;white-space:pre-wrap">' + t1 + '</pre>'); q.pdf(path='/tmp/a1.pdf')
    g.click('.haut >> text=Examens'); g.click('main >> text=Ajouter un compte rendu'); g.set_input_files('input[type=file]', '/tmp/a1.pdf'); g.wait_for_selector('textarea')
    ok(g.input_value('input[type=date]') == '2026-06-03' and g.input_value('select') == 'TEP', 'PDF : date et type trouvés'); ok('SUVmax 11,4' in g.input_value('textarea'), 'PDF : texte lu')
    g.click('text=Enregistrer'); g.wait_for_selector('.scene-corps')
    # Une photo de travers, avec une ombre
    q.set_viewport_size(dict(width=1240, height=1754)); q.set_content('<body style="margin:0;background:#fff"><pre style="padding:120px 110px;font:21px/1.55 Times New Roman;white-space:pre-wrap">' + t2 + '</pre>'); q.screenshot(path='/tmp/a2.png')
    vrais = [(520, 610), (2440, 420), (2790, 3420), (260, 3560)]; photo('/tmp/a2.png', '/tmp/a2.jpg', vrais); photo('/tmp/a2.png', '/tmp/a2b.jpg', [(2790, 3420), (260, 3560), (520, 610), (2440, 420)])
    g.locator('.arret.plus').click(); g.set_input_files('input[type=file]', '/tmp/a2.jpg'); g.wait_for_selector('.scene'); g.wait_for_timeout(400); cap('07-coins')
    ok('a trouvé les bords' in txt(), 'bords de la feuille trouvés')
    ok(g.locator('text=Voir le résultat').bounding_box()['y'] < 820, 'bouton visible sans défiler'); bx = g.locator('.scene canvas').first.bounding_box(); s = min((bx['width'] - 44) / 3000, (bx['height'] - 44) / 4000); ox, oy = bx['x'] + (bx['width'] - 3000 * s) / 2, bx['y'] + (bx['height'] - 4000 * s) / 2
    g.mouse.move(ox + 520 * s, oy + 610 * s); g.mouse.down(); g.mouse.move(ox + 700 * s, oy + 800 * s, steps=4); cap('08-loupe'); ok(g.locator('.loupe').is_visible(), 'loupe pendant le déplacement'); g.mouse.up(); g.click('text=Remettre les bords trouvés')
    g.click('text=Voir le résultat'); g.wait_for_selector('.plat'); cap('08b-plat'); ok(g.locator('text=C’est bon, lire la page').bounding_box()['y'] < 820, 'résultat montré avant la lecture')
    g.click('.plat'); cap('08c-pres'); g.click('text=Voir toute la page'); av = g.evaluate("document.querySelector('.plat canvas').width"); g.click('text=Tourner'); ok(g.evaluate("document.querySelector('.plat canvas').width") > av, 'résultat tourné'); [g.click('text=Tourner') for _ in range(3)]
    g.click('text=Replacer les coins'); g.wait_for_selector('.scene'); g.wait_for_timeout(300); cap('08d-retour'); g.click('text=Voir le résultat'); g.click('text=C’est bon, lire la page'); g.wait_for_selector('.chiffres', timeout=240000); lu = g.input_value('textarea'); open(S + '/ocr.txt', 'w').write(lu); cap('09-verifier', True)
    sim = difflib.SequenceMatcher(None, ' '.join(t2.split()), ' '.join(lu.split()), autojunk=False).ratio(); ok(sim > .97, f'photo de travers : {sim:.1%} du texte juste'); ok(g.input_value('input[type=date]') == '2026-09-15', 'photo : date trouvée')
    g.click('text=Enregistrer'); ok('Vérifiez' in g.locator('.pied .err').inner_text(), 'photo : vérification obligatoire'); g.click('text=J’ai vérifié ces chiffres'); g.click('text=Enregistrer'); g.wait_for_selector('.scene-corps')
    ok('22 → 9 mm' in txt(), 'comparaison PDF puis photo')
    attendre(g, "!document.querySelector('#etatia').innerText.includes('écrit')"); g.wait_for_timeout(300); ok('plus simple' in txt('.histoire'), 'histoire racontée par l’IA'); cap('10-ia', True)
    g.locator('.fait', has_text='vertèbre L3').click(); ok('99' not in txt(), 'réponse dangereuse de l’IA bloquée')
    g.click('text=Retour à l’examen'); g.click('text=Supprimer'); g.click('text=Annuler'); ok(g.locator('.arret').count() == 3, 'suppression annulée')
    g.click('.haut >> text=Questions'); g.click('text=Proposer des questions'); g.click('text=Demander d’autres idées'); g.wait_for_timeout(1500); cap('11-questions')
    # Une photo à l'envers
    g.click('.haut >> text=Examens'); g.locator('.arret.plus').click(); g.set_input_files('input[type=file]', '/tmp/a2b.jpg'); g.wait_for_selector('.scene'); g.click('text=Voir le résultat'); g.click('text=C’est bon, lire la page'); g.wait_for_selector('.chiffres', timeout=300000)
    lu = g.input_value('textarea'); sim = difflib.SequenceMatcher(None, ' '.join(t2.split()), ' '.join(lu.split()), autojunk=False).ratio(); ok(sim > .97, f'photo à l’envers : {sim:.1%} du texte juste'); g.click('.pied >> text=Annuler')
    # Plusieurs fichiers d'un coup : deux PDF, une photo, un PDF déjà ajouté, un fichier illisible
    B1 = 'IRM HÉPATIQUE du 10/02/2026\nINDICATION : bilan.\nRÉSULTATS :\nLésion du segment VI du foie de 18 mm.\nCONCLUSION : Lésion du segment VI de 18 mm.'; B3 = 'Centre fictif\nCher confrère, voici le résultat. Nodule thyroïdien droit de 9 mm, EU-TIRADS 3.\nCONCLUSION : nodule à surveiller.'
    q.set_viewport_size(dict(width=1240, height=1754))
    for n, t in (('b1', B1), ('b3', B3)): q.set_content('<pre style="font:13px Arial;white-space:pre-wrap">' + t + '</pre>'); q.pdf(path=f'/tmp/{n}.pdf')
    q.set_content('<body style="margin:0;background:#fff"><pre style="padding:120px 110px;font:21px/1.55 Times New Roman;white-space:pre-wrap">' + open(R + '/ui/exemple/a3.txt').read() + '</pre>'); q.screenshot(path='/tmp/b2.png'); photo('/tmp/b2.png', '/tmp/b2.jpg', vrais); open('/tmp/b4.pdf', 'w').write('abîmé')
    av = g.locator('.arret').count(); g.locator('.arret.plus').click(); g.set_input_files('input[type=file]', ['/tmp/b3.pdf', '/tmp/b2.jpg', '/tmp/b1.pdf', '/tmp/a1.pdf', '/tmp/b4.pdf']); g.wait_for_selector('.scene'); g.click('text=Voir le résultat'); g.click('text=C’est bon, lire la page'); g.wait_for_selector('.lots', timeout=240000); cap('12-lot', True)
    dates = g.locator('.lot input[type=date]'); ds = [dates.nth(i).input_value() for i in range(dates.count())]; ok(sorted(ds) == ['', '2026-02-10', '2026-06-03', '2026-12-02'], 'lot : dates trouvées ' + str(ds)); t = txt(); ok('Déjà sur la frise' in t and 'Date non trouvée' in t and 'b4.pdf' in t, 'lot : double, date manquante et fichier illisible signalés')
    g.click('.haut >> text=Réglages'); ok(g.locator('dialog').count() == 1, 'lot : prévient avant de quitter'); g.click('dialog >> text=Annuler')
    g.click('text=Vérifier les chiffres'); g.wait_for_selector('.chiffres'); ok(g.locator('.chiffres').count() == 1, 'lot : photo à vérifier'); g.click('text=J’ai vérifié ces chiffres'); g.click('text=C’est vérifié'); g.wait_for_selector('.lots')
    g.click('text=Ajouter les 3 à la frise'); ok('Il manque une date' in txt(), 'lot : date obligatoire'); g.locator('.lot input[type=date]').nth(ds.index('')).fill('2026-04-20'); g.locator('.lot input[type=date]').nth(ds.index('')).blur(); cap('13-lot-pret', True); g.click('text=Ajouter les 3 à la frise'); g.wait_for_selector('.scene-corps'); g.wait_for_timeout(300)
    ar = [x.split('\n')[0] for x in g.locator('.arret:not(.plus)').all_inner_texts()]; ok(ar == ['10/02/2026', '20/04/2026', '03/06/2026', '15/09/2026', '02/12/2026'], 'lot : rangé par date sur la frise ' + str(ar)); cap('14-frise', True)
    # Deux photos de comptes rendus différents, puis joindre, séparer, recadrer
    for n, m, j in (('c1', '/03/2026', 'mars'), ('c2', '/08/2026', 'août')):
        q.set_content('<body style="margin:0;background:#fff"><pre style="padding:120px 110px;font:21px/1.55 Times New Roman;white-space:pre-wrap">' + t2.replace('15 septembre 2026', f'11 {j} 2026') + '</pre>'); q.screenshot(path=f'/tmp/{n}.png'); photo(f'/tmp/{n}.png', f'/tmp/{n}.jpg', vrais)
    g.locator('.arret.plus').click(); g.set_input_files('input[type=file]', ['/tmp/c2.jpg', '/tmp/c1.jpg'])
    for i in (1, 2): g.wait_for_selector(f'text=photo {i} sur 2'); g.wait_for_selector('.scene'); g.click('text=Voir le résultat'); g.click('text=C’est bon, lire la page')
    g.wait_for_selector('.lots', timeout=300000); ok(g.locator('.lot').count() == 2, 'deux photos, deux comptes rendus'); g.click('text=Joindre au précédent'); ok(g.locator('.lot').count() == 1 and g.locator('.vignettes img').count() == 2, 'joindre'); g.click('.couper'); ok(g.locator('.lot').count() == 2, 'séparer')
    g.locator('.lot button:text-is("Vérifier")').first.click(); g.wait_for_selector('.chiffres'); ok(g.locator('.chiffre img').count() > 3, 'extraits gardés'); g.click('text=Recadrer'); g.wait_for_selector('.scene'); g.click('text=Voir le résultat'); g.click('text=C’est bon, lire la page'); g.wait_for_selector('.chiffres', timeout=240000); ok('C’est vérifié' in txt(), 'recadrer dans un lot'); g.click('text=J’ai vérifié ces chiffres'); g.click('text=C’est vérifié'); g.wait_for_selector('text=Vérification >> nth=0'); g.wait_for_selector('.chiffres'); ok(g.input_value('input[type=date]') == '2026-08-11', 'photo suivante proposée'); g.click('text=Retour à la liste'); g.click('.piedlot >> text=Annuler'); g.click('dialog button:text-is("Abandonner")'); g.wait_for_selector('.scene-corps')
    g.click('.haut >> text=Verrouiller'); g.wait_for_selector('text=Mot de passe oublié'); g.fill('#a', 'faux mot'); g.click('button:text-is("Ouvrir")'); attendre(g, "document.querySelector('.err').innerText"); g.fill('#a', 'motdepasse1'); g.click('button:text-is("Ouvrir")'); g.wait_for_selector('.scene-corps'); ok(True, 'verrouillage et réouverture')
    brut = open(D + '/calque.coffre').read(); ok('lymphome' not in brut and 'médiast' not in brut, 'fichier illisible sans mot de passe')
    ok(b.new_context().new_page().goto(url.split('?')[0]).status == 403, 'sans clé, accès refusé')
    k = b.new_context(viewport=dict(width=1240, height=860), color_scheme='dark').new_page(); k.goto(url); k.wait_for_selector('.scene-corps'); k.wait_for_timeout(300); k.screenshot(path=S + '/20-sombre.png')
    k.set_viewport_size(dict(width=560, height=860)); k.wait_for_timeout(200); k.screenshot(path=S + '/21-etroit.png'); ok(k.evaluate('document.documentElement.scrollWidth') <= 560, 'fenêtre étroite sans débordement')
    ok(not dehors, 'aucune demande vers internet ' + str(dehors[:3]))
except Exception as e:
    g.screenshot(path=S + '/99-erreur.png'); errs.append(repr(e)[:700])
finally:
    p.kill(); b.close(); w.stop()
print('\n'.join(errs) or 'TOUT EST BON'); sys.exit(bool(errs))
