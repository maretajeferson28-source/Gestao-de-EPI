(() => {
  'use strict';

  // Fila de entregas (celular): as programações feitas no PC (js/programar.js)
  // aparecem aqui. Para entregar: abre o cartão, faz a facial ou a assinatura e
  // confirma. Só então as saídas são gravadas e o estoque baixa
  // (epi_confirmar_entrega). O número de pendentes aparece na aba da barra.
  if (window.__EPI_FILA__) return;
  window.__EPI_FILA__ = true;

  const $ = (id) => document.getElementById(id);
  const db = () => { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } };
  const isAdmin = () => { try { return typeof window.epiPode === 'function' ? window.epiPode('entregar.consultar') : currentIsAdmin === true; } catch (_) { return false; } };
  const colabs = () => { try { return Array.isArray(collaborators) ? collaborators : []; } catch (_) { return []; } };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => new Intl.NumberFormat('pt-BR').format(Number(n) || 0);
  const hoje = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const dataBR = (iso) => { const [y, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${y}` : ''; };
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  // Item da fila: EPI (catálogo) ou uniforme (peça de uma sala).
  const nomeItem = (i) => i.epis?.nome || i.deposito_itens?.peca || 'EPI';
  const detalheItem = (i) => (i.deposito_item_id
    ? [i.deposito_itens?.depositos?.nome, i.tamanho ? 'Tam. ' + i.tamanho : '', i.ca ? 'C.A. ' + i.ca : ''].filter(Boolean).join(' · ')
    : [i.epi_variantes?.apelido, codigo(i.ca), i.tamanho ? 'Tam. ' + i.tamanho : ''].filter(Boolean).join(' · '));
  const codigo = (ca) => (ca ? (/^CI-/i.test(ca) ? ca : 'C.A. ' + ca) : 'Sem C.A.');

  // Lista só para conferir (sem editar), igual à da Entrega avulsa: foto, nome,
  // C.A. e quantidade. Uniforme não tem foto no cadastro: fica a camiseta.
  const itensDe = (p) => [...(p.entregas_programadas_itens || [])].sort((a, b) => a.ordem - b.ordem);
  const fotoDe = (i) => {
    if (i.deposito_item_id) return '';
    if (i.epi_variantes?.imagem_path) return i.epi_variantes.imagem_path;
    try { return epiVariants.find((v) => v.epi_id === i.epi_id && v.imagem_path)?.imagem_path || ''; } catch (_) { return ''; }
  };
  const linhaItem = (i) => `<li class="fl-item">
      <span class="fl-foto" data-fl-foto="${esc(fotoDe(i))}"><i data-lucide="${i.deposito_item_id ? 'shirt' : 'hard-hat'}"></i></span>
      <span class="fl-info"><b>${esc(nomeItem(i))}</b><small>${esc(detalheItem(i))}</small></span>
      <span class="fl-qtd">${fmt(i.quantidade)}×</span><i data-lucide="circle-check" class="fl-ok"></i></li>`;
  // Põe a imagem no lugar do ícone; se falhar, o ícone fica.
  const porImagem = (box, url) => new Promise((ok) => {
    if (!url) return ok(false);
    const img = new Image();
    img.alt = '';
    img.onload = () => { box.replaceChildren(img); ok(true); };
    img.onerror = () => ok(false);
    img.src = url;
  });
  function pintarFotos(raiz) {
    if (typeof variantImageUrl !== 'function') return;
    raiz.querySelectorAll('[data-fl-foto]').forEach(async (box) => {
      const path = box.dataset.flFoto;
      if (!path || box.querySelector('img')) return;
      try { await porImagem(box, await variantImageUrl(path)); } catch (_) { /* fica o ícone */ }
    });
  }
  function pintarRostos(raiz) {
    raiz.querySelectorAll('[data-fl-rosto]').forEach(async (box) => {
      const id = box.dataset.flRosto;
      try {
        if (await porImagem(box, window.EPI_COLAB_PAINEL?.foto?.(id))) return;
        const path = window.EPI_TERMO?.termoDe?.(id)?.selfie_path;
        if (!path) return;
        const { data } = await db().storage.from(window.EPI_TERMO.bucket).createSignedUrl(path, 600);
        await porImagem(box, data?.signedUrl);
      } catch (_) { /* fica o bonequinho */ }
    });
  }

  let fila = [];
  let expandida = null; // cartão aberto na lista (um por vez)
  let aberta = null; // programação em entrega
  const validacao = { facial: null, assinatura: null };

  // ---- Contador no menu (Fila de entregas) ----
  function marcarBadge(n) {
    document.querySelectorAll('[data-fila-badge]').forEach((b) => { b.textContent = n > 99 ? '99+' : String(n); b.hidden = !n; });
  }

  // ---- Sininho de notificações (ao lado do Sincronizar) ----
  // Um aviso por acontecimento, do mais novo para o mais velho: entrega
  // esperando na fila, entrega feita e termo assinado (os dois últimos, por
  // DIAS_AVISO dias). Cada tipo tem o seu ícone em TIPOS. "Novas" = criadas
  // depois da última vez que o sininho foi aberto neste aparelho.
  const VISTO = 'epi-notif-visto';
  const DIAS_AVISO = 7;
  const TIPOS = {
    fila: { icone: 'list-checks', nome: 'Na fila' },
    entrega: { icone: 'package', nome: 'Entregue' },
    termo: { icone: 'user', nome: 'Termo assinado' }
  };
  let notifs = [];
  const ehNova = (n, visto) => !n.meu && Date.parse(n.quando) > visto;
  const lerVisto = () => { try { return Number(localStorage.getItem(VISTO)) || 0; } catch (_) { return 0; } };
  const gravarVisto = () => { try { localStorage.setItem(VISTO, String(Date.now())); } catch (_) { /* sem armazenamento */ } };
  const haQuanto = (iso) => {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (min < 1) return 'agora';
    if (min < 60) return `há ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `há ${h} h`;
    const d = Math.round(h / 24);
    return `há ${d} dia${d > 1 ? 's' : ''}`;
  };

  function montarSino() {
    if (!isAdmin()) return;
    document.querySelectorAll('[data-sync-btn]').forEach((sync) => {
      if (sync.previousElementSibling?.matches?.('[data-notif-btn]')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.notifBtn = sync.dataset.syncBtn;
      b.className = sync.dataset.syncBtn === 'celular' ? 'mobile-only notif-btn notif-btn-mobile' : 'btn compact notif-btn';
      b.setAttribute('aria-label', 'Notificações');
      b.title = 'Notificações';
      b.innerHTML = '<i data-lucide="bell"></i><span class="notif-badge" hidden></span>';
      sync.insertAdjacentElement('beforebegin', b);
      b.addEventListener('click', (e) => { e.stopPropagation(); alternarPainel(b); });
    });
    icons();
    renderSino();
  }

  function renderSino() {
    const visto = lerVisto();
    const novos = notifs.filter((n) => ehNova(n, visto)).length;
    document.querySelectorAll('.notif-badge').forEach((b) => { b.textContent = novos > 99 ? '99+' : String(novos); b.hidden = !novos; });
    document.querySelectorAll('[data-notif-btn]').forEach((b) => b.classList.toggle('tem-novo', !!novos));
  }

  const painel = document.createElement('div');
  painel.className = 'notif-painel';
  painel.hidden = true;
  painel.setAttribute('role', 'dialog');
  painel.setAttribute('aria-label', 'Notificações');

  function alternarPainel(botao) {
    if (!painel.hidden) return fecharPainel();
    const visto = lerVisto();
    const novas = notifs.filter((n) => ehNova(n, visto)).length;
    painel.innerHTML = `
      <div class="notif-topo"><i data-lucide="bell"></i><strong>Notificações</strong>${novas ? `<span>${novas} ${novas === 1 ? 'nova' : 'novas'}</span>` : ''}</div>
      ${notifs.length ? `<ul class="notif-lista">${notifs.map((n) => {
        const novo = ehNova(n, visto);
        return `<li><button type="button" data-notif-abrir="${n.tipo}" class="is-${n.tipo}${novo ? ' is-novo' : ''}">
          <span class="notif-icone"><i data-lucide="${TIPOS[n.tipo].icone}"></i></span>
          <span class="notif-texto"><strong>${esc(n.nome || 'Colaborador')}</strong>
            <small>${[TIPOS[n.tipo].nome, n.detalhe, haQuanto(n.quando)].filter(Boolean).map(esc).join(' · ')}</small></span>
          ${novo ? '<span class="notif-ponto" aria-label="Nova"></span>' : ''}
        </button></li>`;
      }).join('')}</ul>` : '<div class="notif-vazio"><span><i data-lucide="check"></i></span><strong>Tudo em dia</strong><small>Nenhuma notificação por aqui.</small></div>'}`;
    painel.hidden = false;
    icons();
    const r = botao.getBoundingClientRect();
    painel.style.top = `${r.bottom + 8}px`;
    if (window.innerWidth <= 720) { painel.style.left = '12px'; painel.style.right = '12px'; }
    else { painel.style.left = ''; painel.style.right = `${Math.max(12, window.innerWidth - r.right)}px`; }
    gravarVisto();
    renderSino();
  }
  function fecharPainel() { painel.hidden = true; }
  // O sininho do Dashboard (js/dash-hero.js) abre o mesmo painel, ancorado nele.
  window.epiAlternarNotificacoes = (botao) => { if (isAdmin()) alternarPainel(botao); };
  painel.addEventListener('click', (e) => {
    const tipo = e.target.closest('[data-notif-abrir]')?.dataset.notifAbrir;
    if (!tipo) return;
    fecharPainel();
    const celular = window.innerWidth <= 720;
    // No celular não há Movimentações nem Colaboradores: vai para o Início e para o Termo.
    if (tipo === 'termo' && celular) { window.EPI_TERMO_CAPTURA?.abrir(); return; }
    const pagina = { fila: 'fila', entrega: celular ? 'inicio' : 'movimentacoes', termo: 'colaboradores' }[tipo];
    document.querySelector(`.nav [data-page="${pagina}"]`)?.click();
  });
  document.addEventListener('click', (e) => { if (!painel.hidden && !painel.contains(e.target)) fecharPainel(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharPainel(); });

  async function contar() {
    if (!isAdmin() || !db() || !navigator.onLine) return;
    montarSino();
    const desde = new Date(Date.now() - DIAS_AVISO * 864e5).toISOString();
    const [f, m, t] = await Promise.all([
      db().from('entregas_programadas')
        .select('id,created_at,data_prevista,colaboradores(nome),entregas_programadas_itens(quantidade)')
        .eq('status', 'programada').order('created_at', { ascending: false }).limit(30),
      // Só o que foi entregue por este app: as importações não são acontecimento.
      db().from('movimentacoes_epi')
        .select('id,created_at,colaborador_id,colaborador_nome_informado,quantidade,responsavel,programacao_id')
        .in('origem', ['Site Gestão EPI', 'Fila de entregas']).gte('created_at', desde)
        .order('created_at', { ascending: false }).limit(200),
      db().from('termos_epi')
        .select('id,assinado_em,created_by_email,colaborador_id')
        .not('assinatura_path', 'is', null).gte('assinado_em', desde)
        .order('assinado_em', { ascending: false }).limit(30)
    ]);
    if (f.error) return;
    const qtdItens = (n) => `${fmt(n)} ${n === 1 ? 'item' : 'itens'}`;
    const eu = (document.getElementById('sideUserName')?.textContent || '').trim();
    let email = '';
    try { email = (await db().auth.getSession()).data.session?.user?.email || ''; } catch (_) { /* sem sessão */ }
    // Uma entrega grava uma linha por item: junta as da mesma programação ou do
    // mesmo colaborador no mesmo minuto.
    const feitas = new Map();
    for (const x of m.data || []) {
      const k = x.programacao_id || `${x.colaborador_id || x.colaborador_nome_informado}|${x.created_at.slice(0, 16)}`;
      const e = feitas.get(k) || { tipo: 'entrega', quando: x.created_at, nome: x.colaborador_nome_informado, total: 0, meu: !!eu && x.responsavel === eu };
      e.total += Number(x.quantidade) || 0;
      feitas.set(k, e);
    }
    const nomeDe = (id) => colabs().find((c) => c.id === id)?.nome || '';
    notifs = [
      ...(f.data || []).map((n) => ({
        tipo: 'fila', quando: n.created_at, nome: n.colaboradores?.nome,
        detalhe: `${qtdItens((n.entregas_programadas_itens || []).reduce((a, i) => a + Number(i.quantidade || 0), 0))} · ${dataBR(n.data_prevista).slice(0, 5)}`
      })),
      ...[...feitas.values()].map((e) => ({ ...e, detalhe: qtdItens(e.total) })),
      ...(t.data || []).map((x) => ({ tipo: 'termo', quando: x.assinado_em, nome: nomeDe(x.colaborador_id), meu: !!email && x.created_by_email === email }))
    ].sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando)).slice(0, 30);
    marcarBadge((f.data || []).length);
    renderSino();
  }

  // ---- Lista ----
  async function carregar() {
    const box = $('filaLista');
    if (!box || !isAdmin()) return;
    if (!navigator.onLine) { box.innerHTML = '<p class="fila-vazio">Sem internet. A fila aparece quando voltar o sinal.</p>'; return; }
    box.innerHTML = '<p class="fila-vazio">Carregando…</p>';
    const { data, error } = await db().from('entregas_programadas')
      .select('id,colaborador_id,data_prevista,observacao,created_at,colaboradores(nome),entregas_programadas_itens(id,ordem,quantidade,tamanho,ca,epi_id,epis(nome),epi_variantes(apelido,imagem_path),deposito_item_id,deposito_itens(peca,depositos(nome)))')
      .eq('status', 'programada')
      .order('data_prevista', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) { box.innerHTML = `<p class="fila-vazio">Não foi possível carregar a fila: ${esc(error.message)}</p>`; return; }
    fila = data || [];
    marcarBadge(fila.length);
    if (!fila.length) { box.innerHTML = '<div class="fila-vazio-grande"><i data-lucide="party-popper"></i><strong>Nenhuma entrega na fila</strong><span>As entregas programadas no PC aparecem aqui.</span></div>'; icons(); return; }
    box.innerHTML = fila.map((p) => {
      const itens = itensDe(p);
      const total = itens.reduce((a, i) => a + Number(i.quantidade || 0), 0);
      const qtd = `${fmt(total)} ${total === 1 ? 'item' : 'itens'}`;
      const atrasada = String(p.data_prevista) < hoje();
      const ehHoje = String(p.data_prevista) === hoje();
      const abertoAqui = expandida === p.id;
      return `<article class="fila-card fl-card${abertoAqui ? ' is-aberto' : ''}" style="--itens:${itens.length}">
        <button type="button" class="fl-cab" data-expandir="${esc(p.id)}" aria-expanded="${abertoAqui}">
          <span class="fl-rosto" data-fl-rosto="${esc(p.colaborador_id)}"><i data-lucide="user"></i></span>
          <span class="fl-quem"><strong>${esc(p.colaboradores?.nome || 'Colaborador')}</strong>
            <small>${qtd} · <span class="fila-data${atrasada ? ' is-atrasada' : ehHoje ? ' is-hoje' : ''}">${atrasada ? 'Atrasada · ' : ehHoje ? 'Hoje · ' : ''}${dataBR(p.data_prevista)}</span></small></span>
          <i data-lucide="chevron-down" class="fl-seta"></i>
        </button>
        <div class="fl-corpo"${abertoAqui ? '' : ' hidden'}>
          <ul class="fl-itens">${itens.map(linhaItem).join('')}</ul>
          ${p.observacao ? `<p class="fila-obs"><i data-lucide="message-square"></i>${esc(p.observacao)}</p>` : ''}
          <footer>
            <button class="btn compact fila-cancelar" type="button" data-cancelar="${esc(p.id)}">Cancelar</button>
            <button class="btn primary compact" type="button" data-entregar="${esc(p.id)}"><i data-lucide="package-check"></i>Entregar ${qtd}</button>
          </footer>
        </div>
      </article>`;
    }).join('');
    icons();
    pintarRostos(box);
    if (expandida) pintarFotos(box.querySelector('.fl-card.is-aberto') || document.createElement('div'));
    marcarMais();
  }

  // Esmaece o fim da lista enquanto houver item escondido embaixo.
  function marcarMais() {
    const ul = $('filaLista').querySelector('.fl-card.is-aberto .fl-itens');
    ul?.classList.toggle('tem-mais', ul.scrollHeight - ul.clientHeight - ul.scrollTop > 4);
  }

  // Abre um cartão e fecha o que estava aberto; tocar de novo fecha.
  function expandir(id) {
    expandida = expandida === id ? null : id;
    $('filaLista').querySelectorAll('.fl-card').forEach((card) => {
      const cab = card.querySelector('[data-expandir]'), abre = cab.dataset.expandir === expandida;
      card.classList.toggle('is-aberto', abre);
      cab.setAttribute('aria-expanded', String(abre));
      card.querySelector('.fl-corpo').hidden = !abre;
      if (abre) { pintarFotos(card); card.scrollIntoView({ block: 'nearest' }); }
    });
    marcarMais();
  }

  async function cancelar(id) {
    if (!confirm('Cancelar esta entrega? Ela sai da fila.')) return;
    const { error } = await db().from('entregas_programadas')
      .update({ status: 'cancelada', cancelada_em: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', id).eq('status', 'programada');
    if (error) return alert('Não foi possível cancelar: ' + error.message);
    carregar();
    contar();
  }

  // ---- Tela de entrega ----
  function telaMsg(texto, erro = false) { const el = $('filaTelaMsg'); el.textContent = texto; el.classList.toggle('is-error', erro); }

  // Uma das duas basta (supabase/fila-facial-ou-assinatura.sql).
  const validado = () => !!(validacao.facial?.ok || validacao.assinatura);

  function marcarValidacao() {
    const f = $('filaFacial'), a = $('filaAssinatura');
    f.classList.toggle('is-ok', !!validacao.facial?.ok);
    a.classList.toggle('is-ok', !!validacao.assinatura);
    f.innerHTML = `<i data-lucide="${validacao.facial?.ok ? 'check' : 'scan-face'}"></i>${validacao.facial?.ok ? 'Facial ok' : 'Facial'}`;
    a.innerHTML = `<i data-lucide="${validacao.assinatura ? 'check' : 'signature'}"></i>${validacao.assinatura ? 'Assinado' : 'Assinatura'}`;
    $('filaConfirmar').disabled = !validado();
    icons();
  }

  function abrirEntrega(id) {
    aberta = fila.find((p) => p.id === id);
    if (!aberta) return;
    validacao.facial = null; validacao.assinatura = null;
    const col = colabs().find((c) => c.id === aberta.colaborador_id);
    const temTermo = window.EPI_TERMO?.temAssinatura?.(aberta.colaborador_id);
    const itens = itensDe(aberta);
    $('filaTelaNome').textContent = aberta.colaboradores?.nome || col?.nome || 'Colaborador';
    $('filaTelaData').textContent = 'Programada para ' + dataBR(aberta.data_prevista);
    $('filaTelaTermo').innerHTML = temTermo ? '<i data-lucide="shield-check"></i>Termo assinado'
      : '<i data-lucide="triangle-alert"></i>Sem termo assinado: colete o termo (aba Termo) antes de entregar';
    $('filaTelaTermo').className = 'fila-termo ' + (temTermo ? 'is-ok' : 'is-ruim');
    $('filaTelaItens').innerHTML = itens.map(linhaItem).join('');
    $('filaTelaObs').textContent = aberta.observacao || '';
    $('filaTelaObs').hidden = !aberta.observacao;
    $('filaFacial').disabled = $('filaAssinatura').disabled = !temTermo;
    telaMsg(temTermo ? 'Escolha a facial ou a assinatura do colaborador para confirmar.' : '', false);
    marcarValidacao();
    $('filaTela').hidden = false;
    document.body.classList.add('fila-tela-aberta');
    pintarFotos($('filaTelaItens'));
    if (navigator.onLine) window.EPI_FACE?.preparar?.();
  }

  function fecharEntrega() {
    $('filaTela').hidden = true;
    document.body.classList.remove('fila-tela-aberta');
    aberta = null;
  }

  async function validar(tipo) {
    const col = colabs().find((c) => c.id === aberta?.colaborador_id);
    if (!col) return telaMsg('Colaborador não encontrado no cadastro.', true);
    const blob = tipo === 'face' ? await window.EPI_TERMO_CAPTURA?.face(col) : await window.EPI_TERMO_CAPTURA?.assinatura(col);
    if (!blob) return;
    if (tipo === 'assinatura') { validacao.assinatura = blob; telaMsg('Assinatura registrada.'); return marcarValidacao(); }
    telaMsg('Comparando com a foto do termo…');
    const r = await window.EPI_FACE?.comparar(col.id, blob);
    const pct = r?.semelhanca != null ? Math.round(r.semelhanca * 100) : null;
    if (r?.ok) { validacao.facial = { ok: true, semelhanca: r.semelhanca, termoId: r.termoId }; telaMsg(`Rosto confere com o termo (${pct}%).`); }
    else { validacao.facial = null; telaMsg(r?.erro || (pct == null ? 'Não foi possível comparar agora. Tente de novo.' : `Rosto não confere com o termo (${pct}%). Tente com mais luz e o rosto centralizado.`), true); }
    marcarValidacao();
  }

  async function confirmar() {
    if (!aberta || !validado()) return;
    if (!navigator.onLine) return telaMsg('Sem internet: a entrega da fila precisa de sinal para confirmar.', true);
    const itens = itensDe(aberta).map((i) => ({ id: i.id, quantidade: Number(i.quantidade) || 0 }));
    if (!itens.some((i) => i.quantidade > 0)) return telaMsg('Nenhum item com quantidade para entregar.', true);
    const botao = $('filaConfirmar');
    botao.disabled = true;
    telaMsg('Salvando a entrega…');
    try {
      let path = null;
      if (validacao.assinatura) {
        path = `entregas/${aberta.colaborador_id}/${aberta.id}-assinatura.png`;
        const up = await db().storage.from('termos-epi').upload(path, validacao.assinatura, { contentType: 'image/png', upsert: true });
        if (up.error) throw up.error;
      }
      const f = validacao.facial?.ok ? validacao.facial : null;
      const responsavel = (document.getElementById('sideUserName')?.textContent || '').trim();
      const { error } = await db().rpc('epi_confirmar_entrega', {
        p_programacao: aberta.id, p_itens: itens, p_responsavel: responsavel && responsavel !== 'Usuário' ? responsavel : '',
        p_validacao: { assinatura_path: path, facial_ok: !!f, semelhanca: f?.semelhanca ?? null, termo_id: f?.termoId || null }
      });
      if (error) throw error;
      const nome = aberta.colaboradores?.nome || 'colaborador';
      fecharEntrega();
      try { if (typeof loadAll === 'function') await loadAll(false); } catch (_) { /* recarrega na próxima abertura */ }
      await carregar();
      contar();
      const aviso = $('filaAviso');
      aviso.textContent = `Entrega de ${nome} confirmada e baixada do estoque.`;
      aviso.hidden = false;
      setTimeout(() => { aviso.hidden = true; }, 6000);
    } catch (err) {
      telaMsg('Não foi possível confirmar: ' + (err.message || err), true);
      botao.disabled = false;
    }
  }

  function start() {
    if (!$('filaLista')) return;
    document.body.appendChild(painel);
    document.querySelector('.nav [data-page="fila"]')?.addEventListener('click', carregar);
    $('filaLista').addEventListener('click', (e) => {
      const ent = e.target.closest('[data-entregar]'); if (ent) return abrirEntrega(ent.dataset.entregar);
      const can = e.target.closest('[data-cancelar]'); if (can) return cancelar(can.dataset.cancelar);
      const cab = e.target.closest('[data-expandir]'); if (cab) expandir(cab.dataset.expandir);
    });
    $('filaLista').addEventListener('scroll', marcarMais, { capture: true, passive: true });
    window.addEventListener('resize', marcarMais);
    $('filaTelaFechar').addEventListener('click', fecharEntrega);
    $('filaFacial').addEventListener('click', () => validar('face'));
    $('filaAssinatura').addEventListener('click', () => validar('assinatura'));
    $('filaConfirmar').addEventListener('click', confirmar);
    // Contador: ao carregar os dados do app, ao voltar o sinal e a cada 1 minuto.
    window.addEventListener('epi:data-loaded', contar);
    window.addEventListener('online', contar);
    setInterval(contar, 60000);
    contar();
  }

  // Vinda do check-list: recarrega a fila e abre a entrega que acabou de nascer.
  window.EPI_FILA = { carregar, contar, abrir: async (id) => { await carregar(); abrirEntrega(id); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
