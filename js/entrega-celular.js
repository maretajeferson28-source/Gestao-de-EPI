(() => {
  'use strict';
  // Entrega avulsa no celular (css/mobile.css, .ecl): colaborador, vários EPIs
  // com foto, C.A., estoque, tamanho e quantidade, e "Registrar entrega", que
  // pede a facial ou a assinatura e grava uma saída por item. No computador a
  // página "nova" segue com o formulário antigo (#saidaForm), que fica escondido
  // no celular. As regras são as mesmas do formulário: termo assinado, validação
  // do colaborador e, sem internet, a entrega fica guardada no aparelho.
  if (window.__EPI_ENTREGA_CELULAR__) return;
  window.__EPI_ENTREGA_CELULAR__ = true;

  const $ = (s, r = document) => r.querySelector(s);
  const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  const g = (nome) => { try { return { colabs: collaborators, epis: epiCatalog, vars: epiVariants, movs: movements }[nome] || []; } catch (_) { return []; } };
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const normCa = (c) => String(c || '').replace(/\D+/g, '').replace(/^0+/, '');
  const hojeIso = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const BOLSA = 'Bolsa Reserva';

  let colab = null;          // { id, nome } ou { bolsa: true, nome }
  let itens = [];            // { key, epi, vars, varId, tam, tams, qtd }
  let chave = 0;
  let aberto = null;         // key do item em cartão grande; os outros viram linha
  const saldos = new Map();  // epiId -> Map(ca -> saldo)
  const fotos = new Map();   // imagem_path -> url

  const variantes = (epiId) => g('vars').filter((v) => v.epi_id === epiId && v.ativo !== false);
  function caPrincipal(epiId) {
    const vs = variantes(epiId);
    const valido = (v) => String(v.situacao || '').toLocaleUpperCase('pt-BR').includes('VÁLID');
    return vs.slice().sort((a, b) => (valido(b) - valido(a)) || String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0] || null;
  }
  const tamanhosDe = (epiId) => {
    const t = [...new Set(g('movs').filter((m) => m.epi_id === epiId).map((m) => String(m.tamanho || '').trim()).filter((x) => x && x !== 'N/A'))];
    return t.sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  };
  // Último tamanho que o colaborador escolhido recebeu deste EPI.
  const isoDe = (v) => { const s = String(v || ''); const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : s.slice(0, 10); };
  function ultimoTamanho(epiId) {
    if (!colab || colab.bolsa) return '';
    const m = g('movs').filter((x) => x.epi_id === epiId && x.colaborador_id === colab.id && x.tamanho && x.tamanho !== 'N/A')
      .sort((a, b) => isoDe(b.data).localeCompare(isoDe(a.data)))[0];
    return m ? String(m.tamanho).trim() : '';
  }
  // Botas: o estoque mora na Sala de Uniformes Novos, por C.A. e tamanho.
  const tamSala = new Map(); // epiId -> [{ ca, tamanho, quantidade }]
  async function saldoDoEpi(epiId) {
    if (saldos.has(epiId)) return saldos.get(epiId);
    let mapa = new Map();
    try {
      const [ca, tam] = await Promise.all([sb.rpc('epi_stock_por_ca', { p_epi: epiId }), sb.rpc('epi_stock_por_tamanho', { p_epi: epiId })]);
      if (!ca.error) mapa = new Map((ca.data || []).map((r) => [normCa(r.ca), Number(r.saldo) || 0]));
      tamSala.set(epiId, tam.error ? [] : tam.data || []);
    } catch (_) {}
    saldos.set(epiId, mapa);
    return mapa;
  }
  const normTam = (t) => String(t || '').trim().toUpperCase();
  const tamsDaSala = (epiId, v) => (tamSala.get(epiId) || []).filter((r) => normCa(r.ca) === normCa(v?.ca));
  const ehBota = (epiId) => (tamSala.get(epiId) || []).length > 0;
  const fotoPath = (it) => {
    const v = it.vars.find((x) => x.id === it.varId);
    return v?.imagem_path || it.vars.find((x) => x.imagem_path)?.imagem_path || null;
  };

  // ---- Montagem ----
  function montar() {
    const pg = $('.page[data-page-content="nova"]');
    if (!pg || $('.ecl', pg)) return;
    const el = document.createElement('div');
    el.className = 'ecl';
    el.innerHTML = `
      <header class="ecl-cab"><h2>Entrega avulsa</h2><p>Registre a entrega de EPIs ao colaborador.</p></header>
      <button type="button" class="ecl-colab" data-ecl-colab><span class="ecl-rosto" data-ecl-rosto><i data-lucide="user"></i></span><span class="ecl-colab-nome" data-ecl-colab-nome>Escolher colaborador</span><i data-lucide="chevron-down"></i></button>
      <p class="ecl-aviso" data-ecl-aviso hidden></p>
      <section class="ecl-card">
        <h3 class="ecl-tit"><i data-lucide="package"></i><span>Itens da entrega</span><button type="button" class="ecl-add" data-ecl-add aria-label="Adicionar EPI"><i data-lucide="plus"></i></button></h3>
        <div class="ecl-itens" data-ecl-itens></div>
        <p class="ecl-msg" data-ecl-msg aria-live="polite"></p>
        <div class="ecl-pe"><span data-ecl-conta></span><button type="button" class="ecl-registrar" data-ecl-registrar disabled><i data-lucide="check"></i>Registrar</button></div>
      </section>
      <div class="ecl-folha" data-ecl-folha hidden role="dialog" aria-modal="true">
        <div class="ecl-folha-fundo" data-ecl-fechar></div>
        <div class="ecl-folha-caixa">
          <div class="ecl-folha-cab"><strong data-ecl-folha-tit></strong><button type="button" data-ecl-fechar aria-label="Fechar"><i data-lucide="x"></i></button></div>
          <div data-ecl-folha-corpo></div>
        </div>
      </div>`;
    pg.appendChild(el);
    ligar(el);
    desenhar();
    // Card mudou de tamanho (tela girou, apareceu um aviso): o item em escolha continua à vista.
    new ResizeObserver(() => { if (itens.length && el.offsetHeight) posicionar(false); }).observe($('[data-ecl-itens]', el));
    icons();
  }

  // ---- Lista de itens ----
  function desenhar() {
    const el = $('.ecl'); if (!el) return;
    const box = $('[data-ecl-itens]', el);
    box.innerHTML = itens.map((it) => {
      const v = it.vars.find((x) => x.id === it.varId);
      // Bota: o estoque que vale é o do tamanho escolhido na sala.
      const bota = ehBota(it.epi.id), daSala = bota ? tamsDaSala(it.epi.id, v) : [];
      const s = !saldos.has(it.epi.id) ? null
        : bota ? (it.tam ? daSala.filter((r) => normTam(r.tamanho) === normTam(it.tam)).reduce((t, r) => t + (Number(r.quantidade) || 0), 0) : undefined)
        : v ? saldos.get(it.epi.id).get(normCa(v.ca)) || 0 : 0;
      const est = s === undefined ? '<em>escolha o tamanho</em>' : s == null ? '<em>consultando…</em>' : s <= 0 ? `<b class="is-ruim">${bota ? 'tamanho acabou' : 'sem estoque'}</b>` : it.qtd > s ? `<b class="is-aviso">só ${s}</b>` : bota ? `<b class="is-ok">${s} no tam. ${h(it.tam)}</b>` : '<b class="is-ok">disponível</b>';
      if (bota) it.tams = [...new Set(daSala.map((r) => r.tamanho))];
      const qtdTam = (t) => daSala.filter((r) => normTam(r.tamanho) === normTam(t)).reduce((n, r) => n + (Number(r.quantidade) || 0), 0);
      const url = fotos.get(fotoPath(it)), foto = url ? `<img src="${h(url)}" alt="">` : '<i data-lucide="hard-hat"></i>';
      const caLinha = it.vars.length > 1
        ? `<select data-ecl-ca="${it.key}" aria-label="C.A.">${it.vars.map((x) => `<option value="${h(x.id)}"${x.id === it.varId ? ' selected' : ''}>C.A. ${h(x.ca)}</option>`).join('')}</select>`
        : `<span>C.A. <b>${h(v?.ca || 'sem C.A.')}</b></span>`;
      if (it.key !== aberto) {
        const det = [v?.ca ? `C.A. ${h(v.ca)}` : 'sem C.A.', it.tam ? `tam. ${h(it.tam)}` : (it.tams.length ? '<em>sem tamanho</em>' : '')].filter(Boolean).join(' · ');
        return `<button type="button" class="ecl-pronto" data-ecl-abrir="${it.key}">
          <span class="ecl-pronto-foto" data-ecl-foto="${it.key}">${foto}</span>
          <span class="ecl-pronto-info"><b>${h(it.epi.nome)}</b><small>${det}</small></span>
          <span class="ecl-pronto-qtd">${it.qtd}×</span><i data-lucide="circle-check" class="ecl-pronto-ok"></i></button>`;
      }
      if (it.tam && !it.tams.includes(it.tam)) it.tams.push(it.tam);
      const tam = it.tams.length ? `<div class="ecl-campo"><span>Tamanho</span><select data-ecl-tam="${it.key}"><option value="">Qual?</option>${it.tams.map((t) => `<option value="${h(t)}"${t === it.tam ? ' selected' : ''}>${h(t)}${bota ? ` · ${qtdTam(t) > 0 ? qtdTam(t) : 'acabou'}` : ''}</option>`).join('')}</select></div>` : '';
      // Com tamanho, os campos ocupam a largura toda, embaixo da foto.
      const campos = `<div class="ecl-campos${tam ? '' : ' so-qtd'}">${tam}
          <div class="ecl-campo"><span>Quantidade</span><div class="ecl-passo"><button type="button" data-ecl-passo="${it.key}" data-d="-1" aria-label="Menos">−</button><output>${it.qtd}</output><button type="button" data-ecl-passo="${it.key}" data-d="1" aria-label="Mais">+</button></div></div>
        </div>`;
      return `<article class="ecl-item" data-key="${it.key}">
        <div class="ecl-foto" data-ecl-foto="${it.key}">${foto}</div>
        <div class="ecl-info">
          <div class="ecl-item-cab"><strong>${h(it.epi.nome)}</strong><button type="button" class="ecl-feito" data-ecl-feito aria-label="Fechar ${h(it.epi.nome)}"><i data-lucide="circle-check"></i></button></div>
          <p class="ecl-linha"><i data-lucide="tag"></i>${caLinha}<button type="button" class="ecl-tirar" data-ecl-tirar="${it.key}" aria-label="Tirar ${h(it.epi.nome)}"><i data-lucide="trash-2"></i></button></p>
          <p class="ecl-linha"><i data-lucide="layers"></i><span>Estoque: ${est}</span></p>
          ${tam ? '' : campos}
        </div>
        ${tam ? campos : ''}
      </article>`;
    }).join('') || '<button type="button" class="ecl-vazio" data-ecl-add><i data-lucide="hard-hat"></i><b>Nenhum EPI ainda</b><span>Toque para escolher o que vai entregar</span></button>';
    const n = itens.reduce((t, it) => t + it.qtd, 0);
    $('[data-ecl-conta]', el).textContent = itens.length ? `${n} ${n === 1 ? 'item' : 'itens'}` : '';
    $('[data-ecl-colab-nome]', el).textContent = colab ? colab.nome : 'Escolher colaborador';
    $('[data-ecl-colab]', el).classList.toggle('is-vazio', !colab);
    rosto();
    // Termo: quem não assinou não recebe.
    const semTermo = colab && !colab.bolsa && !window.EPI_TERMO?.temAssinatura?.(colab.id);
    const aviso = $('[data-ecl-aviso]', el);
    aviso.textContent = semTermo ? `${colab.nome} não tem termo assinado. Colete o termo na aba Termo antes de entregar.` : '';
    aviso.hidden = !semTermo;
    $('[data-ecl-registrar]', el).disabled = !colab || !itens.length || semTermo;
    icons();
    pintarFotos();
  }
  async function pintarFotos() {
    if (typeof variantImageUrl !== 'function') return;
    for (const it of itens) {
      const p = fotoPath(it), box = $(`[data-ecl-foto="${it.key}"]`);
      if (!p || !box) continue;
      try {
        if (!fotos.has(p)) fotos.set(p, await variantImageUrl(p));
        const url = fotos.get(p);
        if (url && box.isConnected && !$('img', box)) box.innerHTML = `<img src="${h(url)}" alt="">`;
      } catch (_) {}
    }
  }

  // Foto do termo no lugar do bonequinho; sem foto (ou se falhar), fica o bonequinho.
  async function rosto() {
    const box = $('[data-ecl-rosto]'), id = colab && !colab.bolsa ? colab.id : '';
    if (!box || (box.dataset.de || '') === id) return;
    box.dataset.de = id;
    $('img', box)?.remove();
    if (!id) return;
    const por = (url) => new Promise((ok) => {
      if (!url) return ok(false);
      const img = new Image();
      img.alt = '';
      img.onload = () => { if (box.dataset.de === id) { $('img', box)?.remove(); box.append(img); } ok(true); };
      img.onerror = () => ok(false);
      img.src = url;
    });
    try {
      if (await por(window.EPI_COLAB_PAINEL?.foto?.(id))) return;
      const path = window.EPI_TERMO?.termoDe?.(id)?.selfie_path;
      if (!path || box.dataset.de !== id) return;
      const { data } = await sb.storage.from(window.EPI_TERMO.bucket).createSignedUrl(path, 600);
      await por(data?.signedUrl);
    } catch (_) {}
  }

  async function adicionar(epi) {
    const vars = variantes(epi.id), principal = caPrincipal(epi.id);
    const it = { key: String(++chave), epi, vars, varId: principal?.id || null, tams: tamanhosDe(epi.id), tam: ultimoTamanho(epi.id), qtd: 1 };
    itens.push(it);
    aberto = it.key;
    desenhar();
    posicionar();
    await saldoDoEpi(epi.id);
    desenhar();
    posicionar();
  }
  // O item em escolha (ou o último) fica sempre inteiro no pé do card; conforme o
  // card enche, os prontos sobem sozinhos por trás do título.
  function posicionar(suave = true) {
    const box = $('[data-ecl-itens]'), linhas = [...box.children], antes = box.scrollTop;
    const alvo = box.querySelector('.ecl-item') || linhas[linhas.length - 1];
    if (!alvo || !itens.length) return;
    if (getComputedStyle(box).overflowY !== 'auto') { if (aberto && suave) alvo.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const folga = parseFloat(getComputedStyle(box).paddingBottom) || 0;
    box.scrollTop = alvo.offsetTop - box.offsetTop + alvo.offsetHeight + folga - box.clientHeight;
    // A posição já é a final; a animação só mostra os itens subindo até ela.
    const andou = box.scrollTop - antes;
    if (!suave || !andou || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    linhas.forEach((el) => el.animate([{ transform: `translateY(${andou}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' }));
  }

  // ---- Folha de escolha (colaborador / EPI) e de validação ----
  // Na busca, o painel fica no topo e só ocupa o que sobra acima do teclado.
  function caberNoTeclado() {
    const f = $('[data-ecl-folha]'), vv = window.visualViewport;
    if (!f) return;
    const busca = !f.hidden && f.classList.contains('is-busca') && vv;
    f.style.top = busca ? `${vv.offsetTop}px` : '';
    f.style.height = busca ? `${vv.height}px` : '';
  }
  ['resize', 'scroll'].forEach((ev) => window.visualViewport?.addEventListener(ev, caberNoTeclado));
  function folha(titulo, corpoHtml, busca = false) {
    const el = $('.ecl');
    $('[data-ecl-folha]', el).classList.toggle('is-busca', busca);
    $('[data-ecl-folha-tit]', el).textContent = titulo;
    $('[data-ecl-folha-corpo]', el).innerHTML = corpoHtml;
    $('[data-ecl-folha]', el).hidden = false;
    document.body.classList.add('ecl-folha-aberta');
    caberNoTeclado();
    icons();
  }
  function fecharFolha() {
    const el = $('.ecl'); if (!el) return;
    $('[data-ecl-folha]', el).hidden = true;
    document.body.classList.remove('ecl-folha-aberta');
  }
  function escolher(tipo) {
    folha(tipo === 'colab' ? 'Colaborador' : 'Adicionar EPI', `
      <label class="ecl-busca"><i data-lucide="search"></i><input data-ecl-busca="${tipo}" placeholder="${tipo === 'colab' ? 'Buscar pelo nome' : 'Buscar EPI'}" autocomplete="off"></label>
      <ul class="ecl-lista" data-ecl-lista></ul>`, true);
    listar(tipo, '');
    setTimeout(() => $('[data-ecl-busca]')?.focus(), 50);
  }
  function listar(tipo, termo) {
    const t = norm(termo), ul = $('[data-ecl-lista]');
    if (!ul) return;
    if (tipo === 'colab') {
      const lista = g('colabs').filter((c) => c.ativo !== false && (!t || norm(c.nome).includes(t))).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).slice(0, 60);
      ul.innerHTML = (!t || norm(BOLSA).includes(t) ? `<li><button type="button" data-ecl-pega-colab=""><span class="ecl-ini">BR</span><span><b>${BOLSA}</b><small>Sem colaborador</small></span></button></li>` : '') +
        lista.map((c) => `<li><button type="button" data-ecl-pega-colab="${h(c.id)}"><span class="ecl-ini">${h(c.nome.split(/\s+/).slice(0, 2).map((p) => p[0]).join(''))}</span><span><b>${h(c.nome)}</b><small>${h([c.funcao || c.cargo, c.setor].filter(Boolean).join(' · ') || '—')}</small></span></button></li>`).join('') ||
        '<li class="ecl-nada">Ninguém com esse nome.</li>';
    } else {
      const ja = new Set(itens.map((i) => i.epi.id));
      const lista = g('epis').filter((e) => e.ativo !== false && !ja.has(e.id) && (!t || norm(e.nome).includes(t) || variantes(e.id).some((v) => normCa(v.ca) === t.replace(/\D+/g, '') && t.replace(/\D+/g, ''))))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).slice(0, 80);
      const costuma = !t && colab && !colab.bolsa ? (() => {
        const n = new Map();
        for (const m of g('movs')) if (m.colaborador_id === colab.id && m.epi_id && !ja.has(m.epi_id)) n.set(m.epi_id, (n.get(m.epi_id) || 0) + 1);
        return [...n].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id]) => g('epis').find((e) => e.id === id)).filter(Boolean);
      })() : [];
      const atalhos = costuma.length ? `<li class="ecl-costuma"><span>${h(colab.nome.split(/\s+/)[0])} costuma levar</span><div>${costuma.map((e) => `<button type="button" data-ecl-pega-epi="${h(e.id)}">${h(e.nome)}</button>`).join('')}</div></li>` : '';
      ul.innerHTML = atalhos + lista.map((e) => { const v = caPrincipal(e.id); return `<li><button type="button" data-ecl-pega-epi="${h(e.id)}"><span class="ecl-ini is-epi"><i data-lucide="hard-hat"></i></span><span><b>${h(e.nome)}</b><small>${v ? `C.A. ${h(v.ca)}` : 'Sem C.A.'}${e.categoria ? ` · ${h(e.categoria)}` : ''}</small></span></button></li>`; }).join('') ||
        '<li class="ecl-nada">Nenhum EPI encontrado.</li>';
    }
    icons();
  }

  // ---- Registrar: validação e gravação ----
  const val = { facial: null, selfie: null, assinatura: null };
  function abrirValidacao() {
    if (colab.bolsa) return gravar();
    val.facial = val.selfie = val.assinatura = null;
    folha('Validar a entrega', `
      <p class="ecl-val-txt">Peça para <b>${h(colab.nome)}</b> confirmar o recebimento de ${$('[data-ecl-conta]').textContent}.</p>
      <div class="ecl-val">
        <button type="button" data-ecl-val="face"><i data-lucide="scan-face"></i>Facial</button>
        <button type="button" data-ecl-val="assinatura"><i data-lucide="signature"></i>Assinatura</button>
      </div>
      <p class="ecl-msg" data-ecl-val-msg aria-live="polite"></p>
      <button type="button" class="ecl-registrar" data-ecl-confirmar disabled>Confirmar entrega</button>`);
  }
  async function validar(tipo) {
    const msg = $('[data-ecl-val-msg]'), alvo = g('colabs').find((c) => c.id === colab.id);
    msg.className = 'ecl-msg';
    const blob = tipo === 'face' ? await window.EPI_TERMO_CAPTURA?.face(alvo) : await window.EPI_TERMO_CAPTURA?.assinatura(alvo);
    if (!blob) return;
    if (tipo === 'assinatura') { val.assinatura = blob; msg.textContent = 'Assinatura registrada.'; }
    else {
      msg.textContent = 'Comparando com a foto do termo…';
      const r = await window.EPI_FACE?.comparar(alvo.id, blob);
      const pct = r?.semelhanca != null ? Math.round(r.semelhanca * 100) : null;
      if (r?.pendente) { val.selfie = blob; val.facial = null; msg.textContent = 'Sem internet: o rosto será comparado com o termo ao sincronizar.'; }
      else if (r?.ok) { val.facial = { ok: true, semelhanca: r.semelhanca, termoId: r.termoId }; val.selfie = null; msg.textContent = `Rosto confere com o termo (semelhança ${pct}%).`; }
      else { val.facial = null; val.selfie = null; msg.textContent = r?.erro || (pct == null ? 'Não foi possível comparar agora. Tente de novo.' : `Rosto não confere com o termo (semelhança ${pct}%). Tente de novo com mais luz.`); msg.classList.add('is-erro'); }
    }
    document.querySelectorAll('[data-ecl-val]').forEach((b) => b.classList.toggle('is-ok', b.dataset.eclVal === 'face' ? Boolean(val.facial?.ok || val.selfie) : Boolean(val.assinatura)));
    $('[data-ecl-confirmar]').disabled = !(val.facial?.ok || val.selfie || val.assinatura);
  }
  async function gravar() {
    if (typeof pode === 'function' && !pode('entregar.entregar')) return;
    const msgEl = $('[data-ecl-val-msg]') || $('[data-ecl-msg]');
    const botao = $('[data-ecl-confirmar]') || $('[data-ecl-registrar]');
    botao.disabled = true;
    msgEl.className = 'ecl-msg';
    msgEl.textContent = 'Gravando…';
    const resp = document.getElementById('nResp')?.value.trim() || 'Jeferson';
    let gravados = 0, guardados = 0;
    try {
      for (const it of itens) {
        const v = it.vars.find((x) => x.id === it.varId);
        const payload = {
          id: crypto.randomUUID(), data: hojeIso(),
          colaborador_id: colab.bolsa ? null : colab.id, colaborador_nome_informado: colab.nome,
          epi_id: it.epi.id, epi_nome_original: it.epi.nome, quantidade: it.qtd,
          ca: v?.ca ? String(v.ca) : 'N/A', tamanho: it.tam || 'N/A',
          responsavel: resp, observacao: null, origem: 'Site Gestão EPI'
        };
        if (!colab.bolsa) aplicarFacial(payload, val.facial);
        try {
          if (!navigator.onLine) throw new TypeError('Failed to fetch');
          if (!colab.bolsa) await enviarValidacao(payload, val);
          const { error } = await sb.from('movimentacoes_epi').insert(payload);
          if (error) throw error;
          gravados++;
        } catch (err) {
          if (!erroDeRede(err)) throw err;
          delete payload.validacao_assinatura_path;
          const imagens = { selfie: await blobParaTexto(val.selfie), assinatura: await blobParaTexto(val.assinatura) };
          enfileirar(payload, it.epi.nome, imagens);
          guardados++;
        }
      }
      const total = gravados + guardados;
      fecharFolha();
      colab = null; itens = []; aberto = null; saldos.clear();
      desenhar();
      const fim = $('[data-ecl-msg]');
      fim.className = 'ecl-msg is-ok';
      fim.textContent = guardados ? `Sem internet: ${total} ${total === 1 ? 'saída guardada' : 'saídas guardadas'} no celular. Toque em Sincronizar quando tiver sinal.` : `Entrega registrada: ${total} ${total === 1 ? 'saída' : 'saídas'}.`;
      if (gravados) await loadAll(false);
    } catch (err) {
      console.error('[ENTREGA CELULAR]', err);
      msgEl.textContent = `Erro: ${err.message || err}${gravados ? ` (${gravados} já gravado${gravados === 1 ? '' : 's'})` : ''}`;
      msgEl.classList.add('is-erro');
      botao.disabled = false;
    }
  }

  function pegarColab(c) {
    colab = c ? { id: c.id, nome: c.nome } : { bolsa: true, nome: BOLSA };
    itens.forEach((it) => { if (!it.tamMao) it.tam = ultimoTamanho(it.epi.id); });
    fecharFolha(); desenhar();
    if (navigator.onLine) window.EPI_FACE?.preparar?.();
  }
  // Aberta pela ficha do colaborador (js/colab-celular.js): já com a pessoa escolhida.
  window.EPI_ENTREGA_CELULAR = {
    para(c) {
      montar();
      if (colab && colab.id !== c.id) { itens = []; aberto = null; }
      $('[data-ecl-msg]').textContent = '';
      pegarColab(c);
      document.querySelector('.sidebar .nav [data-page="nova"]')?.click();
    }
  };

  // ---- Eventos ----
  function ligar(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button,[data-ecl-fechar]');
      // Fecha o item em escolha: no check, na foto ou no nome. Assim dá para conferir a lista.
      if (b ? b.matches('[data-ecl-feito]') : e.target.closest('.ecl-foto,.ecl-item-cab')) { aberto = null; return desenhar(); }
      if (!b) return;
      if (b.matches('[data-ecl-fechar]')) return fecharFolha();
      if (b.matches('[data-ecl-colab]')) return escolher('colab');
      if (b.matches('[data-ecl-add]')) return escolher('epi');
      if (b.matches('[data-ecl-registrar]')) { $('[data-ecl-msg]', el).textContent = ''; return abrirValidacao(); }
      if (b.matches('[data-ecl-confirmar]')) return gravar();
      if (b.dataset.eclVal) return validar(b.dataset.eclVal);
      if (b.dataset.eclTirar) { itens = itens.filter((i) => i.key !== b.dataset.eclTirar); if (aberto === b.dataset.eclTirar) aberto = null; desenhar(); return posicionar(); }
      if (b.dataset.eclAbrir) { aberto = b.dataset.eclAbrir; desenhar(); return posicionar(); }
      if (b.dataset.eclPasso) {
        const it = itens.find((i) => i.key === b.dataset.eclPasso);
        if (it) { it.qtd = Math.max(1, Math.min(99, it.qtd + Number(b.dataset.d))); desenhar(); }
        return;
      }
      if (b.dataset.eclPegaColab != null) {
        const id = b.dataset.eclPegaColab;
        pegarColab(id ? g('colabs').find((x) => x.id === id) : null);
        return;
      }
      if (b.dataset.eclPegaEpi) {
        const epi = g('epis').find((x) => x.id === b.dataset.eclPegaEpi);
        fecharFolha();
        if (epi) adicionar(epi);
      }
    });
    el.addEventListener('change', (e) => {
      const s = e.target;
      if (s.dataset.eclTam) { const it = itens.find((i) => i.key === s.dataset.eclTam); if (it) { it.tam = s.value; it.tamMao = true; if (ehBota(it.epi.id)) desenhar(); } }
      if (s.dataset.eclCa) { const it = itens.find((i) => i.key === s.dataset.eclCa); if (it) { it.varId = s.value; desenhar(); } }
    });
    el.addEventListener('input', (e) => { if (e.target.dataset.eclBusca) listar(e.target.dataset.eclBusca, e.target.value); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('[data-ecl-folha]', el).hidden) fecharFolha(); });
  }

  function start() {
    montar();
    window.addEventListener('epi:data-loaded', () => { montar(); desenhar(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
