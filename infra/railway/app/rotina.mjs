// E-mails automáticos para o administrador (POST /api/rotina), chamados pelo
// serviço avisos-cron do Railway às 7h (horário de Brasília):
//   todo dia      -> estoque baixo (só se houver item zerado ou no mínimo)
//   segunda-feira -> C.A. vencendo (só se houver) e resumo da semana
//   base CAEPI parada -> avisa no 1º, no 3º e a cada 7 dias sem atualizar
// Corpo opcional { forcar: ['estoque','cas','resumo'] } manda mesmo fora do dia
// ou sem itens (usado no teste). Só aceita a chave de serviço no Authorization.
// O aviso de Estoque segue a configuração da tela Administração > Avisos por
// e-mail (tabela avisos_config): dias, destinatários, conteúdo, cor e textos.
// Cada envio fica em avisos_envios. POST /api/avisos-previa (admin logado)
// devolve o e-mail montado com a configuração em edição, ou manda um teste.
import { timingSafeEqual } from 'node:crypto';
import { enviarEmail, avisosLigados } from './avisos.mjs';

const { SUPABASE_URL, SUPABASE_ANON_KEY, SERVICE_ROLE_KEY, AVISO_ADMIN_EMAIL, APP_URL = 'https://app-production-184a.up.railway.app' } = process.env;
const svc = () => ({ apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY });

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => new Intl.NumberFormat('pt-BR').format(Number(n) || 0);
const dataBR = (iso) => { const [y, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${y}` : ''; };

function chaveOk(req) {
  const a = Buffer.from(String(req.headers.authorization || ''));
  const b = Buffer.from('Bearer ' + (SERVICE_ROLE_KEY || ''));
  return SERVICE_ROLE_KEY && a.length === b.length && timingSafeEqual(a, b);
}

function hojeBrasilia() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { iso: `${p.year}-${p.month}-${p.day}`, segunda: p.weekday === 'Mon', dia };
}

// Moldura dos e-mails: cabeçalho escuro com o logo, cartão branco e rodapé.
// Tudo em tabela com estilo inline, que é o que Gmail e Outlook respeitam.
const LARANJA = '#f97316';
// cabecalho: 'escuro' | 'claro' | 'cor'; cantos: 'redondo' | 'reto'.
function moldura({ etiqueta, titulo, intro, conteudo = '', botao = 'Abrir o Gestão de EPI', rodape = '', resumo = '', cor = LARANJA, cabecalho = 'escuro', cantos = 'redondo' }) {
  const hoje = dataBR(hojeBrasilia().iso);
  const raio = cantos === 'reto' ? 0 : 16, raioBtn = cantos === 'reto' ? 0 : 10;
  const cab = cabecalho === 'claro' ? { fundo: '#ffffff', texto: '#111827', epi: cor, sub: '#6b7280', linha: 'border-bottom:1px solid #eceef1;' }
    : cabecalho === 'cor' ? { fundo: cor, texto: '#ffffff', epi: '#ffffff', sub: 'rgba(255,255,255,.78)', linha: '' }
    : { fundo: '#141414', texto: '#ffffff', epi: LARANJA, sub: '#9ca3af', linha: '' };
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(titulo)}</title></head>
<body style="margin:0;padding:0;background:#eef0f3">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(resumo || intro.replace(/<[^>]+>/g, ''))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f3"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:${raio}px;overflow:hidden;border:1px solid #e3e6ea;font-family:Roboto,Arial,Helvetica,sans-serif;color:#1f2937">
  <tr><td style="background:${cab.fundo};${cab.linha}padding:18px 28px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td width="44" style="vertical-align:middle"><img src="${esc(APP_URL)}/assets/app-brand/favicon-192.png" width="38" height="38" alt="" style="display:block;border:0"></td>
      <td style="vertical-align:middle;padding-left:10px">
        <div style="font-size:17px;font-weight:900;letter-spacing:.02em;color:${cab.texto}">GESTÃO DE <span style="color:${cab.epi}">EPI</span></div>
        <div style="font-size:10px;letter-spacing:.18em;color:${cab.sub};margin-top:2px">CONTROLE OPERACIONAL</div>
      </td>
      <td align="right" style="vertical-align:middle;font-size:12px;color:${cab.sub}">${esc(hoje)}</td>
    </tr></table>
  </td></tr>
  ${cabecalho === 'cor' ? '' : `<tr><td style="height:4px;line-height:4px;font-size:0;background:${cor}">&nbsp;</td></tr>`}
  <tr><td style="padding:28px 28px 8px">
    <div style="font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${cor}">${esc(etiqueta)}</div>
    <h1 style="margin:6px 0 10px;font-size:22px;line-height:1.3;color:#111827">${titulo}</h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#4b5563">${intro}</p>
    ${conteudo}
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 20px"><tr><td style="border-radius:${raioBtn}px;background:${cor}">
      <a href="${esc(APP_URL)}" style="display:inline-block;padding:13px 24px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:${raioBtn}px">${esc(botao)} &rarr;</a>
    </td></tr></table>
  </td></tr>
  <tr><td style="background:#f8f9fb;border-top:1px solid #eceef1;padding:16px 28px;font-size:12px;line-height:1.6;color:#6b7280">
    ${rodape ? `${rodape}<br>` : ''}<span style="color:#9ca3af">E-mail automático do Gestão de EPI, enviado ao administrador.</span>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

// Quadros de números lado a lado (no celular continuam numa linha só).
function quadros(lista, raio = 12) {
  const largura = Math.floor(100 / lista.length);
  const tds = lista.map(([valor, rotulo, cor = '#111827']) => `<td width="${largura}%" style="padding:4px"><div style="background:#f8f9fb;border:1px solid #eceef1;border-radius:${raio}px;padding:14px 8px;text-align:center">
    <div style="font-size:26px;font-weight:900;line-height:1;color:${cor}">${valor}</div>
    <div style="margin-top:6px;font-size:11px;line-height:1.3;color:#6b7280">${esc(rotulo)}</div></div></td>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;table-layout:fixed"><tr>${tds}</tr></table>`;
}

function tabela(cabecalho, linhas, pad = 12) {
  const th = cabecalho.map((c, i) => `<th style="text-align:${i ? 'right' : 'left'};padding:0 0 8px;border-bottom:1px solid #e5e7eb;font-size:11px;font-weight:700;letter-spacing:.08em;color:#9ca3af;text-transform:uppercase">${esc(c)}</th>`).join('');
  const tr = linhas.map((l) => `<tr>${l.map((c, i) => `<td style="text-align:${i ? 'right' : 'left'};padding:${pad}px 0 ${pad}px ${i ? '10px' : '0'};border-bottom:1px solid #f1f2f4;font-size:14px;vertical-align:middle">${c}</td>`).join('')}</tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:8px 0 4px">${th ? `<tr>${th}</tr>` : ''}${tr}</table>`;
}

const titulo2 = (t) => `<div style="margin:22px 0 4px;font-size:13px;font-weight:700;color:#111827">${t}</div>`;
const CORES = { vermelho: ['#b91c1c', '#fee2e2'], amarelo: ['#b45309', '#fef3c7'], verde: ['#047857', '#d1fae5'] };
const selo = (texto, tom) => { const [cor, fundo] = CORES[tom]; return `<span style="display:inline-block;white-space:nowrap;padding:3px 10px;border-radius:999px;background:${fundo};color:${cor};font-size:11px;font-weight:700">${esc(texto)}</span>`; };

// ---- Configuração dos avisos (tabela avisos_config) ----
// Padrão = o e-mail como era antes da tela; campo faltando cai no padrão.
export const PADRAO = {
  estoque: {
    ativo: true, dias: [0, 1, 2, 3, 4, 5, 6], destinatarios: [], so_com_itens: true,
    filtro: 'baixo', quadros: true, coluna_minimo: true, selo: true,
    cor: LARANJA, cabecalho: 'escuro', cantos: 'redondo', espaco: 'espacado', etiqueta: 'Estoque',
    assunto: 'Estoque baixo: {qtd} {epis} para repor',
    titulo: '{qtd} {epis} precisando de reposição',
    intro: 'Confira a lista e faça o pedido antes que falte na hora da entrega.',
    botao: 'Abrir o Estoque',
    rodape: '**Zerado**: estoque acabou. **Baixo**: chegou no mínimo definido ou abaixo dele. O mínimo de cada EPI se define no Estoque, clicando no cartão do item.'
  },
  cas: {
    ativo: true, dias: [1], destinatarios: [], so_com_itens: true,
    antecedencia: 30, vencidos: true, quadros: true, fornecedor: true, selo: true,
    cor: LARANJA, cabecalho: 'escuro', cantos: 'redondo', espaco: 'espacado', etiqueta: 'Certificados de Aprovação',
    assunto: 'C.A. vencendo: {qtd} para conferir',
    titulo: '{qtd} C.A. {precisam} de atenção',
    intro: 'EPI com C.A. vencido não pode ser entregue. Veja quais vencem nos próximos {dias} dias.',
    botao: 'Abrir os EPIs',
    rodape: 'Para trocar, cadastre o C.A. novo no prontuário do EPI (EPIs / Itens) e desative o antigo no Estoque.'
  },
  resumo: {
    ativo: true, dias: [1], destinatarios: [], so_com_itens: false,
    quadros: true, mais_entregues: true, top: 5, sem_termo: true,
    cor: LARANJA, cabecalho: 'escuro', cantos: 'redondo', etiqueta: 'Resumo da semana',
    assunto: 'Resumo da semana: {entregas} {palavra_entrega} ({periodo})',
    titulo: 'Semana de {periodo}',
    intro: 'Como foram as entregas e o estoque nos últimos 7 dias.',
    botao: 'Abrir o Gestão de EPI',
    rodape: 'Itens que entraram somam as notas fiscais lançadas e as entradas sem nota da semana.'
  }
};
const OPCOES = { top: [3, 5], antecedencia: [7, 15, 30], filtro: ['baixo', 'zerados'], cabecalho: ['escuro', 'claro', 'cor'], cantos: ['redondo', 'reto'], espaco: ['espacado', 'compacto'] };
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
// Aceita só o que cada campo pode ter; o resto vira o padrão.
export function limpar(tipo, cfg) {
  const p = PADRAO[tipo], c = cfg && typeof cfg === 'object' ? cfg : {}, o = {};
  for (const [k, v] of Object.entries(p)) {
    const x = c[k];
    if (typeof v === 'boolean') o[k] = typeof x === 'boolean' ? x : v;
    else if (k === 'dias') o[k] = Array.isArray(x) ? [...new Set(x.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : v;
    else if (k === 'destinatarios') o[k] = Array.isArray(x) ? [...new Set(x.map((e) => String(e).trim().toLowerCase()).filter((e) => EMAIL.test(e) && e.length <= 120))].slice(0, 10) : v;
    else if (k === 'cor') o[k] = /^#[0-9a-f]{6}$/i.test(String(x || '')) ? String(x).toLowerCase() : v;
    else if (OPCOES[k]) { const val = typeof v === 'number' ? Number(x) : x; o[k] = OPCOES[k].includes(val) ? val : v; }
    else o[k] = typeof x === 'string' && x.trim() ? x.trim().slice(0, ['intro', 'rodape'].includes(k) ? 600 : 160) : v;
  }
  return o;
}
// Texto livre da tela: escapa, troca as variáveis, **negrito** e quebra de linha.
function texto(t, vars) {
  return esc(t).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? esc(vars[k]) : m))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
}
const simples = (t, vars) => String(t).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)).replace(/\*\*(.+?)\*\*/g, '$1');

