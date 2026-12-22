# Essai complet de l'écran : python3 tests/ecran.py (après go build -o /tmp/calque .)
import os, subprocess, json, shutil, hashlib, http.server, threading, time, sys
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); S=os.environ.get('CAPTURES','/tmp/cap'); D='/tmp/calque-donnees'
shutil.rmtree(D,ignore_errors=True); shutil.rmtree(S,ignore_errors=True); os.makedirs(S)
blob=os.urandom(6_000_000); vus=[]
class H(http.server.BaseHTTPRequestHandler):
    def log_message(s,*a): pass
    def do_GET(s):
        r=s.headers.get('Range'); vus.append(r); a=int(r[6:-1]) if r else 0
        s.send_response(206 if r else 200); s.send_header('Content-Length',str(len(blob)-a)); s.end_headers()
        fin=3_000_000 if not r else len(blob)          # la première connexion est coupée en route
        s.wfile.write(blob[a:fin])
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),H); threading.Thread(target=srv.serve_forever,daemon=True).start()
mod=dict(Nom='MedGemma 2 (essai)',Fichier='m.gguf',URL=f'http://127.0.0.1:{srv.server_port}/m',Sha256=hashlib.sha256(blob).hexdigest(),Taille=len(blob),Source='essai',Conditions='essai')
p=subprocess.Popen(['/tmp/calque','-sans-fenetre'],env={**os.environ,'CALQUE_DONNEES':D,'CALQUE_EXTRAS':R+'/tests/faux','CALQUE_MODELE':json.dumps(mod),'NO_PROXY':'127.0.0.1'},stdout=subprocess.PIPE,text=True)
url=p.stdout.readline().strip(); errs=[]
def attendre(g,js):
    for _ in range(300):
        if g.evaluate(js): return
        g.wait_for_timeout(200)
    raise Exception('attente: '+js)
