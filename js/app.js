
const cfg = window.EPI_CONFIG || {};
// Onde a sessão fica guardada. "Manter conectado" (o padrão): no aparelho, sem
// prazo, até a pessoa tocar em sair. Desmarcado: só até fechar o app.
const MANTER_KEY='epi-manter-conectado';
function manterConectado(){try{return localStorage.getItem(MANTER_KEY)!=='0'}catch(_){return true}}
function definirManter(sim){try{localStorage.setItem(MANTER_KEY,sim?'1':'0')}catch(_){}}
const guardaSessao={
  getItem:k=>{try{return sessionStorage.getItem(k)??localStorage.getItem(k)}catch(_){return null}},
  setItem:(k,v)=>{try{
    const [fica,sai]=manterConectado()?[localStorage,sessionStorage]:[sessionStorage,localStorage];
    fica.setItem(k,v); sai.removeItem(k);
  }catch(_){}},
  removeItem:k=>{try{sessionStorage.removeItem(k);localStorage.removeItem(k)}catch(_){}}
};
const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: guardaSessao }
});
// Gráficos na mesma fonte do resto do app (o Chart.js usa Helvetica por padrão).
if (window.Chart?.defaults?.font) window.Chart.defaults.font.family = 'Roboto, "Segoe UI", Arial, sans-serif';

let movements = [];
let collaborators = [];
let epiCatalog = [];
let epiVariants = [];
let selectedEpi = null;
let selectedVariantId = null;
let editingVariantId = null;
let pendingVariantImageFile = null;
let pendingVariantImagePreviewUrl = '';
let removeVariantImageOnSave = false;
let editingMovementId = null;
let editingCatalogEpiId = null;
let charts = {};
let realtimeChannel = null;
let reloadTimer = null;
let currentIsAdmin = false;
// Permissões do perfil (Administração → Perfis). Administrador pode tudo.
// Sem perfil, a pessoa fica como sempre foi: Dashboard, Movimentações e Consulta C.A.
let currentPerms = new Set();
const PERMS_SEM_PERFIL = ['dashboard.consultar','movimentacoes.consultar','caepi.consultar'];
function pode(...ks){ return currentIsAdmin===true || ks.some(k=>currentPerms.has(k)); }
window.epiPode = pode;
// Botão de ação sem permissão: aparece, mas apagado e sem clique.
function trava(ok){ return ok ? '' : ' disabled aria-disabled="true" data-sem-perm'; }
window.epiTrava = trava;
// Tela do menu → permissão para ver. null = só administrador.
const PAGINA_PERM = {dashboard:'dashboard.consultar',movimentacoes:'movimentacoes.consultar',caepi:'caepi.consultar',
  nova:'entregar.consultar',fila:'entregar.consultar',programar:'programar.consultar',pendencias:'pendencias.consultar',
  colaboradores:'colaboradores.consultar',epis:'epis.consultar',ciepi:'ciepi.consultar',autorizacoes:null,dados:null,checklist:'checklist.consultar'};
function podePagina(p){ if(currentIsAdmin===true || !(p in PAGINA_PERM)) return true; return !!PAGINA_PERM[p] && pode(PAGINA_PERM[p]); }
function aplicarPermissoes(){
  document.querySelectorAll('.nav button[data-page]').forEach(b=>{ if(b.dataset.page in PAGINA_PERM) b.hidden=!podePagina(b.dataset.page); });
  const novo=document.getElementById('movNovo'); if(novo) novo.hidden=!pode('movimentacoes.lancar');
  const xls=document.getElementById('exportCsv'); if(xls) xls.hidden=!pode('movimentacoes.exportar');
  const ci=document.getElementById('ciepiNew'); if(ci) ci.hidden=!pode('ciepi.cadastrar');
  document.body.classList.toggle('sem-notas-importar',!pode('notas.importar'));
  const atual=document.querySelector('.page.active')?.dataset?.pageContent;
  if(atual && !podePagina(atual)){
    const primeira=[...document.querySelectorAll('.nav button[data-page]')].find(b=>!b.hidden && b.dataset.page in PAGINA_PERM);
    if(primeira) nav(primeira.dataset.page);
  }
  window.dispatchEvent(new CustomEvent('epi:permissoes'));
}
let authorizedUsers = [];
let authorizationWatchTimer = null;
let authorizationCheckBusy = false;
let waitingSession = null;

