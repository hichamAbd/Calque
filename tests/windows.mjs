// Sur Windows, après installation : ouvre Calque pour de vrai (fenêtre Edge), lit une photo, installe l'IA et lui fait expliquer un passage.
import { spawn } from 'node:child_process'; import { readFileSync, existsSync, rmSync } from 'node:fs'; import { join } from 'node:path';
import { demandePassage, demander } from '../ui/engine/ia.js';
const L = process.env.LOCALAPPDATA, D = join(L, 'Calque'), X = join(L, 'Programs', 'Calque', 'Calque.exe'), dort = ms => new Promise(r => setTimeout(r, ms));
const verifier = (c, m) => { console.log((c ? 'ok   ' : 'RATE ') + m); if (!c) process.exitCode = 1; };
const { execSync } = await import('node:child_process'); const liste = n => { try { return execSync(`tasklist /FI "IMAGENAME eq ${n}"`).toString().toLowerCase().includes(n.toLowerCase()); } catch { return false; } };
for (let i = 0; i < 40 && !liste('Calque.exe'); i++) await dort(500);
verifier(liste('Calque.exe'), "l'installeur ouvre Calque");
spawn(X, [], { stdio: 'ignore', detached: true }).unref(); // un deuxième clic ne doit pas ouvrir un deuxième Calque
for (let i = 0; i < 60 && !existsSync(join(D, 'instance.json')); i++) await dort(500);
const { Port, Cle } = JSON.parse(readFileSync(join(D, 'instance.json'), 'utf8')), U = `http://127.0.0.1:${Port}`;
const f = async (c, corps, m) => { const r = await fetch(U + '/api/' + c, { method: m || (corps === undefined ? 'GET' : 'POST'), headers: { cookie: 'calque=' + Cle }, body: corps === undefined ? undefined : corps instanceof Uint8Array ? corps : JSON.stringify(corps) }); const j = await r.json(); if (!r.ok) throw new Error(c + ' : ' + j.erreur); return j; };
await dort(9000); const e0 = await f('etat'); console.log(JSON.stringify(e0));
verifier(e0.ia.ram > 1e9 && e0.ia.disque > 1e9, 'mémoire et disque lus');
await f('creer', { Mdp: 'motdepasse1' }); await f('donnees', { v: 1, essai: 'é' }, 'PUT'); await f('fermer', {}); await f('ouvrir', { Mdp: 'motdepasse1' }); verifier((await f('donnees')).essai === 'é', 'coffre');
const { chromium } = await import('playwright-core'), nav = await chromium.launch({ channel: 'msedge' }), pg = await nav.newPage();
await pg.goto(`${U}/?cle=${Cle}`); await pg.waitForSelector('main'); await pg.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'essai'; document.body.append(i); });
await pg.setInputFiles('#essai', new URL('photo.jpg', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')); const t1 = Date.now();
const lu = await pg.evaluate(async () => { const L = await import('/lecture.js'), R = await import('/redressement.js'); const [q] = await L.ouvrirFichier(document.querySelector('#essai').files[0], () => {}); const d = R.detectDocument(q.aRedresser); const r = await L.lireImage(q.aRedresser, { coins: d.quad, tour: 0 }); return { t: r.texte, conf: r.conf, coeurs: self.crossOriginIsolated }; });
verifier(/6,8 contre 4,9/.test(lu.t) && /pluridisciplinaire/.test(lu.t), `photo bombée lue en ${Math.round((Date.now() - t1) / 1000)} s, confiance ${Math.round(lu.conf)}, plusieurs cœurs : ${lu.coeurs}`); await nav.close();
const m = await f('maj/verifier', {}); verifier(m.version >= 1 && m.nouvelle === (m.version > e0.version), 'mise à jour : ' + JSON.stringify(m));
if (process.env.AVEC_IA) {
  await f('ia/installer', {}); let e; do { await dort(4000); e = (await f('etat')).ia; if (e.erreur) throw new Error(e.erreur); } while (!e.installee); verifier(true, 'IA téléchargée et vérifiée');
  const s = "Régression de l'adénopathie sus-claviculaire gauche, mesurant 9 mm contre 22 mm, SUVmax à 2,1 contre 11,4.", t = Date.now();
  const r = await demander(q => f('ia', q).then(x => x.texte), demandePassage(s), s); verifier(r.ok, `IA en ${Math.round((Date.now() - t) / 1000)} s : ${JSON.stringify(r)}`);
}
// Fermer la fenêtre doit fermer Calque et l'IA
verifier(liste('msedge.exe'), 'fenêtre Edge ouverte'); verifier(execSync('tasklist /FI "IMAGENAME eq Calque.exe" /NH').toString().trim().split('\n').length === 1, 'un seul Calque ouvert');
try { execSync('taskkill /IM msedge.exe /F'); } catch {} for (let i = 0; i < 40 && liste('Calque.exe'); i++) await dort(500);
verifier(!liste('Calque.exe'), 'Calque se ferme avec sa fenêtre'); verifier(!liste('llama-server.exe'), 'IA arrêtée');
try { console.log(readFileSync(join(D, 'journal.txt'), 'utf8')); } catch {}
