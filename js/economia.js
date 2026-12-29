(() => {
  'use strict';
  // Economia por período (tela aberta pelo card Economia, js/dash-palco.js,
  // e o próprio card do Dashboard, js/dash-kpis.js).
  // Economia = gasto do período anterior − gasto do período escolhido, somando
  // todos os itens entregues (quantidade × preço cadastrado do C.A., igual ao
  // Valor gasto). Entrega sem preço fica de fora. Só lê dados.
  if (window.__EPI_ECONOMIA__) return;
  window.__EPI_ECONOMIA__ = true;

  const $ = (sel, r = document) => r.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dinheiro = (n) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const semRs = (n) => dinheiro(n).replace(/^-?R\$\s*/, (m) => (m.startsWith('-') ? '-' : ''));
  const num = (n) => new Intl.NumberFormat('pt-BR').format(n || 0);
  const iso = (br) => { const p = String(br || '').split('/'); return p[2] ? `${p[2]}-${p[1]}-${p[0]}` : ''; };
  const val = (id) => document.getElementById(id)?.value || '';
  const pad = (n) => String(n).padStart(2, '0');
  const dataIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  // Globais do app.js (declaradas com let, visíveis entre scripts).
  const variantes = () => (typeof epiVariants !== 'undefined' && Array.isArray(epiVariants) ? epiVariants : []);
  const catalogo = () => (typeof epiCatalog !== 'undefined' && Array.isArray(epiCatalog) ? epiCatalog : []);
  // Só EPI: uniforme das salas fica fora da conta. A bota sai da sala, mas tem
  // epi_id, então entra.
  const entregas = () => (typeof movements !== 'undefined' && Array.isArray(movements) ? movements.filter((m) => m.epi_id || !m.deposito_item_id) : []);
  const chave = (ca) => { try { return caKey(ca); } catch (_) { return String(ca || '').replace(/\D+/g, ''); } };
  const temPreco = (v) => v.preco !== null && v.preco !== undefined && v.preco !== '' && Number.isFinite(Number(v.preco)) && Number(v.preco) > 0;
  const nomeEpi = (id, m) => catalogo().find((e) => e.id === id)?.nome || m?.epi || 'EPI / Item';

  function precoDe(m) {
    const k = chave(m.ca);
    if (!m.epi_id || !k) return null;
    const v = variantes().find((x) => x.epi_id === m.epi_id && chave(x.ca) === k && temPreco(x));
    return v ? Number(v.preco) : null;
  }

  // Filtros do Dashboard que não são de data (colaborador, EPI, responsável, busca).
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function passaFiltrosDash(x) {
    const c = val('fColab'), e = val('fEpi'), r = val('fResp');
    if ((c && x.colaborador !== c) || (e && x.epi !== e) || (r && x.responsavel !== r)) return false;
    const b = window.EPI_BUSCA || {}, q = semAcento(b.texto);
    if (!q) return true;
    const col = semAcento(x.colaborador).includes(q), epi = semAcento(x.epi).includes(q);
    return b.modo === 'colaborador' ? col : b.modo === 'epi' ? epi : (col || epi);
  }

  // Período de comparação: mês inteiro → mês anterior; senão, o mesmo número de dias logo antes.
  function anterior(de, ate) {
    if (!de || !ate) return null;
    const ini = new Date(`${de}T00:00:00`), fim = new Date(`${ate}T00:00:00`);
    const mesInteiro = ini.getDate() === 1 && fim.getMonth() === ini.getMonth() && new Date(fim.getFullYear(), fim.getMonth(), fim.getDate() + 1).getDate() === 1;
    if (mesInteiro) return { de: dataIso(new Date(ini.getFullYear(), ini.getMonth() - 1, 1)), ate: dataIso(new Date(ini.getFullYear(), ini.getMonth(), 0)) };
    const dias = Math.round((fim - ini) / 86400000) + 1;
    return { de: dataIso(new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() - dias)), ate: dataIso(new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() - 1)) };
  }
  // Meses "AAAA-MM": soma n meses; início e fim do mês.
  const somaMes = (k, n) => { const d = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const meses = (ref, cmp) => {
    const fim = (k) => dataIso(new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)), 0));
    return { refDe: `${ref}-01`, refAte: fim(ref), de: `${cmp}-01`, ate: fim(cmp) };
  };
  // Padrão: mês do Período do Dashboard, se tiver; senão o último mês
  // fechado (o mês atual só entra se for escolhido). Referência = mês anterior.
  function padrao() {
    const de = val('fDe');
    const cmp = de ? de.slice(0, 7) : somaMes(mesAtual(), -1);
    return meses(somaMes(cmp, -1), cmp);
  }
  // "out/2026" para mês inteiro; "01/10 a 15/10" para outros intervalos.
  function rotulo(de, ate) {
    if (!de || !ate) return 'todo o período';
    const i = new Date(`${de}T00:00:00`);
    const mesInteiro = i.getDate() === 1 && ate === dataIso(new Date(i.getFullYear(), i.getMonth() + 1, 0));
    if (mesInteiro) return `${MES[i.getMonth()]}/${i.getFullYear()}`;
    const br = (s) => s.split('-').reverse().slice(0, 2).join('/');
    return `${br(de)} a ${br(ate)}`;
  }


  // Gasto de um período agrupado por EPI + C.A. O custo de cada entrega é o
  // mesmo do Valor gasto (movementCostInfo do app.js), para os dois baterem.
  function custoDe(m) {
    try { if (typeof movementCostInfo === 'function') { const c = movementCostInfo(m); return c.priced ? c.unitPrice : null; } } catch (_) {}
    return precoDe(m);
  }
  function passaBusca(m, busca) {
    const q = semAcento(String(busca || '').trim());
    return !q || [m.colaborador, m.epi, m.ca, m.responsavel].some((v) => semAcento(v).includes(q));
  }
  function gastoDoPeriodo(de, ate, epi, busca) {
    const mapa = new Map();
    let total = 0, semPreco = 0, qtd = 0;
    entregas().forEach((m) => {
      const d = iso(m.data);
      if (!d || (de && d < de) || (ate && d > ate) || (epi && m.epi_id !== epi) || !passaFiltrosDash(m) || !passaBusca(m, busca)) return;
      const q = Number(m.quantidade) || 0, p = custoDe(m);
      qtd += q;
      if (p == null) { semPreco += q; return; }
      const k = `${m.epi_id || m.epi}|${chave(m.ca)}`;
      const o = mapa.get(k) || { epi: nomeEpi(m.epi_id, m), ca: m.ca || 'N/A', qtd: 0, custo: 0 };
      o.qtd += q; o.custo += p * q; total += p * q;
      mapa.set(k, o);
    });
    const linhas = [...mapa.values()].sort((a, b) => b.custo - a.custo || a.epi.localeCompare(b.epi, 'pt-BR'));
    return { linhas, total, semPreco, qtd };
  }

  // Economia = o que gastou no período anterior − o que gastou no período
  // escolhido, somando todos os itens. Gastar menos (por preço ou porque o EPI
  // durou mais e saiu menos) é economia.
  function calcular({ de, ate, refDe, refAte, epi, busca }) {
    const atual = gastoDoPeriodo(de, ate, epi, busca), ref = gastoDoPeriodo(refDe, refAte, epi, busca);
    return { atual, ref, total: ref.total - atual.total };
  }

  // ---------------------------------------------------------------------
  // Tela: dois blocos lado a lado (período anterior e período escolhido),
  // cada um com EPI, C.A., quantidade e custo, e a soma; embaixo a diferença.
  // ---------------------------------------------------------------------
  let raiz = null;
  let sincronizar = () => {};
  const estado = { de: '', ate: '', refDe: '', refAte: '', epi: '', busca: '' };

  function opcoesEpi() {
    const ids = new Map();
    entregas().forEach((m) => { if (m.epi_id && !ids.has(m.epi_id)) ids.set(m.epi_id, nomeEpi(m.epi_id, m)); });
    return '<option value="">EPI</option>' + [...ids].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
      .map(([id, nome]) => `<option value="${esc(id)}"${id === estado.epi ? ' selected' : ''}>${esc(nome)}</option>`).join('');
  }
  function definirMeses(ref, cmp) { Object.assign(estado, meses(ref, cmp)); }

  function montar(el, voltar) {
    raiz = el;
    const p = padrao();
    Object.assign(estado, { epi: '', busca: '' });
    Object.assign(estado, p);
    el.innerHTML = `
      <div class="ecn">
        <div class="ecn-head">
          <span class="ecn-head-ic" aria-hidden="true"><i data-lucide="piggy-bank"></i></span>
          <h2>Economia</h2>
          <p data-econ-resumo></p>
        </div>
        <div class="ecn-barra">
          <label class="colab-busca ecn-busca"><i data-lucide="search" aria-hidden="true"></i><input type="search" data-econ-busca placeholder="Buscar colaborador, EPI ou C.A." autocomplete="off" aria-label="Buscar entrega"></label>
          <div class="ecn-filtros">
            <label class="colab-filtro ecn-filtro"><select data-econ-epi aria-label="Filtrar por EPI"></select><i data-lucide="chevron-down" aria-hidden="true"></i></label>
          </div>
          <button type="button" class="btn ecn-btn ecn-btn--csv" data-econ-csv><i data-lucide="file-down"></i>Exportar CSV</button>
          <button type="button" class="btn ecn-btn" data-stage-voltar><i data-lucide="arrow-left"></i>Voltar ao Dashboard</button>
        </div>
        <div class="ecn-meses">
          <div class="ecn-bloco">
            <div class="ecn-per"><h3>Referência</h3><div class="stg-mes ecn-mes" data-econ-mes="ref"></div></div>
            <div data-econ-bloco="ref"></div>
          </div>
          <div class="ecn-bloco">
            <div class="ecn-per"><h3>Comparação</h3><div class="stg-mes ecn-mes" data-econ-mes="cmp"></div></div>
            <div data-econ-bloco="atual"></div>
          </div>
        </div>
        <div class="ecn-resultado" data-econ-resultado></div>
      </div>`;
    el.querySelector('[data-stage-voltar]').addEventListener('click', voltar);
    // Mês a mês: escolher a Referência põe a Comparação no mês seguinte;
    // escolher a Comparação põe a Referência no mês anterior.
    const selRef = seletorMes($('[data-econ-mes="ref"]', el), estado.refDe.slice(0, 7), (k) => { definirMeses(k, somaMes(k, 1)); sincronizar(); atualizar(); });
    const selCmp = seletorMes($('[data-econ-mes="cmp"]', el), estado.de.slice(0, 7), (k) => { definirMeses(somaMes(k, -1), k); sincronizar(); atualizar(); });
    sincronizar = () => { selRef.definir(estado.refDe.slice(0, 7)); selCmp.definir(estado.de.slice(0, 7)); };
    $('[data-econ-epi]', el).addEventListener('change', (e) => { estado.epi = e.target.value; atualizar(); });
    $('[data-econ-busca]', el).addEventListener('input', (e) => { estado.busca = e.target.value; atualizar(); });
    $('[data-econ-csv]', el).addEventListener('click', exportarCsv);
    atualizar();
  }

  // Calendário em pílula (no lugar do calendário do navegador): botão
  // "De: 01/10/2026" e painel com ‹ mês ano ›, dias da semana e a grade de
  // dias. Dia escolhido em verde; hoje com contorno.
  const MES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const dataBr = (d) => (d ? d.split('-').reverse().join('/') : '—');
  // Seletor de mês: botão "nov/2026" e painel com ‹ ano › e os 12 meses.
  // Meses depois do atual ficam desligados.
  function seletorMes(caixa, valor, aoMudar) {
    let k = valor, ano = Number(k.slice(0, 4));
    caixa.innerHTML = `
      <button type="button" class="stg-mes__botao" aria-haspopup="dialog" aria-expanded="false"><span></span><i data-lucide="chevron-down"></i></button>
      <div class="stg-mes__painel" hidden>
        <div class="stg-mes__ano"><button type="button" data-passo="-1" aria-label="Ano anterior"><i data-lucide="chevron-left"></i></button><strong></strong><button type="button" data-passo="1" aria-label="Próximo ano"><i data-lucide="chevron-right"></i></button></div>
        <div class="stg-mes__grade"></div>
      </div>`;
    const botao = caixa.querySelector('.stg-mes__botao'), painel = caixa.querySelector('.stg-mes__painel');
    const texto = () => { botao.querySelector('span').textContent = `${MES[Number(k.slice(5, 7)) - 1]}/${k.slice(0, 4)}`; };
    const grade = () => {
      painel.querySelector('strong').textContent = ano;
      const hoje = mesAtual();
      painel.querySelector('.stg-mes__grade').innerHTML = MES.map((m, i) => {
        const v = `${ano}-${pad(i + 1)}`;
        return `<button type="button" data-mes="${v}" class="${v === k ? 'is-sel' : ''}"${v > hoje ? ' disabled' : ''} aria-label="${MES_LONGO[i]} de ${ano}">${m}</button>`;
      }).join('');
    };
    const abrir = (sim) => {
      painel.hidden = !sim; botao.setAttribute('aria-expanded', sim ? 'true' : 'false');
      if (sim) { ano = Number(k.slice(0, 4)); grade(); window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } }); }
    };
    botao.addEventListener('click', () => {
      document.querySelectorAll('.stg-mes__painel:not([hidden])').forEach((p) => { if (p !== painel) p.hidden = true; });
      abrir(painel.hidden);
    });
    painel.addEventListener('click', (e) => {
      const passo = e.target.closest('[data-passo]');
      if (passo) { ano += Number(passo.dataset.passo); grade(); return; }
      const b = e.target.closest('[data-mes]');
      if (b && !b.disabled) { k = b.dataset.mes; texto(); abrir(false); botao.focus(); aoMudar(k); }
    });
    const fora = (e) => { if (!caixa.isConnected) { document.removeEventListener('click', fora); return; } if (!caixa.contains(e.target)) abrir(false); };
    document.addEventListener('click', fora);
    caixa.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !painel.hidden) { e.stopPropagation(); abrir(false); botao.focus(); } });
    texto();
    return { definir(v) { k = v; texto(); } };
  }

  function seletorData(caixa, valor, prefixo, aoMudar) {
    let dia = valor || dataIso(new Date());
    let ano = Number(dia.slice(0, 4)), mes = Number(dia.slice(5, 7)) - 1;
    caixa.innerHTML = `
      <button type="button" class="stg-mes__botao" aria-haspopup="dialog" aria-expanded="false"><span></span><i data-lucide="chevron-down"></i></button>
      <div class="stg-mes__painel stg-cal" hidden>
        <div class="stg-mes__ano"><button type="button" data-passo="-1" aria-label="Mês anterior"><i data-lucide="chevron-left"></i></button><strong></strong><button type="button" data-passo="1" aria-label="Próximo mês"><i data-lucide="chevron-right"></i></button></div>
        <div class="stg-cal__semana"><span>D</span><span>S</span><span>T</span><span>Q</span><span>Q</span><span>S</span><span>S</span></div>
        <div class="stg-cal__dias"></div>
      </div>`;
    const botao = caixa.querySelector('.stg-mes__botao'), painel = caixa.querySelector('.stg-mes__painel');
    const texto = () => { botao.querySelector('span').innerHTML = `<em>${prefixo}:</em> ${dataBr(dia)}`; };
    const grade = () => {
      painel.querySelector('strong').textContent = `${MES_LONGO[mes]} ${ano}`;
      const primeiro = new Date(ano, mes, 1).getDay();
      const total = new Date(ano, mes + 1, 0).getDate();
      const hoje = dataIso(new Date());
      let html = '<span></span>'.repeat(primeiro);
      for (let d = 1; d <= total; d++) {
        const v = `${ano}-${pad(mes + 1)}-${pad(d)}`;
        html += `<button type="button" data-dia="${v}" class="${v === dia ? 'is-sel' : ''}${v === hoje ? ' is-hoje' : ''}" aria-label="${d} de ${MES_LONGO[mes]} de ${ano}">${d}</button>`;
      }
      painel.querySelector('.stg-cal__dias').innerHTML = html;
    };
    const abrir = (sim) => {
      painel.hidden = !sim;
      botao.setAttribute('aria-expanded', sim ? 'true' : 'false');
      if (sim) { ano = Number(dia.slice(0, 4)); mes = Number(dia.slice(5, 7)) - 1; grade(); window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } }); }
    };
    botao.addEventListener('click', () => {
      document.querySelectorAll('.stg-mes__painel:not([hidden])').forEach((p) => { if (p !== painel) p.hidden = true; });
      abrir(painel.hidden);
    });
    painel.addEventListener('click', (e) => {
      const passo = e.target.closest('[data-passo]');
      if (passo) { mes += Number(passo.dataset.passo); if (mes < 0) { mes = 11; ano--; } if (mes > 11) { mes = 0; ano++; } grade(); return; }
      const b = e.target.closest('[data-dia]');
      if (b) { dia = b.dataset.dia; texto(); abrir(false); botao.focus(); aoMudar(dia); }
    });
    const fora = (e) => { if (!caixa.isConnected) { document.removeEventListener('click', fora); return; } if (!caixa.contains(e.target)) abrir(false); };
    document.addEventListener('click', fora);
    caixa.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !painel.hidden) { e.stopPropagation(); abrir(false); botao.focus(); } });
    texto();
    return { definir(d) { dia = d; texto(); } };
  }

  function bloco(g, classe) {
    return `
      <div class="ecn-bloco__titulo"><p>${num(g.qtd)} ${g.qtd === 1 ? 'item entregue' : 'itens entregues'}${g.semPreco ? ` · ${num(g.semPreco)} sem preço, fora da soma` : ''}</p></div>
      <div class="ecn-tabela-wrap">
        <table class="ecn-tabela ecn-tabela--mes">
          <colgroup><col><col class="c-ca"><col class="c-qtd"><col class="c-num"></colgroup>
          <thead><tr><th>EPI</th><th>C.A</th><th class="num">Qtd</th><th class="num">Custo</th></tr></thead>
          <tbody>${g.linhas.length ? g.linhas.map((o) => `<tr><td><b>${esc(o.epi)}</b></td><td>${esc(o.ca)}</td><td class="num">${num(o.qtd)}</td><td class="num">${dinheiro(o.custo)}</td></tr>`).join('')
            : '<tr><td colspan="4" class="ecn-vazio">Nenhuma entrega com preço.</td></tr>'}</tbody>
          <tfoot><tr class="${classe}"><td colspan="3">Soma</td><td class="num">${dinheiro(g.total)}</td></tr></tfoot>
        </table>
      </div>`;
  }

  function atualizar() {
    if (!raiz || !raiz.isConnected || !$('[data-econ-resultado]', raiz)) return;
    $('[data-econ-epi]', raiz).innerHTML = opcoesEpi();
    $('[data-econ-epi]', raiz).classList.toggle('tem-valor', !!estado.epi);
    const { atual, ref, total } = calcular(estado);
    const nRef = rotulo(estado.refDe, estado.refAte), nAtual = rotulo(estado.de, estado.ate);
    const neg = total < -0.005, zero = Math.abs(total) < 0.005;
    $('[data-econ-resumo]', raiz).innerHTML = zero ? `Gasto igual em ${esc(nAtual)} e ${esc(nRef)}`
      : `<strong class="${neg ? 'is-neg' : ''}">${dinheiro(Math.abs(total))}</strong> ${neg ? 'gastos a mais' : 'economizados'} em ${esc(nAtual)}, comparado com ${esc(nRef)}`;
    $('[data-econ-bloco="ref"]', raiz).innerHTML = bloco(ref, 'is-ref');
    $('[data-econ-bloco="atual"]', raiz).innerHTML = bloco(atual, 'is-atual');
    $('[data-econ-resultado]', raiz).className = `ecn-resultado${neg ? ' is-neg' : zero ? ' is-zero' : ''}`;
    $('[data-econ-resultado]', raiz).innerHTML = `
      <span>${dinheiro(ref.total)} <small>${esc(nRef)} · ${num(ref.qtd)} itens</small></span><i>−</i>
      <span>${dinheiro(atual.total)} <small>${esc(nAtual)} · ${num(atual.qtd)} itens</small></span><i>=</i>
      <strong class="${neg ? 'is-neg' : zero ? 'is-zero' : ''}">${neg ? '−' : ''}${dinheiro(Math.abs(total))} <small>${neg ? 'gasto a mais' : zero ? 'sem diferença' : 'de economia'}</small></strong>`;
    window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  }

  // CSV: os dois períodos, item a item, e a diferença.
  function exportarCsv() {
    const { atual, ref, total } = calcular(estado);
    const br = (n) => n.toFixed(2).replace('.', ',');
    const nRef = rotulo(estado.refDe, estado.refAte), nAtual = rotulo(estado.de, estado.ate);
    const linhas = [['Período', 'EPI', 'C.A.', 'Quantidade', 'Custo']];
    ref.linhas.forEach((o) => linhas.push([nRef, o.epi, o.ca, o.qtd, br(o.custo)]));
    linhas.push([nRef, 'Soma', '', '', br(ref.total)]);
    atual.linhas.forEach((o) => linhas.push([nAtual, o.epi, o.ca, o.qtd, br(o.custo)]));
    linhas.push([nAtual, 'Soma', '', '', br(atual.total)]);
    linhas.push(['', 'Economia', '', '', br(total)]);
    const csv = '﻿' + linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `economia_${estado.de || ''}_a_${estado.ate || ''}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // Card Economia do Dashboard: mesma conta, com o período do Dashboard.
  function doCard() {
    const p = padrao();
    return { total: calcular({ ...p, epi: '', busca: '' }).total, texto: `${rotulo(p.de, p.ate)} contra ${rotulo(p.refDe, p.refAte)}` };
  }

  // Período do Dashboard mudou com a tela aberta: recomeça dele.
  // Movimentações recarregadas: refaz as contas.
  ['fDe', 'fAte'].forEach((id) => document.getElementById(id)?.addEventListener('change', () => {
    if (!raiz || !raiz.isConnected) return;
    Object.assign(estado, padrao());
    sincronizar(); atualizar();
  }));
  window.addEventListener('epi:data-loaded', () => atualizar());

  window.EPI_PALCO_ECONOMIA = { montar, atualizar };
  window.EPI_ECONOMIA = { doCard, seletorData };
  // Este arquivo pode carregar depois do card: pede para ele recalcular.
  window.dispatchEvent(new CustomEvent('epi:busca'));
})();