def ok(c,m): print(('ok  ' if c else 'RATÉ ')+m); errs.append(m) if not c else None
try:
  w=sync_playwright().start()
  if 1:
    b=w.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--proxy-server=http://127.0.0.1:9'])
    c=b.new_context(viewport=dict(width=1240,height=860)); g=c.new_page(); g.set_default_timeout(9000)
    g.on('console',lambda m: errs.append('console: '+m.text) if m.type=='error' and '401' not in m.text else None); g.on('pageerror',lambda e: errs.append('page: '+str(e)))
    dehors=[]; g.on('request',lambda r: dehors.append(r.url) if not r.url.startswith(('http://127.0.0.1','data:','blob:')) else None)
    cap=lambda n,full=False:(g.wait_for_timeout(120),g.screenshot(path=f'{S}/{n}.png',full_page=full))
    g.goto(url); g.fill('#a','court'); g.fill('#b','court'); g.click('text=Continuer'); ok(g.locator('.err').inner_text()!='','mot de passe court refusé')
    cap('01-creer'); g.fill('#a','motdepasse1'); g.fill('#b','motdepasse1'); g.click('text=Continuer'); g.wait_for_selector('.vide'); cap('02-vide')
    g.click('text=Voir un exemple'); g.wait_for_selector('.piste'); cap('03-evolution')
    g.locator('.piste button').first.click(); cap('04-ouvert')
    g.evaluate("document.querySelector('main').scrollTo(0,900)"); cap('05-suite')
    g.evaluate("document.querySelector('main').scrollTo(0,0)")
    n=g.locator('.question').count(); g.click('text=Oui, ce n’est plus là'); ok(g.locator('.question').count()==n-1,'réponse à confirmer prise en compte')
    g.click('nav >> text=Comptes rendus'); g.locator('.ligne').nth(1).click(); g.wait_for_selector('.volet'); g.locator('mark',has_text='sus-claviculaire').first.click(); cap('06-rapport')
    g.click('text=Quitter l’exemple'); ok(g.locator('.vide').count()==1,'exemple quitté sans rien garder')
    # Installer l'IA, avec une coupure en route
    g.click('nav >> text=Réglages'); cap('07-reglages'); g.click('text=Télécharger l’IA'); g.wait_for_selector('text=est installée sur ce PC',timeout=40000); ok(len(vus)>=2 and vus[-1]=='bytes=3000000-','téléchargement repris après coupure : '+str(vus))
    # Vrai PDF avec texte, fabriqué par Chrome
    t=open(R+'/ui/exemple/a1.txt').read(); q=b.new_context().new_page(); q.set_content('<pre style="font:13px Arial;white-space:pre-wrap">'+t+'</pre>'); q.pdf(path='/tmp/a1.pdf')
    t2=open(R+'/ui/exemple/a2.txt').read(); q.set_viewport_size(dict(width=1500,height=1500)); q.set_content('<body style="background:#777"><pre style="background:linear-gradient(100deg,#fff,#b9b4a8);padding:60px;font:24px/1.5 Times New Roman;white-space:pre-wrap;transform:rotate(.6deg)">'+t2+'</pre>'); q.screenshot(path='/tmp/a2.jpg',type='jpeg',quality=72,full_page=True)
    g.click('nav >> text=Ajouter un compte rendu'); cap('08-ajout'); g.set_input_files('input[type=file]','/tmp/a1.pdf'); g.wait_for_selector('textarea'); 
    ok(g.input_value('input[type=date]')=='2026-06-03' and g.input_value('select')=='TEP','PDF : date et type trouvés'); ok('SUVmax 11,4' in g.input_value('textarea'),'PDF : texte lu'); cap('09-pdf')
    g.click('text=Enregistrer'); g.wait_for_selector('.piste')
    g.click('nav >> text=Ajouter un compte rendu'); g.set_input_files('input[type=file]','/tmp/a2.jpg'); g.wait_for_selector('.chiffres',timeout=90000); cap('10-photo'); lu=g.input_value('textarea'); open(S+'/ocr.txt','w').write(lu)
    ok(g.input_value('input[type=date]')=='2026-09-15','photo : date trouvée')
    g.click('text=Enregistrer'); ok('Vérifiez' in g.locator('.pied .err').inner_text(),'photo : vérification obligatoire'); g.click('text=J’ai vérifié ces chiffres'); g.click('text=Enregistrer'); g.wait_for_selector('.tete'); g.wait_for_timeout(500); cap('11-deux')
    ok('22 mm → 9 mm' in g.locator('main').inner_text(),'comparaison PDF puis photo')
    attendre(g,"!document.querySelector('#etatia').innerText.includes('explique')")
    g.click('nav >> text=Comptes rendus'); g.locator('.ligne').nth(0).click(); cap('12-ia'); ok('plus simple' in g.locator('.volet').inner_text(),'explication IA affichée')
    g.locator('mark',has_text='L3').first.click(); g.wait_for_timeout(300); ok('99' not in g.locator('.volet').inner_text() and 'pas donné' in g.locator('.volet').inner_text(),'réponse dangereuse de l’IA bloquée'); cap('13-bloque')
    g.click('text=Supprimer'); g.click('text=Annuler'); ok(g.locator('.ligne').count()==2,'suppression annulée')
    g.click('nav >> text=Questions'); g.click('text=Proposer des questions'); g.click('text=Demander d’autres idées'); g.wait_for_timeout(1500); cap('14-questions')
    g.click('nav >> text=Verrouiller'); g.wait_for_selector('text=Mot de passe oublié'); g.fill('#a','faux mot'); g.click('button:text-is("Ouvrir")'); attendre(g,"document.querySelector('.err').innerText"); g.fill('#a','motdepasse1'); g.click('button:text-is("Ouvrir")'); g.wait_for_selector('.piste'); ok(True,'verrouillage et réouverture')
    brut=open(D+'/calque.coffre').read(); ok('lymphome' not in brut and 'médiast' not in brut,'fichier illisible sans mot de passe')
    sans=b.new_context().new_page(); r=sans.goto(url.split('?')[0]); ok(r.status==403,'sans clé, accès refusé')
    k=b.new_context(viewport=dict(width=1240,height=860),color_scheme='dark').new_page(); k.goto(url); k.wait_for_selector('.piste'); k.screenshot(path=S+'/20-sombre.png'); k.click('nav >> text=Comptes rendus'); k.locator('.ligne').first.click(); k.wait_for_selector('.volet'); k.screenshot(path=S+'/21-sombre.png')
    k.set_viewport_size(dict(width=600,height=860)); k.screenshot(path=S+'/22-etroit.png'); ok(k.evaluate('document.documentElement.scrollWidth')<=600,'fenêtre étroite sans débordement')
    ok(not dehors,'aucune demande vers internet '+str(dehors[:3])); b.close(); w.stop()
except Exception as e:
    try: g.screenshot(path=S+'/99-erreur.png')
    except Exception: pass
    errs.append(repr(e)[:600])
finally: p.kill()
print('\n'.join(errs) or 'TOUT EST BON'); sys.exit(bool(errs))
