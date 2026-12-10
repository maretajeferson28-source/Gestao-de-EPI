(() => {
  'use strict';
  // Check-list do papel lançado no PC: a folha "Check-list EPI's" desenhada
  // igual ao papel (cabeçalho com logo e data, Item 01, Item 02 com a tabela,
  // outros EPIs, resultado e observações), já pronta para digitar.
  // As assinaturas ficaram na folha física; grava com origem "papel".
  if (window.__EPI_CHECKLIST_FOLHA__) return;
  window.__EPI_CHECKLIST_FOLHA__ = true;

  const $ = (sel, r = document) => r.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const db = () => { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } };
  const admin = () => { try { return currentIsAdmin === true; } catch (_) { return false; } };
  const icons = () => window.lucide?.createIcons?.({ attrs: { 'aria-hidden': 'true' } });
  // Todos, inclusive desligados: folha antiga pode ser de quem já saiu.
  const colaboradores = () => { try { return Array.isArray(collaborators) ? collaborators : []; } catch (_) { return []; } };
  const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // [descrição, tem "não aplicável"] — mesma ordem da folha.
  const FIXOS = [
    ['Protetor auricular', false], ['Capacete', false], ['Óculos de segurança', false], ['Bota de borracha', false],
    ['Luva de PVC', false], ['Máscara facial', true], ['Filtro', true], ['Máscara panorâmica', true],
    ['Capa de chuva', true], ['Macacão de trevira', true], ['Avental de raspas', true], ['Cinto para quedas', true]
  ];
  const EXTRAS = 5;

  let bolsas = [];
  let editId = null; // id do check-list do papel em edição
  const janela = document.createElement('div');
  janela.className = 'ckf';
  janela.hidden = true;
  janela.setAttribute('role', 'dialog');
  janela.setAttribute('aria-modal', 'true');
  janela.setAttribute('aria-label', 'Lançar check-list do papel');

  const cond = (nome) => `
    <td class="ckf-c-cond">
      <label class="ckf-op"><input type="radio" name="${nome}" value="ok"><span>OK</span></label>
      <label class="ckf-op is-trocar"><input type="radio" name="${nome}" value="trocar"><span>Trocar</span></label>
    </td>`;

  function linhaFixa([desc, na], i) {
    return `<tr data-ckf-linha data-desc="${esc(desc)}">
      <td class="ckf-c-desc">${esc(desc)}</td>
      <td class="ckf-c-obs">${na ? `<label class="ckf-na"><input type="radio" name="ckf${i}" value="na"><span>Não aplicável</span></label>` : ''}<input class="ckf-in" data-ckf="obs" aria-label="Observação de ${esc(desc)}"></td>
      <td class="ckf-c-ca"><input class="ckf-in" data-ckf="ca" inputmode="numeric" aria-label="C.A. de ${esc(desc)}"></td>
      <td class="ckf-c-qtd"><input class="ckf-in" data-ckf="qtd" inputmode="decimal" aria-label="Quantidade de ${esc(desc)}"></td>
      ${cond(`ckf${i}`)}
    </tr>`;
  }
  function linhaExtra(i) {
    return `<tr data-ckf-linha data-extra>
      <td class="ckf-c-desc"><input class="ckf-in" data-ckf="desc" aria-label="Outro EPI ${i + 1}"></td>
      <td class="ckf-c-obs"><input class="ckf-in" data-ckf="obs" aria-label="Observação do outro EPI ${i + 1}"></td>
      <td class="ckf-c-ca"><input class="ckf-in" data-ckf="ca" inputmode="numeric" aria-label="C.A. do outro EPI ${i + 1}"></td>
      <td class="ckf-c-qtd"><input class="ckf-in" data-ckf="qtd" inputmode="decimal" aria-label="Quantidade do outro EPI ${i + 1}"></td>
      ${cond(`ckfx${i}`)}
    </tr>`;
  }
  const cabTabela = '<thead><tr><th>Descrição</th><th>Observação</th><th>CA</th><th>Qtde.</th><th>Condições</th></tr></thead>';

  function montar() {
    const nomeResp = $('#sideUserName')?.textContent?.trim() || '';
    janela.innerHTML = `
      <div class="ckf-caixa">
        <div class="ckf-barra">
          <strong><i data-lucide="file-pen-line"></i>Lançar check-list do papel</strong>
          <button type="button" class="ckf-x" data-ckf-fechar aria-label="Fechar"><i data-lucide="x"></i></button>
        </div>
        <form class="ckf-folha" data-ckf-form autocomplete="off" novalidate>
          <table class="ckf-topo"><tr>
            <td class="ckf-logo"><img src="/assets/pdf-brand/transbochnia.png?v=1" alt="Transbochnia"></td>
            <td class="ckf-titulo">CHECK-LIST EPI's</td>
            <td class="ckf-data"><span>Data:</span><input type="date" data-ckf-data max="${hojeISO()}" value="" required aria-label="Data da folha"></td>
          </tr></table>

          <div class="ckf-faixa">Item 01 – DADOS DA BOLSA</div>
          <div class="ckf-linha"><span>Nome do motorista:</span>
            <input class="ckf-in" list="ckfColabs" data-ckf-colab placeholder="Digite o nome" aria-label="Nome do motorista">
            <datalist id="ckfColabs">${colaboradores().map((c) => `<option value="${esc(c.nome)}">${c.ativo === false ? 'desligado' : ''}</option>`).join('')}</datalist>
          </div>
          <div class="ckf-linha"><span>Número da bolsa:</span>
            <select class="ckf-in" data-ckf-bolsa aria-label="Número da bolsa"><option value="">Sem número</option>${bolsas.map((b) => `<option value="${esc(b.id)}">${String(b.numero).padStart(2, '0')}</option>`).join('')}</select>
          </div>

          <div class="ckf-faixa">Item 02 – EQUIPAMENTOS DE PROTEÇÃO INDIVIDUAL</div>
          <table class="ckf-tab">${cabTabela}<tbody>${FIXOS.map(linhaFixa).join('')}</tbody></table>
          <p class="ckf-pergunta">Além dos equipamentos listados, possui outro equipamento de proteção individual?</p>
          <table class="ckf-tab">${cabTabela}<tbody data-ckf-extras>${Array.from({ length: EXTRAS }, (_, i) => linhaExtra(i)).join('')}</tbody></table>
          <button type="button" class="ckf-mais" data-ckf-mais><i data-lucide="plus"></i>Adicionar linha</button>

          <div class="ckf-faixa ckf-centro">RESULTADO DA AVALIAÇÃO</div>
          <p class="ckf-declara">Declaro serem verdadeiras todas as informações contidas no presente documento, assim como, permaneço ciente que, em 60 (sessenta) dias, devo inspecionar novamente os itens aqui tratados.</p>
          <div class="ckf-linha ckf-forte"><span>Nome por extenso do responsável pelo check-list:</span><input class="ckf-in" data-ckf-resp value="${esc(nomeResp)}" aria-label="Responsável pelo check-list"></div>
          <div class="ckf-linha ckf-forte"><span>Ass. do responsável:</span><em class="ckf-assinado"><i data-lucide="pen-line"></i>assinado no papel</em></div>
          <div class="ckf-linha ckf-forte"><span>Ass. do motorista:</span><em class="ckf-assinado"><i data-lucide="pen-line"></i>assinado no papel</em></div>

          <div class="ckf-faixa ckf-centro">OBSERVAÇÕES GERAIS</div>
          <textarea class="ckf-obs-gerais" data-ckf-obs rows="4" aria-label="Observações gerais"></textarea>
        </form>
        <div class="ckf-rodape">
          <p class="ckf-msg" data-ckf-msg role="status"></p>
          <button type="button" class="ckf-cancelar" data-ckf-fechar>Cancelar</button>
          <button type="button" class="colab-novo epi-novo" data-ckf-salvar><i data-lucide="save"></i>Salvar check-list</button>
        </div>
      </div>`;
    icons();
  }

  // C.A. digitado na folha: consulta a base CAEPI oficial (a mesma da Consulta C.A.)
  // e pinta de vermelho claro a célula quando o certificado está vencido.
  const consultasCA = new Map();
  const consultaCA = (ca) => {
    if (!consultasCA.has(ca)) {
      consultasCA.set(ca, fetch(`/api/caepi?ca=${encodeURIComponent(ca)}`, { headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((d) => { if (!d) consultasCA.delete(ca); return d; }));
    }
    return consultasCA.get(ca);
  };
  const dataBR = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  async function checaCA(input) {
    const td = input?.closest('td');
    if (!td) return;
    const ca = String(input.value || '').replace(/\D+/g, '').slice(0, 8);
    td.classList.remove('is-ca-vencido');
    td.removeAttribute('title');
    if (ca.length < 3) return;
    const d = await consultaCA(ca);
    if (String(input.value || '').replace(/\D+/g, '').slice(0, 8) !== ca) return; // mudou enquanto consultava
    const atual = d?.found ? d.current : null;
    if (!atual) return;
    const validade = String(atual.data_validade || '').slice(0, 10);
    const vencido = /VENC/i.test(String(atual.situacao || '')) || (validade && validade < hojeISO());
    if (!vencido) return;
    td.classList.add('is-ca-vencido');
    td.title = `C.A. ${ca} vencido${validade ? ` em ${dataBR(validade)}` : ''} na base CAEPI`;
  }
  const checaTodosCA = () => janela.querySelectorAll('[data-ckf="ca"]').forEach((i) => { if (i.value.trim()) checaCA(i); });
  const esperaCA = new WeakMap(); // um tempo de espera por campo
  janela.addEventListener('input', (e) => {
    if (!e.target.matches('[data-ckf="ca"]')) return;
    clearTimeout(esperaCA.get(e.target));
    esperaCA.set(e.target, setTimeout(() => checaCA(e.target), 500));
  });

  const msg = (t, erro = false) => { const m = $('[data-ckf-msg]', janela); if (m) { m.textContent = t; m.classList.toggle('is-erro', !!erro); } };
  const achaColab = (nome) => { const v = String(nome || '').trim().toLowerCase(); return colaboradores().find((c) => String(c.nome || '').trim().toLowerCase() === v) || null; };

  function ler() {
    const f = $('[data-ckf-form]', janela);
    const itens = [...f.querySelectorAll('[data-ckf-linha]')].map((tr) => {
      const extra = tr.hasAttribute('data-extra');
      const descricao = extra ? $('[data-ckf="desc"]', tr).value.trim() : tr.dataset.desc;
      const marcado = tr.querySelector('input[type="radio"]:checked');
      return { tr, descricao, extra, condicao: marcado ? marcado.value : '',
        observacao: $('[data-ckf="obs"]', tr).value.trim(), ca: $('[data-ckf="ca"]', tr).value.trim(), quantidade: $('[data-ckf="qtd"]', tr).value.trim() };
    });
    return {
      data: $('[data-ckf-data]', f).value,
      nome: $('[data-ckf-colab]', f).value.trim().replace(/\s+/g, ' '),
      colab: achaColab($('[data-ckf-colab]', f).value),
      bolsaId: $('[data-ckf-bolsa]', f).value,
      resp: $('[data-ckf-resp]', f).value.trim(),
      obs: $('[data-ckf-obs]', f).value.trim(),
      itens
    };
  }

  function conferir(d) {
    janela.querySelectorAll('.is-falta').forEach((x) => x.classList.remove('is-falta'));
    const marca = (el) => { el?.classList.add('is-falta'); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    if (!d.data) { marca($('[data-ckf-data]', janela)); return 'Preencha a data da folha.'; }
    if (d.data > hojeISO()) { marca($('[data-ckf-data]', janela)); return 'A data da folha não pode ser no futuro.'; }
    if (!d.nome) { marca($('[data-ckf-colab]', janela)); return 'Escreva o nome do motorista.'; }
    const falta = d.itens.find((i) => (!i.extra || i.descricao) && !i.condicao);
    if (falta) { marca(falta.tr); return `Marque a condição de: ${falta.descricao}.`; }
    const semNome = d.itens.find((i) => i.extra && !i.descricao && (i.condicao || i.observacao || i.ca || i.quantidade));
    if (semNome) { marca(semNome.tr); return 'Escreva a descrição do outro EPI.'; }
    if (!d.resp) { marca($('[data-ckf-resp]', janela)); return 'Escreva o nome do responsável.'; }
    return '';
  }

  async function salvar() {
    const botao = $('[data-ckf-salvar]', janela);
    const d = ler();
    const problema = conferir(d);
    if (problema) return msg(problema, true);
    botao.disabled = true;
    msg('Salvando…');
    const { error } = await db().rpc('epi_salvar_checklist', { p: {
      ...(editId ? { id: editId } : {}), origem: 'papel', data: d.data, colaborador_id: d.colab?.id || null, motorista_nome: d.nome, bolsa_id: d.bolsaId || null,
      responsavel_nome: d.resp, observacoes: d.obs,
      itens: d.itens.filter((i) => i.descricao).map((i) => ({
        descricao: i.descricao, extra: i.extra, condicao: i.condicao,
        observacao: i.condicao === 'na' ? '' : i.observacao, ca: i.condicao === 'na' ? '' : i.ca, quantidade: i.condicao === 'na' ? '' : i.quantidade
      }))
    } });
    if (error) { botao.disabled = false; return msg('Não foi possível salvar: ' + error.message, true); }
    fechar();
    window.EPI_CHECKLIST_PC?.abrir?.();
  }

  function fechar() { janela.hidden = true; janela.innerHTML = ''; janela.classList.remove('is-leitura'); editId = null; }

  janela.addEventListener('click', (e) => {
    // Lançando: clicar fora não fecha; X e Cancelar perguntam antes de descartar.
    // Só leitura: fecha direto, não há nada a perder.
    const leitura = janela.classList.contains('is-leitura');
    if (e.target.closest('[data-ckf-conf-nao]')) return $('[data-ckf-conf]', janela)?.remove();
    if (e.target.closest('[data-ckf-conf-sim]')) return fechar();
    if (e.target === janela) return leitura ? fechar() : undefined;
    if (e.target.closest('[data-ckf-fechar]')) return leitura ? fechar() : perguntarDescartar();
    if (e.target.closest('[data-ckf-salvar]')) salvar();
    if (e.target.closest('[data-ckf-editar]')) editar();
    if (e.target.closest('[data-ckf-mais]')) {
      const corpo = $('[data-ckf-extras]', janela);
      corpo.insertAdjacentHTML('beforeend', linhaExtra(corpo.children.length));
      corpo.lastElementChild.querySelector('[data-ckf="desc"]').focus();
    }
  });
  janela.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-ckf-bolsa]')) {
      const b = bolsas.find((x) => x.id === t.value);
      const dono = b?.colaborador_id && colaboradores().find((c) => c.id === b.colaborador_id);
      const inp = $('[data-ckf-colab]', janela);
      if (dono && !inp.value.trim()) inp.value = dono.nome;
    }
    if (t.matches('[data-ckf-colab]') && !$('[data-ckf-bolsa]', janela).value) {
      const c = achaColab(t.value);
      const b = c && bolsas.find((x) => x.colaborador_id === c.id);
      if (b) $('[data-ckf-bolsa]', janela).value = b.id;
    }
    // "Não aplicável" apaga e trava os campos da linha.
    if (t.matches('input[type="radio"]')) {
      const tr = t.closest('tr');
      const na = t.value === 'na';
      tr.classList.toggle('is-na', na);
      tr.querySelectorAll('.ckf-in').forEach((i) => { if (i.dataset.ckf !== 'desc') { i.disabled = na; if (na) i.value = ''; } });
    }
    if (t.matches('[data-ckf="ca"]')) { clearTimeout(esperaCA.get(t)); checaCA(t); }
    if (t.matches('input[type="radio"][value="na"]')) t.closest('tr')?.querySelector('.is-ca-vencido')?.classList.remove('is-ca-vencido');
    if (t.closest('.is-falta')) t.closest('.is-falta').classList.remove('is-falta');
    if (t.classList.contains('is-falta')) t.classList.remove('is-falta');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || janela.hidden) return;
    if (janela.classList.contains('is-leitura')) return fechar();
    const conf = $('[data-ckf-conf]', janela);
    if (conf) conf.remove(); else perguntarDescartar();
  });

  function perguntarDescartar() {
    if ($('[data-ckf-conf]', janela)) return;
    janela.insertAdjacentHTML('beforeend', `
      <div class="ckf-conf" data-ckf-conf role="alertdialog" aria-modal="true" aria-labelledby="ckfConfTit">
        <div class="ckf-conf-caixa">
          <h4 id="ckfConfTit">Sair sem salvar?</h4>
          <p>${editId ? 'As alterações desta folha vão ser perdidas.' : 'O que você preencheu nesta folha vai ser perdido.'}</p>
          <div class="ckf-conf-botoes">
            <button type="button" class="ckf-cancelar" data-ckf-conf-nao>${editId ? 'Continuar editando' : 'Continuar preenchendo'}</button>
            <button type="button" class="ckf-conf-sair" data-ckf-conf-sim>Sair sem salvar</button>
          </div>
        </div>
      </div>`);
    $('[data-ckf-conf-nao]', janela)?.focus();
  }

  async function carregarBolsas(manter) {
    const { data } = await db().from('bolsas_epi').select('id,numero,colaborador_id,ativa').order('numero');
    bolsas = (data || []).filter((b) => b.ativa !== false || b.id === manter);
  }

  async function abrir() {
    if (!admin() || !db()) return;
    if (!janela.isConnected) document.body.appendChild(janela);
    await carregarBolsas();
    montar();
    janela.hidden = false;
    $('[data-ckf-data]', janela)?.focus();
  }

  // Check-list do papel já salvo: a mesma folha, preenchida e só para leitura.
  async function ver(c) {
    if (!c || !db()) return;
    if (!janela.isConnected) document.body.appendChild(janela);
    await carregarBolsas(c.bolsa_id);
    editId = null;
    montar();
    const f = $('[data-ckf-form]', janela);
    const num = (v) => v == null || v === '' ? '' : String(v).replace('.', ',');
    $('[data-ckf-data]', f).value = c.data || '';
    $('[data-ckf-colab]', f).value = c.motorista_nome || '';
    $('[data-ckf-bolsa]', f).value = c.bolsa_id || '';
    $('[data-ckf-resp]', f).value = c.responsavel_nome || '';
    $('[data-ckf-obs]', f).value = c.observacoes || '';
    const itens = [...(c.checklists_epi_itens || [])].sort((a, b) => a.ordem - b.ordem);
    const extras = itens.filter((i) => i.extra);
    const corpo = $('[data-ckf-extras]', f);
    while (corpo.children.length < extras.length) corpo.insertAdjacentHTML('beforeend', linhaExtra(corpo.children.length));
    const preenche = (tr, i) => {
      if (!tr || !i) return;
      const r = tr.querySelector(`input[type="radio"][value="${i.condicao}"]`);
      if (r) r.checked = true;
      tr.classList.toggle('is-na', i.condicao === 'na');
      $('[data-ckf="obs"]', tr).value = i.observacao || '';
      $('[data-ckf="ca"]', tr).value = i.ca || '';
      $('[data-ckf="qtd"]', tr).value = num(i.quantidade);
    };
    f.querySelectorAll('[data-ckf-linha]:not([data-extra])').forEach((tr) => preenche(tr, itens.find((i) => !i.extra && i.descricao === tr.dataset.desc)));
    [...corpo.children].forEach((tr, k) => { if (extras[k]) { $('[data-ckf="desc"]', tr).value = extras[k].descricao; preenche(tr, extras[k]); } });
    checaTodosCA();
    // inert trava tudo sem deixar as marcações apagadas como no disabled.
    f.inert = true;
    janela.classList.add('is-leitura');
    janela.dataset.ckfId = c.id;
    $('[data-ckf-mais]', f).hidden = true;
    $('.ckf-barra strong', janela).innerHTML = `<i data-lucide="file-text"></i>Check-list lançado do papel`;
    $('[data-ckf-salvar]', janela).hidden = true;
    const fechar = $('.ckf-rodape [data-ckf-fechar]', janela);
    if (fechar) fechar.textContent = 'Fechar';
    if (admin()) fechar?.insertAdjacentHTML('afterend', '<button type="button" class="colab-novo epi-novo" data-ckf-editar><i data-lucide="pencil"></i>Editar</button>');
    icons();
    janela.hidden = false;
    fechar?.focus();
  }

  // Da leitura para a edição: destrava a folha e o salvar regrava o mesmo check-list.
  function editar() {
    const f = $('[data-ckf-form]', janela);
    editId = janela.dataset.ckfId;
    f.inert = false;
    janela.classList.remove('is-leitura');
    f.querySelectorAll('tr.is-na .ckf-in').forEach((i) => { if (i.dataset.ckf !== 'desc') i.disabled = true; });
    $('[data-ckf-mais]', f).hidden = false;
    $('[data-ckf-editar]', janela)?.remove();
    $('[data-ckf-salvar]', janela).hidden = false;
    $('.ckf-rodape [data-ckf-fechar]', janela).textContent = 'Cancelar';
    $('.ckf-barra strong', janela).innerHTML = `<i data-lucide="file-pen-line"></i>Editar check-list do papel`;
    icons();
    $('[data-ckf-data]', f)?.focus();
  }

  window.EPI_CHECKLIST_FOLHA = { abrir, ver };
})();
