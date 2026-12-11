(() => {
  'use strict';
  // Administração > Avisos por e-mail: lista dos avisos automáticos, editor
  // dos parâmetros (envio, conteúdo, visual e textos) e a prévia ao vivo do
  // e-mail com os dados de hoje. A prévia e o teste são montados pelo servidor
  // (POST /api/avisos-previa, infra/railway/app/rotina.mjs) com a mesma função
  // que manda o e-mail das 7h; salvar grava em avisos_config.
  // Os três avisos (Estoque, C.A. e Resumo da semana) são editáveis.
  if (window.__EPI_AVISOS_EMAIL__) return;
  window.__EPI_AVISOS_EMAIL__ = true;

  const $ = (sel, r = document) => r.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  const db = () => { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } };
  const tela = () => document.querySelector('.adm-tela[data-adm-tela="avisos"]');
  const quando = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };

  const DIAS = [['D', 'Domingo'], ['S', 'Segunda'], ['T', 'Terça'], ['Q', 'Quarta'], ['Q', 'Quinta'], ['S', 'Sexta'], ['S', 'Sábado']];
  const CORES = [['#f97316', 'Laranja'], ['#2563eb', 'Azul'], ['#059669', 'Verde'], ['#dc2626', 'Vermelho'], ['#7c3aed', 'Roxo'], ['#334155', 'Grafite']];
  // O que muda de um aviso para o outro.
  const TIPOS = {
    estoque: {
      nome: 'Estoque baixo', diasPadrao: [0, 1, 2, 3, 4, 5, 6], unid: ['EPI', 'EPIs'],
      soCom: ['Só enviar quando tiver algo para repor', 'Sem nada zerado ou no mínimo, não manda e-mail.'],
      vars: [['{qtd}', 'quantos EPIs'], ['{epis}', '"EPI" ou "EPIs"'], ['{zerados}', 'quantos zerados'], ['{baixos}', 'quantos no mínimo'], ['{data}', 'data de hoje']],
      dica: 'Use **assim** para negrito. Os textos valem quando há EPI na lista; sem nada para repor, o e-mail diz só isso.',
      exemplo: 'Quando hoje não há nada para repor, a prévia usa uma lista de exemplo'
    },
    cas: {
      nome: 'C.A. vencendo', diasPadrao: [1], unid: ['C.A.', 'C.A.'],
      soCom: ['Só enviar quando tiver C.A. na lista', 'Sem C.A. vencido ou vencendo, não manda e-mail.'],
      vars: [['{qtd}', 'quantos C.A.'], ['{vencidos}', 'quantos já vencidos'], ['{vencendo}', 'quantos ainda vão vencer'], ['{dias}', 'antecedência em dias'], ['{precisam}', '"precisa" ou "precisam"'], ['{data}', 'data de hoje']],
      dica: 'Use **assim** para negrito. Os textos valem quando há C.A. na lista; sem nenhum, o e-mail diz só isso.',
      exemplo: 'Quando hoje não há C.A. na lista, a prévia usa uma lista de exemplo'
    },
    resumo: {
      nome: 'Resumo da semana', diasPadrao: [1], unid: ['entrega', 'entregas'], semTabela: true,
      soCom: ['Só enviar se houve entrega na semana', 'Semana sem nenhuma entrega, não manda e-mail.'],
      vars: [['{entregas}', 'quantas entregas'], ['{palavra_entrega}', '"entrega" ou "entregas"'], ['{itens}', 'itens entregues'], ['{colaboradores}', 'colaboradores atendidos'], ['{entradas}', 'itens que entraram'], ['{periodo}', 'ex.: 07/12/2026 a 13/12/2026'], ['{inicio}', 'primeiro dia'], ['{fim}', 'último dia'], ['{data}', 'data de hoje']],
      dica: 'Use **assim** para negrito. O resumo sempre conta os últimos 7 dias antes do envio.',
      exemplo: 'Quando a semana não teve entrega, a prévia usa números de exemplo'
    }
  };
  let tipo = 'estoque', brutos = {};
  const T = () => TIPOS[tipo];

  let cfg = null, salvo = '', ultimo = null, campoTexto = null, pedido = 0, espera = null, ocupado = false, aba = 'envio', modo = 'pc';
  const ABAS = [['envio', 'send', 'Envio'], ['conteudo', 'list-checks', 'Conteúdo'], ['visual', 'palette', 'Visual'], ['textos', 'type', 'Textos']];

  const diasTxt = (d) => (!d?.length ? 'nenhum dia' : d.length === 7 ? 'todo dia' : d.length === 5 && [1, 2, 3, 4, 5].every((x) => d.includes(x)) ? 'segunda a sexta' : d.length === 1 ? DIAS[d[0]][1].toLowerCase() : d.map((x) => DIAS[x][1].slice(0, 3).toLowerCase()).join(', '));
  const sujo = () => cfg && JSON.stringify(cfg) !== salvo;

  // ---- Estrutura ----
  function montar() {
    const t = tela();
    if (!t) return false;
    if ($('.avm', t)) return true;
    $('.adm-breve-box', t)?.remove();
    const raiz = document.createElement('div');
    raiz.className = 'avm';
    // Os avisos viram abas na linha do título da tela.
    const cab = $('.adm-head', t);
    if (cab && !$('.avm-avisos', cab)) {
      cab.insertAdjacentHTML('beforeend', `<nav class="avm-avisos" role="tablist" aria-label="Avisos automáticos (saem às 7h, horário de Brasília)">
        <button type="button" role="tab" aria-selected="true" class="avm-aviso" data-avm-tipo="estoque"><i class="avm-ponto" data-avm-ponto="estoque"></i><span><strong>Estoque baixo</strong><small data-avm-sub="estoque">Carregando…</small></span></button>
        <button type="button" role="tab" aria-selected="false" class="avm-aviso" data-avm-tipo="cas"><i class="avm-ponto" data-avm-ponto="cas"></i><span><strong>C.A. vencendo</strong><small data-avm-sub="cas">Carregando…</small></span></button>
        <button type="button" role="tab" aria-selected="false" class="avm-aviso" data-avm-tipo="resumo"><i class="avm-ponto" data-avm-ponto="resumo"></i><span><strong>Resumo da semana</strong><small data-avm-sub="resumo">Carregando…</small></span></button>
      </nav>`);
    }
    raiz.innerHTML = `
      <section class="avm-editor" aria-label="Configuração do aviso">
        <div class="avm-form" data-avm-form><p class="avm-carregando">Carregando a configuração…</p></div>
        <footer class="avm-acoes">
          <p class="avm-msg" data-avm-msg role="status"></p>
          <div class="avm-acoes-btns">
          <button type="button" class="avm-btn avm-btn--link" data-avm-padrao title="Volta todos os campos ao e-mail original"><i data-lucide="rotate-ccw"></i>Padrão</button>
          <button type="button" class="avm-btn" data-avm-teste title="Manda este e-mail, como está na prévia, só para você"><i data-lucide="send"></i>Enviar teste</button>
          <button type="button" class="avm-btn avm-btn--pri" data-avm-salvar><i data-lucide="check"></i>Salvar</button>
          </div>
        </footer>
      </section>
      <section class="avm-previa" aria-label="Prévia do e-mail">
        <div class="avm-previa-cab">
          <span class="avm-previa-tit"><i data-lucide="eye"></i>Prévia</span>
          <div class="avm-seg avm-modo" role="radiogroup" aria-label="Ver no computador ou no celular">
            <button type="button" role="radio" data-avm-modo="pc" aria-checked="true"><i data-lucide="monitor"></i>PC</button>
            <button type="button" role="radio" data-avm-modo="cel" aria-checked="false"><i data-lucide="smartphone"></i>Celular</button>
          </div>
          <span class="avm-previa-st" data-avm-st></span>
        </div>
        <div class="avm-inbox" title="Como aparece na caixa de entrada, antes de abrir">
          <span class="avm-inbox-av" aria-hidden="true">GE</span>
          <div class="avm-inbox-txt">
            <div class="avm-inbox-de"><b>Gestão de EPI</b><time>07:00</time></div>
            <div class="avm-inbox-l"><strong data-avm-assunto>—</strong><span data-avm-resumo></span></div>
          </div>
        </div>
        <div class="avm-frame-box" data-avm-box><iframe class="avm-frame" data-avm-frame title="Prévia do e-mail" sandbox=""></iframe></div>
      </section>`;
    t.appendChild(raiz);
    ligar(raiz);
    $('.avm-avisos', t)?.addEventListener('click', (e) => { const b = e.target.closest('[data-avm-tipo]'); if (b) trocar(b); });
    // O e-mail aparece na largura real (620 px), reduzido para caber na coluna.
    const box = $('[data-avm-box]', raiz), fr = $('[data-avm-frame]', raiz);
    // No celular, a largura de um telefone (375 px), centralizada, com moldura.
    ajustaPrevia = () => {
      const w = box.clientWidth, h = box.clientHeight; if (!w) return;
      const larg = modo === 'cel' ? 375 : 620, s = Math.min(1, (w - (modo === 'cel' ? 24 : 0)) / larg);
      const alt = modo === 'cel' ? h - 24 : h;
      fr.style.transform = `scale(${s})`; fr.style.width = larg + 'px'; fr.style.height = (alt / s) + 'px';
      fr.style.left = modo === 'cel' ? Math.round((w - larg * s) / 2) + 'px' : '0';
      fr.style.top = modo === 'cel' ? '12px' : '0';
      box.classList.toggle('is-cel', modo === 'cel');
    };
    new ResizeObserver(() => ajustaPrevia()).observe(box);
    icons();
    return true;
  }

  let ajustaPrevia = () => {};
  // ---- Formulário ----
  const seg = (k, rotulo, opcoes) => `<div class="avm-campo"><span>${esc(rotulo)}</span><div class="avm-seg" role="radiogroup" aria-label="${esc(rotulo)}">${opcoes.map(([v, n]) => `<button type="button" role="radio" data-avm-opc="${k}" data-avm-v="${v}" aria-checked="${String(cfg[k]) === String(v)}">${esc(n)}</button>`).join('')}</div></div>`;
  const sw = (k, rotulo, dica = '') => `<label class="avm-sw"><input type="checkbox" data-avm-k="${k}"${cfg[k] ? ' checked' : ''}><span class="avm-sw-trilho" aria-hidden="true"></span><span class="avm-sw-txt">${esc(rotulo)}${dica ? `<small>${esc(dica)}</small>` : ''}</span></label>`;
  const campo = (k, rotulo, tipo = 'input', max = 160) => `<label class="avm-campo"><span>${esc(rotulo)}</span>${tipo === 'area'
    ? `<textarea rows="3" maxlength="600" data-avm-k="${k}" data-avm-txt>${esc(cfg[k])}</textarea>`
    : `<input type="text" maxlength="${max}" data-avm-k="${k}" data-avm-txt value="${esc(cfg[k])}">`}</label>`;

  function desenharForm() {
    const f = $('[data-avm-form]', tela());
    if (!f || !cfg) return;
    const painel = (k) => `<div class="avm-painel" data-avm-painel="${k}"${aba === k ? '' : ' hidden'}>`;
    f.innerHTML = `
      <div class="avm-topo">
        <h3>${esc(T().nome)}</h3>
        <span class="avm-estado ${cfg.ativo ? 'is-on' : ''}">${cfg.ativo ? 'Ligado' : 'Desligado'}</span>
        <span class="avm-ultimo" data-avm-ultimo>${ultimoTxt()}</span>
      </div>
      <div class="avm-seg avm-abas" role="tablist" aria-label="Partes do aviso">${ABAS.map(([k, ic, n]) => `<button type="button" role="tab" data-avm-aba="${k}" aria-selected="${aba === k}"><i data-lucide="${ic}"></i>${n}</button>`).join('')}</div>

      ${painel('envio')}
        ${sw('ativo', 'Aviso ligado', 'Desligado, o e-mail das 7h não sai.')}
        <div class="avm-campo"><span>Dias da semana</span>
          <div class="avm-dias">${DIAS.map(([l, n], i) => `<button type="button" class="avm-dia${cfg.dias.includes(i) ? ' is-on' : ''}" data-avm-dia="${i}" title="${n}" aria-pressed="${cfg.dias.includes(i)}">${l}</button>`).join('')}</div>
        </div>
        ${sw('so_com_itens', T().soCom[0], T().soCom[1])}
        <div class="avm-campo"><span>Para quem vai</span>
          <div class="avm-emails" data-avm-emails>
            ${cfg.destinatarios.map((e, i) => `<span class="avm-chip">${esc(e)}<button type="button" data-avm-tira="${i}" aria-label="Tirar ${esc(e)}"><i data-lucide="x"></i></button></span>`).join('')}
            <input type="email" data-avm-novo placeholder="${cfg.destinatarios.length ? 'Mais um e-mail + Enter' : 'E-mail + Enter'}" maxlength="120" autocomplete="off">
          </div>
          <small class="avm-dica">${cfg.destinatarios.length ? `${cfg.destinatarios.length} de 10 destinatários.` : 'Vazio: vai para o e-mail de administrador do sistema.'}</small>
        </div>
      </div>

      ${painel('conteudo')}
      ${tipo === 'resumo' ? `
        ${sw('quadros', 'Quadros com os números', 'Entregas, itens, colaboradores e o que entrou.')}
        ${sw('mais_entregues', 'Lista dos mais entregues', 'Com barrinha na cor de destaque.')}
        ${cfg.mais_entregues ? seg('top', 'Quantos na lista', [['3', 'Top 3'], ['5', 'Top 5']]) : ''}
        ${sw('sem_termo', 'Aviso de quem está sem termo assinado')}
      </div>` : tipo === 'cas' ? `
        ${seg('antecedencia', 'Avisar com quanto tempo de antecedência', [['7', '7 dias'], ['15', '15 dias'], ['30', '30 dias']])}
        ${sw('vencidos', 'Incluir os já vencidos', 'C.A. vencido que ainda está ativo no cadastro.')}
        ${sw('quadros', 'Quadros com os números', 'Quantos vencidos e quantos vencendo, no topo.')}
        ${sw('fornecedor', 'Fornecedor abaixo do C.A.')}
        ${sw('selo', 'Selo com os dias em cada linha')}
      </div>` : `
        <div class="avm-campo"><span>Quais EPIs entram</span>
        <div class="avm-seg" role="radiogroup" aria-label="Quais EPIs entram">
          <button type="button" role="radio" data-avm-filtro="baixo" aria-checked="${cfg.filtro === 'baixo'}">Zerados e no mínimo</button>
          <button type="button" role="radio" data-avm-filtro="zerados" aria-checked="${cfg.filtro === 'zerados'}">Só zerados</button>
        </div></div>
        ${sw('quadros', 'Quadros com os números', 'Quantos zerados e quantos no mínimo, no topo.')}
        ${sw('coluna_minimo', 'Coluna "Mínimo" na tabela')}
        ${sw('selo', 'Selo Zerado / Baixo em cada linha')}
      </div>`}

      ${painel('visual')}
        <div class="avm-campo"><span>Cor de destaque</span>
          <div class="avm-cores">${CORES.map(([c, n]) => `<button type="button" class="avm-cor${cfg.cor === c ? ' is-on' : ''}" style="--c:${c}" data-avm-cor="${c}" title="${n}" aria-label="${n}"></button>`).join('')}
            <label class="avm-cor avm-cor--livre${CORES.some(([c]) => c === cfg.cor) ? '' : ' is-on'}" style="--c:${esc(cfg.cor)}" title="Outra cor"><input type="color" value="${esc(cfg.cor)}" data-avm-cor-livre aria-label="Escolher outra cor"><i data-lucide="pipette"></i></label>
          </div>
        </div>
        ${seg('cabecalho', 'Cabeçalho', [['escuro', 'Escuro'], ['claro', 'Claro'], ['cor', 'Na cor de destaque']])}
        ${T().semTabela ? seg('cantos', 'Cantos', [['redondo', 'Arredondados'], ['reto', 'Retos']]) : `<div class="avm-dupla">${seg('cantos', 'Cantos', [['redondo', 'Arredondados'], ['reto', 'Retos']])}${seg('espaco', 'Tabela', [['espacado', 'Espaçada'], ['compacto', 'Compacta']])}</div>`}
        ${campo('etiqueta', 'Etiqueta (acima do título)', 'input', 40)}
        ${campo('botao', 'Texto do botão', 'input', 40)}
      </div>

      ${painel('textos')}
        <div class="avm-vars"><span>Clique para inserir:</span>${T().vars.map(([v, d]) => `<button type="button" data-avm-var="${v}" title="${esc(d)}">${v}</button>`).join('')}</div>
        ${campo('assunto', 'Assunto')}
        ${campo('titulo', 'Título')}
        ${campo('intro', 'Texto de abertura', 'area')}
        ${campo('rodape', 'Rodapé', 'area')}
        <small class="avm-dica">${esc(T().dica)}</small>
      </div>`;
    icons();
    marcarSujo();
  }

  function ultimoTxt() {
    if (!ultimo) return '<i data-lucide="inbox"></i>Nenhum envio ainda';
    const para = (ultimo.para || []).join(', ');
    return `<i data-lucide="${ultimo.ok ? 'mail-check' : 'mail-x'}"></i>${ultimo.teste ? 'Último teste' : 'Último envio'}: <b>${esc(quando(ultimo.enviado_em))}</b>${para ? ` para ${esc(para)}` : ''}${ultimo.ok ? '' : ' · <em>falhou</em>'}`;
  }
  // Linha de baixo de cada aviso no topo: o que está na tela (mesmo sem
  // salvar) para o aberto; o que está gravado para os outros.
  function subLista() {
    for (const k of Object.keys(TIPOS)) {
      const b = brutos[k] || {}, c = k === tipo && cfg ? cfg : { ativo: b.ativo !== false, dias: Array.isArray(b.dias) ? b.dias : TIPOS[k].diasPadrao };
      const s = $(`[data-avm-sub="${k}"]`, tela());
      if (s) s.textContent = c.ativo ? `${diasTxt(c.dias)} às 7h` : 'desligado';
      $(`[data-avm-ponto="${k}"]`, tela())?.classList.toggle('is-on', !!c.ativo);
    }
    tela()?.querySelectorAll('[data-avm-tipo]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.avmTipo === tipo)));
  }
  function marcarSujo() {
    const b = $('[data-avm-salvar]', tela());
    if (b) { b.classList.toggle('is-sujo', !!sujo()); b.disabled = ocupado || !sujo(); }
    const e = $('.avm-estado', tela());
    if (e && cfg) { e.classList.toggle('is-on', cfg.ativo); e.textContent = cfg.ativo ? 'Ligado' : 'Desligado'; }
  }
  function msg(t, erro = false) {
    const m = $('[data-avm-msg]', tela());
    if (m) { m.textContent = t || ''; m.classList.toggle('is-erro', !!erro); m.hidden = !t; }
  }

  // ---- Prévia (servidor) ----
  async function chamar(corpo) {
    const { data } = await db().auth.getSession();
    const token = data?.session?.access_token;
    if (!token) throw new Error('Sessão expirada. Entre de novo.');
    const r = await fetch('/api/avisos-previa', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'O servidor não respondeu (' + r.status + ').');
    return j;
  }
  function previaJa() {
    clearTimeout(espera);
    const n = ++pedido, st = $('[data-avm-st]', tela());
    if (st) { st.textContent = 'Atualizando…'; st.className = 'avm-previa-st'; }
    return chamar({ tipo, config: cfg }).then((j) => {
      if (n !== pedido) return j;
      $('[data-avm-frame]', tela()).srcdoc = j.html;
      $('[data-avm-assunto]', tela()).textContent = j.assunto;
      $('[data-avm-resumo]', tela()).textContent = j.previa ? ' — ' + j.previa : '';
      if (st) st.textContent = stTxt(j);
      return j;
    }).catch((e) => {
      if (n === pedido && st) { st.textContent = e.message; st.className = 'avm-previa-st is-erro'; }
      throw e;
    });
  }
  const stTxt = (j) => (j.exemplo ? 'Com exemplo' : `${j.itens} ${j.itens === 1 ? T().unid[0] : T().unid[1]} na lista hoje`);
  const previa = () => { clearTimeout(espera); espera = setTimeout(() => previaJa().catch(() => {}), 350); };
  const mudou = () => { marcarSujo(); subLista(); previa(); };

  // ---- Carregar / salvar ----
  async function carregar() {
    if (!montar() || !db()) return;
    msg('');
    try {
      const [c, u] = await Promise.all([
        db().from('avisos_config').select('tipo,config'),
        db().from('avisos_envios').select('enviado_em,para,assunto,teste,ok').eq('tipo', tipo).order('enviado_em', { ascending: false }).limit(1)
      ]);
      if (c.error) throw c.error;
      ultimo = u.data?.[0] || null;
      brutos = Object.fromEntries((c.data || []).map((l) => [l.tipo, l.config || {}]));
      cfg = brutos[tipo] || {};
      // O servidor devolve a configuração completa (com o padrão nos campos vazios).
      const j = await chamar({ tipo, config: cfg });
      cfg = j.config;
      salvo = JSON.stringify(cfg);
      desenharForm(); subLista();
      $('[data-avm-frame]', tela()).srcdoc = j.html;
      $('[data-avm-assunto]', tela()).textContent = j.assunto;
      $('[data-avm-resumo]', tela()).textContent = j.previa ? ' — ' + j.previa : '';
      const st = $('[data-avm-st]', tela());
      if (st) { st.className = 'avm-previa-st'; st.textContent = stTxt(j); st.title = T().exemplo; }
    } catch (e) {
      console.error('[Avisos]', e);
      const f = $('[data-avm-form]', tela());
      if (f) f.innerHTML = `<p class="avm-carregando is-erro">Não foi possível carregar: ${esc(e.message || e)}</p>`;
    }
  }

  async function salvar() {
    if (!sujo() || ocupado) return;
    ocupado = true; marcarSujo(); msg('Salvando…');
    try {
      const j = await previaJa(); // confere e limpa no servidor antes de gravar
      cfg = j.config;
      const { error } = await db().from('avisos_config').upsert({ tipo, config: cfg });
      if (error) throw error;
      salvo = JSON.stringify(cfg);
      brutos[tipo] = JSON.parse(salvo);
      desenharForm(); subLista();
      msg('Salvo. Vale a partir do próximo envio das 7h.');
    } catch (e) {
      console.error('[Avisos]', e);
      msg('Não foi possível salvar: ' + (e.message || e), true);
    } finally { ocupado = false; marcarSujo(); }
  }

  async function teste() {
    if (ocupado) return;
    ocupado = true; marcarSujo(); msg('Enviando o teste…');
    try {
      const j = await chamar({ tipo, config: cfg, teste: true });
      msg(`Teste enviado para ${j.para}. Pode levar um minuto para chegar.`);
      const u = await db().from('avisos_envios').select('enviado_em,para,assunto,teste,ok').eq('tipo', tipo).order('enviado_em', { ascending: false }).limit(1);
      ultimo = u.data?.[0] || ultimo;
      const el = $('[data-avm-ultimo]', tela());
      if (el) { el.innerHTML = ultimoTxt(); icons(); }
    } catch (e) {
      msg('Não foi possível enviar: ' + (e.message || e), true);
    } finally { ocupado = false; marcarSujo(); }
  }

  async function padrao() {
    if (!confirm('Voltar todos os campos deste aviso ao padrão? Só vale depois de salvar.')) return;
    try {
      const j = await chamar({ tipo, config: {} });
      cfg = j.config;
      desenharForm(); mudou();
      msg('Campos no padrão. Salve para valer.');
    } catch (e) { msg(e.message, true); }
  }

  // Troca o aviso aberto (abas no topo da tela).
  function trocar(b) {
    const novo = b.dataset.avmTipo;
    if (!TIPOS[novo] || novo === tipo || ocupado) return;
    if (sujo() && !confirm('Há alterações não salvas neste aviso. Trocar mesmo assim?')) return;
    tipo = novo; cfg = null; salvo = ''; aba = 'envio'; msg('');
    subLista();
    const f = $('[data-avm-form]', tela());
    if (f) f.innerHTML = '<p class="avm-carregando">Carregando a configuração…</p>';
    carregar();
  }

  function addEmail(inp) {
    const v = inp.value.trim().toLowerCase().replace(/[,;]+$/, '');
    if (!v) return;
    if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(v)) { msg('E-mail inválido: ' + v, true); return; }
    if (cfg.destinatarios.length >= 10) { msg('Até 10 destinatários.', true); return; }
    if (!cfg.destinatarios.includes(v)) cfg.destinatarios.push(v);
    msg('');
    desenharForm(); mudou();
    $('[data-avm-novo]', tela())?.focus();
  }

  // ---- Eventos ----
  function ligar(raiz) {
    raiz.addEventListener('input', (e) => {
      const k = e.target.dataset.avmK;
      if (k && e.target.dataset.avmTxt != null) { cfg[k] = e.target.value; mudou(); }
      if (e.target.matches('[data-avm-cor-livre]')) { cfg.cor = e.target.value.toLowerCase(); raiz.querySelectorAll('.avm-cor').forEach((b) => b.classList.remove('is-on')); const l = e.target.closest('.avm-cor'); l.classList.add('is-on'); l.style.setProperty('--c', cfg.cor); mudou(); }
    });
    raiz.addEventListener('change', (e) => {
      const k = e.target.dataset.avmK;
      if (k && e.target.type === 'checkbox') { cfg[k] = e.target.checked; if (k === 'mais_entregues') desenharForm(); mudou(); }
    });
    raiz.addEventListener('focusin', (e) => { if (e.target.dataset.avmTxt != null) campoTexto = e.target; });
    raiz.addEventListener('keydown', (e) => {
      if (e.target.matches('[data-avm-novo]') && (e.key === 'Enter' || e.key === ',' || e.key === ';')) { e.preventDefault(); addEmail(e.target); }
    });
    raiz.addEventListener('focusout', (e) => { if (e.target.matches('[data-avm-novo]') && e.target.value.trim()) addEmail(e.target); });
    raiz.addEventListener('click', (e) => {
      const b = e.target.closest('button,[data-avm-emails]');
      if (!b) return;
      if (b.matches('[data-avm-emails]')) { $('[data-avm-novo]', b)?.focus(); return; }
      if (b.dataset.avmDia != null) {
        const d = Number(b.dataset.avmDia);
        cfg.dias = cfg.dias.includes(d) ? cfg.dias.filter((x) => x !== d) : [...cfg.dias, d].sort();
        b.classList.toggle('is-on'); b.setAttribute('aria-pressed', String(cfg.dias.includes(d)));
        return mudou();
      }
      if (b.dataset.avmTira != null) { cfg.destinatarios.splice(Number(b.dataset.avmTira), 1); desenharForm(); return mudou(); }
      if (b.dataset.avmFiltro) {
        cfg.filtro = b.dataset.avmFiltro;
        raiz.querySelectorAll('[data-avm-filtro]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        return mudou();
      }
      if (b.dataset.avmOpc) {
        cfg[b.dataset.avmOpc] = typeof cfg[b.dataset.avmOpc] === 'number' ? Number(b.dataset.avmV) : b.dataset.avmV;
        raiz.querySelectorAll(`[data-avm-opc="${b.dataset.avmOpc}"]`).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        return mudou();
      }
      if (b.dataset.avmModo) {
        modo = b.dataset.avmModo;
        raiz.querySelectorAll('[data-avm-modo]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        return ajustaPrevia();
      }
      if (b.dataset.avmCor) {
        cfg.cor = b.dataset.avmCor;
        raiz.querySelectorAll('.avm-cor').forEach((x) => x.classList.toggle('is-on', x === b));
        return mudou();
      }
      if (b.dataset.avmVar) {
        const c = campoTexto && campoTexto.isConnected ? campoTexto : $('[data-avm-k="titulo"]', raiz);
        const i = c.selectionStart ?? c.value.length, f = c.selectionEnd ?? i;
        c.value = c.value.slice(0, i) + b.dataset.avmVar + c.value.slice(f);
        c.focus(); c.setSelectionRange(i + b.dataset.avmVar.length, i + b.dataset.avmVar.length);
        cfg[c.dataset.avmK] = c.value;
        return mudou();
      }
      if (b.dataset.avmAba) {
        aba = b.dataset.avmAba;
        raiz.querySelectorAll('[data-avm-aba]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
        raiz.querySelectorAll('[data-avm-painel]').forEach((p) => { p.hidden = p.dataset.avmPainel !== aba; });
        $('[data-avm-form]', raiz).scrollTop = 0;
        return;
      }
      if (b.matches('[data-avm-salvar]')) return salvar();
      if (b.matches('[data-avm-teste]')) return teste();
      if (b.matches('[data-avm-padrao]')) return padrao();
    });
  }

  // Abre a tela: monta e carrega (de novo a cada vez que ela aparece).
  let visivel = false;
  setInterval(() => {
    const t = tela();
    const agora = !!t && !t.hidden && !!t.closest('.page')?.classList.contains('active');
    if (agora && !visivel) carregar();
    visivel = agora;
  }, 400);
  window.addEventListener('beforeunload', (e) => { if (visivel && sujo()) { e.preventDefault(); e.returnValue = ''; } });
})();
