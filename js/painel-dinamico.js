(() => {
  'use strict';
  // Movimentações > Painel Dinâmico: estudo visual das movimentações em tela
  // cheia (cobre o app inteiro). Parte da lista filtrada da tela
  // (movsFiltrados() do app.js) e deixa explorar clicando nos gráficos:
  // cada clique vira um filtro (chip) e o painel todo se refaz.
  if (window.__EPI_PAINEL_DINAMICO__) return;
  window.__EPI_PAINEL_DINAMICO__ = true;

  const $ = (sel, r = document) => r.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  const fmt = (n, d = 0) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const SEM_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const PALETA = ['#FF7900', '#FFB347', '#5AA9FF', '#1BD66A', '#B57BFF', '#FF5A7A', '#2DD4BF', '#FACC15', '#94A3B8'];
  const DIA = 864e5;

  // Acesso aos dados do app.js (variáveis globais de script).
  const g = {
    lista: () => { try { return typeof movsFiltrados === 'function' ? movsFiltrados() : (typeof movements !== 'undefined' ? movements : []); } catch (_) { return []; } },
    todas: () => { try { return typeof movements !== 'undefined' ? movements : []; } catch (_) { return []; } },
    colabs: () => { try { return typeof collaborators !== 'undefined' ? collaborators : []; } catch (_) { return []; } }
  };
  const dataDe = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || '')); return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])) : null; };
  const iso = (d) => d.toISOString().slice(0, 10);
  const br = (d) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  const curto = (d) => `${String(d.getUTCDate()).padStart(2, '0')} ${MESES[d.getUTCMonth()]}`;
  const segunda = (d) => { const x = new Date(d); const w = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - w); return x; };

  let base = [], filtrosTela = [], f = {}, graficos = {}, escala = 'auto', aberto = false;
  const ROTULO_F = { epi: 'EPI', setor: 'Setor', resp: 'Responsável', colab: 'Colaborador', dia: 'Dia da semana', periodo: 'Período' };

  // ---- Botão no cabeçalho de Movimentações ----
  function botao() {
    const cab = document.querySelector('.page[data-page-content="movimentacoes"] .mov-head');
    if (!cab || $('[data-pdin-abrir]', cab)) return;
    cab.insertAdjacentHTML('beforeend', `<button type="button" class="pdin-abrir" data-pdin-abrir title="Estudo visual das movimentações filtradas, em tela cheia">
      <span class="pdin-abrir-ic"><i data-lucide="sparkles"></i></span><span>Painel Dinâmico</span></button>`);
    $('[data-pdin-abrir]', cab).addEventListener('click', abrir);
    icons();
  }
  setInterval(botao, 800);

  // ---- Preparação dos dados ----
  function preparar() {
    const setores = new Map(g.colabs().map((c) => [c.id, String(c.setor || '').trim() || 'Sem setor']));
    base = g.lista().map((m) => {
      const d = dataDe(m.data);
      return d && {
        d, t: d.getTime(), q: Number(m.quantidade) || 0,
        epi: String(m.epi || '—').trim(), colab: String(m.colaborador || '').trim(), colabId: m.colaborador_id || null,
        setor: m.colaborador_id ? setores.get(m.colaborador_id) || 'Sem setor' : 'Sem colaborador', resp: String(m.responsavel || '—').trim()
      };
    }).filter(Boolean).sort((a, b) => a.t - b.t);
    // O que já estava filtrado na tela vira texto no topo.
    const v = (id) => { const s = document.getElementById(id); return s && s.value ? s.options[s.selectedIndex].text : ''; };
    const busca = document.getElementById('movSearch')?.value.trim();
    filtrosTela = [v('movFMes'), v('movFSetor'), v('movFEpi'), v('movFResp'), busca ? `"${busca}"` : ''].filter(Boolean);
  }
  const aplica = () => base.filter((x) =>
    (!f.epi || x.epi === f.epi) && (!f.setor || x.setor === f.setor) && (!f.resp || x.resp === f.resp) &&
    (!f.colab || x.colab === f.colab) && (f.dia == null || x.d.getUTCDay() === f.dia) &&
    (!f.periodo || (x.t >= f.periodo[0] && x.t <= f.periodo[1])));

  const somaPor = (lista, chave) => {
    const m = new Map();
    for (const x of lista) m.set(chave(x), (m.get(chave(x)) || 0) + x.q);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };

  // ---- Abrir / fechar ----
  function abrir() {
    preparar();
    f = {}; escala = 'auto';
    let el = $('.pdin');
    if (!el) {
      el = document.createElement('div');
      el.className = 'pdin';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-label', 'Painel Dinâmico das movimentações');
      document.body.appendChild(el);
      ligar(el);
    }
    el.hidden = false;
    document.documentElement.classList.add('pdin-on');
    aberto = true;
    // Toma a tela do monitor também (o clique permite); se o navegador recusar, fica só cobrindo o app.
    try { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {}); } catch (_) {}
    desenhar(true);
  }
  function fechar() {
    const el = $('.pdin');
    if (!el) return;
    Object.values(graficos).forEach((c) => c?.destroy?.()); graficos = {};
    el.hidden = true; el.innerHTML = '';
    document.documentElement.classList.remove('pdin-on');
    aberto = false;
    try { if (document.fullscreenElement) document.exitFullscreen?.(); } catch (_) {}
  }
  document.addEventListener('keydown', (e) => { if (aberto && e.key === 'Escape' && !document.fullscreenElement) fechar(); });

  // ---- Desenho ----
  function desenhar(primeira) {
    const el = $('.pdin');
    const L = aplica();
    Object.values(graficos).forEach((c) => c?.destroy?.()); graficos = {};
    const ini = L.length ? L[0].d : null, fim = L.length ? L[L.length - 1].d : null;
    const chips = Object.entries(f).filter(([, v]) => v != null && v !== '').map(([k, v]) => {
      const txt = k === 'dia' ? SEMANA[v] : k === 'periodo' ? `${br(new Date(v[0]))} a ${br(new Date(v[1]))}` : v;
      return `<button type="button" class="pdin-chip" data-pdin-tira="${k}" title="Tirar este filtro"><span>${ROTULO_F[k]}:</span> ${esc(txt)}<i data-lucide="x"></i></button>`;
    }).join('');

    el.innerHTML = `
      <div class="pdin-fundo" aria-hidden="true"></div>
      <header class="pdin-topo">
        <div class="pdin-marca"><span class="pdin-marca-ic"><i data-lucide="sparkles"></i></span>
          <div><h1>Painel Dinâmico</h1><p>${L.length ? `${esc(br(ini))} a ${esc(br(fim))} · ${fmt(L.length)} ${L.length === 1 ? 'movimentação' : 'movimentações'}` : 'Nenhuma movimentação'}${filtrosTela.length ? ` · filtros da tela: ${esc(filtrosTela.join(', '))}` : ''}</p></div></div>
        <div class="pdin-chips">${chips || '<span class="pdin-dica"><i data-lucide="mouse-pointer-click"></i>Clique nos gráficos para filtrar; arraste na linha do tempo para escolher um trecho.</span>'}${chips ? '<button type="button" class="pdin-limpa" data-pdin-limpa>Limpar tudo</button>' : ''}</div>
        <div class="pdin-acoes">
          <button type="button" class="pdin-btn" data-pdin-png title="Baixar o painel como imagem"><i data-lucide="image-down"></i>Imagem</button>
          <button type="button" class="pdin-btn" data-pdin-pdf title="Baixar o painel em PDF"><i data-lucide="file-down"></i>PDF</button>
          <button type="button" class="pdin-btn pdin-btn--x" data-pdin-fechar title="Fechar (Esc)" aria-label="Fechar"><i data-lucide="x"></i></button>
        </div>
      </header>
      <main class="pdin-corpo" data-pdin-corpo>${L.length ? corpo(L) : `<div class="pdin-nada"><i data-lucide="search-x"></i><strong>Nada com esses filtros</strong><button type="button" class="pdin-btn" data-pdin-limpa>Limpar filtros do painel</button></div>`}</main>`;
    icons();
    if (!L.length) return;
    contar(primeira);
    graficoTempo(L);
    graficoEpis(L);
    graficoSetores(L);
    graficoResp(L);
    el.querySelectorAll('.pdin-card').forEach((c, i) => { c.style.animationDelay = (primeira ? i * 45 : 0) + 'ms'; });
  }

  function corpo(L) {
    const itens = L.reduce((s, x) => s + x.q, 0);
    // Entrega sem colaborador (baixa de sala, avulsa) não conta como pessoa.
    const colabs = new Set(L.filter((x) => x.colabId || x.colab).map((x) => x.colabId || x.colab)).size;
    const epis = somaPor(L, (x) => x.epi);
    const dias = somaPor(L, (x) => iso(x.d));
    const [diaTop, diaQ] = dias[0] || ['', 0];
    const kpis = [
      ['package', 'Itens entregues', itens, 0, ''],
      ['clipboard-check', 'Entregas', L.length, 0, ''],
      ['users', 'Colaboradores', colabs, 0, ''],
      ['divide', 'Itens por colaborador', colabs ? itens / colabs : 0, 1, ''],
      ['trophy', 'EPI campeão', null, 0, epis[0] ? `<b>${esc(epis[0][0])}</b><small>${fmt(epis[0][1])} itens · ${pct(epis[0][1], itens)}%</small>` : '—'],
      ['calendar-days', 'Dia mais movimentado', null, 0, diaTop ? `<b>${esc(br(new Date(diaTop + 'T00:00:00Z')))}</b><small>${fmt(diaQ)} itens · ${SEMANA[new Date(diaTop + 'T00:00:00Z').getUTCDay()]}</small>` : '—']
    ];
    return `
      <section class="pdin-kpis">${kpis.map(([ic, rot, n, dec, txt]) => `
        <article class="pdin-card pdin-kpi"><span class="pdin-kpi-ic"><i data-lucide="${ic}"></i></span>
          <span class="pdin-kpi-rot">${rot}</span>
          ${n == null ? `<span class="pdin-kpi-txt">${txt}</span>` : `<strong class="pdin-kpi-n" data-pdin-n="${n}" data-pdin-dec="${dec}">0</strong>`}
        </article>`).join('')}
      </section>
      <section class="pdin-card pdin-insights"><h2><i data-lucide="lightbulb"></i>O que os números dizem</h2><ul>${insights(L).map((t) => `<li>${t}</li>`).join('')}</ul></section>
      <section class="pdin-card pdin-tempo">
        <div class="pdin-card-cab"><h2><i data-lucide="activity"></i>Linha do tempo</h2>
          <div class="pdin-seg" role="radiogroup" aria-label="Agrupar por">${[['auto', 'Automático'], ['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês']].map(([v, n]) => `<button type="button" role="radio" data-pdin-escala="${v}" aria-checked="${escala === v}">${n}</button>`).join('')}</div></div>
        <div class="pdin-tempo-box"><canvas data-pdin-tempo></canvas><div class="pdin-pincel" data-pdin-pincel hidden></div></div>
      </section>
      <section class="pdin-card pdin-calor"><div class="pdin-card-cab"><h2><i data-lucide="grid-3x3"></i>Mapa de calor</h2><span class="pdin-sub">itens por dia · clique num dia da semana para filtrar</span></div>${calor(L)}</section>
      <section class="pdin-card pdin-setores"><div class="pdin-card-cab"><h2><i data-lucide="pie-chart"></i>Por setor</h2></div><div class="pdin-graf pdin-graf--rosca"><canvas data-pdin-setores></canvas><div class="pdin-rosca-meio"><strong>${fmt(itens)}</strong><span>itens</span></div></div>${semSetor(L)}</section>
      <section class="pdin-card pdin-epis"><div class="pdin-card-cab"><h2><i data-lucide="hard-hat"></i>EPIs mais entregues</h2><span class="pdin-sub">clique para filtrar</span></div><div class="pdin-graf"><canvas data-pdin-epis></canvas></div></section>
      <section class="pdin-card pdin-resp"><div class="pdin-card-cab"><h2><i data-lucide="user-check"></i>Quem entregou</h2></div><div class="pdin-graf"><canvas data-pdin-resp></canvas></div></section>
      <section class="pdin-card pdin-top"><div class="pdin-card-cab"><h2><i data-lucide="medal"></i>Top colaboradores</h2><span class="pdin-sub">evolução mês a mês ao lado</span></div>${topColabs(L)}</section>`;
  }

  // ---- Números com contagem ----
  function contar(animar) {
    $('.pdin').querySelectorAll('[data-pdin-n]').forEach((el) => {
      const alvo = Number(el.dataset.pdinN), dec = Number(el.dataset.pdinDec);
      if (!animar || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(alvo, dec); return; }
      const t0 = performance.now(), dur = 900;
      const passo = (t) => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(alvo * e, dec); if (p < 1) requestAnimationFrame(passo); };
      requestAnimationFrame(passo);
    });
  }

  // ---- Frases automáticas ----
  function insights(L) {
    const out = [], itens = L.reduce((s, x) => s + x.q, 0);
    const epis = somaPor(L, (x) => x.epi);
    if (epis.length > 1) out.push(`<b>${esc(epis[0][0])}</b> respondeu por <b>${pct(epis[0][1], itens)}%</b> dos itens entregues${epis[1] ? `, seguido de ${esc(epis[1][0])} (${pct(epis[1][1], itens)}%)` : ''}.`);
    if (f.setor === 'Sem setor') {
      const nomes = [...new Set(L.filter((x) => x.colab).map((x) => x.colab))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      if (nomes.length) out.push(`<b>${fmt(nomes.length)}</b> ${nomes.length === 1 ? 'colaborador recebeu' : 'colaboradores receberam'} EPI sem ter setor no cadastro: ${nomes.slice(0, 12).map(esc).join(', ')}${nomes.length > 12 ? ` e mais ${nomes.length - 12}` : ''}.`);
    } else if (!f.setor) {
      // Compara itens por pessoa: setor grande sempre recebe mais no total.
      const pessoas = new Map();
      for (const c of g.colabs()) { const s = String(c.setor || '').trim(); if (s && c.ativo !== false) pessoas.set(s, (pessoas.get(s) || 0) + 1); }
      const set = somaPor(L, (x) => x.setor).filter(([s]) => s !== 'Sem setor' && s !== 'Sem colaborador' && (pessoas.get(s) || 0) >= 2)
        .map(([s, q]) => [s, q / pessoas.get(s), pessoas.get(s)]).sort((a, b) => b[1] - a[1]);
      if (set.length > 1) {
        const media = set.reduce((s, [, pp, n]) => s + pp * n, 0) / set.reduce((s, [, , n]) => s + n, 0);
        const [nm, pp, n] = set[0], r = pp / media;
        out.push(r >= 1.3 ? `Por pessoa, o setor <b>${esc(nm)}</b> recebe <b>${fmt(r, 1)}×</b> a média: ${fmt(pp, 1)} itens por colaborador (${fmt(n)} ${n === 1 ? 'pessoa' : 'pessoas'}).` : `Por pessoa, os setores recebem parecido: o maior, <b>${esc(nm)}</b>, fica em ${fmt(pp, 1)} itens por colaborador.`);
      }
    }
    const meses = somaPor(L, (x) => x.d.getUTCFullYear() * 100 + x.d.getUTCMonth()).sort((a, b) => a[0] - b[0]);
    if (meses.length > 1) {
      const [ma, qa] = meses[meses.length - 1], [mb, qb] = meses[meses.length - 2];
      const nome = (k) => `${MESES[k % 100]}/${Math.floor(k / 100)}`;
      const v = qb ? Math.round(((qa - qb) / qb) * 100) : 0;
      out.push(v === 0 ? `<b>${nome(ma)}</b> repetiu o volume de ${nome(mb)} (${fmt(qa)} itens).` : `<b>${nome(ma)}</b> está <b>${Math.abs(v)}% ${v > 0 ? 'acima' : 'abaixo'}</b> de ${nome(mb)} (${fmt(qa)} contra ${fmt(qb)} itens).`);
    }
    const sem = new Array(7).fill(0); L.forEach((x) => { sem[x.d.getUTCDay()] += x.q; });
    const dTop = sem.indexOf(Math.max(...sem));
    if (itens) out.push(`<b>${SEMANA[dTop].charAt(0).toUpperCase() + SEMANA[dTop].slice(1)}</b> é o dia que mais sai EPI: ${pct(sem[dTop], itens)}% dos itens.`);
    const resp = somaPor(L, (x) => x.resp).filter(([r]) => r !== '—');
    if (resp.length > 1 && !f.resp) out.push(`<b>${esc(resp[0][0])}</b> fez ${pct(resp[0][1], itens)}% das entregas de itens neste recorte.`);
    // Quem está ativo e não recebe nada há mais de 90 dias (olhando todo o histórico).
    if (!f.colab) {
      const ultima = new Map();
      for (const m of g.todas()) { const d = dataDe(m.data); if (d && m.colaborador_id) ultima.set(m.colaborador_id, Math.max(ultima.get(m.colaborador_id) || 0, d.getTime())); }
      const hoje = Date.now();
      const parados = g.colabs().filter((c) => c.ativo !== false && !c.afastado && (!f.setor || String(c.setor || '').trim() === f.setor) && ultima.has(c.id) && hoje - ultima.get(c.id) > 90 * DIA);
      if (parados.length) out.push(`<b>${fmt(parados.length)}</b> ${parados.length === 1 ? 'colaborador ativo não recebe' : 'colaboradores ativos não recebem'} nada há mais de 90 dias${parados.length <= 3 ? `: ${parados.map((c) => esc(c.nome)).join(', ')}` : ''}.`);
    }
    return out.slice(0, 6);
  }

  // ---- Linha do tempo (com pincel para escolher o trecho) ----
  function grupos(L) {
    const span = (L[L.length - 1].t - L[0].t) / DIA;
    const e = escala === 'auto' ? (span > 150 ? 'mes' : span > 35 ? 'semana' : 'dia') : escala;
    const chave = e === 'mes' ? (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) : e === 'semana' ? (d) => segunda(d).getTime() : (d) => d.getTime();
    const prox = e === 'mes' ? (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); } : e === 'semana' ? (t) => t + 7 * DIA : (t) => t + DIA;
    const m = new Map(), n = new Map();
    for (const x of L) { const k = chave(x.d); m.set(k, (m.get(k) || 0) + x.q); n.set(k, (n.get(k) || 0) + 1); }
    const ks = []; for (let t = chave(L[0].d); t <= chave(L[L.length - 1].d); t = prox(t)) ks.push(t);
    const rot = (t) => { const d = new Date(t); return e === 'mes' ? `${MESES[d.getUTCMonth()]}/${String(d.getUTCFullYear()).slice(2)}` : curto(d); };
    return { e, ks, fimDe: (t) => prox(t) - 1, rot, itens: ks.map((k) => m.get(k) || 0), entregas: ks.map((k) => n.get(k) || 0) };
  }
  function opcoesBase() {
    return {
      responsive: true, maintainAspectRatio: false, animation: { duration: 650, easing: 'easeOutCubic' },
      plugins: { legend: { display: false }, tooltip: { backgroundColor: 'rgba(10,14,19,.96)', borderColor: 'rgba(255,121,0,.45)', borderWidth: 1, titleColor: '#fff', bodyColor: '#DDE3E9', padding: 10, cornerRadius: 10, titleFont: { family: 'Inter', weight: '700' }, bodyFont: { family: 'Inter' } } },
      scales: {
        x: { grid: { color: 'rgba(178,191,205,.06)' }, ticks: { color: '#8D97A2', font: { family: 'Inter', size: 11 } }, border: { display: false } },
        y: { grid: { color: 'rgba(178,191,205,.06)' }, ticks: { color: '#8D97A2', font: { family: 'Inter', size: 11 }, precision: 0 }, border: { display: false }, beginAtZero: true }
      }
    };
  }
  function graficoTempo(L) {
    const cv = $('[data-pdin-tempo]'); if (!cv || !window.Chart) return;
    const G = grupos(L), ctx = cv.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, cv.parentElement.clientHeight || 260);
    grad.addColorStop(0, 'rgba(255,121,0,.42)'); grad.addColorStop(1, 'rgba(255,121,0,0)');
    const o = opcoesBase();
    o.interaction = { mode: 'index', intersect: false };
    o.plugins.tooltip.callbacks = { title: (it) => (G.e === 'semana' ? `Semana de ${G.rot(G.ks[it[0].dataIndex])}` : G.rot(G.ks[it[0].dataIndex])), label: (c) => ` ${fmt(c.parsed.y)} ${c.datasetIndex ? 'entregas' : 'itens'}` };
    o.plugins.legend = { display: true, position: 'top', align: 'end', labels: { color: '#AEB8C2', boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { family: 'Inter', size: 11 } } };
    graficos.tempo = new Chart(cv, {
      type: 'line',
      data: { labels: G.ks.map(G.rot), datasets: [
        { label: 'Itens', data: G.itens, borderColor: '#FF7900', backgroundColor: grad, fill: true, cubicInterpolationMode: 'monotone', borderWidth: 2.5, pointRadius: G.ks.length > 40 ? 0 : 3, pointHoverRadius: 6, pointBackgroundColor: '#FF7900' },
        { label: 'Entregas', data: G.entregas, borderColor: '#5AA9FF', backgroundColor: 'transparent', cubicInterpolationMode: 'monotone', borderWidth: 1.6, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 5 }
      ] },
      options: o
    });
    pincel(cv, G);
  }
  function pincel(cv, G) {
    const box = cv.parentElement, p = $('[data-pdin-pincel]', box), ch = graficos.tempo;
    let x0 = null;
    const xRel = (e) => e.clientX - box.getBoundingClientRect().left;
    const idx = (x) => { const v = ch.scales.x.getValueForPixel(x); return Math.max(0, Math.min(G.ks.length - 1, Math.round(v))); };
    cv.onpointerdown = (e) => { x0 = xRel(e); p.hidden = false; p.style.left = x0 + 'px'; p.style.width = '0px'; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = (e) => { if (x0 == null) return; const x = xRel(e); p.style.left = Math.min(x, x0) + 'px'; p.style.width = Math.abs(x - x0) + 'px'; };
    cv.onpointerup = (e) => {
      if (x0 == null) return;
      const x1 = xRel(e), a = Math.min(x0, x1), b = Math.max(x0, x1); x0 = null; p.hidden = true;
      if (b - a < 8) { // clique simples: filtra só aquele ponto
        const i = idx(a); f.periodo = [G.ks[i], G.fimDe(G.ks[i])];
      } else { const i = idx(a), j = idx(b); f.periodo = [G.ks[i], G.fimDe(G.ks[j])]; }
      desenhar(false);
    };
  }

  // ---- Barras / rosca ----
  function barras(sel, dados, cor, chaveFiltro) {
    const cv = $(sel); if (!cv || !window.Chart) return null;
    const o = opcoesBase();
    o.indexAxis = 'y';
    o.scales.y.grid = { display: false };
    o.scales.y.ticks = { color: '#DDE3E9', font: { family: 'Inter', size: 12 }, callback: function (v) { const t = this.getLabelForValue(v); return t.length > 26 ? t.slice(0, 25) + '…' : t; } };
    o.plugins.tooltip.callbacks = { label: (c) => ` ${fmt(c.parsed.x)} itens` };
    o.onClick = (_, els) => { if (!els.length) return; f[chaveFiltro] = dados[els[0].index][0]; desenhar(false); };
    o.onHover = (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; };
    return new Chart(cv, {
      type: 'bar',
      data: { labels: dados.map(([n]) => n), datasets: [{ data: dados.map(([, q]) => q), backgroundColor: (c) => { const a = c.chart.chartArea; if (!a) return cor; const gr = c.chart.ctx.createLinearGradient(a.left, 0, a.right, 0); gr.addColorStop(0, cor + '55'); gr.addColorStop(1, cor); return gr; }, borderRadius: 6, borderSkipped: false, barThickness: 'flex', maxBarThickness: 22 }] },
      options: o
    });
  }
  const graficoEpis = (L) => { graficos.epis = barras('[data-pdin-epis]', somaPor(L, (x) => x.epi).slice(0, 10), '#FF7900', 'epi'); };
  const graficoResp = (L) => { graficos.resp = barras('[data-pdin-resp]', somaPor(L, (x) => x.resp).slice(0, 8), '#5AA9FF', 'resp'); };
  function graficoSetores(L) {
    const cv = $('[data-pdin-setores]'); if (!cv || !window.Chart) return;
    let dados = somaPor(L, (x) => x.setor);
    if (dados.length > 8) { const resto = dados.slice(7).reduce((s, [, q]) => s + q, 0); dados = [...dados.slice(0, 7), ['Outros', resto]]; }
    const total = dados.reduce((s, [, q]) => s + q, 0);
    graficos.setores = new Chart(cv, {
      type: 'doughnut',
      data: { labels: dados.map(([n]) => n), datasets: [{ data: dados.map(([, q]) => q), backgroundColor: (() => { let k = 0; return dados.map(([n]) => (n === 'Sem setor' || n === 'Sem colaborador' ? '#4A5562' : n === 'Outros' ? '#6B7683' : PALETA[k++ % PALETA.length])); })(), borderColor: 'rgba(9,13,18,1)', borderWidth: 3, hoverOffset: 10 }] },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '68%', animation: { animateRotate: true, duration: 800 },
        plugins: {
          legend: { position: 'right', labels: { color: '#DDE3E9', boxWidth: 10, boxHeight: 10, usePointStyle: true, padding: 10, font: { family: 'Inter', size: 12 }, generateLabels: (c) => c.data.labels.map((l, i) => ({ text: `${l}  ${pct(c.data.datasets[0].data[i], total)}%`, fillStyle: c.data.datasets[0].backgroundColor[i], strokeStyle: 'transparent', fontColor: '#DDE3E9', index: i, pointStyle: 'circle' })) },
            onClick: (_, it) => { const n = dados[it.index][0]; if (n !== 'Outros') { f.setor = n; desenhar(false); } } },
          tooltip: opcoesBase().plugins.tooltip
        },
        onClick: (_, els) => { if (!els.length) return; const n = dados[els[0].index][0]; if (n !== 'Outros') { f.setor = n; desenhar(false); } },
        onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; }
      }
    });
    graficos.setores.options.plugins.tooltip.callbacks = { label: (c) => ` ${fmt(c.parsed)} itens · ${pct(c.parsed, total)}%` };
  }

  // Aviso de cadastro: quem recebeu EPI sem ter setor.
  function semSetor(L) {
    if (f.setor) return '';
    const n = new Set(L.filter((x) => x.setor === 'Sem setor' && x.colab).map((x) => x.colab)).size;
    return n ? `<button type="button" class="pdin-semsetor" data-pdin-semsetor><i data-lucide="user-x"></i>${fmt(n)} ${n === 1 ? 'colaborador está' : 'colaboradores estão'} sem setor no cadastro<span>ver quem</span></button>` : '';
  }

  // ---- Mapa de calor (dias da semana × semanas) ----
  function calor(L) {
    const fim = segunda(L[L.length - 1].d).getTime(), ini = Math.max(segunda(L[0].d).getTime(), fim - 25 * 7 * DIA);
    const m = new Map(); for (const x of L) if (x.t >= ini) m.set(x.t, (m.get(x.t) || 0) + x.q);
    const max = Math.max(1, ...m.values());
    const semanas = []; for (let t = ini; t <= fim; t += 7 * DIA) semanas.push(t);
    const cel = (t, lin, col) => {
      const q = m.get(t) || 0, n = q ? 0.18 + 0.82 * Math.sqrt(q / max) : 0, d = new Date(t);
      return `<span class="pdin-cel${q ? '' : ' is-zero'}" style="--n:${n.toFixed(3)};grid-row:${lin};grid-column:${col}" title="${br(d)} · ${SEMANA[d.getUTCDay()]}: ${fmt(q)} ${q === 1 ? 'item' : 'itens'}"></span>`;
    };
    const ordem = [1, 2, 3, 4, 5, 6, 0];
    const meses = semanas.map((t, i) => { const d = new Date(t); return i === 0 || d.getUTCDate() <= 7 ? `<span style="grid-row:1;grid-column:${i + 2} / span 3">${MESES[d.getUTCMonth()]}</span>` : ''; }).join('');
    return `<div class="pdin-calor-grade" style="--sem:${semanas.length}">
      <div class="pdin-calor-meses">${meses}</div>
      ${ordem.map((w, r) => `<button type="button" class="pdin-calor-dia${f.dia === w ? ' is-on' : ''}" style="grid-row:${r + 2};grid-column:1" data-pdin-dia="${w}" title="Filtrar ${SEMANA[w]}">${SEM_CURTO[w]}</button>${semanas.map((s, c) => cel(s + ((w + 6) % 7) * DIA, r + 2, c + 2)).join('')}`).join('')}
    </div>
    <div class="pdin-calor-leg"><span>menos</span>${[0, .25, .5, .75, 1].map((n) => `<span class="pdin-cel${n ? '' : ' is-zero'}" style="--n:${n ? 0.18 + 0.82 * n : 0}"></span>`).join('')}<span>mais</span></div>`;
  }

  // ---- Top colaboradores com minilinha ----
  function topColabs(L) {
    const top = somaPor(L.filter((x) => x.colab), (x) => x.colab).slice(0, 8);
    if (!top.length) return '<p class="pdin-sub">Nenhuma entrega com colaborador neste recorte.</p>';
    const max = top[0]?.[1] || 1;
    const fimT = L[L.length - 1].d, iniT = L[0].d, mesesK = [];
    const nM = Math.max(2, Math.min(6, (fimT.getUTCFullYear() - iniT.getUTCFullYear()) * 12 + fimT.getUTCMonth() - iniT.getUTCMonth() + 1));
    for (let i = nM - 1; i >= 0; i--) mesesK.push(Date.UTC(fimT.getUTCFullYear(), fimT.getUTCMonth() - i, 1));
    const spark = (nome) => {
      const v = mesesK.map((k, i) => { const fimM = mesesK[i + 1] || Date.UTC(fimT.getUTCFullYear(), fimT.getUTCMonth() + 1, 1); return L.filter((x) => x.colab === nome && x.t >= k && x.t < fimM).reduce((s, x) => s + x.q, 0); });
      const mx = Math.max(1, ...v), pts = v.map((q, i) => `${(i / (nM - 1)) * 76 + 2},${22 - (q / mx) * 18}`).join(' ');
      return `<svg viewBox="0 0 80 24" class="pdin-spark" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="#FF9A3C" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/><circle cx="78" cy="${22 - (v[nM - 1] / mx) * 18}" r="2.4" fill="#FF7900"/></svg>`;
    };
    // Empate divide a posição (1, 1, 1, 4...).
    const pos = top.map(([, q]) => 1 + top.filter(([, o]) => o > q).length);
    const emp = (p) => pos.filter((x) => x === p).length > 1;
    return `<ol class="pdin-top-lista">${top.map(([n, q], i) => `<li><button type="button" data-pdin-colab="${esc(n)}" title="Filtrar ${esc(n)}">
      <span class="pdin-pos${pos[i] <= 3 ? ' is-p' + pos[i] : ''}"${emp(pos[i]) ? ` title="${pos[i]}º empatado"` : ''}>${pos[i]}${emp(pos[i]) ? '<sup>=</sup>' : ''}</span>
      <span class="pdin-top-nome"><b>${esc(n)}</b><span class="pdin-top-barra"><i style="width:${Math.max(4, (q / max) * 100)}%"></i></span></span>
      ${spark(n)}<strong>${fmt(q)}</strong></button></li>`).join('')}</ol>`;
  }

  // ---- Eventos ----
  function ligar(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.matches('[data-pdin-fechar]')) return fechar();
      if (b.dataset.pdinTira) { delete f[b.dataset.pdinTira]; return desenhar(false); }
      if (b.matches('[data-pdin-limpa]')) { f = {}; return desenhar(false); }
      if (b.dataset.pdinEscala) { escala = b.dataset.pdinEscala; return desenhar(false); }
      if (b.dataset.pdinDia != null) { const w = Number(b.dataset.pdinDia); if (f.dia === w) delete f.dia; else f.dia = w; return desenhar(false); }
      if (b.matches('[data-pdin-semsetor]')) { f.setor = 'Sem setor'; return desenhar(false); }
      if (b.dataset.pdinColab) { f.colab = b.dataset.pdinColab; return desenhar(false); }
      if (b.matches('[data-pdin-png]')) return exportar('png', b);
      if (b.matches('[data-pdin-pdf]')) return exportar('pdf', b);
    });
  }
  async function exportar(tipo, b) {
    if (!window.html2canvas) return;
    const alvo = $('[data-pdin-corpo]'), txt = b.innerHTML;
    b.disabled = true; b.textContent = 'Gerando…';
    try {
      const cv = await window.html2canvas(alvo, { backgroundColor: '#070B10', scale: 1.5, useCORS: true, windowWidth: alvo.scrollWidth, windowHeight: alvo.scrollHeight, height: alvo.scrollHeight, y: 0 });
      const nome = `painel-dinamico-${new Date().toISOString().slice(0, 10)}`;
      if (tipo === 'png') {
        const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = nome + '.png'; a.click();
      } else if (window.jspdf?.jsPDF) {
        const pdf = new window.jspdf.jsPDF({ orientation: cv.width > cv.height ? 'landscape' : 'portrait', unit: 'px', format: [cv.width, cv.height] });
        pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, cv.width, cv.height);
        pdf.save(nome + '.pdf');
      }
    } catch (e) { console.error('[Painel Dinâmico]', e); alert('Não foi possível gerar o arquivo.'); }
    finally { b.disabled = false; b.innerHTML = txt; icons(); }
  }
  // Redesenha os gráficos quando muda o tamanho da janela (ou entra/sai da tela cheia).
  let tRes = null;
  window.addEventListener('resize', () => { if (!aberto) return; clearTimeout(tRes); tRes = setTimeout(() => desenhar(false), 250); });
})();
