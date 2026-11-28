(() => {
  'use strict';
  const cfg = window.TB_CONFIG;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  const PLATEFORMES = ['Claude', 'ChatGPT', 'Codex', 'Gemini', 'Google AI Studio', 'Autre'];
  const STATUTS = ['Idée', 'En cours', 'En pause', 'Terminé', 'Abandonné'];
  const ACTIF = (p) => p.statut !== 'Terminé' && p.statut !== 'Abandonné';
  const COUL_STATUT = { 'Idée': 'var(--muted-chart)', 'En cours': 'var(--c0)', 'En pause': 'var(--warn)', 'Terminé': 'var(--ok)', 'Abandonné': 'var(--bad)' };
  const COUL_PF = { 'Claude': '#d97757', 'ChatGPT': '#10a37f', 'Codex': '#7a7a8c', 'Gemini': '#4285f4', 'Google AI Studio': '#a142f4' };
  const couleurStatut = (s) => COUL_STATUT[s] || 'var(--muted-chart)';
  const couleurPf = (p) => COUL_PF[p] || '#8d9aa3';
  const pl = (n, mot) => n + ' ' + mot + (n > 1 ? 's' : '');

  const etat = { projets: [], filtre: { plateforme: '', statut: '', q: '' }, edit: null };

  const auj = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const dateFr = (s) => { if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return ''; const [y, m, d] = s.slice(0, 10).split('-'); return d + '/' + m + '/' + y; };
  const lienSur = (u) => /^https?:\/\//i.test(String(u || ''));

  /* ---------------- Authentification ---------------- */
  const msgCnx = (t, ok) => { const m = $('#msg-connexion'); m.textContent = t; m.className = 'tb-msg ' + (ok ? 'tb-ok' : 'tb-bad'); };

  async function afficherSelonSession() {
    const { data: { session } } = await sb.auth.getSession();
    $('#vue-connexion').hidden = !!session;
    $('#vue-app').hidden = !session;
    if (session) { $('#user-email').textContent = session.user.email || ''; await charger(); }
  }

  $('#form-connexion').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.motdepasse.value });
    if (error) return msgCnx(error.message === 'Email not confirmed' ? 'Confirmez d’abord votre e-mail (lien reçu par e-mail), puis reconnectez-vous.' : 'Connexion impossible : e-mail ou mot de passe incorrect. Première visite ? Cliquez d’abord sur « Créer mon accès ». (' + error.message + ')');
    msgCnx('', true); afficherSelonSession();
  });
  $('#btn-inscription').addEventListener('click', async () => {
    const f = $('#form-connexion');
    if (!f.reportValidity()) return;
    const { error } = await sb.auth.signUp({ email: f.email.value.trim(), password: f.motdepasse.value, options: { emailRedirectTo: location.origin } });
    if (error) return msgCnx('Création impossible : ' + error.message);
    msgCnx('Accès créé. Cliquez sur le lien de confirmation reçu par e-mail (même si la page qui s’ouvre ensuite ne répond pas), puis revenez ici pour vous connecter.', true);
  });
  $('#btn-deconnexion').addEventListener('click', async () => { await sb.auth.signOut(); afficherSelonSession(); });

  /* ---------------- Données ---------------- */
  async function charger() {
    const { data, error } = await sb.from(cfg.table).select('*').order('maj', { ascending: false });
    const err = $('#erreur-globale');
    if (error) { err.hidden = false; err.textContent = 'Les projets n’ont pas pu être chargés : ' + error.message; etat.projets = []; }
    else {
      etat.projets = data || [];
      err.hidden = etat.projets.length > 0;
      if (!etat.projets.length) err.textContent = 'Aucun projet visible. Si vous en attendiez, votre e-mail n’a peut-être pas encore été autorisé dans la base.';
    }
    rendre();
  }

  const msgAction = (t, ok) => { const m = $('#msg-action'); m.textContent = t; m.className = 'tb-msg ' + (ok ? 'tb-ok' : 'tb-bad'); if (ok) setTimeout(() => { if (m.textContent === t) m.textContent = ''; }, 3500); };

  async function enregistrer(row) {
    const res = etat.edit
      ? await sb.from(cfg.table).update(row).eq('id', etat.edit).select()
      : await sb.from(cfg.table).insert({ ...row, source: 'manuel', cree: row.maj }).select();
    if (res.error || !res.data || !res.data.length) { msgAction('Ce n’a pas été enregistré' + (res.error ? ' : ' + res.error.message : ' (accès refusé).')); return false; }
    msgAction('Projet enregistré.', true); await charger(); return true;
  }
  async function supprimer(id) {
    const { error, data } = await sb.from(cfg.table).delete().eq('id', id).select();
    if (error || !data || !data.length) return msgAction('Suppression impossible' + (error ? ' : ' + error.message : '.'));
    msgAction('Projet supprimé.', true); await charger();
  }

  /* ---------------- Calculs ---------------- */
  function kpis(P) {
    const a = auj(), actifs = P.filter(ACTIF);
    return {
      total: P.length,
      en_cours: P.filter((p) => p.statut === 'En cours').length,
      termines: P.filter((p) => p.statut === 'Terminé').length,
      en_retard: actifs.filter((p) => p.echeance && p.echeance < a).length,
      avancement_moyen: actifs.length ? Math.round(d3.mean(actifs, (p) => +p.avancement || 0)) : 0
    };
  }
  const pfDe = (p) => (PLATEFORMES.includes(p.plateforme) ? p.plateforme : 'Autre');
  const compter = (P, cle, vide) => { const n = d3.rollup(P, (v) => v.length, (p) => String(p[cle] || '').trim() || vide); return [...n].map(([k, v]) => ({ k, n: v })).sort((a, b) => b.n - a.n); };
  function filtrer(P) {
    const e = etat.filtre, q = e.q.toLowerCase();
    return P.filter((p) => (!e.plateforme || pfDe(p) === e.plateforme) && (!e.statut || p.statut === e.statut) &&
      (!q || [p.nom, p.client, p.notes, p.type, p.plateforme].some((v) => String(v || '').toLowerCase().includes(q))));
  }

  /* ---------------- Utilitaires graphiques ---------------- */
  function infobulle(el) {
    const tip = document.createElement('div'); tip.className = 'tb-tip'; tip.hidden = true; el.append(tip);
    return {
      show(ev, titre, texte) {
        tip.replaceChildren(); const b = document.createElement('b'); b.textContent = titre; tip.append(b, document.createTextNode(texte)); tip.hidden = false;
        const box = el.getBoundingClientRect(); let left = ev.clientX - box.left + 12; const top = ev.clientY - box.top + 12;
        if (left + tip.offsetWidth > box.width) left = Math.max(0, box.width - tip.offsetWidth);
        tip.style.left = left + 'px'; tip.style.top = top + 'px';
      },
      hide() { tip.hidden = true; }
    };
  }
  function vide(el, txt) { el.replaceChildren(); const p = document.createElement('p'); p.className = 'tb-empty'; p.textContent = txt; el.append(p); }
  function tronquer(sel, max) { let t = sel.text(); while (sel.node().getComputedTextLength() > max && t.length > 3) { t = t.slice(0, -2); sel.text(t + '…'); } }
  function filtrerListe(ch) {
    Object.assign(etat.filtre, ch);
    $('#f-plateforme').value = etat.filtre.plateforme; $('#f-statut').value = etat.filtre.statut; $('#f-q').value = etat.filtre.q;
    rendreListe(); $('#liste').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function barresH(el, rows, o) {
    el.replaceChildren();
    if (!rows.length) return vide(el, o.vide);
    const W = Math.max(220, el.clientWidth), barH = 20, gap = 8;
    const svg = d3.select(el).append('svg').attr('width', W).attr('role', 'img').attr('aria-label', o.aria);
    let lw = 0; const probe = svg.append('g');
    rows.forEach((d) => { lw = Math.max(lw, probe.append('text').attr('class', 'tb-lbl').text(d.k).node().getComputedTextLength()); });
    probe.remove(); lw = Math.min(lw, W * 0.45);
    const m = { l: Math.ceil(lw) + 10, r: 48 };
    const H = rows.length * (barH + gap) - gap + 4;
    svg.attr('height', H).attr('viewBox', `0 0 ${W} ${H}`);
    const x = d3.scaleLinear().domain([0, o.max || d3.max(rows, (d) => d.v) || 1]).range([m.l, W - m.r]);
    const tip = infobulle(el);
    rows.forEach((d, i) => {
      const y = 2 + i * (barH + gap);
      tronquer(svg.append('text').attr('class', 'tb-lbl').attr('x', m.l - 8).attr('y', y + barH / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text(d.k), lw);
      svg.append('rect').attr('x', m.l).attr('y', y).attr('width', W - m.r - m.l).attr('height', barH).attr('rx', 4).style('fill', 'var(--grid)');
      svg.append('rect').attr('class', 'tb-click').attr('x', m.l).attr('y', y).attr('width', Math.max(d.v ? 2 : 0, x(d.v) - m.l)).attr('height', barH).attr('rx', 4).style('fill', o.color)
        .on('mousemove', (ev) => tip.show(ev, d.k, ' : ' + o.tip(d))).on('mouseleave', () => tip.hide()).on('click', () => o.onClick && o.onClick(d));
      svg.append('text').attr('x', x(d.v) + 6).attr('y', y + barH / 2).attr('dy', '0.35em').style('font-variant-numeric', 'tabular-nums').text(o.fmt(d));
    });
  }

  /* ---------------- Graphiques ---------------- */
  function gPlateformes(el, P) {
    el.replaceChildren();
    const rows = PLATEFORMES.map((pf) => { const lot = P.filter((p) => pfDe(p) === pf); const r = { k: pf, total: lot.length }; STATUTS.forEach((s) => { r[s] = lot.filter((p) => p.statut === s).length; }); return r; }).filter((r) => r.total);
    if (!rows.length) return vide(el, 'Le graphique apparaîtra dès votre premier projet ajouté.');
    const lg = document.createElement('div'); lg.className = 'tb-legend';
    STATUTS.forEach((s) => { const sp = document.createElement('span'); const sw = document.createElement('i'); sw.className = 'tb-sw'; sw.style.background = couleurStatut(s); sp.append(sw, document.createTextNode(s)); lg.append(sp); });
    el.append(lg);
    const W = Math.max(260, el.clientWidth), barH = 26, gap = 10;
    const svg = d3.select(el).append('svg').attr('width', W).attr('role', 'img').attr('aria-label', 'Nombre de projets par plateforme, découpé par statut');
    let lw = 0; const probe = svg.append('g'); rows.forEach((d) => { lw = Math.max(lw, probe.append('text').attr('class', 'tb-lbl').text(d.k).node().getComputedTextLength()); }); probe.remove();
    const m = { l: Math.ceil(lw) + 12, r: 36 };
    const H = rows.length * (barH + gap) - gap + 4;
    svg.attr('height', H).attr('viewBox', `0 0 ${W} ${H}`);
    const x = d3.scaleLinear().domain([0, d3.max(rows, (d) => d.total)]).range([m.l, W - m.r]);
    const tip = infobulle(el);
    rows.forEach((d, i) => {
      const y = 2 + i * (barH + gap);
      svg.append('text').attr('class', 'tb-lbl').attr('x', m.l - 10).attr('y', y + barH / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text(d.k);
      let acc = 0;
      STATUTS.forEach((s) => {
        const n = d[s]; if (!n) return;
        svg.append('rect').attr('class', 'tb-click').attr('x', x(acc)).attr('y', y).attr('width', Math.max(1, x(acc + n) - x(acc) - 1)).attr('height', barH).attr('rx', 4).style('fill', couleurStatut(s))
          .on('mousemove', (ev) => tip.show(ev, d.k, ' · ' + s + ' : ' + pl(n, 'projet'))).on('mouseleave', () => tip.hide())
          .on('click', () => filtrerListe({ plateforme: d.k, statut: s }));
        acc += n;
      });
      svg.append('text').attr('x', x(d.total) + 6).attr('y', y + barH / 2).attr('dy', '0.35em').text(d.total);
    });
  }

  function gStatuts(el, P) {
    el.replaceChildren();
    const rows = STATUTS.map((s) => ({ s, n: P.filter((p) => p.statut === s).length })).filter((r) => r.n);
    if (!rows.length) return vide(el, 'Apparaîtra dès votre premier projet.');
    const total = d3.sum(rows, (d) => d.n);
    const wrap = document.createElement('div'); wrap.className = 'tb-donut'; el.append(wrap);
    const S = Math.min(180, Math.max(120, el.clientWidth * 0.5));
    const svg = d3.select(wrap).append('svg').attr('width', S).attr('height', S).attr('viewBox', `${-S / 2} ${-S / 2} ${S} ${S}`).attr('role', 'img').attr('aria-label', 'Répartition des projets par statut');
    const arc = d3.arc().innerRadius(S * 0.3).outerRadius(S / 2 - 2).cornerRadius(3).padAngle(0.02);
    const tip = infobulle(el);
    svg.selectAll('path').data(d3.pie().sort(null).value((d) => d.n)(rows)).join('path').attr('class', 'tb-click').attr('d', arc).style('fill', (a) => couleurStatut(a.data.s))
      .on('mousemove', (ev, a) => tip.show(ev, a.data.s, ' : ' + pl(a.data.n, 'projet') + ' (' + Math.round(a.data.n / total * 100) + ' %)')).on('mouseleave', () => tip.hide())
      .on('click', (ev, a) => filtrerListe({ statut: a.data.s }));
    svg.append('text').attr('class', 'tb-centre').attr('text-anchor', 'middle').attr('dy', '0.35em').text(total);
    const ul = document.createElement('ul'); ul.className = 'tb-dl';
    rows.forEach((d) => { const li = document.createElement('li'); const sw = document.createElement('i'); sw.className = 'tb-sw'; sw.style.background = couleurStatut(d.s); const n = document.createElement('span'); n.className = 'n'; n.textContent = d.n + ' · ' + Math.round(d.n / total * 100) + ' %'; li.append(sw, document.createTextNode(d.s), n); ul.append(li); });
    wrap.append(ul);
  }

  function gMois(el, P) {
    el.replaceChildren();
    const noms = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    const d0 = new Date(), mois = [];
    for (let i = 11; i >= 0; i--) { const m = new Date(d0.getFullYear(), d0.getMonth() - i, 1); mois.push(m.getFullYear() + '-' + String(m.getMonth() + 1).padStart(2, '0')); }
    const rows = mois.map((m) => ({ m, n: P.filter((p) => String(p.debut || p.cree || '').slice(0, 7) === m).length }));
    const lib = (m) => noms[+m.slice(5, 7) - 1] + ' ' + m.slice(2, 4);
    const W = Math.max(260, el.clientWidth), H = 190, mg = { l: 28, r: 8, t: 16, b: 24 };
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Projets lancés par mois');
    const x = d3.scaleBand().domain(mois).range([mg.l, W - mg.r]).padding(0.25);
    const ymax = Math.max(1, d3.max(rows, (d) => d.n));
    const y = d3.scaleLinear().domain([0, ymax]).nice().range([H - mg.b, mg.t]);
    const yt = y.ticks(Math.min(4, ymax)).filter(Number.isInteger);
    svg.append('g').attr('class', 'tb-gridl').selectAll('line').data(yt).join('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y).attr('y2', y);
    svg.append('g').selectAll('text').data(yt).join('text').attr('x', mg.l - 6).attr('y', y).attr('dy', '0.35em').attr('text-anchor', 'end').text((t) => t);
    const pas = x.bandwidth() < 34 ? 2 : 1;
    svg.append('g').selectAll('text').data(rows.filter((d, i) => (rows.length - 1 - i) % pas === 0)).join('text').attr('x', (d) => x(d.m) + x.bandwidth() / 2).attr('y', H - 6).attr('text-anchor', 'middle').text((d) => lib(d.m));
    const tip = infobulle(el);
    svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (d) => x(d.m)).attr('width', x.bandwidth()).attr('y', (d) => y(d.n)).attr('height', (d) => Math.max(d.n ? 2 : 0, y(0) - y(d.n))).attr('rx', 4)
      .style('fill', 'var(--c3)').on('mousemove', (ev, d) => tip.show(ev, lib(d.m), ' : ' + pl(d.n, 'projet'))).on('mouseleave', () => tip.hide());
    svg.append('g').selectAll('text').data(rows.filter((d) => d.n)).join('text').attr('x', (d) => x(d.m) + x.bandwidth() / 2).attr('y', (d) => y(d.n) - 4).attr('text-anchor', 'middle').text((d) => d.n);
  }

  function gGantt(el, P) {
    el.replaceChildren();
    const parse = d3.utcParse('%Y-%m-%d'), today = parse(auj());
    const rows = P.filter((p) => p.echeance && ACTIF(p)).sort((a, b) => a.echeance.localeCompare(b.echeance)).slice(0, 15)
      .map((p) => ({ p, f: parse(p.echeance.slice(0, 10)), s: p.debut ? parse(p.debut.slice(0, 10)) : null })).filter((d) => d.f);
    if (!rows.length) return vide(el, 'Aucun projet actif avec une échéance. Renseignez une échéance dans un projet pour le voir ici.');
    const W = Math.max(280, el.clientWidth), barH = 18, gap = 10, lw = Math.min(W * 0.36, 200);
    const mg = { l: lw + 10, r: 16, t: 4, b: 24 }, H = mg.t + mg.b + rows.length * (barH + gap);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Échéancier des projets actifs');
    const dates = rows.flatMap((d) => [d.s, d.f]).filter(Boolean).concat([today]);
    const x = d3.scaleUtc().domain([d3.utcDay.offset(d3.min(dates), -2), d3.utcDay.offset(d3.max(dates), 2)]).range([mg.l, W - mg.r]);
    svg.append('g').attr('transform', `translate(0,${H - mg.b})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - mg.l - mg.r) / 80))).tickFormat(d3.utcFormat('%d/%m/%y')).tickSizeOuter(0)).attr('font-size', null).attr('font-family', null);
    const tip = infobulle(el), fmt = d3.utcFormat('%d/%m/%Y');
    rows.forEach((d, i) => {
      const y = mg.t + i * (barH + gap), late = d.f < today, c = couleurStatut(d.p.statut);
      const txt = ' · ' + (d.p.plateforme || '') + ' · ' + d.p.statut + ' · ' + (d.p.avancement || 0) + ' % · échéance ' + fmt(d.f) + (late ? ' (dépassée)' : '');
      const lab = svg.append('text').attr('class', 'tb-lbl tb-click').attr('x', mg.l - 8).attr('y', y + barH / 2).attr('dy', '0.35em').attr('text-anchor', 'end').style('fill', late ? 'var(--bad)' : null).text(d.p.nom || '(sans nom)');
      tronquer(lab, lw);
      const g = svg.append('g').attr('class', 'tb-click');
      if (d.s && d.s < d.f) {
        const x0 = x(d.s), x1 = x(d.f);
        g.append('rect').attr('x', x0).attr('y', y).attr('width', Math.max(2, x1 - x0)).attr('height', barH).attr('rx', 4).style('fill', c).style('opacity', 0.3);
        g.append('rect').attr('x', x0).attr('y', y).attr('width', (x1 - x0) * (+d.p.avancement || 0) / 100).attr('height', barH).attr('rx', 4).style('fill', c);
      }
      g.append('circle').attr('cx', x(d.f)).attr('cy', y + barH / 2).attr('r', 5).style('fill', late ? 'var(--bad)' : c).style('stroke', 'var(--panel)').style('stroke-width', 1.5);
      [g, lab].forEach((n) => n.on('mousemove', (ev) => tip.show(ev, d.p.nom || '', txt)).on('mouseleave', () => tip.hide()).on('click', () => ouvrir(d.p)));
    });
    svg.append('line').attr('class', 'tb-today').attr('x1', x(today)).attr('x2', x(today)).attr('y1', 0).attr('y2', H - mg.b);
    svg.append('text').attr('x', x(today) + 4).attr('y', 10).text('Aujourd’hui');
  }

  /* ---------------- Liste ---------------- */
  function rendreListe() {
    const P = etat.projets, vus = filtrer(P), a = auj(), e = etat.filtre;
    $('#compte').textContent = vus.length;
    $('#vide').hidden = P.length !== 0;
    $('#aucun-resultat').hidden = !(P.length && !vus.length);
    $('#tableau-wrap').hidden = !vus.length;
    $('#btn-reinit').hidden = !(e.plateforme || e.statut || e.q);
    const tb = $('#lignes'); tb.replaceChildren();
    vus.forEach((p) => {
      const tr = document.createElement('tr');
      const td = (cls) => { const c = document.createElement('td'); if (cls) c.className = cls; tr.append(c); return c; };
      const cNom = td('tb-nom');
      if (lienSur(p.lien)) { const l = document.createElement('a'); l.href = p.lien; l.target = '_blank'; l.rel = 'noopener noreferrer'; l.textContent = p.nom; cNom.append(l); } else cNom.append(document.createTextNode(p.nom));
      if (p.notes) { const n = document.createElement('span'); n.className = 'tb-notes'; n.textContent = p.notes; cNom.append(n); }
      const pf = document.createElement('span'); pf.className = 'tb-pf'; pf.style.setProperty('--pill', couleurPf(p.plateforme)); pf.textContent = p.plateforme || ''; td().append(pf);
      td().textContent = p.type || '';
      const st = document.createElement('span'); st.className = 'tb-pill'; st.style.setProperty('--pill', couleurStatut(p.statut)); st.textContent = p.statut || ''; td().append(st);
      const cPr = td(); cPr.textContent = p.priorite || ''; if (p.priorite === 'Haute') cPr.style.fontWeight = '600';
      const av = Math.max(0, Math.min(100, +p.avancement || 0));
      const w = document.createElement('div'); w.className = 'tb-prog'; const tr2 = document.createElement('div'); tr2.className = 'tb-prog-track';
      const f = document.createElement('div'); f.className = 'tb-prog-fill'; f.style.width = av + '%'; f.style.background = p.statut === 'Terminé' ? 'var(--ok)' : 'var(--c0)';
      tr2.append(f); const lb = document.createElement('span'); lb.textContent = av + ' %'; w.append(tr2, lb); td('tb-num').append(w);
      td().textContent = p.client || '';
      const cE = td('tb-num'); cE.textContent = dateFr(p.echeance); if (p.echeance && p.echeance < a && ACTIF(p)) { cE.classList.add('tb-late'); cE.title = 'Échéance dépassée'; }
      td('tb-num').textContent = dateFr(p.maj);
      const box = document.createElement('div'); box.className = 'tb-actions';
      const bE = document.createElement('button'); bE.type = 'button'; bE.className = 'tb-btn tb-btn-sm'; bE.textContent = 'Modifier'; bE.addEventListener('click', () => ouvrir(p));
      const bD = document.createElement('button'); bD.type = 'button'; bD.className = 'tb-btn tb-btn-sm tb-btn-danger'; bD.textContent = 'Supprimer';
      let arme = false;
      bD.addEventListener('click', () => { if (!arme) { arme = true; bD.textContent = 'Confirmer ?'; setTimeout(() => { arme = false; bD.textContent = 'Supprimer'; }, 4000); return; } bD.disabled = true; supprimer(p.id); });
      box.append(bE, bD); td().append(box);
      tb.append(tr);
    });
  }

  /* ---------------- Rendu global ---------------- */
  function rendre() {
    const P = etat.projets, k = kpis(P);
    $$('[data-k]').forEach((n) => { n.textContent = String(k[n.dataset.k]); });
    gPlateformes($('#g-plateformes'), P);
    gStatuts($('#g-statuts'), P);
    barresH($('#g-types'), compter(P, 'type', 'Non renseigné').map((r) => ({ k: r.k, v: r.n })), { aria: 'Projets par type', vide: 'Apparaîtra dès votre premier projet.', color: 'var(--c1)', fmt: (d) => String(d.v), tip: (d) => pl(d.v, 'projet'), onClick: (d) => filtrerListe({ q: d.k === 'Non renseigné' ? '' : d.k }) });
    barresH($('#g-clients'), compter(P, 'client', 'Non renseigné').slice(0, 8).map((r) => ({ k: r.k, v: r.n })), { aria: 'Projets par domaine ou client', vide: 'Apparaîtra dès votre premier projet.', color: 'var(--c2)', fmt: (d) => String(d.v), tip: (d) => pl(d.v, 'projet'), onClick: (d) => filtrerListe({ q: d.k === 'Non renseigné' ? '' : d.k }) });
    const actifs = P.filter(ACTIF);
    barresH($('#g-avpf'), PLATEFORMES.map((pf) => { const lot = actifs.filter((p) => pfDe(p) === pf); return { k: pf, n: lot.length, v: lot.length ? Math.round(d3.mean(lot, (p) => +p.avancement || 0)) : 0 }; }).filter((r) => r.n),
      { aria: 'Avancement moyen par plateforme', vide: 'Aucun projet actif pour l’instant.', max: 100, color: 'var(--c4)', fmt: (d) => d.v + ' %', tip: (d) => d.v + ' % en moyenne sur ' + pl(d.n, 'projet') + ' actif' + (d.n > 1 ? 's' : ''), onClick: (d) => filtrerListe({ plateforme: d.k }) });
    gMois($('#g-mois'), P);
    gGantt($('#g-gantt'), P);
    rendreListe();
  }

  /* ---------------- Formulaire ---------------- */
  const form = $('#formulaire');
  const CHAMPS = ['nom', 'plateforme', 'type', 'statut', 'priorite', 'avancement', 'client', 'debut', 'echeance', 'lien', 'notes'];
  function ouvrir(p) {
    form.reset(); etat.edit = p ? p.id : null;
    $('#titre-form').textContent = p ? 'Modifier le projet' : 'Nouveau projet';
    if (p) CHAMPS.forEach((k) => { if (p[k] != null) form.elements.namedItem(k).value = String(p[k]); });
    else form.elements.namedItem('debut').value = auj();
    form.hidden = false; form.scrollIntoView({ behavior: 'smooth', block: 'start' }); form.elements.namedItem('nom').focus({ preventScroll: true });
  }
  function fermer() { form.reset(); form.hidden = true; etat.edit = null; }
  $('#btn-nouveau').addEventListener('click', () => ouvrir(null));
  $('#btn-annuler').addEventListener('click', fermer);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const g = (n) => String(form.elements.namedItem(n).value || '').trim();
    const row = { nom: g('nom'), plateforme: g('plateforme'), type: g('type'), statut: g('statut'), priorite: g('priorite'),
      avancement: Math.max(0, Math.min(100, Math.round(+g('avancement') || 0))), client: g('client'), debut: g('debut'), echeance: g('echeance'),
      lien: g('lien'), notes: g('notes'), maj: new Date().toISOString() };
    if (!row.nom) return;
    if (row.statut === 'Terminé') row.avancement = 100;
    if (await enregistrer(row)) fermer();
  });

  /* ---------------- Filtres ---------------- */
  $('#f-plateforme').addEventListener('change', (e) => { etat.filtre.plateforme = e.target.value; rendreListe(); });
  $('#f-statut').addEventListener('change', (e) => { etat.filtre.statut = e.target.value; rendreListe(); });
  $('#f-q').addEventListener('input', (e) => { etat.filtre.q = e.target.value.trim(); rendreListe(); });
  $('#btn-reinit').addEventListener('click', () => filtrerListe({ plateforme: '', statut: '', q: '' }));

  let t; new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { if (!$('#vue-app').hidden) rendre(); }, 150); }).observe(document.body);
  sb.auth.onAuthStateChange((evt) => { if (evt === 'SIGNED_OUT' || evt === 'SIGNED_IN') afficherSelonSession(); });
  afficherSelonSession();
})();
