(() => {
  'use strict';
  // Check-list de EPI — painel de controle no PC (só administrador).
  // Cartões seletores no padrão da Pendências: check-lists feitos, EPIs
  // trocados, bolsas vencidas e bolsas em dia (o controle de bolsas do Excel:
  // próxima inspeção = última avaliação + 60 dias + 7 de tolerância).
  // Clicar numa linha abre o check-list completo, com as assinaturas.
  if (window.__EPI_CHECKLIST_PC__) return;
  window.__EPI_CHECKLIST_PC__ = true;

  const PRAZO = 60, TOLERANCIA = 7;
  const somaDias = (iso, n) => { const d = new Date(String(iso).slice(0, 10) + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const SIT = { ok: ['OK', 'ok'], vencendo: ['Vencendo', 'vencendo'], vencida: ['Inspeção vencida', 'vencida'], sem: ['Sem avaliação', 'sem'], livre: ['Sem dono', 'livre'] };
  const $ = (sel, r = document) => r.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const db = () => { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } };
  const admin = () => { try { return currentIsAdmin === true; } catch (_) { return false; } };
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  const fmt = (n) => new Intl.NumberFormat('pt-BR').format(Number(n) || 0);
  const dataBR = (iso) => { if (!iso) return '—'; const [a, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${a}`; };
  const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dias = (iso) => Math.round((Date.parse(hojeISO()) - Date.parse(String(iso).slice(0, 10))) / 86400000);
  const colaboradores = () => { try { return Array.isArray(collaborators) ? collaborators : []; } catch (_) { return []; } };
  const COND = { ok: ['OK', 'ok'], trocar: ['Trocar', 'trocar'], na: ['N/A', 'na'] };

  const GRUPOS = [
    { id: 'feitos', cor: 'blue', icone: 'clipboard-check', rot: 'Check-lists feitos',
      titulo: 'Check-lists feitos', dica: 'Todos os check-lists enviados pelo celular, do mais novo para o mais antigo. Clique numa linha para ver o check-list completo.', ok: 'Nenhum check-list feito ainda.' },
    { id: 'trocar', cor: 'orange', icone: 'repeat', rot: 'EPIs trocados',
      titulo: 'EPIs trocados nas inspeções', dica: 'Todos os EPIs marcados como Trocar nos check-lists, do mais novo para o mais antigo.', ok: 'Nenhum EPI trocado ainda.' },
    { id: 'vencidas', cor: 'red', icone: 'calendar-x', rot: 'Bolsas vencidas',
      titulo: 'Bolsas com inspeção vencida', dica: `Passou de ${PRAZO} dias + ${TOLERANCIA} de tolerância desde a última avaliação. Precisa fazer o check-list de novo.`, ok: 'Nenhuma bolsa vencida.' },
    { id: 'bolsas', cor: 'green', icone: 'briefcase', rot: 'Bolsas em dia',
      titulo: 'Controle de bolsas', dica: '', ok: 'Nenhuma bolsa cadastrada.' }
  ];
  const TOM = { red: '#F0444F', orange: '#FF7A1A', purple: '#AD79ED', blue: '#25A3F5', yellow: '#FFB800', green: '#1BD66A' };

  let lista = null, bolsas = [], carregando = null, erro = '';
  let grupoSel = 'bolsas', pag = 1, menos = 0;
  const filtro = { q: '', sit: '', mes: '' };
  const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesBR = (ym) => { const [a, m] = ym.split('-'); return `${MESES[Number(m) - 1]}/${a}`; };

  async function carregar() {
    if (!admin() || !db()) return;
    if (!carregando) carregando = (async () => {
      const [b, { data, error }] = await Promise.all([
        db().from('bolsas_epi').select('id,numero,colaborador_id,ultima_avaliacao_papel,nome_planilha,ativa,colaboradores(nome)').order('numero'),
        db().from('checklists_epi')
        .select('id,data,colaborador_id,motorista_nome,bolsa_id,numero_bolsa,responsavel_nome,observacoes,assinatura_responsavel_path,assinatura_motorista_path,created_by_email,created_at,checklists_epi_itens(ordem,descricao,extra,observacao,ca,quantidade,condicao)')
        .order('data', { ascending: false }).order('created_at', { ascending: false })]);
      erro = error ? error.message : (b.error ? b.error.message : '');
      if (!error) lista = data || [];
      if (!b.error) bolsas = (b.data || []).filter((x) => x.ativa !== false);
    })().finally(() => { carregando = null; });
    await carregando;
  }

  function calcular() {
    const todos = lista || [];
    const mes = hojeISO().slice(0, 7);
    const trocar = [];
    todos.forEach((c) => (c.checklists_epi_itens || []).filter((i) => i.condicao === 'trocar')
      .sort((a, b) => a.ordem - b.ordem).forEach((i) => trocar.push({ c, i })));
    // Bolsas: a última avaliação é o check-list mais novo da bolsa (ou a data do papel).
    const doApp = new Map();
    todos.forEach((c) => { if (c.bolsa_id && !doApp.has(c.bolsa_id)) doApp.set(c.bolsa_id, c); });
    const hoje = hojeISO();
    const bs = bolsas.map((b) => {
      const ck = doApp.get(b.id) || null;
      const ultima = [ck?.data, b.ultima_avaliacao_papel].filter(Boolean).sort().pop() || null;
      const prazo = ultima ? somaDias(ultima, PRAZO + TOLERANCIA) : null;
      const dono = b.colaboradores?.nome || '';
      const sit = !b.colaborador_id ? 'livre' : !ultima ? 'sem' : prazo < hoje ? 'vencida' : dias(prazo) >= -TOLERANCIA ? 'vencendo' : 'ok';
      return { b, ck, ultima, prazo, dono, sit };
    });
    const comDono = bs.filter((x) => x.b.colaborador_id);
    const emDia = comDono.filter((x) => x.sit === 'ok' || x.sit === 'vencendo').length;
    const vencidas = comDono.filter((x) => x.sit === 'vencida' || x.sit === 'sem').sort((a, b) => String(a.prazo || '').localeCompare(String(b.prazo || '')));
    const vencendo = comDono.filter((x) => x.sit === 'vencendo').length;
    const tag = (x) => `<span class="ckp-sit is-${SIT[x.sit][1]}">${SIT[x.sit][0]}</span>`;
    const linhaBolsa = (x) => ({ id: x.ck?.id, sit: x.sit, txt: `${x.b.numero} ${String(x.b.numero).padStart(2, '0')} ${x.dono}`, cel: [`<b class="ckp-num">${String(x.b.numero).padStart(2, '0')}</b>`, x.dono ? esc(x.dono) : '<em class="ckp-vazio">sem dono</em>', dataBR(x.ultima) + (x.ultima && !x.ck ? ' <em class="ckp-extra" title="Data da planilha">papel</em>' : ''), tag(x), x.prazo && x.b.colaborador_id ? dataBR(x.prazo) : '—'] });
    return {
      feitos: { n: todos.length, sub: `${fmt(todos.filter((c) => String(c.data).startsWith(mes)).length)} este mês`,
        cab: ['Data', 'Motorista', 'Bolsa', 'Responsável', 'Resultado'],
        linhas: todos.map((c) => {
          const it = c.checklists_epi_itens || [];
          const t = it.filter((i) => i.condicao === 'trocar').length, o = it.filter((i) => i.condicao === 'ok').length;
          return { id: c.id, mes: String(c.data).slice(0, 7), txt: `${c.motorista_nome} ${c.numero_bolsa || ''} ${c.responsavel_nome}`, cel: [dataBR(c.data), esc(c.motorista_nome), esc(c.numero_bolsa || '—'), esc(c.responsavel_nome),
            `<span class="ckp-res"><b class="is-ok">${fmt(o)} OK</b>${t ? `<b class="is-trocar">${fmt(t)} trocar</b>` : ''}</span>`] };
        }) },
      trocar: { n: trocar.length, sub: `${fmt(trocar.filter((x) => String(x.c.data).startsWith(mes)).length)} este mês`,
        cab: ['Data', 'Motorista', 'EPI', 'C.A.', 'Observação'],
        linhas: trocar.map(({ c, i }) => ({ id: c.id, mes: String(c.data).slice(0, 7), txt: `${c.motorista_nome} ${c.numero_bolsa || ''} ${i.descricao} ${i.ca || ''}`, cel: [dataBR(c.data), esc(c.motorista_nome), esc(i.descricao) + (i.extra ? ' <em class="ckp-extra">extra</em>' : ''), esc(i.ca || '—'), esc(i.observacao || '—')] })) },
      vencidas: { n: vencidas.length, sub: vencendo ? `${fmt(vencendo)} vencendo em ${TOLERANCIA} dias` : 'nenhuma vencendo',
        cab: ['Bolsa', 'Pertencente a', 'Última avaliação', 'Situação', 'Prazo da próxima'],
        linhas: vencidas.map(linhaBolsa) },
      bolsas: { n: emDia, sub: `de ${fmt(comDono.length)} com dono`,
        barra: comDono.length ? Math.round((emDia / comDono.length) * 100) : null,
        cab: ['Bolsa', 'Pertencente a', 'Última avaliação', 'Situação', 'Prazo da próxima (com tolerância)'],
        linhas: bs.map(linhaBolsa) }
    };
  }

  function montar(pg) {
    let raiz = $('.ckp', pg);
    if (raiz) return raiz;
    raiz = document.createElement('div');
    raiz.className = 'pnd ckp';
    raiz.innerHTML = `
      <div class="estq-head pnd-head">
        <span class="estq-head-ic" aria-hidden="true"><i data-lucide="clipboard-check"></i></span>
        <h2>Check-list de EPI</h2>
        <p>Inspeção da bolsa dos motoristas a cada 2 meses, com ${TOLERANCIA} dias de tolerância. Clique num cartão para ver a lista.</p>
      </div>
      <section class="kpi-grid estq-kpis pnd-kpis" data-ckp-kpis aria-label="Check-list por situação"></section>
      <div class="epi-barra ckp-filtros">
        <label class="colab-busca epi-busca"><i data-lucide="search" aria-hidden="true"></i><input type="search" data-ckp-busca placeholder="Buscar motorista ou bolsa" autocomplete="off" aria-label="Buscar motorista ou bolsa"></label>
        <div class="colab-filtros">
          <label class="colab-filtro" data-ckp-f="sit"><select data-ckp-sit aria-label="Filtrar por situação"><option value="">Situação</option><option value="ok">OK</option><option value="vencendo">Vencendo</option><option value="vencida">Inspeção vencida</option><option value="sem">Sem avaliação</option><option value="livre">Sem dono</option></select><i data-lucide="chevron-down" aria-hidden="true"></i></label>
          <label class="colab-filtro" data-ckp-f="mes"><select data-ckp-mes aria-label="Filtrar por período"><option value="">Período</option></select><i data-lucide="chevron-down" aria-hidden="true"></i></label>
        </div>
      </div>
      <div class="pnd-barra" data-ckp-barra></div>
      <div class="epi-tab-wrap pnd-tab-wrap"><table class="epi-tab pnd-tab ckp-tab" data-ckp-tab></table></div>
      <footer class="g-employee-footer mov-rodape epi-rodape pnd-rodape" data-ckp-rodape></footer>`;
    pg.prepend(raiz);
    raiz.addEventListener('input', (e) => { if (e.target.matches('[data-ckp-busca]')) { filtro.q = e.target.value; pag = 1; desenhar(); } });
    raiz.addEventListener('change', (e) => {
      if (e.target.matches('[data-ckp-sit]')) { filtro.sit = e.target.value; pag = 1; desenhar(); }
      if (e.target.matches('[data-ckp-mes]')) { filtro.mes = e.target.value; pag = 1; desenhar(); }
    });
    raiz.addEventListener('click', (e) => {
      const card = e.target.closest('[data-ckp-grupo]');
      if (card) { grupoSel = card.dataset.ckpGrupo; pag = 1; menos = 0; return desenhar(); }
      const p = e.target.closest('[data-ckp-pagina]');
      if (p && !p.disabled) { pag = Number(p.dataset.ckpPagina); return desenhar(); }
      const tr = e.target.closest('tr[data-ckp-id]');
      if (tr) abrirDetalhe(tr.dataset.ckpId);
    });
    raiz.addEventListener('keydown', (e) => {
      const alvo = e.target.closest('[data-ckp-grupo], tr[data-ckp-id]');
      if (alvo && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); alvo.click(); }
    });
    return raiz;
  }

  function porPagina(raiz) {
    const wrap = $('.pnd-tab-wrap', raiz);
    const topo = wrap && wrap.offsetParent ? wrap.getBoundingClientRect().top : 330;
    const tr = wrap && $('tbody tr', wrap);
    const alt = Math.max(34, (tr && tr.getBoundingClientRect().height) || 40);
    return Math.max(5, Math.floor((window.innerHeight - topo - 38 - 50 - 16) / alt) - menos);
  }

  function desenhar() {
    const pg = $('.page[data-page-content="checklist"]');
    if (!pg || !admin()) return;
    pg.classList.add('ckp-pronta');
    const raiz = montar(pg);
    const d = calcular();
    raiz.querySelector('[data-ckp-kpis]').innerHTML = GRUPOS.map((g) => {
      const x = d[g.id];
      return `<article class="kpi-card kpi-card--${g.cor} pnd-kpi${g.id === grupoSel ? ' is-ativo' : ''}" data-ckp-grupo="${g.id}" role="button" tabindex="0" aria-pressed="${g.id === grupoSel}">
        <div class="kpi-card__icon" aria-hidden="true"><i data-lucide="${g.icone}"></i></div>
        <div class="kpi-card__body"><p class="kpi-card__label">${esc(g.rot)}</p>
          <div class="kpi-card__value-row"><strong class="kpi-card__value">${lista ? fmt(x.n) : '…'}</strong></div>
          <p class="kpi-card__sub">${lista ? esc(x.sub) : 'carregando'}</p>
          ${x.barra != null && lista ? `<span class="pnd-barrinha" aria-hidden="true"><span style="width:${x.barra}%"></span></span>` : ''}</div>
      </article>`;
    }).join('');
    const g = GRUPOS.find((x) => x.id === grupoSel);
    const s = d[g.id];
    raiz.querySelector('[data-ckp-barra]').innerHTML = `
      <div class="pnd-problema" style="--tone:${TOM[g.cor]}">
        <h3><span class="pnd-problema-n">${lista ? fmt(s.n) : ''}</span>${esc(g.titulo)}</h3>
        ${erro || g.dica ? `<p>${esc(erro ? 'Não foi possível carregar: ' + erro : g.dica)}</p>` : ''}
      </div>`;
    // Filtros: Situação vale para as telas de bolsas; Período para check-lists e EPIs trocados.
    const deBolsa = grupoSel === 'bolsas' || grupoSel === 'vencidas';
    raiz.querySelector('[data-ckp-f="sit"]').hidden = !deBolsa;
    raiz.querySelector('[data-ckp-f="mes"]').hidden = deBolsa;
    const selMes = raiz.querySelector('[data-ckp-mes]');
    const meses = [...new Set((lista || []).map((c) => String(c.data).slice(0, 7)))].sort().reverse();
    const chaveMes = meses.join(',');
    if (selMes.dataset.meses !== chaveMes) {
      selMes.dataset.meses = chaveMes;
      selMes.innerHTML = '<option value="">Período</option>' + meses.map((m) => `<option value="${m}">${mesBR(m)}</option>`).join('');
      if (!meses.includes(filtro.mes)) filtro.mes = '';
      selMes.value = filtro.mes;
    }
    const q = semAcento(filtro.q).trim();
    const linhas = s.linhas.filter((l) => (!q || semAcento(l.txt).includes(q))
      && (!deBolsa || !filtro.sit || l.sit === filtro.sit)
      && (deBolsa || !filtro.mes || l.mes === filtro.mes));
    const por = porPagina(raiz);
    const paginas = Math.max(1, Math.ceil(linhas.length / por));
    if (pag > paginas) pag = paginas;
    const daPagina = linhas.slice((pag - 1) * por, pag * por);
    raiz.querySelector('[data-ckp-tab]').innerHTML = `
      <thead><tr>${s.cab.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${daPagina.map((l) => `<tr${l.id ? ` data-ckp-id="${esc(l.id)}" tabindex="0" class="ckp-linha"` : ''}>${l.cel.map((v, i) => `<td>${i === 1 ? `<strong class="epi-tab-nome">${v}</strong>` : v}</td>`).join('')}</tr>`).join('')
        || `<tr><td colspan="${s.cab.length}" class="epi-tab-nada"><i data-lucide="${lista ? 'circle-check' : 'loader'}"></i> ${!lista ? 'Carregando…' : s.linhas.length ? 'Nada encontrado com esses filtros.' : esc(g.ok)}</td></tr>`}</tbody>`;
    let ini = Math.max(1, pag - 2); const fim = Math.min(paginas, ini + 4); ini = Math.max(1, fim - 4);
    let nums = '';
    for (let p = ini; p <= fim; p++) nums += `<button type="button" class="g-employee-page${p === pag ? ' is-current' : ''}" data-ckp-pagina="${p}"${p === pag ? ' aria-current="page"' : ''} aria-label="Página ${p}">${p}</button>`;
    raiz.querySelector('[data-ckp-rodape]').innerHTML = `<span class="g-employee-count">Exibindo ${fmt(daPagina.length)} de ${fmt(linhas.length)}</span>` + (paginas > 1 ? `<nav class="g-employee-pagination" aria-label="Páginas">
      <button type="button" class="g-employee-page" data-ckp-pagina="${pag - 1}"${pag <= 1 ? ' disabled' : ''} aria-label="Página anterior"><i data-lucide="chevron-left"></i></button>${nums}
      <button type="button" class="g-employee-page" data-ckp-pagina="${pag + 1}"${pag >= paginas ? ' disabled' : ''} aria-label="Próxima página"><i data-lucide="chevron-right"></i></button></nav>` : '');
    icons();
    const c = $('.content');
    if (c && pg.classList.contains('active') && c.scrollHeight > c.clientHeight + 1 && por > 5 && menos < 6) { menos++; desenhar(); }
  }

  // ---- Detalhe: o check-list inteiro, com as assinaturas ----
  const janela = document.createElement('div');
  janela.className = 'ckd';
  janela.hidden = true;
  janela.setAttribute('role', 'dialog');
  janela.setAttribute('aria-modal', 'true');
  janela.setAttribute('aria-label', 'Check-list de EPI');
  janela.addEventListener('click', (e) => { if (e.target === janela || e.target.closest('[data-ckd-fechar]')) fecharDetalhe(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !janela.hidden) fecharDetalhe(); });
  function fecharDetalhe() { janela.hidden = true; janela.innerHTML = ''; }

  async function assinatura(path) {
    if (!path) return '';
    const { data } = await db().storage.from('checklists-epi').createSignedUrl(path, 600);
    return data?.signedUrl || '';
  }

  async function abrirDetalhe(id) {
    const c = (lista || []).find((x) => x.id === id);
    if (!c) return;
    if (!janela.isConnected) document.body.appendChild(janela);
    const itens = [...(c.checklists_epi_itens || [])].sort((a, b) => a.ordem - b.ordem);
    const fixos = itens.filter((i) => !i.extra), extras = itens.filter((i) => i.extra);
    const linha = (i) => `<tr class="is-${i.condicao}"><td><strong>${esc(i.descricao)}</strong></td>
      <td><span class="ckd-cond is-${i.condicao}">${COND[i.condicao]?.[0] || '—'}</span></td>
      <td>${esc(i.ca || '—')}</td><td>${i.quantidade != null ? fmt(i.quantidade) : '—'}</td><td>${esc(i.observacao || '—')}</td></tr>`;
    const tabela = (arr) => `<table class="ckd-tab"><thead><tr><th>Descrição</th><th>Condição</th><th>C.A.</th><th>Qtde.</th><th>Observação</th></tr></thead><tbody>${arr.map(linha).join('')}</tbody></table>`;
    const venc = dataBR(somaDias(c.data, PRAZO + TOLERANCIA));
    janela.innerHTML = `<div class="ckd-caixa">
      <header class="ckd-topo">
        <div><p class="ckd-kicker">Check-list de EPI · ${dataBR(c.data)}</p><h3>${esc(c.motorista_nome)}</h3></div>
        <button type="button" class="ckd-x" data-ckd-fechar aria-label="Fechar"><i data-lucide="x"></i></button>
      </header>
      <dl class="ckd-dados">
        <div><dt>Número da bolsa</dt><dd>${esc(c.numero_bolsa || '—')}</dd></div>
        <div><dt>Responsável</dt><dd>${esc(c.responsavel_nome)}</dd></div>
        <div><dt>Próxima inspeção</dt><dd>${venc}</dd></div>
        <div><dt>Enviado por</dt><dd>${esc(c.created_by_email || '—')}</dd></div>
      </dl>
      <h4>Equipamentos de proteção individual</h4>
      ${tabela(fixos)}
      ${extras.length ? `<h4>Outros EPIs na bolsa</h4>${tabela(extras)}` : ''}
      ${c.observacoes ? `<h4>Observações gerais</h4><p class="ckd-obs">${esc(c.observacoes)}</p>` : ''}
      <h4>Assinaturas</h4>
      <div class="ckd-assina">
        <figure><div class="ckd-img" data-ckd-ass="r"></div><figcaption>${esc(c.responsavel_nome)}<small>Responsável</small></figcaption></figure>
        <figure><div class="ckd-img" data-ckd-ass="m"></div><figcaption>${esc(c.motorista_nome)}<small>Motorista</small></figcaption></figure>
      </div>
    </div>`;
    janela.hidden = false;
    icons();
    $('.ckd-x', janela)?.focus();
    const [r, m] = await Promise.all([assinatura(c.assinatura_responsavel_path), assinatura(c.assinatura_motorista_path)]);
    [['r', r], ['m', m]].forEach(([k, url]) => {
      const box = $(`[data-ckd-ass="${k}"]`, janela);
      if (box) box.innerHTML = url ? `<img src="${esc(url)}" alt="Assinatura">` : '<span>Assinatura indisponível</span>';
    });
  }

  async function abrir() {
    desenhar();
    await carregar();
    desenhar();
  }

  window.addEventListener('epi:data-loaded', () => { if ($('.page[data-page-content="checklist"].active') && window.matchMedia('(min-width:721px)').matches) abrir(); });
  let t = null;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if ($('.page[data-page-content="checklist"].active .ckp')) { menos = 0; desenhar(); } }, 150); });
  window.EPI_CHECKLIST_PC = { abrir };
})();
