// Placer les coins de la feuille sur la photo. Les bords sont cherchés tout seuls ;
// l'utilisateur corrige si besoin. Repris de l'éditeur de Pocket Scanner.
import { h, bouton } from './outils.js';
import { detectDocument, orderCorners, isConvex } from './redressement.js';

const borne = (v, a, b) => Math.min(b, Math.max(a, v));
const defaut = (w, k) => [[w * .06, k * .06], [w * .94, k * .06], [w * .94, k * .94], [w * .06, k * .94]];

// src : toile. Rend { coins, plis, tour } ou null si annulé.
export function placerCoins(zone, src, { titre, deja, signal }) {
  return new Promise(fini => {
    const W = src.width, H = src.height, kv = Math.min(1, 1500 / Math.max(W, H)), vue = document.createElement('canvas');
    vue.width = Math.round(W * kv); vue.height = Math.round(H * kv); vue.getContext('2d').drawImage(src, 0, 0, vue.width, vue.height);
    let auto = null, coins, plis = null, tour = deja?.tour || 0;
    const verSrc = ([x, y]) => [borne(x / kv, 0, W), borne(y / kv, 0, H)];
    const chercher = () => { try { const d = detectDocument(vue); auto = d && { coins: d.quad.map(verSrc), plis: null }; } catch (e) { console.warn(e); } };
    const remettre = () => { if (auto) { coins = auto.coins.map(p => [...p]); plis = auto.plis && { axis: auto.plis.axis, lines: auto.plis.lines.map(l => l.map(p => [...p])) }; } else { coins = defaut(W, H); plis = null; } };
    chercher(); if (deja?.coins) { coins = deja.coins.map(p => [...p]); } else remettre();

    const c = h('canvas', { tabindex: 0, role: 'application', 'aria-label': 'Photo avec quatre coins à placer. Flèches pour déplacer le coin choisi, Tabulation pour changer de coin.' }), x = c.getContext('2d');
    const loupe = h('canvas.loupe', { 'aria-hidden': 'true', hidden: true }), lx = loupe.getContext('2d');
    const err = h('p.err', { role: 'alert' }), scene = h('.scene', c, loupe);
    let g = null, tire = null, choisi = 0;
    const poignees = () => [...coins.map((p, i) => ({ p, met: v => coins[i] = v, coin: true })), ...(plis ? plis.lines.flatMap((l, j) => l.map((p, k) => ({ p, met: v => plis.lines[j][k] = v, coin: false }))) : [])];
    const ecran = ([a, b]) => { const r = tour % 4, [m, n] = r === 0 ? [a, b] : r === 1 ? [H - b, a] : r === 2 ? [W - a, H - b] : [b, W - a]; return [g.ox + m * g.s, g.oy + n * g.s]; };
    const photo = (sx, sy) => { const r = tour % 4, m = (sx - g.ox) / g.s, n = (sy - g.oy) / g.s; return r === 0 ? [m, n] : r === 1 ? [n, H - m] : r === 2 ? [W - m, H - n] : [W - n, m]; };
    const tourner = (q) => { const r = tour % 4; if (r === 1) { q.translate(H, 0); q.rotate(Math.PI / 2); } else if (r === 2) { q.translate(W, H); q.rotate(Math.PI); } else if (r === 3) { q.translate(0, W); q.rotate(-Math.PI / 2); } };
    const contour = () => { const [a, b, d, e] = coins; if (!plis) return coins; const l = plis.lines.map(z => z[0]), r = plis.lines.map(z => z[1]); return plis.axis === 'h' ? [a, b, ...r, d, e, ...l.reverse()] : [a, ...l, b, d, ...r.reverse(), e]; };
    const chemin = (q, p) => { q.moveTo(...p[0]); for (let i = 1; i < p.length; i++) q.lineTo(...p[i]); q.closePath(); };
    const couleur = () => getComputedStyle(document.documentElement).getPropertyValue('--vif').trim() || '#2f6fdc';

    function cadrer() {
      const r = scene.getBoundingClientRect(), dpr = devicePixelRatio || 1; if (!r.width) return;
      c.width = r.width * dpr; c.height = r.height * dpr; loupe.width = loupe.height = 170 * dpr;
      const rw = tour % 2 ? H : W, rh = tour % 2 ? W : H, s = Math.min((r.width - 44) / rw, (r.height - 44) / rh);
      g = { s, dpr, w: r.width, h: r.height, rw, rh, ox: (r.width - rw * s) / 2, oy: (r.height - rh * s) / 2 }; dessiner();
    }
    function dessiner() {
      x.setTransform(g.dpr, 0, 0, g.dpr, 0, 0); x.clearRect(0, 0, g.w, g.h); x.imageSmoothingQuality = 'high';
      x.save(); x.translate(g.ox, g.oy); x.scale(g.s, g.s); tourner(x); x.drawImage(vue, 0, 0, W, H); x.restore();
      const p = contour().map(ecran), v = couleur();
      x.beginPath(); x.rect(g.ox, g.oy, g.rw * g.s, g.rh * g.s); chemin(x, p); x.fillStyle = 'rgba(10,18,30,.55)'; x.fill('evenodd');
      if (plis) { x.save(); x.setLineDash([7, 6]); x.lineWidth = 1.6; x.strokeStyle = '#fff'; for (const l of plis.lines) { const [a, b] = l.map(ecran); x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.stroke(); } x.restore(); }
      x.beginPath(); chemin(x, p); x.lineJoin = 'round'; x.strokeStyle = 'rgba(0,0,0,.4)'; x.lineWidth = 5; x.stroke(); x.strokeStyle = v; x.lineWidth = 2.6; x.stroke();
      poignees().forEach((q, i) => { const [a, b] = ecran(q.p), actif = tire?.i === i || document.activeElement === c && choisi === i; x.beginPath(); x.arc(a, b, (q.coin ? 13 : 9) + (actif ? 4 : 0), 0, 7); x.fillStyle = 'rgba(255,255,255,.35)'; x.fill(); x.lineWidth = actif ? 4 : 3; x.strokeStyle = v; x.stroke(); x.beginPath(); x.arc(a, b, 2.6, 0, 7); x.fillStyle = v; x.fill(); });
      loupe.hidden = !tire; if (tire) grossir();
    }
    function grossir() {
      const [a, b] = poignees()[tire.i].p, [sx, sy] = ecran([a, b]), z = Math.max(g.s * 3, .7), L = 170;
      loupe.style.left = sx < 230 && sy < 230 ? 'auto' : '14px'; loupe.style.right = sx < 230 && sy < 230 ? '14px' : 'auto';
      lx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0); lx.fillStyle = '#000'; lx.fillRect(0, 0, L, L); lx.save(); lx.translate(L / 2, L / 2); lx.scale(z, z); lx.rotate((tour % 4) * Math.PI / 2); lx.translate(-a, -b); lx.drawImage(src, 0, 0);
      lx.beginPath(); chemin(lx, contour()); lx.strokeStyle = couleur(); lx.lineWidth = 2 / z; lx.stroke(); lx.restore();
      lx.strokeStyle = '#fff'; lx.lineWidth = 1.5; lx.beginPath(); lx.moveTo(L / 2 - 13, L / 2); lx.lineTo(L / 2 + 13, L / 2); lx.moveTo(L / 2, L / 2 - 13); lx.lineTo(L / 2, L / 2 + 13); lx.stroke();
    }
    const xy = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.onpointerdown = e => { const [sx, sy] = xy(e); let m = -1, d0 = 46; const ps = poignees().map(q => ecran(q.p)); ps.forEach((p, i) => { const d = Math.hypot(p[0] - sx, p[1] - sy); if (d < d0) { d0 = d; m = i; } }); if (m < 0) return; e.preventDefault(); c.focus(); c.setPointerCapture(e.pointerId); choisi = m; tire = { i: m, dx: ps[m][0] - sx, dy: ps[m][1] - sy }; err.textContent = ''; dessiner(); };
    c.onpointermove = e => { const [sx, sy] = xy(e); if (!tire) { c.style.cursor = poignees().some(q => { const p = ecran(q.p); return Math.hypot(p[0] - sx, p[1] - sy) < 30; }) ? 'grab' : 'default'; return; } const [a, b] = photo(sx + tire.dx, sy + tire.dy); poignees()[tire.i].met([borne(a, 0, W), borne(b, 0, H)]); dessiner(); };
    c.onpointerup = c.onpointercancel = () => { tire = null; dessiner(); };
    c.onfocus = c.onblur = () => g && dessiner();
    c.onkeydown = e => {
      const n = poignees().length; if (e.key === 'Tab') { const s = choisi + (e.shiftKey ? -1 : 1); if (s < 0 || s >= n) return; e.preventDefault(); choisi = s; dessiner(); return; }
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (e.key === 'Enter') return ok(); if (!d) return; e.preventDefault();
      const p = ecran(poignees()[choisi].p), k = e.shiftKey ? 12 : 2, [a, b] = photo(p[0] + d[0] * k, p[1] + d[1] * k); poignees()[choisi].met([borne(a, 0, W), borne(b, 0, H)]); dessiner();
    };
    const obs = new ResizeObserver(cadrer); obs.observe(scene);
    const partir = r => { obs.disconnect(); fini(r); }; signal?.addEventListener('abort', () => partir(null));
    const ok = () => { const q = orderCorners(coins); if (!isConvex(q)) return err.textContent = 'Les coins se croisent. Remettez-les autour de la feuille.'; const pareil = q.every((p, i) => p[0] === coins[i][0] && p[1] === coins[i][1]); partir({ coins: q, plis: pareil ? plis : null, tour: tour % 4 }); };
    zone.replaceChildren(h('.etape', h('h2', titre), h('p.doux', auto ? 'Calque a trouvé les bords de la feuille. S’ils sont faux, faites glisser les ronds jusqu’aux coins.' : 'Faites glisser les quatre ronds jusqu’aux coins de la feuille.')),
      scene, h('.rang', { style: 'margin-top:16px' }, bouton('Tourner', () => { tour++; cadrer(); }), auto && bouton('Remettre les bords trouvés', () => { remettre(); dessiner(); }), bouton('Garder toute la photo', () => { coins = [[0, 0], [W, 0], [W, H], [0, H]]; plis = null; dessiner(); }), err, bouton('Voir le résultat', ok, 'p pousse')));
    cadrer();
  });
}

