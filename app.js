'use strict';
/* Bibliothèque CFPE : application web (Supabase). Aucune étape de compilation. */

const CFG = window.APP_CONFIG || {};
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const L = {
  copy: { available: 'Disponible', loaned: 'Emprunté', held: 'Mis de côté', repair: 'En réparation', lost: 'Perdu / retiré' },
  res: { waiting: 'En attente', ready: 'Prête à retirer', fulfilled: 'Retirée', cancelled: 'Annulée', expired: 'Expirée' },
  role: { member: 'Emprunteur', librarian: 'Bibliothécaire', admin: 'Administrateur' },
  acct: { pending: 'En attente', active: 'Actif', rejected: 'Refusé' },
  act: { loan: 'Prêt', return: 'Retour', extend: 'Prolongation', reserve: 'Réservation', cancel_reservation: 'Annulation de réservation', expire_holds: 'Réservations expirées', copy_status: 'État d’un exemplaire', add_copy: 'Exemplaire ajouté', member_status: 'Compte emprunteur', member_role: 'Rôle', clear_suspension: 'Suspension levée', accept_rules: 'Règlement accepté' }
};
const PREFIX = { 'Livre': 'LIV', 'Revue': 'REV', 'Livret / fiche pédagogique': 'LPE' };

const S = { sb: null, user: null, profile: null, docs: null, settings: {}, cmsBrand: null, cmsPages: [], cmsNav: [], cmsRules: [], recovery: false,
  f: { q: '', author: '', publisher: '', theme: '', language: '', type: '', avail: '', sort: 'title' }, shown: 50 };

/* ---------- utilitaires ---------- */
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ًͯ-ْ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
const parseD = d => (d && d.length === 10) ? new Date(d + 'T00:00:00') : new Date(d);
const fmtD = d => d ? parseD(d).toLocaleDateString('fr-FR') : '—';
const fmtDT = d => d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const today0 = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
const daysTo = d => Math.round((parseD(d) - today0()) / 864e5);
const isStaff = () => ['librarian', 'admin'].includes(S.profile?.role);
const isAdmin = () => S.profile?.role === 'admin';

function toast(msg, kind) {
  const t = document.createElement('div');
  t.className = 'toast' + (kind === 'err' ? ' err' : '');
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), kind === 'err' ? 7000 : 4500);
}
const frErr = m => {
  m = String(m || 'Erreur inconnue');
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou mot de passe incorrect.';
  if (/already registered|already been registered/i.test(m)) return 'Cette adresse e-mail a déjà un compte.';
  if (/Password should be/i.test(m)) return 'Mot de passe trop court (6 caractères minimum).';
  if (/Email not confirmed/i.test(m)) return 'Adresse e-mail non confirmée : consultez votre boîte de réception.';
  if (/rate limit/i.test(m)) return 'Trop de tentatives : réessayez dans quelques minutes.';
  if (/duplicate key/i.test(m)) return 'Cette valeur existe déjà (cote ou doublon).';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Connexion au serveur impossible. Vérifiez votre réseau.';
  return m;
};
async function rpc(name, args) { const { data, error } = await S.sb.rpc(name, args); if (error) throw error; return data; }
async function q(promise) { const { data, error } = await promise; if (error) throw error; return data; }
async function act(btn, fn, ok) {
  if (btn) btn.disabled = true;
  try { const r = await fn(); if (ok) toast(typeof ok === 'function' ? ok(r) : ok); return true; }
  catch (e) { toast(frErr(e.message), 'err'); return false; }
  finally { if (btn) btn.disabled = false; }
}
function confirmBox(msg, okLabel = 'Confirmer') {
  return new Promise(res => {
    const d = $('#dlg');
    d.innerHTML = `<h3>${esc(msg)}</h3><div class="row fit" style="margin-top:1rem;justify-content:flex-end"><button id="c-no">Annuler</button><button id="c-ok" class="primary">${esc(okLabel)}</button></div>`;
    d.showModal();
    $('#c-no').onclick = () => { d.close(); res(false); };
    $('#c-ok').onclick = () => { d.close(); res(true); };
    d.oncancel = () => res(false);
  });
}
function modal(html) { const d = $('#dlg'); d.innerHTML = html; d.oncancel = null; d.showModal(); return d; }
const closeModal = () => $('#dlg').close();
function app(html) { $('#app').innerHTML = html; window.scrollTo(0, 0); }
const badge = (txt, cls) => `<span class="badge ${cls}">${esc(txt)}</span>`;

/* ---------- démarrage ---------- */
async function boot() {
  if (!CFG.SUPABASE_URL || /COLLER_ICI/.test(CFG.SUPABASE_URL) || !CFG.SUPABASE_ANON_KEY || /COLLER_ICI/.test(CFG.SUPABASE_ANON_KEY)) {
    app(`<div class="card auth"><h1>Configuration requise</h1><p>Ouvrez le fichier <b>config.js</b> et collez-y l’<b>URL du projet</b> et la <b>clé publishable (anon)</b> de Supabase
      (Project Settings → API), puis republiez le site.</p></div>`);
    return;
  }
  S.sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  S.sb.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') S.recovery = true;
    // Ne pas appeler d'API Supabase directement ici : on reporte le traitement.
    setTimeout(() => onSession(session, event), 0);
  });
  const { data } = await S.sb.auth.getSession();
  await onSession(data.session, 'INITIAL');
}
async function onSession(session, event) {
  if (event === 'TOKEN_REFRESHED') return;
  const uid = session?.user?.id;
  if (uid && S.user?.id === uid && S.profile && event !== 'PASSWORD_RECOVERY' && event !== 'USER_UPDATED' && event !== 'INITIAL') return;
  S.user = session?.user || null;
  S.profile = null; S.docs = null;
  if (S.user) {
    try { S.profile = (await q(S.sb.from('profiles').select('*').eq('id', S.user.id).maybeSingle())); } catch (e) { toast(frErr(e.message), 'err'); }
  }
  route();
}
window.addEventListener('hashchange', route);

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, qs] = h.split('?');
  return { name: name || '', params: Object.fromEntries(new URLSearchParams(qs || '')) };
}

const ROUTES = {
  catalogue: { label: 'Catalogue', fn: viewCatalogue },
  'mes-prets': { label: 'Mes prêts', fn: viewMyLoans },
  'mes-reservations': { label: 'Mes réservations', fn: viewMyReservations },
  profil: { label: 'Mon profil', fn: viewProfile },
  reglement: { label: 'Règlement', fn: viewRulesPage },
  tableau: { label: 'Tableau de bord', staff: true, fn: viewDashboard },
  prets: { label: 'Prêts / retours', staff: true, fn: viewLoans },
  reservations: { label: 'Réservations', staff: true, fn: viewReservations },
  membres: { label: 'Membres', staff: true, fn: viewMembers },
  ajouter: { label: 'Ajouter un document', staff: true, fn: viewAddDoc },
  parametres: { label: 'Paramètres du prêt', admin: true, fn: viewSettings },
  'admin-site': { label: 'Administration du site', admin: true, fn: viewAdminSite },
  journal: { label: 'Journal', staff: true, fn: viewLog }
};

function renderNav(cur) {
  const items = Object.entries(ROUTES).filter(([k, r]) => (!r.staff || isStaff()) && (!r.admin || isAdmin()) && (!S.cmsNav.length || S.cmsNav.find(n => n.route_key === k)?.visible !== false));
  $('#nav').innerHTML = items.map(([k, r]) => { const n = S.cmsNav.find(x => x.route_key === k); const label = n?.label || r.label; const href = n?.href || '#/' + k; return `<a href="${esc(href)}" class="${k === cur ? 'on' : ''}">${esc(label)}</a>`; }).join('');
  if (S.cmsPages.length) $('#nav').innerHTML += S.cmsPages.filter(p=>p.published).map(p=>`<a href="#/page-${encodeURIComponent(p.slug)}" class="${cur === 'page-'+p.slug ? 'on' : ''}">${esc(p.title)}</a>`).join('');
  $('#nav').innerHTML += S.cmsNav.filter(n=>n.visible && (!n.route_key || !ROUTES[n.route_key])).map(n=>`<a href="${esc(n.href)}" ${n.href.startsWith('https://')?'target="_blank" rel="noopener noreferrer"':''}>${esc(n.label)}</a>`).join('');
  if (S.cmsBrand) { const b = S.cmsBrand; $('.brand').innerHTML = `${b.logo_url ? `<img src="${esc(b.logo_url)}" alt="" style="width:30px;height:30px;object-fit:contain">` : '<span class="logo">📚</span>'}<span>${esc(b.site_name || 'Bibliothèque CFPE')}</span>`; document.title = b.site_name || 'Bibliothèque CFPE'; document.documentElement.style.setProperty('--navy', b.primary_color || '#1F3864'); document.documentElement.style.setProperty('--blue', b.accent_color || '#2E75B6'); document.documentElement.style.setProperty('--bg', b.background_color || '#F4F6FA'); }
  $('#who').innerHTML = `<span class="name">${esc(S.profile.full_name || S.profile.email)}${isStaff() ? ' · ' + esc(L.role[S.profile.role]) : ''}</span><button class="sm" data-act="logout">Déconnexion</button>`;
}

