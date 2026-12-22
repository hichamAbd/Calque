// Petits outils d'affichage. Tout texte passe par des nœuds texte, jamais par du HTML.
export function h(tag, att, ...enf) {
  const [nom, ...cl] = tag.split('.'); const e = document.createElement(nom || 'div'); if (cl.length) e.className = cl.join(' ');
  if (att && (typeof att !== 'object' || att instanceof Node || Array.isArray(att))) { enf.unshift(att); att = null; }
  for (const k in att || {}) { const v = att[k];
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'value') e.value = v; else if (k === 'checked' || k === 'disabled') e[k] = !!v; else e.setAttribute(k, v === true ? '' : v); }
  for (const x of enf.flat(3)) if (x !== null && x !== undefined && x !== false) e.append(x instanceof Node ? x : String(x));
  if (nom === 'select' && att && att.value) e.value = att.value;
  return e;
}
export const svg = (s) => { const t = document.createElement('template'); t.innerHTML = s; return t.content.firstElementChild; }; // seulement pour nos propres dessins
export const bouton = (t, f, c = '', att = {}) => h('button.b' + (c ? '.' + c.split(' ').join('.') : ''), { type: 'button', onclick: f, ...att }, t);

export async function api(chemin, corps, methode, signal) {
  let r;
  try { r = await fetch('/api/' + chemin, { method: methode || (corps === undefined ? 'GET' : 'POST'), body: corps === undefined ? undefined : corps instanceof Blob ? corps : JSON.stringify(corps), signal }); }
  catch (e) { if (e.name === 'AbortError') { e.arret = true; throw e; } throw new Error('Calque ne répond plus. Fermez la fenêtre, puis rouvrez-le.'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error((j && j.erreur) || 'Quelque chose n’a pas marché.'); e.code = r.status; throw e; }
  return j;
}
let mt;
export function annoncer(t, action, f, duree = 5000) {
  const z = document.getElementById('annonce'); clearTimeout(mt);
  const fin = () => z.replaceChildren();
  z.replaceChildren(h('div', h('span', t), action && bouton(action, () => { fin(); f(); })));
  mt = setTimeout(fin, action ? 10000 : duree);
}
export function confirmer(titre, texte, oui, danger) {
  return new Promise(ok => {
    const d = h('dialog', h('h2', titre), h('p', texte), h('.rang', bouton(oui, () => { d.close('oui'); }, danger ? 'x' : 'p'), bouton('Annuler', () => d.close('non'), 'nu')));
    d.addEventListener('close', () => { ok(d.returnValue === 'oui'); d.remove(); });
    document.body.append(d); d.showModal();
  });
}
export const taille = o => o >= 1e9 ? (o / 1e9).toFixed(1).replace('.', ',') + ' Go' : Math.round(o / 1e6) + ' Mo';
export const cle = s => { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33 ^ c) >>> 0; b = (b * 31 + c) >>> 0; } return a.toString(36) + b.toString(36); };
export const pluriel = (n, un, des) => `${n} ${n > 1 ? des || un + 's' : un}`;