export async function carregarConfig() {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/avisos_config?select=tipo,config`, { headers: svc() });
    if (!r.ok) return {};
    return Object.fromEntries((await r.json()).map((l) => [l.tipo, l.config]));
  } catch { return {}; }
}
async function registrar(tipo, para, assunto, extra = {}) {
  if (process.env.AVISOS_SIMULAR === '1') return;
  await fetch(`${SUPABASE_URL}/rest/v1/avisos_envios`, {
    method: 'POST', headers: { ...svc(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ tipo, para, assunto, ...extra })
  }).catch((e) => console.error('[ROTINA] registro', e.message));
}

function emailEstoque(todos, cfgBruta) {
  const cfg = limpar('estoque', cfgBruta);
  const itens = cfg.filtro === 'zerados' ? todos.filter((i) => i.situacao === 'critico') : todos;
  const criticos = itens.filter((i) => i.situacao === 'critico').length;
  const baixos = itens.length - criticos;
  const vars = { qtd: num(itens.length), epis: itens.length === 1 ? 'EPI' : 'EPIs', zerados: num(criticos), baixos: num(baixos), data: dataBR(hojeBrasilia().iso) };
  const linhas = itens.map((i) => [
    `<strong style="color:#111827">${esc(i.nome)}</strong>`,
    `<strong style="font-size:16px;color:${i.situacao === 'critico' ? '#b91c1c' : '#b45309'}">${num(i.saldo)}</strong>`,
    ...(cfg.coluna_minimo ? [`<span style="color:#6b7280">${i.minimo == null ? '—' : num(i.minimo)}</span>`] : []),
    ...(cfg.selo ? [i.situacao === 'critico' ? selo('Zerado', 'vermelho') : selo('Baixo', 'amarelo')] : [])
  ]);
  const cab = ['EPI', 'Em estoque', ...(cfg.coluna_minimo ? ['Mínimo'] : []), ...(cfg.selo ? [''] : [])];
  const nums = cfg.filtro === 'zerados' ? [[num(criticos), 'zerados', '#b91c1c']] : [[num(criticos), 'zerados', '#b91c1c'], [num(baixos), 'no mínimo ou abaixo', '#b45309']];
  const intro = itens.length ? texto(cfg.intro, vars) : (cfg.filtro === 'zerados' ? 'Nenhum EPI está zerado.' : 'Nenhum EPI está zerado ou abaixo do mínimo.');
  return {
    cfg, itens: itens.length, previa: intro.replace(/<br>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
    assunto: itens.length ? simples(cfg.assunto, vars) : 'Estoque: nada para repor hoje',
    html: moldura({
      cor: cfg.cor, cabecalho: cfg.cabecalho, cantos: cfg.cantos, etiqueta: cfg.etiqueta, botao: cfg.botao,
      titulo: itens.length ? texto(cfg.titulo, vars) : 'Nada para repor hoje',
      intro,
      resumo: itens.length ? simples(cfg.assunto, vars) : '',
      conteudo: itens.length ? (cfg.quadros ? quadros(nums, cfg.cantos === 'reto' ? 0 : 12) : '') + tabela(cab, linhas, cfg.espaco === 'compacto' ? 6 : 12) : '',
      rodape: texto(cfg.rodape, vars)
    })
  };
}

function emailCas(todos, cfgBruta) {
  const cfg = limpar('cas', cfgBruta), ant = cfg.antecedencia;
  const cas = todos.filter((c) => c.dias <= ant && (cfg.vencidos || c.dias >= 0));
  const vencidos = cas.filter((c) => c.dias < 0).length;
  const vars = { qtd: num(cas.length), vencidos: num(vencidos), vencendo: num(cas.length - vencidos), dias: num(ant), data: dataBR(hojeBrasilia().iso), precisam: cas.length === 1 ? 'precisa' : 'precisam' };
  const linhas = cas.map((c) => [
    `<strong style="color:#111827">${esc(c.epi)}</strong><div style="margin-top:2px;font-size:12px;color:#6b7280">C.A. ${esc(c.ca)}${cfg.fornecedor && c.fornecedor ? ' · ' + esc(c.fornecedor) : ''}</div>`,
    `<span style="color:#374151">${dataBR(c.validade)}</span>`,
    ...(cfg.selo ? [c.dias < 0 ? selo(`Vencido há ${-c.dias} dia${c.dias === -1 ? '' : 's'}`, 'vermelho')
      : c.dias === 0 ? selo('Vence hoje', 'vermelho') : selo(`Vence em ${c.dias} dia${c.dias === 1 ? '' : 's'}`, 'amarelo')] : [])
  ]);
  const nums = cfg.vencidos ? [[num(vencidos), 'já vencidos', '#b91c1c'], [num(cas.length - vencidos), `vencem em ${ant} dias`, '#b45309']] : [[num(cas.length), `vencem em ${ant} dias`, '#b45309']];
  const intro = cas.length ? texto(cfg.intro, vars) : `Nenhum C.A. ativo ${cfg.vencidos ? 'vencido ou vencendo' : 'vence'} nos próximos ${ant} dias.`;
  return {
    cfg, itens: cas.length, previa: intro.replace(/<br>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
    assunto: cas.length ? simples(cfg.assunto, vars) : 'C.A.: nenhum vencendo',
    html: moldura({
      cor: cfg.cor, cabecalho: cfg.cabecalho, cantos: cfg.cantos, etiqueta: cfg.etiqueta, botao: cfg.botao,
      titulo: cas.length ? texto(cfg.titulo, vars) : 'Nenhum C.A. vencendo', intro,
      resumo: cas.length ? simples(cfg.assunto, vars) : '',
      conteudo: cas.length ? (cfg.quadros ? quadros(nums, cfg.cantos === 'reto' ? 0 : 12) : '') + tabela(['EPI / C.A.', 'Validade', ...(cfg.selo ? [''] : [])], linhas, cfg.espaco === 'compacto' ? 6 : 12) : '',
      rodape: texto(cfg.rodape, vars)
    })
  };
}

function emailResumo(r, cfgBruta) {
  const cfg = limpar('resumo', cfgBruta), cor = cfg.cor;
  const periodo = `${dataBR(r.inicio)} a ${dataBR(r.fim)}`;
  const entradas = Number(r.entradas_manuais) + Number(r.entradas_notas);
  const ent = Number(r.entregas) || 0;
  const vars = { entregas: num(ent), palavra_entrega: ent === 1 ? 'entrega' : 'entregas', itens: num(r.itens_entregues), colaboradores: num(r.colaboradores_atendidos), entradas: num(entradas), periodo, inicio: dataBR(r.inicio), fim: dataBR(r.fim), data: dataBR(hojeBrasilia().iso) };
  const raio = cfg.cantos === 'reto' ? 0 : 12;
  const numeros = cfg.quadros ? quadros([[num(r.entregas), 'entregas'], [num(r.itens_entregues), 'itens entregues'], [num(r.colaboradores_atendidos), 'colaboradores'], [num(entradas), 'itens que entraram']], raio) : '';
  const mais = (r.mais_entregues || []).slice(0, cfg.top);
  const maior = Math.max(1, ...mais.map((x) => Number(x.qtd) || 0));
  const barra = (q) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:#f1f2f4;border-radius:999px;height:6px;line-height:6px;font-size:0"><div style="width:${Math.max(4, Math.round((Number(q) || 0) / maior * 100))}%;background:${cor};border-radius:999px;height:6px;line-height:6px;font-size:0">&nbsp;</div></td></tr></table>`;
  const top = !cfg.mais_entregues ? '' : mais.length
    ? titulo2('Mais entregues') + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${mais.map((x) => `<tr>
        <td style="padding:8px 0 2px;font-size:14px;color:#111827">${esc(x.nome)}</td>
        <td align="right" style="padding:8px 0 2px;font-size:14px;font-weight:700;color:#111827">${num(x.qtd)}</td></tr>
        <tr><td colspan="2" style="padding:0 0 6px">${barra(x.qtd)}</td></tr>`).join('')}</table>`
    : `<p style="margin:16px 0 0;font-size:14px;color:#6b7280">Nenhuma entrega na semana.</p>`;
  const sem = r.sem_termo || [];
  const termo = !cfg.sem_termo ? '' : sem.length
    ? `<div style="margin:22px 0 0;padding:14px 16px;border-radius:${raio}px;background:#fff7ed;border:1px solid #fed7aa">
        <div style="font-size:13px;font-weight:700;color:#9a3412">${num(sem.length)} colaborador${sem.length === 1 ? '' : 'es'} ativo${sem.length === 1 ? '' : 's'} sem termo assinado</div>
        <div style="margin-top:4px;font-size:13px;line-height:1.6;color:#7c2d12">${sem.slice(0, 10).map(esc).join(', ')}${sem.length > 10 ? ` e mais ${num(sem.length - 10)}.` : '.'}</div>
        <div style="margin-top:6px;font-size:12px;color:#9a3412">Sem o termo, o app não deixa entregar EPI para eles.</div></div>`
    : `<div style="margin:22px 0 0;font-size:14px">${selo('Tudo certo', 'verde')} <span style="color:#374151">Todos os colaboradores ativos têm termo assinado.</span></div>`;
  const intro = texto(cfg.intro, vars);
  return {
    cfg, itens: ent, previa: intro.replace(/<br>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
    assunto: simples(cfg.assunto, vars),
    html: moldura({
      cor, cabecalho: cfg.cabecalho, cantos: cfg.cantos, etiqueta: cfg.etiqueta, botao: cfg.botao,
      titulo: texto(cfg.titulo, vars), intro,
      resumo: `${num(r.entregas)} entregas, ${num(r.itens_entregues)} itens entregues na semana.`,
      conteudo: numeros + top + termo,
      rodape: texto(cfg.rodape, vars)
    })
  };
}

function exemploResumo() {
  const ini = new Date(hojeBrasilia().iso + 'T12:00:00Z'); ini.setUTCDate(ini.getUTCDate() - 7);
  const fim = new Date(hojeBrasilia().iso + 'T12:00:00Z'); fim.setUTCDate(fim.getUTCDate() - 1);
  return {
    inicio: ini.toISOString().slice(0, 10), fim: fim.toISOString().slice(0, 10),
    entregas: 12, itens_entregues: 31, colaboradores_atendidos: 9, entradas_manuais: 10, entradas_notas: 40,
    mais_entregues: [{ nome: 'Luva de Segurança (exemplo)', qtd: 14 }, { nome: 'Protetor Auricular (exemplo)', qtd: 9 }, { nome: 'Óculos de Segurança (exemplo)', qtd: 5 }, { nome: 'Máscara PFF2 (exemplo)', qtd: 2 }, { nome: 'Botina (exemplo)', qtd: 1 }],
    sem_termo: ['Colaborador A (exemplo)', 'Colaborador B (exemplo)']
  };
}
function exemploCas() {
  const em = (n) => { const d = new Date(hojeBrasilia().iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  return [
    { epi: 'Luva de Segurança (exemplo)', ca: '12345', fornecedor: 'Fornecedor A', validade: em(-4), dias: -4 },
    { epi: 'Óculos de Segurança (exemplo)', ca: '23456', fornecedor: 'Fornecedor B', validade: em(5), dias: 5 },
    { epi: 'Protetor Auricular (exemplo)', ca: '34567', fornecedor: 'Fornecedor C', validade: em(21), dias: 21 }
  ];
}
const EXEMPLO_ESTOQUE = [
  { nome: 'Luva de Segurança (exemplo)', saldo: 0, minimo: 10, situacao: 'critico' },
  { nome: 'Protetor Auricular (exemplo)', saldo: 3, minimo: 10, situacao: 'baixo' },
  { nome: 'Óculos de Segurança (exemplo)', saldo: 5, minimo: 5, situacao: 'baixo' }
];
async function relatorio(iso) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/epi_relatorio_avisos`, {
    method: 'POST', headers: { ...svc(), 'Content-Type': 'application/json' }, body: JSON.stringify({ p_hoje: iso })
  });
  if (!r.ok) throw new Error('banco ' + r.status);
  return r.json();
}