// Le résultat, à valider avant la lecture. Rend 'ok', 'coins' (revenir aux coins) ou null si annulé.
export function montrerResultat(zone, plat, cadre, { titre, signal }) {
  return new Promise(fini => {
    const c = h('canvas', { role: 'img', 'aria-label': 'La page mise à plat' }), cadreVue = h('button.plat', { type: 'button', 'aria-label': 'Agrandir ou réduire la page' }, c), loin = h('span', 'Agrandir');
    const dessiner = () => {
      const t = cadre.tour % 4, q = t % 2, x = c.getContext('2d'); c.width = q ? plat.height : plat.width; c.height = q ? plat.width : plat.height;
      x.translate(c.width / 2, c.height / 2); x.rotate(t * Math.PI / 2); x.drawImage(plat, -plat.width / 2, -plat.height / 2);
    };
    const zoom = e => { // clic : on va voir de près l'endroit visé
      const r = c.getBoundingClientRect(), fx = e?.clientX ? (e.clientX - r.left) / r.width : .5, fy = e?.clientX ? (e.clientY - r.top) / r.height : .25, oui = cadreVue.classList.toggle('pres'); loin.textContent = oui ? 'Voir toute la page' : 'Agrandir';
      if (oui) { cadreVue.scrollLeft = fx * c.offsetWidth - cadreVue.clientWidth / 2; cadreVue.scrollTop = fy * c.offsetHeight - cadreVue.clientHeight / 2; }
    };
    cadreVue.onclick = zoom; signal?.addEventListener('abort', () => fini(null)); dessiner();
    zone.replaceChildren(h('.etape', h('h2', titre), h('p.doux', 'Toute la page doit être visible, à l’endroit, et le texte net. Cliquez dessus pour la voir de près. Des lignes un peu courbes ne gênent pas.')), cadreVue,
      h('.rang', { style: 'margin-top:16px' }, bouton('Replacer les coins', () => fini('coins')), bouton('Tourner', () => { cadre.tour = (cadre.tour + 1) % 4; dessiner(); }), h('button.b', { type: 'button', onclick: () => zoom() }, loin), bouton('C’est bon, lire la page', () => fini('ok'), 'p pousse')));
    zone.querySelector('.b.p').focus();
  });
}