async function route() {
  const top = $('#top');
  if (!S.sb) return;
  if (S.recovery) { top.hidden = true; return viewNewPassword(); }
  if (!S.user) { top.hidden = true; return viewAuth(); }
  if (!S.profile) { top.hidden = true; app(`<div class="card auth"><h1>Profil introuvable</h1><p>Votre compte n’a pas de profil. Contactez la bibliothèque.</p><button data-act="logout">Se déconnecter</button></div>`); return; }
  if (S.profile.status !== 'active') { top.hidden = true; return viewPending(); }
  if (!S.settingsRows) { try { await loadSettings(); } catch (e) { /* silencieux */ } }
  if (!S.cmsLoaded) { try { await loadCMSData(); } catch (e) { /* migration CMS facultative avant activation */ } }
  if (needsRules()) { top.hidden = true; return viewRulesGate(); }
  top.hidden = false;
  const { name, params } = parseHash();
  let key = name || (isStaff() ? 'tableau' : 'catalogue');
  const r = ROUTES[key];
  if (key.startsWith('page-')) {
    const slug = decodeURIComponent(key.slice(5));
    const page = S.cmsPages.find(p=>p.slug===slug && p.published);
    if (page) { top.hidden = false; renderNav(key); app(`<h1>${esc(page.title)}</h1><div class="card cms-page-content">${esc(page.content).replace(/\\n/g,'<br>')}</div>`); return; }
    key = 'catalogue';
  }
  if (!ROUTES[key] || (r?.staff && !isStaff()) || (r?.admin && !isAdmin())) key = 'catalogue';
  renderNav(key);
  app('<p class="center muted">Chargement…</p>');
  try { await ROUTES[key].fn(params); } catch (e) { app(`<div class="banner err">${esc(frErr(e.message))}</div>`); }
}

/* ---------- clics (délégation) ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const fn = ACTIONS[b.dataset.act];
  if (fn) fn(b, e);
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const fn = FORMS[f.dataset.form];
  if (fn) fn(f, f.querySelector('button[type=submit]'));
});
document.addEventListener('input', e => {
  if (e.target.closest('#filters')) { readFilters(); drawResults(); }
});
document.addEventListener('change', e => {
  if (e.target.closest('#filters')) { readFilters(); drawResults(); }
});

/* ---------- authentification ---------- */
function viewAuth(tab = 'login') {
  const forms = {
    login: `<form data-form="login"><label>Adresse e-mail<input type="email" name="email" required autocomplete="username"></label>
      <label>Mot de passe<input type="password" name="password" required autocomplete="current-password"></label>
      <p><button class="primary" type="submit" style="width:100%">Se connecter</button></p>
      <p class="center small"><a href="#" data-act="auth-tab" data-tab="forgot">Mot de passe oublié ?</a></p></form>`,
    signup: `<form data-form="signup"><label>Nom et prénom<input name="full_name" required autocomplete="name"></label>
      <label>Téléphone (facultatif)<input name="phone" type="tel" autocomplete="tel"></label>
      <label>Adresse e-mail<input type="email" name="email" required autocomplete="username"></label>
      <label>Mot de passe (6 caractères minimum)<input type="password" name="password" minlength="6" required autocomplete="new-password"></label>
      <p class="small muted">Après l’inscription, votre compte doit être validé par la bibliothèque avant de pouvoir consulter le catalogue et réserver.</p>
      <p><button class="primary" type="submit" style="width:100%">Créer mon compte</button></p></form>`,
    forgot: `<form data-form="forgot"><label>Adresse e-mail<input type="email" name="email" required></label>
      <p><button class="primary" type="submit" style="width:100%">Envoyer le lien de réinitialisation</button></p>
      <p class="center small"><a href="#" data-act="auth-tab" data-tab="login">Retour</a></p></form>`
  };
  app(`<div class="card auth"><h1>📚 Bibliothèque CFPE</h1><p class="center muted">Catalogue, réservation et suivi des prêts</p>
    <div class="tabs"><button class="${tab === 'login' ? 'primary' : ''}" data-act="auth-tab" data-tab="login">Connexion</button>
    <button class="${tab === 'signup' ? 'primary' : ''}" data-act="auth-tab" data-tab="signup">Créer un compte</button></div>${forms[tab]}</div>`);
}
function viewPending() {
  const rejected = S.profile.status === 'rejected';
  app(`<div class="card auth"><h1>${rejected ? 'Compte refusé' : 'Compte en attente'}</h1>
    <p class="center">${rejected ? 'Votre demande d’accès n’a pas été acceptée. Rapprochez-vous de la bibliothèque.' : `Bonjour ${esc(S.profile.full_name)}, votre compte doit être <b>validé par la bibliothèque</b>. Vous pourrez ensuite consulter le catalogue et réserver des documents.`}</p>
    <div class="row fit" style="justify-content:center"><button data-act="refresh-profile">Vérifier à nouveau</button><button data-act="logout">Se déconnecter</button></div></div>`);
}
function viewNewPassword() {
  app(`<div class="card auth"><h1>Nouveau mot de passe</h1><form data-form="newpass">
    <label>Nouveau mot de passe<input type="password" name="password" minlength="6" required autocomplete="new-password"></label>
    <p><button class="primary" type="submit" style="width:100%">Enregistrer</button></p></form></div>`);
}