// Prévia da tela de Avisos: { tipo, config, teste }. Só administrador logado.
// Sem "teste" devolve { assunto, html, itens }; com "teste" manda para quem chamou.
export async function handlePrevia(req, res, send) {
  const json = (status, obj) => send(res, status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, JSON.stringify(obj));
  if (!SERVICE_ROLE_KEY) return json(503, { erro: 'prévia indisponível neste servidor' });
  let body = '';
  for await (const parte of req) { body += parte; if (body.length > 20000) return json(413, { erro: 'grande demais' }); }
  let dados;
  try { dados = JSON.parse(body || '{}'); } catch { return json(400, { erro: 'JSON inválido' }); }
  const auth = String(req.headers.authorization || '');
  if (!/^Bearer \S+$/.test(auth)) return json(401, { erro: 'login obrigatório' });
  try {
    const adm = await fetch(`${SUPABASE_URL}/rest/v1/rpc/epi_admin_is_admin`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}'
    });
    if (!adm.ok || (await adm.json()) !== true) return json(403, { erro: 'só administrador' });
    const tipos = { estoque: [emailEstoque, (r) => r.estoque, () => EXEMPLO_ESTOQUE], cas: [emailCas, (r) => r.cas, exemploCas], resumo: [emailResumo, (r) => r.resumo, exemploResumo] };
    const tp = tipos[dados.tipo];
    if (!tp) return json(400, { erro: 'tipo inválido' });
    const d = await relatorio(hojeBrasilia().iso);
    let email = tp[0](tp[1](d), dados.config), exemplo = false;
    // Dia sem nada na lista: a prévia (e o teste) usam uma lista de exemplo,
    // para dar para ver a tabela e os textos.
    if (!email.itens) { email = tp[0](tp[2](), dados.config); exemplo = true; }
    if (!dados.teste) return json(200, { assunto: email.assunto, html: email.html, previa: email.previa, itens: email.itens, exemplo, config: email.cfg });
    if (!avisosLigados) return json(503, { erro: 'envio de e-mail desligado no servidor' });
    const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: auth } });
    const para = u.ok ? String((await u.json())?.email || '').toLowerCase() : '';
    if (!para) return json(401, { erro: 'login obrigatório' });
    await enviarEmail(para, '[Teste] ' + email.assunto, email.html);
    await registrar(dados.tipo, [para], '[Teste] ' + email.assunto, { teste: true });
    return json(200, { enviado: true, para });
  } catch (e) {
    console.error('[PREVIA]', e.message);
    return json(500, { erro: 'não foi possível montar o e-mail' });
  }
}

