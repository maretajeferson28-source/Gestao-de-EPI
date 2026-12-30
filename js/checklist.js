(() => {
  'use strict';
  // Check-list da bolsa de EPI do motorista (celular). Os itens vêm prontos da
  // bolsa padrão (supabase/checklist-bolsa-padrao.sql), com C.A. e quantidade:
  // um toque na bolinha confere; tocar no item abre para mudar o que está
  // diferente. Faltou peça = amarelo; C.A. vencido ou item estragado = vermelho.
  // Depois das duas assinaturas, epi_concluir_checklist grava o check-list e cria
  // na fila a entrega do que faltou, venceu ou estragou.
  // No PC o administrador vê o painel de controle (js/checklist-pc.js).
  if (window.__EPI_CHECKLIST__) return;
  window.__EPI_CHECKLIST__ = true;

  const $ = (sel, r = document) => r.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const db = () => { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } };
  const admin = () => { try { return currentIsAdmin === true; } catch (_) { return false; } };
  const pode = () => admin() || !!window.epiPode?.('checklist.consultar');
  const podeEntregar = () => admin() || !!window.epiPode?.('entregar.entregar');
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  const g = (nome) => { try { return { colabs: collaborators, epis: epiCatalog, vars: epiVariants, movs: movements }[nome] || []; } catch (_) { return []; } };
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const normCa = (c) => (/^\s*ci/i.test(c) ? String(c).trim().toUpperCase() : String(c || '').replace(/\D+/g, '').replace(/^0+/, ''));
  const codigo = (ca) => (/^CI-/i.test(ca) ? ca : `C.A. ${ca}`);
  const hojeIso = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const dataBR = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  const usuario = () => { const n = ($('#sideUserName')?.textContent || '').trim(); return n && n !== 'Usuário' ? n : ''; };
  const celular = window.matchMedia('(max-width:720px)');

  // ---- Dados ----
  let bolsas = null, padrao = null, pacotes = new Map(), carregando = null, erroCarga = '';
  let estado = null;
  let aberto = null; // índice do item aberto
  const saldos = new Map();    // epiId -> { ca: Map, tam: [] } | null (consultando)
  const validades = new Map(); // C.A. fora do cadastro -> Promise({ achou, vencido, validade })

  async function carregar() {
    if ((bolsas && padrao) || !db()) return;
    if (!carregando) carregando = (async () => {
      const [b, p, k] = await Promise.all([
        db().from('bolsas_epi').select('id,numero,colaborador_id,ativa').order('numero'),
        db().from('bolsa_padrao').select('id,ordem,nome,epi_id,variante_id,quantidade,pede_tamanho').eq('ativo', true).order('ordem'),
        db().from('epi_variantes').select('id,pecas_por_unidade').gt('pecas_por_unidade', 1)
      ]);
      if (b.error || p.error || k.error) { erroCarga = 'Não foi possível carregar a bolsa. Toque para tentar de novo.'; return; }
      erroCarga = '';
      bolsas = (b.data || []).filter((x) => x.ativa !== false);
      pacotes = new Map((k.data || []).map((x) => [x.id, x.pecas_por_unidade]));
      padrao = p.data || [];
    })().catch(() => { erroCarga = 'Sem internet. Toque para tentar de novo.'; }).finally(() => { carregando = null; });
    await carregando;
  }

  const variantes = (epiId) => g('vars').filter((v) => v.epi_id === epiId && v.ativo !== false);
  const vencida = (v) => !!v && (/VENC/i.test(String(v.situacao || '')) || (!!v.data_validade && String(v.data_validade).slice(0, 10) < hojeIso()));
  const saldoCa = (epiId, ca) => { const s = saldos.get(epiId); return s ? s.ca.get(normCa(ca)) || 0 : null; };

  function novoEstado(bolsa) {
    const dono = bolsa && g('colabs').find((c) => c.id === bolsa.colaborador_id);
    return {
      id: crypto.randomUUID(), bolsa: bolsa || null, colab: dono || null, salvando: false,
      assinaturas: { responsavel: null, motorista: null },
      itens: (padrao || []).map((p) => {
        const v = variantes(p.epi_id).find((x) => x.id === p.variante_id) || variantes(p.epi_id)[0] || null;
        return { p, visto: false, tem: p.quantidade, varId: v?.id || '', outro: '', fora: null, estragado: false, vaiVar: '', vaiQtd: 0, tam: ultimoTamanho(p.epi_id, dono?.id) };
      })
    };
  }

  // ---- Situação de cada item ----
  const varDe = (it) => variantes(it.p.epi_id).find((v) => v.id === it.varId) || null;
  const caDe = (it) => (it.varId === 'outro' ? it.outro : varDe(it)?.ca || '');
  const estaVencido = (it) => it.tem > 0 && (it.varId === 'outro' ? !!it.fora?.vencido : vencida(varDe(it)));
  const validadeDe = (it) => dataBR(it.varId === 'outro' ? it.fora?.validade : varDe(it)?.data_validade);
  const trocarTudo = (it) => it.tem > 0 && (it.estragado || estaVencido(it));
  const precisa = (it) => (trocarTudo(it) ? it.p.quantidade : Math.max(0, it.p.quantidade - it.tem));
  const cor = (it) => (!it.visto ? '' : trocarTudo(it) ? 'vm' : precisa(it) ? 'am' : 'ok');
  // Peças por unidade do estoque: o pacote de filtro CI-0003 vem com 2. A tela
  // fala em peças; a entrega e a baixa vão na unidade do estoque.
  const pacote = (it) => pacotes.get(varVai(it)?.id) || 1;
  const vai = (it) => { if (!precisa(it)) return 0; const n = pacote(it); return Math.ceil(Math.min(it.p.quantidade, Math.max(1, it.vaiQtd || precisa(it))) / n) * n; };
  const unidades = (it) => vai(it) / pacote(it);
  const emPacotes = (it) => (pacote(it) > 1 ? `${unidades(it)} ${unidades(it) === 1 ? 'pacote' : 'pacotes'}` : '');
  // C.A. da reposição: o que a pessoa escolheu; senão o padrão, se for válido e
  // tiver saldo; senão o válido com mais saldo.
  function varVai(it) {
    const boas = variantes(it.p.epi_id).filter((v) => !vencida(v));
    const escolhida = boas.find((v) => v.id === it.vaiVar);
    if (escolhida) return escolhida;
    const pad = boas.find((v) => v.id === it.p.variante_id);
    const s = (v) => (saldoCa(it.p.epi_id, v.ca) || 0) * (pacotes.get(v.id) || 1);
    if (pad && (!saldos.get(it.p.epi_id) || s(pad) >= precisa(it))) return pad;
    const melhor = boas.slice().sort((a, b) => s(b) - s(a))[0];
    return melhor && s(melhor) > 0 ? melhor : pad || melhor || null;
  }
  const ultimoTamanho = (epiId, colabId) => {
    if (!colabId) return '';
    const m = g('movs').filter((x) => x.epi_id === epiId && x.colaborador_id === colabId && x.tamanho && x.tamanho !== 'N/A')
      .sort((a, b) => String(b.data).localeCompare(String(a.data)))[0];
    return m ? String(m.tamanho).trim().toUpperCase() : '';
  };
  function tamanhos(it) {
    if (!it.p.pede_tamanho) return [];
    const sala = (saldos.get(it.p.epi_id)?.tam || []).filter((r) => normCa(r.ca) === normCa(varVai(it)?.ca)).map((r) => String(r.tamanho || '').trim());
    const usados = sala.length ? sala : g('movs').filter((m) => m.epi_id === it.p.epi_id).map((m) => String(m.tamanho || '').trim().toUpperCase());
    const t = [...new Set(usados.filter((x) => x && x !== 'N/A'))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    if (it.tam && !t.includes(it.tam)) t.push(it.tam);
    return t;
  }
  const semTamanho = (it) => precisa(it) > 0 && !it.tam && tamanhos(it).length > 0;
  const semResposta = (it) => it.varId === 'outro' && it.tem > 0 && !it.outro;

  async function buscarSaldo(epiId) {
    if (saldos.has(epiId)) return;
    saldos.set(epiId, null);
    try {
      const [ca, tam] = await Promise.all([db().rpc('epi_stock_por_ca', { p_epi: epiId }), db().rpc('epi_stock_por_tamanho', { p_epi: epiId })]);
      if (ca.error) throw ca.error;
      saldos.set(epiId, { ca: new Map((ca.data || []).map((r) => [normCa(r.ca), Number(r.saldo) || 0])), tam: tam.error ? [] : tam.data || [] });
      depois();
    } catch (_) { saldos.delete(epiId); }
  }
  // C.A. que não está no cadastro: vale a base oficial (CAEPI).
  function consultar(ca) {
    if (!validades.has(ca)) {
      validades.set(ca, fetch(`/api/caepi?ca=${encodeURIComponent(ca)}`, { headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('sem resposta'))))
        .then((d) => {
          const c = d?.found ? d.current : null, validade = String(c?.data_validade || '').slice(0, 10);
          return { achou: !!c, validade, vencido: !!c && (/VENC/i.test(String(c.situacao || '')) || (!!validade && validade < hojeIso())) };
        }).catch(() => { validades.delete(ca); return { falhou: true }; }));
    }
    return validades.get(ca);
  }
  async function checarOutro(it) {
    const ca = it.outro;
    if (ca.length < 3) return;
    it.fora = { buscando: true };
    const r = await consultar(ca);
    if (it.outro !== ca) return;
    it.fora = r;
    if (precisa(it)) buscarSaldo(it.p.epi_id);
    depois();
  }

  // ---- Desenho ----
  let adiado = 0;
  // Redesenha fora do toque atual, para não engolir o clique que está em curso.
  function depois() { clearTimeout(adiado); adiado = setTimeout(() => { if (document.activeElement?.matches?.('[data-ckb-outro]')) return; desenharItens(); }, 120); }

  function desenhar() {
    const pg = $('.page[data-page-content="checklist"]');
    if (!pg) return;
    let box = $('.ckb', pg);
    if (!box) { box = document.createElement('div'); box.className = 'ckb'; pg.appendChild(box); }
    const mostrarForm = celular.matches || !admin();
    pg.classList.toggle('ckl-form-on', mostrarForm);
    if (!mostrarForm) { box.innerHTML = ''; return window.EPI_CHECKLIST_PC?.abrir(pg); }
    if (!pode()) { box.innerHTML = '<p class="ckb-vazio">Você não tem permissão para fazer check-list.</p>'; return; }
    if (!$('.ckb-card', box)) {
      box.innerHTML = `
        <header class="ckb-cab"><h2>Check-list</h2><p>Confira a bolsa do motorista.</p></header>
        <button type="button" class="ckb-quem" data-ckb-quem><span class="ckb-rosto" data-ckb-rosto><i data-lucide="user"></i></span><b data-ckb-nome></b><span class="ckb-bolsa" data-ckb-num hidden></span><i data-lucide="chevron-down"></i></button>
        <section class="ckb-card">
          <h3 class="ckb-tit"><i data-lucide="briefcase"></i><span>Itens da bolsa</span><small data-ckb-conta></small></h3>
          <div class="ckb-itens" data-ckb-itens></div>
          <div class="ckb-pe"><span data-ckb-resumo aria-live="polite"></span><button type="button" class="ckb-bt" data-ckb-assinar-abrir>Assinar</button></div>
        </section>
        <div class="ckb-folha" data-ckb-folha hidden role="dialog" aria-modal="true"><div class="ckb-fundo" data-ckb-fechar></div><div class="ckb-caixa" data-ckb-caixa></div></div>`;
    }
    if (!estado) estado = novoEstado(null);
    if (!padrao) carregar().then(() => { if (padrao && !estado.bolsa) estado = novoEstado(null); desenharItens(); });
    desenharItens();
  }

  function desenharItens() {
    const el = $('.ckb'), box = el && $('[data-ckb-itens]', el);
    if (!box || !estado) return;
    $('[data-ckb-nome]', el).textContent = estado.colab?.nome || 'Escolher motorista';
    $('[data-ckb-quem]', el).classList.toggle('is-vazio', !estado.colab);
    const num = $('[data-ckb-num]', el);
    num.hidden = !estado.bolsa;
    num.textContent = estado.bolsa ? `Bolsa ${String(estado.bolsa.numero).padStart(2, '0')}` : '';
    rosto();
    const its = estado.itens, vistos = its.filter((i) => i.visto).length;
    $('[data-ckb-conta]', el).textContent = its.length && estado.colab ? `${vistos} de ${its.length}` : '';
    const am = its.filter((i) => cor(i) === 'am').length, vm = its.filter((i) => cor(i) === 'vm').length;
    $('[data-ckb-resumo]', el).textContent = !estado.colab ? 'Escolha o motorista'
      : [am ? `${am} faltando` : '', vm ? `${vm} para trocar` : ''].filter(Boolean).join(' · ') || (vistos === its.length ? 'Tudo certo na bolsa' : vistos ? 'Tudo certo até aqui' : 'Toque para conferir');
    $('[data-ckb-assinar-abrir]', el).classList.toggle('is-pronto', !!estado.colab && its.length > 0 && vistos === its.length);
    if (!padrao) { box.innerHTML = erroCarga ? `<button type="button" class="ckb-vazio" data-ckb-recarregar>${esc(erroCarga)}</button>` : '<p class="ckb-vazio">Carregando…</p>'; return; }
    if (!estado.colab) {
      box.innerHTML = '<button type="button" class="ckb-vazio is-inicio" data-ckb-quem><i data-lucide="user-round-search"></i><b>De quem é a bolsa?</b><span>Toque para escolher o motorista</span></button>';
      return icons();
    }
    const pos = box.scrollTop;
    box.innerHTML = its.map((it, i) => (i === aberto ? itemAberto(it, i) : itemFechado(it, i))).join('');
    box.scrollTop = pos;
    icons();
    if (aberto != null) mostrar(aberto);
  }

  // Deixa o item inteiro à vista na lista (ou o começo dele, se não couber).
  function mostrar(i) {
    const box = $('[data-ckb-itens]'), el = $(`[data-ckb-item="${i}"]`) || $(`[data-ckb-abrir="${i}"]`)?.parentElement;
    if (!box || !el) return;
    if (getComputedStyle(box).overflowY !== 'auto') return el.scrollIntoView({ block: 'nearest' });
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect(), folga = 8;
    if (r.top < b.top + folga || r.height > b.height - folga * 2) box.scrollTop += r.top - b.top - folga;
    else if (r.bottom > b.bottom - folga) box.scrollTop += r.bottom - b.bottom + folga;
  }

  function detalhe(it) {
    const ca = caDe(it), c = cor(it);
    if (it.visto && !it.tem) return 'Não tem na bolsa';
    const cod = ca ? codigo(ca) : 'Sem C.A.';
    if (c === 'vm') return estaVencido(it) ? `${cod} vencido${validadeDe(it) ? ` em ${validadeDe(it)}` : ''}` : `Estragado · ${cod}`;
    if (c === 'am') return `Falta${it.p.quantidade - it.tem > 1 ? 'm' : ''} ${it.p.quantidade - it.tem} · ${cod}`;
    return cod;
  }
  function itemFechado(it, i) {
    const c = cor(it);
    const nomeC = { ok: 'Certo', am: 'Faltando', vm: 'Para trocar', '': 'Conferir' }[c];
    return `<div class="ckb-it ${c ? `is-${c}` : ''}">
      <button type="button" class="ckb-abre" data-ckb-abrir="${i}"><span><b>${esc(it.p.nome)}</b><small>${esc(detalhe(it))}${semTamanho(it) && it.visto ? ' · <em>falta o tamanho</em>' : ''}</small></span><strong>${it.visto ? `${it.tem} de ${it.p.quantidade}` : it.p.quantidade}</strong></button>
      <button type="button" class="ckb-bola" data-ckb-ok="${i}" aria-label="${nomeC}: ${esc(it.p.nome)}"><i data-lucide="${c === 'am' || c === 'vm' ? 'triangle-alert' : 'check'}"></i></button>
    </div>`;
  }
  const passo = (campo, v, i) => `<div class="ckb-passo"><button type="button" data-ckb-passo="${campo}" data-i="${i}" data-d="-1" aria-label="Menos"><i data-lucide="minus"></i></button><output>${v}</output><button type="button" data-ckb-passo="${campo}" data-i="${i}" data-d="1" aria-label="Mais"><i data-lucide="plus"></i></button></div>`;
  function itemAberto(it, i) {
    const c = cor(it), vs = variantes(it.p.epi_id), n = precisa(it);
    const aviso = it.varId === 'outro' && it.fora?.falhou ? 'Não deu para consultar esse C.A. agora. Confira a validade no selo.'
      : it.varId === 'outro' && it.fora && !it.fora.buscando && !it.fora.achou ? 'Esse C.A. não está na base oficial. Confira o número.'
      : estaVencido(it) ? `C.A. vencido${validadeDe(it) ? ` em ${validadeDe(it)}` : ''}. Precisa trocar.`
      : it.visto && it.tem < it.p.quantidade && !it.estragado ? `Falta${it.p.quantidade - it.tem > 1 ? 'm' : ''} ${it.p.quantidade - it.tem} para completar.` : '';
    let entrega = '';
    if (n) {
      buscarSaldo(it.p.epi_id);
      const boas = vs.filter((v) => !vencida(v)), v = varVai(it), tams = tamanhos(it);
      const s = v && saldos.get(it.p.epi_id) ? saldoCa(it.p.epi_id, v.ca) * pacote(it) : null;
      entrega = `<div class="ckb-vai"><span class="ckb-lb">Vai pra entrega${emPacotes(it) ? ` · ${emPacotes(it)}` : ''}${s == null ? '' : s <= 0 ? ' · <em class="is-ruim">sem estoque</em>' : s < vai(it) ? ` · <em>só ${s} em estoque</em>` : ''}</span>
        <div class="ckb-dois">${passo('vai', vai(it), i)}
          <select data-ckb-vaivar="${i}" aria-label="C.A. da entrega">${boas.length ? boas.map((x) => `<option value="${esc(x.id)}"${x.id === v?.id ? ' selected' : ''}>${esc(codigo(x.ca))}</option>`).join('') : '<option value="">Sem C.A. válido</option>'}</select>
        </div>
        ${tams.length ? `<label class="ckb-tam"><span class="ckb-lb">Tamanho</span><select data-ckb-tam="${i}" class="${it.tam ? '' : 'is-falta'}"><option value="">Escolha</option>${tams.map((t) => `<option${t === it.tam ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : ''}</div>`;
    }
    return `<article class="ckb-ab ${c ? `is-${c}` : ''}" data-ckb-item="${i}">
      <header><b>${esc(it.p.nome)}</b><button type="button" class="ckb-bola" data-ckb-fecha aria-label="Pronto"><i data-lucide="${c === 'am' || c === 'vm' ? 'triangle-alert' : 'check'}"></i></button></header>
      <div class="ckb-dois">
        <div><span class="ckb-lb">Tem na bolsa · precisa ${it.p.quantidade}</span>${passo('tem', it.tem, i)}</div>
        <div><span class="ckb-lb">C.A. dele</span>${it.varId === 'outro'
          ? `<span class="ckb-outro"><input data-ckb-outro="${i}" inputmode="numeric" maxlength="8" placeholder="Nº do C.A." value="${esc(it.outro)}" autocomplete="off" aria-label="Número do C.A."><button type="button" data-ckb-lista="${i}" aria-label="Voltar para a lista"><i data-lucide="x"></i></button></span>`
          : `<select data-ckb-var="${i}" aria-label="C.A. do item">${vs.map((v) => `<option value="${esc(v.id)}"${v.id === it.varId ? ' selected' : ''}>${esc(v.ca)}</option>`).join('')}<option value="outro">Outro…</option></select>`}</div>
      </div>
      ${aviso ? `<p class="ckb-nota${estaVencido(it) ? ' is-vm' : it.varId === 'outro' && it.fora && !it.fora.achou ? '' : ' is-am'}">${aviso}</p>` : ''}
      ${it.tem ? `<span class="ckb-lb">Estado</span><div class="ckb-dois ckb-seg"><button type="button" data-ckb-estado="bom" data-i="${i}" aria-pressed="${!it.estragado}">Bom</button><button type="button" data-ckb-estado="ruim" data-i="${i}" aria-pressed="${it.estragado}">Estragado</button></div>` : ''}
      ${entrega}
    </article>`;
  }

  async function rosto() {
    const box = $('[data-ckb-rosto]'), id = estado?.colab?.id || '';
    if (!box || (box.dataset.de || '') === id) return;
    box.dataset.de = id;
    $('img', box)?.remove();
    if (!id) return;
    const por = (url) => new Promise((ok) => {
      if (!url) return ok(false);
      const img = new Image(); img.alt = '';
      img.onload = () => { if (box.dataset.de === id) { $('img', box)?.remove(); box.append(img); } ok(true); };
      img.onerror = () => ok(false);
      img.src = url;
    });
    try {
      if (await por(window.EPI_COLAB_PAINEL?.foto?.(id))) return;
      const path = window.EPI_TERMO?.termoDe?.(id)?.selfie_path;
      if (!path || box.dataset.de !== id) return;
      const { data } = await db().storage.from(window.EPI_TERMO.bucket).createSignedUrl(path, 600);
      await por(data?.signedUrl);
    } catch (_) { /* fica o bonequinho */ }
  }

  // ---- Folhas (escolher motorista, assinar, resultado) ----
  function caber() {
    const f = $('[data-ckb-folha]'), vv = window.visualViewport;
    if (!f) return;
    const busca = !f.hidden && f.classList.contains('is-busca') && vv;
    f.style.top = busca ? `${vv.offsetTop}px` : '';
    f.style.height = busca ? `${vv.height}px` : '';
  }
  ['resize', 'scroll'].forEach((ev) => window.visualViewport?.addEventListener(ev, caber));
  function folha(html, tipo = '') {
    const f = $('[data-ckb-folha]');
    f.className = `ckb-folha${tipo ? ` is-${tipo}` : ''}`;
    $('[data-ckb-caixa]', f).innerHTML = html;
    f.hidden = false;
    document.body.classList.add('ckb-folha-aberta');
    caber(); icons();
  }
  function fecharFolha() {
    const f = $('[data-ckb-folha]');
    if (!f || f.classList.contains('is-fim') || estado?.salvando) return;
    f.hidden = true;
    document.body.classList.remove('ckb-folha-aberta');
  }
  const cabFolha = (t) => `<div class="ckb-caixa-cab"><strong>${t}</strong><button type="button" data-ckb-fechar aria-label="Fechar"><i data-lucide="x"></i></button></div>`;

  async function escolher() {
    if (!bolsas) { await carregar(); desenharItens(); if (!bolsas) return; }
    folha(`${cabFolha('Motorista')}<label class="ckb-busca"><i data-lucide="search"></i><input data-ckb-busca placeholder="Nome ou número da bolsa" autocomplete="off"></label><ul class="ckb-lista" data-ckb-lista-mot></ul>`, 'busca');
    listar('');
    setTimeout(() => $('[data-ckb-busca]')?.focus(), 50);
  }
  function listar(termo) {
    const ul = $('[data-ckb-lista-mot]'); if (!ul) return;
    const t = norm(termo), nums = /^\d+$/.test(t) ? Number(t) : null;
    const lista = bolsas.map((b) => ({ b, c: g('colabs').find((c) => c.id === b.colaborador_id && c.ativo !== false) }))
      .filter(({ b, c }) => c && (!t || (nums != null ? b.numero === nums : norm(c.nome).includes(t))))
      .sort((x, y) => x.c.nome.localeCompare(y.c.nome, 'pt-BR'));
    ul.innerHTML = lista.map(({ b, c }) => `<li><button type="button" data-ckb-pega="${esc(b.id)}"><b>${esc(c.nome)}</b><span class="ckb-bolsa">Bolsa ${String(b.numero).padStart(2, '0')}</span></button></li>`).join('')
      || '<li class="ckb-nada">Nenhuma bolsa com esse motorista. O dono da bolsa é cadastrado no computador.</li>';
  }
  function pegar(id) {
    const b = bolsas.find((x) => x.id === id);
    if (!b) return;
    if (estado.bolsa?.id !== id) {
      if (estado.itens.some((i) => i.visto) && !confirm('Trocar de motorista apaga o que já foi conferido. Trocar?')) return;
      estado = novoEstado(b); aberto = null;
    }
    fecharFolha(); desenharItens();
    const box = $('[data-ckb-itens]'); if (box) box.scrollTop = 0;
  }

  const paraEntregar = () => estado.itens.filter((it) => precisa(it) > 0);
  const linhas = () => paraEntregar().map((it) => {
    const v = varVai(it), motivo = estaVencido(it) ? `no lugar do ${caDe(it)} vencido` : trocarTudo(it) ? 'estragado' : it.tem ? `faltava ${it.p.quantidade - it.tem}` : 'não tinha';
    return `<li><span><b>${esc(it.p.nome)}</b><small>${esc([v ? codigo(v.ca) : '', emPacotes(it), it.tam && it.p.pede_tamanho ? `tam. ${it.tam}` : '', motivo].filter(Boolean).join(' · '))}</small></span><strong>${vai(it)}×</strong></li>`;
  }).join('');

  async function abrirAssinar() {
    const parar = (i) => { aberto = i; desenharItens(); mostrar(i); };
    if (!estado.colab) return escolher();
    const falta = estado.itens.findIndex((i) => !i.visto);
    if (falta >= 0) {
      const n = estado.itens.filter((i) => !i.visto).length;
      $('[data-ckb-resumo]').textContent = `${n === 1 ? 'Falta' : 'Faltam'} ${n} para conferir`;
      mostrar(falta);
      return;
    }
    const semCa = estado.itens.findIndex(semResposta);
    if (semCa >= 0) return parar(semCa);
    await Promise.all(estado.itens.filter((i) => i.varId === 'outro' && i.fora?.buscando).map((i) => consultar(i.outro)));
    await Promise.all(paraEntregar().map((i) => buscarSaldo(i.p.epi_id)));
    const semTam = estado.itens.findIndex(semTamanho);
    if (semTam >= 0) return parar(semTam);
    const semVar = estado.itens.findIndex((i) => precisa(i) && !varVai(i));
    if (semVar >= 0) return parar(semVar);
    aberto = null; desenharItens();
    folhaAssinar();
  }
  function folhaAssinar(msg = '', erro = false) {
    const l = linhas(), a = estado.assinaturas;
    const bt = (quem, t) => `<button type="button" data-ckb-assinar="${quem}" class="${a[quem] ? 'is-ok' : ''}"><i data-lucide="${a[quem] ? 'check' : 'signature'}"></i>${t}</button>`;
    folha(`${cabFolha('Assinar')}
      <div class="ckb-rola">${l ? `<span class="ckb-lb">Vai pra entrega de ${esc(estado.colab.nome.split(/\s+/)[0])}</span><ul class="ckb-linhas">${l}</ul>` : '<p class="ckb-certo"><i data-lucide="circle-check"></i>Tudo certo na bolsa. Nada para entregar.</p>'}
      <p class="ckb-declara">Declaro serem verdadeiras todas as informações contidas no presente documento, assim como, permaneço ciente que, em 60 (sessenta) dias, devo inspecionar novamente os itens aqui tratados.</p></div>
      <div class="ckb-assina">${bt('responsavel', 'Responsável')}${bt('motorista', 'Motorista')}</div>
      <p class="ckb-msg${erro ? ' is-erro' : ''}" data-ckb-msg role="status">${esc(msg)}</p>
      <button type="button" class="ckb-bt is-grande${a.responsavel && a.motorista ? ' is-pronto' : ''}" data-ckb-concluir>Concluir check-list</button>`);
  }
  async function assinar(quem) {
    const nome = quem === 'motorista' ? estado.colab.nome : usuario() || 'Responsável';
    const blob = await window.EPI_TERMO_CAPTURA?.assinatura({ nome });
    if (!blob) return;
    estado.assinaturas[quem] = blob;
    folhaAssinar();
  }

  async function concluir() {
    if (estado.salvando) return;
    const a = estado.assinaturas;
    if (!a.responsavel || !a.motorista) return folhaAssinar(`Falta a assinatura do ${a.responsavel ? 'motorista' : 'responsável'}.`, true);
    if (!usuario()) return folhaAssinar('Seu usuário está sem nome. Preencha em Meu perfil para assinar como responsável.', true);
    if (!navigator.onLine) return folhaAssinar('Sem internet. O que você conferiu continua aqui; tente quando voltar o sinal.', true);
    estado.salvando = true;
    const bt = $('[data-ckb-concluir]'); if (bt) { bt.disabled = true; bt.textContent = 'Salvando…'; }
    try {
      const caminho = {};
      await Promise.all(['responsavel', 'motorista'].map(async (quem) => {
        const path = `${estado.colab.id}/${estado.id}-${quem}.png`;
        const up = await db().storage.from('checklists-epi').upload(path, a[quem], { contentType: 'image/png', upsert: false });
        if (up.error && !/exists|duplicate/i.test(up.error.message || '')) throw up.error;
        caminho[quem] = path;
      }));
      const { data, error } = await db().rpc('epi_concluir_checklist', { p: {
        id: estado.id, colaborador_id: estado.colab.id, bolsa_id: estado.bolsa.id, responsavel_nome: usuario(),
        assinatura_responsavel_path: caminho.responsavel, assinatura_motorista_path: caminho.motorista,
        itens: estado.itens.map((it) => ({ descricao: it.p.nome, extra: false, condicao: precisa(it) ? 'trocar' : 'ok', ca: it.tem ? caDe(it) : '', quantidade: String(it.tem),
          observacao: precisa(it) ? (it.tem ? detalhe(it) : 'Não tinha na bolsa') : '' })),
        entrega: paraEntregar().map((it) => ({ epi_id: it.p.epi_id, variante_id: varVai(it).id, quantidade: String(unidades(it)), tamanho: it.p.pede_tamanho ? it.tam : '' }))
      } });
      if (error) throw error;
      const l = linhas(), colab = estado.colab, prog = data?.programacao || null;
      estado = novoEstado(null); aberto = null; saldos.clear();
      desenharItens();
      window.EPI_FILA?.contar?.();
      fim(colab, prog, l);
    } catch (err) {
      estado.salvando = false;
      folhaAssinar('Não foi possível salvar: ' + (err.message || err), true);
    }
  }
  function fim(colab, prog, l) {
    const temTermo = !!window.EPI_TERMO?.temAssinatura?.(colab.id), ja = prog && podeEntregar() && temTermo;
    folha(`<span class="ckb-selo"><i data-lucide="check"></i></span><h3>Check-list concluído</h3>
      ${prog ? `<p>Assinado pelos dois. A entrega de <b>${esc(colab.nome)}</b> já está na fila:</p><ul class="ckb-linhas ckb-rola">${l}</ul>
        ${temTermo ? (podeEntregar() ? `<p class="ckb-ent">Entregador: <b>${esc(usuario())}</b></p>` : '') : '<p class="ckb-aviso is-neutro">Falta o termo assinado. Colete na aba Termo antes de entregar.</p>'}`
        : `<p>Assinado pelos dois. A bolsa de <b>${esc(colab.nome)}</b> está completa, sem nada para entregar.</p>`}
      ${ja ? `<button type="button" class="ckb-bt is-grande is-pronto" data-ckb-entregar="${esc(prog)}">Entregar agora</button><button type="button" class="ckb-bt is-grande" data-ckb-fim>Deixar na fila de entregas</button>`
        : '<button type="button" class="ckb-bt is-grande is-pronto" data-ckb-fim>Pronto</button>'}`, 'fim');
  }
  function sair() { const f = $('[data-ckb-folha]'); f.classList.remove('is-fim'); fecharFolha(); }

  // ---- Toques ----
  // Mudou a bolsa depois de assinada: as assinaturas valiam para o que estava antes.
  const mexeu = (it) => { it.visto = true; estado.assinaturas = { responsavel: null, motorista: null }; };
  function ligar(pg) {
    pg.addEventListener('input', (e) => {
      const t = e.target;
      if (t.matches('[data-ckb-busca]')) return listar(t.value);
      if (t.matches('[data-ckb-outro]')) {
        const it = estado.itens[Number(t.dataset.ckbOutro)];
        t.value = t.value.replace(/\D+/g, '');
        it.outro = t.value; it.fora = null; mexeu(it);
      }
    });
    pg.addEventListener('change', (e) => {
      const t = e.target, d = t.dataset;
      if (d.ckbOutro != null) { checarOutro(estado.itens[Number(d.ckbOutro)]); return depois(); }
      if (d.ckbVar != null) {
        const it = estado.itens[Number(d.ckbVar)]; it.varId = t.value; it.outro = ''; it.fora = null; mexeu(it); desenharItens();
        if (t.value === 'outro') $(`[data-ckb-outro]`)?.focus();
        return;
      }
      if (d.ckbVaivar != null) { const it = estado.itens[Number(d.ckbVaivar)]; it.vaiVar = t.value; mexeu(it); return desenharItens(); }
      if (d.ckbTam != null) { const it = estado.itens[Number(d.ckbTam)]; it.tam = t.value; mexeu(it); return desenharItens(); }
    });
    pg.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('[data-ckb-outro]')) e.target.blur(); });
    pg.addEventListener('click', (e) => {
      const b = e.target.closest('button,[data-ckb-fechar]');
      if (!b) return;
      const d = b.dataset, it = d.i != null ? estado.itens[Number(d.i)] : null;
      if (d.ckbQuem != null) return escolher();
      if (d.ckbRecarregar != null) { erroCarga = ''; desenharItens(); return carregar().then(() => { if (padrao) estado = novoEstado(null); desenharItens(); }); }
      if (d.ckbFechar != null) return fecharFolha();
      if (d.ckbPega) return pegar(d.ckbPega);
      if (d.ckbOk != null) {
        const i = Number(d.ckbOk), x = estado.itens[i];
        if (!x.visto) { mexeu(x); if (precisa(x)) { aberto = i; buscarSaldo(x.p.epi_id); } }
        else if (cor(x) === 'ok') { mexeu(x); x.visto = false; }
        else aberto = i;
        desenharItens();
        return aberto === i ? mostrar(i) : undefined;
      }
      if (d.ckbAbrir != null) {
        aberto = Number(d.ckbAbrir); desenharItens();
        return mostrar(aberto);
      }
      if (d.ckbFecha != null) { const x = estado.itens[aberto]; if (!x.visto) mexeu(x); if (semResposta(x)) return $('[data-ckb-outro]')?.focus(); aberto = null; return desenharItens(); }
      if (d.ckbLista != null) { const x = estado.itens[Number(d.ckbLista)]; x.varId = x.p.variante_id || variantes(x.p.epi_id)[0]?.id || ''; x.outro = ''; x.fora = null; mexeu(x); return desenharItens(); }
      if (d.ckbPasso) {
        const n = Number(d.d);
        if (d.ckbPasso === 'tem') { it.tem = Math.min(50, Math.max(0, it.tem + n)); it.vaiQtd = 0; if (!it.tem) it.estragado = false; }
        else it.vaiQtd = Math.min(it.p.quantidade, Math.max(1, vai(it) + n * pacote(it)));
        mexeu(it); return desenharItens();
      }
      if (d.ckbEstado) { it.estragado = d.ckbEstado === 'ruim'; it.vaiQtd = 0; mexeu(it); return desenharItens(); }
      if (d.ckbAssinarAbrir != null) return abrirAssinar();
      if (d.ckbAssinar) return assinar(d.ckbAssinar);
      if (d.ckbConcluir != null) return concluir();
      if (d.ckbFim != null) return sair();
      if (d.ckbEntregar) { const id = d.ckbEntregar; sair(); $('.nav [data-page="fila"]')?.click(); return window.EPI_FILA?.abrir?.(id); }
    });
  }

  function start() {
    const pg = $('.page[data-page-content="checklist"]');
    if (!pg) return;
    ligar(pg);
    document.querySelector('.nav [data-page="checklist"]')?.addEventListener('click', () => setTimeout(desenhar, 0));
    celular.addEventListener?.('change', () => { if (pg.classList.contains('active')) desenhar(); });
    if (pg.classList.contains('active')) desenhar();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
