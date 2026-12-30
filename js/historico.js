(() => {
  'use strict';
  // Administração > Histórico: lista do que foi incluído, editado ou apagado,
  // por quem e quando (tabela historico_alteracoes, gravada por gatilhos no
  // banco: supabase/historico-alteracoes.sql). Só administrador lê.
  if (window.__EPI_HISTORICO_ALT__) return;
  window.__EPI_HISTORICO_ALT__ = true;

  const $ = (sel, r = document) => r.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  const db = () => { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } };
  const tela = () => document.querySelector('.adm-tela[data-adm-tela="historico"]');
  const TZ = { timeZone: 'America/Sao_Paulo' };

  // Nome de cada cadastro na tela.
  const TABELAS = {
    movimentacoes_epi: 'Entrega', estoque_entradas_manuais: 'Entrada no estoque', nfe_entradas: 'Nota fiscal', nfe_entrada_itens: 'Item de nota',
    colaboradores: 'Colaborador', epis: 'EPI', epi_variantes: 'C.A.', ciepi_registros: 'C.I.', termos_epi: 'Termo',
    entregas_programadas: 'Programação', bolsas_epi: 'Bolsa', checklists_epi: 'Checklist', depositos: 'Depósito', deposito_itens: 'Item do depósito',
    ordens_servico: 'OS', usuarios_autorizados: 'Usuário', perfis: 'Perfil', avisos_config: 'Aviso por e-mail'
  };
  const ACOES = { incluiu: ['plus', 'incluiu'], editou: ['pencil', 'editou'], apagou: ['trash-2', 'apagou'] };
  // Campos com nome mais legível; o resto vira "campo com espaço".
  const CAMPOS = {
    ca: 'C.A.', ci: 'C.I.', epi_id: 'EPI', colaborador_id: 'Colaborador', variante_id: 'C.A. (cadastro)', quantidade: 'Quantidade',
    quantidade_estoque: 'Qtd. no estoque', ca_detectado: 'C.A. vinculado', estoque_minimo: 'Estoque mínimo', data_validade: 'Validade',
    data_prevista: 'Data prevista', colaborador_nome_informado: 'Colaborador (nome)', epi_nome_original: 'EPI (nome)', ativo: 'Ativo',
    admin: 'Administrador', perfil_id: 'Perfil', observacao: 'Observação', observacoes: 'Observações', funcao: 'Função', data_admissao: 'Admissão',
    descricao: 'Descrição', preco: 'Preço', preco_unitario: 'Preço unitário', preco_estimado: 'Preço estimado', fabricante: 'Fabricante', fornecedor: 'Fornecedor', responsavel: 'Responsável', numero: 'Número'
  };
  const OCULTOS = new Set(['id', 'created_by', 'created_by_email', 'origem_registro_id', 'imagem_path', 'selfie_path', 'assinatura_path',
    'validacao_selfie_path', 'validacao_assinatura_path', 'assinatura_responsavel_path', 'assinatura_motorista_path', 'boletim_path', 'xml_original', 'texto']);
  const PASSO = 60;

  let linhas = [], fim = false, carregando = false, nomes = {}, pedido = 0, espera = null;
  const filtro = { busca: '', tabela: '', acao: '', periodo: '30' };

  const nomeCampo = (k) => CAMPOS[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, ' ');
  function valor(v, k) {
    if (v === null || v === undefined || v === '') return '<span class="hst-vazio">vazio</span>';
    if (/^preco/.test(k || '') && !isNaN(v) && typeof v !== 'boolean') return esc(Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
    if (v === true) return 'sim';
    if (v === false) return 'não';
    if (typeof v === 'object') return `<code>${esc(JSON.stringify(v)).slice(0, 300)}</code>`;
    const s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split('-').reverse().join('/');
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)) return '<span class="hst-vazio">(código)</span>';
    return esc(s.length > 200 ? s.slice(0, 200) + '…' : s);
  }
  const pessoa = (l) => (l.usuario_email === 'sistema' || !l.usuario_email ? 'Sistema' : nomes[l.usuario_email] || l.usuario_email);
  const dia = (iso) => {
    const d = new Date(iso), hoje = new Date(), ontem = new Date(Date.now() - 864e5);
    const k = (x) => x.toLocaleDateString('pt-BR', TZ);
    if (k(d) === k(hoje)) return 'Hoje';
    if (k(d) === k(ontem)) return 'Ontem';
    return d.toLocaleDateString('pt-BR', { ...TZ, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  };
  const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { ...TZ, hour: '2-digit', minute: '2-digit' });

  function montar() {
    const t = tela();
    if (!t) return false;
    if ($('.hst', t)) return true;
    $('.adm-breve-box', t)?.remove();
    const raiz = document.createElement('section');
    raiz.className = 'hst';
    raiz.innerHTML = `
      <div class="hst-barra">
        <label class="hst-busca"><i data-lucide="search"></i><input type="search" data-hst-busca placeholder="Buscar por item ou pessoa" autocomplete="off"></label>
        <select data-hst-tabela aria-label="Cadastro"><option value="">Todos os cadastros</option><option value="preco">Preço alterado</option>${Object.entries(TABELAS).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select>
        <div class="avm-seg hst-seg" role="radiogroup" aria-label="O que foi feito">
          ${[['', 'Tudo'], ['incluiu', 'Incluiu'], ['editou', 'Editou'], ['apagou', 'Apagou']].map(([v, n]) => `<button type="button" role="radio" data-hst-acao="${v}" aria-checked="${filtro.acao === v}">${n}</button>`).join('')}
        </div>
        <div class="avm-seg hst-seg" role="radiogroup" aria-label="Período">
          ${[['7', '7 dias'], ['30', '30 dias'], ['', 'Tudo']].map(([v, n]) => `<button type="button" role="radio" data-hst-periodo="${v}" aria-checked="${filtro.periodo === v}">${n}</button>`).join('')}
        </div>
      </div>
      <div class="hst-lista" data-hst-lista><p class="hst-msg">Carregando…</p></div>`;
    t.appendChild(raiz);
    raiz.addEventListener('input', (e) => {
      if (e.target.matches('[data-hst-busca]')) { filtro.busca = e.target.value.trim(); clearTimeout(espera); espera = setTimeout(recarregar, 350); }
    });
    raiz.addEventListener('change', (e) => { if (e.target.matches('[data-hst-tabela]')) { filtro.tabela = e.target.value; recarregar(); } });
    raiz.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.hstAcao != null) { filtro.acao = b.dataset.hstAcao; raiz.querySelectorAll('[data-hst-acao]').forEach((x) => x.setAttribute('aria-checked', String(x === b))); return recarregar(); }
      if (b.dataset.hstPeriodo != null) { filtro.periodo = b.dataset.hstPeriodo; raiz.querySelectorAll('[data-hst-periodo]').forEach((x) => x.setAttribute('aria-checked', String(x === b))); return recarregar(); }
      if (b.matches('[data-hst-mais]')) return buscar(false);
      if (b.dataset.hstAbre != null) {
        const it = b.closest('.hst-item');
        const aberto = it.classList.toggle('is-aberto');
        b.setAttribute('aria-expanded', String(aberto));
      }
    });
    icons();
    return true;
  }

  function query() {
    let q = db().from('historico_alteracoes').select('id,em,tabela,registro,rotulo,acao,usuario_email,antes,depois').order('em', { ascending: false }).order('id', { ascending: false });
    if (filtro.tabela === 'preco') q = q.eq('tabela', 'epi_variantes').eq('acao', 'editou').not('depois->>preco', 'is', null);
    else if (filtro.tabela) q = q.eq('tabela', filtro.tabela);
    if (filtro.acao) q = q.eq('acao', filtro.acao);
    if (filtro.periodo) q = q.gte('em', new Date(Date.now() - Number(filtro.periodo) * 864e5).toISOString());
    if (filtro.busca) {
      const s = filtro.busca.replace(/[%,()*]/g, ' ').trim();
      const emails = Object.entries(nomes).filter(([, n]) => n.toLowerCase().includes(s.toLowerCase())).map(([e]) => e);
      const ou = [`rotulo.ilike.*${s}*`, `usuario_email.ilike.*${s}*`, ...emails.map((e) => `usuario_email.eq.${e}`)];
      q = q.or(ou.join(','));
    }
    return q;
  }

  async function buscar(doZero) {
    if (carregando || (!doZero && fim)) return;
    carregando = true;
    const n = ++pedido;
    if (doZero) { linhas = []; fim = false; }
    try {
      const { data, error } = await query().range(linhas.length, linhas.length + PASSO - 1);
      if (n !== pedido) return;
      if (error) throw error;
      linhas = linhas.concat(data || []);
      fim = (data || []).length < PASSO;
      desenhar();
    } catch (e) {
      console.error('[Histórico]', e);
      const l = $('[data-hst-lista]', tela());
      if (l) l.innerHTML = `<p class="hst-msg is-erro">Não foi possível carregar: ${esc(e.message || e)}</p>`;
    } finally { if (n === pedido) carregando = false; }
  }
  const recarregar = () => { carregando = false; buscar(true); };

  function detalhe(l) {
    if (l.acao === 'editou') {
      const ks = Object.keys(l.depois || {}).filter((k) => !OCULTOS.has(k));
      if (!ks.length) return '<p class="hst-msg">Só campos internos mudaram.</p>';
      return `<table class="hst-dif"><thead><tr><th>Campo</th><th>Antes</th><th>Depois</th></tr></thead><tbody>${ks.map((k) => `<tr><td>${esc(nomeCampo(k))}</td><td class="is-antes">${valor(l.antes?.[k], k)}</td><td class="is-depois">${valor(l.depois?.[k], k)}</td></tr>`).join('')}</tbody></table>`;
    }
    const d = (l.acao === 'apagou' ? l.antes : l.depois) || {};
    const ks = Object.keys(d).filter((k) => !OCULTOS.has(k) && d[k] !== null && d[k] !== '' && !(typeof d[k] === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(d[k])));
    if (!ks.length) return '<p class="hst-msg">Sem outros dados.</p>';
    return `<table class="hst-dif hst-dif--um"><tbody>${ks.map((k) => `<tr><td>${esc(nomeCampo(k))}</td><td>${valor(d[k], k)}</td></tr>`).join('')}</tbody></table>`;
  }

  function desenhar() {
    const l = $('[data-hst-lista]', tela());
    if (!l) return;
    if (!linhas.length) {
      l.innerHTML = `<div class="hst-nada"><i data-lucide="history"></i><strong>Nada por aqui</strong><span>${filtro.busca || filtro.tabela || filtro.acao ? 'Nenhuma alteração com esses filtros.' : 'O histórico começou a ser gravado em 11/12/2026. As próximas inclusões, edições e exclusões aparecem aqui.'}</span></div>`;
      icons();
      return;
    }
    let html = '', diaAtual = '';
    for (const x of linhas) {
      const d = dia(x.em);
      if (d !== diaAtual) { html += `${diaAtual ? '</ul>' : ''}<h4 class="hst-dia">${esc(d)}</h4><ul class="hst-grupo">`; diaAtual = d; }
      const [ic, verbo] = ACOES[x.acao] || ['dot', x.acao];
      const p = window.EPI_PRECOS?.troca(x);
      html += `<li class="hst-item hst-item--${x.acao}${p ? ' hst-item--preco' : ''}">
        <button type="button" class="hst-linha" data-hst-abre aria-expanded="false">
          <span class="hst-ic" aria-hidden="true"><i data-lucide="${p ? 'banknote' : ic}"></i></span>
          <span class="hst-txt">${p
            ? `<span class="hst-tab">Preço ${p.verbo}</span> <span class="hst-rot">${esc(p.nome)}</span> <b class="hst-preco">${esc(p.valores)}</b> <span class="hst-origem">${esc(p.origem ? `${p.origem}${pessoa(x) === 'Sistema' ? '' : ' · ' + pessoa(x)}` : pessoa(x))}</span>`
            : `<b>${esc(pessoa(x))}</b> ${verbo} <span class="hst-tab">${esc(TABELAS[x.tabela] || x.tabela)}</span> <span class="hst-rot">${esc(x.rotulo || '')}</span>`}</span>
          <time class="hst-hora">${hora(x.em)}</time>
          <i data-lucide="chevron-down" class="hst-seta" aria-hidden="true"></i>
        </button>
        <div class="hst-det">${detalhe(x)}</div>
      </li>`;
    }
    html += '</ul>';
    html += fim ? `<p class="hst-fim">${linhas.length} ${linhas.length === 1 ? 'alteração' : 'alterações'}${filtro.periodo ? ` nos últimos ${filtro.periodo} dias` : ''}.</p>` : '<button type="button" class="avm-btn hst-mais" data-hst-mais>Carregar mais</button>';
    l.innerHTML = html;
    icons();
  }

  async function abrir() {
    if (!montar() || !db()) return;
    try {
      const { data } = await db().rpc('epi_admin_list_usuarios');
      nomes = Object.fromEntries((data || []).filter((u) => u.nome).map((u) => [String(u.email).toLowerCase(), u.nome]));
    } catch (_) { /* sem nomes, mostra o e-mail */ }
    try { await window.EPI_PRECOS?.carregar(); } catch (_) { /* sem origem do preço */ }
    recarregar();
  }

  // Abre a tela: carrega de novo a cada vez que ela aparece.
  let visivel = false;
  setInterval(() => {
    const t = tela();
    const agora = !!t && !t.hidden && !!t.closest('.page')?.classList.contains('active');
    if (agora && !visivel) abrir();
    visivel = agora;
  }, 400);
})();