// ---- Base CAEPI parada ----
// O serviço caepi-sync atualiza a base de madrugada e anota em caepi_sync_log.
// Sem registro nenhum (automação ainda não ligada), não avisa.
export function caepiParada(log, agora = Date.now()) {
  if (!log.length) return null;
  const bom = log.find((l) => l.resultado !== 'falhou');
  const desde = Date.parse((bom || log.at(-1)).em);
  const dias = Math.floor((agora - desde) / 864e5);
  if (!(dias === 1 || dias === 3 || (dias > 0 && dias % 7 === 0))) return null;
  return { dias, ultima: bom ? bom.em : null, motivo: log[0].resultado === 'falhou' ? log[0].mensagem || '' : 'A atualização da madrugada não rodou.' };
}

function emailCaepi(p) {
  const quando = p.ultima ? new Date(p.ultima).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'antes da automação';
  const dias = `${num(p.dias)} dia${p.dias === 1 ? '' : 's'}`;
  return {
    assunto: `Base CAEPI sem atualizar há ${dias}`,
    html: moldura({
      etiqueta: 'Base CAEPI', titulo: `A base de C.A. não atualiza há ${dias}`,
      intro: `O app continua funcionando com a última cópia boa, de <strong>${esc(quando)}</strong>. Amanhã de madrugada ele tenta de novo sozinho.`,
      resumo: `Última cópia boa: ${quando}.`,
      conteudo: `<div style="padding:14px 16px;border-radius:12px;background:#fff7ed;border:1px solid #fed7aa;font-size:13px;line-height:1.6;color:#7c2d12"><strong>Motivo:</strong> ${esc(p.motivo)}</div>`,
      rodape: 'Se for só o site do Ministério fora do ar, não precisa fazer nada. Se continuar por vários dias, a automação precisa ser vista.'
    })
  };
}

