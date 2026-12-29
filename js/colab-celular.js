(() => {
  'use strict';
  // Colaboradores no celular (css/mobile.css, .ccl): lista com foto e situação
  // do termo e, ao tocar, a ficha da pessoa com entregar, termo, O.S. e o que
  // ela já pegou. Só lê o que o app já carregou e chama as telas que existem
  // (entrega avulsa, captura do termo, histórico, cadastro). No computador a
  // página continua com a tabela de js/colab-painel.js.
  if (window.__EPI_COLAB_CELULAR__) return;
  window.__EPI_COLAB_CELULAR__ = true;

  const $ = (s, r = document) => r.querySelector(s);
  const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  const g = (nome) => { try { return { colabs: collaborators, vars: epiVariants, movs: movements, epis: epiCatalog }[nome] || []; } catch (_) { return []; } };
  const P = (...k) => { try { return typeof window.epiPode === 'function' ? window.epiPode(...k) : currentIsAdmin === true; } catch (_) { return false; } };
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const isoDe = (v) => { const s = String(v || ''); const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : s.slice(0, 10); };
  const br = (v) => { const [a, m, d] = isoDe(v).split('-'); return d ? `${d}/${m}/${a}` : ''; };
  const dataLocal = (ts) => { const d = new Date(ts); return Number.isNaN(d.getTime()) ? br(ts) : d.toLocaleDateString('pt-BR'); };
  const iniciais = (nome) => { const p = String(nome || '').trim().split(/\s+/).filter(Boolean); return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || 'C'; };
  const celular = matchMedia('(max-width:720px)');
  const naTela = () => celular.matches && !!$('.page[data-page-content="colaboradores"].active');

  let filtro = 'todos';
  let aberto = null;   // id da pessoa com a ficha aberta
  let rolagem = 0;     // onde a lista estava antes de abrir a ficha

  const termoDe = (c) => window.EPI_TERMO?.termoDe?.(c.id) || null;
  const deveTermo = (c) => c.ativo !== false && c.afastado !== true && c.nao_usa_epi !== true && !termoDe(c);
  const FILTROS = [
    { id: 'todos', nome: 'Ativos', tem: (c) => c.ativo !== false },
    { id: 'termo', nome: 'Sem termo', tem: deveTermo },
    { id: 'afastado', nome: 'Afastados', tem: (c) => c.ativo !== false && c.afastado === true },
    { id: 'desativado', nome: 'Desativados', tem: (c) => c.ativo === false }
  ];

  const selo = (cls, ic, txt) => `<span class="ccl-selo ${cls}"><i data-lucide="${ic}"></i>${h(txt)}</span>`;
  function seloTermo(c) {
    if (termoDe(c)) return selo('is-ok', 'check', 'Termo');
    if (c.nao_usa_epi === true) return selo('is-neutro', 'minus', 'Não usa EPI');
    return selo('is-alerta', 'clock-3', 'Sem termo');
  }
  const seloDaLista = (c) => (c.ativo === false ? selo('is-off', 'user-x', 'Desativado') : c.afastado === true ? selo('is-alerta', 'heart-pulse', 'Afastado') : seloTermo(c));

  function montar() {
    const pg = $('.page[data-page-content="colaboradores"]');
    if (!pg || $('.ccl', pg)) return;
    const el = document.createElement('div');
    el.className = 'ccl';
    el.innerHTML = `
      <div class="ccl-lista-tela">
        <header class="ccl-cab"><div><h2>Colaboradores</h2><p data-ccl-conta></p></div>
          <button type="button" class="ccl-novo" data-ccl-novo hidden><i data-lucide="user-plus"></i>Novo</button></header>
        <label class="ccl-busca"><i data-lucide="search"></i><input type="search" data-ccl-busca placeholder="Nome, matrícula ou função" autocomplete="off" aria-label="Buscar colaborador"></label>
        <div class="ccl-filtros" data-ccl-filtros role="group" aria-label="Filtrar"></div>
        <ul class="ccl-lista" data-ccl-lista></ul>
      </div>
      <div class="ccl-ficha" data-ccl-ficha hidden></div>`;
    pg.appendChild(el);
    el.addEventListener('click', clique);
    $('[data-ccl-busca]', el).addEventListener('input', desenharLista);
  }

  // ---- Lista ----
  function desenharLista() {
    const el = $('.ccl');
    if (!el) return;
    const todos = g('colabs');
    $('[data-ccl-novo]', el).hidden = !P('colaboradores.cadastrar');
    $('[data-ccl-filtros]', el).innerHTML = FILTROS.map((f) => `<button type="button" data-ccl-filtro="${f.id}" aria-pressed="${f.id === filtro}">${f.nome}<b>${todos.filter(f.tem).length}</b></button>`).join('');
    const busca = $('[data-ccl-busca]', el).value.trim(), q = norm(busca), dig = busca.replace(/\D+/g, '');
    const lista = todos.filter(FILTROS.find((f) => f.id === filtro).tem)
      .filter((c) => !q || norm([c.nome, c.funcao, c.cargo].filter(Boolean).join(' ')).includes(q) || (dig && String(c.matricula || '').includes(dig)))
      .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    $('[data-ccl-conta]', el).textContent = `${lista.length} ${lista.length === 1 ? 'pessoa' : 'pessoas'}`;
    const abre = P('colaboradores.consultar');
    $('[data-ccl-lista]', el).innerHTML = lista.map((c) => `<li><button type="button" data-ccl-abrir="${h(c.id)}"${abre ? '' : ' disabled'}>
        <span class="ccl-foto" data-ccl-foto="${h(c.id)}">${h(iniciais(c.nome))}</span>
        <span class="ccl-info"><b>${h(c.nome)}</b><small>${h(c.funcao || c.cargo || 'Sem função informada')}</small></span>
        ${seloDaLista(c)}</button></li>`).join('') || `<li class="ccl-nada">${filtro === 'termo' && !q ? 'Todo mundo com termo assinado.' : 'Ninguém encontrado.'}</li>`;
    icons();
    fotosPessoas();
  }

  // Foto do termo no lugar das iniciais (links já pedidos por colab-painel.js).
  function fotosPessoas() {
    document.querySelectorAll('.ccl [data-ccl-foto]').forEach((box) => {
      const url = window.EPI_COLAB_PAINEL?.foto?.(box.dataset.cclFoto);
      if (!url || box.querySelector('img')) return;
      const img = document.createElement('img');
      img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.onerror = () => img.remove();
      img.src = url;
      box.appendChild(img);
    });
  }

  // ---- Ficha ----
  function pegos(c) {
    const m = new Map();
    const ms = g('movs').filter((x) => x.colaborador_id === c.id).sort((a, b) => isoDe(b.data).localeCompare(isoDe(a.data)));
    for (const x of ms) {
      const k = x.epi_id || x.epi_nome_original || x.epi;
      if (!k) continue;
      if (!m.has(k)) m.set(k, { epiId: x.epi_id, nome: g('epis').find((e) => e.id === x.epi_id)?.nome || x.epi || x.epi_nome_original || 'EPI', ca: x.ca, tam: x.tamanho, data: x.data, vezes: 0, qtd: Number(x.quantidade) || 0 });
      m.get(k).vezes++;
    }
    return [...m.values()];
  }
  function fotoEpi(p) {
    const vs = g('vars'), ca = String(p.ca || '').trim();
    return (vs.find((v) => v.imagem_path && ca && String(v.ca || '').trim() === ca && (!p.epiId || v.epi_id === p.epiId)) || vs.find((v) => v.imagem_path && p.epiId && v.epi_id === p.epiId && v.ativo !== false) || {}).imagem_path || '';
  }
  const linha = (acao, ic, tit, sub, ok) => `<button type="button" class="ccl-linha" data-ccl-acao="${acao}"${ok ? '' : ' disabled'}><i data-lucide="${ic}"></i><span><b>${h(tit)}</b><small>${h(sub)}</small></span><i data-lucide="chevron-right"></i></button>`;
  const LIMITE = 6;

  function desenharFicha() {
    const el = $('.ccl');
    if (!el) return;
    const c = aberto && g('colabs').find((x) => x.id === aberto);
    const box = $('[data-ccl-ficha]', el);
    if (!c) aberto = null;
    $('.ccl-lista-tela', el).hidden = !!c;
    box.hidden = !c;
    if (!c) { box.innerHTML = ''; return; }
    const termo = termoDe(c), ativo = c.ativo !== false, entrega = P('entregar.entregar');
    const os = window.EPI_COLAB_PAINEL?.osDe?.(c) || null;
    const ps = pegos(c);
    // Sem termo não se entrega: o botão grande vira "Colher termo".
    const grande = !ativo || !entrega || c.nao_usa_epi === true ? ''
      : termo ? '<button type="button" class="ccl-grande" data-ccl-acao="entregar"><i data-lucide="package-plus"></i>Entregar EPI</button>'
        : '<button type="button" class="ccl-grande" data-ccl-acao="colher"><i data-lucide="signature"></i>Colher termo</button><p class="ccl-aviso">Sem o termo assinado não dá para entregar EPI.</p>';
    box.innerHTML = `
      <div class="ccl-barra"><button type="button" data-ccl-voltar><i data-lucide="arrow-left"></i>Colaboradores</button>
        ${P('colaboradores.editar', 'colaboradores.desativar', 'colaboradores.excluir') ? `<button type="button" class="ccl-mais" data-colab-menu="${h(c.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="Opções"><i data-lucide="ellipsis"></i></button>` : ''}</div>
      <section class="ccl-pessoa">
        <span class="ccl-foto is-grande" data-ccl-foto="${h(c.id)}">${h(iniciais(c.nome))}</span>
        <div><h2>${h(c.nome)}</h2><p>${h([c.funcao || c.cargo, c.setor].filter(Boolean).join(' • ') || 'Sem função informada')}</p>
          <p class="ccl-mat">${h([c.matricula ? `Mat. ${c.matricula}` : '', c.data_admissao ? `Desde ${br(c.data_admissao)}` : ''].filter(Boolean).join(' • '))}</p></div>
        <div class="ccl-selos">${ativo ? (c.afastado === true ? selo('is-alerta', 'heart-pulse', `Afastado${c.afastado_desde ? ` desde ${br(c.afastado_desde)}` : ''}`) : selo('is-ok', 'check', 'Ativo')) : selo('is-off', 'user-x', 'Desativado')}${ativo || termoDe(c) ? seloTermo(c) : ''}</div>
      </section>
      ${grande}
      <section class="ccl-bloco">
        ${linha('termo', 'file-text', 'Termo', termo ? `Assinado em ${dataLocal(termo.assinado_em)}` : c.nao_usa_epi === true ? 'Não precisa: não usa EPI' : 'Ainda não assinou', !!termo)}
        ${linha('os', 'clipboard-list', 'Ordem de serviço', os ? [os.funcao, os.data_os ? `emitida em ${br(os.data_os)}` : ''].filter(Boolean).join(' • ') : 'Nenhuma O.S. ligada', !!os)}
      </section>
      <section class="ccl-bloco ccl-pegos"><h3><i data-lucide="package"></i>O que já pegou</h3>
        ${ps.length ? `<ul>${ps.slice(0, LIMITE).map((p) => { const f = fotoEpi(p); return `<li><span class="ccl-epi"${f ? ` data-ccl-epi="${h(f)}"` : ''}><i data-lucide="hard-hat"></i></span>
          <span class="ccl-info"><b>${h(p.nome)}</b><small>${h([p.ca && p.ca !== 'N/A' ? (/^CI/i.test(p.ca) ? p.ca : `C.A. ${p.ca}`) : '', p.tam && p.tam !== 'N/A' ? `Tam. ${p.tam}` : ''].filter(Boolean).join(' • ') || 'Sem C.A.')}</small></span>
          <span class="ccl-quando"><b>${h(br(p.data).slice(0, 5))}</b><small>${p.vezes > 1 ? `${p.vezes} vezes` : '1 vez'}</small></span></li>`; }).join('')}</ul>
          <button type="button" class="ccl-tudo" data-ccl-acao="historico">Ver histórico completo</button>` : '<p class="ccl-nada">Nenhuma entrega registrada.</p>'}
      </section>`;
    icons();
    fotosPessoas();
    fotosEpis(box);
  }
  async function fotosEpis(box) {
    if (typeof variantImageUrl !== 'function') return;
    for (const b of box.querySelectorAll('[data-ccl-epi]')) {
      try { const url = await variantImageUrl(b.dataset.cclEpi); if (url && b.isConnected) b.innerHTML = `<img src="${h(url)}" alt="">`; } catch (_) {}
    }
  }

  function clique(e) {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.cclFiltro) { filtro = b.dataset.cclFiltro; return desenharLista(); }
    if (b.matches('[data-ccl-novo]')) return openColabEdit(null);
    if (b.matches('[data-colab-menu]')) return openColabMenu(b);
    if (b.dataset.cclAbrir) { rolagem = window.scrollY; aberto = b.dataset.cclAbrir; desenharFicha(); window.scrollTo({ top: 0, behavior: 'instant' }); return; }
    if (b.matches('[data-ccl-voltar]')) { aberto = null; desenharFicha(); window.scrollTo({ top: rolagem, behavior: 'instant' }); return; }
    const c = g('colabs').find((x) => x.id === aberto);
    if (!c) return;
    const acao = b.dataset.cclAcao;
    if (acao === 'entregar') return window.EPI_ENTREGA_CELULAR?.para(c);
    if (acao === 'colher') return window.EPI_TERMO_CAPTURA?.abrir(c);
    if (acao === 'termo') return window.EPI_TERMO?.abrir?.(c);
    if (acao === 'os') { const os = window.EPI_COLAB_PAINEL?.osDe?.(c); if (os) window.EPI_OS_FOLHA?.abrir?.({ os, colaborador: c }); return; }
    if (acao === 'historico') window.EPI_HISTORICO?.abrir?.(c);
  }

  function atualizar() { montar(); if (naTela()) { desenharLista(); desenharFicha(); } }
  function start() {
    atualizar();
    const pg = $('.page[data-page-content="colaboradores"]');
    let ativa = false;
    // Entrou na página: começa pela lista. Saiu: esquece a ficha aberta.
    if (pg) new MutationObserver(() => {
      const agora = pg.classList.contains('active');
      if (agora === ativa) return;
      ativa = agora; aberto = null;
      if (agora) atualizar();
    }).observe(pg, { attributes: true, attributeFilter: ['class'] });
    celular.addEventListener('change', atualizar);
    ['epi:data-loaded', 'epi:termos-carregados', 'epi:colab-ordens'].forEach((ev) => window.addEventListener(ev, atualizar));
    window.addEventListener('epi:colab-fotos', fotosPessoas);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
