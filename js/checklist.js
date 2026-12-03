(() => {
  'use strict';
  // Check-list de EPI da bolsa do motorista (papel "Check-list EPI's").
  // Celular: formulário na mesma ordem do papel — dados da bolsa, os 12 EPIs
  // (OK / Trocar, e N/A nos opcionais), outros EPIs, observações e as duas
  // assinaturas. Grava tudo de uma vez em epi_salvar_checklist
  // (supabase/checklist-epi.sql). O gerenciamento no PC vem no próximo passo.
  if (window.__EPI_CHECKLIST__) return;
  window.__EPI_CHECKLIST__ = true;

  const $ = (sel, r = document) => r.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const db = () => { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } };
  const admin = () => { try { return currentIsAdmin === true; } catch (_) { return false; } };
  const pode = () => admin() || !!window.epiPode?.('checklist.consultar');
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  const colaboradores = () => { try { return (Array.isArray(collaborators) ? collaborators : []).filter((c) => c.ativo !== false); } catch (_) { return []; } };
  const hojeBR = () => new Date().toLocaleDateString('pt-BR');
  const celular = window.matchMedia('(max-width:720px)');

  // [descrição, aceita N/A]
  const FIXOS = [
    ['Protetor auricular', false], ['Capacete', false], ['Óculos de segurança', false], ['Bota de borracha', false],
    ['Luva de PVC', false], ['Máscara facial', true], ['Filtro', true], ['Máscara panorâmica', true],
    ['Capa de chuva', true], ['Macacão de trevira', true], ['Avental de raspas', true], ['Cinto para quedas', true]
  ];
  const MAX_EXTRAS = 5;

  let estado = null;
  // Bolsas cadastradas (supabase/checklist-bolsas.sql). Escolher a bolsa já
  // traz o motorista dono.
  let bolsas = null, buscandoBolsas = null;
  async function carregarBolsas() {
    if (bolsas || !db()) return;
    if (!buscandoBolsas) buscandoBolsas = db().from('bolsas_epi').select('id,numero,colaborador_id,ativa').order('numero')
      .then(({ data, error }) => { if (!error) bolsas = (data || []).filter((b) => b.ativa !== false); })
      .finally(() => { buscandoBolsas = null; });
    await buscandoBolsas;
  }
  const nomeDe = (id) => colaboradores().find((c) => c.id === id)?.nome || '';
  function novoEstado() {
    return {
      id: crypto.randomUUID(),
      colab: null,
      itens: FIXOS.map(([descricao, na]) => ({ descricao, na, extra: false, condicao: '', ca: '', quantidade: '', observacao: '' })),
      assinaturas: { responsavel: null, motorista: null },
      salvando: false
    };
  }

  function cartaoItem(it, i) {
    const opcoes = [['ok', 'OK', 'check'], ['trocar', 'Trocar', 'repeat'], ...(it.na ? [['na', 'N/A', 'minus']] : [])];
    return `<article class="ckl-item${it.condicao ? ` is-${it.condicao}` : ''}" data-ckl-item="${i}">
      <header>
        ${it.extra
          ? `<input class="ckl-desc" data-campo="descricao" value="${esc(it.descricao)}" placeholder="Qual EPI?" autocomplete="off">
             <button type="button" class="ckl-tirar" data-ckl-tirar aria-label="Tirar este EPI"><i data-lucide="x"></i></button>`
          : `<strong>${esc(it.descricao)}</strong>`}
      </header>
      <div class="ckl-cond" role="radiogroup" aria-label="Condição">
        ${opcoes.map(([v, t, ic]) => `<button type="button" role="radio" aria-checked="${it.condicao === v}" data-cond="${v}" class="${it.condicao === v ? 'is-on' : ''}"><i data-lucide="${ic}"></i>${t}</button>`).join('')}
      </div>
      <div class="ckl-campos"${it.condicao === 'na' ? ' hidden' : ''}>
        <label>C.A.<input data-campo="ca" value="${esc(it.ca)}" inputmode="numeric" autocomplete="off"></label>
        <label>Qtde.<input data-campo="quantidade" value="${esc(it.quantidade)}" inputmode="decimal" autocomplete="off"></label>
        <label class="ckl-obs">Observação<input data-campo="observacao" value="${esc(it.observacao)}" autocomplete="off"></label>
      </div>
    </article>`;
  }

  function desenhar() {
    const pg = $('.page[data-page-content="checklist"]');
    if (!pg) return;
    let box = $('.ckl', pg);
    if (!box) { box = document.createElement('div'); box.className = 'ckl'; pg.appendChild(box); }
    const mostrarForm = celular.matches || !admin();
    pg.classList.toggle('ckl-form-on', mostrarForm);
    if (!mostrarForm) { box.innerHTML = ''; return window.EPI_CHECKLIST_PC?.abrir(pg); }
    if (!pode()) { box.innerHTML = '<p class="ckl-aviso">Você não tem permissão para fazer check-list.</p>'; return; }
    if (!estado) estado = novoEstado();
    if (!bolsas && !buscandoBolsas) carregarBolsas().then(() => { if (bolsas && pg.classList.contains('active')) desenhar(); });
    const fixos = estado.itens.filter((i) => !i.extra).length;
    const extras = estado.itens.length - fixos;
    const nomeResp = $('#sideUserName')?.textContent?.trim() || '';
    box.innerHTML = `
      <div class="ckl-topo"><div><h2>Check-list de EPI</h2><p>Bolsa do motorista</p></div><span class="ckl-data"><i data-lucide="calendar"></i>${hojeBR()}</span></div>

      <section class="ckl-bloco">
        <h3><span>01</span>Dados da bolsa</h3>
        <label class="ckl-campo">Motorista
          <input list="cklColabs" data-ckl-colab value="${esc(estado.colab?.nome || '')}" placeholder="Buscar pelo nome" autocomplete="off">
        </label>
        <datalist id="cklColabs">${colaboradores().map((c) => `<option value="${esc(c.nome)}"></option>`).join('')}</datalist>
        <label class="ckl-campo">Número da bolsa
          <select data-ckl-bolsa>
            <option value="">${bolsas ? 'Escolha a bolsa' : 'Carregando bolsas…'}</option>
            ${(bolsas || []).map((b) => `<option value="${esc(b.id)}"${b.id === estado.bolsaId ? ' selected' : ''}>${String(b.numero).padStart(2, '0')}${b.colaborador_id ? ` — ${esc(nomeDe(b.colaborador_id) || 'motorista inativo')}` : ' — sem dono'}</option>`).join('')}
          </select>
        </label>
      </section>

      <section class="ckl-bloco">
        <h3><span>02</span>Equipamentos de proteção individual</h3>
        <div class="ckl-lista">${estado.itens.map((it, i) => it.extra ? '' : cartaoItem(it, i)).join('')}</div>
        <p class="ckl-pergunta">Além dos listados, tem outro EPI na bolsa?</p>
        <div class="ckl-lista">${estado.itens.map((it, i) => it.extra ? cartaoItem(it, i) : '').join('')}</div>
        ${extras < MAX_EXTRAS ? '<button type="button" class="ckl-mais" data-ckl-mais><i data-lucide="plus"></i>Adicionar outro EPI</button>' : ''}
      </section>

      <section class="ckl-bloco">
        <h3><span>03</span>Observações gerais</h3>
        <textarea class="ckl-texto" data-ckl-obs rows="3" placeholder="Opcional">${esc(estado.obs || '')}</textarea>
      </section>

      <section class="ckl-bloco">
        <h3><span>04</span>Resultado da avaliação</h3>
        <p class="ckl-declara">Declaro serem verdadeiras todas as informações contidas no presente documento, assim como, permaneço ciente que, em 60 (sessenta) dias, devo inspecionar novamente os itens aqui tratados.</p>
        <label class="ckl-campo">Nome por extenso do responsável
          <input data-ckl-resp value="${esc(estado.resp ?? nomeResp)}" autocomplete="off">
        </label>
        <div class="ckl-assina">
          <button type="button" data-ckl-assinar="responsavel" class="${estado.assinaturas.responsavel ? 'is-ok' : ''}"><i data-lucide="${estado.assinaturas.responsavel ? 'check' : 'signature'}"></i>${estado.assinaturas.responsavel ? 'Responsável assinou' : 'Assinatura do responsável'}</button>
          <button type="button" data-ckl-assinar="motorista" class="${estado.assinaturas.motorista ? 'is-ok' : ''}"><i data-lucide="${estado.assinaturas.motorista ? 'check' : 'signature'}"></i>${estado.assinaturas.motorista ? 'Motorista assinou' : 'Assinatura do motorista'}</button>
        </div>
      </section>

      <p class="ckl-msg" data-ckl-msg role="status"></p>
      <button type="button" class="ckl-salvar" data-ckl-salvar><i data-lucide="save"></i>Salvar check-list</button>`;
    icons();
  }

  const msg = (t, erro = false) => { const m = $('[data-ckl-msg]'); if (m) { m.textContent = t; m.classList.toggle('is-erro', !!erro); } };

  function lerColab(valor) {
    const v = String(valor || '').trim().toLowerCase();
    estado.colab = colaboradores().find((c) => String(c.nome || '').trim().toLowerCase() === v) || null;
  }

  async function assinar(quem) {
    if (quem === 'motorista' && !estado.colab) return msg('Escolha o motorista antes da assinatura dele.', true);
    const nome = quem === 'motorista' ? estado.colab.nome : ($('[data-ckl-resp]')?.value.trim() || 'Responsável');
    const blob = await window.EPI_TERMO_CAPTURA?.assinatura({ nome });
    if (!blob) return;
    estado.assinaturas[quem] = blob;
    desenhar();
  }

  function conferir() {
    if (!estado.colab) return 'Escolha o motorista da lista.';
    if (bolsas && bolsas.length && !estado.bolsaId) return 'Escolha o número da bolsa.';
    const falta = estado.itens.find((i) => (i.descricao.trim() || !i.extra) && !i.condicao);
    if (falta) return `Marque a condição de: ${falta.descricao.trim() || 'outro EPI'}.`;
    const semNome = estado.itens.find((i) => i.extra && i.condicao && !i.descricao.trim());
    if (semNome) return 'Escreva o nome do outro EPI adicionado.';
    if (!estado.resp?.trim() && !$('[data-ckl-resp]')?.value.trim()) return 'Escreva o nome do responsável.';
    if (!estado.assinaturas.responsavel) return 'Falta a assinatura do responsável.';
    if (!estado.assinaturas.motorista) return 'Falta a assinatura do motorista.';
    return '';
  }

  async function salvar() {
    if (estado.salvando) return;
    const problema = conferir();
    if (problema) return msg(problema, true);
    if (!navigator.onLine) return msg('Sem internet. Tente de novo quando voltar o sinal.', true);
    estado.salvando = true;
    const botao = $('[data-ckl-salvar]'); if (botao) botao.disabled = true;
    msg('Salvando…');
    try {
      const base = `${estado.colab.id}/${estado.id}`;
      const caminhos = {};
      for (const quem of ['responsavel', 'motorista']) {
        const path = `${base}-${quem}.png`;
        const up = await db().storage.from('checklists-epi').upload(path, estado.assinaturas[quem], { contentType: 'image/png', upsert: false });
        if (up.error && !/exists|duplicate/i.test(up.error.message || '')) throw up.error;
        caminhos[quem] = path;
      }
      const { error } = await db().rpc('epi_salvar_checklist', { p: {
        id: estado.id,
        colaborador_id: estado.colab.id,
        bolsa_id: estado.bolsaId || '',
        responsavel_nome: estado.resp ?? $('[data-ckl-resp]')?.value ?? '',
        observacoes: estado.obs || '',
        assinatura_responsavel_path: caminhos.responsavel,
        assinatura_motorista_path: caminhos.motorista,
        itens: estado.itens.filter((i) => i.descricao.trim()).map((i) => ({
          descricao: i.descricao, extra: i.extra, condicao: i.condicao,
          ca: i.condicao === 'na' ? '' : i.ca, quantidade: i.condicao === 'na' ? '' : String(i.quantidade).replace(',', '.'),
          observacao: i.condicao === 'na' ? '' : i.observacao
        }))
      } });
      if (error) throw error;
      const nome = estado.colab.nome;
      const trocar = estado.itens.filter((i) => i.condicao === 'trocar').length;
      estado = novoEstado();
      desenhar();
      msg(`Check-list de ${nome} salvo.${trocar ? ` ${trocar} ${trocar === 1 ? 'item marcado' : 'itens marcados'} para trocar.` : ''}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      estado.salvando = false;
      if (botao) botao.disabled = false;
      msg('Não foi possível salvar: ' + (err.message || err), true);
    }
  }

  function ligar(pg) {
    pg.addEventListener('input', (e) => {
      const t = e.target;
      if (t.matches('[data-ckl-colab]')) return lerColab(t.value);

      if (t.matches('[data-ckl-obs]')) { estado.obs = t.value; return; }
      if (t.matches('[data-ckl-resp]')) { estado.resp = t.value; return; }
      const card = t.closest('[data-ckl-item]');
      if (card && t.dataset.campo) estado.itens[Number(card.dataset.cklItem)][t.dataset.campo] = t.value;
    });
    pg.addEventListener('change', (e) => {
      if (e.target.matches('[data-ckl-colab]')) return lerColab(e.target.value);
      if (e.target.matches('[data-ckl-bolsa]')) {
        estado.bolsaId = e.target.value || null;
        const b = (bolsas || []).find((x) => x.id === estado.bolsaId);
        const dono = b?.colaborador_id && colaboradores().find((c) => c.id === b.colaborador_id);
        if (dono) { estado.colab = dono; const inp = $('[data-ckl-colab]', pg); if (inp) inp.value = dono.nome; }
      }
    });
    pg.addEventListener('click', (e) => {
      const card = e.target.closest('[data-ckl-item]');
      const cond = e.target.closest('[data-cond]');
      if (card && cond) {
        const it = estado.itens[Number(card.dataset.cklItem)];
        it.condicao = it.condicao === cond.dataset.cond ? '' : cond.dataset.cond;
        card.className = `ckl-item${it.condicao ? ` is-${it.condicao}` : ''}`;
        card.querySelectorAll('[data-cond]').forEach((b) => { const on = b.dataset.cond === it.condicao; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); });
        $('.ckl-campos', card).hidden = it.condicao === 'na';
        return;
      }
      if (card && e.target.closest('[data-ckl-tirar]')) { estado.itens.splice(Number(card.dataset.cklItem), 1); return desenhar(); }
      if (e.target.closest('[data-ckl-mais]')) {
        estado.itens.push({ descricao: '', na: false, extra: true, condicao: '', ca: '', quantidade: '', observacao: '' });
        desenhar();
        const ult = pg.querySelectorAll('.ckl-desc'); ult[ult.length - 1]?.focus();
        return;
      }
      const ass = e.target.closest('[data-ckl-assinar]');
      if (ass) return assinar(ass.dataset.cklAssinar);
      if (e.target.closest('[data-ckl-salvar]')) salvar();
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
