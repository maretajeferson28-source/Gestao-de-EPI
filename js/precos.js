(() => {
  'use strict';
  // Histórico de preços do C.A./C.I. (supabase/precos-historico.sql).
  // O banco atualiza o prontuário quando entra estoque com preço diferente e
  // guarda em cada entrega o preço do dia. Aqui: avisa o que mudou, recarrega
  // os dados e mostra o preço anterior no prontuário.
  if (window.__EPI_PRECOS__) return;
  window.__EPI_PRECOS__ = true;

  const db = () => { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } };
  const lista = () => { try { return Array.isArray(epiVariants) ? epiVariants : []; } catch (_) { return []; } };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dinheiro = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const br = (d) => String(d || '').split('-').reverse().join('/');
  const chave = (c) => { const t = String(c || '').trim(); return /^CI-/i.test(t) ? t.toUpperCase() : t.replace(/\D+/g, '').replace(/^0+/, ''); };
  const codigo = (c) => (/^CI-/i.test(c) ? c : 'C.A. ' + c);
  const numero = (p) => (p === null || p === undefined || p === '' ? null : Number(p));

  let eventos = new Map();
  async function carregar() {
    const { data, error } = await db().from('epi_precos_eventos').select('epi_id,chave,preco,desde,origem,documento,created_at');
    if (error) return console.warn('[Preços]', error.message);
    const m = new Map();
    (data || []).forEach((e) => { const k = e.epi_id + '|' + e.chave; if (!m.has(k)) m.set(k, []); m.get(k).push(e); });
    m.forEach((l) => l.sort((a, b) => String(a.desde || '').localeCompare(String(b.desde || '')) || String(a.created_at).localeCompare(String(b.created_at))));
    eventos = m;
  }

  // Só as trocas: compra repetida no mesmo preço não conta.
  function trocas(v) {
    const out = [];
    (eventos.get(v.epi_id + '|' + chave(v.ca)) || []).forEach((e) => { if (!out.length || Number(out.at(-1).preco) !== Number(e.preco)) out.push(e); });
    return out;
  }
  function linha(v) {
    const t = trocas(v);
    if (t.length < 2 || Number(t.at(-1).preco) !== numero(v.preco)) return '';
    const todos = t.map((e) => `${e.desde ? 'Desde ' + br(e.desde) : 'Antes'}: ${dinheiro(e.preco)}`).join('\n');
    return `<small class="preco-antes" title="${esc(todos)}">Era ${esc(dinheiro(t.at(-2).preco))} até ${esc(br(t.at(-1).desde))}</small>`;
  }

  // Linha do histórico (epi_variantes) em que o preço mudou: de quanto para
  // quanto e de onde veio. Edição à mão grava um evento 'cadastro' na mesma hora.
  const codigoRotulo = (r) => String(r || '').replace(/C\.A\. (CI-)/i, '$1');
  function troca(l) {
    if (l?.tabela !== 'epi_variantes' || l.acao !== 'editou' || numero(l.depois?.preco) == null) return null;
    const v = lista().find((x) => x.id === l.registro), de = numero(l.antes?.preco), para = Number(l.depois.preco);
    const evs = v ? eventos.get(v.epi_id + '|' + chave(v.ca)) || [] : [];
    const mao = evs.some((e) => e.origem === 'cadastro' && e.desde && Math.abs(Date.parse(e.created_at) - Date.parse(l.em)) < 15000);
    const compra = mao ? null : evs.filter((e) => e.origem !== 'cadastro' && Number(e.preco) === para && Date.parse(e.created_at) <= Date.parse(l.em) + 15000).at(-1);
    return {
      epi: v?.epi_id || null, ca: v?.ca || '', nome: codigoRotulo(l.rotulo), auto: !!compra,
      valores: `${de == null ? 'sem preço' : dinheiro(de)} → ${dinheiro(para)}`,
      verbo: de == null ? 'cadastrado' : para > de ? 'subiu' : 'baixou',
      origem: !compra ? '' : compra.origem === 'nota' ? `pela nota ${compra.documento || ''}`.trim() : 'pela entrada sem nota'
    };
  }

  let timer = null;
  function avisar(mudou) {
    let el = document.querySelector('.preco-aviso');
    if (!el) { el = document.createElement('div'); el.className = 'preco-aviso'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = `<strong>Preço atualizado no prontuário</strong>${mudou.map((m) => `<span>${esc(m.nome)} · ${esc(codigo(m.ca))}: ${m.de == null ? 'sem preço' : esc(dinheiro(m.de))} → <b>${esc(dinheiro(m.para))}</b></span>`).join('')}`;
    el.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { el.hidden = true; }, 9000);
  }

  async function conferir() {
    const cli = db(), antes = new Map(lista().map((v) => [v.id, v]));
    if (!cli || !antes.size) return;
    const { data, error } = await cli.from('epi_variantes').select('id,preco');
    if (error) return console.warn('[Preços]', error.message);
    const mudou = (data || []).filter((v) => antes.has(v.id) && numero(v.preco) != null && numero(antes.get(v.id).preco) !== numero(v.preco))
      .map((v) => { const a = antes.get(v.id); return { nome: epiCatalog.find((e) => e.id === a.epi_id)?.nome || 'EPI', ca: a.ca, de: numero(a.preco), para: Number(v.preco) }; });
    if (!mudou.length) return;
    avisar(mudou);
    if (typeof loadAll === 'function') await loadAll(false);
    window.dispatchEvent(new CustomEvent('epi:preco-mudou'));
  }

  window.addEventListener('epi:stock-changed', () => { conferir().catch((e) => console.warn('[Preços]', e)); });
  window.addEventListener('epi:data-loaded', () => { carregar().catch(() => {}); });
  window.EPI_PRECOS = { linha, trocas, troca, conferir, carregar };
  if (lista().length) carregar().catch(() => {});
})();
