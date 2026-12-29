(() => {
  'use strict';
  // Consulta de C.A. (só no PC; css/padrao.css, "Etapa 6e"), no layout do mockup
  // (Referências visuais/Mockup - Consulta C.A.): número grande com o selo da
  // situação, foto do EPI no meio quando o C.A. está no catálogo com foto, dados
  // ao lado e a faixa "Identificação técnica". Não refaz a consulta: usa a de
  // sempre (lookupCaepi no app.js), que preenche a ficha antiga, e redesenha.
  if (window.__EPI_CA_FICHA__) return;
  window.__EPI_CA_FICHA__ = true;

  const $ = (s, r = document) => r.querySelector(s);
  const txt = (id) => String(document.getElementById(id)?.textContent || '').trim();
  const vazio = (v) => !v || v === '—' || v === 'N/A';
  const ou = (v) => (vazio(v) ? '—' : v);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  const normCa = (c) => { const t = String(c || '').trim(); return /^CI-/i.test(t) ? t.toUpperCase() : t.replace(/\D+/g, '').replace(/^0+/, ''); };
  const lista = (nome) => { try { const v = { variantes: () => epiVariants, epis: () => epiCatalog }[nome](); return Array.isArray(v) ? v : []; } catch (_) { return []; } };
  const dataBR = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const dataLonga = (br) => { const m = String(br || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${+m[1]} ${MESES[+m[2] - 1]} ${m[3]}` : br; };
  const cnpjFmt = (v) => { const d = String(v || '').replace(/\D+/g, ''); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : v; };
  const frase = (s) => { const t = String(s || '').trim(); if (!t || t !== t.toUpperCase()) return t; const l = t.toLocaleLowerCase('pt-BR'); return l.charAt(0).toLocaleUpperCase('pt-BR') + l.slice(1); };

  function montar() {
    const pagina = $('.page[data-page-content="caepi"]');
    if (!pagina || $('#caFicha')) return;
    const el = document.createElement('section');
    el.className = 'caf';
    el.id = 'caFicha';
    el.innerHTML = `
      <p class="caf-kicker">Compliance / Base oficial</p>
      <h2 class="caf-title">Consulta de <em>C.A.</em></h2>
      <div class="caf-painel">
        <form class="caf-search" data-caf-form novalidate>
          <label class="caf-search-label" for="cafQuery">Buscar certificado de aprovação</label>
          <div class="caf-search-row">
            <div class="caf-input-wrap">
              <i class="caf-input-icon" data-lucide="search"></i>
              <input id="cafQuery" class="caf-query" data-caf-input autocomplete="off" maxlength="10" placeholder="Digite o número do C.A. ou C.I.">
            </div>
            <button type="submit" class="caf-submit" data-caf-btn><i data-lucide="search"></i>Consultar</button>
          </div>
        </form>
      </div>
      <div class="cam" data-caf-result data-state="idle" aria-live="polite">
        <div class="cam-palco">
          <div class="cam-esq">
            <p class="cam-selo"><span data-caf-ic></span><span data-caf-status></span></p>
            <p class="cam-numero"><span data-caf-numero></span><button type="button" class="cam-abrir" data-caf-cadastro hidden title="Ver cadastro no app" aria-label="Ver cadastro no app"><i data-lucide="arrow-up-right"></i></button></p>
            <h3 class="cam-nome" data-caf-nome></h3>
            <p class="cam-rot">Fabricante</p>
            <p class="cam-fab" data-caf-fab></p>
            <p class="cam-expl" data-caf-expl></p>
          </div>
          <div class="cam-foto" data-caf-foto hidden><img alt="" data-caf-img></div>
          <dl class="cam-dir">
            <div class="cam-meta"><i data-lucide="calendar-days"></i><div><dt>Validade do registro</dt><dd data-caf-validade></dd><em class="cam-prazo" data-caf-prazo></em></div></div>
            <div class="cam-meta"><i data-lucide="tag"></i><div><dt>Referência</dt><dd data-caf-ref></dd></div></div>
            <div class="cam-meta"><i data-lucide="file-text"></i><div><dt>CNPJ</dt><dd data-caf-cnpj></dd></div></div>
            <div class="cam-meta" data-caf-hist-linha><i data-lucide="history"></i><div><dt>Histórico</dt><dd data-caf-hist></dd><em class="cam-sub" data-caf-hist2></em></div></div>
          </dl>
        </div>
        <section class="cam-tec">
          <header class="cam-tec-cab">
            <i data-lucide="file-text"></i><h4>Identificação técnica</h4>
            <button type="button" class="cam-mais" data-caf-mais aria-expanded="false"><span>Visualizar ficha completa</span><i data-lucide="arrow-up-right"></i></button>
          </header>
          <div class="cam-tec-grade">
            <div><p class="cam-rot">Tipo de EPI</p><p class="cam-tec-val"><i data-lucide="hard-hat"></i><span data-caf-tipo></span></p></div>
            <div><p class="cam-rot">Marca / identificação</p><p class="cam-tec-val"><i data-lucide="tag"></i><span data-caf-marca></span></p></div>
            <div><p class="cam-rot">Fabricante</p><p class="cam-tec-val"><i data-lucide="factory"></i><span data-caf-fab2></span></p></div>
            <div><p class="cam-rot">C.A. anterior</p><p class="cam-tec-val"><i data-lucide="layers"></i><span data-caf-anterior></span></p></div>
          </div>
          <div class="cam-completa" data-caf-completa hidden>
            <div><p class="cam-rot">Norma</p><p class="cam-txt" data-caf-norma></p></div>
            <div><p class="cam-rot">Descrição</p><p class="cam-txt" data-caf-desc></p></div>
            <div><p class="cam-rot">Base consultada</p><p class="cam-txt" data-caf-fonte></p></div>
          </div>
        </section>
        <div class="cmb" data-cmb></div>
      </div>`;
    pagina.prepend(el);
    ligar(el);
    estadoSemResultado(el, 'idle', '');
  }

  // C.A. cadastrado no app e C.A. que ele substituiu (mesmo EPI, marcado "passada").
  function noCadastro(ca) {
    const k = normCa(ca);
    const v = lista('variantes').find((x) => x.ativo !== false && normCa(x.ca) === k);
    if (!v) return { variante: null, epi: null, anteriores: [] };
    const epi = lista('epis').find((e) => e.id === v.epi_id) || null;
    // Só faz sentido falar em "anterior" quando este C.A. é o atual do EPI.
    const anteriores = v.comparativo_status !== 'atual' ? [] : lista('variantes').filter((x) => x.epi_id === v.epi_id && x.id !== v.id && x.comparativo_status === 'passada').map((x) => x.ca).filter(Boolean);
    return { variante: v, epi, anteriores };
  }

  // Foto: a do próprio C.A.; se ele não tiver, a de outro modelo do mesmo EPI.
  function fotoDe(cad) {
    if (!cad.variante) return null;
    if (cad.variante.imagem_path) return cad.variante.imagem_path;
    const outra = lista('variantes').find((x) => x.epi_id === cad.variante.epi_id && x.ativo !== false && x.imagem_path);
    return outra?.imagem_path || null;
  }

  // Estado do resultado pelos dados oficiais (situação + data de validade).
  function estadoDe(situacao, validadeBR) {
    const up = String(situacao || '').toLocaleUpperCase('pt-BR');
    const m = String(validadeBR || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const dias = m ? Math.round((new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00`) - new Date(new Date().toDateString())) / 86400000) : null;
    if (/CANCEL|SUSP/.test(up)) return { estado: 'revoked', nota: frase(situacao) };
    if (up.includes('VENC') || (dias != null && dias < 0)) return { estado: 'expired', nota: dias != null ? `Vencido há ${Math.abs(dias)} dia${Math.abs(dias) === 1 ? '' : 's'}` : 'Vencido' };
    if (dias != null && dias <= 30) return { estado: 'warning', nota: dias === 0 ? 'Vence hoje' : `Vence em ${dias} dia${dias === 1 ? '' : 's'}` };
    if (up.includes('VÁLID') || up.includes('VALID')) return { estado: 'valid', nota: 'Dentro do prazo' };
    return { estado: 'idle', nota: '' };
  }

  async function historico(ca) {
    try {
      const r = await fetch(`/api/caepi?ca=${encodeURIComponent(ca)}`, { headers: { Accept: 'application/json' } });
      const j = await r.json();
      return Array.isArray(j.history) ? j.history : [];
    } catch (_) { return []; }
  }

  // Selo da situação (ícone + texto) e a explicação curta embaixo do fabricante.
  function selo(el, estado, ctx = {}) {
    const ate = ctx.data ? ` até ${ctx.data}` : '';
    const sit = String(ctx.situacao || 'cancelado').toLowerCase();
    const T = {
      idle: ['circle-dashed', 'Aguardando consulta', 'Digite o número do C.A. ou do C.I. acima para ver se o certificado está valendo.'],
      loading: ['loader-circle', 'Consultando…', 'Buscando o número na base oficial.'],
      'not-found': ['circle-help', 'C.A. não localizado', 'Este número não está na base oficial do Ministério do Trabalho. Confira o número digitado.'],
      error: ['circle-alert', 'Consulta indisponível', 'Não foi possível consultar a base agora. Tente de novo em instantes.'],
      valid: ['circle-check', ctx.interno ? 'Código interno válido' : 'Certificado válido', ctx.interno
        ? `Código da base interna CIEPI, para itens sem C.A. do Ministério do Trabalho. Vale${ate}.`
        : `Vigente na base oficial do Ministério do Trabalho${ate}. Pode ser entregue normalmente.`],
      warning: ['triangle-alert', 'Certificado a vencer', `${ctx.nota || 'Vence em breve'}. Ainda pode ser entregue, mas já providencie o C.A. novo do equipamento.`],
      expired: ['circle-x', 'Certificado vencido', `A validade terminou${ctx.data ? ` em ${ctx.data}` : ''}. EPI com C.A. vencido não deve ser entregue: cadastre o C.A. atual.`],
      revoked: ['circle-x', `Certificado ${sit}`, `Este C.A. está ${sit} na base oficial e não vale para entrega.`]
    }[estado] || ['circle-help', 'Situação não informada', 'A base não informou a situação deste certificado.'];
    $('[data-caf-ic]', el).innerHTML = `<i data-lucide="${T[0]}"></i>`;
    $('[data-caf-status]', el).textContent = T[1];
    $('[data-caf-expl]', el).textContent = T[2];
  }

  const por = (el, k, v) => { const n = $(`[data-caf-${k}]`, el); if (n) n.textContent = v; };
  const numeroHtml = (n) => (/^CI-/i.test(n) ? `<span class="cam-ci">${esc(n.toUpperCase())}</span>` : `<span class="cam-prefixo">C.A.</span> ${esc(String(n).replace(/\D+/g, '') || '—')}`);
  const semFoto = (el) => { $('[data-caf-foto]', el).hidden = true; $('[data-caf-img]', el).removeAttribute('src'); el.classList.remove('com-foto'); };

  // Sem certificado na tela (inicial, consultando, não encontrado, erro): tudo com traço.
  function estadoSemResultado(el, estado, numero) {
    const r = $('[data-caf-result]', el);
    r.dataset.state = estado;
    selo(el, estado);
    $('[data-caf-numero]', el).innerHTML = numeroHtml(numero || '');
    por(el, 'nome', estado === 'idle' ? 'Informações do EPI' : 'Equipamento');
    por(el, 'fab', '—');
    $('[data-caf-cadastro]', el).hidden = true;
    ['validade', 'ref', 'cnpj', 'hist', 'tipo', 'marca', 'fab2', 'anterior', 'norma', 'desc', 'fonte'].forEach((k) => por(el, k, '—'));
    ['prazo', 'hist2'].forEach((k) => por(el, k, ''));
    $('[data-caf-hist-linha]', el).hidden = false;
    semFoto(el);
    // Cada consulta começa com a ficha completa fechada.
    $('[data-caf-completa]', el).hidden = true;
    $('[data-caf-mais]', el).setAttribute('aria-expanded', 'false');
    $('[data-caf-mais] span', el).textContent = 'Visualizar ficha completa';
    el.classList.add('is-vazia');
    celular(el, null);
    icons();
  }

  let pedido = 0;
  async function consultar(el) {
    const campo = $('[data-caf-input]', el), btn = $('[data-caf-btn]', el);
    const valor = campo.value.trim();
    if (!valor) { campo.focus(); return; }
    const original = document.getElementById('caInput');
    if (!original || typeof lookupCaepi !== 'function') return;
    const meu = ++pedido;
    original.value = valor;
    original.dispatchEvent(new Event('input'));
    btn.disabled = true;
    estadoSemResultado(el, 'loading', valor);
    try { await lookupCaepi(); } finally { btn.disabled = false; }
    if (meu === pedido) await desenhar(el, meu);
  }

  async function desenhar(el, meu) {
    const status = txt('caStageStatus');
    if (/não encontrado|erro|indisponível|informe/i.test(status) || vazio(txt('caSituation'))) {
      const valor = $('[data-caf-input]', el).value.trim();
      if (/não encontrado/i.test(status)) estadoSemResultado(el, 'not-found', valor);
      else if (/erro|indisponível/i.test(status)) estadoSemResultado(el, 'error', valor);
      else estadoSemResultado(el, 'idle', '');
      return;
    }
    el.classList.remove('is-vazia');
    const ca = txt('caStageNumber').replace(/^\s*C\.A\.\s*/i, '');
    const interno = /^CI-/i.test(ca);
    const situacao = txt('caSituation'), validade = txt('caValidade');
    const cad = noCadastro(ca);
    const equipamento = txt('caEquipamento');
    const s = estadoDe(situacao, validade);

    $('[data-caf-result]', el).dataset.state = s.estado;
    selo(el, s.estado, { interno, data: vazio(validade) ? '' : dataLonga(validade), nota: s.nota, situacao });
    $('[data-caf-numero]', el).innerHTML = numeroHtml(ca);
    por(el, 'nome', cad.epi?.nome || frase(equipamento) || 'Equipamento');
    const fab = ou(txt('caFabricante'));
    por(el, 'fab', fab);
    por(el, 'fab2', fab);
    const link = $('[data-caf-cadastro]', el);
    link.hidden = !(cad.variante && cad.epi && typeof openEpiDetail === 'function');
    link.dataset.epi = cad.epi?.id || '';
    link.dataset.variante = cad.variante?.id || '';

    por(el, 'validade', vazio(validade) ? '—' : dataLonga(validade));
    por(el, 'prazo', s.nota);
    por(el, 'ref', ou(txt('caReferencia')));
    por(el, 'cnpj', vazio(txt('caCnpj')) ? '—' : cnpjFmt(txt('caCnpj')));
    por(el, 'tipo', vazio(equipamento) ? '—' : frase(equipamento));
    por(el, 'marca', ou(txt('caMarca')));
    por(el, 'anterior', cad.anteriores.length ? cad.anteriores.map((c) => (/^CI-/i.test(c) ? c : `C.A. ${c}`)).join(', ') : '—');
    por(el, 'norma', ou(txt('caNorma')));
    por(el, 'desc', txt('caDescricao') || '—');
    celular(el, { interno, foto: fotoDe(cad), meu });
    por(el, 'fonte', `${interno ? 'Base CIEPI' : 'Base oficial CAEPI'} · ${txt('caSourceInfo').replace(/^Base:\s*/i, '').replace(/^(prontuário|CIEPI)\s*•\s*/i, '') || '—'}`);

    // Foto do catálogo (URL assinada do app). Sem foto, o palco fica em duas colunas.
    semFoto(el);
    const caminho = fotoDe(cad);
    if (caminho && typeof variantImageUrl === 'function') {
      variantImageUrl(caminho).then((url) => {
        if (!url || meu !== pedido) return;
        const img = $('[data-caf-img]', el);
        img.onload = () => { if (meu === pedido) { $('[data-caf-foto]', el).hidden = false; el.classList.add('com-foto'); } };
        img.alt = cad.epi?.nome || '';
        img.src = url;
      }).catch(() => {});
    }

    // Histórico: só o que a base traz (versões e validade anterior). Sem datas inventadas.
    const linha = $('[data-caf-hist-linha]', el);
    if (interno) { linha.hidden = true; }
    else {
      linha.hidden = false;
      por(el, 'hist', 'Consultando…'); por(el, 'hist2', '');
      icons();
      const hist = await historico(ca);
      if (meu !== pedido) return;
      const validades = [...new Set(hist.map((x) => String(x.data_validade || '').slice(0, 10)).filter(Boolean))].sort().reverse();
      const atualIso = (validade.match(/^(\d{2})\/(\d{2})\/(\d{4})$/) || []).slice(1).reverse().join('-');
      const anterior = validades.find((d) => atualIso && d < atualIso);
      const n = validades.length;
      if (!n) linha.hidden = true;
      por(el, 'hist', `${n} ${n === 1 ? 'versão' : 'versões'} na base oficial`);
      por(el, 'hist2', anterior ? `Anterior válida até ${dataLonga(dataBR(anterior))}` : 'Sem renovação registrada');
      const h = $('[data-cmb-hist]', el); if (h) h.textContent = `${n} ${n === 1 ? 'versão' : 'versões'} na base oficial`;
    }
    icons();
  }

  // ---- Celular: ficha no layout do mockup (css/mobile.css, .cmb) ----
  const SIT = { valid: 'Vigente', warning: 'A vencer', expired: 'Vencido', revoked: 'Cancelado' };
  const linha = (ic, rot, val, extra = '') => `<div class="cmb-linha"${extra}><i data-lucide="${ic}"></i><div><dt>${rot}</dt><dd>${val}</dd></div></div>`;
  function celular(el, ctx) {
    const box = $('[data-cmb]', el);
    if (!box) return;
    const estado = $('[data-caf-result]', el).dataset.state;
    // No celular a ficha rola por dentro: C.A. novo começa do alto.
    const buscado = $('[data-caf-input]', el).value.trim();
    if (box.dataset.ca !== buscado) { box.dataset.ca = buscado; box.scrollTop = 0; }
    const val = (k) => esc($(`[data-caf-${k}]`, el)?.textContent || '—');
    if (!ctx) {
      const numero = $('[data-caf-input]', el).value.trim();
      box.innerHTML = `<span class="cmb-pill is-${estado}">${val('status')}</span>
        ${estado !== 'idle' && numero ? `<p class="cmb-num">C.A. ${esc(numero)}</p>` : ''}
        <p class="cmb-expl">${val('expl')}</p>`;
      return;
    }
    const validade = txt('caValidade'), sit = SIT[estado] || frase(txt('caSituation')) || '—';
    const atualiz = (txt('caSourceInfo').match(/(\d{2}\/\d{2}\/\d{4})/) || [])[1] || '—';
    const ca = txt('caStageNumber').replace(/^\s*C\.A\.\s*/i, '');
    box.innerHTML = `
      <span class="cmb-pill is-${estado}">${/^CI-/i.test(ca) ? esc(ca.toUpperCase()) : `C.A. ${esc(ca)}`}</span>
      <h3 class="cmb-nome">${val('nome')}</h3>
      ${estado !== 'valid' ? `<p class="cmb-expl">${val('expl')}</p>` : ''}
      <div class="cmb-palco">
        <div class="cmb-foto" data-cmb-foto hidden></div>
        <dl class="cmb-dados">
          ${linha('factory', 'Fabricante', val('fab'))}
          ${linha('shield-check', 'Situação do C.A.', `<span class="cmb-sit is-${estado}">${esc(sit)}</span>`)}
          ${linha('calendar', 'Validade', esc(vazio(validade) ? '—' : validade))}
          ${linha('tag', 'Referência', val('ref'))}
        </dl>
      </div>
      <section class="cmb-tec">
        <h4><i data-lucide="file-text"></i>Identificação técnica</h4>
        <dl>
          ${linha('layers', 'Norma', val('norma'))}
          ${linha('database', 'Base oficial', ctx.interno ? 'CIEPI' : 'CAEPI')}
          ${linha('calendar', 'Atualização', esc(atualiz))}
        </dl>
        <dl class="cmb-completa" data-cmb-completa hidden>
          ${linha('hard-hat', 'Tipo de EPI', val('tipo'))}
          ${linha('badge', 'Marca / identificação', val('marca'))}
          ${linha('file-text', 'CNPJ', val('cnpj'))}
          ${linha('history', 'Histórico', '<span data-cmb-hist>—</span>')}
          ${linha('layers', 'C.A. anterior', val('anterior'))}
          <div class="cmb-desc"><dt>Descrição</dt><dd>${esc(txt('caDescricao') || '—')}</dd></div>
        </dl>
        <button type="button" class="cmb-mais" data-cmb-mais aria-expanded="false"><span>Ver ficha completa</span><i data-lucide="chevron-right"></i></button>
      </section>`;
    icons();
    if (ctx.foto && typeof variantImageUrl === 'function') {
      variantImageUrl(ctx.foto).then((url) => url && semFundo(ctx.foto, url)).then((src) => {
        if (!src || ctx.meu !== pedido) return;
        const f = $('[data-cmb-foto]', box);
        if (!f) return;
        f.innerHTML = `<img src="${src}" alt="">`;
        f.hidden = false;
        box.classList.add('com-foto');
      }).catch(() => {});
    }
  }

  // Tira o fundo branco da foto: apaga o branco que encosta nas bordas
  // (preenchimento a partir da moldura), sem mexer no branco de dentro do EPI.
  const recortes = new Map();
  function semFundo(chave, url) {
    if (recortes.has(chave)) return recortes.get(chave);
    const p = new Promise((ok) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onerror = () => ok(url);
      img.onload = () => {
        try {
          const esc = Math.min(1, 700 / Math.max(img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.round(img.naturalWidth * esc)), h = Math.max(1, Math.round(img.naturalHeight * esc));
          const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
          const cx = cv.getContext('2d', { willReadFrequently: true });
          cx.drawImage(img, 0, 0, w, h);
          const dados = cx.getImageData(0, 0, w, h), d = dados.data;
          const claro = (i) => { const r = d[i], g = d[i + 1], b = d[i + 2]; return d[i + 3] > 250 && Math.min(r, g, b) > 236 && Math.max(r, g, b) - Math.min(r, g, b) < 16; };
          // Foto que já é transparente (PNG recortado) fica como está.
          if ([0, w - 1, (h - 1) * w, h * w - 1].some((k) => d[k * 4 + 3] < 250)) return ok(url);
          const fundo = new Uint8Array(w * h), fila = new Int32Array(w * h);
          let ini = 0, fim = 0;
          const pôr = (x, y) => { const k = y * w + x; if (!fundo[k] && claro(k * 4)) { fundo[k] = 1; fila[fim++] = k; } };
          for (let x = 0; x < w; x++) { pôr(x, 0); pôr(x, h - 1); }
          for (let y = 0; y < h; y++) { pôr(0, y); pôr(w - 1, y); }
          while (ini < fim) {
            const k = fila[ini++], x = k % w, y = (k - x) / w;
            if (x > 0) pôr(x - 1, y); if (x < w - 1) pôr(x + 1, y);
            if (y > 0) pôr(x, y - 1); if (y < h - 1) pôr(x, y + 1);
          }
          if (fim < w * h * 0.08) return ok(url); // quase nada de fundo branco: deixa a foto como está
          for (let k = 0; k < w * h; k++) {
            if (fundo[k]) { d[k * 4 + 3] = 0; continue; }
            // Borda suave: pixel do EPI encostado no fundo fica meio transparente.
            const x = k % w, y = (k - x) / w;
            if ((x > 0 && fundo[k - 1]) || (x < w - 1 && fundo[k + 1]) || (y > 0 && fundo[k - w]) || (y < h - 1 && fundo[k + w])) d[k * 4 + 3] = 150;
          }
          cx.putImageData(dados, 0, 0);
          ok(cv.toDataURL('image/png'));
        } catch (_) { ok(url); }
      };
      img.src = url;
    });
    recortes.set(chave, p);
    return p;
  }

  function ligar(el) {
    $('[data-cmb]', el).addEventListener('click', (e) => {
      const b = e.target.closest('[data-cmb-mais]');
      if (!b) return;
      const box = $('[data-cmb-completa]', el);
      box.hidden = !box.hidden;
      b.setAttribute('aria-expanded', String(!box.hidden));
      $('span', b).textContent = box.hidden ? 'Ver ficha completa' : 'Ocultar ficha completa';
    });
    const campo = $('[data-caf-input]', el);
    campo.addEventListener('input', () => {
      try { const limpo = cleanCaTyping(campo.value); if (campo.value !== limpo) campo.value = limpo; } catch (_) {}
    });
    $('[data-caf-form]', el).addEventListener('submit', (e) => { e.preventDefault(); consultar(el); });
    $('[data-caf-mais]', el).addEventListener('click', (e) => {
      const b = e.currentTarget, box = $('[data-caf-completa]', el);
      box.hidden = !box.hidden;
      b.setAttribute('aria-expanded', String(!box.hidden));
      $('span', b).textContent = box.hidden ? 'Visualizar ficha completa' : 'Ocultar ficha completa';
    });
    $('[data-caf-cadastro]', el).addEventListener('click', (e) => {
      const b = e.currentTarget;
      try {
        openEpiDetail(b.dataset.epi);
        if (typeof selectedVariantId !== 'undefined') selectedVariantId = b.dataset.variante;
        if (typeof renderEpiVariantList === 'function') renderEpiVariantList();
        icons();
      } catch (err) { console.error('[CA FICHA]', err); }
    });
  }

  function start() {
    montar();
    window.addEventListener('epi:data-loaded', montar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
