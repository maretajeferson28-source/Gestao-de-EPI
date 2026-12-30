// Página "Pendências": conformidade do cadastro em roscas e, embaixo, cada
// pendência com a lista do que falta e o botão para a tela onde se resolve.
// A bolinha no menu conta as pendências graves (C.A. vencido e estoque crítico).
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const db = () => { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } };
  const isAdmin = () => { try { return typeof window.epiPode === 'function' ? window.epiPode('pendencias.consultar') : currentIsAdmin === true; } catch (_) { return false; } };
  const LISTAS = { collaborators: () => collaborators, epiCatalog: () => epiCatalog, epiVariants: () => epiVariants, movements: () => movements };
  const lista = (nome) => { try { const v = LISTAS[nome](); return Array.isArray(v) ? v : []; } catch (_) { return []; } };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => new Intl.NumberFormat('pt-BR').format(Number(n) || 0);
  const hoje = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const dataBR = (iso) => { const [y, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${y}` : ''; };
  const isoDeBR = (br) => { const [d, m, y] = String(br || '').split('/'); return y ? `${y}-${m}-${d}` : String(br || '').slice(0, 10); };
  const diasDesde = (iso) => Math.round((new Date(hoje()) - new Date(String(iso).slice(0, 10))) / 86400000);
  const normCa = (c) => { const t = String(c || '').trim(); if (!t || /^n\/?a$/i.test(t)) return ''; return /^CI-/i.test(t) ? t.toUpperCase() : t.replace(/\D+/g, ''); };
  const COR = { vermelho: '#ef4444', amarelo: '#f5b301', verde: '#22c55e' };
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });

  // Dados que não ficam nas listas do app.
  let extras = null, buscando = null;
  async function carregarExtras() {
    const c = db();
    if (!c) return null;
    const [termos, estoque, fila, ordens] = await Promise.all([
      c.from('termos_epi').select('colaborador_id'),
      c.rpc('epi_stock_por_item', { p_busca: '' }),
      c.from('entregas_programadas').select('id,data_prevista,colaborador_id').eq('status', 'programada').order('data_prevista'),
      c.from('ordens_servico').select('funcao,epis').eq('ativo', true)
    ]);
    return {
      termos: new Set((termos.data || []).map((t) => t.colaborador_id)),
      estoque: (estoque.data || []).filter((i) => Number(i.saldo) <= 0 || Number(i.tam_zerados) > 0 || Number(i.tam_baixos) > 0 || (i.minimo != null && Number(i.saldo) <= Number(i.minimo))),
      fila: fila.data || [],
      ordens: ordens.data || []
    };
  }

  function calcular(x) {
    const ativos = lista('collaborators').filter((c) => c.ativo !== false);
    const variantes = lista('epiVariants').filter((v) => v.ativo !== false);
    const epis = lista('epiCatalog').filter((e) => e.ativo !== false);
    const movs = lista('movements');
    const nomeEpi = (id) => lista('epiCatalog').find((e) => e.id === id)?.nome || '—';
    const nomeColab = (id) => lista('collaborators').find((c) => c.id === id)?.nome || '—';
    const funcao = (c) => c.funcao || c.cargo || '—';

    const vencidos = variantes.filter((v) => v.data_validade && String(v.data_validade).slice(0, 10) < hoje())
      .map((v) => ({ epi: nomeEpi(v.epi_id), ca: v.ca, apelido: v.apelido, validade: v.data_validade }));
    // Quem não usa EPI (diretoria, financeiro) não deve termo nem O.S.; afastado assina quando voltar.
    const usamEpi = ativos.filter((c) => c.nao_usa_epi !== true);
    const cobraTermo = usamEpi.filter((c) => c.afastado !== true || x.termos.has(c.id));
    const semTermo = cobraTermo.filter((c) => !x.termos.has(c.id));
    const semOs = usamEpi.filter((c) => !c.os_id);
    const comCa = new Set(variantes.map((v) => v.epi_id));
    const episSemCa = epis.filter((e) => !comCa.has(e.id));
    const cadastrados = new Set(variantes.map((v) => normCa(v.ca)));
    const porCa = new Map();
    for (const m of movs) {
      const ca = normCa(m.ca);
      if (!ca || cadastrados.has(ca)) continue;
      const g = porCa.get(ca) || { ca, epi: m.epi, qtd: 0, ultima: '' };
      g.qtd += Number(m.quantidade) || 0;
      const d = isoDeBR(m.data);
      if (d > g.ultima) g.ultima = d;
      porCa.set(ca, g);
    }
    const foraDoApp = new Map();
    for (const o of x.ordens) for (const i of o.epis || []) {
      if (i.epi_id) continue;
      const k = String(i.descricao).trim().toLowerCase();
      const g = foraDoApp.get(k) || { item: i.descricao, funcoes: new Set() };
      g.funcoes.add(o.funcao);
      foraDoApp.set(k, g);
    }
    const semNome = movs.filter((m) => !m.colaborador_id);

    // Tabelas de gente no PC: o que ajuda a decidir por quem começar.
    const ultimo = new Map();
    for (const m of movs) {
      if (!m.colaborador_id || !m.epi_id) continue; // sem epi_id = uniforme, não é EPI
      const d = isoDeBR(m.data), u = ultimo.get(m.colaborador_id);
      if (!u || d > u.data) ultimo.set(m.colaborador_id, { data: d, epi: m.epi });
    }
    const chave = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const funcoesComOs = new Set(x.ordens.map((o) => chave(o.funcao)));
    const pessoa = (c) => ({ id: c.id, nome: c.nome, matricula: c.matricula, funcao: funcao(c), setor: c.afastado === true ? 'Afastado' : c.setor,
      admissao: c.data_admissao, ultimo: ultimo.get(c.id) || null, termo: x.termos.has(c.id), temOs: funcoesComOs.has(chave(funcao(c))) });
    const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
    const gTermo = semTermo.map(pessoa).sort((a, b) => (b.ultimo?.data || '').localeCompare(a.ultimo?.data || '') || porNome(a, b));
    const gOs = semOs.map(pessoa).sort((a, b) => b.temOs - a.temOs || porNome(a, b));
    const jaReceberam = gTermo.filter((p) => p.ultimo).length, osPronta = gOs.filter((p) => p.temOs).length;

    return {
      conf: [
        { t: 'Termo assinado', feito: cobraTermo.length - semTermo.length, total: cobraTermo.length, un: 'colaboradores', alvo: 'pTermo' },
        { t: 'OS ligada', feito: usamEpi.length - semOs.length, total: usamEpi.length, un: 'colaboradores', alvo: 'pOs' },
        { t: 'EPIs com C.A.', feito: epis.length - episSemCa.length, total: epis.length, un: 'EPIs', alvo: 'pEpiSemCa' },
        { t: 'Entregas com nome', feito: movs.length - semNome.length, total: movs.length, un: 'entregas', alvo: 'pSemNome' }
      ],
      secoes: [
        { id: 'pVencidos', tom: 'vermelho', icone: 'shield-alert', titulo: 'C.A. e C.I. vencidos em uso', ok: 'Nenhum C.A. ou C.I. vencido',
          dica: 'EPI com C.A. vencido não pode ser entregue. Cadastre o C.A. novo e desative o vencido.', ir: 'estoque', rot: 'Abrir Estoque',
          cab: ['EPI', 'C.A.', 'Validade', ''], linhas: vencidos.map((v) => [v.epi + (v.apelido ? ` · ${v.apelido}` : ''), v.ca, dataBR(v.validade), `<em class="pd-tag is-vermelho">vencido há ${fmt(diasDesde(v.validade))} dias</em>`]) },
        { id: 'pEstoque', tom: 'vermelho', icone: 'package-x', titulo: 'Estoque no mínimo ou zerado', ok: 'Estoque em dia',
          dica: 'Faça o pedido antes que falte na hora da entrega.', ir: 'estoque', rot: 'Abrir Estoque',
          cab: ['EPI', 'Em estoque', 'Mínimo'], linhas: x.estoque.map((i) => [i.nome + (Number(i.tam_zerados) > 0 ? ` · ${fmt(i.tam_zerados)} tam. zerado(s)` : '') + (Number(i.tam_baixos) > 0 ? ` · ${fmt(i.tam_baixos)} tam. acabando` : ''), fmt(i.saldo), i.minimo == null ? '—' : fmt(i.minimo)]) },
        { id: 'pTermo', tom: 'vermelho', icone: 'file-signature', titulo: 'Colaboradores sem termo assinado', ok: 'Todos com termo assinado',
          dica: 'Sem o termo o app bloqueia a entrega. A coleta é no celular, na aba Termo.', ir: 'colaboradores', rot: 'Abrir Colaboradores',
          pessoas: gTermo, dicaPc: jaReceberam ? `${fmt(jaReceberam)} já ${jaReceberam === 1 ? 'recebeu' : 'receberam'} EPI: comece por aí. A coleta é no celular, na aba Termo.` : '',
          nomes: semTermo.map((c) => ({ nome: c.nome, sub: funcao(c) })) },
        { id: 'pOs', tom: 'amarelo', icone: 'clipboard-list', titulo: 'Ativos sem ordem de serviço', ok: 'Todos com OS ligada',
          dica: 'Sem OS o botão "OS" do Programar fica apagado para a pessoa.', ir: 'colaboradores', rot: 'Abrir Colaboradores',
          pessoas: gOs, dicaPc: osPronta ? `${fmt(osPronta)} ${osPronta === 1 ? 'é' : 'são'} de função que já tem O.S. pronta: só falta ligar na pessoa.` : '',
          nomes: semOs.map((c) => ({ nome: c.nome, sub: funcao(c) })) },
        { id: 'pCaSemCadastro', tom: 'amarelo', icone: 'badge-help', titulo: 'C.A. entregues sem cadastro', ok: 'Todo C.A. entregue está cadastrado',
          dica: 'Esses C.A. aparecem nas entregas, mas não existem no prontuário do EPI.', ir: 'epis', rot: 'Abrir EPIs',
          cab: ['C.A.', 'EPI nas entregas', 'Itens', 'Última'], linhas: [...porCa.values()].sort((a, b) => b.qtd - a.qtd).map((g) => [g.ca, g.epi || '—', fmt(g.qtd), dataBR(g.ultima)]) },
        { id: 'pEpiSemCa', tom: 'amarelo', icone: 'hard-hat', titulo: 'EPIs sem C.A.', ok: 'Todo EPI tem C.A.',
          dica: 'Item sem C.A. usa código interno (CI) quando não for EPI certificado.', ir: 'epis', rot: 'Abrir EPIs',
          nomes: episSemCa.map((e) => ({ nome: e.nome })) },
        { id: 'pForaDoApp', tom: 'amarelo', icone: 'footprints', titulo: 'Itens exigidos nas OS que o app não tem', ok: 'OS cobertas pelo app',
          dica: 'Cadastre o EPI no app para ele entrar no "Usar na entrega" da OS.', ir: 'epis', rot: 'Abrir EPIs',
          cab: ['Item da OS', 'Funções'], linhas: [...foraDoApp.values()].map((g) => [g.item, [...g.funcoes].join(', ')]) },
        { id: 'pFila', tom: 'amarelo', icone: 'list-checks', titulo: 'Entregas esperando na fila', ok: 'Fila vazia',
          dica: 'Programadas no PC e ainda não confirmadas no celular.', ir: 'programar', rot: 'Abrir Programar',
          cab: ['Colaborador', 'Para'], linhas: x.fila.map((f) => [nomeColab(f.colaborador_id), dataBR(f.data_prevista)]) },
        { id: 'pSemNome', tom: 'amarelo', icone: 'user-x', titulo: 'Entregas sem colaborador', ok: 'Todas as entregas têm nome',
          dica: 'Entregas sem cadastro de quem recebeu (nome só escrito, ou sem nome na ficha).', ir: 'movimentacoes', rot: 'Abrir Movimentações',
          cab: ['Data', 'EPI / Item', 'Qtd.', 'Nome na ficha'], linhas: [...semNome].sort((a, b) => isoDeBR(b.data).localeCompare(isoDeBR(a.data))).map((m) => [m.data || '—', m.epi || '—', fmt(m.quantidade), m.colaborador || '—']) }
      ]
    };
  }

  const tamanho = (s) => s.linhas ? s.linhas.length : s.nomes ? s.nomes.length : s.contagem || 0;

  function rosca(c) {
    const p = c.total ? Math.round((c.feito / c.total) * 100) : 100;
    const cor = p >= 90 ? COR.verde : p >= 40 ? COR.amarelo : COR.vermelho;
    const r = 40, volta = 2 * Math.PI * r, falta = Math.max(0, c.total - c.feito);
    return `<button type="button" class="pd-rosca" data-rolar="${c.alvo}" style="--c:${cor}">
      <div class="pd-rosca-graf"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${r}" class="fundo"/>
        <circle cx="50" cy="50" r="${r}" class="valor" stroke-dasharray="${(volta * p) / 100} ${volta}"/></svg><b>${p}%</b></div>
      <strong>${esc(c.t)}</strong><small>${falta ? `faltam <em>${fmt(falta)}</em> ${c.un}` : 'tudo em dia'}</small></button>`;
  }

  function secao(s) {
    const n = tamanho(s);
    let corpo = '';
    if (s.linhas) {
      corpo = `<table class="pd-tabela"><thead><tr>${s.cab.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>${s.linhas.map((l) => `<tr>${l.map((v, i) => `<td>${i === l.length - 1 && String(v).startsWith('<em') ? v : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    } else if (s.nomes) {
      corpo = `<ul class="pd-nomes">${s.nomes.map((x) => `<li><strong>${esc(x.nome)}</strong>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</li>`).join('')}</ul>`;
    }
    const longo = n > 8;
    return `<section class="panel pd-secao${longo ? ' is-recolhida' : ''}" id="${s.id}" style="--c:${COR[s.tom]}">
      <header><span class="pd-icone"><i data-lucide="${s.icone}"></i></span>
        <div><h3><b>${fmt(n)}</b>${esc(s.titulo)}</h3><p>${esc(s.dica)}</p></div>
        <button type="button" class="btn pd-ir" data-ir="${s.ir}">${esc(s.rot)}<i data-lucide="chevron-right"></i></button></header>
      ${corpo ? `<div class="pd-corpo">${corpo}</div>${longo ? `<button type="button" class="pd-mais" data-expandir>Mostrar todos (${fmt(n)})</button>` : ''}` : ''}
    </section>`;
  }

  // ---- PC: cabeçalho, 6 cartões de KPI que servem de seletor e a lista do
  // cartão escolhido numa tabela-cartão (mesma identidade de Notas / EPIs). ----
  const GRUPOS = [
    { id: 'vencidos', cor: 'red', icone: 'shield-alert', rot: 'C.A. vencidos', secoes: ['pVencidos'], sub: (n) => (n ? `${n === 1 ? 'C.A.' : 'C.A.s'} a trocar` : 'nenhum') },
    { id: 'estoque', cor: 'orange', icone: 'package-x', rot: 'Estoque crítico', secoes: ['pEstoque'], sub: (n) => (n ? `${n === 1 ? 'item' : 'itens'} a repor` : 'em dia') },
    { id: 'termo', cor: 'purple', icone: 'file-signature', rot: 'Termos', secoes: ['pTermo'], conf: 0, sub: () => 'em dia' },
    { id: 'os', cor: 'blue', icone: 'clipboard-list', rot: 'Ordens de serviço', secoes: ['pOs', 'pForaDoApp'], conf: 1, sub: () => 'em dia' },
    { id: 'cadastro', cor: 'yellow', icone: 'hard-hat', rot: 'Cadastro de EPI', secoes: ['pCaSemCadastro', 'pEpiSemCa'], conf: 2, sub: () => 'em dia' },
    { id: 'entregas', cor: 'green', icone: 'list-checks', rot: 'Entregas', secoes: ['pFila', 'pSemNome'], conf: 3, sub: () => 'em dia' }
  ];
  const ROTULO_CURTO = { pOs: 'Sem O.S.', pForaDoApp: 'Itens da O.S. fora do app', pCaSemCadastro: 'C.A. sem cadastro', pEpiSemCa: 'EPI sem C.A.', pFila: 'Na fila', pSemNome: 'Sem colaborador' };
  // ---- Tabela de gente (Termos e O.S.): foto, função, último EPI e situação ----
  const iniciais = (nome) => { const p = String(nome || '').trim().split(/\s+/).filter(Boolean); return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toLocaleUpperCase('pt-BR') || 'C'; };
  const haTempo = (iso) => {
    const d = diasDesde(iso);
    if (!(d >= 0)) return '';
    if (d < 31) return d === 0 ? 'hoje' : `há ${d} ${d === 1 ? 'dia' : 'dias'}`;
    const m = Math.floor(d / 30.44);
    if (m < 12) return `há ${m} ${m === 1 ? 'mês' : 'meses'}`;
    const a = Math.floor(d / 365.25) || 1;
    return `há ${a} ${a === 1 ? 'ano' : 'anos'}`;
  };
  const duas = (a, b, apagado) => `<span class="pnd-l1${apagado ? ' is-apagado' : ''}" title="${esc(a)}">${esc(a)}</span>${b ? `<span class="pnd-l2">${esc(b)}</span>` : ''}`;
  const selo = (cls, icone, txt) => `<span class="pnd-selo ${cls}"><i data-lucide="${icone}"></i>${esc(txt)}</span>`;
  const CAB_GENTE = {
    pTermo: ['Colaborador', 'Função', 'Admissão', 'Último EPI recebido', 'Situação'],
    pOs: ['Colaborador', 'Função', 'Termo', 'Último EPI recebido', 'O.S. da função']
  };
  function linhaGente(p, secaoId) {
    const os = secaoId === 'pOs';
    const terceira = os
      ? (p.termo ? selo('is-ok', 'check', 'Assinado') : selo('is-alerta', 'clock-3', 'Pendente'))
      : (p.admissao ? duas(dataBR(p.admissao), haTempo(p.admissao)) : duas('—', '', true));
    const fim = os
      ? (p.temOs ? selo('is-azul', 'file-check', 'Pronta, falta ligar') : selo('is-neutro', 'file-plus', 'Falta criar'))
      : (p.ultimo ? selo('is-alerta', 'triangle-alert', 'Já recebeu EPI') : selo('is-neutro', 'minus', 'Sem entregas'));
    return `<tr data-pnd-pessoa="${esc(p.id)}" tabindex="0" aria-label="Abrir a ficha de ${esc(p.nome)}">
      <td><div class="g-employee-person"><span class="g-employee-avatar" data-pnd-foto="${esc(p.id)}" aria-hidden="true">${esc(iniciais(p.nome))}</span>
        <span class="pnd-quem">${duas(p.nome, p.matricula ? `Mat. ${p.matricula}` : '')}</span></div></td>
      <td>${duas(p.funcao, p.setor)}</td>
      <td>${terceira}</td>
      <td>${p.ultimo ? duas(p.ultimo.epi, `${dataBR(p.ultimo.data)} · ${haTempo(p.ultimo.data)}`) : duas('Nada entregue ainda', '', true)}</td>
      <td>${fim}</td></tr>`;
  }
  // Foto do termo no lugar das iniciais (links já pedidos por colab-painel.js).
  function porFotos() {
    document.querySelectorAll('.pnd [data-pnd-foto]:not(.tem-foto)').forEach((el) => {
      const url = window.EPI_COLAB_PAINEL?.foto?.(el.dataset.pndFoto);
      if (!url) return;
      const img = new Image();
      img.alt = '';
      img.onload = () => { el.textContent = ''; el.appendChild(img); el.classList.add('tem-foto'); };
      img.src = url;
    });
  }
  function abrirFicha(id) {
    document.querySelector('.nav [data-page="colaboradores"]')?.click();
    window.EPI_COLAB_PAINEL?.mostrar?.(id);
  }

  let grupoSel = null, secaoSel = {}, pag = 1, menos = 0;
  const noPc = () => window.matchMedia('(min-width:721px)').matches;

  function montarPc(pg) {
    let raiz = pg.querySelector('.pnd');
    if (raiz) return raiz;
    raiz = document.createElement('div');
    raiz.className = 'pnd';
    raiz.innerHTML = `
      <div class="estq-head pnd-head">
        <span class="estq-head-ic" aria-hidden="true"><i data-lucide="triangle-alert"></i></span>
        <h2>Pendências</h2>
        <p>O que falta para ficar em conformidade. Clique num cartão para ver a lista.</p>
      </div>
      <section class="kpi-grid estq-kpis pnd-kpis" data-pnd-kpis aria-label="Pendências por grupo"></section>
      <div class="pnd-barra" data-pnd-barra></div>
      <div class="epi-tab-wrap pnd-tab-wrap"><table class="epi-tab pnd-tab" data-pnd-tab></table></div>
      <footer class="g-employee-footer mov-rodape epi-rodape pnd-rodape" data-pnd-rodape></footer>`;
    pg.prepend(raiz);
    raiz.addEventListener('click', (e) => {
      const card = e.target.closest('[data-pnd-grupo]');
      if (card) { grupoSel = card.dataset.pndGrupo; pag = 1; desenhar(); return; }
      const chip = e.target.closest('[data-pnd-secao]');
      if (chip) { secaoSel[grupoSel] = chip.dataset.pndSecao; pag = 1; desenhar(); return; }
      const p = e.target.closest('[data-pnd-pagina]');
      if (p && !p.disabled) { pag = Number(p.dataset.pndPagina); desenhar(); return; }
      const gente = e.target.closest('[data-pnd-pessoa]');
      if (gente) { abrirFicha(gente.dataset.pndPessoa); return; }
      const ir = e.target.closest('[data-ir]');
      if (ir) document.querySelector(`.nav [data-page="${ir.dataset.ir}"]`)?.click();
    });
    raiz.addEventListener('keydown', (e) => {
      const card = e.target.closest('[data-pnd-grupo], [data-pnd-pessoa]');
      if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); card.click(); }
    });
    return raiz;
  }

  function porPagina(raiz, altFixa) {
    const wrap = raiz.querySelector('.pnd-tab-wrap');
    const topo = wrap && wrap.offsetParent ? wrap.getBoundingClientRect().top : 330;
    const tr = wrap && wrap.querySelector('tbody tr');
    const alt = altFixa || Math.max(34, (tr && tr.getBoundingClientRect().height) || 40);
    return Math.max(5, Math.floor((window.innerHeight - topo - 38 - 50 - 16) / alt) - menos);
  }

  function desenharPc(d) {
    const pg = document.querySelector('.page[data-page-content="pendencias"]');
    if (!pg) return;
    pg.classList.add('pnd-pronta');
    const raiz = montarPc(pg);
    const porId = Object.fromEntries(d.secoes.map((s) => [s.id, s]));
    const total = (g) => g.secoes.reduce((t, id) => t + tamanho(porId[id]), 0);
    // Abre no mais grave que tiver pendência.
    if (!grupoSel || !GRUPOS.some((g) => g.id === grupoSel)) grupoSel = (GRUPOS.find((g) => total(g) > 0) || GRUPOS[0]).id;

    raiz.querySelector('[data-pnd-kpis]').innerHTML = GRUPOS.map((g) => {
      const n = total(g), c = g.conf != null ? d.conf[g.conf] : null;
      const p = c ? (c.total ? Math.round((c.feito / c.total) * 100) : 100) : null;
      const sub = c ? `${p}% em dia` : g.sub(n);
      return `<article class="kpi-card kpi-card--${g.cor} pnd-kpi${g.id === grupoSel ? ' is-ativo' : ''}${n ? '' : ' is-zerado'}" data-pnd-grupo="${g.id}" role="button" tabindex="0" aria-pressed="${g.id === grupoSel}">
        <div class="kpi-card__icon" aria-hidden="true"><i data-lucide="${g.icone}"></i></div>
        <div class="kpi-card__body"><p class="kpi-card__label">${esc(g.rot)}</p>
          <div class="kpi-card__value-row"><strong class="kpi-card__value">${fmt(n)}</strong></div>
          <p class="kpi-card__sub">${esc(sub)}</p>
          ${p != null ? `<span class="pnd-barrinha" aria-hidden="true"><span style="width:${p}%"></span></span>` : ''}</div>
      </article>`;
    }).join('');

    const g = GRUPOS.find((x) => x.id === grupoSel);
    const secoes = g.secoes.map((id) => porId[id]);
    let s = porId[secaoSel[g.id]];
    if (!s || !g.secoes.includes(s.id)) s = secoes.find((x) => tamanho(x) > 0) || secoes[0];
    secaoSel[g.id] = s.id;

    // O problema por extenso fica fora do cartão: título + explicação, e a
    // chavinha quando o cartão junta dois tipos.
    raiz.querySelector('[data-pnd-barra]').innerHTML = `
      ${secoes.length > 1 ? `<div class="pnd-chips" role="tablist">${secoes.map((x) => `<button type="button" role="tab" class="pnd-chip${x.id === s.id ? ' is-ativo' : ''}" aria-selected="${x.id === s.id}" data-pnd-secao="${x.id}">${esc(ROTULO_CURTO[x.id] || x.titulo)} <b>${fmt(tamanho(x))}</b></button>`).join('')}</div>` : ''}
      <div class="pnd-problema" style="--tone:${({ red: '#F0444F', orange: '#FF7A1A', purple: '#AD79ED', blue: '#25A3F5', yellow: '#FFB800', green: '#1BD66A' })[g.cor]}">
        <h3><span class="pnd-problema-n">${fmt(tamanho(s))}</span>${esc(s.titulo)}</h3>
        <p>${esc(s.dicaPc || s.dica)}</p>
      </div>
      <button class="colab-novo epi-novo" type="button" data-ir="${s.ir}">${esc(s.rot)}<i data-lucide="arrow-right"></i></button>`;

    // Lista: tabelas viram linhas; listas de nomes viram tabela de 1–2 colunas.
    let cab, linhas;
    const gente = Boolean(s.pessoas?.length);
    if (gente) { cab = CAB_GENTE[s.id]; linhas = s.pessoas; }
    else if (s.linhas) { cab = s.cab; linhas = s.linhas; }
    else if (s.nomes) { const comSub = s.nomes.some((x) => x.sub); cab = comSub ? ['Colaborador', 'Função'] : ['EPI / Item']; linhas = s.nomes.map((x) => (comSub ? [x.nome, x.sub || '—'] : [x.nome])); }
    else { cab = ['']; linhas = []; }
    raiz.querySelector('[data-pnd-tab]').classList.toggle('is-gente', gente);
    const por = porPagina(raiz, gente ? 46 : 0);
    const paginas = Math.max(1, Math.ceil(linhas.length / por));
    if (pag > paginas) pag = paginas;
    const daPagina = linhas.slice((pag - 1) * por, pag * por);
    const celula = (v) => (String(v).startsWith('<em') ? v : esc(v));
    raiz.querySelector('[data-pnd-tab]').innerHTML = `
      <thead><tr>${cab.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${daPagina.map((l) => gente ? linhaGente(l, s.id) : `<tr>${l.map((v, i) => `<td>${i === 0 ? `<strong class="epi-tab-nome">${celula(v)}</strong>` : celula(v)}</td>`).join('')}</tr>`).join('')
        || `<tr><td colspan="${cab.length}" class="epi-tab-nada"><i data-lucide="circle-check"></i> ${esc(s.ok)}</td></tr>`}</tbody>`;

    let ini = Math.max(1, pag - 2); const fim = Math.min(paginas, ini + 4); ini = Math.max(1, fim - 4);
    let nums = '';
    for (let p = ini; p <= fim; p++) nums += `<button type="button" class="g-employee-page${p === pag ? ' is-current' : ''}" data-pnd-pagina="${p}"${p === pag ? ' aria-current="page"' : ''} aria-label="Página ${p}">${p}</button>`;
    raiz.querySelector('[data-pnd-rodape]').innerHTML = `<span class="g-employee-count">Exibindo ${fmt(daPagina.length)} de ${fmt(linhas.length)}</span>` + (paginas > 1 ? `<nav class="g-employee-pagination" aria-label="Páginas">
      <button type="button" class="g-employee-page" data-pnd-pagina="${pag - 1}"${pag <= 1 ? ' disabled' : ''} aria-label="Página anterior"><i data-lucide="chevron-left"></i></button>${nums}
      <button type="button" class="g-employee-page" data-pnd-pagina="${pag + 1}"${pag >= paginas ? ' disabled' : ''} aria-label="Próxima página"><i data-lucide="chevron-right"></i></button></nav>` : '');
    icons();
    porFotos();
    const c = document.querySelector('.content');
    if (c && pg.classList.contains('active') && c.scrollHeight > c.clientHeight + 1 && por > 5 && menos < 6) { menos++; desenharPc(d); }
  }

  function desenhar() {
    const box = $('pendConteudo');
    if (!box || !extras) return;
    const d = calcular(extras);
    if (noPc()) { desenharPc(d); marcarMenu(d); return; }
    const abertas = d.secoes.filter((s) => tamanho(s) > 0).sort((a, b) => (a.tom === b.tom ? 0 : a.tom === 'vermelho' ? -1 : 1));
    const emDia = d.secoes.filter((s) => !tamanho(s));
    box.innerHTML = `
      <div class="panel pd-conf"><div class="panel-head"><h3><i data-lucide="gauge"></i>Conformidade</h3><small>clique numa rosca para ver o que falta</small></div>
        <div class="pd-roscas">${d.conf.map(rosca).join('')}</div>
        ${emDia.length ? `<div class="pd-ok">${emDia.map((s) => `<span><i data-lucide="circle-check"></i>${esc(s.ok)}</span>`).join('')}</div>` : ''}</div>
      ${abertas.map(secao).join('')}`;
    icons();
    marcarMenu(d);
  }

  // Bolinha no menu: só o que é grave (C.A. vencido + estoque crítico).
  let ultimoResumo = null;
  function marcarMenu(d) {
    ultimoResumo = d.secoes.map((s) => ({ id: s.id, tom: s.tom, icone: s.icone, titulo: s.titulo, n: tamanho(s) }));
    window.dispatchEvent(new CustomEvent('epi:pendencias'));
    const graves = d.secoes.filter((s) => s.id === 'pVencidos' || s.id === 'pEstoque').reduce((t, s) => t + tamanho(s), 0);
    document.querySelectorAll('[data-pend-badge]').forEach((b) => { b.textContent = graves; b.hidden = !graves; });
  }

  async function atualizar() {
    if (!isAdmin()) return;
    if (!buscando) buscando = carregarExtras().then((x) => { if (x) extras = x; }).catch((e) => console.warn('[PENDÊNCIAS]', e)).finally(() => { buscando = null; });
    await buscando;
    desenhar();
  }

  function start() {
    const box = $('pendConteudo');
    if (!box) return;
    box.addEventListener('click', (e) => {
      const ir = e.target.closest('[data-ir]');
      if (ir) return document.querySelector(`.nav [data-page="${ir.dataset.ir}"]`)?.click();
      const rolar = e.target.closest('[data-rolar]');
      if (rolar) {
        const alvo = $(rolar.dataset.rolar);
        if (alvo) { alvo.classList.remove('is-recolhida'); alvo.scrollIntoView({ behavior: 'smooth', block: 'start' }); alvo.querySelector('[data-expandir]')?.remove(); }
        return;
      }
      const mais = e.target.closest('[data-expandir]');
      if (mais) { mais.closest('.pd-secao')?.classList.remove('is-recolhida'); mais.remove(); }
    });
    window.addEventListener('epi:data-loaded', atualizar);
    window.addEventListener('epi:colab-fotos', porFotos);
    // A conta de linhas por página precisa da aba visível: redesenha ao abrir e ao mudar a janela.
    document.addEventListener('click', (e) => { if (e.target.closest('[data-page="pendencias"]')) setTimeout(() => { menos = 0; desenhar(); }, 60); });
    let t = null;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { menos = 0; desenhar(); }, 150); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.EPI_PENDENCIAS = { atualizar, resumo: () => ultimoResumo };
})();
