# Compare la lecture sur les photos difficiles : python3 tests/comparer_ocr.py PHOTOS EXTRAS [filtre] [cote]
import difflib, glob, json, os, re, shutil, subprocess, sys, time
from playwright.sync_api import sync_playwright
P, X = sys.argv[1:3]; F = sys.argv[3] if len(sys.argv) > 3 else ''; COTE = int(sys.argv[4]) if len(sys.argv) > 4 else 1920
vrai = json.load(open(P + '/vrai.json')); D = '/tmp/calque-comp'; shutil.rmtree(D, ignore_errors=True)
net = lambda s: ' '.join(re.sub(r"[’‘]", "'", s).split())
nombres = lambda s: re.findall(r'\d+(?:[.,/]\d+)*', s)
p = subprocess.Popen(['/tmp/calque', '-sans-fenetre'], env={**os.environ, 'CALQUE_DONNEES': D, 'CALQUE_EXTRAS': X, 'NO_PROXY': '127.0.0.1'}, stdout=subprocess.PIPE, text=True); url = p.stdout.readline().strip()
w = sync_playwright().start(); b = w.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--proxy-server=http://127.0.0.1:9'])
g = b.new_page(); g.set_default_timeout(300000); g.on('console', lambda m: print('  !', m.text[:300]) if m.type in ('error', 'warning') else None); tot = []
try:
    g.goto(url); g.fill('#a', 'motdepasse1'); g.fill('#b', 'motdepasse1'); g.click('text=Continuer'); g.wait_for_selector('.vide')
    g.evaluate("() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'essai'; document.body.append(i); }")
    for f in sorted(glob.glob(f'{P}/*{F}*.jpg')):
        g.set_input_files('#essai', f); t0 = time.time()
        r = g.evaluate("""async () => { const L = await import('/lecture.js'), R = await import('/redressement.js'); const [q] = await L.ouvrirFichier(document.querySelector('#essai').files[0], () => {}), c = q.aRedresser;
          const k = Math.min(1, 1500 / Math.max(c.width, c.height)), v = document.createElement('canvas'); v.width = c.width * k; v.height = c.height * k; v.getContext('2d').drawImage(c, 0, 0, v.width, v.height);
          let d = null; try { d = R.detectDocument(v); } catch {} const cadre = d ? { coins: d.quad.map(([x, y]) => [x / k, y / k]), plis: d.folds && { axis: d.folds.axis, lines: d.folds.lines.map(l => l.map(([x, y]) => [x / k, y / k])) }, tour: 0 } : null;
          const r = await L.lireImage(c, cadre); return { t: r.texte, conf: r.conf, bords: !!d, a: r.apercu }; }""")
        n = os.path.basename(f)[:-4]; lu = r['t']; i = lu.find('INDICATION'); lu2 = net(lu[max(0, i):]); v2 = net(vrai[vrai.find('INDICATION'):])
        s = difflib.SequenceMatcher(None, v2, lu2, autojunk=False); juste = sum(m.size for m in s.get_matching_blocks()) / len(v2)
        A, B2 = nombres(v2), nombres(lu2); sm = difflib.SequenceMatcher(None, A, B2, autojunk=False); nb = sum(m.size for m in sm.get_matching_blocks())
        tot.append((juste, nb / len(A))); print(f"{n:26} lettres {juste:6.1%}  nombres {nb}/{len(A)}  conf {r['conf']:.0f}  bords {'oui' if r['bords'] else 'NON'}  {time.time() - t0:.0f} s", flush=True)
        open(f'{D}/{n}.txt', 'w').write(lu); import base64; open(f'{D}/{n}.jpg', 'wb').write(base64.b64decode(r['a'].split(',')[1]))
    print(f"MOYENNE lettres {sum(x for x, _ in tot) / len(tot):.1%} nombres {sum(y for _, y in tot) / len(tot):.1%}")
finally:
    p.kill(); b.close(); w.stop()