const $ = (id) => document.getElementById(id);
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function fmt(n){return new Intl.NumberFormat('pt-BR').format(n||0)}
function parseBR(s){if(!s)return null;const [d,m,y]=s.split('/').map(Number);return new Date(Date.UTC(y,m-1,d))}
function isoToBR(s){if(!s)return'';const [y,m,d]=s.split('-');return `${d}/${m}/${y}`}
function brToISO(s){if(!s)return'';const [d,m,y]=s.split('/');return `${y}-${m}-${d}`}
function normalize(s){return String(s||'').trim().toLocaleLowerCase('pt-BR')}
function todayLocal(){const d=new Date();const p=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`}

function authRedirectUrl(){
  return `${window.location.origin}${window.location.pathname}`;
}

function refreshIcons(){
  if(window.lucide && typeof window.lucide.createIcons==='function'){
    window.lucide.createIcons({attrs:{'aria-hidden':'true'}});
  }
}
function setStatus(text, ok=true){
  $('statusText').textContent = text;
  const dot = document.querySelector('.status .dot');
  if(dot) dot.style.background = ok ? 'var(--green)' : 'var(--red)';
}
function setBusy(busy){
  $('epiApp').classList.toggle('loading-overlay', !!busy);
}

function unique(vals){return [...new Set(vals.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'))}
function fillSelect(id,values,label='Todos'){
  const el=$(id), old=el.value;
  el.innerHTML=`<option value="">${label}</option>`+values.map(v=>`<option>${esc(v)}</option>`).join('');
  if([...el.options].some(o=>o.value===old))el.value=old;
}
function rebuildLists(){
  const filterColabs=unique([...collaborators.filter(x=>x.ativo!==false).map(x=>x.nome),...movements.map(x=>x.colaborador)]);
  const entryColabs=unique([...collaborators.filter(x=>x.ativo!==false).map(x=>x.nome),'Bolsa Reserva']);
  const epis=unique([...epiCatalog.filter(x=>x.ativo!==false).map(x=>x.nome),...movements.map(x=>x.epi)]);
  const resps=unique(movements.map(x=>x.responsavel));
  fillSelect('fColab',filterColabs); fillSelect('fEpi',epis); fillSelect('fResp',resps);
  $('dlColab').innerHTML=entryColabs.map(x=>`<option value="${esc(x)}">`).join('');
  $('dlEpi').innerHTML=epis.map(x=>`<option value="${esc(x)}">`).join('');
  $('dlResp').innerHTML=resps.map(x=>`<option value="${esc(x)}">`).join('');
}

function relationName(v){
  if(!v) return null;
  if(Array.isArray(v)) return v[0]?.nome || null;
  return v.nome || null;
}

// Cópia dos dados no aparelho para abrir e consultar sem internet (modo offline).
// Fica no localStorage deste navegador; não guarda CPF nem matrícula.
const OFFLINE_KEY='epi-copia-v1';
let modoOffline=false;
function erroDeRede(err){return !navigator.onLine||/failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String(err?.message||err||''))}
function salvarCopia(email){
  try{
    const copia={
      salvoEm:new Date().toISOString(),email:email||$('userEmail')?.textContent||'',isAdmin:currentIsAdmin===true,perms:[...currentPerms],
      colaboradores:collaborators.map(({cpf,matricula,...c})=>c),
      epis:epiCatalog,variantes:epiVariants,movimentos:movements
    };
    localStorage.setItem(OFFLINE_KEY,JSON.stringify(copia));
  }catch(err){console.warn('[OFFLINE] Não foi possível guardar a cópia:',err)}
}
function lerCopia(){try{return JSON.parse(localStorage.getItem(OFFLINE_KEY)||'null')}catch(_){return null}}
function usarCopia(copia){
  collaborators=copia.colaboradores||[];
  epiCatalog=copia.epis||[];
  epiVariants=copia.variantes||[];
  movements=juntarFila(copia.movimentos||[]);
  modoOffline=true;
  rebuildLists();
  renderDashboard();
  renderMovs();
  renderColabs();
  renderEpis();
  const quando=new Date(copia.salvoEm).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
  const pend=lerFila().length;
  setStatus(`Sem internet • dados de ${quando}${pend?` • ${pend} entrega(s) na fila`:''}`,false);
  window.dispatchEvent(new CustomEvent('epi:data-loaded',{detail:{offline:true}}));
}
// Abre o app com a cópia quando não há internet (sessão já usada neste aparelho).
function showAppOffline(session){
  const copia=lerCopia();
  if(!copia) return false;
  const email=session?.user?.email||copia.email;
  if(session?.user?.email&&copia.email&&session.user.email!==copia.email) return false;
  currentIsAdmin=copia.isAdmin===true;
  currentPerms=new Set(Array.isArray(copia.perms)&&copia.perms.length?copia.perms:PERMS_SEM_PERFIL);
  document.querySelectorAll('[data-admin-only]').forEach(el=>{el.hidden=!currentIsAdmin});
  aplicarPermissoes();
  if($('authzNavBtn')) $('authzNavBtn').hidden=true; // autorizações precisam de internet
  $('accessWaitScreen').classList.add('hidden');
  $('authScreen').classList.add('hidden');
  fimAbertura();
  $('epiApp').classList.remove('app-hidden');
  $('userEmail').textContent=email||'';
  try{renderSideUserProfile(session||{user:{email}})}catch(_){}
  usarCopia(copia);
  refreshIcons();
  return true;
}
// Fila de entregas feitas sem internet: ficam no aparelho até tocar em
// "Sincronizar". Cada entrega já nasce com o id definitivo (UUID), então
// reenviar não duplica (o banco ignora o id que já existe).
const FILA_KEY='epi-fila-v1', SYNC_KEY='epi-sync-em';
function lerFila(){try{return JSON.parse(localStorage.getItem(FILA_KEY)||'[]')}catch(_){return []}}
function gravarFila(fila){try{localStorage.setItem(FILA_KEY,JSON.stringify(fila))}catch(err){console.warn('[FILA]',err)} atualizarSyncBtn()}
function movDaFila(item,i){
  const p=item.payload;
  return {id:p.id,data:isoToBR(p.data),colaborador:p.colaborador_nome_informado||null,colaborador_id:p.colaborador_id,
    epi:item.epiNome||p.epi_nome_original,epi_id:p.epi_id,epi_raw:p.epi_nome_original,quantidade:Number(p.quantidade)||0,
    ca:p.ca||'N/A',tamanho:p.tamanho||'N/A',responsavel:p.responsavel||'—',observacao:p.observacao||'',origem:p.origem||'',
    custom:true,pendente:true,_order:1e9+i};
}
// Junta às movimentações (do banco ou da cópia) as que ainda estão na fila.
function juntarFila(lista){
  const ids=new Set(lista.map(m=>m.id));
  return lista.filter(m=>!m.pendente).concat(lerFila().filter(it=>!ids.has(it.payload.id)||lista.find(m=>m.id===it.payload.id)?.pendente).map(movDaFila));
}
function enfileirar(payload,epiNome,imagens=null){
  const fila=lerFila();
  fila.push({payload,epiNome,imagens:imagens&&(imagens.selfie||imagens.assinatura)?imagens:null,criadoEm:new Date().toISOString()});
  gravarFila(fila);
  movements=juntarFila(movements);
  rebuildLists(); renderDashboard(); renderMovs(); renderColabs();
  salvarCopia();
  window.dispatchEvent(new CustomEvent('epi:data-loaded',{detail:{offline:true}}));
}
function textoSync(){
  const em=localStorage.getItem(SYNC_KEY);
  return em?`Última sincronização: ${new Date(em).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})}`:'Ainda não sincronizado neste aparelho';
}
function atualizarSyncBtn(){
  const n=lerFila().length;
  document.querySelectorAll('[data-sync-btn]').forEach(b=>{
    const badge=b.querySelector('.sync-badge');
    if(badge){badge.textContent=n;badge.hidden=!n}
    b.classList.toggle('has-pending',n>0);
    b.title=(n?`${n} entrega(s) aguardando envio • `:'')+textoSync();
  });
}
let sincronizando=false;
async function sincronizar(){
  if(sincronizando) return;
  if(!navigator.onLine){
    const n=lerFila().length;
    setStatus(n?`Sem internet • ${n} entrega(s) guardada(s) no aparelho`:'Sem internet • conecte para sincronizar',false);
    return;
  }
  sincronizando=true;
  document.querySelectorAll('[data-sync-btn]').forEach(b=>{b.disabled=true;b.classList.add('is-busy')});
  let enviados=0, falha=null;
  try{
    // Sobe: envia a fila, uma entrega por vez, tirando da fila só o que o banco aceitou.
    for(const item of lerFila()){
      if(item.imagens){
        try{
          const paraBlob=async d=>d?await (await fetch(d)).blob():null;
          if(item.imagens.selfie&&item.payload.validacao_facial_ok==null){
            const r=await window.EPI_FACE?.comparar(item.payload.colaborador_id,await paraBlob(item.imagens.selfie));
            if(r&&!r.erro&&!r.pendente) aplicarFacial(item.payload,{ok:r.ok,semelhanca:r.semelhanca,termoId:r.termoId});
          }
          await enviarValidacao(item.payload,{assinatura:await paraBlob(item.imagens.assinatura)});
        }catch(err){falha=err;break}
      }
      const {error}=await sb.from('movimentacoes_epi').upsert(item.payload,{onConflict:'id',ignoreDuplicates:true});
      if(error){falha=error;break}
      enviados++;
      gravarFila(lerFila().filter(x=>x.payload.id!==item.payload.id));
    }
    // Baixa: atualiza tudo do banco (e a cópia do aparelho).
    await loadAll(false);
    if(!modoOffline&&!falha) localStorage.setItem(SYNC_KEY,new Date().toISOString());
    const resto=lerFila().length;
    if(falha) setStatus(`Enviadas ${enviados}; ${resto} ainda na fila: ${falha.message}`,false);
    else if(!modoOffline) setStatus(`Sincronizado • ${movements.length} movimentações${enviados?` • ${enviados} entrega(s) enviada(s)`:''}`);
  }finally{
    sincronizando=false;
    document.querySelectorAll('[data-sync-btn]').forEach(b=>{b.disabled=false;b.classList.remove('is-busy')});
    atualizarSyncBtn();
  }
}
function montarSyncBtn(){
  if(document.querySelector('[data-sync-btn]')) return;
  const html='<i data-lucide="refresh-cw" aria-hidden="true"></i><span class="sync-label">Sincronizar</span><span class="sync-badge" hidden>0</span>';
  const noTopo=document.createElement('button');
  noTopo.type='button'; noTopo.className='btn compact sync-btn'; noTopo.dataset.syncBtn='pc'; noTopo.innerHTML=html;
  $('userEmail')?.insertAdjacentElement('beforebegin',noTopo);
  const noCelular=document.createElement('button');
  noCelular.type='button'; noCelular.className='mobile-only sync-btn sync-btn-mobile'; noCelular.dataset.syncBtn='celular'; noCelular.innerHTML=html; noCelular.setAttribute('aria-label','Sincronizar');
  document.querySelector('.topbar')?.appendChild(noCelular);
  document.querySelectorAll('[data-sync-btn]').forEach(b=>b.addEventListener('click',sincronizar));
  atualizarSyncBtn();
  refreshIcons();
}
montarSyncBtn();

// Voltou a internet com o app aberto pela cópia: recarrega uma vez do banco.
window.addEventListener('online',async()=>{
  if(!modoOffline) return;
  const {data:{session}}=await sb.auth.getSession();
  if(session) await showApp(session);
});

async function loadAll(showBusy=true){
  if(showBusy) setBusy(true);
  setStatus('Atualizando dados...');
  try{
    const [cRes,eRes,vRes,mRes] = await Promise.all([
      sb.from('colaboradores').select('id,nome,cargo,setor,ativo,cpf,matricula,data_admissao,funcao,cadastro_simplificado,afastado,afastado_desde,desativado_desde,os_id,nao_usa_epi').order('nome'),
      sb.from('epis').select('id,nome,categoria,ativo,imagem_path,imagem_nome,imagem_updated_at').order('nome'),
      sb.from('epi_variantes')
        .select('id,epi_id,ca,apelido,fabricante,cnpj,marca,referencia,descricao,data_validade,situacao,norma,caracteristicas,preco,preco_referencia,preco_promocional,comparativo_status,fornecedor,unidade,observacao,imagem_path,imagem_nome,imagem_updated_at,ativo,origem,created_at,updated_at')
        .order('created_at',{ascending:true}),
      sb.from('movimentacoes_epi')
        .select('id,data,colaborador_id,colaborador_nome_informado,epi_id,epi_nome_original,quantidade,ca,tamanho,responsavel,observacao,origem,created_at,deposito_item_id,preco_unitario,preco_estimado,colaboradores(nome),epis(nome)')
        .order('data',{ascending:true})
        .order('created_at',{ascending:true})
    ]);
    if(cRes.error) throw cRes.error;
    if(eRes.error) throw eRes.error;
    if(vRes.error) throw vRes.error;
    if(mRes.error) throw mRes.error;

    collaborators = cRes.data || [];
    epiCatalog = eRes.data || [];
    epiVariants = vRes.data || [];
    movements = (mRes.data || []).map((r,idx)=>({
      id:r.id,
      data:isoToBR(r.data),
      colaborador: relationName(r.colaboradores) || r.colaborador_nome_informado || null,
      colaborador_id:r.colaborador_id,
      epi: relationName(r.epis) || r.epi_nome_original || '—',
      epi_id:r.epi_id,
      epi_raw:r.epi_nome_original,
      deposito_item_id:r.deposito_item_id||null,
      quantidade:Number(r.quantidade)||0,
      ca:r.ca || 'N/A',
      tamanho:r.tamanho || 'N/A',
      responsavel:r.responsavel || '—',
      observacao:r.observacao || '',
      origem:r.origem || '',
      preco_unitario:r.preco_unitario==null?null:Number(r.preco_unitario),
      preco_estimado:r.preco_estimado===true,
      custom:(r.origem || '').startsWith('Site Gestão EPI'),
      _order:idx
    }));
    movements=juntarFila(movements);
    rebuildLists();
    renderDashboard();
    renderMovs();
    renderColabs();
    renderEpis();
    const pendentes=lerFila().length;
    setStatus(pendentes?`${pendentes} entrega(s) aguardando envio • toque em Sincronizar`:`Sincronizado • ${movements.length} movimentações`,!pendentes);
    modoOffline=false;
    salvarCopia();
    window.dispatchEvent(new CustomEvent('epi:data-loaded'));
  }catch(err){
    console.error(err);
    const copia=erroDeRede(err)?lerCopia():null;
    if(copia){usarCopia(copia);return}
    setStatus('Erro ao carregar os dados', false);
    alert(`Erro ao carregar dados: ${err.message || err}`);
  }finally{
    if(showBusy) setBusy(false);
  }
}

function filtered(){
  const de=$('fDe').value, ate=$('fAte').value;
  const c=$('fColab').value,e=$('fEpi').value,r=$('fResp').value;
  return movements.filter(x=>{
    const iso=brToISO(x.data);
    return (!de||iso>=de)&&(!ate||iso<=ate)&&(!c||x.colaborador===c)&&(!e||x.epi===e)&&(!r||x.responsavel===r);
  });
}
['fDe','fAte','fColab','fEpi','fResp'].forEach(id=>$(id).addEventListener('change',renderDashboard));

function aggregate(arr,key){
  const m=new Map();
  arr.forEach(x=>{const k=x[key]||'(sem colaborador)';m.set(k,(m.get(k)||0)+(Number(x.quantidade)||0))});
  return [...m.entries()].sort((a,b)=>b[1]-a[1]);
}
function caKey(value){
  return String(value||'').replace(/\D+/g,'').replace(/^0+/,'');
}

function movementCostInfo(movement){
  // Preço guardado no dia da entrega: não muda quando o prontuário muda.
  if(movement?.epi_id && movement.preco_unitario!=null){
    const unitPrice=Number(movement.preco_unitario);
    return {priced:true,total:(Number(movement.quantidade)||0)*unitPrice,unitPrice,variant:null};
  }
  // Sem preço guardado (ex.: entrega ainda na fila do aparelho): preço de hoje.
  const key=caKey(movement?.ca);
  if(!movement?.epi_id || !key) return {priced:false,total:0,unitPrice:null,variant:null};

  // C.A. desativado ainda vale para o que já foi entregue dele.
  const comPreco=epiVariants.filter(v=>
    v.epi_id===movement.epi_id &&
    caKey(v.ca)===key &&
    v.preco!==null &&
    v.preco!==undefined &&
    v.preco!=='' &&
    Number.isFinite(Number(v.preco))
  );
  const variant=comPreco.find(v=>v.ativo!==false)||comPreco[0];

  if(!variant) return {priced:false,total:0,unitPrice:null,variant:null};

  const unitPrice=Number(variant.preco);
  const quantity=Number(movement.quantidade)||0;

  return {priced:true,total:quantity*unitPrice,unitPrice,variant};
}

function spendingSummary(arr){
  const byEpi=new Map();
  let total=0;
  let pricedMovements=0;
  let pricedItems=0;

  arr.forEach(movement=>{
    const info=movementCostInfo(movement);
    if(!info.priced) return;

    const quantity=Number(movement.quantidade)||0;
    const name=movement.epi||'EPI / Item';

    total+=info.total;
    pricedMovements+=1;
    pricedItems+=quantity;
    byEpi.set(name,(byEpi.get(name)||0)+info.total);
  });

  const replacementRows=[];
  const activeVariants=epiVariants.filter(v=>v.ativo!==false);

  // Economia: cada C.A. "Atual" (pode haver vários no item) é comparado com o
  // C.A. "Antigo" mais barato entre os que custavam mais que ele, vezes a
  // quantidade entregue do atual no período. Antigo desativado no Estoque
  // continua valendo como base de comparação.
  const temPreco=v=>v.preco!==null&&v.preco!==undefined&&v.preco!==''&&Number.isFinite(Number(v.preco));
  epiCatalog.forEach(epi=>{
    const currents=activeVariants.filter(v=>v.epi_id===epi.id&&v.comparativo_status==='atual'&&temPreco(v));
    const past=epiVariants
      .filter(v=>v.epi_id===epi.id&&v.comparativo_status==='passada'&&temPreco(v))
      .sort((a,b)=>Number(a.preco)-Number(b.preco));
    if(!currents.length||!past.length) return;

    currents.forEach(current=>{
      const currentPrice=Number(current.preco);
      const base=past.find(p=>Number(p.preco)>currentPrice);
      if(!base) return;
      const pastPrice=Number(base.preco);
      const unitSaving=pastPrice-currentPrice;

      const currentCa=caKey(current.ca);
      const currentQuantity=arr
        .filter(m=>m.epi_id===epi.id && caKey(m.ca)===currentCa)
        .reduce((sum,m)=>sum+(Number(m.quantidade)||0),0);

      replacementRows.push({
        epi:epi.nome||'EPI / Item',
        epiId:epi.id,
        currentCa:String(current.ca||''),
        pastCa:String(base.ca||''),
        currentPrice,
        pastPrice,
        unitSaving,
        currentQuantity,
        totalSaving:unitSaving*currentQuantity
      });
    });
  });

  replacementRows.sort((a,b)=>b.totalSaving-a.totalSaving||b.unitSaving-a.unitSaving);

  return {
    total,
    pricedMovements,
    pricedItems,
    byEpi:[...byEpi.entries()].sort((a,b)=>b[1]-a[1]),
    replacementRows,
    totalReplacementSavings:replacementRows.reduce((sum,row)=>sum+row.totalSaving,0)
  };
}

function chartBase(){
  return {responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#aeb8c2',boxWidth:10,boxHeight:10,font:{size:10}}}},scales:{x:{ticks:{color:'#7f8a96',font:{size:9}},grid:{color:'#202a34'}},y:{ticks:{color:'#7f8a96',font:{size:9}},grid:{color:'#202a34'}}}};
}
function makeChart(id,type,data,opts={}){
  if(!window.Chart)return;
  if(charts[id])charts[id].destroy();
  charts[id]=new Chart($(id),{type,data,options:{...chartBase(),...opts}});
}
function renderDashboard(){
  rebuildLists();
  const arr=filtered(), total=arr.reduce((s,x)=>s+(Number(x.quantidade)||0),0);
  const named=unique(arr.map(x=>x.colaborador).filter(x=>x&&x!=='Bolsa Reserva'));
  $('kTotal').textContent=fmt(total);
  $('kMov').textContent=fmt(arr.length);
  $('kCol').textContent=fmt(named.length);
  $('kMedia').textContent=arr.length?(total/arr.length).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'0,00';
  const spend=spendingSummary(arr);
  $('kSpend').textContent=moneyBR(spend.total);
  $('kSpendCoverage').textContent=`${fmt(spend.pricedMovements)} de ${fmt(arr.length)} movimentações com preço`;
  if($('spendCoverage')){
    $('spendCoverage').textContent=`${fmt(spend.pricedMovements)} registros • ${fmt(spend.pricedItems)} itens calculados`;
  }
  const savingsRows=spend.replacementRows.filter(row=>row.totalSaving>0);
  if($('savingsTotal')){
    $('savingsTotal').textContent=moneyBR(spend.totalReplacementSavings);
  }

  const byDate=new Map(); arr.forEach(x=>byDate.set(x.data,(byDate.get(x.data)||0)+(Number(x.quantidade)||0)));
  const dates=[...byDate.entries()].sort((a,b)=>parseBR(a[0])-parseBR(b[0]));
  makeChart('cTempo','line',{labels:dates.map(x=>x[0].slice(0,5)),datasets:[{label:'Qtd',data:dates.map(x=>x[1]),borderColor:'#ff6600',backgroundColor:'rgba(255,102,0,.10)',fill:true,tension:.32,pointRadius:3,pointBackgroundColor:'#ff9a00'}]},{plugins:{legend:{display:false}}});

  const topE=aggregate(arr,'epi').slice(0,10).reverse();
  makeChart('cTop','bar',{labels:topE.map(x=>x[0]),datasets:[{label:'Qtd',data:topE.map(x=>x[1]),backgroundColor:'#ff6600',borderRadius:4}]},{indexAxis:'y',plugins:{legend:{display:false}}});

  const spendRows=spend.byEpi.slice().sort((a,b)=>b[1]-a[1]);
  const spendChartInner=$('spendChartInner');
  if(spendChartInner){
    const visibleRows=6;
    const rowHeight=40;
    spendChartInner.style.height=`${Math.max(250,Math.max(visibleRows,spendRows.length)*rowHeight)}px`;
  }

  makeChart('cSpend','bar',{
    labels:spendRows.map(x=>x[0]),
    datasets:[{
      label:'Valor',
      data:spendRows.map(x=>Number(x[1].toFixed(2))),
      backgroundColor:'#42bf86',
      borderRadius:5,
      barThickness:18,
      maxBarThickness:22
    }]
  },{
    indexAxis:'y',
    plugins:{
      legend:{display:false},
      tooltip:{callbacks:{label:(ctx)=>` ${moneyBR(ctx.raw)}`}}
    },
    scales:{
      x:{
        beginAtZero:true,
        ticks:{
          color:'#7f8a96',
          font:{size:9},
          callback:(value)=>Number(value).toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0})
        },
        grid:{color:'#202a34'}
      },
      y:{
        ticks:{color:'#aeb8c2',font:{size:9}},
        grid:{display:false}
      }
    }
  });

  const hasSavings=savingsRows.length>0;
  makeChart('cSavings','doughnut',{
    // O mesmo item pode ter vários C.A.s atuais: a legenda mostra o C.A.
    labels:hasSavings?savingsRows.map(x=>savingsRows.filter(y=>y.epi===x.epi).length>1?`${x.epi} ${codeTitle(x.currentCa)}`:x.epi):['Sem substituição comparável'],
    datasets:[{
      data:hasSavings?savingsRows.map(x=>Number(x.totalSaving.toFixed(2))):[1],
      backgroundColor:hasSavings
        ? ['#28A86B','#7BE0AA','#1F8E5A','#8BE3B3','#46BC82','#A5EBC6','#2F9964','#67C995','#3EAF78','#91E5BA']
        : ['#303030'],
      borderColor:'#161616',
      borderWidth:3,
      hoverOffset:5
    }]
  },{
    cutout:'64%',
    plugins:{
      legend:{
        display:true,
        position:'bottom',
        labels:{
          color:'#9aa4ad',
          boxWidth:9,
          boxHeight:9,
          padding:10,
          font:{size:8}
        }
      },
      tooltip:{
        enabled:hasSavings,
        callbacks:{
          label:(ctx)=>` ${ctx.label}: ${moneyBR(ctx.raw)} economizados`
        }
      }
    },
    scales:{}
  });

  const topC=aggregate(arr.filter(x=>x.colaborador&&x.colaborador!=='Bolsa Reserva'),'colaborador').slice(0,8).reverse();
  makeChart('cColab','bar',{labels:topC.map(x=>x[0]),datasets:[{label:'Qtd',data:topC.map(x=>x[1]),backgroundColor:'#ff8500',borderRadius:4}]},{indexAxis:'y',plugins:{legend:{display:false}}});

  const withC=arr.filter(x=>x.colaborador&&x.colaborador!=='Bolsa Reserva').length, without=arr.length-withC;
  makeChart('cQual','doughnut',{labels:['Com colaborador/destino','Sem colaborador'],datasets:[{data:[withC,without],backgroundColor:['#ff6600','#ff9a00'],borderColor:'#1a1a1a',borderWidth:4}]},{cutout:'68%',scales:{}});

  const topR=aggregate(arr,'responsavel');
  makeChart('cResp','bar',{labels:topR.map(x=>x[0]),datasets:[{label:'Qtd',data:topR.map(x=>x[1]),backgroundColor:'#ff5a00',borderRadius:4}]},{plugins:{legend:{display:false}}});
}

function nav(page){
  if(!podePagina(page)) return;
  document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.dataset.pageContent===page));
  if(page==='dashboard') renderDashboard();
  if(page==='movimentacoes') renderMovs();
  if(page==='colaboradores') renderColabs();
  if(page==='epis') renderEpis();
  if(page==='autorizacoes') loadAuthorizedUsers();
  if(page==='pendencias') window.EPI_PENDENCIAS?.atualizar();
  refreshIcons();
}
document.querySelectorAll('.nav button').forEach(b=>b.addEventListener('click',()=>nav(b.dataset.page)));

function formatCaDate(value){
  if(!value) return '—';
  const m=String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(value);
}

function formatCaDateTime(value){
  if(!value) return '—';
  const d=new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('pt-BR');
}

function setCaValue(id,value,fallback='—'){
  const el=$(id);
  if(el) el.textContent=(value==null||String(value).trim()==='')?fallback:String(value);
}

function resetCaStage(ca=''){
  setCaValue('caStageKind','Certificado de Aprovação');
  setCaValue('caStageTitle','Informações do EPI');
  setCaValue('caStageNumber',ca?`C.A. ${ca}`:'C.A. —');
  setCaValue('caStageHint','Digite um número ao lado para consultar a base oficial.');
  setCaValue('caSituation','—');
  setCaValue('caEquipamento','—');
  setCaValue('caFabricante','—');
  setCaValue('caCnpj','—');
  setCaValue('caMarca','—');
  setCaValue('caReferencia','—');
  setCaValue('caValidade','—');
  setCaValue('caNorma','—');
  setCaValue('caDescricao','Os dados oficiais do equipamento aparecerão aqui.');
  setCaValue('caHistoryInfo','Histórico: —');
  setCaValue('caSourceInfo','Base: —');
}

function setCaStatus(label,kind='waiting'){
  const status=$('caStageStatus');
  const stage=$('caStage');

  if(stage){
    stage.classList.remove('ca-result-valid','ca-result-invalid','ca-result-error');
    if(kind==='valid') stage.classList.add('ca-result-valid');
    if(kind==='invalid') stage.classList.add('ca-result-invalid');
    if(kind==='error') stage.classList.add('ca-result-error');
  }

  if(!status) return;
  status.className=`ca-status ${kind}`;
  status.innerHTML=`<span class="ca-status-dot"></span>${esc(label)}`;
}

function renderCaSource(source){
  if(!source){
    setCaValue('caBaseSummary','Base indisponível no momento.');
    setCaValue('caSourceInfo','Base: indisponível');
    return;
  }

  const now=new Date();
  const date=now.toLocaleDateString('pt-BR');
  const time=now.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
  setCaValue('caBaseSummary',`Base carregada ${date} às ${time}`);
  setCaValue('caSourceInfo',`Base: ${formatCaDateTime(source.importado_em)}`);
}

async function lookupCaCiepi(ci){
  const button=$('caSearchBtn');
  $('caInput').value=ci;
  resetCaStage();
  setCaValue('caStageNumber',ci);
  setCaValue('caStageKind','Certificado Interno');
  setCaStatus('Consultando...','loading');
  setCaValue('caStageHint','Consultando a base CIEPI...');
  button.disabled=true;
  try{
    // O prontuário vem primeiro (lá entram ajustes feitos à mão); a Base CIEPI
    // completa o que estiver vazio, e o resto fica N/A.
    const [base,pront]=await Promise.all([
      sb.from('ciepi_registros').select('*').eq('ci',ci).eq('ativo',true).maybeSingle(),
      sb.from('epi_variantes').select('*,epis(nome)').eq('ca',ci).eq('ativo',true).order('updated_at',{ascending:false}).limit(1)
    ]);
    if(base.error) throw base.error;
    if(pront.error) throw pront.error;
    const b=base.data||{}, p=pront.data?.[0]||null;
    setCaValue('caBaseSummary',p?'Prontuário + base CIEPI':'Base CIEPI (cadastro interno)');
    if(!base.data&&!p){
      setCaStatus('Não encontrado','error');
      setCaValue('caStageHint','C.I. não encontrado na base CIEPI.');
      setCaValue('caHistoryInfo','Histórico: N/A');
      setCaValue('caSourceInfo','Base: CIEPI');
      return;
    }
    const pick=(key)=>{const v=p?.[key];return v!=null&&String(v).trim()!==''?v:b[key]};
    const nome=relationName(p?.epis)||b.nome;
    const validade=pick('data_validade');
    const situation=String(pick('situacao')||'').trim()||'N/A';
    const upper=situation.toLocaleUpperCase('pt-BR');
    const statusKind=upper.includes('VÁLID')?'valid':(upper.includes('VENC')||upper.includes('CANCEL')||upper.includes('SUSP')?'invalid':'result');
    setCaValue('caStageTitle',nome,'N/A');
    setCaValue('caStageNumber',ci);
    setCaValue('caStageKind','Certificado Interno');
    setCaValue('caStageHint',p?'Dados do prontuário do item, completados pela base CIEPI.':'Registro localizado na base CIEPI (código interno).');
    setCaValue('caSituation',situation);
    setCaValue('caEquipamento',nome,'N/A');
    setCaValue('caFabricante',pick('fabricante'),'N/A');
    setCaValue('caCnpj',pick('cnpj'),'N/A');
    setCaValue('caMarca',pick('marca'),'N/A');
    setCaValue('caReferencia',pick('referencia'),'N/A');
    setCaValue('caValidade',validade?formatCaDate(String(validade).slice(0,10)):'N/A');
    setCaValue('caNorma',pick('norma'),'N/A');
    setCaValue('caDescricao',pick('descricao'),'N/A');
    setCaValue('caHistoryInfo','Histórico: N/A');
    setCaValue('caSourceInfo',`Base: ${p?'prontuário':'CIEPI'} • ${formatCaDateTime((p||b).updated_at)}`);
    setCaStatus(situation,statusKind);
  }catch(err){
    console.error('[CIEPI]',err);
    setCaStatus('Erro na consulta','error');
    setCaValue('caStageHint','Não foi possível consultar a base CIEPI agora.');
  }finally{
    button.disabled=false;
    refreshIcons();
  }
}

async function lookupCaepi(){
  const input=$('caInput');
  const button=$('caSearchBtn');
  if(!input||!button) return;
  const ci=ciCode(input.value);
  if(ci) return lookupCaCiepi(ci);

  const ca=String(input.value||'').replace(/\D+/g,'').slice(0,8);
  input.value=ca;

  if(!ca){
    resetCaStage();
    setCaStatus('Informe um C.A.','waiting');
    return;
  }

  resetCaStage(ca);
  setCaStatus('Consultando...','loading');
  setCaValue('caStageHint','Consultando a base CAEPI oficial...');
  button.disabled=true;

  try{
    const response=await fetch(`/api/caepi?ca=${encodeURIComponent(ca)}`,{
      method:'GET',
      headers:{Accept:'application/json'}
    });

    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data?.error||`HTTP ${response.status}`);

    renderCaSource(data.source);

    if(!data.source){
      setCaStatus('Base indisponível','error');
      setCaValue('caStageHint','A base CAEPI ainda não possui um dataset ativo.');
      return;
    }

    if(!data.found||!data.current){
      setCaStatus('Não encontrado','error');
      setCaValue('caStageHint','C.A. não encontrado no dataset oficial ativo.');
      setCaValue('caHistoryInfo','Histórico: 0 registros');
      return;
    }

    const current=data.current;
    const situation=String(current.situacao||'').trim()||'—';
    const upper=situation.toLocaleUpperCase('pt-BR');
    const statusKind=upper.includes('VÁLID')?'valid':(upper.includes('VENC')||upper.includes('CANCEL')||upper.includes('SUSP')?'invalid':'result');

    setCaValue('caStageTitle',current.equipamento||'Informações do EPI');
    setCaValue('caStageNumber',`C.A. ${data.ca||ca}`);
    setCaValue('caStageHint','Registro atual localizado na base oficial CAEPI.');
    setCaValue('caSituation',situation);
    setCaValue('caEquipamento',current.equipamento);
    setCaValue('caFabricante',current.fabricante);
    setCaValue('caCnpj',current.cnpj);
    setCaValue('caMarca',current.marca);
    setCaValue('caReferencia',current.referencia);
    setCaValue('caValidade',formatCaDate(current.data_validade));
    setCaValue('caNorma',current.norma);
    setCaValue('caDescricao',current.descricao,'Descrição não informada na base oficial.');
    setCaValue('caHistoryInfo',`Histórico: ${fmt(data.history?.length||0)} registro(s)`);
    setCaStatus(situation,statusKind);
  }catch(err){
    console.error('[CAEPI]',err);
    setCaStatus('Erro na consulta','error');
    setCaValue('caStageHint','Não foi possível consultar a base CAEPI agora.');
  }finally{
    button.disabled=false;
    refreshIcons();
  }
}

if($('caInput')){
  $('caInput').addEventListener('input',()=>{
    const cleaned=cleanCaTyping($('caInput').value);
    if($('caInput').value!==cleaned) $('caInput').value=cleaned;
  });
  $('caInput').addEventListener('keydown',e=>{
    if(e.key==='Enter'){
      e.preventDefault();
      lookupCaepi();
    }
  });
}
if($('caSearchBtn')) $('caSearchBtn').addEventListener('click',lookupCaepi);


async function ensureEpi(nome){
  let epi=epiCatalog.find(x=>normalize(x.nome)===normalize(nome));
  if(epi) return epi;
  const {data,error}=await sb.from('epis').insert({nome,categoria:null,ativo:true,origem:'Site Gestão EPI'}).select('id,nome,categoria,ativo').single();
  if(error) throw error;
  epiCatalog.push(data);
  return data;
}
function findCollaborator(nome){
  return collaborators.find(x=>normalize(x.nome)===normalize(nome)) || null;
}

// Validação opcional da entrega (mesma captura do termo, js/termo-captura.js):
// - Facial: o rosto é comparado com a foto do termo no aparelho
//   (js/face-compare.js) e só o resultado fica guardado — a foto não.
// - Assinatura: a imagem é guardada, sem comparação automática.
const validacaoEntrega={facial:null,selfie:null,assinatura:null};
function marcarValidacao(){
  const marca=(id,ok,txt)=>{const b=$(id); if(!b) return; b.classList.toggle('is-ok',ok); b.innerHTML=`<i data-lucide="${ok?'check':(id==='nFacial'?'scan-face':'signature')}" aria-hidden="true"></i>${txt}`;};
  marca('nFacial',Boolean(validacaoEntrega.facial?.ok||validacaoEntrega.selfie),'Facial');
  marca('nAssinatura',Boolean(validacaoEntrega.assinatura),'Assinatura');
  refreshIcons();
}
function limparValidacao(){validacaoEntrega.facial=null;validacaoEntrega.selfie=null;validacaoEntrega.assinatura=null;validacaoEntrega.colaboradorId=null;marcarValidacao()}
async function validarEntrega(tipo){
  $('saidaMsg').classList.remove('is-error');
  const nome=$('nColab').value.trim();
  const col=nome&&nome!=='Bolsa Reserva'?findCollaborator(nome):null;
  if(!col){$('saidaMsg').textContent='Escolha o colaborador antes de validar a entrega.';$('saidaMsg').classList.add('is-error');return}
  const blob=tipo==='face'?await window.EPI_TERMO_CAPTURA?.face(col):await window.EPI_TERMO_CAPTURA?.assinatura(col);
  if(!blob) return;
  if(validacaoEntrega.colaboradorId&&validacaoEntrega.colaboradorId!==col.id) limparValidacao();
  validacaoEntrega.colaboradorId=col.id;
  if(tipo==='assinatura'){
    validacaoEntrega.assinatura=blob;
    marcarValidacao();
    $('saidaMsg').textContent='Assinatura registrada para esta entrega.';
    return;
  }
  $('saidaMsg').textContent='Comparando com a foto do termo…';
  const r=await window.EPI_FACE?.comparar(col.id,blob);
  const pct=r?.semelhanca!=null?Math.round(r.semelhanca*100):null;
  if(r?.pendente){
    // Sem internet e sem a referência no aparelho: compara ao sincronizar e depois descarta a foto.
    validacaoEntrega.selfie=blob; validacaoEntrega.facial=null;
    $('saidaMsg').textContent='Sem internet: o rosto será comparado com o termo ao sincronizar.';
  }else if(r?.ok){
    validacaoEntrega.facial={ok:true,semelhanca:r.semelhanca,termoId:r.termoId}; validacaoEntrega.selfie=null;
    $('saidaMsg').textContent=`Rosto confere com o termo (semelhança ${pct}%).`;
  }else{
    validacaoEntrega.facial=null; validacaoEntrega.selfie=null;
    $('saidaMsg').textContent=r?.erro||(pct==null?'Não foi possível comparar agora. Tente de novo.':null)||`Rosto não confere com o termo (semelhança ${pct}%). Tente de novo com mais luz e o rosto centralizado.`;
    $('saidaMsg').classList.add('is-error');
  }
  marcarValidacao();
}
function aplicarFacial(payload,facial){
  if(!facial) return;
  payload.validacao_facial_ok=facial.ok===true;
  payload.validacao_facial_semelhanca=facial.semelhanca??null;
  payload.validacao_termo_id=facial.termoId||null;
}
$('nFacial').addEventListener('click',()=>validarEntrega('face'));
document.querySelector('.nav [data-page="nova"]')?.addEventListener('click',()=>{if(navigator.onLine) window.EPI_FACE?.preparar()});
$('nAssinatura').addEventListener('click',()=>validarEntrega('assinatura'));
$('saidaForm').addEventListener('reset',()=>setTimeout(()=>{limparValidacao();checarTermoAvulsa()},0));
// Entrega avulsa: quem não tem termo não recebe. O aviso aparece assim que o
// colaborador é escolhido, e facial, assinatura e salvar ficam travados.
function checarTermoAvulsa(completo=false){
  const aviso=$('nTermoAviso'); if(!aviso) return;
  const nome=$('nColab').value.trim();
  const c=nome&&nome!=='Bolsa Reserva'?findCollaborator(nome):null;
  let msg='';
  if(c&&!window.EPI_TERMO?.temAssinatura?.(c.id)) msg=`${c.nome} não tem termo assinado. Colete o termo na aba Termo antes de entregar.`;
  else if(completo&&nome&&nome!=='Bolsa Reserva'&&!c) msg=`"${nome}" não é um colaborador cadastrado. Escolha um da lista.`;
  aviso.textContent=msg; aviso.hidden=!msg;
  ['nFacial','nAssinatura'].forEach(id=>{if($(id)) $(id).disabled=Boolean(msg)});
  const salvar=$('saidaForm').querySelector('button[type="submit"]'); if(salvar) salvar.disabled=Boolean(msg);
}
$('nColab').addEventListener('input',()=>checarTermoAvulsa(false));
$('nColab').addEventListener('change',()=>checarTermoAvulsa(true));
document.querySelector('.nav [data-page="nova"]')?.addEventListener('click',()=>checarTermoAvulsa(true));
// Para guardar na fila offline (localStorage só aceita texto).
const blobParaTexto=b=>new Promise(ok=>{if(!b) return ok(null); const r=new FileReader(); r.onload=()=>ok(r.result); r.onerror=()=>ok(null); r.readAsDataURL(b)});
async function enviarValidacao(payload,{assinatura}){
  const base=`entregas/${payload.colaborador_id}/${payload.id}`;
  const pasta=sb.storage.from('termos-epi');
  if(assinatura){const {error}=await pasta.upload(`${base}-assinatura.png`,assinatura,{contentType:'image/png',upsert:true}); if(error) throw error; payload.validacao_assinatura_path=`${base}-assinatura.png`}
}

$('saidaForm').addEventListener('submit',async e=>{
  e.preventDefault();
  if(!pode('entregar.entregar')) return;
  $('saidaMsg').textContent='';
  const epiNome=$('nEpi').value.trim(), resp=$('nResp').value.trim(), qtd=Number($('nQtd').value), colNome=$('nColab').value.trim();
  $('saidaMsg').classList.remove('is-error');
  if(!epiNome||!resp||!Number.isInteger(qtd)||qtd<1){$('saidaMsg').textContent='Confira EPI, quantidade e responsável.';return}
  if(colNome&&colNome!=='Bolsa Reserva'){
    const alvo=findCollaborator(colNome);
    const bloqueio=!alvo
      ?`"${colNome}" não é um colaborador cadastrado. Cadastre o colaborador e colete o termo antes da entrega.`
      :(!window.EPI_TERMO?.temAssinatura?.(alvo.id)?`${alvo.nome} ainda não assinou o termo de autorização. Peça para assinar no celular (botão Termo) antes da entrega.`:'');
    if(bloqueio){$('saidaMsg').textContent=bloqueio;$('saidaMsg').classList.add('is-error');return}
    // Entrega avulsa: precisa da facial ou da assinatura do próprio colaborador.
    const validou=validacaoEntrega.colaboradorId===alvo.id&&Boolean(validacaoEntrega.facial?.ok||validacaoEntrega.selfie||validacaoEntrega.assinatura);
    if(!validou){$('saidaMsg').textContent='Faça a facial ou a assinatura do colaborador antes de salvar.';$('saidaMsg').classList.add('is-error');return}
  }
  const semInternet=!navigator.onLine;
  if(semInternet&&!epiCatalog.find(x=>normalize(x.nome)===normalize(epiNome))){
    $('saidaMsg').textContent='Sem internet: só dá para entregar EPI já cadastrado. Cadastrar EPI novo precisa de internet.';
    $('saidaMsg').classList.add('is-error');
    return;
  }
  let payload=null, epiNomeFinal=epiNome;
  try{
    setBusy(true);
    const epi=await ensureEpi(epiNome);
    epiNomeFinal=epi.nome;
    const col=(colNome && colNome!=='Bolsa Reserva') ? findCollaborator(colNome) : null;
    payload={
      id:crypto.randomUUID(),
      data:$('nData').value,
      colaborador_id:col?.id || null,
      colaborador_nome_informado:colNome || null,
      epi_id:epi.id,
      epi_nome_original:epiNome,
      quantidade:qtd,
      ca:$('nCA').value.trim()||'N/A',
      tamanho:$('nTam').value.trim()||'N/A',
      responsavel:resp,
      observacao:$('nObs').value.trim()||null,
      origem:'Site Gestão EPI'
    };
    if(semInternet) throw new TypeError('Failed to fetch');
    if(validacaoEntrega.colaboradorId&&validacaoEntrega.colaboradorId!==payload.colaborador_id){limparValidacao()} // validou outro colaborador
    aplicarFacial(payload,validacaoEntrega.facial);
    await enviarValidacao(payload,validacaoEntrega);
    const {error}=await sb.from('movimentacoes_epi').insert(payload);
    if(error) throw error;
    e.target.reset();
    $('nQtd').value=1; $('nResp').value='Jeferson'; $('nData').value=todayLocal();
    $('saidaMsg').textContent='Movimentação salva.';
    await loadAll(false);
  }catch(err){
    console.error(err);
    if(payload&&erroDeRede(err)){
      // Sem internet (ou caiu na hora): guarda no aparelho para sincronizar depois.
      delete payload.validacao_assinatura_path;
      aplicarFacial(payload,validacaoEntrega.facial);
      // A foto só vai para a fila quando ainda falta comparar; é descartada depois.
      const imagens={selfie:await blobParaTexto(validacaoEntrega.selfie),assinatura:await blobParaTexto(validacaoEntrega.assinatura)};
      enfileirar(payload,epiNomeFinal,imagens);
      e.target.reset();
      $('nQtd').value=1; $('nResp').value='Jeferson'; $('nData').value=todayLocal();
      $('saidaMsg').textContent='Sem internet: entrega guardada no celular. Toque em Sincronizar quando tiver sinal.';
    }else{
      $('saidaMsg').textContent=`Erro: ${err.message || err}`;
      $('saidaMsg').classList.add('is-error');
    }
  }finally{setBusy(false)}
});

// Filtros da barra de Movimentações (Período, Setor, EPI, Responsável): as
// opções saem das próprias movimentações; o escolhido fica marcado em laranja.
const MESES_MOV=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
let reguaMov=null;
function larguraFiltroMov(sel){
  if(!sel) return;
  if(!reguaMov){reguaMov=document.createElement('span');reguaMov.style.cssText='position:absolute;visibility:hidden;white-space:pre;left:-9999px;top:0';document.body.appendChild(reguaMov)}
  reguaMov.style.font=getComputedStyle(sel).font;
  reguaMov.textContent=sel.options[sel.selectedIndex]?.text||'';
  sel.style.width=Math.min(190,Math.ceil(reguaMov.offsetWidth)+11+26+6)+'px';
  sel.classList.toggle('tem-valor',!!sel.value);
}
function setorDaMov(x){return String(collaborators.find(c=>c.id===x.colaborador_id)?.setor||'').trim()}
function montarFiltrosMov(){
  const encher=(id,rotulo,itens)=>{
    const sel=$(id); if(!sel) return;
    const atual=sel.value;
    sel.innerHTML=`<option value="">${rotulo}</option>`+itens.map(([v,t])=>`<option value="${esc(v)}">${esc(t)}</option>`).join('');
    sel.value=itens.some(([v])=>v===atual)?atual:'';
    larguraFiltroMov(sel);
  };
  const unicos=f=>[...new Set(movements.map(f).map(v=>String(v||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  const meses=[...new Set(movements.map(x=>String(x.data||'').slice(3)).filter(m=>/^\d{2}\/\d{4}$/.test(m)))]
    .sort((a,b)=>b.slice(3)+b.slice(0,2)>a.slice(3)+a.slice(0,2)?1:-1)
    .map(m=>[m,`${MESES_MOV[Number(m.slice(0,2))-1]}/${m.slice(3)}`]);
  encher('movFMes','Período',meses);
  encher('movFSetor','Setor',unicos(setorDaMov).map(v=>[v,v]));
  encher('movFEpi','EPI',unicos(x=>x.epi).map(v=>[v,v]));
  encher('movFResp','Responsável',unicos(x=>x.responsavel).map(v=>[v,v]));
}
// Paginação de Movimentações no PC (mesmo rodapé da tabela de Colaboradores).
let movPagina=1;
function movPorPagina(){
  const wrap=document.querySelector('.mov-table-wrap');
  const topo=wrap&&wrap.offsetParent?wrap.getBoundingClientRect().top:150;
  // 38 cabeçalho, 50 rodapé, 16 de folga embaixo; 38 por linha
  return Math.max(6,Math.floor((window.innerHeight-topo-38-50-16)/38));
}
function renderRodapeMov(mostrando,total,paginas,noPc){
  const rod=$('movRodape'); if(!rod) return;
  rod.hidden=!noPc;
  if(!noPc) return;
  const fmt=n=>new Intl.NumberFormat('pt-BR').format(n);
  let ini=Math.max(1,movPagina-2); const fim=Math.min(paginas,ini+4); ini=Math.max(1,fim-4);
  let nums=''; for(let p=ini;p<=fim;p++) nums+=`<button type="button" class="g-employee-page${p===movPagina?' is-current':''}" data-mov-pagina="${p}"${p===movPagina?' aria-current="page"':''} aria-label="Página ${p}">${p}</button>`;
  rod.innerHTML=`<span class="g-employee-count">Exibindo ${fmt(mostrando)} de ${fmt(total)} ${total===1?'movimentação':'movimentações'}</span>`+(paginas>1?`<nav class="g-employee-pagination" aria-label="Páginas">
    <button type="button" class="g-employee-page" data-mov-pagina="${movPagina-1}"${movPagina<=1?' disabled':''} aria-label="Página anterior"><i data-lucide="chevron-left"></i></button>${nums}
    <button type="button" class="g-employee-page" data-mov-pagina="${movPagina+1}"${movPagina>=paginas?' disabled':''} aria-label="Próxima página"><i data-lucide="chevron-right"></i></button></nav>`:'');
}
// Movimentações na ordem e com os filtros da tela (tabela e exportação usam a mesma lista).
function movsFiltrados(){
  const q=$('movSearch').value.trim().toLowerCase();
  const fv=id=>$(id)?.value||'';
  const mes=fv('movFMes'), setor=fv('movFSetor'), epi=fv('movFEpi'), resp=fv('movFResp');
  return [...movements]
    .sort((a,b)=>parseBR(b.data)-parseBR(a.data)||String(b.id).localeCompare(String(a.id)))
    .filter(x=>!q||[x.data,x.colaborador,x.epi,x.ca,x.responsavel].some(v=>String(v||'').toLowerCase().includes(q)))
    .filter(x=>(!mes||String(x.data||'').slice(3)===mes)&&(!setor||setorDaMov(x)===setor)&&(!epi||String(x.epi||'').trim()===epi)&&(!resp||String(x.responsavel||'').trim()===resp));
}
function renderMovs(){
  montarFiltrosMov();
  const arr=movsFiltrados();

  // No PC: páginas (sem rolagem), com quantas linhas cabem na tela.
  const noPc=window.matchMedia('(min-width:721px)').matches;
  const porPag=noPc?movPorPagina():arr.length||1;
  const paginas=Math.max(1,Math.ceil(arr.length/porPag));
  if(movPagina>paginas) movPagina=paginas;
  const daPagina=noPc?arr.slice((movPagina-1)*porPag,movPagina*porPag):arr;
  renderRodapeMov(daPagina.length,arr.length,paginas,noPc);

  $('movBody').innerHTML=daPagina.map(x=>{
    const actions=x.pendente
      ? '<span class="mov-pendente" title="Guardada no aparelho; vai para o banco ao sincronizar">Pendente</span>'
      : `<div class="table-action-group">
          <button class="btn movement-action-btn movement-edit-btn"${trava(pode('movimentacoes.editar'))} data-mov-edit="${esc(x.id)}" title="Editar movimentação" aria-label="Editar movimentação"><i data-lucide="pencil" aria-hidden="true"></i></button>
          <button class="btn movement-action-btn movement-delete-btn"${trava(pode('movimentacoes.excluir'))} data-del="${esc(x.id)}" title="Excluir movimentação" aria-label="Excluir movimentação"><i data-lucide="trash-2" aria-hidden="true"></i></button>
        </div>`;

    return `<tr>
      <td title="${esc(x.data)}">${esc(x.data)}</td>
      <td title="${esc(x.colaborador||'—')}">${esc(x.colaborador||'—')}</td>
      <td title="${esc(x.epi)}">${esc(x.epi)}</td>
      <td>${esc(x.quantidade??'—')}</td>
      <td title="${esc(x.ca||'N/A')}">${esc(x.ca||'N/A')}</td>
      <td title="${esc(x.tamanho||'N/A')}">${esc(x.tamanho||'N/A')}</td>
      <td title="${esc(x.responsavel)}">${esc(x.responsavel)}</td>
      <td class="action-cell">${actions}</td>
    </tr>`;
  }).join('');

  document.querySelectorAll('[data-mov-edit]').forEach(b=>b.addEventListener('click',()=>openMovementEdit(b.dataset.movEdit)));

  document.querySelectorAll('[data-del]').forEach(b=>b.addEventListener('click',async()=>{
    const row=movements.find(x=>x.id===b.dataset.del);
    const desc=row ? `${row.data} • ${row.colaborador||'—'} • ${row.epi}` : 'esta movimentação';
    if(!confirm(`Excluir definitivamente ${desc}?`)) return;

    const {error}=await sb.from('movimentacoes_epi').delete().eq('id',b.dataset.del);
    if(error){alert(error.message);return}
    await loadAll();
  }));

  refreshIcons();
}

// A mesma janela serve para editar e para lançar uma movimentação nova à mão
// (controle de consumo): movModo 'editar' | 'novo'.
let movModo='editar';
function movJanelaModo(modo){
  movModo=modo;
  const novo=modo==='novo';
  const head=$('movementEditModal').querySelector('.data-edit-head');
  head.querySelector('span').textContent=novo?'LANÇAMENTO MANUAL':'EDIÇÃO DE REGISTRO';
  $('movementEditTitle').textContent=novo?'Nova movimentação':'Editar movimentação';
  head.querySelector('.data-edit-icon').innerHTML=`<i data-lucide="${novo?'file-plus-2':'pencil-line'}" aria-hidden="true"></i>`;
  const nota=$('movementEditModal').querySelector('.data-edit-note span');
  if(nota) nota.textContent=novo
    ?'A entrega fica ligada ao colaborador e aparece no histórico e no prontuário dele.'
    :'A edição corrige o registro salvo e mantém a origem original da movimentação.';
  $('movementEditSave').innerHTML=`<i data-lucide="save" aria-hidden="true"></i>${novo?'Salvar movimentação':'Salvar alterações'}`;
  // "Tirar do estoque": só no lançamento novo.
  let baixa=$('movNovoBaixa');
  if(!baixa){
    const f=document.createElement('label');
    f.className='field wide mov-novo-baixa';
    f.innerHTML='<input id="movNovoBaixa" type="checkbox" checked><span>Tirar do estoque <small>(desmarque para entregas antigas, que já saíram antes do app)</small></span>';
    $('movementEditModal').querySelector('.data-edit-grid').appendChild(f);
    baixa=$('movNovoBaixa');
  }
  baixa.closest('.field').hidden=!novo;
  refreshIcons();
}
function openMovementAdd(){
  if(!pode('movimentacoes.lancar')) return;
  movJanelaModo('novo');
  editingMovementId=null;
  $('movEditData').value=todayLocal();
  ['movEditColab','movEditEpi','movEditCa','movEditTam','movEditObs'].forEach(id=>{$(id).value=''});
  $('movEditQtd').value=1;
  $('movEditResp').value='Jeferson';
  $('movNovoBaixa').checked=true;
  $('movementEditOrigin').textContent='Para registrar entregas feitas fora do app (controle de consumo).';
  $('movementEditMsg').textContent='';
  $('movementEditModal').classList.remove('hidden');
  setTimeout(()=>$('movEditColab').focus(),30);
}
$('movNovo')?.addEventListener('click',openMovementAdd);

async function saveMovementAdd(){
  const epiNome=$('movEditEpi').value.trim();
  const epi=epiCatalog.find(x=>normalize(x.nome)===normalize(epiNome));
  const qtd=Number($('movEditQtd').value);
  const resp=$('movEditResp').value.trim();
  const colNome=$('movEditColab').value.trim();
  const msg=$('movementEditMsg');
  // Colaborador cadastrado (ou Bolsa Reserva): é o que liga a entrega ao histórico dele.
  const col=(colNome&&colNome!=='Bolsa Reserva')?findCollaborator(colNome):null;
  if(!colNome){msg.textContent='Escolha o colaborador.';return}
  if(colNome!=='Bolsa Reserva'&&!col){msg.textContent=`"${colNome}" não é um colaborador cadastrado. Escolha um da lista para ligar a entrega ao histórico dele.`;return}
  if(!epi){msg.textContent='Selecione um EPI / item já cadastrado.';return}
  if(!$('movEditData').value||!Number.isInteger(qtd)||qtd<1||!resp){msg.textContent='Confira data, quantidade e responsável.';return}
  const payload={
    id:crypto.randomUUID(),
    data:$('movEditData').value,
    colaborador_id:col?.id||null,
    colaborador_nome_informado:col?.nome||colNome,
    epi_id:epi.id,
    epi_nome_original:epi.nome,
    quantidade:qtd,
    ca:$('movEditCa').value.trim()||'N/A',
    tamanho:$('movEditTam').value.trim()||'N/A',
    responsavel:resp,
    observacao:$('movEditObs').value.trim()||null,
    origem:'Lançamento manual',
    contabiliza_estoque:$('movNovoBaixa').checked
  };
  msg.textContent='Salvando...';
  $('movementEditSave').disabled=true;
  const {error}=await sb.from('movimentacoes_epi').insert(payload);
  $('movementEditSave').disabled=false;
  if(error){msg.textContent=error.message;return}
  closeMovementEdit();
  await loadAll(false);
}

function openMovementEdit(id){
  if(!pode('movimentacoes.editar')) return;
  const row=movements.find(x=>x.id===id);
  if(!row) return;

  movJanelaModo('editar');
  editingMovementId=id;
  $('movEditData').value=brToISO(row.data)||'';
  $('movEditColab').value=row.colaborador||'';
  $('movEditEpi').value=row.epi||'';
  $('movEditQtd').value=row.quantidade||1;
  $('movEditCa').value=row.ca&&row.ca!=='N/A'?row.ca:'';
  $('movEditTam').value=row.tamanho&&row.tamanho!=='N/A'?row.tamanho:'';
  $('movEditResp').value=row.responsavel&&row.responsavel!=='—'?row.responsavel:'';
  $('movEditObs').value=row.observacao||'';
  $('movementEditOrigin').textContent=`Origem: ${row.origem||'Não informada'}`;
  $('movementEditMsg').textContent='';
  $('movementEditModal').classList.remove('hidden');
  refreshIcons();
}

function closeMovementEdit(){
  editingMovementId=null;
  $('movementEditModal')?.classList.add('hidden');
  if($('movementEditMsg')) $('movementEditMsg').textContent='';
}

async function saveMovementEdit(){
  if(pode('movimentacoes.lancar')&&movModo==='novo') return saveMovementAdd();
  if(!pode('movimentacoes.editar')||!editingMovementId) return;

  const row=movements.find(x=>x.id===editingMovementId);
  if(!row) return;

  const epiNome=$('movEditEpi').value.trim();
  const epi=epiCatalog.find(x=>normalize(x.nome)===normalize(epiNome));
  const qtd=Number($('movEditQtd').value);
  const resp=$('movEditResp').value.trim();
  const colNome=$('movEditColab').value.trim();

  if(!epi){
    $('movementEditMsg').textContent='Selecione um EPI / item já cadastrado.';
    return;
  }
  if(!$('movEditData').value||!Number.isInteger(qtd)||qtd<1||!resp){
    $('movementEditMsg').textContent='Confira data, quantidade e responsável.';
    return;
  }

  const col=(colNome&&colNome!=='Bolsa Reserva')?findCollaborator(colNome):null;
  const payload={
    data:$('movEditData').value,
    colaborador_id:col?.id||null,
    colaborador_nome_informado:colNome||null,
    epi_id:epi.id,
    epi_nome_original:epi.nome,
    quantidade:qtd,
    ca:$('movEditCa').value.trim()||'N/A',
    tamanho:$('movEditTam').value.trim()||'N/A',
    responsavel:resp,
    observacao:$('movEditObs').value.trim()||null,
    updated_at:new Date().toISOString()
  };

  $('movementEditMsg').textContent='Salvando...';
  const {error}=await sb.from('movimentacoes_epi').update(payload).eq('id',editingMovementId);
  if(error){
    $('movementEditMsg').textContent=error.message;
    return;
  }

  closeMovementEdit();
  await loadAll(false);
}
$('movSearch').addEventListener('input',()=>{movPagina=1;renderMovs()});
['movFMes','movFSetor','movFEpi','movFResp'].forEach(id=>$(id)?.addEventListener('change',()=>{movPagina=1;renderMovs()}));
$('movRodape')?.addEventListener('click',e=>{
  const b=e.target.closest('[data-mov-pagina]');
  if(!b||b.disabled) return;
  movPagina=Number(b.dataset.movPagina)||1;
  renderMovs();
});
{
  let t=null;
  window.addEventListener('resize',()=>{clearTimeout(t);t=setTimeout(()=>{if(document.querySelector('.page[data-page-content="movimentacoes"].active')) renderMovs()},150)});
}
if($('movementEditClose')) $('movementEditClose').addEventListener('click',closeMovementEdit);
if($('movementEditCancel')) $('movementEditCancel').addEventListener('click',closeMovementEdit);
if($('movementEditSave')) $('movementEditSave').addEventListener('click',saveMovementEdit);
if($('movementEditModal')) $('movementEditModal').addEventListener('click',e=>{
  if(e.target===$('movementEditModal')) closeMovementEdit();
});

function renderColabs(){
  // Filtro por nome ignora acentos e maiúsculas ("goncalves" acha "Gonçalves").
  const semAcento=v=>normalize(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const filtro=semAcento($('colabSearch')?.value||'');
  const arr=collaborators.filter(c=>!filtro||semAcento(c.nome).includes(filtro)).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
  $('colabCards').innerHTML=arr.map(c=>{
    const nome=String(c.nome||'Colaborador').trim();
    const parts=nome.split(/\s+/).filter(Boolean);
    const initials=((parts[0]?.[0]||'')+(parts.length>1?(parts[parts.length-1]?.[0]||''):'')).toLocaleUpperCase('pt-BR')||'C';
    const ativo=c.ativo!==false;
    const afastado=c.afastado===true;
    const detalhe=[c.cargo,c.setor].filter(Boolean).join(' • ')||'Sem informações adicionais';
    const inativoTag=ativo?'':`<span class="collab-leave-tag is-off" title="Funcionário desativado"><i data-lucide="user-x" aria-hidden="true"></i>Desativado${c.desativado_desde?` ${esc(isoToBR(c.desativado_desde))}`:''}</span>`;
    const afastadoTag=afastado?`<span class="collab-leave-tag" title="Funcionário afastado"><i data-lucide="heart-pulse" aria-hidden="true"></i>Afastado${c.afastado_desde?` ${esc(isoToBR(c.afastado_desde))}`:''}</span>`:'';

    return `<article class="collab-card${ativo?'':' is-inactive'}${afastado?' is-afastado':''}${pode('colaboradores.consultar')?' is-clicavel':''}"${pode('colaboradores.consultar')?` data-colab-historico="${esc(c.id)}" tabindex="0" title="Ver histórico"`:''}>
      <div class="collab-avatar" aria-hidden="true">${esc(initials)}</div>
      <div class="collab-info">
        <strong title="${esc(nome)}">${esc(nome)}</strong>
        <div class="collab-name-row"><span title="${esc(detalhe)}">${esc(detalhe)}</span>${inativoTag||afastadoTag?`<div class="collab-tags">${inativoTag}${afastadoTag}</div>`:''}</div>
      </div>
      ${pode('colaboradores.editar','colaboradores.desativar','colaboradores.excluir')?`<span class="epi-card-action-btn collab-menu-btn" role="button" tabindex="0" data-colab-menu="${esc(c.id)}" aria-haspopup="menu" aria-expanded="false" title="Opções" aria-label="Opções do funcionário"><i data-lucide="ellipsis" aria-hidden="true"></i></span>`:''}
    </article>`;
  }).join('')||`<div class="empty">${filtro?'Nenhum colaborador encontrado com esse nome.':'Nenhum colaborador.'}</div>`;
  refreshIcons();
}

// Cadastro de funcionário: o mesmo formulário serve para novo e para editar.
let editingColabId=null;
function onlyDigits(v){return String(v||'').replace(/\D+/g,'')}
function formatCpf(v){
  const d=onlyDigits(v).slice(0,11);
  if(d.length<=3) return d;
  if(d.length<=6) return `${d.slice(0,3)}.${d.slice(3)}`;
  if(d.length<=9) return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6)}`;
  return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}`;
}
function validCpf(d){
  if(!/^\d{11}$/.test(d)||/^(\d)\1{10}$/.test(d)) return false;
  const digit=n=>{let s=0;for(let i=0;i<n;i++) s+=Number(d[i])*(n+1-i);const r=(s*10)%11;return r===10?0:r};
  return digit(9)===Number(d[9])&&digit(10)===Number(d[10]);
}
function setColabMode(simplificado){
  $('colabSimplificado').checked=simplificado;
  $('colabEditGrid').classList.toggle('is-simplificado',simplificado);
  document.querySelectorAll('[data-colab-padrao]').forEach(el=>{el.hidden=simplificado});
  $('colabEditNote').textContent=simplificado
    ?'No cadastro simplificado bastam CPF e nome. Os demais dados podem ser completados depois no cadastro padrão.'
    :'No cadastro padrão, CPF, nome, matrícula e data de admissão são obrigatórios.';
}
function setColabMsg(text,isError=false){
  $('colabEditMsg').textContent=text;
  $('colabEditMsg').classList.toggle('is-error',isError);
}
function fillColabForm(c){
  $('colabCpf').value=formatCpf(c?.cpf||'');
  $('colabNome').value=c?.nome||'';
  $('colabMatricula').value=c?.matricula||'';
  $('colabAdmissao').value=c?.data_admissao||'';
  $('colabCargo').value=c?.cargo||'';
  $('colabSetor').value=c?.setor||'';
  $('colabFuncao').value=c?.funcao||'';
  $('colabNaoUsaEpi').checked=c?.nao_usa_epi===true;
  // Situação do funcionário: só aparece quando está afastado e/ou desativado.
  const afastado=c?.afastado===true, inativo=Boolean(c)&&c.ativo===false;
  $('colabAfastadoBadge').hidden=!afastado;
  $('colabDesativadoBadge').hidden=!inativo;
  $('colabStatusBadges').hidden=!afastado&&!inativo;
  $('colabAfastadoDesde').value=afastado?(c.afastado_desde||''):'';
  $('colabDesativadoDesde').value=inativo?(c.desativado_desde||''):'';
}
function openColabEdit(id=null){
  if(!pode(id?'colaboradores.editar':'colaboradores.cadastrar')) return;
  const c=id?collaborators.find(x=>x.id===id):null;
  if(id&&!c) return;
  editingColabId=c?.id||null;
  $('colabEditKicker').textContent=c?'EDITAR FUNCIONÁRIO':'NOVO FUNCIONÁRIO';
  $('colabEditTitle').textContent=c?c.nome:'Cadastro de funcionário';
  $('colabEditSaveNew').hidden=Boolean(c);
  for(const [list,key] of [['dlColabCargo','cargo'],['dlColabSetor','setor'],['dlColabFuncao','funcao']]){
    $(list).innerHTML=valoresSemRepetir(key).map(v=>`<option value="${esc(v)}">`).join('');
  }
  fillColabForm(c);
  setColabMode(c?.cadastro_simplificado===true);
  setColabMsg('');
  $('colabEditModal').classList.remove('hidden');
  refreshIcons();
  $('colabCpf').focus();
}
function closeColabEdit(){
  editingColabId=null;
  $('colabEditModal')?.classList.add('hidden');
}
// Sugestões de cargo / setor / função sem repetidos: junta o que só muda em
// maiúscula, acento ou espaço e mostra a forma mais usada.
const chaveTexto=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function valoresSemRepetir(key){
  const grupos=new Map();
  collaborators.forEach(c=>{const v=String(c[key]||'').trim();if(!v)return;const k=chaveTexto(v);const g=grupos.get(k)||new Map();g.set(v,(g.get(v)||0)+1);grupos.set(k,g)});
  return [...grupos.values()].map(g=>[...g.entries()].sort((a,b)=>b[1]-a[1])[0][0]).sort((a,b)=>a.localeCompare(b,'pt-BR'));
}
// Distância de edição pequena (até 2 letras, ou 1 em textos curtos) = provável erro de digitação.
function distancia(a,b){
  const m=a.length,n=b.length; if(Math.abs(m-n)>2) return 9;
  let ant=Array.from({length:n+1},(_,j)=>j);
  for(let i=1;i<=m;i++){const atual=[i];for(let j=1;j<=n;j++) atual[j]=Math.min(ant[j]+1,atual[j-1]+1,ant[j-1]+(a[i-1]===b[j-1]?0:1));ant=atual}
  return ant[n];
}
function valorParecido(texto,key){
  const k=chaveTexto(texto); if(!k) return null;
  const outros=valoresSemRepetir(key);
  if(outros.some(v=>chaveTexto(v)===k)) return outros.find(v=>chaveTexto(v)===k)!==texto.trim()?outros.find(v=>chaveTexto(v)===k):null;
  const limite=k.length<=6?1:2;
  return outros.map(v=>[v,distancia(k,chaveTexto(v))]).filter(([,d])=>d<=limite).sort((a,b)=>a[1]-b[1])[0]?.[0]||null;
}

async function saveColab(keepOpen=false){
  if(!pode('colaboradores.cadastrar','colaboradores.editar')) return;
  const simplificado=$('colabSimplificado').checked;
  const cpf=onlyDigits($('colabCpf').value);
  const nome=$('colabNome').value.trim();
  const matricula=$('colabMatricula').value.trim();
  const admissao=$('colabAdmissao').value;
  if(!validCpf(cpf)) return setColabMsg('CPF inválido. Confira os 11 dígitos.',true);
  if(!nome) return setColabMsg('Informe o nome do funcionário.',true);
  if(!simplificado&&!matricula) return setColabMsg('Informe a matrícula.',true);
  if(!simplificado&&!admissao) return setColabMsg('Informe a data de admissão.',true);
  if(collaborators.some(x=>x.id!==editingColabId&&normalize(x.nome)===normalize(nome))) return setColabMsg('Já existe um funcionário com esse nome.',true);
  if(collaborators.some(x=>x.id!==editingColabId&&x.cpf===cpf)) return setColabMsg('Esse CPF já está cadastrado em outro funcionário.',true);
  // Cargo, setor e função quase iguais a um que já existe ("Motorist
  // Carreteiro"): oferece trocar pelo que já está cadastrado.
  for(const [id,key,rot] of [['colabCargo','cargo','Cargo'],['colabSetor','setor','Setor'],['colabFuncao','funcao','Função']]){
    const certo=valorParecido($(id).value,key);
    if(certo&&confirm(`${rot} "${$(id).value.trim()}" é parecido com "${certo}", que já está cadastrado.\n\nUsar "${certo}"?`)) $(id).value=certo;
  }

  const payload={
    cpf,nome,
    cadastro_simplificado:simplificado,
    nao_usa_epi:$('colabNaoUsaEpi').checked,
    matricula:matricula||null,
    data_admissao:admissao||null,
    cargo:$('colabCargo').value.trim()||null,
    setor:$('colabSetor').value.trim()||null,
    funcao:$('colabFuncao').value.trim()||null,
    updated_at:new Date().toISOString()
  };
  const editing=editingColabId?collaborators.find(x=>x.id===editingColabId):null;
  if(editing?.afastado===true) payload.afastado_desde=$('colabAfastadoDesde').value||null;
  if(editing&&editing.ativo===false) payload.desativado_desde=$('colabDesativadoDesde').value||null;
  const buttons=[$('colabEditSave'),$('colabEditSaveNew')];
  buttons.forEach(b=>{b.disabled=true});
  setColabMsg('Salvando...');
  try{
    const {error}=editingColabId
      ?await sb.from('colaboradores').update(payload).eq('id',editingColabId)
      :await sb.from('colaboradores').insert({...payload,ativo:true,origem:'Site Gestão EPI'});
    if(error){
      setColabMsg(error.code==='23505'?'Esse CPF já está cadastrado em outro funcionário.':error.message,true);
      return;
    }
    await loadAll(false);
    if(keepOpen){
      const manterSimplificado=simplificado;
      openColabEdit(null);
      setColabMode(manterSimplificado);
      setColabMsg(`${nome} salvo. Pode cadastrar o próximo.`);
    }else{
      closeColabEdit();
    }
  }finally{
    buttons.forEach(b=>{b.disabled=false});
  }
}

// Menu dos três pontinhos do card: alterar, termo (ativo só com termo assinado no celular),
// desativar/reativar e excluir.
let colabMenuId=null;
let colabMenuTrigger=null;
function closeColabMenu(){
  $('colabMenu').classList.add('hidden');
  colabMenuTrigger?.setAttribute('aria-expanded','false');
  colabMenuId=null;
  colabMenuTrigger=null;
}
function openColabMenu(trigger){
  const c=collaborators.find(x=>x.id===trigger.dataset.colabMenu);
  if(!c) return;
  if(colabMenuId===c.id){closeColabMenu();return}
  closeColabMenu();
  colabMenuId=c.id;
  colabMenuTrigger=trigger;
  trigger.setAttribute('aria-expanded','true');
  const ativo=c.ativo!==false;
  const toggle=$('colabMenu').querySelector('[data-colab-action="ativo"]');
  toggle.querySelector('span').textContent=ativo?'Desativar funcionário':'Reativar funcionário';
  toggle.querySelector('i,svg').outerHTML=`<i data-lucide="${ativo?'user-x':'user-check'}" aria-hidden="true"></i>`;
  const termo=$('colabMenu').querySelector('[data-colab-action="termo"]');
  termo.disabled=!window.EPI_TERMO?.temTermo(c.id);
  termo.title=termo.disabled?'Ainda não assinou o termo no celular':'';
  const leave=$('colabMenu').querySelector('[data-colab-action="afastar"]');
  leave.querySelector('span').textContent=c.afastado===true?'Encerrar afastamento':'Afastar funcionário';
  const menu=$('colabMenu');
  menu.querySelector('[data-colab-action="editar"]').hidden=!pode('colaboradores.editar');
  menu.querySelector('[data-colab-action="afastar"]').hidden=!pode('colaboradores.editar');
  menu.querySelector('[data-colab-action="ativo"]').hidden=!pode('colaboradores.desativar');
  menu.querySelector('[data-colab-action="excluir"]').hidden=!pode('colaboradores.excluir');
  menu.classList.remove('hidden');
  refreshIcons();
  const r=trigger.getBoundingClientRect();
  const w=menu.offsetWidth, h=menu.offsetHeight;
  const left=Math.max(8,Math.min(r.right-w,window.innerWidth-w-8));
  const top=r.bottom+6+h>window.innerHeight-8?Math.max(8,r.top-h-6):r.bottom+6;
  menu.style.left=`${left}px`;
  menu.style.top=`${top}px`;
  menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
}
async function toggleColabActive(c){
  const ativo=c.ativo!==false;
  if(ativo&&!confirm(`Desativar ${c.nome}? Ele deixa de aparecer na lista de colaboradores dos lançamentos, mas o histórico continua.`)) return;
  const {error}=await sb.from('colaboradores').update({ativo:!ativo,desativado_desde:ativo?todayLocal():null,updated_at:new Date().toISOString()}).eq('id',c.id);
  if(error){alert(error.message);return}
  await loadAll(false);
}
// Afastamento: o funcionário continua ativo e com o histórico; só fica marcado.
async function toggleColabLeave(c){
  const afastado=c.afastado===true;
  if(!afastado&&!confirm(`Afastar ${c.nome} a partir de hoje?`)) return;
  if(afastado&&!confirm(`Encerrar o afastamento de ${c.nome}?`)) return;
  const {error}=await sb.from('colaboradores').update({afastado:!afastado,afastado_desde:afastado?null:todayLocal(),updated_at:new Date().toISOString()}).eq('id',c.id);
  if(error){alert(error.message);return}
  await loadAll(false);
}
async function deleteColab(c){
  const usos=movements.filter(m=>m.colaborador_id===c.id).length;
  if(usos){
    alert(`${c.nome} tem ${usos} movimentação(ões) registrada(s). Para não perder esse histórico, use "Desativar funcionário" em vez de excluir.`);
    return;
  }
  if(!confirm(`Excluir ${c.nome} definitivamente?`)) return;
  const {error}=await sb.from('colaboradores').delete().eq('id',c.id);
  if(error){alert(error.message);return}
  await loadAll(false);
}

$('addColab').addEventListener('click',()=>openColabEdit(null));
$('colabSearch').addEventListener('input',renderColabs);
$('colabCards').addEventListener('click',e=>{
  const trigger=e.target.closest('[data-colab-menu]');
  if(trigger){e.stopPropagation();openColabMenu(trigger);return}
  // Clicar no cartão abre o histórico do funcionário.
  const card=e.target.closest('[data-colab-historico]');
  const c=card&&collaborators.find(x=>x.id===card.dataset.colabHistorico);
  if(c) window.EPI_HISTORICO?.abrir(c);
});
$('colabCards').addEventListener('keydown',e=>{
  const trigger=e.target.closest('[data-colab-menu]');
  if(trigger&&(e.key==='Enter'||e.key===' ')){e.preventDefault();openColabMenu(trigger);return}
  const card=e.target.closest('[data-colab-historico]');
  if(card&&e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();card.click()}
});
$('colabMenu').addEventListener('click',async e=>{
  const item=e.target.closest('[data-colab-action]');
  if(!item||item.disabled) return;
  const c=collaborators.find(x=>x.id===colabMenuId);
  const trigger=colabMenuTrigger;
  closeColabMenu();
  if(!c) return;
  if(item.dataset.colabAction==='editar') openColabEdit(c.id);
  if(item.dataset.colabAction==='termo') return window.EPI_TERMO?.abrir(c);
  if(item.dataset.colabAction==='afastar') await toggleColabLeave(c);
  if(item.dataset.colabAction==='ativo') await toggleColabActive(c);
  if(item.dataset.colabAction==='excluir') await deleteColab(c);
  if(item.dataset.colabAction==='editar') return;
  trigger?.focus?.();
});
document.addEventListener('click',e=>{
  if(colabMenuId&&!e.target.closest('#colabMenu')&&!e.target.closest('[data-colab-menu]')) closeColabMenu();
});
window.addEventListener('resize',()=>{if(colabMenuId) closeColabMenu()});
document.addEventListener('scroll',()=>{if(colabMenuId) closeColabMenu()},true);
$('colabSimplificado').addEventListener('change',e=>setColabMode(e.target.checked));
$('colabCpf').addEventListener('input',e=>{e.target.value=formatCpf(e.target.value)});
$('colabEditSave').addEventListener('click',()=>saveColab(false));
$('colabEditSaveNew').addEventListener('click',()=>saveColab(true));
$('colabEditCancel').addEventListener('click',closeColabEdit);
$('colabEditClose').addEventListener('click',closeColabEdit);
$('colabEditModal').addEventListener('click',e=>{if(e.target===$('colabEditModal')) closeColabEdit()});

function epiVariantCount(epiId){
  return epiVariants.filter(v=>v.epi_id===epiId && v.ativo!==false).length;
}
function epiCardIcon(epi){
  const text=normalize(`${epi?.nome||''} ${epi?.categoria||''}`);

  // Ícones específicos por item
  if(/\bcones?\b/.test(text)) return 'traffic-cone';
  if(/fita zebrada/.test(text)) return 'construction';
  if(/placas? de sinalização|placas? de sinalizacao/.test(text)) return 'signpost';
  if(/filtros? vo\/ga|filtros? vo\/go|filtro respiratório|filtro respiratorio/.test(text)) return 'filter';
  if(/óculos de ampla visão|oculos de ampla visao/.test(text)) return 'scan-eye';
  if(/protetor solar/.test(text)) return 'sun';
  if(/pilha grande/.test(text)) return 'battery';
  if(/creme protetor/.test(text)) return 'hand-heart';
  if(/calço de borracha|calco de borracha/.test(text)) return 'triangle';
  if(/suportes? e batoques?/.test(text)) return 'boxes';

  // Categorias / famílias
  if(/capacete|cabeça|cabeca/.test(text)) return 'hard-hat';
  if(/luva|mão|mao/.test(text)) return 'hand';
  if(/óculos|oculos|viseira|visual/.test(text)) return 'glasses';
  if(/protetor auditivo|auricular|ouvido/.test(text)) return 'ear';
  if(/bota|calçado|calcado|sapato/.test(text)) return 'footprints';
  if(/máscara|mascara|respirador/.test(text)) return 'shield-plus';
  if(/cinto|talabarte|trava queda|trava-quedas|altura/.test(text)) return 'shield-check';
  if(/capa|chuva|impermeável|impermeavel/.test(text)) return 'cloud-rain';
  if(/macacão|macacao|uniforme|vestimenta|colete/.test(text)) return 'shirt';
  if(/lanterna/.test(text)) return 'flashlight';
  if(/pilha|bateria/.test(text)) return 'battery';
  if(/sinalização|sinalizacao/.test(text)) return 'signpost';
  if(/creme/.test(text)) return 'hand-heart';

  return 'package-check';
}
function epiCardManufacturers(epiId){
  const names=unique(
    epiVariants
      .filter(v=>v.epi_id===epiId && v.ativo!==false)
      .map(v=>String(v.fabricante||'').trim())
      .filter(Boolean)
  );
  if(!names.length) return '';
  return names.length===1 ? names[0] : `${names[0]} +${names.length-1}`;
}
function epiCardHasValidCa(epiId){
  return epiVariants.some(v=>{
    if(v.epi_id!==epiId||v.ativo===false) return false;
    return String(v.situacao||'').toLocaleUpperCase('pt-BR').includes('VÁLID');
  });
}
function epiCardHasInvalidCa(epiId){
  return epiVariants.some(v=>{
    if(v.epi_id!==epiId||v.ativo===false) return false;
    const status=String(v.situacao||'').toLocaleUpperCase('pt-BR');
    return status.includes('VENC')||status.includes('CANCEL')||status.includes('SUSP');
  });
}
function renderEpis(){
  $('epiCards').innerHTML=epiCatalog.slice().sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')).map(c=>{
    const count=epiVariantCount(c.id);
    const fabricante=epiCardManufacturers(c.id);
    const hasValid=epiCardHasValidCa(c.id);
    const hasInvalid=epiCardHasInvalidCa(c.id);
    const icon=epiCardIcon(c);
    const stateClass=hasValid?'has-valid':(hasInvalid?'has-invalid':(count?'has-ca':'no-ca'));
    const allCi=count>0&&epiVariants.filter(v=>v.epi_id===c.id&&v.ativo!==false).every(v=>isCiCode(v.ca));
    const caLabel=`${count} ${allCi?(count===1?'C.I.':'C.I.s'):(count===1?'C.A.':'C.A.s')}`;

    return `<button class="mini-card epi-card ${stateClass}" type="button" data-epi-id="${esc(c.id)}">
      <span class="epi-card-accent" aria-hidden="true"></span>

      <div class="epi-card-topline">
        <div class="epi-card-icon" aria-hidden="true"><i data-lucide="${icon}"></i></div>

        <div class="epi-card-copy">
          <strong title="${esc(c.nome)}">${esc(c.nome)}</strong>
          <span class="epi-card-category">${esc(c.categoria||'Categoria não informada')}</span>
        </div>

        <div class="epi-card-head-actions">
          <span class="epi-card-ca-count">
            ${(hasValid||hasInvalid)?'<span class="epi-card-status-dot" aria-hidden="true"></span>':''}
            ${esc(caLabel)}
          </span>
          ${pode('epis.editar','epis.excluir')?`
            <span class="epi-card-action-btn epi-card-edit-btn"${pode('epis.editar')?'':' hidden'} role="button" tabindex="0" data-epi-edit="${esc(c.id)}" title="Editar item" aria-label="Editar item"><i data-lucide="pencil" aria-hidden="true"></i></span>
            <span class="epi-card-action-btn epi-card-delete-btn"${pode('epis.excluir')?'':' hidden'} role="button" tabindex="0" data-epi-delete="${esc(c.id)}" title="Excluir item" aria-label="Excluir item"><i data-lucide="trash-2" aria-hidden="true"></i></span>
          `:''}
        </div>
      </div>

      <div class="epi-card-meta">
        <span class="epi-card-maker" title="${esc(fabricante||'Nenhum fabricante vinculado')}">
          <i data-lucide="building-2" aria-hidden="true"></i>
          ${esc(fabricante||'Nenhum fabricante vinculado')}
        </span>
        <span class="epi-card-open">
          Abrir ficha
          <i data-lucide="arrow-up-right" aria-hidden="true"></i>
        </span>
      </div>
    </button>`;
  }).join('')||'<div class="empty">Nenhum EPI.</div>';
  renderEpiTabela();
  refreshIcons();
}

// ===== Aba EPIs (PC): tabela com foto, C.A., saldo, mínimo, situação e
// última entrada. Saldo vem de epi_stock_por_item (o mesmo do Estoque); a
// última entrada é a data mais recente entre NF-e e entradas manuais.
let epiEstoque=null, epiEstoqueEm=0, epiEstoqueCarregando=false, epiTabPagina=1;
// Seta da coluna Variações: qual C.A. cada linha está mostrando (sem valor =
// visão do item inteiro) e o saldo por C.A. já consultado (epi_stock_por_ca).
const epiTabCaSel=new Map(), epiCaSaldo=new Map();
function epiCaNorm(ca){ const t=String(ca||'').trim(); return /^CI-/i.test(t)?t.toUpperCase():t.replace(/\D+/g,'').replace(/^0+/,''); }
function epiModelos(id){
  const valido=v=>String(v.situacao||'').toLocaleUpperCase('pt-BR').includes('VÁLID');
  return epiVariants.filter(v=>v.epi_id===id&&v.ativo!==false)
    .sort((a,b)=>(valido(b)-valido(a))||String(b.updated_at||'').localeCompare(String(a.updated_at||'')));
}
async function carregarSaldoPorCa(id){
  if(epiCaSaldo.has(id)) return;
  epiCaSaldo.set(id,null); // carregando
  const {data,error}=await sb.rpc('epi_stock_por_ca',{p_epi:id});
  if(error){ console.warn('[EPIs] saldo por C.A.',error); epiCaSaldo.delete(id); return; }
  epiCaSaldo.set(id,new Map((data||[]).map(r=>[epiCaNorm(r.ca),Number(r.saldo)||0])));
  renderEpiTabela();
}
async function carregarEpiEstoque(){
  if(epiEstoqueCarregando||!pode('epis.consultar','estoque.consultar')) return;
  epiEstoqueCarregando=true;
  try{
    const [itens,mins,manuais,notas]=await Promise.all([
      sb.rpc('epi_stock_por_item',{p_busca:''}),
      sb.from('epis').select('id,estoque_minimo'),
      sb.from('estoque_entradas_manuais').select('epi_id,data,ca'),
      sb.from('nfe_entrada_itens').select('epi_id,ca_detectado,nfe_entradas!inner(data_emissao,status)').not('epi_id','is',null).eq('nfe_entradas.status','entrada')
    ]);
    const e={saldo:new Map(),minimo:new Map(),ultima:new Map(),ultimaCa:new Map(),tams:new Map()};
    (itens.data||[]).forEach(r=>e.saldo.set(r.epi_id,Number(r.saldo)||0));
    // Botas (estoque na Sala de Novos): quantidade de cada C.A. e tamanho.
    const botas=(itens.data||[]).filter(r=>r.tam_zerados!=null).map(r=>r.epi_id);
    const tams=await Promise.all(botas.map(id=>sb.rpc('epi_stock_por_tamanho',{p_epi:id})));
    botas.forEach((id,k)=>{ if(!tams[k].error) e.tams.set(id,tams[k].data||[]); });
    (mins.data||[]).forEach(r=>{ if(r.estoque_minimo!=null) e.minimo.set(r.id,Number(r.estoque_minimo)); });
    const marcarEm=(mapa,id,d)=>{ if(!id||!d) return; const iso=String(d).slice(0,10); if(!mapa.has(id)||mapa.get(id)<iso) mapa.set(id,iso); };
    const marcar=(id,d,ca)=>{ marcarEm(e.ultima,id,d); if(ca) marcarEm(e.ultimaCa,id+'|'+epiCaNorm(ca),d); };
    (manuais.data||[]).forEach(r=>marcar(r.epi_id,r.data,r.ca));
    (notas.data||[]).forEach(r=>marcar(r.epi_id,r.nfe_entradas?.data_emissao,r.ca_detectado));
    [itens,mins,manuais,notas].forEach(r=>{ if(r.error) console.warn('[EPIs] estoque',r.error); });
    epiEstoque=e; epiEstoqueEm=Date.now();
  }catch(err){ console.warn('[EPIs] estoque',err); }
  finally{ epiEstoqueCarregando=false; }
  renderEpiTabela();
}
// Bota: Crítico se algum tamanho zerou, Acabando se algum chegou no mínimo por tamanho.
function epiSituacaoTam(rows){
  const fmtT=r=>`${r.tamanho||'único'}${rows.some(x=>x.ca!==r.ca)?' (CA '+r.ca+')':''}`;
  const zerou=rows.filter(r=>Number(r.quantidade)<=0), baixo=rows.filter(r=>Number(r.quantidade)>0&&r.minimo!=null&&Number(r.quantidade)<=r.minimo);
  if(zerou.length) return {k:'critico',t:'Crítico',d:'Acabou: tam. '+zerou.map(fmtT).join(', ')+(baixo.length?' · Acabando: '+baixo.map(r=>fmtT(r)+' ('+r.quantidade+')').join(', '):'')};
  if(baixo.length) return {k:'atencao',t:'Acabando',d:'Acabando: tam. '+baixo.map(r=>fmtT(r)+' ('+r.quantidade+')').join(', ')};
  return null;
}
function epiSituacao(id){
  if(!epiEstoque) return null;
  if(!epiEstoque.saldo.has(id)) return {k:'sem',t:'Sem estoque'};
  const s=epiEstoque.saldo.get(id), m=epiEstoque.minimo.get(id);
  const rows=epiEstoque.tams.get(id);
  if(rows&&rows.length&&s>0){ const t=epiSituacaoTam(rows); if(t) return t; }
  if(s<=0||(m!=null&&s<m)) return {k:'critico',t:'Crítico'};
  if(m!=null&&s<=m*1.5) return {k:'atencao',t:'Atenção'};
  return {k:'ok',t:'Em dia'};
}
function epiCaPrincipal(id){
  const ativos=epiVariants.filter(v=>v.epi_id===id&&v.ativo!==false);
  const valido=v=>String(v.situacao||'').toLocaleUpperCase('pt-BR').includes('VÁLID');
  const ord=ativos.slice().sort((a,b)=>(valido(b)-valido(a))||String(b.updated_at||'').localeCompare(String(a.updated_at||'')));
  return {v:ord[0]||null,total:ativos.length,foto:(ord.find(v=>v.imagem_path)||{}).imagem_path||null};
}
function epiTabPorPagina(){
  const wrap=document.querySelector('.epi-tab-wrap');
  const topo=wrap&&wrap.offsetParent?wrap.getBoundingClientRect().top:200;
  return Math.max(8,Math.floor((window.innerHeight-topo-38-50-16)/46));
}
function renderEpiTabela(){
  const body=$('epiTabBody'); if(!body) return;
  const abertaEpis=!!document.querySelector('.page[data-page-content="epis"].active');
  if(abertaEpis&&(!epiEstoque||Date.now()-epiEstoqueEm>30000)) carregarEpiEstoque();
  // Filtro de categoria
  const selCat=$('epiTabCat');
  if(selCat){
    const atual=selCat.value;
    const cats=[...new Set(epiCatalog.map(c=>String(c.categoria||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    selCat.innerHTML='<option value="">Categoria</option>'+cats.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
    selCat.value=cats.includes(atual)?atual:'';
    selCat.classList.toggle('tem-valor',!!selCat.value);
  }
  $('epiTabSit')?.classList.toggle('tem-valor',!!$('epiTabSit').value);
  const q=normalize($('epiTabBusca')?.value||''), cat=selCat?.value||'', sit=$('epiTabSit')?.value||'';
  const fmt=n=>new Intl.NumberFormat('pt-BR').format(n);
  // Itens com mais de um C.A. ativo vêm primeiro (depois por nome); os filtros continuam valendo.
  const variosCa=id=>epiModelos(id).length>1?0:1;
  const linhas=epiCatalog.slice().sort((a,b)=>variosCa(a.id)-variosCa(b.id)||a.nome.localeCompare(b.nome,'pt-BR')).map(c=>({c,ca:epiCaPrincipal(c.id),s:epiSituacao(c.id)}))
    .filter(({c,ca,s})=>{
      if(cat&&String(c.categoria||'').trim()!==cat) return false;
      if(sit&&s?.k!==sit) return false;
      if(!q) return true;
      const cas=epiVariants.filter(v=>v.epi_id===c.id).map(v=>v.ca).join(' ');
      return normalize(`${c.nome} ${c.categoria||''} ${cas}`).includes(q);
    });
  const porPag=epiTabPorPagina();
  const paginas=Math.max(1,Math.ceil(linhas.length/porPag));
  if(epiTabPagina>paginas) epiTabPagina=paginas;
  const daPagina=linhas.slice((epiTabPagina-1)*porPag,epiTabPagina*porPag);
  body.innerHTML=daPagina.map(({c,ca,s})=>{
    let saldo=epiEstoque?.saldo.get(c.id), min=epiEstoque?.minimo.get(c.id), ult=epiEstoque?.ultima.get(c.id);
    let caV=ca.v, foto=ca.foto, varTxt=ca.total?`<span class="epi-tab-var">${ca.total}</span>`:'<span class="epi-tab-var is-vazio">—</span>';
    // Seta da coluna Variações: a linha mostra um C.A. específico (foto, código,
    // saldo, situação e última entrada daquele modelo). Sem seleção = item inteiro.
    const modelos=epiModelos(c.id), sel=epiTabCaSel.get(c.id);
    const modelo=sel!=null?modelos[sel]:null;
    if(modelo){
      const k=epiCaNorm(modelo.ca), saldos=epiCaSaldo.get(c.id);
      caV=modelo; foto=modelo.imagem_path||null;
      saldo=saldos?(saldos.has(k)?saldos.get(k):undefined):null;
      ult=epiEstoque?.ultimaCa.get(c.id+'|'+k);
      s=saldos===null||saldos===undefined?null:saldo==null?{k:'sem',t:'Sem estoque'}:saldo<=0?{k:'critico',t:'Crítico'}:{k:'ok',t:'Em dia'};
      const tamCa=(epiEstoque?.tams.get(c.id)||[]).filter(r=>epiCaNorm(r.ca)===k);
      if(s&&saldo>0&&tamCa.length) s=epiSituacaoTam(tamCa)||s;
      varTxt=`<span class="epi-tab-var is-modelo" title="Mostrando o modelo ${sel+1} de ${modelos.length}">${sel+1}/${modelos.length}</span>`;
    }
    // A seta aparece em todas as linhas (números alinhados); sem outro modelo ativo fica apagada.
    const seta=modelos.length>1
      ?`<button type="button" class="epi-tab-var-prox" data-epi-var-prox="${esc(c.id)}" title="${modelo?(sel+1<modelos.length?'Próximo modelo':'Voltar ao item inteiro'):'Ver cada modelo (C.A.)'}" aria-label="Trocar o modelo mostrado"><i data-lucide="chevron-right" aria-hidden="true"></i></button>`
      :`<button type="button" class="epi-tab-var-prox" disabled title="Só um modelo (C.A.) ativo" aria-label="Só um modelo ativo"><i data-lucide="chevron-right" aria-hidden="true"></i></button>`;
    const caTxt=caV?`${isCiCode(caV.ca)?'':'CA '}${esc(caV.ca)}`:'<span class="epi-tab-vazio">Sem C.A.</span>';
    return `<tr data-epi-id="${esc(c.id)}"${modelo?' class="is-modelo"':''}>
      <td class="foto"><span class="epi-tab-foto"${foto?` data-foto="${esc(foto)}"`:''}><i data-lucide="${epiCardIcon(c)}" aria-hidden="true"></i></span></td>
      <td><strong class="epi-tab-nome" title="${esc(c.nome)}">${esc(c.nome)}</strong></td>
      <td>${caTxt}</td>
      <td class="var"><span class="epi-tab-var-box">${varTxt}${seta}</span></td>
      <td class="num">${saldo===null?'<span class="epi-tab-vazio">…</span>':saldo==null?'<span class="epi-tab-vazio">—</span>':`<b class="epi-tab-saldo${saldo<=0?' is-zero':''}">${fmt(saldo)}</b>`}</td>
      <td class="num">${min==null?'<span class="epi-tab-vazio" title="Sem estoque mínimo cadastrado">—</span>':fmt(min)}</td>
      <td>${s?`<span class="epi-sit epi-sit--${s.k}"${s.d?` title="${esc(s.d)}"`:''}>${s.t}</span>`:'<span class="epi-tab-vazio">…</span>'}</td>
      <td>${ult?ult.split('-').reverse().join('/'):'<span class="epi-tab-vazio">—</span>'}</td>
      <td class="acao"><div class="table-action-group">
        <button class="btn movement-action-btn epi-tab-prontuario" type="button" title="Abrir prontuário" aria-label="Abrir prontuário"><i data-lucide="file-text" aria-hidden="true"></i></button>
        <button class="btn movement-action-btn movement-edit-btn" type="button"${trava(pode('epis.editar'))} data-epi-edit="${esc(c.id)}" title="Editar item" aria-label="Editar item"><i data-lucide="pencil" aria-hidden="true"></i></button>
        <button class="btn movement-action-btn movement-delete-btn" type="button"${trava(pode('epis.excluir'))} data-epi-delete="${esc(c.id)}" title="Excluir item" aria-label="Excluir item"><i data-lucide="trash-2" aria-hidden="true"></i></button>
      </div></td></tr>`;
  }).join('')||'<tr><td colspan="9" class="epi-tab-nada">Nenhum EPI encontrado.</td></tr>';
  // Última página mais curta: completa com linhas vazias para a tabela manter o mesmo tamanho.
  if(paginas>1&&daPagina.length&&daPagina.length<porPag) body.insertAdjacentHTML('beforeend',('<tr class="epi-tab-vaga" aria-hidden="true">'+'<td></td>'.repeat(9)+'</tr>').repeat(porPag-daPagina.length));
  // Rodapé com páginas (mesmo de Movimentações)
  const rod=$('epiTabRodape');
  if(rod){
    rod.hidden=false;
    let ini=Math.max(1,epiTabPagina-2); const fim=Math.min(paginas,ini+4); ini=Math.max(1,fim-4);
    let nums=''; for(let p=ini;p<=fim;p++) nums+=`<button type="button" class="g-employee-page${p===epiTabPagina?' is-current':''}" data-epi-pagina="${p}"${p===epiTabPagina?' aria-current="page"':''} aria-label="Página ${p}">${p}</button>`;
    rod.innerHTML=`<span class="g-employee-count">Exibindo ${fmt(daPagina.length)} de ${fmt(linhas.length)} ${linhas.length===1?'item':'itens'}</span>`+(paginas>1?`<nav class="g-employee-pagination" aria-label="Páginas">
      <button type="button" class="g-employee-page" data-epi-pagina="${epiTabPagina-1}"${epiTabPagina<=1?' disabled':''} aria-label="Página anterior"><i data-lucide="chevron-left"></i></button>${nums}
      <button type="button" class="g-employee-page" data-epi-pagina="${epiTabPagina+1}"${epiTabPagina>=paginas?' disabled':''} aria-label="Próxima página"><i data-lucide="chevron-right"></i></button></nav>`:'');
  }
  refreshIcons();
  // Fotos dos C.A.s (URL assinada, com cache), sem o fundo branco.
  body.querySelectorAll('.epi-tab-foto[data-foto]').forEach(async el=>{
    try{
      const path=el.dataset.foto;
      const src=epiFotoRecorte.get(path)||await variantImageUrl(path).then(u=>u&&recortarFundoBranco(u)).then(r=>{ if(r) epiFotoRecorte.set(path,r); return r; });
      if(src&&el.isConnected){ el.innerHTML=`<img src="${esc(src)}" alt="">`; el.classList.add('tem-foto'); }
    }catch(_){}
  });
}
// Tira o fundo branco/claro que encosta na borda da foto (preenchimento a
// partir das bordas), para o produto ficar "solto" no fundo escuro. Se a
// imagem não puder ser lida (CORS), devolve null e fica o ícone.
const epiFotoRecorte=new Map();
function recortarFundoBranco(url){
  return new Promise(res=>{
    const img=new Image(); img.crossOrigin='anonymous';
    img.onerror=()=>res(null);
    img.onload=()=>{
      try{
        const k=Math.min(1,120/Math.max(img.naturalWidth,img.naturalHeight));
        const w=Math.max(1,Math.round(img.naturalWidth*k)), h=Math.max(1,Math.round(img.naturalHeight*k));
        const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
        const ctx=cv.getContext('2d'); ctx.drawImage(img,0,0,w,h);
        const d=ctx.getImageData(0,0,w,h), px=d.data;
        // Foto que já vem sem fundo (PNG transparente): fica como está, só aparada.
        let transp=0; for(let i=3;i<px.length;i+=4) if(px[i]<250) transp++;
        const jaSemFundo=transp>w*h*0.02;
        const claro=i=>{ if(jaSemFundo) return false; const r=px[i],g=px[i+1],b=px[i+2]; return px[i+3]<20||(Math.min(r,g,b)>226&&Math.max(r,g,b)-Math.min(r,g,b)<24); };
        const vis=new Uint8Array(w*h), fila=[];
        const por=(x,y)=>{ const p=y*w+x; if(!vis[p]&&claro(p*4)){ vis[p]=1; fila.push(p); } };
        for(let x=0;x<w;x++){ por(x,0); por(x,h-1); }
        for(let y=0;y<h;y++){ por(0,y); por(w-1,y); }
        while(fila.length){ const p=fila.pop(), x=p%w, y=(p-x)/w; if(x>0)por(x-1,y); if(x<w-1)por(x+1,y); if(y>0)por(x,y-1); if(y<h-1)por(x,y+1); }
        for(let p=0;p<w*h;p++){
          if(vis[p]){ px[p*4+3]=0; continue; }
          // Borda suave: pixel claro encostado no fundo removido fica meio transparente.
          const x=p%w, y=(p-x)/w, i=p*4;
          const viz=(x>0&&vis[p-1])||(x<w-1&&vis[p+1])||(y>0&&vis[p-w])||(y<h-1&&vis[p+w]);
          if(viz&&Math.min(px[i],px[i+1],px[i+2])>190) px[i+3]=110;
        }
        ctx.putImageData(d,0,0);
        // Apara a sobra transparente: cada produto ocupa a célula inteira.
        let x0=w,y0=h,x1=-1,y1=-1;
        for(let p=0;p<w*h;p++) if(px[p*4+3]>40){ const x=p%w,y=(p-x)/w; if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; }
        if(x1<x0){ res(cv.toDataURL('image/png')); return; }
        const cw=x1-x0+1, ch=y1-y0+1, out=document.createElement('canvas'); out.width=cw; out.height=ch;
        out.getContext('2d').drawImage(cv,x0,y0,cw,ch,0,0,cw,ch);
        res(out.toDataURL('image/png'));
      }catch(_){ res(null); }
    };
    img.src=url;
  });
}
(()=>{
  const body=$('epiTabBody'); if(!body) return;
  body.addEventListener('click',e=>{
    const del=e.target.closest('[data-epi-delete]'); if(del){ e.stopPropagation(); deleteEpiCatalogItem(del.dataset.epiDelete); return; }
    const ed=e.target.closest('[data-epi-edit]'); if(ed){ e.stopPropagation(); openEpiCatalogEdit(ed.dataset.epiEdit); return; }
    // Seta da coluna Variações: o item inteiro já mostra o 1º modelo, então o
    // primeiro clique vai direto para o 2º → 3º → … → volta ao item inteiro.
    const prox=e.target.closest('[data-epi-var-prox]');
    if(prox){
      e.stopPropagation();
      const id=prox.dataset.epiVarProx, n=epiModelos(id).length, sel=epiTabCaSel.get(id);
      if(sel==null) { if(n>1) epiTabCaSel.set(id,1); } else if(sel+1<n) epiTabCaSel.set(id,sel+1); else epiTabCaSel.delete(id);
      if(epiTabCaSel.has(id)) carregarSaldoPorCa(id);
      renderEpiTabela();
      return;
    }
    // O prontuário abre só pelo botão da coluna Ação (clicar na linha não faz nada).
    const pr=e.target.closest('.epi-tab-prontuario'); const tr=pr&&pr.closest('tr[data-epi-id]'); if(tr) openEpiDetail(tr.dataset.epiId);
  });
  const refaz=()=>{ epiTabPagina=1; renderEpiTabela(); };
  $('epiTabBusca')?.addEventListener('input',refaz);
  $('epiTabCat')?.addEventListener('change',refaz);
  $('epiTabSit')?.addEventListener('change',refaz);
  $('epiTabNovo')?.addEventListener('click',()=>openEpiCatalogEdit(null));
  $('epiTabRodape')?.addEventListener('click',e=>{
    const b=e.target.closest('[data-epi-pagina]'); if(!b||b.disabled) return;
    epiTabPagina=Number(b.dataset.epiPagina)||1; renderEpiTabela();
  });
  let t=null; window.addEventListener('resize',()=>{ clearTimeout(t); t=setTimeout(()=>{ if(document.querySelector('.page[data-page-content="epis"].active')) renderEpiTabela(); },150); });
  // Entradas/saídas mudam o saldo: recarrega junto com os dados.
  window.addEventListener('epi:data-loaded',()=>{ epiEstoque=null; epiCaSaldo.clear(); if(document.querySelector('.page[data-page-content="epis"].active')) renderEpiTabela(); });
})();

async function deleteEpiCatalogItem(id){
  if(!pode('epis.excluir')) return;

  const epi=epiCatalog.find(x=>x.id===id);
  if(!epi) return;

  const linkedMovements=movements.filter(x=>x.epi_id===id).length;
  const linkedVariants=epiVariants.filter(x=>x.epi_id===id).length;

  if(linkedMovements>0){
    alert(`Não é possível excluir "${epi.nome}" porque existem ${linkedMovements} movimentação(ões) vinculada(s). Corrija/mescle o item ou remova essas movimentações antes de excluir o card.`);
    return;
  }

  const variantText=linkedVariants
    ? `\n\nOs ${linkedVariants} C.A.(s) vinculados também serão removidos.`
    : '';

  if(!confirm(`Excluir definitivamente o item "${epi.nome}"?${variantText}`)) return;

  const {error}=await sb.from('epis').delete().eq('id',id);
  if(error){
    alert(error.message);
    return;
  }

  if(selectedEpi?.id===id) closeEpiDetail();
  await loadAll(false);
}

// id null = novo item (botão "Adicionar EPI" da tabela).
function openEpiCatalogEdit(id){
  if(!pode(id?'epis.editar':'epis.cadastrar')) return;
  const novo=id==null;
  const epi=novo?{nome:'',categoria:''}:epiCatalog.find(x=>x.id===id);
  if(!epi) return;

  editingCatalogEpiId=novo?'__novo__':id;
  const card=$('epiCatalogEditModal');
  $('epiCatalogEditTag').textContent=novo?'NOVO ITEM':'CADASTRO DO ITEM';
  $('epiCatalogEditTitle').textContent=novo?'Adicionar EPI / Item':'Editar EPI / Item';
  $('epiCatalogEditSub').textContent=novo?'Cadastre o nome e a categoria. Os C.A.s entram depois, na ficha do item.':'Altere o nome canônico e a categoria do card.';
  mostrarFotoEdicao(novo?null:id,epi);
  card.querySelector('.data-edit-note').hidden=novo;
  $('epiCatalogEditSave').lastChild.textContent=novo?'Adicionar item':'Salvar item';
  $('epiCatalogEditNome').value=epi.nome||'';
  $('epiCatalogEditCategoria').value=epi.categoria||'';
  $('epiCatalogEditMsg').textContent='';
  $('epiCatalogEditModal').classList.remove('hidden');
  refreshIcons();
}

// Foto no editor do item: vai no quadradinho do ícone, sem o fundo branco
// (a mesma da tabela, do C.A. principal). Clicar no quadradinho troca a foto;
// a nova é gravada nesse C.A. ao salvar. Sem C.A. fica o ícone.
let epiEdFotoAlvo=null, epiEdFotoNova=null, epiEdFotoPreview=null;
function pintarFotoEdicao(src){
  const b=$('epiEdFoto'); if(!b) return;
  b.classList.add('tem-foto');
  b.innerHTML=`<img src="${src}" alt="">`;
  refreshIcons();
}
function mostrarFotoEdicao(id,epi){
  const b=$('epiEdFoto'); if(!b) return;
  if(epiEdFotoPreview){ URL.revokeObjectURL(epiEdFotoPreview); epiEdFotoPreview=null; }
  epiEdFotoNova=null; $('epiEdFotoInput').value='';
  const ca=id?epiCaPrincipal(id):null;
  epiEdFotoAlvo=ca?((ca.foto&&epiVariants.find(v=>v.epi_id===id&&v.imagem_path===ca.foto))||ca.v||null):null;
  b.disabled=!(currentIsAdmin===true&&epiEdFotoAlvo);
  b.title=b.disabled?(id&&!epiEdFotoAlvo?'Cadastre um C.A. para pôr foto':''):`Trocar foto (C.A. ${epiEdFotoAlvo.ca||''})`;
  b.classList.remove('tem-foto');
  b.innerHTML=`<i data-lucide="${id?epiCardIcon(epi):'hard-hat'}" aria-hidden="true"></i>`;
  refreshIcons();
  const path=epiEdFotoAlvo?.imagem_path;
  if(path){
    const pedido=id;
    Promise.resolve(epiFotoRecorte.get(path)||variantImageUrl(path).then(u=>u&&recortarFundoBranco(u)).then(r=>{ if(r) epiFotoRecorte.set(path,r); return r; }))
      .then(src=>{ if(src&&editingCatalogEpiId===pedido&&!epiEdFotoNova) pintarFotoEdicao(src); })
      .catch(()=>{});
  }
}
$('epiEdFoto')?.addEventListener('click',()=>{ if(!$('epiEdFoto').disabled) $('epiEdFotoInput').click(); });
$('epiEdFotoInput')?.addEventListener('change',async e=>{
  const file=e.target.files?.[0]; if(!file) return;
  if(!file.type.startsWith('image/')){ $('epiCatalogEditMsg').textContent='Escolha uma imagem.'; return; }
  if(file.size>8*1024*1024){ $('epiCatalogEditMsg').textContent='A imagem passa de 8 MB.'; return; }
  epiEdFotoNova=file;
  if(epiEdFotoPreview) URL.revokeObjectURL(epiEdFotoPreview);
  epiEdFotoPreview=URL.createObjectURL(file);
  let src=epiEdFotoPreview; try{ src=(await recortarFundoBranco(epiEdFotoPreview))||epiEdFotoPreview; }catch(_){}
  pintarFotoEdicao(src);
  $('epiCatalogEditMsg').textContent='Foto nova escolhida: grava ao salvar.';
});
async function gravarFotoEdicao(){
  if(!epiEdFotoNova||!epiEdFotoAlvo) return;
  const alvo=epiEdFotoAlvo, antiga=alvo.imagem_path;
  const file=await compressVariantImage(epiEdFotoNova);
  const ext=(file.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'')||'jpg';
  const path=`variantes/${alvo.id}/modelo-${Date.now()}.${ext}`;
  const {error:upErr}=await sb.storage.from('epi-imagens').upload(path,file,{cacheControl:'3600',upsert:false,contentType:file.type});
  if(upErr) throw upErr;
  const {error:updErr}=await sb.from('epi_variantes').update({imagem_path:path,imagem_nome:epiEdFotoNova.name,imagem_updated_at:new Date().toISOString()}).eq('id',alvo.id);
  if(updErr){ await sb.storage.from('epi-imagens').remove([path]); throw updErr; }
  if(antiga&&antiga!==path){ epiFotoRecorte.delete(antiga); const {error}=await sb.storage.from('epi-imagens').remove([antiga]); if(error) console.warn('[FOTO ANTIGA]',error); }
}

function closeEpiCatalogEdit(){
  editingCatalogEpiId=null;
  epiEdFotoNova=null;
  if(epiEdFotoPreview){ URL.revokeObjectURL(epiEdFotoPreview); epiEdFotoPreview=null; }
  $('epiCatalogEditModal')?.classList.add('hidden');
  if($('epiCatalogEditMsg')) $('epiCatalogEditMsg').textContent='';
}

async function saveEpiCatalogEdit(){
  if(!pode('epis.editar','epis.cadastrar')||!editingCatalogEpiId) return;

  const novo=editingCatalogEpiId==='__novo__';
  const epi=novo?{}:epiCatalog.find(x=>x.id===editingCatalogEpiId);
  if(!epi) return;

  const nome=$('epiCatalogEditNome').value.trim();
  const categoria=$('epiCatalogEditCategoria').value.trim();

  if(!nome){
    $('epiCatalogEditMsg').textContent='Informe o nome do EPI / item.';
    return;
  }

  if(novo){
    if(epiCatalog.some(x=>normalize(x.nome)===normalize(nome))){ $('epiCatalogEditMsg').textContent='Esse EPI/item já está cadastrado.'; return; }
    $('epiCatalogEditMsg').textContent='Salvando...';
    const {error}=await sb.from('epis').insert({nome,categoria:categoria||null,ativo:true,origem:'Site Gestão EPI'});
    if(error){ $('epiCatalogEditMsg').textContent=error.message; return; }
    closeEpiCatalogEdit();
    await loadAll(false);
    return;
  }

  const duplicate=epiCatalog.some(x=>x.id!==editingCatalogEpiId&&normalize(x.nome)===normalize(nome));
  if(duplicate){
    $('epiCatalogEditMsg').textContent='Já existe outro card com esse nome.';
    return;
  }

  $('epiCatalogEditMsg').textContent='Salvando...';
  const {error}=await sb.from('epis')
    .update({nome,categoria:categoria||null,updated_at:new Date().toISOString()})
    .eq('id',editingCatalogEpiId);

  if(error){
    $('epiCatalogEditMsg').textContent=error.message;
    return;
  }
  try{ await gravarFotoEdicao(); }
  catch(err){ $('epiCatalogEditMsg').textContent='Nome salvo, mas a foto não: '+(err.message||err); return; }

  closeEpiCatalogEdit();
  await loadAll(false);
}

function moneyBR(v){
  if(v===null||v===undefined||v==='') return '—';
  return Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
}
function dateBR(v){
  if(!v) return '—';
  return isoToBR(String(v).slice(0,10));
}
function clearEpiVariantForm(){
  editingVariantId=null;
  ['epiVarCa','epiVarApelido','epiVarFabricante','epiVarCnpj','epiVarMarca','epiVarReferencia','epiVarValidade','epiVarSituacao','epiVarNorma','epiVarDescricao','epiVarCaracteristicas','epiVarPreco','epiVarFornecedor','epiVarObservacao'].forEach(id=>{if($(id)) $(id).value='';});
  if($('epiVarCa')) $('epiVarCa').readOnly=false;
  if($('epiVarComparativoPassada')) $('epiVarComparativoPassada').checked=false;
  if($('epiVarComparativoAtual')) $('epiVarComparativoAtual').checked=false;
  if($('epiVariantMsg')) $('epiVariantMsg').textContent='';
  if($('epiVarLookupStatus')) $('epiVarLookupStatus').textContent='Digite um C.A. ou um C.I. (ex.: CI-0001) para buscar os dados.';
  if($('epiVariantEditorTitle')) $('epiVariantEditorTitle').textContent='Adicionar C.A.';
  if($('epiVariantSave')) $('epiVariantSave').innerHTML='<i data-lucide="save" aria-hidden="true"></i>Salvar C.A.';
  resetVariantImageEditor();
  refreshIcons();
}
function renderEpiVariantList(){
  const list=$('epiVariantList');
  const selectorButton=$('epiCaSelectorButton');
  const selectorValue=$('epiCaSelectorValue');
  const selectorMenu=$('epiCaSelectorMenu');
  if(!list||!selectedEpi) return;

  // Os desativados (no Estoque) também aparecem, por último e com o badge "Inativo".
  const rows=epiVariants
    .filter(v=>v.epi_id===selectedEpi.id)
    .sort((a,b)=>(a.ativo===false)-(b.ativo===false)||String(a.ca||'').localeCompare(String(b.ca||''),'pt-BR',{numeric:true}));

  const onlyCi=rows.length>0&&rows.every(v=>isCiCode(v.ca));
  $('epiDetailCount').textContent=`${rows.length} ${onlyCi?(rows.length===1?'C.I. vinculado':'C.I.s vinculados'):(rows.length===1?'C.A. vinculado':'C.A.s vinculados')}`;
  // A contagem fica embaixo do nome do item (no lugar da categoria).
  if($('epiDetailCategory')) $('epiDetailCategory').textContent=rows.length?$('epiDetailCount').textContent:'Nenhum C.A. vinculado';

  if(selectorButton&&selectorValue&&selectorMenu){
    if(!rows.length){
      selectedVariantId=null;
      selectorButton.disabled=true;
      selectorButton.classList.remove('is-unico');
      selectorButton.setAttribute('aria-expanded','false');
      selectorMenu.hidden=true;
      selectorMenu.innerHTML='';
      selectorValue.innerHTML='<strong>Nenhum C.A.</strong><small>Sem certificado vinculado</small>';
      if($('epiCaSelectorLabel')) $('epiCaSelectorLabel').textContent='C.A. EM EXIBIÇÃO';
    }else{
      if(!selectedVariantId || !rows.some(v=>v.id===selectedVariantId)){
        selectedVariantId=rows[0].id;
      }

      const selectedForHeader=rows.find(v=>v.id===selectedVariantId)||rows[0];
      const selectedMaker=String(selectedForHeader.fabricante||'Fabricante não informado').trim();

      selectorButton.disabled=false;
      // Um C.A. só: o seletor vira etiqueta (sem setinha, sem menu).
      selectorButton.classList.toggle('is-unico',rows.length===1);
      selectorButton.tabIndex=rows.length===1?-1:0;
      selectorValue.innerHTML=`<strong>${esc(codeTitle(selectedForHeader.ca))}</strong><small>${esc(selectedMaker)}</small>`;
      if($('epiCaSelectorLabel')) $('epiCaSelectorLabel').textContent=`${codeTerm(selectedForHeader.ca)} EM EXIBIÇÃO`;

      selectorMenu.innerHTML=rows.map(v=>{
        const maker=String(v.fabricante||'Fabricante não informado').trim();
        const situation=String(v.situacao||'').trim();
        const upper=situation.toLocaleUpperCase('pt-BR');
        const state=upper.includes('VÁLID')?'valid':(upper.includes('VENC')||upper.includes('CANCEL')||upper.includes('SUSP')?'invalid':'neutral');
        const active=v.id===selectedVariantId?' selected':'';

        return `<button class="epi-ca-selector-option ${state}${active}" type="button" role="option" aria-selected="${v.id===selectedVariantId?'true':'false'}" data-ca-select-id="${esc(v.id)}">
          <span class="epi-ca-selector-option-mark"><span class="epi-ca-selector-status-dot"></span></span>
          <span class="epi-ca-selector-option-copy">
            <strong>${esc(codeTitle(v.ca))}${v.ativo===false?' <span class="epi-ca-inativo">Inativo</span>':''}</strong>
            <small>${esc(maker)}</small>
          </span>
          <span class="epi-ca-selector-option-side">
            ${v.id===selectedVariantId?'<i data-lucide="check" aria-hidden="true"></i>':''}
          </span>
        </button>`;
      }).join('');
    }
  }

  if(!rows.length){
    list.innerHTML='';
    return;
  }

  const selected=rows.find(v=>v.id===selectedVariantId)||rows[0];
  selectedVariantId=selected.id;
  const visibleRows=[selected];

  list.innerHTML=visibleRows.map(v=>{
    const situacao=String(v.situacao||'').trim();
    const upper=situacao.toLocaleUpperCase('pt-BR');
    const state=upper.includes('VÁLID')?'valid':(upper.includes('VENC')||upper.includes('CANCEL')||upper.includes('SUSP')?'invalid':'neutral');

    const field=(label,value,icon='file-text')=>`
      <div class="epi-dossier-field">
        <span class="epi-dossier-field-label"><i data-lucide="${icon}" aria-hidden="true"></i>${esc(label)}</span>
        <strong title="${esc(value||'—')}">${esc(value||'—')}</strong>
      </div>`;

    const textBlock=(label,value)=>`
      <section class="epi-dossier-text">
        <span>${esc(label)}</span>
        <p>${esc(value||'Não informado.')}</p>
      </section>`;

    return `<article class="epi-ca-dossier ${state}">
      <div class="epi-dossier-head">
        <div>
          <span class="epi-dossier-kicker">PRONTUÁRIO DO ${codeTerm(v.ca)}</span>
          <h3>${esc(codeTitle(v.ca))}${v.apelido?` <span class="epi-dossier-apelido">· ${esc(v.apelido)}</span>`:''}</h3>
        </div>
        <span class="epi-dossier-badges">${v.ativo===false?'<span class="epi-ca-inativo" title="Desativado no Estoque">Inativo</span>':''}<span class="epi-variant-state">${esc(situacao||'Sem situação')}</span></span>
      </div>

      <div class="epi-dossier-hero">
        <div class="epi-dossier-image ${v.imagem_path?'has-image':''}">
          <img data-variant-image="${esc(v.id)}" alt="Imagem do modelo ${esc(codeTitle(v.ca))}" hidden>
          <span data-variant-image-empty="${esc(v.id)}">
            <i data-lucide="image" aria-hidden="true"></i>
            <small>Sem imagem do modelo</small>
          </span>
        </div>

        <div class="epi-dossier-identity">
          <span>FABRICANTE</span>
          <strong>${esc(v.fabricante||'Fabricante não informado')}</strong>
          <small>${esc([v.marca,v.referencia].filter(Boolean).join(' • ')||'Marca / referência não informada')}</small>
          <div class="epi-dossier-destaques">
            <div><span><i data-lucide="calendar-check" aria-hidden="true"></i>Validade do ${codeTerm(v.ca)}</span><b>${esc(dateBR(v.data_validade)||'—')}</b></div>
            <div><span><i data-lucide="banknote" aria-hidden="true"></i>Preço</span><b>${esc(v.preco!=null&&v.preco!==''?moneyBR(v.preco):'—')}</b>${window.EPI_PRECOS?.linha(v)||''}</div>
          </div>
        </div>
      </div>

      <div class="epi-dossier-grid">
        ${field('CNPJ',v.cnpj,'building-2')}
        ${field('Marca',v.marca,'tag')}
        ${field('Referência / modelo',v.referencia,'hash')}
        ${field('Norma',v.norma,'scale')}
        ${field('Fornecedor',v.fornecedor,'truck')}
      </div>

      <div class="epi-dossier-texts">
        ${textBlock(isCiCode(v.ca)?'Descrição':'Descrição oficial',v.descricao)}
        ${textBlock('Características / especificação interna',v.caracteristicas)}
        ${textBlock('Observações',v.observacao)}
      </div>

      <div class="epi-dossier-footer">
        <div class="epi-variant-actions">
          <button class="btn compact" type="button" data-variant-edit="${esc(v.id)}"><i data-lucide="pencil"></i>Editar</button>
          <button class="btn compact danger" type="button" data-variant-delete="${esc(v.id)}"><i data-lucide="trash-2"></i>Excluir</button>
          <button class="btn compact epi-pdf-download" type="button" data-variant-pdf="${esc(v.id)}"><i data-lucide="download"></i>Baixar</button>
        </div>
      </div>
    </article>`;
  }).join('');

  refreshIcons();
  hydrateVariantCardImages(visibleRows);
}
// Link assinado vale 1 h. Reaproveitar o mesmo link deixa o navegador usar a
// imagem que já baixou ao reabrir a ficha; o caminho muda a cada novo envio.
const variantImageUrls=new Map();
async function variantImageUrl(path){
  const cached=variantImageUrls.get(path);
  if(cached&&cached.expires>Date.now()) return cached.url;
  const {data,error}=await sb.storage.from('epi-imagens').createSignedUrl(path,3600);
  if(error) throw error;
  if(!data?.signedUrl) return null;
  variantImageUrls.set(path,{url:data.signedUrl,expires:Date.now()+50*60*1000});
  return data.signedUrl;
}

async function hydrateVariantCardImages(rows){
  await Promise.all(rows.filter(v=>v.imagem_path).map(async v=>{
    try{
      const url=await variantImageUrl(v.imagem_path);
      if(!url) return;
      const img=document.querySelector(`[data-variant-image="${CSS.escape(v.id)}"]`);
      const empty=document.querySelector(`[data-variant-image-empty="${CSS.escape(v.id)}"]`);
      if(img){
        img.src=url;
        img.hidden=false;
      }
      if(empty) empty.hidden=true;
    }catch(err){
      console.warn('[VARIANT IMAGE CARD]',err);
    }
  }));
}

function openEpiDetail(epiId){
  selectedEpi=epiCatalog.find(x=>x.id===epiId)||null;
  selectedVariantId=null;
  if($('epiCaSelectorMenu')) $('epiCaSelectorMenu').hidden=true;
  if($('epiCaSelectorButton')) $('epiCaSelectorButton').setAttribute('aria-expanded','false');
  if(!selectedEpi) return;
  $('epiDetailTitle').textContent=selectedEpi.nome;
  clearEpiVariantForm();
  renderEpiVariantList();
  // O painel de cadastro só abre pelo "Adicionar C.A." ou pelo Editar do card;
  // item ainda sem nenhum C.A. já abre com ele.
  setEpiVariantEditor(!epiVariants.some(v=>v.epi_id===selectedEpi.id));
  $('epiDetailModal').classList.remove('hidden');
  refreshIcons();
}
function setEpiVariantEditor(aberto){
  const ed=$('epiVariantEditor'); if(!ed) return;
  ed.hidden=!(pode('epis.editar')&&aberto);
  if($('epiAddCaBtn')) $('epiAddCaBtn').hidden=!pode('epis.editar')||!ed.hidden;
}
function closeEpiDetail(){
  if($('epiDetailModal')) $('epiDetailModal').classList.add('hidden');
  selectedEpi=null;
  selectedVariantId=null;
  if($('epiCaSelectorMenu')) $('epiCaSelectorMenu').hidden=true;
  if($('epiCaSelectorButton')) $('epiCaSelectorButton').setAttribute('aria-expanded','false');
  clearEpiVariantForm();
}
function resetVariantImageEditor(){
  pendingVariantImageFile=null;
  removeVariantImageOnSave=false;

  if(pendingVariantImagePreviewUrl){
    URL.revokeObjectURL(pendingVariantImagePreviewUrl);
    pendingVariantImagePreviewUrl='';
  }

  if($('epiVariantImageInput')) $('epiVariantImageInput').value='';
  if($('epiVariantImagePreview')){
    $('epiVariantImagePreview').hidden=true;
    $('epiVariantImagePreview').removeAttribute('src');
  }
  if($('epiVariantImageEmpty')) $('epiVariantImageEmpty').hidden=false;
  if($('epiVariantImageRemove')) $('epiVariantImageRemove').hidden=true;
  if($('epiVariantImageName')) $('epiVariantImageName').textContent='Nenhuma imagem selecionada.';
}

async function renderVariantImageEditor(v=null){
  resetVariantImageEditor();
  if(!v?.imagem_path) return;

  try{
    const url=await variantImageUrl(v.imagem_path);

    if($('epiVariantImagePreview')&&url){
      $('epiVariantImagePreview').src=url;
      $('epiVariantImagePreview').hidden=false;
      $('epiVariantImageEmpty').hidden=true;
      $('epiVariantImageRemove').hidden=false;
      $('epiVariantImageName').textContent=v.imagem_nome||'Imagem cadastrada';
    }
  }catch(err){
    console.warn('[VARIANT IMAGE EDITOR]',err);
    if($('epiVariantImageName')) $('epiVariantImageName').textContent='Não foi possível carregar a imagem atual.';
  }
}

function chooseVariantImage(){
  if(pode('epis.editar') && $('epiVariantImageInput')) $('epiVariantImageInput').click();
}

function previewVariantImageFile(file){
  if(!file) return;
  const allowed=['image/jpeg','image/png','image/webp'];
  if(!allowed.includes(file.type)){
    $('epiVariantMsg').textContent='Imagem inválida. Use JPG, PNG ou WEBP.';
    return;
  }
  if(file.size>5*1024*1024){
    $('epiVariantMsg').textContent='A imagem do modelo ultrapassa 5 MB.';
    return;
  }

  if(pendingVariantImagePreviewUrl) URL.revokeObjectURL(pendingVariantImagePreviewUrl);
  pendingVariantImageFile=file;
  removeVariantImageOnSave=false;
  pendingVariantImagePreviewUrl=URL.createObjectURL(file);

  $('epiVariantImagePreview').src=pendingVariantImagePreviewUrl;
  $('epiVariantImagePreview').hidden=false;
  $('epiVariantImageEmpty').hidden=true;
  $('epiVariantImageRemove').hidden=false;
  $('epiVariantImageName').textContent=file.name;
  $('epiVariantMsg').textContent='Imagem pronta. Salve o C.A. para gravar.';
}

function markVariantImageForRemoval(){
  pendingVariantImageFile=null;
  removeVariantImageOnSave=true;
  if(pendingVariantImagePreviewUrl){
    URL.revokeObjectURL(pendingVariantImagePreviewUrl);
    pendingVariantImagePreviewUrl='';
  }
  $('epiVariantImagePreview').hidden=true;
  $('epiVariantImagePreview').removeAttribute('src');
  $('epiVariantImageEmpty').hidden=false;
  $('epiVariantImageRemove').hidden=true;
  $('epiVariantImageName').textContent='Imagem será removida ao salvar.';
  $('epiVariantMsg').textContent='A imagem será removida ao salvar as alterações.';
}

// Reduz a foto do modelo antes do envio: a ficha mostra no máximo ~1200 px e
// um PNG de celular passa de 1 MB, o que deixava a abertura da ficha lenta.
async function compressVariantImage(file){
  try{
    const bitmap=await createImageBitmap(file);
    const scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(bitmap.width*scale);
    canvas.height=Math.round(bitmap.height*scale);
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    bitmap.close?.();
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.82));
    // Navegador sem WebP no canvas devolve PNG: nesse caso fica o original.
    if(!blob||blob.type!=='image/webp'||blob.size>=file.size) return file;
    return new File([blob],file.name.replace(/\.[^.]+$/,'')+'.webp',{type:'image/webp'});
  }catch(err){
    console.warn('[VARIANT IMAGE COMPRESS]',err);
    return file;
  }
}

async function persistVariantImage(saved,previous){
  let row=saved;

  if(removeVariantImageOnSave && previous?.imagem_path){
    const {data,error}=await sb.from('epi_variantes')
      .update({imagem_path:null,imagem_nome:null,imagem_updated_at:new Date().toISOString()})
      .eq('id',saved.id)
      .select()
      .single();
    if(error) throw error;
    row=data;
    const {error:removeError}=await sb.storage.from('epi-imagens').remove([previous.imagem_path]);
    if(removeError) console.warn('[VARIANT IMAGE REMOVE]',removeError);
    return row;
  }

  if(!pendingVariantImageFile) return row;

  const file=await compressVariantImage(pendingVariantImageFile);
  const ext=(file.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'')||'jpg';
  const path=`variantes/${saved.id}/modelo-${Date.now()}.${ext}`;

  const {error:uploadError}=await sb.storage.from('epi-imagens').upload(path,file,{
    cacheControl:'3600',
    upsert:false,
    contentType:file.type
  });
  if(uploadError) throw uploadError;

  const {data,error:updateError}=await sb.from('epi_variantes')
    .update({
      imagem_path:path,
      imagem_nome:pendingVariantImageFile.name,
      imagem_updated_at:new Date().toISOString()
    })
    .eq('id',saved.id)
    .select()
    .single();

  if(updateError){
    await sb.storage.from('epi-imagens').remove([path]);
    throw updateError;
  }

  if(previous?.imagem_path && previous.imagem_path!==path){
    const {error:removeOldError}=await sb.storage.from('epi-imagens').remove([previous.imagem_path]);
    if(removeOldError) console.warn('[VARIANT IMAGE OLD]',removeOldError);
  }

  return data;
}

function fillEpiVariantForm(v){
  editingVariantId=v.id;
  $('epiVarCa').value=v.ca||'';
  $('epiVarApelido').value=v.apelido||'';
  $('epiVarFabricante').value=v.fabricante||'';
  $('epiVarCnpj').value=v.cnpj||'';
  $('epiVarMarca').value=v.marca||'';
  $('epiVarReferencia').value=v.referencia||'';
  $('epiVarValidade').value=v.data_validade?String(v.data_validade).slice(0,10):'';
  $('epiVarSituacao').value=v.situacao||'';
  $('epiVarNorma').value=v.norma||'';
  $('epiVarDescricao').value=v.descricao||'';
  $('epiVarCaracteristicas').value=v.caracteristicas||'';
  $('epiVarPreco').value=v.preco??'';
  if($('epiVarComparativoPassada')) $('epiVarComparativoPassada').checked=v.comparativo_status==='passada';
  if($('epiVarComparativoAtual')) $('epiVarComparativoAtual').checked=v.comparativo_status==='atual';
  $('epiVarFornecedor').value=v.fornecedor||'';
  $('epiVarObservacao').value=v.observacao||'';
  $('epiVarCa').readOnly=false;
  $('epiVariantEditorTitle').textContent=`Editar ${codeTerm(v.ca)}`;
  $('epiVariantSave').innerHTML='<i data-lucide="save" aria-hidden="true"></i>Salvar alterações';
  $('epiVariantCancelEdit').classList.remove('hidden');
  $('epiVarLookupStatus').textContent='Registro carregado para edição.';
  renderVariantImageEditor(v);
  refreshIcons();
}
// C.A. só tem dígitos; C.I. da Base CIEPI é "CI-0001" (aceita "ci1", "CI 12"...).
// Registro de C.I. (Base CIEPI) aparece como "C.I." / "Certificado Interno" em vez de C.A.
function isCiCode(v){return /^\s*CI-/i.test(String(v||''))}
function codeTerm(v){return isCiCode(v)?'C.I.':'C.A.'}
function codeTitle(v){return isCiCode(v)?String(v).trim():`C.A. ${v||'—'}`}
function ciCode(v){const m=String(v||'').match(/^\s*c\s*i\s*-?\s*(\d{1,6})\s*$/i);return m?'CI-'+m[1].padStart(4,'0'):null}
function cleanCaTyping(v){const s=String(v||'');if(/^\s*c/i.test(s)) return s.toUpperCase().replace(/[^CI0-9 -]/g,'').trimStart().slice(0,10);return s.replace(/\D+/g,'').slice(0,8)}
async function lookupEpiVariantCi(ci){
  $('epiVarCa').value=ci;
  const btn=$('epiVarLookup');
  btn.disabled=true;
  $('epiVarLookupStatus').textContent='Consultando a base CIEPI...';
  try{
    const {data,error}=await sb.from('ciepi_registros').select('*').eq('ci',ci).eq('ativo',true).maybeSingle();
    if(error) throw error;
    if(!data){$('epiVarLookupStatus').textContent='C.I. não encontrado na base CIEPI.';return}
    // Mesmos campos que a busca do CAEPI preenche para um C.A.
    $('epiVarFabricante').value=data.fabricante||'';
    $('epiVarCnpj').value=data.cnpj||'';
    $('epiVarMarca').value=data.marca||'';
    $('epiVarReferencia').value=data.referencia||'';
    $('epiVarValidade').value=data.data_validade?String(data.data_validade).slice(0,10):'';
    $('epiVarSituacao').value=data.situacao||'';
    $('epiVarNorma').value=data.norma||'';
    $('epiVarDescricao').value=data.descricao||'';
    $('epiVarLookupStatus').textContent=`Dados carregados da base CIEPI (${data.nome}).`;
    window.dispatchEvent(new CustomEvent('epi:ci-loaded'));
  }catch(err){
    console.error('[EPI CIEPI]',err);
    $('epiVarLookupStatus').textContent='Falha ao consultar a base CIEPI. Tente novamente.';
  }finally{
    btn.disabled=false;
  }
}
async function lookupEpiVariantCa(){
  const ci=ciCode($('epiVarCa').value);
  if(ci) return lookupEpiVariantCi(ci);
  const ca=String($('epiVarCa').value||'').replace(/\D+/g,'').slice(0,8);
  $('epiVarCa').value=ca;
  if(!ca){$('epiVarLookupStatus').textContent='Informe o número do C.A.';return}
  const btn=$('epiVarLookup');
  btn.disabled=true;
  $('epiVarLookupStatus').textContent='Consultando a base CAEPI...';
  try{
    const response=await fetch(`/api/caepi?ca=${encodeURIComponent(ca)}`,{headers:{Accept:'application/json'}});
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data?.error||`HTTP ${response.status}`);
    if(!data.found||!data.current){
      $('epiVarLookupStatus').textContent='C.A. não encontrado no dataset ativo.';
      return;
    }
    const c=data.current;
    $('epiVarFabricante').value=c.fabricante||'';
    $('epiVarCnpj').value=c.cnpj||'';
    $('epiVarMarca').value=c.marca||'';
    $('epiVarReferencia').value=c.referencia||'';
    $('epiVarValidade').value=c.data_validade?String(c.data_validade).slice(0,10):'';
    $('epiVarSituacao').value=c.situacao||'';
    $('epiVarNorma').value=c.norma||'';
    $('epiVarDescricao').value=c.descricao||'';
    $('epiVarLookupStatus').textContent='Dados oficiais carregados da base CAEPI.';
  }catch(err){
    console.error('[EPI CAEPI]',err);
    $('epiVarLookupStatus').textContent='Falha ao consultar o CAEPI. Tente novamente.';
  }finally{
    btn.disabled=false;
  }
}
async function saveEpiVariant(){
  if(!pode('epis.editar','epis.cadastrar')||!selectedEpi) return;

  const previous=editingVariantId ? epiVariants.find(v=>v.id===editingVariantId)||null : null;
  const typedCa=ciCode($('epiVarCa').value) || String($('epiVarCa').value||'').replace(/\D+/g,'').slice(0,8);
  const ca=typedCa || ciCode(previous?.ca) || String(previous?.ca||'').replace(/\D+/g,'').slice(0,8);

  if(!ca){
    $('epiVariantMsg').textContent='Informe o C.A.';
    return;
  }
  $('epiVarCa').value=ca;

  const payload={
    epi_id:selectedEpi.id,
    ca,
    apelido:$('epiVarApelido').value.trim()||null,
    fabricante:$('epiVarFabricante').value.trim()||null,
    cnpj:$('epiVarCnpj').value.trim()||null,
    marca:$('epiVarMarca').value.trim()||null,
    referencia:$('epiVarReferencia').value.trim()||null,
    descricao:$('epiVarDescricao').value.trim()||null,
    data_validade:$('epiVarValidade').value||null,
    situacao:$('epiVarSituacao').value.trim()||null,
    norma:$('epiVarNorma').value.trim()||null,
    caracteristicas:$('epiVarCaracteristicas').value.trim()||null,
    preco:$('epiVarPreco').value===''?null:Number($('epiVarPreco').value),
    fornecedor:$('epiVarFornecedor').value.trim()||null,
    unidade:'un',
    observacao:$('epiVarObservacao').value.trim()||null,
    ativo:previous?previous.ativo!==false:true,
    origem:'Site Gestão EPI',
    updated_at:new Date().toISOString()
  };

  $('epiVariantMsg').textContent='Salvando...';

  // Vários C.A.s podem ser "Atual" no mesmo item (ex.: macacões em uso ao mesmo tempo):
  // marcar um não desmarca os outros.
  let result;
  if(editingVariantId){
    result=await sb.from('epi_variantes').update(payload).eq('id',editingVariantId).select().single();
  }else{
    result=await sb.from('epi_variantes').insert(payload).select().single();
  }

  if(result.error){
    $('epiVariantMsg').textContent=result.error.code==='23505'?`Este ${codeTerm(ca)} já está vinculado a este item.`:result.error.message;
    return;
  }

  let saved=result.data;

  try{
    saved=await persistVariantImage(saved,previous);
  }catch(err){
    console.error('[VARIANT IMAGE SAVE]',err);
    $('epiVariantMsg').textContent=`${codeTerm(ca)} salvo, mas a imagem falhou: ${err.message||err}`;
  }

  const idx=epiVariants.findIndex(v=>v.id===saved.id);
  if(idx>=0) epiVariants[idx]=saved;
  else epiVariants.push(saved);
  selectedVariantId=saved.id;

  const imageFailed=/^C\.[AI]\. salvo, mas/.test($('epiVariantMsg').textContent);
  if(!imageFailed) $('epiVariantMsg').textContent=`${codeTerm(ca)} salvo.`;

  clearEpiVariantForm();
  setEpiVariantEditor(false);
  renderEpiVariantList();
  renderEpis();
}

async function deleteEpiVariant(id){
  if(!pode('epis.editar')) return;
  const row=epiVariants.find(v=>v.id===id);
  if(!row) return;
  if(!confirm(`Excluir o ${codeTerm(row.ca)} ${row.ca} deste item?`)) return;
  const {error}=await sb.from('epi_variantes').delete().eq('id',id);
  if(error){alert(error.message);return}
  if(row.imagem_path){
    const {error:imgError}=await sb.storage.from('epi-imagens').remove([row.imagem_path]);
    if(imgError) console.warn('[VARIANT IMAGE DELETE]',imgError);
  }
  epiVariants=epiVariants.filter(v=>v.id!==id);
  if(selectedVariantId===id) selectedVariantId=null;
  renderEpiVariantList();
  renderEpis();
}
if($('epiCards')) $('epiCards').addEventListener('click',e=>{
  const del=e.target.closest('[data-epi-delete]');
  if(del){
    e.preventDefault();
    e.stopPropagation();
    deleteEpiCatalogItem(del.dataset.epiDelete);
    return;
  }

  const edit=e.target.closest('[data-epi-edit]');
  if(edit){
    e.preventDefault();
    e.stopPropagation();
    openEpiCatalogEdit(edit.dataset.epiEdit);
    return;
  }

  const card=e.target.closest('[data-epi-id]');
  if(card) openEpiDetail(card.dataset.epiId);
});

if($('epiCards')) $('epiCards').addEventListener('keydown',e=>{
  if(e.key!=='Enter'&&e.key!==' ') return;

  const del=e.target.closest('[data-epi-delete]');
  if(del){
    e.preventDefault();
    e.stopPropagation();
    deleteEpiCatalogItem(del.dataset.epiDelete);
    return;
  }

  const edit=e.target.closest('[data-epi-edit]');
  if(edit){
    e.preventDefault();
    e.stopPropagation();
    openEpiCatalogEdit(edit.dataset.epiEdit);
  }
});

if($('epiCatalogEditClose')) $('epiCatalogEditClose').addEventListener('click',closeEpiCatalogEdit);
if($('epiCatalogEditCancel')) $('epiCatalogEditCancel').addEventListener('click',closeEpiCatalogEdit);
if($('epiCatalogEditSave')) $('epiCatalogEditSave').addEventListener('click',saveEpiCatalogEdit);
if($('epiCatalogEditModal')) $('epiCatalogEditModal').addEventListener('click',e=>{
  if(e.target===$('epiCatalogEditModal')) closeEpiCatalogEdit();
});
if($('epiCaSelectorButton')) $('epiCaSelectorButton').addEventListener('click',e=>{
  e.stopPropagation();
  const button=$('epiCaSelectorButton');
  const menu=$('epiCaSelectorMenu');
  if(button.disabled) return;

  const opening=menu.hidden;
  menu.hidden=!opening;
  button.setAttribute('aria-expanded',opening?'true':'false');
  if(opening) refreshIcons();
});

if($('epiCaSelectorMenu')) $('epiCaSelectorMenu').addEventListener('click',e=>{
  e.stopPropagation();
  const option=e.target.closest('[data-ca-select-id]');
  if(!option) return;

  selectedVariantId=option.dataset.caSelectId||null;
  $('epiCaSelectorMenu').hidden=true;
  $('epiCaSelectorButton').setAttribute('aria-expanded','false');
  renderEpiVariantList();
});

document.addEventListener('click',e=>{
  const wrap=$('epiCaSelectorWrap');
  const menu=$('epiCaSelectorMenu');
  const button=$('epiCaSelectorButton');
  if(!wrap||!menu||menu.hidden) return;
  if(wrap.contains(e.target)) return;
  menu.hidden=true;
  button?.setAttribute('aria-expanded','false');
});

document.addEventListener('keydown',e=>{
  if(e.key!=='Escape') return;
  const menu=$('epiCaSelectorMenu');
  const button=$('epiCaSelectorButton');
  if(menu&&!menu.hidden){
    menu.hidden=true;
    button?.setAttribute('aria-expanded','false');
    button?.focus();
  }
});
if($('epiDetailClose')) $('epiDetailClose').addEventListener('click',closeEpiDetail);
if($('epiDetailModal')) $('epiDetailModal').addEventListener('click',e=>{if(e.target===$('epiDetailModal')) closeEpiDetail();});
if($('epiVarLookup')) $('epiVarLookup').addEventListener('click',lookupEpiVariantCa);
if($('epiVarCa')) $('epiVarCa').addEventListener('input',()=>{
  $('epiVarCa').value=cleanCaTyping($('epiVarCa').value);
  if(editingVariantId) return;
  const term=/^\s*C/i.test($('epiVarCa').value)?'C.I.':'C.A.';
  $('epiVariantEditorTitle').textContent=`Adicionar ${term}`;
  $('epiVariantSave').innerHTML=`<i data-lucide="save" aria-hidden="true"></i>Salvar ${term}`;
});
if($('epiVariantImageSelect')) $('epiVariantImageSelect').addEventListener('click',chooseVariantImage);
if($('epiVariantImageChange')) $('epiVariantImageChange').addEventListener('click',chooseVariantImage);
if($('epiVariantImageRemove')) $('epiVariantImageRemove').addEventListener('click',markVariantImageForRemoval);
if($('epiVariantImageInput')) $('epiVariantImageInput').addEventListener('change',e=>{
  const file=e.target.files?.[0];
  if(file) previewVariantImageFile(file);
});
if($('epiVarComparativoPassada')) $('epiVarComparativoPassada').addEventListener('change',e=>{
  if(e.target.checked && $('epiVarComparativoAtual')) $('epiVarComparativoAtual').checked=false;
});
if($('epiVarComparativoAtual')) $('epiVarComparativoAtual').addEventListener('change',e=>{
  if(e.target.checked && $('epiVarComparativoPassada')) $('epiVarComparativoPassada').checked=false;
});
if($('epiVariantSave')) $('epiVariantSave').addEventListener('click',saveEpiVariant);
if($('epiVariantCancelEdit')) $('epiVariantCancelEdit').addEventListener('click',()=>{ clearEpiVariantForm(); setEpiVariantEditor(false); });
if($('epiAddCaBtn')) $('epiAddCaBtn').addEventListener('click',()=>{ clearEpiVariantForm(); setEpiVariantEditor(true); $('epiVarCa')?.focus(); });
if($('epiVariantList')) $('epiVariantList').addEventListener('click',e=>{
  const edit=e.target.closest('[data-variant-edit]');
  if(edit){
    const row=epiVariants.find(v=>v.id===edit.dataset.variantEdit);
    if(row){ fillEpiVariantForm(row); setEpiVariantEditor(true); }
    return;
  }
  const del=e.target.closest('[data-variant-delete]');
  if(del){
    deleteEpiVariant(del.dataset.variantDelete);
    return;
  }

  const pdf=e.target.closest('[data-variant-pdf]');
  if(pdf){
    const row=epiVariants.find(v=>v.id===pdf.dataset.variantPdf);
    if(!row) return;

    const original=pdf.innerHTML;
    pdf.disabled=true;
    pdf.innerHTML='<i data-lucide="loader-circle"></i>Gerando...';
    refreshIcons();

    Promise.resolve(window.EPI_PDF?.downloadVariantDossier({
      variant:row,
      epi:selectedEpi,
      supabase:sb,
      dateBR,
      moneyBR
    })).catch(err=>{
      console.error('[PDF CA]',err);
      alert(`Não foi possível gerar o PDF: ${err.message||err}`);
    }).finally(()=>{
      pdf.disabled=false;
      pdf.innerHTML=original;
      refreshIcons();
    });
  }
});

document.addEventListener('keydown',e=>{
  if(e.key!=='Escape') return;
  if($('movementEditModal')&&!$('movementEditModal').classList.contains('hidden')) closeMovementEdit();
  if($('epiCatalogEditModal')&&!$('epiCatalogEditModal').classList.contains('hidden')) closeEpiCatalogEdit();
  if($('colabEditModal')&&!$('colabEditModal').classList.contains('hidden')) closeColabEdit();
  if(colabMenuId) closeColabMenu();
});

$('addEpi').addEventListener('click',async()=>{
  if(!pode('epis.cadastrar')) return;
  const nome=$('newEpiNome').value.trim(),categoria=$('newEpiCat').value.trim();
  if(!nome) return;
  if(epiCatalog.some(x=>normalize(x.nome)===normalize(nome))){alert('Esse EPI/item já está cadastrado.');return}
  const {error}=await sb.from('epis').insert({nome,categoria:categoria||null,ativo:true,origem:'Site Gestão EPI'});
  if(error){alert(error.message);return}
  $('newEpiNome').value=''; $('newEpiCat').value='';
  await loadAll();
});

async function loadAdminAccess(){
  const {data,error}=await sb.rpc('epi_admin_is_admin');
  currentIsAdmin=!error && data===true;
  currentPerms=new Set();
  if(!currentIsAdmin){
    const r=await sb.rpc('epi_minhas_permissoes');
    const lista=!r.error&&Array.isArray(r.data)?r.data:[];
    currentPerms=new Set(lista.length?lista:PERMS_SEM_PERFIL);
  }

  document.querySelectorAll('[data-admin-only]').forEach(el=>{
    el.hidden=!currentIsAdmin;
  });
  aplicarPermissoes();

  refreshIcons();
  return currentIsAdmin;
}

// Lista de usuários (Administração → Usuários): Ações (⋯) · Nome · E-mail ·
// Perfil · Cadastro · Último acesso · Ativo. O ⋯ abre o menu com perfil,
// ativar / desativar e remover. Administrador fica protegido.
const dataHora=v=>{if(!v) return '—';const d=new Date(v);return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})};
function renderAuthorizedUsers(){
  const body=$('authzBody');
  const count=$('authzCount');
  if(!body||!count) return;
  count.textContent=`${authorizedUsers.length} ${authorizedUsers.length===1?'usuário cadastrado':'usuários cadastrados'}`;
  const perfis=window.EPI_PERFIS?.lista?.()||[];
  const nomePerfil=id=>perfis.find(p=>p.id===id)?.nome||'';
  body.innerHTML=authorizedUsers.map(u=>{
    const perfil=u.admin?'<span class="authz-perfil-tudo">Administrador</span>':(nomePerfil(u.perfil_id)?esc(nomePerfil(u.perfil_id)):'<span class="authz-sem">Sem perfil</span>');
    const acao=u.admin
      ? '<span class="authz-protected" title="Conta administrativa protegida"><i data-lucide="lock-keyhole" aria-hidden="true"></i></span>'
      : `<button type="button" class="authz-mais" data-authz-menu="${esc(u.email)}" aria-haspopup="menu" aria-label="Ações de ${esc(u.nome||u.email)}"><i data-lucide="ellipsis" aria-hidden="true"></i></button>`;
    return `<tr>
      <td class="authz-action-cell">${acao}</td>
      <td title="${esc(u.nome||'')}"><strong class="authz-nome">${esc(u.nome||'Sem nome')}</strong></td>
      <td title="${esc(u.email)}">${esc(u.email)}</td>
      <td>${perfil}</td>
      <td>${dataHora(u.cadastro||u.created_at)}</td>
      <td>${dataHora(u.ultimo_acesso)}</td>
      <td><span class="authz-ativo ${u.ativo?'is-sim':'is-nao'}">${u.ativo?'Sim':'Não'}</span></td>
    </tr>`;
  }).join('') || '<tr><td colspan="7" class="empty">Nenhum usuário cadastrado.</td></tr>';
  refreshIcons();
}

// Menu ⋯ de cada usuário.
function fecharMenuAuthz(){document.getElementById('authzMenu')?.remove()}
document.addEventListener('click',async e=>{
  const abrir=e.target.closest('[data-authz-menu]');
  const item=e.target.closest('[data-authz-acao]');
  if(item){
    const email=item.dataset.authzEmail, acao=item.dataset.authzAcao;
    fecharMenuAuthz();
    const u=authorizedUsers.find(x=>x.email===email); if(!u) return;
    if(acao==='editar') return janelaAuthz('editar',u);
    if(acao==='senha') return janelaAuthz('senha',u);
    let error=null;
    if(acao==='perfil'){({error}=await sb.rpc('epi_admin_set_user_perfil',{p_email:email,p_perfil:item.dataset.authzPerfil||null}))}
    else if(acao==='ativo'){({error}=await sb.rpc('epi_admin_set_active',{p_email:email,p_ativo:!u.ativo})); if(!error&&!u.ativo) avisarAcesso('liberado',email)}
    else if(acao==='remover'){
      if(!confirm(`Excluir o usuário ${u.nome||email}?