async function logCaepi() {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/caepi_sync_log?select=em,resultado,mensagem&order=em.desc&limit=60`, { headers: svc() });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}

export async function handleRotina(req, res, send) {
  const json = (status, obj) => send(res, status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, JSON.stringify(obj));
  if (!chaveOk(req)) return json(401, { erro: 'chave inválida' });
  if (!avisosLigados) return json(200, { resultado: 'desligado' });
  let body = '';
  for await (const parte of req) { body += parte; if (body.length > 2000) return json(413, { erro: 'grande demais' }); }
  let forcar = [];
  try { forcar = JSON.parse(body || '{}').forcar || []; } catch { return json(400, { erro: 'JSON inválido' }); }
  try {
    const hoje = hojeBrasilia();
    const d = await relatorio(hoje.iso);
    const config = await carregarConfig();
    const enviados = [];
    const manda = async (nome, email, para = [AVISO_ADMIN_EMAIL]) => {
      try {
        for (const p of para) await enviarEmail(p, email.assunto, email.html);
        await registrar(nome, para, email.assunto);
      } catch (e) {
        await registrar(nome, para, email.assunto, { ok: false, erro: String(e.message || e).slice(0, 300) });
        throw e;
      }
      enviados.push(nome);
    };
    const est = emailEstoque(d.estoque, config.estoque);
    const diaEst = est.cfg.ativo && est.cfg.dias.includes(hoje.dia) && (est.itens || !est.cfg.so_com_itens);
    if (diaEst || forcar.includes('estoque')) await manda('estoque', est, est.cfg.destinatarios.length ? est.cfg.destinatarios : [AVISO_ADMIN_EMAIL]);
    const cas = emailCas(d.cas, config.cas);
    const diaCas = cas.cfg.ativo && cas.cfg.dias.includes(hoje.dia) && (cas.itens || !cas.cfg.so_com_itens);
    if (diaCas || forcar.includes('cas')) await manda('cas', cas, cas.cfg.destinatarios.length ? cas.cfg.destinatarios : [AVISO_ADMIN_EMAIL]);
    const res = emailResumo(d.resumo, config.resumo);
    const diaRes = res.cfg.ativo && res.cfg.dias.includes(hoje.dia) && (res.itens || !res.cfg.so_com_itens);
    if (diaRes || forcar.includes('resumo')) await manda('resumo', res, res.cfg.destinatarios.length ? res.cfg.destinatarios : [AVISO_ADMIN_EMAIL]);
    const parada = caepiParada(await logCaepi());
    if (parada) await manda('caepi', emailCaepi(parada));
    console.log(`[ROTINA] ${hoje.iso}: ${enviados.join(', ') || 'nada a enviar'}`);
    return json(200, { hoje: hoje.iso, enviados });
  } catch (e) {
    console.error('[ROTINA]', e.message);
    return json(500, { erro: 'falha na rotina' });
  }
}