/* ---------- catalogue ---------- */
async function loadDocs(force) {
  if (S.docs && !force) return;
  const rows = []; const size = 1000;
  for (let from = 0; ; from += size) {
    const part = await q(S.sb.from('catalogue').select('*').order('cote').range(from, from + size - 1));
    rows.push(...part);
    if (part.length < size) break;
  }
  S.docs = rows.map(d => ({ ...d, _s: norm([d.title, d.author, d.publisher, d.cote, d.isbn, d.theme, d.collection].join(' ')), _a: norm(d.author), _p: norm(d.publisher) }));
}
async function loadSettings() {
  const rows = await q(S.sb.from('settings').select('*').order('key'));
  S.settingsRows = rows; S.settings = Object.fromEntries(rows.map(r => [r.key, r.value]));
}
const uniq = k => [...new Set(S.docs.map(d => d[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
const opts = (arr, sel) => arr.map(v => `<option${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');

async function viewCatalogue() {
  await loadDocs();
  const f = S.f;
  const adv = f.author || f.publisher;
  app(`<h1>Catalogue</h1><p class="muted" id="count"></p>
  <div class="filters" id="filters">
    <input type="search" name="q" placeholder="Rechercher : titre, auteur, éditeur, cote, ISBN, mot-clé…" value="${esc(f.q)}" aria-label="Recherche">
    <div class="row" style="margin-top:.5rem">
      <select name="theme" aria-label="Thème"><option value="">Tous les thèmes</option>${opts(uniq('theme'), f.theme)}</select>
      <select name="language" aria-label="Langue"><option value="">Toutes les langues</option>${opts(uniq('language'), f.language)}</select>
      <select name="type" aria-label="Type"><option value="">Tous les types</option>${opts(uniq('doc_type'), f.type)}</select>
      <select name="avail" aria-label="Disponibilité"><option value="">Disponibles ou non</option><option value="1"${f.avail ? ' selected' : ''}>Disponibles uniquement</option></select>
    </div>
    <details${adv ? ' open' : ''}><summary>Recherche avancée (auteur, maison d’édition)</summary>
      <div class="row" style="margin-top:.4rem"><input name="author" placeholder="Auteur" value="${esc(f.author)}"><input name="publisher" placeholder="Maison d’édition" value="${esc(f.publisher)}">
      <select name="sort" aria-label="Tri"><option value="title">Tri : titre</option><option value="year"${f.sort === 'year' ? ' selected' : ''}>Tri : année (récent d’abord)</option><option value="author"${f.sort === 'author' ? ' selected' : ''}>Tri : auteur</option></select></div></details>
    <p style="margin:.6rem 0 0"><button class="sm" data-act="reset-filters">Effacer les critères</button></p>
  </div><div id="results"></div>`);
  drawResults();
}
function readFilters() {
  const g = n => ($(`#filters [name=${n}]`)?.value || '').trim();
  Object.assign(S.f, { q: g('q'), author: g('author'), publisher: g('publisher'), theme: g('theme'), language: g('language'), type: g('type'), avail: g('avail'), sort: g('sort') || 'title' });
  S.shown = 50;
}
function filtered() {
  const f = S.f, tq = norm(f.q).split(/\s+/).filter(Boolean), fa = norm(f.author), fp = norm(f.publisher);
  let r = S.docs.filter(d => (!f.theme || d.theme === f.theme) && (!f.language || d.language === f.language) && (!f.type || d.doc_type === f.type) &&
    (!f.avail || d.copies_available > 0) && (!fa || d._a.includes(fa)) && (!fp || d._p.includes(fp)) && tq.every(t => d._s.includes(t)));
  const cmp = { title: (a, b) => a.title.localeCompare(b.title, 'fr'), author: (a, b) => (a.author || '￿').localeCompare(b.author || '￿', 'fr'), year: (a, b) => (b.year || 0) - (a.year || 0) }[f.sort];
  return r.sort(cmp);
}
function docCard(d) {
  const ok = d.copies_available > 0;
  const stat = d.copies_total === 0 ? badge('Aucun exemplaire', 'b-grey') : ok ? badge(`Disponible (${d.copies_available}/${d.copies_total})`, 'b-ok') : badge('Indisponible', 'b-no');
  const wait = d.reservations_active > 0 ? `<span class="small muted">${d.reservations_active} réservation(s)</span>` : '';
  const btn = isStaff()
    ? `<a class="btn sm primary" href="#/prets?cote=${encodeURIComponent(d.cote)}">Prêter</a><button class="sm" data-act="doc-manage" data-id="${d.id}">Gérer</button>`
    : `<button class="sm primary" data-act="reserve" data-id="${d.id}">${ok ? 'Réserver' : 'Me mettre en file d’attente'}</button>`;
  return `<div class="card doc"><div class="meta"><div class="title" dir="auto">${esc(d.title)}</div>
    <div class="sub" dir="auto">${esc([d.author, d.publisher, d.year_text || d.year].filter(Boolean).join(' · ') || '—')}</div>
    <div class="tags"><span class="tag">${esc(d.cote)}</span>${d.theme ? `<span class="tag" dir="auto">${esc(d.theme)}</span>` : ''}<span class="tag">${esc(d.language)}</span><span class="tag">${esc(d.doc_type)}</span>${d.collection ? `<span class="tag" dir="auto">${esc(d.collection)}</span>` : ''}${d.isbn ? `<span class="tag">${esc(d.isbn)}</span>` : ''}</div></div>
    <div class="side">${stat}${wait}${btn}</div></div>`;
}
function drawResults() {
  const box = $('#results'); if (!box) return;
  const r = filtered();
  $('#count').textContent = `${r.length} document(s) sur ${S.docs.length}`;
  if (!r.length) { box.innerHTML = '<div class="empty">Aucun document ne correspond à ces critères.</div>'; return; }
  box.innerHTML = r.slice(0, S.shown).map(docCard).join('') +
    (r.length > S.shown ? `<div class="pager"><button data-act="more">Afficher plus (${r.length - S.shown} restants)</button></div>` : '');
}


/* ---------- règlement intérieur ---------- */
const RULES = [
  ['I. Dispositions générales', [
    [1, "La bibliothèque CFPE est un service chargé de contribuer aux loisirs, à l'information, à la recherche documentaire, à l'éducation permanente et à l'activité culturelle des collaborateurs du centre."],
    [2, "L'accès à la bibliothèque et la consultation des documents sont libres et ouverts à tous. Il suffit de contacter les personnes chargées de l’organisation et la gestion de la bibliothèque pour qu’elles puissent noter chaque activité en lien avec les ouvrages."],
    [3, "Tous les collaborateurs du centre sont invités à contribuer à la gestion de la bibliothèque."]]],
  ['II. Prêt', [
    [4, "Tout prêt se fait sous la responsabilité de l'emprunteur. En coordination avec les personnes de l’organisation et la gestion de la bibliothèque."],
    [5, "Les ouvrages et documents de la bibliothèque peuvent être prêtée à domicile sous la responsabilité de l'emprunteur."],
    [6, "L'emprunteur peut emprunter 3 documents à la fois pour une durée de 3 semaines. Le prêt peut être prolongé 1 fois pour 3 semaines à condition que les documents n'aient pas été réservés par un autre usager."],
    [7, "L'emprunteur effectue ses demandes (recherche, réservation, prolongation) directement sur le site de la bibliothèque, après y avoir créé son compte. Les collaborateurs disposant d'une adresse e-mail professionnelle @fmps.ma accèdent au site en tant qu'emprunteurs, après confirmation de leur adresse e-mail."]]],
  ['III. Recommandations et interdictions', [
    [8, "II est demandé à l’usager de prendre soin des documents empruntés et du matériel mis à leur disposition."],
    [9, "En cas de retard dans la restitution des documents empruntés, l'emprunteur ne pourra plus emprunter de documents qu’après 3 semaines de suspension."],
    [10, "En cas de perte ou de détérioration grave d'un document, l’usager doit assurer son remplacement ou le remboursement de sa valeur de rachat."],
    [11, "Les documents sont exclusivement prêtés pour un usage privé, réservé au centre CFPE. Toute diffusion publique des documents est interdite. Les documents de la bibliothèque ne peuvent être ni vendus ni partagés."],
    [12, "Les lecteurs sont tenus de respecter le calme à l'intérieur des locaux de la bibliothèque."]]],
  ['IV. Application du règlement', [
    [13, "Tout le staff du centre s'engage à se conformer au présent règlement."],
    [14, "Des infractions graves au règlement ou des négligences répétées peuvent entraîner la suspension temporaire du droit au prêt."],
    [15, "Les utilisateurs de la bibliothèque sont chargés, sous la gestion et l’organisation des personnes chargées de l’organisation de la bibliothèque, de l'application du présent règlement dont un exemplaire est affiché en permanence dans la bibliothèque."]]]
];
const rulesHtml = () => {
  const rows = (S.cmsRules.length ? S.cmsRules : RULES.flatMap(([section, arts]) => arts.map(([number, content]) => ({ section_title: section, article_number: number, content, sort_order: number * 10 })))).slice().sort((a,b)=>a.sort_order-b.sort_order);
  let last = null, html = '';
  for (const r of rows) { if (r.section_title !== last) { html += `<h2 class="rs">${esc(r.section_title)}</h2>`; last = r.section_title; } html += `<div class="art"><b>Art. ${r.article_number}</b><p>${esc(r.content)}</p></div>`; }
  return html;
};
const needsRules = () => S.profile && 'rules_version' in S.profile && S.settings.rules_version != null && (S.profile.rules_version || 0) < S.settings.rules_version;

function viewRulesGate() {
  app(`<div class="card" style="max-width:820px;margin:1rem auto"><h1>Règlement intérieur de la bibliothèque</h1>
    <p class="muted">Avant d’utiliser la bibliothèque, lisez le règlement jusqu’en bas, puis acceptez-le.</p>
    <div class="rules scroll" id="rulesbox" tabindex="0">${rulesHtml()}</div>
    <label class="check"><input type="checkbox" id="acc" disabled> J’ai lu et j’accepte le règlement intérieur de la bibliothèque CFPE.</label>
    <p id="hint" class="small muted">Faites défiler le règlement jusqu’en bas pour pouvoir cocher la case.</p>
    <div class="row fit"><button class="primary" id="accbtn" data-act="accept-rules" disabled>Accepter et continuer</button><button data-act="logout">Se déconnecter</button></div></div>`);
  const box = $('#rulesbox'), chk = $('#acc'), btn = $('#accbtn');
  const check = () => { if (box.scrollTop + box.clientHeight >= box.scrollHeight - 8) { chk.disabled = false; $('#hint').hidden = true; } };
  box.addEventListener('scroll', check); setTimeout(check, 60);
  chk.addEventListener('change', () => { btn.disabled = !chk.checked; });
}
function viewRulesPage() {
  const p = S.profile;
  app(`<h1>Règlement intérieur</h1>${p.rules_accepted_at ? `<p class="muted">Vous avez accepté ce règlement le ${fmtD(p.rules_accepted_at)}.</p>` : ''}<div class="card"><div class="rules">${rulesHtml()}</div></div>`);
}

/* ---------- espace emprunteur ---------- */
const dueBadge = (due, ret) => {
  if (ret) return badge('Rendu', 'b-grey');
  const n = daysTo(due);
  return n < 0 ? badge(`En retard de ${-n} j`, 'b-late') : n <= 3 ? badge(`À rendre dans ${n} j`, 'b-wait') : badge(`${n} jours restants`, 'b-ok');
};
async function viewMyLoans() {
  if (!S.settingsRows) await loadSettings();
  const rows = await q(S.sb.from('loans_detail').select('*').eq('member_id', S.user.id).order('loaned_at', { ascending: false }));
  const act_ = rows.filter(r => !r.returned_at), old = rows.filter(r => r.returned_at);
  const maxExt = S.settings.max_extensions ?? 1;
  app(`<h1>Mes prêts</h1><p class="muted">${act_.length} document(s) en cours sur ${S.settings.max_loans ?? 3} autorisés.</p>
  ${act_.length ? act_.map(r => `<div class="card doc"><div class="meta"><div class="title" dir="auto">${esc(r.title)}</div><div class="sub" dir="auto">${esc(r.author || '')} · ${esc(r.cote)}</div>
    <div class="sub">Emprunté le ${fmtD(r.loaned_at)} · à rendre le <b>${fmtD(r.due_date)}</b></div></div>
    <div class="side">${dueBadge(r.due_date)}${r.extensions < maxExt ? `<button class="sm" data-act="extend" data-id="${r.id}">Prolonger</button>` : '<span class="small muted">Prolongation utilisée</span>'}</div></div>`).join('') : '<div class="empty">Aucun prêt en cours.</div>'}
  ${old.length ? `<h2>Historique</h2><div class="tablewrap"><table><tr><th>Document</th><th>Emprunté</th><th>Rendu</th></tr>${old.map(r => `<tr><td dir="auto">${esc(r.title)}</td><td>${fmtD(r.loaned_at)}</td><td>${fmtD(r.returned_at)}</td></tr>`).join('')}</table></div>` : ''}`);
}
async function viewMyReservations() {
  const rows = await q(S.sb.from('reservations_detail').select('*').eq('member_id', S.user.id).in('status', ['waiting', 'ready']).order('created_at', { ascending: false }));
  app(`<h1>Mes réservations</h1><p class="muted">${rows.length} réservation(s) active(s) sur ${S.settings.max_reservations ?? 3} autorisées.</p>
  ${rows.length ? rows.map(r => `<div class="card doc"><div class="meta"><div class="title" dir="auto">${esc(r.title)}</div><div class="sub" dir="auto">${esc(r.author || '')} · ${esc(r.cote)}</div>
    <div class="sub">${r.status === 'ready' ? `À retirer à la bibliothèque avant le <b>${fmtD(r.expires_at)}</b>` : 'Vous serez prévenu(e) ici dès qu’un exemplaire est libéré. Réservée le ' + fmtD(r.created_at)}</div></div>
    <div class="side">${badge(L.res[r.status], r.status === 'ready' ? 'b-ok' : 'b-wait')}<button class="sm danger" data-act="cancel-res" data-id="${r.id}">Annuler</button></div></div>`).join('') : '<div class="empty">Aucune réservation active. Cherchez un document dans le <a href="#/catalogue">catalogue</a>.</div>'}`);
}
function viewProfile() {
  const p = S.profile, susp = p.suspended_until && daysTo(p.suspended_until) > 0;
  app(`<h1>Mon profil</h1>${susp ? `<div class="banner warn">Votre droit de prêt est suspendu jusqu’au <b>${fmtD(p.suspended_until)}</b> (retard de restitution, Art. 9).</div>` : ''}
  <div class="card" style="max-width:520px"><form data-form="profile"><label>Nom et prénom<input name="full_name" value="${esc(p.full_name)}" required></label>
  <label>Téléphone<input name="phone" type="tel" value="${esc(p.phone || '')}"></label><label>Adresse e-mail<input value="${esc(p.email)}" disabled></label>
  <label>Rôle<input value="${esc(L.role[p.role])}" disabled></label>${p.rules_accepted_at ? `<label>Règlement intérieur<input value="Accepté le ${fmtD(p.rules_accepted_at)}" disabled></label>` : ''}<p><button class="primary" type="submit">Enregistrer</button></p></form></div>`);
}

/* ---------- espace personnel ---------- */
async function viewDashboard() {
  try { await rpc('expire_holds'); } catch (e) { /* silencieux */ }
  const [st, late, ready, pend] = await Promise.all([
    rpc('dashboard_stats'),
    q(S.sb.from('loans_detail').select('*').is('returned_at', null).eq('is_overdue', true).order('due_date')),
    q(S.sb.from('reservations_detail').select('*').eq('status', 'ready').order('expires_at')),
    q(S.sb.from('members_overview').select('*').eq('status', 'pending').order('created_at'))
  ]);
  const k = (n, l, w) => `<div class="kpi${w && n > 0 ? ' warn' : ''}"><b>${n}</b><span>${l}</span></div>`;
  app(`<h1>Tableau de bord</h1><div class="kpis">${k(st.titles, 'Titres')}${k(st.copies, 'Exemplaires')}${k(st.available, 'Disponibles')}${k(st.loaned, 'Prêtés')}${k(st.overdue, 'En retard', 1)}${k(st.held, 'Mis de côté')}${k(st.waiting, 'En file d’attente')}${k(st.pending_accounts, 'Comptes à valider', 1)}${k(st.suspended_members, 'Suspendus')}</div>
  <h2>Comptes à valider (${pend.length})</h2>${pend.length ? `<div class="tablewrap"><table><tr><th>Nom</th><th>E-mail</th><th>Téléphone</th><th>Inscrit le</th><th></th></tr>${pend.map(m => `<tr><td>${esc(m.full_name)}</td><td>${esc(m.email)}</td><td>${esc(m.phone || '')}</td><td>${fmtD(m.created_at)}</td>
    <td><button class="sm good" data-act="member-status" data-id="${m.id}" data-status="active">Valider</button> <button class="sm danger" data-act="member-status" data-id="${m.id}" data-status="rejected">Refuser</button></td></tr>`).join('')}</table></div>` : '<p class="muted">Aucun compte en attente.</p>'}
  <h2>Prêts en retard (${late.length})</h2>${late.length ? `<div class="tablewrap"><table><tr><th>Document</th><th>Emprunteur</th><th>À rendre le</th><th>Retard</th><th></th></tr>${late.map(r => `<tr class="late"><td dir="auto">${esc(r.title)}<br><span class="small muted">${esc(r.cote)}</span></td><td>${esc(r.full_name)}<br><span class="small muted">${esc(r.email)}</span></td><td>${fmtD(r.due_date)}</td><td>${r.days_late} j</td>
    <td><button class="sm" data-act="return" data-id="${r.id}">Marquer rendu</button></td></tr>`).join('')}</table></div>` : '<p class="muted">Aucun retard.</p>'}
  <h2>Réservations à retirer (${ready.length})</h2>${ready.length ? `<div class="tablewrap"><table><tr><th>Document</th><th>Emprunteur</th><th>À retirer avant le</th><th></th></tr>${ready.map(r => `<tr><td dir="auto">${esc(r.title)}<br><span class="small muted">${esc(r.cote)}</span></td><td>${esc(r.full_name)}</td><td>${fmtD(r.expires_at)}</td>
    <td><a class="btn sm primary" href="#/prets?cote=${encodeURIComponent(r.cote)}&member=${r.member_id}">Prêter</a></td></tr>`).join('')}</table></div>` : '<p class="muted">Aucune réservation prête.</p>'}`);
}

async function viewLoans(params) {
  const [members, rows] = await Promise.all([
    q(S.sb.from('members_overview').select('id,full_name,email,suspended_until,active_loans,overdue_loans').eq('status', 'active').order('full_name')),
    q(S.sb.from('loans_detail').select('*').is('returned_at', null).order('due_date'))
  ]);
  S.membersCache = members;
  await loadDocs();
  const preMember = members.find(m => m.id === params.member);
  app(`<h1>Prêts et retours</h1>
  <div class="card"><h3>Nouveau prêt</h3><form data-form="lend"><div class="grid2">
    <div><label>Cote du document<input name="cote" id="cote" required placeholder="ex. LIV-0244" value="${esc(params.cote || '')}" list="cotes" autocomplete="off"></label><datalist id="cotes">${S.docs.slice(0, 2000).map(d => `<option value="${esc(d.cote)}">${esc(d.title.slice(0, 60))}</option>`).join('')}</datalist><div id="docinfo" class="small muted"></div></div>
    <div><label>Emprunteur<input name="member" id="member" required placeholder="Tapez un nom…" list="members" autocomplete="off" value="${preMember ? esc(preMember.full_name + ' — ' + preMember.email) : ''}"></label>
    <datalist id="members">${members.map(m => `<option value="${esc(m.full_name + ' — ' + m.email)}"></option>`).join('')}</datalist></div></div>
    <p><button class="primary" type="submit">Enregistrer le prêt</button></p></form></div>
  <h2>Prêts en cours (${rows.length})</h2><div class="card"><input type="search" id="loanfilter" placeholder="Filtrer : titre, emprunteur, cote…"></div>
  <div class="tablewrap"><table id="loantable"><tr><th>Document</th><th>Emprunteur</th><th>Prêté le</th><th>À rendre le</th><th>État</th><th></th></tr>
  ${rows.map(r => `<tr class="${r.is_overdue ? 'late' : ''}" data-s="${esc(norm(r.title + ' ' + r.full_name + ' ' + r.cote + ' ' + r.email))}"><td dir="auto">${esc(r.title)}<br><span class="small muted">${esc(r.cote)} · ex. ${r.copy_no}</span></td><td>${esc(r.full_name)}</td><td>${fmtD(r.loaned_at)}</td><td>${fmtD(r.due_date)}</td><td>${dueBadge(r.due_date)}</td>
  <td><button class="sm good" data-act="return" data-id="${r.id}">Rendu</button> <button class="sm" data-act="extend" data-id="${r.id}">Prolonger</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Aucun prêt en cours.</td></tr>'}</table></div>`);
  const showInfo = () => {
    const d = S.docs.find(x => x.cote === $('#cote').value.trim().toUpperCase());
    $('#docinfo').innerHTML = d ? `${esc(d.title)} — ${d.copies_available} exemplaire(s) disponible(s) sur ${d.copies_total}` : '';
  };
  $('#cote').addEventListener('input', showInfo); showInfo();
  $('#loanfilter').addEventListener('input', e => {
    const t = norm(e.target.value);
    document.querySelectorAll('#loantable tr[data-s]').forEach(tr => { tr.hidden = !tr.dataset.s.includes(t); });
  });
}

async function viewReservations() {
  const rows = await q(S.sb.from('reservations_detail').select('*').in('status', ['waiting', 'ready']).order('created_at'));
  app(`<h1>Réservations</h1><p><button data-act="expire">Libérer les réservations dont le délai est dépassé</button></p>
  <div class="tablewrap"><table><tr><th>Document</th><th>Emprunteur</th><th>Demandée le</th><th>État</th><th>Retrait avant</th><th></th></tr>
  ${rows.map(r => `<tr><td dir="auto">${esc(r.title)}<br><span class="small muted">${esc(r.cote)}</span></td><td>${esc(r.full_name)}<br><span class="small muted">${esc(r.email)}</span></td><td>${fmtD(r.created_at)}</td>
  <td>${badge(L.res[r.status], r.status === 'ready' ? 'b-ok' : 'b-wait')}</td><td>${fmtD(r.expires_at)}</td>
  <td>${r.status === 'ready' ? `<a class="btn sm primary" href="#/prets?cote=${encodeURIComponent(r.cote)}&member=${r.member_id}">Prêter</a> ` : ''}<button class="sm danger" data-act="cancel-res" data-id="${r.id}">Annuler</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Aucune réservation active.</td></tr>'}</table></div>`);
}

async function viewMembers() {
  const rows = await q(S.sb.from('members_overview').select('*').order('created_at', { ascending: false }));
  app(`<h1>Membres</h1><div class="card"><input type="search" id="mfilter" placeholder="Filtrer par nom ou e-mail…"></div>
  <div class="tablewrap"><table id="mtable"><tr><th>Nom</th><th>Contact</th><th>Rôle</th><th>Compte</th><th>Règlement</th><th>Prêts</th><th>Suspension</th><th></th></tr>
  ${rows.map(m => { const susp = m.suspended_until && daysTo(m.suspended_until) > 0; return `<tr data-s="${esc(norm(m.full_name + ' ' + m.email))}"><td>${esc(m.full_name)}</td><td>${esc(m.email)}<br><span class="small muted">${esc(m.phone || '')}</span></td>
  <td>${isAdmin() && m.id !== S.user.id ? `<select data-role="${m.id}" aria-label="Rôle">${Object.entries(L.role).map(([k, v]) => `<option value="${k}"${m.role === k ? ' selected' : ''}>${v}</option>`).join('')}</select>` : esc(L.role[m.role])}</td>
  <td>${badge(L.acct[m.status], m.status === 'active' ? 'b-ok' : m.status === 'pending' ? 'b-wait' : 'b-grey')}</td><td>${m.rules_accepted_at ? '✓ ' + fmtD(m.rules_accepted_at) : '<span class="muted">—</span>'}</td><td>${m.active_loans}${m.overdue_loans ? ` ${badge(m.overdue_loans + ' en retard', 'b-late')}` : ''}</td>
  <td>${susp ? `${badge('Jusqu’au ' + fmtD(m.suspended_until), 'b-no')} <button class="sm" data-act="clear-susp" data-id="${m.id}">Lever</button>` : '—'}</td>
  <td>${m.id === S.user.id ? '' : m.status !== 'active' ? `<button class="sm good" data-act="member-status" data-id="${m.id}" data-status="active">Valider</button>` : `<button class="sm danger" data-act="member-status" data-id="${m.id}" data-status="rejected">Désactiver</button>`}</td></tr>`; }).join('')}</table></div>`);
  $('#mfilter').addEventListener('input', e => { const t = norm(e.target.value); document.querySelectorAll('#mtable tr[data-s]').forEach(tr => { tr.hidden = !tr.dataset.s.includes(t); }); });
  document.querySelectorAll('[data-role]').forEach(sel => sel.addEventListener('change', async () => {
    const ok = await act(sel, () => rpc('set_member_role', { p_member: sel.dataset.role, p_role: sel.value }), 'Rôle mis à jour.');
    if (!ok) route();
  }));
}

/* ---------- gestion des documents ---------- */
function docFormHtml(d = {}, isNew) {
  const types = [...new Set([...Object.keys(PREFIX), ...(S.docs || []).map(x => x.doc_type)])];
  const langs = [...new Set(['Français', 'Arabe', 'Anglais', ...(S.docs || []).map(x => x.language)])];
  return `<div class="grid2"><div style="grid-column:1/-1"><label>Titre<input name="title" required value="${esc(d.title || '')}" dir="auto"></label></div>
    <div><label>Auteur<input name="author" value="${esc(d.author || '')}" dir="auto"></label></div><div><label>Maison d’édition<input name="publisher" value="${esc(d.publisher || '')}" dir="auto"></label></div>
    <div><label>Année<input name="year" value="${esc(d.year_text || d.year || '')}" maxlength="12"></label></div><div><label>ISBN / ISSN<input name="isbn" value="${esc(d.isbn || '')}"></label></div>
    <div><label>Type<select name="doc_type">${opts(types, d.doc_type || 'Livre')}</select></label></div><div><label>Langue<select name="language">${opts(langs, d.language || 'Français')}</select></label></div>
    <div><label>Thème<input name="theme" list="themes" value="${esc(d.theme || '')}" dir="auto"></label><datalist id="themes">${opts(S.docs ? uniq('theme') : [])}</datalist></div>
    <div><label>Rubrique / collection<input name="collection" value="${esc(d.collection || '')}" dir="auto"></label></div>
    ${isNew ? `<div><label>Nombre d’exemplaires<input name="copies" type="number" min="1" max="50" value="1" required></label></div><div><label>Cote (attribuée automatiquement)<input name="cote" value="" placeholder="auto"></label></div>`
      : `<div style="grid-column:1/-1"><label>Remarques internes<textarea name="remarks" rows="2">${esc(d.remarks || '')}</textarea></label></div>`}</div>`;
}
function docRow(f) {
  const g = n => (f.elements[n]?.value ?? '').trim();
  const yt = g('year'), y = /^\d{4}/.test(yt) ? parseInt(yt.slice(0, 4), 10) : null;
  return { title: g('title'), author: g('author') || null, publisher: g('publisher') || null, year: y, year_text: yt || null, doc_type: g('doc_type'), language: g('language'), theme: g('theme') || null, collection: g('collection') || null, isbn: g('isbn') || null };
}
async function viewAddDoc() {
  await loadDocs();
  app(`<h1>Ajouter un document</h1><div class="card"><form data-form="adddoc">${docFormHtml({}, true)}<p><button class="primary" type="submit">Ajouter au catalogue</button></p></form></div>`);
}
function nextCote(type) {
  const p = PREFIX[type] || 'DOC';
  const max = S.docs.filter(d => d.cote.startsWith(p + '-')).reduce((m, d) => Math.max(m, parseInt(d.cote.split('-')[1], 10) || 0), 0);
  return `${p}-${String(max + 1).padStart(4, '0')}`;
}
async function docManage(id) {
  const d = S.docs.find(x => String(x.id) === String(id)); if (!d) return;
  const copies = await q(S.sb.from('copies').select('*').eq('document_id', d.id).order('copy_no'));
  modal(`<h3>${esc(d.cote)} — Gérer le document</h3>
  <form data-form="editdoc" data-id="${d.id}">${docFormHtml(d, false)}<p class="row fit" style="justify-content:flex-end"><button type="button" data-act="close">Fermer</button><button class="primary" type="submit">Enregistrer</button></p></form>
  <h3 style="margin-top:1rem">Exemplaires</h3><div class="tablewrap"><table><tr><th>N°</th><th>État</th><th>Changer l’état</th></tr>
  ${copies.map(c => `<tr><td>${c.copy_no}</td><td>${badge(L.copy[c.status], c.status === 'available' ? 'b-ok' : c.status === 'loaned' ? 'b-no' : c.status === 'held' ? 'b-wait' : 'b-grey')}</td>
  <td>${['loaned', 'held'].includes(c.status) ? '<span class="small muted">En cours d’utilisation</span>' : `<select data-copy="${c.id}">${['available', 'repair', 'lost'].map(s => `<option value="${s}"${c.status === s ? ' selected' : ''}>${L.copy[s]}</option>`).join('')}</select>`}</td></tr>`).join('')}</table></div>
  <p><button class="sm" data-act="add-copy" data-id="${d.id}">+ Ajouter un exemplaire</button></p>`);
  document.querySelectorAll('[data-copy]').forEach(sel => sel.addEventListener('change', () =>
    act(sel, () => rpc('set_copy_status', { p_copy_id: sel.dataset.copy, p_status: sel.value }).then(() => { S.docs = null; }), 'État mis à jour.')));
}

/* ---------- paramètres et journal ---------- */
async function loadCMSData() {
  const [brand, pages, nav, rules] = await Promise.all([
    q(S.sb.from('site_settings').select('value').eq('key','main').maybeSingle()),
    q(S.sb.from('site_pages').select('*').order('sort_order')),
    q(S.sb.from('site_navigation').select('*').order('sort_order')),
    q(S.sb.from('site_rules').select('*').order('sort_order'))
  ]);
  S.cmsBrand = brand?.value || { site_name:'Bibliothèque CFPE', tagline:'Catalogue, réservation et suivi des prêts', primary_color:'#1F3864', accent_color:'#2E75B6', background_color:'#F4F6FA', logo_url:'' };
  S.cmsPages = pages || []; S.cmsNav = nav || []; S.cmsRules = rules || []; S.cmsLoaded = true;
}
function viewAdminSite() {
  if (!isAdmin()) return app('<div class="banner err">Accès réservé à l’administrateur.</div>');
  const b = S.cmsBrand || {};
  app(`<h1>Administration complète du site</h1><p class="muted">Les changements sont enregistrés dans Supabase et deviennent disponibles sans redéploiement.</p>
  <div class="tabs"><button data-act="cms-tab" data-tab="brand" class="primary">Identité visuelle</button><button data-act="cms-tab" data-tab="nav">Navigation</button><button data-act="cms-tab" data-tab="pages">Pages</button><button data-act="cms-tab" data-tab="rules">Règlement</button></div>
  <section id="cms-brand" class="card"><h2>Identité visuelle</h2><form data-form="cms-brand"><label>Nom du site<input name="site_name" required maxlength="100" value="${esc(b.site_name || '')}"></label><label>Sous-titre<input name="tagline" maxlength="180" value="${esc(b.tagline || '')}"></label><label>Importer le logo depuis votre ordinateur<input type="file" name="logo_file" accept="image/png,image/jpeg,image/webp,image/svg+xml"><span class="small muted">Formats acceptés : PNG, JPG, WEBP ou SVG. Taille maximale : 2 Mo.</span></label>${b.logo_url ? `<p class="small muted">Logo actuel :</p><img src="${esc(b.logo_url)}" alt="Logo actuel" style="max-width:140px;max-height:80px;object-fit:contain">` : ''}<div class="grid2"><label>Couleur principale<input type="color" name="primary_color" value="${esc(b.primary_color || '#1F3864')}"></label><label>Couleur secondaire<input type="color" name="accent_color" value="${esc(b.accent_color || '#2E75B6')}"></label></div><label>Couleur de fond<input type="color" name="background_color" value="${esc(b.background_color || '#F4F6FA')}"></label><p><button class="primary" type="submit">Enregistrer l’identité</button></p></form></section>
  <section id="cms-nav" class="card" hidden><h2>Navigation</h2><p class="small muted">Vous pouvez renommer et masquer les entrées existantes. Les routes métier restent protégées par leurs rôles.</p>${S.cmsNav.map(n=>`<form data-form="cms-nav-row" data-id="${n.id}" class="card"><div class="grid2"><label>Libellé<input name="label" required value="${esc(n.label)}"></label><label>Lien / route<input name="href" required value="${esc(n.href)}"></label></div><label>Ordre<input type="number" name="sort_order" value="${n.sort_order}"></label><label class="check"><input type="checkbox" name="visible" ${n.visible?'checked':''}> Visible dans le menu</label><div class="row fit"><button class="sm primary" type="submit">Enregistrer</button><button class="sm danger" type="button" data-act="cms-delete-nav" data-id="${n.id}">Supprimer</button></div></form>`).join('')}
  <form data-form="cms-nav-add" class="card"><h3>Ajouter une entrée</h3><label>Clé de route (facultatif)<input name="route_key" placeholder="ex. catalogue"></label><label>Libellé<input name="label" required></label><label>Lien<input name="href" required placeholder="#/catalogue ou https://…"></label><label>Ordre<input name="sort_order" type="number" value="200"></label><label class="check"><input name="visible" type="checkbox" checked> Visible</label><button class="primary" type="submit">Ajouter l’entrée</button></form></section>
  <section id="cms-pages" class="card" hidden><h2>Pages et contenus</h2>${S.cmsPages.map(p=>`<form data-form="cms-page-row" data-slug="${esc(p.slug)}" class="card"><label>Identifiant (slug)<input name="slug" value="${esc(p.slug)}" required pattern="[a-z0-9]+(-[a-z0-9]+)*"></label><label>Titre<input name="title" value="${esc(p.title)}" required></label><label>Contenu<textarea name="content" rows="6">${esc(p.content)}</textarea></label><label class="check"><input type="checkbox" name="published" ${p.published?'checked':''}> Publiée</label><label>Ordre<input name="sort_order" type="number" value="${p.sort_order}"></label><div class="row fit"><button class="sm primary" type="submit">Enregistrer</button><button class="sm danger" type="button" data-act="cms-delete-page" data-slug="${esc(p.slug)}">Supprimer</button></div></form>`).join('')}
  <form data-form="cms-page-add" class="card"><h3>Créer une page</h3><label>Identifiant<input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="presentation"></label><label>Titre<input name="title" required></label><label>Contenu<textarea name="content" rows="6"></textarea></label><label class="check"><input type="checkbox" name="published"> Publiée</label><label>Ordre<input name="sort_order" type="number" value="200"></label><button class="primary" type="submit">Créer la page</button></form></section>
  <section id="cms-rules" class="card" hidden><h2>Règlement intérieur</h2><p class="small muted">Toute modification du règlement nécessite une nouvelle version pour demander une nouvelle acceptation aux utilisateurs.</p>${S.cmsRules.map(r=>`<form data-form="cms-rule-row" data-id="${r.id}" class="card"><label>Section<input name="section_title" required value="${esc(r.section_title)}"></label><div class="grid2"><label>Numéro d’article<input name="article_number" type="number" min="1" value="${r.article_number}" required></label><label>Ordre<input name="sort_order" type="number" value="${r.sort_order}"></label></div><label>Texte<textarea name="content" rows="3" required>${esc(r.content)}</textarea></label><div class="row fit"><button class="sm primary" type="submit">Enregistrer</button><button class="sm danger" type="button" data-act="cms-delete-rule" data-id="${r.id}">Supprimer</button></div></form>`).join('')}
  <form data-form="cms-rule-add" class="card"><h3>Ajouter un article</h3><label>Section<input name="section_title" required></label><div class="grid2"><label>Numéro<input name="article_number" type="number" min="1" required></label><label>Ordre<input name="sort_order" type="number" value="200"></label></div><label>Texte<textarea name="content" rows="3" required></textarea></label><button class="primary" type="submit">Ajouter l’article</button></form><p><button class="danger" data-act="cms-bump-rules">Publier une nouvelle version du règlement</button></p></section>`);
}
async function refreshCMS() { await loadCMSData(); viewAdminSite(); }
async function viewSettings() {
  await loadSettings();
  app(`<h1>Paramètres du prêt</h1><p class="muted">Ces valeurs s’appliquent immédiatement à tous les prêts et réservations.</p>
  <div class="card"><form data-form="settings">${S.settingsRows.map(s => `<label>${esc(s.label)}<input type="number" min="0" name="${esc(s.key)}" value="${s.value}" required></label>`).join('')}<p><button class="primary" type="submit">Enregistrer</button></p></form></div>`);
}
async function viewLog() {
  const [rows, people] = await Promise.all([q(S.sb.from('activity_log').select('*').order('at', { ascending: false }).limit(200)), q(S.sb.from('profiles').select('id,full_name,email'))]);
  const name = id => { const p = people.find(x => x.id === id); return p ? (p.full_name || p.email) : '—'; };
  const det = r => { const d = r.details || [], o = r.details || {}; const parts = [];
    if (o.cote) parts.push(o.cote); if (o.member) parts.push(name(o.member)); if (o.late) parts.push('en retard'); if (o.status) parts.push(o.status); if (o.role) parts.push(o.role); if (o.count) parts.push(o.count + ' réservation(s)'); if (o.due_date) parts.push('jusqu’au ' + fmtD(o.due_date)); return parts.join(' · '); };
  app(`<h1>Journal d’activité</h1><p class="muted">200 dernières opérations.</p><div class="tablewrap"><table><tr><th>Date</th><th>Action</th><th>Par</th><th>Détail</th></tr>
  ${rows.map(r => `<tr><td>${fmtDT(r.at)}</td><td>${esc(L.act[r.action] || r.action)}</td><td>${esc(name(r.actor))}</td><td>${esc(det(r))}</td></tr>`).join('')}</table></div>`);
}

/* ---------- actions ---------- */
const ACTIONS = {
  'cms-tab': b => { ['brand','nav','pages','rules'].forEach(k => { const el=$('#cms-'+k); if(el) el.hidden=k!==b.dataset.tab; }); document.querySelectorAll('[data-act="cms-tab"]').forEach(x=>x.classList.toggle('primary',x===b)); },
  'cms-delete-nav': async b => { if(await confirmBox('Supprimer cette entrée du menu ?','Supprimer')) await act(b,()=>q(S.sb.from('site_navigation').delete().eq('id',b.dataset.id)),'Entrée supprimée.').then(async ok=>{if(ok)await refreshCMS();}); },
  'cms-delete-page': async b => { if(await confirmBox('Supprimer cette page ?','Supprimer')) await act(b,()=>q(S.sb.from('site_pages').delete().eq('slug',b.dataset.slug)),'Page supprimée.').then(async ok=>{if(ok)await refreshCMS();}); },
  'cms-delete-rule': async b => { if(await confirmBox('Supprimer cet article ?','Supprimer')) await act(b,()=>q(S.sb.from('site_rules').delete().eq('id',b.dataset.id)),'Article supprimé.').then(async ok=>{if(ok)await refreshCMS();}); },
  'cms-bump-rules': async b => { if(await confirmBox('Publier une nouvelle version ? Tous les utilisateurs devront accepter à nouveau le règlement.','Publier')) { const next=(Number(S.settings.rules_version)||0)+1; await act(b,()=>q(S.sb.from('settings').update({value:next}).eq('key','rules_version')),'Nouvelle version publiée.').then(async ok=>{if(ok){await loadSettings();toast('Version du règlement : '+next);}}); } },
  logout: async () => { await S.sb.auth.signOut(); S.user = null; S.profile = null; S.docs = null; location.hash = ''; route(); },
  'auth-tab': (b, e) => { e.preventDefault(); viewAuth(b.dataset.tab); },
  'refresh-profile': async () => { const { data } = await S.sb.auth.getSession(); await onSession(data.session, 'INITIAL'); },
  'reset-filters': () => { S.f = { q: '', author: '', publisher: '', theme: '', language: '', type: '', avail: '', sort: 'title' }; S.shown = 50; viewCatalogue(); },
  more: () => { S.shown += 50; drawResults(); },
  close: () => closeModal(),
  'accept-rules': async b => { if (await act(b, () => rpc('accept_rules'), 'Merci, règlement accepté.')) { S.profile = await q(S.sb.from('profiles').select('*').eq('id', S.user.id).single()); route(); } },
  reserve: async b => {
    const d = S.docs.find(x => String(x.id) === b.dataset.id);
    if (!await confirmBox(`Réserver « ${d.title} » ?`, 'Réserver')) return;
    await act(b, async () => { const r = await rpc('reserve_document', { p_document_id: d.id }); S.docs = null; return r; },
      r => r.status === 'ready' ? `Réservé : un exemplaire est mis de côté jusqu’au ${fmtD(r.expires_at)}.` : 'Vous êtes en file d’attente : un exemplaire vous sera réservé dès son retour.');
    await loadDocs(true); if (parseHash().name === 'catalogue') drawResults();
  },
  'cancel-res': async b => { if (!await confirmBox('Annuler cette réservation ?', 'Annuler la réservation')) return; if (await act(b, () => rpc('cancel_reservation', { p_id: b.dataset.id }), 'Réservation annulée.')) { S.docs = null; route(); } },
  extend: async b => { if (await act(b, () => rpc('extend_loan', { p_loan_id: b.dataset.id }), r => `Prêt prolongé jusqu’au ${fmtD(r.due_date)}.`)) route(); },
  return: async b => {
    const ok = await act(b, () => rpc('return_loan', { p_loan_id: b.dataset.id }), r => r.late ? `Rendu avec ${r.days_late} j de retard. Droit de prêt suspendu jusqu’au ${fmtD(r.suspended_until)}.` : 'Retour enregistré.');
    if (ok) { S.docs = null; route(); }
  },
  expire: async b => { if (await act(b, () => rpc('expire_holds'), n => `${n} réservation(s) libérée(s).`)) route(); },
  'member-status': async b => { if (await act(b, () => rpc('set_member_status', { p_member: b.dataset.id, p_status: b.dataset.status }), 'Compte mis à jour.')) route(); },
  'clear-susp': async b => { if (await act(b, () => rpc('clear_suspension', { p_member: b.dataset.id }), 'Suspension levée.')) route(); },
  'doc-manage': b => act(b, () => docManage(b.dataset.id)),
  'add-copy': async b => { if (await act(b, async () => { await rpc('add_copy', { p_document_id: b.dataset.id }); S.docs = null; }, 'Exemplaire ajouté.')) { await loadDocs(); docManage(b.dataset.id); } }
};

const FORMS = {
  'cms-brand': async (f,b) => { const file=f.logo_file.files?.[0]; if(file && (!['image/png','image/jpeg','image/webp','image/svg+xml'].includes(file.type) || file.size>2*1024*1024)) return toast('Choisissez une image PNG, JPG, WEBP ou SVG de 2 Mo maximum.','err'); const value={site_name:f.site_name.value.trim(),tagline:f.tagline.value.trim(),logo_url:S.cmsBrand?.logo_url || '',primary_color:f.primary_color.value,accent_color:f.accent_color.value,background_color:f.background_color.value}; if(await act(b,async()=>{ if(file){ const ext=({ 'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/svg+xml':'svg' })[file.type]; const path=`logos/site-logo-${Date.now()}.${ext}`; const uploaded=await S.sb.storage.from('site-assets').upload(path,file,{contentType:file.type,cacheControl:'3600',upsert:false}); if(uploaded.error) throw uploaded.error; value.logo_url=S.sb.storage.from('site-assets').getPublicUrl(path).data.publicUrl; } await q(S.sb.from('site_settings').upsert({key:'main',value,updated_at:new Date().toISOString(),updated_by:S.user.id})); },'Identité visuelle enregistrée.')) { S.cmsBrand=value; renderNav(parseHash().name); viewAdminSite(); } },
  'cms-nav-row': async (f,b) => { const row={label:f.label.value.trim(),href:f.href.value.trim(),sort_order:Number(f.sort_order.value)||0,visible:f.visible.checked}; if(await act(b,()=>q(S.sb.from('site_navigation').update(row).eq('id',f.dataset.id)),'Entrée mise à jour.')) await refreshCMS(); },
  'cms-nav-add': async (f,b) => { const row={route_key:f.route_key.value.trim()||null,label:f.label.value.trim(),href:f.href.value.trim(),sort_order:Number(f.sort_order.value)||0,visible:f.visible.checked}; if(await act(b,()=>q(S.sb.from('site_navigation').insert(row)),'Entrée ajoutée.')) await refreshCMS(); },
  'cms-page-row': async (f,b) => { const row={slug:f.slug.value.trim(),title:f.title.value.trim(),content:f.content.value,published:f.published.checked,sort_order:Number(f.sort_order.value)||0,updated_at:new Date().toISOString(),updated_by:S.user.id}; if(row.slug!==f.dataset.slug) return toast('Pour renommer le slug, créez la nouvelle page puis supprimez l’ancienne.','err'); if(await act(b,()=>q(S.sb.from('site_pages').update(row).eq('slug',f.dataset.slug)),'Page mise à jour.')) await refreshCMS(); },
  'cms-page-add': async (f,b) => { const row={slug:f.slug.value.trim(),title:f.title.value.trim(),content:f.content.value,published:f.published.checked,sort_order:Number(f.sort_order.value)||0,updated_by:S.user.id}; if(await act(b,()=>q(S.sb.from('site_pages').insert(row)),'Page créée.')) await refreshCMS(); },
  'cms-rule-row': async (f,b) => { const row={section_title:f.section_title.value.trim(),article_number:Number(f.article_number.value),sort_order:Number(f.sort_order.value)||0,content:f.content.value.trim()}; if(await act(b,()=>q(S.sb.from('site_rules').update(row).eq('id',f.dataset.id)),'Article mis à jour.')) await refreshCMS(); },
  'cms-rule-add': async (f,b) => { const row={section_title:f.section_title.value.trim(),article_number:Number(f.article_number.value),sort_order:Number(f.sort_order.value)||0,content:f.content.value.trim()}; if(await act(b,()=>q(S.sb.from('site_rules').insert(row)),'Article ajouté.')) await refreshCMS(); },
  login: async (f, b) => { const ok = await act(b, async () => { const { error } = await S.sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value }); if (error) throw error; }); if (ok) location.hash = ''; },
  signup: (f, b) => act(b, async () => {
    const { data, error } = await S.sb.auth.signUp({ email: f.email.value.trim(), password: f.password.value, options: { data: { full_name: f.full_name.value.trim(), phone: f.phone.value.trim() } } });
    if (error) throw error;
    if (!data.session) { viewAuth('login'); toast('Compte créé. Si un e-mail de confirmation est demandé, ouvrez-le, puis connectez-vous.'); }
  }),
  forgot: (f, b) => act(b, async () => { const { error } = await S.sb.auth.resetPasswordForEmail(f.email.value.trim(), { redirectTo: location.origin + location.pathname }); if (error) throw error; viewAuth('login'); }, 'Si cette adresse existe, un lien vient d’être envoyé.'),
  newpass: async (f, b) => { const ok = await act(b, async () => { const { error } = await S.sb.auth.updateUser({ password: f.password.value }); if (error) throw error; }, 'Mot de passe modifié.'); if (ok) { S.recovery = false; route(); } },
  profile: async (f, b) => { if (await act(b, () => rpc('update_my_profile', { p_full_name: f.full_name.value, p_phone: f.phone.value }), 'Profil enregistré.')) { S.profile = await q(S.sb.from('profiles').select('*').eq('id', S.user.id).single()); renderNav('profil'); } },
  lend: async (f, b) => {
    const label = f.member.value.trim(), m = (S.membersCache || []).find(x => `${x.full_name} — ${x.email}` === label);
    if (!m) return toast('Choisissez un emprunteur dans la liste proposée.', 'err');
    if (await act(b, () => rpc('lend_document', { p_cote: f.cote.value, p_member: m.id }), r => `Prêt enregistré : « ${r.title} » à rendre le ${fmtD(r.due_date)}.`)) { S.docs = null; location.hash = '#/prets'; route(); }
  },
  adddoc: async (f, b) => {
    await loadDocs();
    const row = docRow(f); row.cote = f.cote.value.trim().toUpperCase() || nextCote(row.doc_type);
    const n = Math.max(1, Math.min(50, parseInt(f.copies.value, 10) || 1));
    const ok = await act(b, async () => {
      const d = await q(S.sb.from('documents').insert(row).select('id').single());
      for (let i = 0; i < n; i++) await rpc('add_copy', { p_document_id: d.id });
      return row.cote;
    }, c => `Document ajouté sous la cote ${c}.`);
    if (ok) { S.docs = null; viewAddDoc(); }
  },
  editdoc: async (f, b) => {
    const row = docRow(f); row.remarks = f.remarks.value.trim() || null;
    if (await act(b, () => q(S.sb.from('documents').update(row).eq('id', f.dataset.id)), 'Document modifié.')) { closeModal(); await loadDocs(true); if (parseHash().name === 'catalogue') drawResults(); }
  },
  settings: async (f, b) => {
    if (await act(b, async () => { for (const s of S.settingsRows) { const v = parseInt(f.elements[s.key].value, 10); if (v !== s.value) await q(S.sb.from('settings').update({ value: v }).eq('key', s.key)); } await loadSettings(); }, 'Paramètres enregistrés.')) viewSettings();
  }
};

boot();