A pessoa não entra mais no app. Para voltar, é só criar de novo com o mesmo e-mail.`)) return;
      ({error}=await sb.rpc('epi_admin_delete_user',{p_email:email}));
    }
    if(error){alert(error.message);return}
    await loadAuthorizedUsers();
    return;
  }
  if(abrir){
    const email=abrir.dataset.authzMenu;
    const ja=document.getElementById('authzMenu');
    if(ja&&ja.dataset.email===email){fecharMenuAuthz();return}
    fecharMenuAuthz();
    const u=authorizedUsers.find(x=>x.email===email); if(!u) return;
    const perfis=window.EPI_PERFIS?.lista?.()||[];
    const m=document.createElement('div');
    m.id='authzMenu';m.className='authz-menu';m.dataset.email=email;m.setAttribute('role','menu');
    m.innerHTML=`<button type="button" role="menuitem" data-authz-acao="senha" data-authz-email="${esc(email)}"><i data-lucide="key-round"></i>Alterar senha</button>
      <button type="button" role="menuitem" data-authz-acao="editar" data-authz-email="${esc(email)}"><i data-lucide="pencil"></i>Editar usuário</button>
      <button type="button" role="menuitem" data-authz-acao="ativo" data-authz-email="${esc(email)}"><i data-lucide="${u.ativo?'user-x':'user-check'}"></i>${u.ativo?'Desativar usuário':'Ativar usuário'}</button>
      <div class="authz-menu-sep"></div>
      <button type="button" role="menuitem" class="is-perigo" data-authz-acao="remover" data-authz-email="${esc(email)}"><i data-lucide="trash-2"></i>Excluir usuário</button>`;
    document.body.appendChild(m);
    const r=abrir.getBoundingClientRect();
    m.style.left=`${Math.round(r.left)}px`;
    m.style.top=`${Math.round(Math.min(r.bottom+6,innerHeight-m.offsetHeight-10))}px`;
    refreshIcons();
    return;
  }
  if(!e.target.closest('#authzMenu')) fecharMenuAuthz();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape') fecharMenuAuthz()});

// Janelas do ⋯: "Editar usuário" (nome, telefone, perfil) e "Alterar senha".
// As duas salvam pelo servidor do app (infra/railway/app/usuarios.mjs).
function janelaAuthz(tipo,u){
  document.getElementById('authzJanela')?.remove();
  const perfis=window.EPI_PERFIS?.lista?.()||[];
  const olho=id=>`<button type="button" class="authz-olho" data-authz-olho="${id}" aria-label="Mostrar senha"><i data-lucide="eye"></i></button>`;
  const campos=tipo==='editar'
    ? `<div class="field"><label for="authzEdNome">Nome*</label><input id="authzEdNome" maxlength="120" value="${esc(u.nome||'')}" autocomplete="off"></div>
       <div class="field"><label for="authzEdEmail">E-mail</label><input id="authzEdEmail" value="${esc(u.email)}" disabled></div>
       <div class="field"><label for="authzEdFone">Telefone</label><input id="authzEdFone" maxlength="30" value="${esc(u.telefone||'')}" autocomplete="off"></div>
       <div class="field"><label for="authzEdPerfil">Perfil</label><select id="authzEdPerfil"><option value="">Sem perfil</option>${perfis.map(p=>`<option value="${esc(p.id)}"${p.id===u.perfil_id?' selected':''}>${esc(p.nome)}</option>`).join('')}</select></div>`
    : `<div class="field authz-senha"><label for="authzNovaSenha">Nova senha*</label><input id="authzNovaSenha" type="password" minlength="8" autocomplete="new-password">${olho('authzNovaSenha')}</div>
       <div class="field authz-senha"><label for="authzNovaSenha2">Repetir a senha*</label><input id="authzNovaSenha2" type="password" minlength="8" autocomplete="new-password">${olho('authzNovaSenha2')}</div>`;
  const m=document.createElement('div');
  m.id='authzJanela';m.className='data-edit-modal dep-modal';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');
  m.innerHTML=`<div class="data-edit-card dep-janela">
      <button class="data-edit-close" type="button" aria-label="Fechar" data-authz-x><i data-lucide="x"></i></button>
      <div class="data-edit-head">
        <div class="data-edit-icon"><i data-lucide="${tipo==='editar'?'pencil':'key-round'}"></i></div>
        <div><h3>${tipo==='editar'?'Editar usuário':'Alterar senha'}</h3><p>${esc(u.nome||u.email)}</p></div>
      </div>
      <div class="data-edit-body">
        <div class="data-edit-grid">${campos}</div>
        <div class="data-edit-actions">
          <button class="btn" type="button" data-authz-x>Cancelar</button>
          <button class="btn primary" type="button" data-authz-salvar><i data-lucide="save"></i>Salvar</button>
        </div>
        <div class="msg" data-authz-msg></div>
      </div>
    </div>`;
  document.body.appendChild(m);
  const fechar=()=>m.remove();
  const msg=m.querySelector('[data-authz-msg]');
  const erro=t=>{msg.textContent=t;msg.classList.add('is-error')};
  m.addEventListener('click',e=>{if(e.target===m||e.target.closest('[data-authz-x]')) fechar()});
  m.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();fechar()}});
  m.querySelector('[data-authz-salvar]').addEventListener('click',async e=>{
    msg.classList.remove('is-error');
    let corpo;
    if(tipo==='editar'){
      const nome=$('authzEdNome').value.trim();
      if(!nome) return erro('Informe o nome.');
      corpo={acao:'editar',email:u.email,nome,telefone:$('authzEdFone').value.trim(),perfil_id:$('authzEdPerfil').value||null};
    }else{
      const s1=$('authzNovaSenha').value, s2=$('authzNovaSenha2').value;
      if(s1.length<8) return erro('A senha precisa ter pelo menos 8 caracteres.');
      if(s1!==s2) return erro('As duas senhas não são iguais.');
      corpo={acao:'senha',email:u.email,senha:s1};
    }
    const b=e.currentTarget;b.disabled=true;msg.textContent='Salvando...';
    try{
      const {data:{session}}=await sb.auth.getSession();
      const r=await fetch('/api/usuarios',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(session?.access_token||'')},body:JSON.stringify(corpo)});
      const j=await r.json().catch(()=>({}));
      if(!r.ok) return erro(j.erro||'Não foi possível salvar.');
      fechar();
      if(tipo==='senha') alert(`Senha de ${u.nome||u.email} alterada.`);
      else await loadAuthorizedUsers();
    }catch(err){erro('Não foi possível salvar: '+(err.message||err))}
    finally{b.disabled=false}
  });
  refreshIcons();
  setTimeout(()=>m.querySelector('input:not([disabled])')?.focus(),30);
}

async function loadAuthorizedUsers(){
  if(!currentIsAdmin) return;
  const body=$('authzBody');
  const count=$('authzCount');
  if(body) body.innerHTML='<tr><td colspan="7" class="empty">Carregando usuários...</td></tr>';
  if(count) count.textContent='Carregando...';

  let {data,error}=await sb.rpc('epi_admin_list_usuarios');
  if(error) ({data,error}=await sb.rpc('epi_admin_list_users'));
  if(error){
    console.error('[AUTORIZAÇÕES]',error);
    if(body) body.innerHTML='<tr><td colspan="7" class="empty">Não foi possível carregar os usuários.</td></tr>';
    if(count) count.textContent='Erro ao carregar';
    return;
  }

  authorizedUsers=data||[];
  renderAuthorizedUsers();
}

// Criar usuário (Administração): o servidor do app cria o login com a senha,
// autoriza o e-mail e liga o perfil (infra/railway/app/usuarios.mjs).
if($('authzForm')) $('authzForm').addEventListener('submit',async e=>{
  e.preventDefault();
  if(!currentIsAdmin) return;
  const msg=$('authzMsg');
  const nome=$('authzName').value.trim(), email=$('authzEmail').value.trim().toLowerCase();
  const telefone=$('authzFone').value.trim(), senha=$('authzSenha').value, senha2=$('authzSenha2').value, perfil=$('authzPerfil').value||null;
  const erro=t=>{msg.textContent=t;msg.classList.add('is-error')};
  msg.classList.remove('is-error');
  if(!nome) return erro('Informe o nome.');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erro('Informe um e-mail válido.');
  if(senha.length<8) return erro('A senha precisa ter pelo menos 8 caracteres.');
  if(senha!==senha2) return erro('As duas senhas não são iguais.');
  const botao=e.target.querySelector('button[type="submit"]');
  botao.disabled=true;
  msg.textContent='Criando usuário...';
  try{
    const {data:{session}}=await sb.auth.getSession();
    const r=await fetch('/api/usuarios',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(session?.access_token||'')},body:JSON.stringify({nome,email,telefone,senha,perfil_id:perfil})});
    const j=await r.json().catch(()=>({}));
    if(!r.ok) return erro(j.erro||'Não foi possível criar o usuário.');
    e.target.reset();
    msg.textContent=j.resultado==='ja_tinha_login'
      ? `${email} já tinha login (ex.: Google): a senha dele não foi trocada. Acesso liberado com o perfil escolhido.`
      : `Usuário criado. ${nome} já pode entrar com o e-mail e a senha.`;
    avisarAcesso('liberado',email);
    await loadAuthorizedUsers();
    // Mostra o usuário criado na aba Autorizados (a mensagem fica na de Novo usuário).
    setTimeout(()=>window.EPI_PERFIS?.criado?.(),1200);
  }catch(err){
    erro('Não foi possível criar o usuário: '+(err.message||err));
  }finally{botao.disabled=false}
});
// Olhinho para mostrar / esconder a senha.
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-authz-olho]'); if(!b) return;
  const i=$(b.dataset.authzOlho); if(!i) return;
  i.type=i.type==='password'?'text':'password';
  b.innerHTML=`<i data-lucide="${i.type==='password'?'eye':'eye-off'}"></i>`; refreshIcons();
});

if($('authzRefresh')) $('authzRefresh').addEventListener('click',loadAuthorizedUsers);

function dl(name,content,type='application/octet-stream'){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type}));
  a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),500);
}
$('exportJson').addEventListener('click',()=>dl('backup_epi_supabase.json',JSON.stringify({exportado_em:new Date().toISOString(),movements,collaborators,epiCatalog},null,2),'application/json'));
// Exportar: planilha Excel (.xlsx) igual \u00e0 tabela da tela \u2014 mesmas colunas,
// mesma ordem (mais nova primeiro) e s\u00f3 o que est\u00e1 filtrado. Data como data
// do Excel (dd/mm/aaaa), quantidade como n\u00famero, colunas na largura certa,
// filtro no cabe\u00e7alho. A biblioteca (SheetJS) s\u00f3 \u00e9 baixada ao clicar.
let xlsxLib=null;
function carregarXlsx(){
  if(window.XLSX) return Promise.resolve(window.XLSX);
  if(xlsxLib) return xlsxLib;
  xlsxLib=new Promise((ok,falha)=>{
    const s=document.createElement('script');
    s.src='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload=()=>ok(window.XLSX); s.onerror=()=>{xlsxLib=null;falha(new Error('N\u00e3o foi poss\u00edvel carregar o gerador de planilha.'))};
    document.head.appendChild(s);
  });
  return xlsxLib;
}
$('exportCsv').addEventListener('click',async()=>{
  const botao=$('exportCsv');
  const lista=movsFiltrados();
  if(!lista.length){alert('Nenhuma movimenta\u00e7\u00e3o para exportar com esses filtros.');return}
  botao.disabled=true;
  try{
    const XLSX=await carregarXlsx();
    // Data no fuso local (meia-noite daqui), para o Excel não voltar um dia.
    const dataExcel=br=>{const [d,m,y]=String(br||'').split('/').map(Number);return y?new Date(y,m-1,d):(br||'')};
    const vazio=v=>(v==null||v==='N/A'||v==='\u2014')?'':v;
    const linhas=lista.map(x=>[dataExcel(x.data),x.colaborador||'',x.epi||'',Number(x.quantidade)||0,vazio(x.ca),vazio(x.tamanho),vazio(x.responsavel),setorDaMov(x)||'',x.origem||'']);
    const ws=XLSX.utils.aoa_to_sheet([['Data','Colaborador','EPI','Qtd','C.A','Tam.','Respons\u00e1vel','Setor','Origem'],...linhas],{cellDates:true,dateNF:'dd/mm/yyyy'});
    // Datas: formato brasileiro em todas as c\u00e9lulas da coluna A.
    for(let r=1;r<=linhas.length;r++){const c=ws[XLSX.utils.encode_cell({r,c:0})]; if(c&&c.t==='d'){c.z='dd/mm/yyyy'}}
    ws['!cols']=[{wch:12},{wch:34},{wch:34},{wch:6},{wch:10},{wch:8},{wch:16},{wch:22},{wch:22}];
    ws['!autofilter']={ref:`A1:I${linhas.length+1}`};
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,'Movimenta\u00e7\u00f5es');
    const h=todayLocal().split('-').reverse().join('-');
    XLSX.writeFile(wb,`movimentacoes_epi_${h}.xlsx`,{compression:true});
  }catch(err){
    console.error(err);
    alert(err.message||'N\u00e3o foi poss\u00edvel exportar.');
  }finally{botao.disabled=false}
});
$('refreshData').addEventListener('click',()=>loadAll());
$('refreshData2').addEventListener('click',()=>loadAll());

function scheduleReload(){
  clearTimeout(reloadTimer);
  reloadTimer=setTimeout(()=>loadAll(false),350);
}
function startRealtime(){
  if(realtimeChannel) sb.removeChannel(realtimeChannel);
  if(window.EPI_CONFIG?.REALTIME===false) return;
  realtimeChannel=sb.channel('gestao-epi-live')
    .on('postgres_changes',{event:'*',schema:'public',table:'movimentacoes_epi'},scheduleReload)
    .on('postgres_changes',{event:'*',schema:'public',table:'colaboradores'},scheduleReload)
    .on('postgres_changes',{event:'*',schema:'public',table:'epis'},scheduleReload)
    .subscribe(status=>{
      if(status==='SUBSCRIBED') setStatus(`Tempo real ativo • ${movements.length} movimentações`);
    });
}

function clearAuthorizationWatch(){
  if(authorizationWatchTimer){
    clearInterval(authorizationWatchTimer);
    authorizationWatchTimer=null;
  }
  authorizationCheckBusy=false;
}

// Avisos de acesso por e-mail (servidor do app, infra/railway/app/avisos.mjs):
// 'pedido' avisa o administrador; 'liberado' avisa a pessoa. Não trava a tela.
const avisosPedidos=new Set(); // a tela de espera repete o showApp a cada 30 s: o pedido sai uma vez
async function avisarAcesso(tipo,email){
  if(tipo==='pedido'){
    const {data:{session}}=await sb.auth.getSession();
    const quem=session?.user?.email||'';
    if(avisosPedidos.has(quem)) return false;
    avisosPedidos.add(quem);
  }
  try{
    const {data:{session}}=await sb.auth.getSession();
    if(!session?.access_token) return;
    const r=await fetch('/api/avisos',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({tipo,email})});
    const j=await r.json().catch(()=>({}));
    if(tipo==='liberado'&&j.resultado==='enviado') return true;
  }catch(err){console.warn('[AVISOS]',err)}
  return false;
}
async function registerCurrentUserAccess(){
  const {data,error}=await sb.rpc('epi_register_access_request');
  if(error){
    console.error('[AUTORIZAÇÕES] Falha ao registrar solicitação de acesso:',error);
    return null;
  }
  const row=Array.isArray(data)?data[0]:data;
  return row||null;
}

let ultimoErroAcessoRede=false;
async function userIsAuthorized(){
  const {data,error}=await sb.rpc('epi_user_is_authorized');
  ultimoErroAcessoRede=Boolean(error&&erroDeRede(error));
  if(error){
    console.error('[AUTORIZAÇÕES] Falha ao verificar acesso:',error);
    return false;
  }
  return data===true;
}

function showWaitingAccess(session){
  waitingSession=session||null;
  currentIsAdmin=false; currentPerms=new Set();
  authorizedUsers=[];
  if($('authzNavBtn')) $('authzNavBtn').hidden=true;

  $('authScreen').classList.add('hidden');

  fimAbertura();
  $('epiApp').classList.add('app-hidden');
  $('accessWaitScreen').classList.remove('hidden');
  $('accessWaitEmail').textContent=session?.user?.email || 'Conta autenticada';
  refreshIcons();

  clearAuthorizationWatch();
  authorizationWatchTimer=setInterval(async()=>{
    if(authorizationCheckBusy) return;
    authorizationCheckBusy=true;
    try{
      if(await userIsAuthorized()){
        const current=waitingSession;
        clearAuthorizationWatch();
        await showApp(current);
      }
    }finally{
      authorizationCheckBusy=false;
    }
  },3000);
}

async function checkWaitingAccessNow(){
  if(authorizationCheckBusy) return;
  authorizationCheckBusy=true;
  const button=$('accessWaitCheckBtn');
  if(button) button.disabled=true;
  try{
    if(await userIsAuthorized()){
      const current=waitingSession;
      clearAuthorizationWatch();
      await showApp(current);
    }
  }finally{
    authorizationCheckBusy=false;
    if(button) button.disabled=false;
  }
}

function profileData(session){
  const user=session?.user;
  const meta=user?.user_metadata||{};
  const email=user?.email||'';
  return {
    name:String(meta.epi_display_name||email.split('@')[0]||'Usuário').trim(),
    avatar:String(meta.epi_avatar_url||'').trim()
  };
}

function setProfileImage(img,initial,name,avatar){
  if(!img||!initial) return;
  initial.textContent=(name.charAt(0)||'U').toLocaleUpperCase('pt-BR');

  if(avatar){
    img.src=avatar;
    img.alt=`Foto de ${name}`;
    img.hidden=false;
    initial.hidden=true;
    img.onerror=()=>{
      img.hidden=true;
      initial.hidden=false;
    };
  }else{
    img.removeAttribute('src');
    img.hidden=true;
    initial.hidden=false;
  }
}

function renderSideUserProfile(session){
  const {name,avatar}=profileData(session);
  if($('sideUserName')) $('sideUserName').textContent=name;
  setProfileImage($('sideUserAvatar'),$('sideUserInitial'),name,avatar);
}

let profilePreviewObjectUrl='';
let profileRemoverFoto=false;

function closeProfileEditor(){
  profileRemoverFoto=false;
  if(profilePreviewObjectUrl){
    URL.revokeObjectURL(profilePreviewObjectUrl);
    profilePreviewObjectUrl='';
  }
  if($('profileModal')) $('profileModal').classList.add('hidden');
  if($('profilePhotoInput')) $('profilePhotoInput').value='';
  if($('profileFileName')) $('profileFileName').textContent='Nenhuma nova imagem selecionada.';
  if($('profileMsg')) $('profileMsg').textContent='';
}

async function openProfileEditor(){
  const {data:{session}}=await sb.auth.getSession();
  if(!session) return;

  const {name,avatar}=profileData(session);
  $('profileNameInput').value=name;
  $('profileFileName').textContent='Nenhuma nova imagem selecionada.';
  $('profileMsg').textContent='';
  setProfileImage($('profilePreviewImg'),$('profilePreviewInitial'),name,avatar);
  // Conta (e-mail do login) e nível de acesso, só para leitura.
  if($('profileEmail')) $('profileEmail').textContent=session.user?.email||'';
  if($('profileAcesso')){
    $('profileAcesso').textContent=currentIsAdmin?'Administrador':'Usuário';
    $('profileAcesso').classList.toggle('is-admin',!!currentIsAdmin);
  }
  profileRemoverFoto=false;
  if($('profileRemoveBtn')) $('profileRemoveBtn').hidden=!avatar;
  $('profileModal').classList.remove('hidden');
  refreshIcons();
}

// "Remover foto": volta às iniciais; só vale depois de Salvar perfil.
if($('profileRemoveBtn')) $('profileRemoveBtn').addEventListener('click',()=>{
  profileRemoverFoto=true;
  if(profilePreviewObjectUrl){URL.revokeObjectURL(profilePreviewObjectUrl);profilePreviewObjectUrl=''}
  if($('profilePhotoInput')) $('profilePhotoInput').value='';
  const name=$('profileNameInput').value.trim()||'Usuário';
  setProfileImage($('profilePreviewImg'),$('profilePreviewInitial'),name,'');
  $('profileFileName').textContent='A foto será removida ao salvar.';
  $('profileRemoveBtn').hidden=true;
});

if($('sideUserProfile')) $('sideUserProfile').addEventListener('click',openProfileEditor);
if($('profileModalClose')) $('profileModalClose').addEventListener('click',closeProfileEditor);
if($('profileCancelBtn')) $('profileCancelBtn').addEventListener('click',closeProfileEditor);

if($('profileModal')) $('profileModal').addEventListener('click',e=>{
  if(e.target===$('profileModal')) closeProfileEditor();
});

document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && $('profileModal') && !$('profileModal').classList.contains('hidden')){
    closeProfileEditor();
  }
});

if($('profilePhotoInput')) $('profilePhotoInput').addEventListener('change',async e=>{
  const file=e.target.files?.[0];
  if(!file) return;

  const allowed=['image/jpeg','image/png','image/webp'];
  if(!allowed.includes(file.type)){
    e.target.value='';
    $('profileFileName').textContent='Formato inválido. Use JPG, PNG ou WEBP.';
    return;
  }
  if(file.size>2*1024*1024){
    e.target.value='';
    $('profileFileName').textContent='A imagem ultrapassa 2 MB.';
    return;
  }

  if(profilePreviewObjectUrl) URL.revokeObjectURL(profilePreviewObjectUrl);
  profilePreviewObjectUrl=URL.createObjectURL(file);
  $('profileFileName').textContent=file.name;
  profileRemoverFoto=false;
  if($('profileRemoveBtn')) $('profileRemoveBtn').hidden=false;

  const name=$('profileNameInput').value.trim()||'Usuário';
  setProfileImage($('profilePreviewImg'),$('profilePreviewInitial'),name,profilePreviewObjectUrl);
});

if($('profileNameInput')) $('profileNameInput').addEventListener('input',()=>{
  const name=$('profileNameInput').value.trim()||'Usuário';
  const initial=$('profilePreviewInitial');
  if(initial) initial.textContent=(name.charAt(0)||'U').toLocaleUpperCase('pt-BR');
});

if($('profileForm')) $('profileForm').addEventListener('submit',async e=>{
  e.preventDefault();

  const msg=$('profileMsg');
  const name=$('profileNameInput').value.trim();
  const file=$('profilePhotoInput').files?.[0]||null;

  if(!name){
    msg.textContent='Informe o nome que deseja exibir.';
    return;
  }

  msg.textContent='Salvando perfil...';

  try{
    const {data:{session}}=await sb.auth.getSession();
    const user=session?.user;
    if(!user) throw new Error('Sessão não encontrada.');

    const meta=user.user_metadata||{};
    let avatarUrl=profileRemoverFoto?'':String(meta.epi_avatar_url||'');

    if(file){
      const ext=(file.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'');
      const path=`${user.id}/avatar-${Date.now()}.${ext||'jpg'}`;

      const {error:uploadError}=await sb.storage
        .from('profile-avatars')
        .upload(path,file,{
          cacheControl:'3600',
          upsert:false,
          contentType:file.type
        });

      if(uploadError) throw uploadError;

      const {data:publicData}=sb.storage.from('profile-avatars').getPublicUrl(path);
      avatarUrl=publicData?.publicUrl||'';
    }

    const {error:updateError}=await sb.auth.updateUser({
      data:{
        epi_display_name:name,
        epi_avatar_url:avatarUrl
      }
    });
    if(updateError) throw updateError;

    const {data:{session:updatedSession}}=await sb.auth.getSession();
    renderSideUserProfile(updatedSession);
    msg.textContent='Perfil atualizado.';

    setTimeout(()=>closeProfileEditor(),550);
  }catch(err){
    console.error('[PERFIL]',err);
    msg.textContent=`Erro: ${err.message||err}`;
  }
});

async function showApp(session){
  if(!navigator.onLine&&showAppOffline(session)) return;
  await registerCurrentUserAccess();
  const authorized=await userIsAuthorized();
  if(!authorized&&ultimoErroAcessoRede&&showAppOffline(session)) return;

  if(!authorized){
    avisarAcesso('pedido');
    showWaitingAccess(session);
    return;
  }

  clearAuthorizationWatch();
  waitingSession=null;
  $('accessWaitScreen').classList.add('hidden');
  $('authScreen').classList.add('hidden');
  fimAbertura();
  $('epiApp').classList.remove('app-hidden');
  $('userEmail').textContent=session?.user?.email || '';
  renderSideUserProfile(session);
  refreshIcons();

  // App instalado: pede ao aparelho para não apagar a sessão quando faltar espaço.
  if(manterConectado()&&matchMedia('(display-mode: standalone)').matches) navigator.storage?.persist?.().catch(()=>{});

  await loadAdminAccess();
  await loadAll();
  startRealtime();
}
// Some com a tela de abertura (index.html) quando já se sabe o que mostrar.
function fimAbertura(){document.documentElement.classList.remove('abrindo')}
function showAuth(message=''){
  clearAuthorizationWatch();
  waitingSession=null;
  currentIsAdmin=false; currentPerms=new Set();
  authorizedUsers=[];
  document.querySelectorAll('[data-admin-only]').forEach(el=>{el.hidden=true});
  $('epiApp').classList.add('app-hidden');
  $('accessWaitScreen').classList.add('hidden');
  if($('authScreen').classList.contains('hidden')) authEntrada(true);
  $('authScreen').classList.remove('hidden');
  fimAbertura();
  authAviso(message,'ok');
  if(realtimeChannel){sb.removeChannel(realtimeChannel);realtimeChannel=null}
  refreshIcons();
}

// Cloudflare Turnstile no login: a caixinha "Verifique se você é humano" gera
// um token de uso único, que vai junto no Entrar e no Criar conta e é
// conferido pelo servidor de autenticação. No localhost usa a chave de teste
// da Cloudflare (sempre passa). Se o script da Cloudflare não carregar, o
// login segue sem token (o servidor decide).
let captchaToken='', captchaId=null;
// Aviso do login: 'ok' (verde), 'erro' (vermelho) ou neutro.
function authAviso(texto='',tipo=''){
  const el=$('authMsg');
  el.textContent=texto;
  el.className='msg'+(texto&&tipo?` is-${tipo}`:'');
}
// O servidor de login responde em inglês: traduz o que aparece no dia a dia.
function erroLogin(error){
  const t=String(error?.message||'');
  if(/invalid login credentials/i.test(t)) return 'E-mail ou senha incorretos.';
  if(/email not confirmed/i.test(t)) return 'Confirme seu e-mail pelo link que enviamos e depois entre.';
  if(/already registered|already exists/i.test(t)) return 'Este e-mail já tem conta. Use Entrar ou Entrar com Google.';
  if(/captcha/i.test(t)) return 'A verificação de segurança expirou. Tente de novo.';
  if(/rate limit|too many|security purposes/i.test(t)) return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.';
  if(/password/i.test(t)) return 'Senha não aceita. Use pelo menos 6 caracteres e evite senhas muito comuns.';
  if(/invalid.*email|validate email|email address/i.test(t)) return 'E-mail inválido. Confira o que foi digitado.';
  if(/signups? not allowed|signup.*disabled/i.test(t)) return 'A criação de contas está desativada. Fale com o administrador.';
  if(/fetch|network|timeout/i.test(t)) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  return t||'Não foi possível entrar. Tente de novo.';
}
// No celular o login abre só com a arte e os dois botões; e-mail e senha vêm
// depois do toque (o voltar do aparelho retorna). No PC a classe não muda nada.
function authEntrada(sim){$('authScreen').classList.toggle('is-entrada',sim)}
$('authAbreEmail').addEventListener('click',()=>{
  authAviso(); authEntrada(false);
  history.pushState({epiLogin:1},'');
  window.scrollTo(0,0);
  $('authEmail').focus({preventScroll:true});
});
$('authVoltar').addEventListener('click',()=>{
  if(history.state?.epiLogin) history.back(); else {authAviso(); authEntrada(true)}
});
window.addEventListener('popstate',()=>{
  if($('authScreen').classList.contains('hidden')) return;
  authAviso(); authEntrada(true);
});
// A chave só existe na tela do celular; no PC continua sempre conectado.
function querManter(){const c=$('authManter');return !c.closest('label').getClientRects().length||c.checked}
$('authOlho').addEventListener('click',()=>{
  const campo=$('authPassword'), mostrar=campo.type==='password';
  campo.type=mostrar?'text':'password';
  $('authOlho').setAttribute('aria-pressed',String(mostrar));
  $('authOlho').setAttribute('aria-label',mostrar?'Ocultar senha':'Mostrar senha');
  $('authOlho').innerHTML=`<i data-lucide="${mostrar?'eye-off':'eye'}" aria-hidden="true"></i>`;
  refreshIcons();
});
function montarCaptcha(){
  const box=$('authCaptcha');
  if(!box||captchaId!==null||!window.turnstile) return;
  const local=/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const sitekey=local?'1x00000000000000000000AA':window.EPI_CONFIG?.TURNSTILE_SITE_KEY;
  if(!sitekey) return;
  captchaId=window.turnstile.render(box,{
    sitekey,theme:'dark',language:'pt-br',size:'flexible',appearance:'interaction-only',
    callback:t=>{captchaToken=t;estadoCaptcha('ok')},
    'before-interactive-callback':()=>estadoCaptcha('pedindo'),
    'after-interactive-callback':()=>estadoCaptcha(captchaToken?'ok':'verificando'),
    'expired-callback':()=>{captchaToken='';estadoCaptcha('verificando')},
    'error-callback':()=>{captchaToken='';estadoCaptcha('falhou')}
  });
  if(!captchaToken&&!box.classList.contains('pedindo')) estadoCaptcha('verificando');
}
// A caixa da Cloudflare só aparece quando ela pede um clique; no resto do
// tempo esta linha mostra o resultado de verdade da verificação.
function estadoCaptcha(estado){
  $('authCaptcha').classList.toggle('pedindo',estado==='pedindo');
  const el=$('authSeguro');
  const [icone,texto]={verificando:['loader-circle','Verificando segurança...'],ok:['shield-check','Verificado pela Cloudflare'],falhou:['shield-alert','A verificação falhou. Recarregue a página.']}[estado]||[];
  el.hidden=!texto;
  el.className='auth-seguro is-'+estado;
  el.innerHTML=texto?`<i data-lucide="${icone}" aria-hidden="true"></i>${texto}`:'';
  refreshIcons();
}
window.epiTurnstilePronto=montarCaptcha;
if(window.turnstile) montarCaptcha();
async function usarCaptcha(){
  if(captchaId===null) return {ok:true,token:undefined};
  // A verificação roda por trás; se ainda não terminou, espera até 10 s.
  if(!captchaToken){
    authAviso('Verificando segurança...');
    for(let i=0;i<40&&!captchaToken;i++) await new Promise(r=>setTimeout(r,250));
  }
  if(!captchaToken){authAviso('Confirme a verificação de segurança acima do botão Entrar.','erro');return {ok:false}}
  const token=captchaToken;
  captchaToken='';
  estadoCaptcha('verificando');
  try{window.turnstile.reset(captchaId)}catch(_){}
  return {ok:true,token};
}
$('loginForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const email=$('authEmail').value.trim(), password=$('authPassword').value;
  const botao=$('authEntrar');
  if(botao.disabled) return;
  botao.disabled=true;
  try{
    const cap=await usarCaptcha(); if(!cap.ok) return;
    authAviso('Entrando...');
    definirManter(querManter());
    const {data,error}=await sb.auth.signInWithPassword({email,password,options:{captchaToken:cap.token}});
    if(error){authAviso(erroLogin(error),'erro');return}
    await showApp(data.session);
  }finally{botao.disabled=false}
});
$('signupBtn').addEventListener('click',async()=>{
  const email=$('authEmail').value.trim(), password=$('authPassword').value;
  if(!email||password.length<6){authAviso('Para criar a conta, preencha o e-mail e uma senha com pelo menos 6 caracteres.','erro');return}
  const cap=await usarCaptcha(); if(!cap.ok) return;
  authAviso('Criando conta...');
  definirManter(querManter());
  const {data,error}=await sb.auth.signUp({email,password,options:{emailRedirectTo:authRedirectUrl(),captchaToken:cap.token}});
  if(error){authAviso(erroLogin(error),'erro');return}
  if(data.session){await showApp(data.session)}
  else authAviso('Conta criada. Confirme o e-mail enviado e depois entre.','ok');
});
$('googleBtn').addEventListener('click',async()=>{
  authAviso('Abrindo o Google...');
  definirManter(true);
  const {error}=await sb.auth.signInWithOAuth({
    provider:'google',
    options:{redirectTo:authRedirectUrl()}
  });
  if(error) authAviso(erroLogin(error),'erro');
});
async function signOutCurrentSession(){
  clearAuthorizationWatch();
  // 'local': encerra só a sessão deste aparelho; os outros continuam conectados.
  await sb.auth.signOut({scope:'local'});
  showAuth('Sessão encerrada.');
}
$('signOutBtn').addEventListener('click',signOutCurrentSession);
if($('accessWaitSignOutBtn')) $('accessWaitSignOutBtn').addEventListener('click',signOutCurrentSession);
if($('accessWaitCheckBtn')) $('accessWaitCheckBtn').addEventListener('click',checkWaitingAccessNow);

sb.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT') showAuth();
  if(event==='SIGNED_IN' && session) {
    $('userEmail').textContent=session.user.email||'';
  }
});

(async function init(){
  $('nData').value=todayLocal();
  $('nQtd').value=1;
  $('nResp').value='Jeferson';
  refreshIcons();
  let session=null, falhaRede=!navigator.onLine;
  try{
    const {data,error}=await sb.auth.getSession();
    session=data?.session||null;
    if(error&&erroDeRede(error)) falhaRede=true;
  }catch(err){console.warn('[OFFLINE] Sessão indisponível:',err);falhaRede=true}
  if(session) await showApp(session);
  // Sem internet (ou sinal fraco que não responde): abre com a cópia do aparelho.
  else if(falhaRede&&showAppOffline(null)) return;
  else showAuth();
})();
