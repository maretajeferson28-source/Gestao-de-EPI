window.EPI_CONFIG = {
  SUPABASE_URL: "https://jrzviiaywfjaawwkwgze.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_6dGPVd27-e8WkjMYOjaByQ_lXqp7Ool",
  // Sem o serviço realtime no Railway: a tela recarrega após cada gravação.
  REALTIME: false,
  // Cloudflare Turnstile no login (chave pública do widget "Gestão de EPI - Login").
  TURNSTILE_SITE_KEY: "0x4AAAAAAF-suAbxUXKjNMbD"
};

document.title = "Gestão de EPI";

// Hover contextual dos botões do anexador de imagem.
(() => {
  if (!document.querySelector('link[data-variant-image-actions]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'css/variant-image-actions.css?v=20261002-2';
    link.dataset.variantImageActions = 'true';
    document.head.appendChild(link);
  }
})();

// Identidade visual do app: logo no menu lateral e favicon da aba.
(() => {
  const APP_LOGO = "/assets/app-brand/logo.png?v=20261001";

  const applyBrand = () => {
    let favicon = document.querySelector('link[data-epi-favicon]');
    if (!favicon) {
      favicon = document.createElement('link');
      favicon.rel = 'icon';
      favicon.type = 'image/png';
      favicon.dataset.epiFavicon = 'true';
      document.head.appendChild(favicon);
    }
    favicon.href = '/assets/app-brand/favicon-32.png?v=20261001';

    if (!document.getElementById('epiBrandStyle')) {
      const style = document.createElement('style');
      style.id = 'epiBrandStyle';
      style.textContent = `
        .brand-badge .shield.app-brand-logo{
          width:38px!important;
          height:38px!important;
          border:0!important;
          border-radius:0!important;
          background:transparent!important;
          color:inherit!important;
          overflow:visible!important;
          display:grid!important;
          place-items:center!important;
        }
        .brand-badge .shield.app-brand-logo img{
          display:block!important;
          width:38px!important;
          height:38px!important;
          object-fit:contain!important;
        }
      `;
      document.head.appendChild(style);
    }

    const shield = document.querySelector('.brand-badge .shield');
    if (shield && !shield.classList.contains('app-brand-logo')) {
      shield.classList.add('app-brand-logo');
      shield.innerHTML = `<img src="${APP_LOGO}" alt="Logo Gestão de EPI">`;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyBrand, { once: true });
  } else {
    applyBrand();
  }
})();

// Leitura de NF-e e conferência antes do salvamento atômico no Supabase.
(() => {
  if (!document.querySelector('link[data-nfe-module]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'css/nfe.css?v=20261002-stock-1';
    link.dataset.nfeModule = 'true';
    document.head.appendChild(link);
  }

  if (!document.querySelector('link[data-nfe-icon-style]')) {
    const iconLink = document.createElement('link');
    iconLink.rel = 'stylesheet';
    iconLink.href = 'css/nfe-icon.css';
    iconLink.dataset.nfeIconStyle = 'true';
    document.head.appendChild(iconLink);
  }

  if (!document.querySelector('script[data-nfe-module]')) {
    const script = document.createElement('script');
    script.src = 'js/nfe.js?v=20261117-50';
    script.dataset.nfeModule = 'true';
    document.body.appendChild(script);
  }

  if (!document.querySelector('script[data-nfe-barcode]')) {
    const barcodeScript = document.createElement('script');
    barcodeScript.src = 'js/nfe-barcode.js';
    barcodeScript.dataset.nfeBarcode = 'true';
    document.body.appendChild(barcodeScript);
  }

  if (!document.querySelector('script[data-nfe-stock-reader]')) {
    const stockReaderScript = document.createElement('script');
    stockReaderScript.src = 'js/nfe-stock-reader.js?v=20261117-1';
    stockReaderScript.dataset.nfeStockReader = 'true';
    document.body.appendChild(stockReaderScript);
  }
})();

// Complementos visuais e de consulta.
window.addEventListener('load', () => {
  if (!document.querySelector('script[data-ca-user-tools]')) {
    const script = document.createElement('script');
    script.src = 'js/ca-user-tools.js?v=20261117-50ci';
    script.dataset.caUserTools = 'true';
    document.body.appendChild(script);
  }

  if (!document.querySelector('script[data-dashboard-admin-colors]')) {
    const chartScript = document.createElement('script');
    chartScript.src = 'js/dashboard-admin-colors.js';
    chartScript.dataset.dashboardAdminColors = 'true';
    document.body.appendChild(chartScript);
  }

  if (!document.querySelector('script[data-stock-nav]')) {
    const stockNavScript = document.createElement('script');
    stockNavScript.src = 'js/stock-nav.js?v=20261119-1';
    stockNavScript.dataset.stockNav = 'true';
    document.body.appendChild(stockNavScript);
  }

  if (!document.querySelector('script[data-estoque-salas]')) {
    const estoqueSalasScript = document.createElement('script');
    estoqueSalasScript.src = 'js/estoque-salas.js?v=20261119-1';
    estoqueSalasScript.dataset.estoqueSalas = 'true';
    document.body.appendChild(estoqueSalasScript);
  }

  if (!document.querySelector('script[data-avulsa-uniforme]')) {
    const avulsaUniScript = document.createElement('script');
    avulsaUniScript.src = 'js/avulsa-uniforme.js?v=20261117-50';
    avulsaUniScript.dataset.avulsaUniforme = 'true';
    document.body.appendChild(avulsaUniScript);
  }

  if (!document.querySelector('script[data-notas-lista]')) {
    const notasListaScript = document.createElement('script');
    notasListaScript.src = 'js/notas-lista.js?v=20261217-1';
    notasListaScript.dataset.notasLista = 'true';
    document.body.appendChild(notasListaScript);
  }

  if (!document.querySelector('script[data-administracao]')) {
    const admScript = document.createElement('script');
    admScript.src = 'js/administracao.js?v=20261211-2';
    admScript.dataset.administracao = 'true';
    document.body.appendChild(admScript);
  }

  if (!document.querySelector('script[data-avisos-email]')) {
    const avisosEmailScript = document.createElement('script');
    avisosEmailScript.src = 'js/avisos-email.js?v=20261211-5';
    avisosEmailScript.dataset.avisosEmail = 'true';
    document.body.appendChild(avisosEmailScript);
  }

  if (!document.querySelector('script[data-historico-alt]')) {
    const historicoAltScript = document.createElement('script');
    historicoAltScript.src = 'js/historico.js?v=20261230-1';
    historicoAltScript.dataset.historicoAlt = 'true';
    document.body.appendChild(historicoAltScript);
  }

  if (!document.querySelector('script[data-entrega-celular]')) {
    const entregaCelScript = document.createElement('script');
    entregaCelScript.src = 'js/entrega-celular.js?v=20261229-13';
    entregaCelScript.dataset.entregaCelular = 'true';
    document.body.appendChild(entregaCelScript);
  }

  if (!document.querySelector('script[data-painel-dinamico]')) {
    const painelDinScript = document.createElement('script');
    painelDinScript.src = 'js/painel-dinamico.js?v=20261211-4';
    painelDinScript.dataset.painelDinamico = 'true';
    document.body.appendChild(painelDinScript);
  }

  if (!document.querySelector('script[data-perfis]')) {
    const perfisScript = document.createElement('script');
    perfisScript.src = 'js/perfis.js?v=20261215-1';
    perfisScript.dataset.perfis = 'true';
    document.body.appendChild(perfisScript);
  }

  if (!document.querySelector('script[data-precos]')) {
    const precosScript = document.createElement('script');
    precosScript.src = 'js/precos.js?v=20261230-2';
    precosScript.dataset.precos = 'true';
    document.body.appendChild(precosScript);
  }

  if (!document.querySelector('script[data-stock-entry]')) {
    const stockEntryScript = document.createElement('script');
    stockEntryScript.src = 'js/stock-entry.js?v=20261230-1';
    stockEntryScript.dataset.stockEntry = 'true';
    document.body.appendChild(stockEntryScript);
  }

  if (!document.querySelector('script[data-autocompletar]')) {
    const autocompletarScript = document.createElement('script');
    autocompletarScript.src = 'js/autocompletar.js?v=20261030-1';
    autocompletarScript.dataset.autocompletar = 'true';
    document.body.appendChild(autocompletarScript);
  }

  if (!document.querySelector('script[data-fila]')) {
    const filaScript = document.createElement('script');
    filaScript.src = 'js/fila.js?v=20261230-4';
    filaScript.dataset.fila = 'true';
    document.body.appendChild(filaScript);
  }

  if (!document.querySelector('script[data-programar]')) {
    const programarScript = document.createElement('script');
    programarScript.src = 'js/programar.js?v=20261119-1';
    programarScript.dataset.programar = 'true';
    document.body.appendChild(programarScript);
  }

  if (!document.querySelector('script[data-os-folha]')) {
    const osFolhaScript = document.createElement('script');
    osFolhaScript.src = 'js/os-folha.js?v=20261106-17';
    osFolhaScript.dataset.osFolha = 'true';
    document.body.appendChild(osFolhaScript);
  }

  if (!document.querySelector('script[data-pendencias]')) {
    const pendenciasScript = document.createElement('script');
    pendenciasScript.src = 'js/pendencias.js?v=20261229-1';
    pendenciasScript.dataset.pendencias = 'true';
    document.body.appendChild(pendenciasScript);
  }

  if (!document.querySelector('script[data-dash-hero]')) {
    const dashHeroScript = document.createElement('script');
    dashHeroScript.src = 'js/dash-hero.js?v=20261203-1';
    dashHeroScript.dataset.dashHero = 'true';
    document.body.appendChild(dashHeroScript);
  }
  if (!document.querySelector('script[data-ca-ficha]')) {
    const caFichaScript = document.createElement('script');
    caFichaScript.src = 'js/ca-ficha.js?v=20261229-5';
    caFichaScript.dataset.caFicha = 'true';
    document.body.appendChild(caFichaScript);
  }
  if (!document.querySelector('script[data-dash-kpis]')) {
    const dashKpisScript = document.createElement('script');
    dashKpisScript.src = 'js/dash-kpis.js?v=20261217-1';
    dashKpisScript.dataset.dashKpis = 'true';
    document.body.appendChild(dashKpisScript);
  }
  if (!document.querySelector('script[data-dash-faixa]')) {
    const dashFaixaScript = document.createElement('script');
    dashFaixaScript.src = 'js/dash-faixa.js?v=20261118-3';
    dashFaixaScript.dataset.dashFaixa = 'true';
    document.body.appendChild(dashFaixaScript);
  }
  if (!document.querySelector('script[data-economia]')) {
    const economiaScript = document.createElement('script');
    economiaScript.src = 'js/economia.js?v=20261217-6';
    economiaScript.dataset.economia = 'true';
    document.body.appendChild(economiaScript);
  }
  if (!document.querySelector('script[data-valor-gasto]')) {
    const valorGastoScript = document.createElement('script');
    valorGastoScript.src = 'js/valor-gasto.js?v=20261117-1';
    valorGastoScript.dataset.valorGasto = 'true';
    document.body.appendChild(valorGastoScript);
  }
  if (!document.querySelector('script[data-dash-palco]')) {
    const dashPalcoScript = document.createElement('script');
    dashPalcoScript.src = 'js/dash-palco.js?v=20261118-1';
    dashPalcoScript.dataset.dashPalco = 'true';
    document.body.appendChild(dashPalcoScript);
  }
  if (!document.querySelector('script[data-moldura]')) {
    const molduraScript = document.createElement('script');
    molduraScript.src = 'js/moldura.js?v=20261203-1';
    molduraScript.dataset.moldura = 'true';
    document.body.appendChild(molduraScript);
  }
  if (!document.querySelector('script[data-menu-grupos]')) {
    const menuGruposScript = document.createElement('script');
    menuGruposScript.src = 'js/menu-grupos.js?v=20261203-1';
    menuGruposScript.dataset.menuGrupos = 'true';
    document.body.appendChild(menuGruposScript);
  }

  if (!document.querySelector('script[data-ciepi]')) {
    const ciepiScript = document.createElement('script');
    ciepiScript.src = 'js/ciepi.js?v=20261118-4';
    ciepiScript.dataset.ciepi = 'true';
    document.body.appendChild(ciepiScript);
  }

  if (!document.querySelector('script[data-mobile-preview]')) {
    const mobilePreviewScript = document.createElement('script');
    mobilePreviewScript.src = 'js/mobile-preview.js?v=20261117-50';
    mobilePreviewScript.dataset.mobilePreview = 'true';
    document.body.appendChild(mobilePreviewScript);
  }

  if (!document.querySelector('script[data-termo]')) {
    const termoScript = document.createElement('script');
    termoScript.src = 'js/termo.js?v=20261229-3';
    termoScript.dataset.termo = 'true';
    document.body.appendChild(termoScript);
  }

  if (!document.querySelector('script[data-checklist]')) {
    const checklistScript = document.createElement('script');
    checklistScript.src = 'js/checklist.js?v=20261230-2';
    checklistScript.dataset.checklist = 'true';
    document.body.appendChild(checklistScript);
  }

  if (!document.querySelector('script[data-checklist-pc]')) {
    const checklistPcScript = document.createElement('script');
    checklistPcScript.src = 'js/checklist-pc.js?v=20261203-10';
    checklistPcScript.dataset.checklistPc = 'true';
    document.body.appendChild(checklistPcScript);
  }

  if (!document.querySelector('script[data-checklist-folha]')) {
    const checklistFolhaScript = document.createElement('script');
    checklistFolhaScript.src = 'js/checklist-folha.js?v=20261210-2';
    checklistFolhaScript.dataset.checklistFolha = 'true';
    document.body.appendChild(checklistFolhaScript);
  }

  if (!document.querySelector('script[data-termo-captura]')) {
    const termoCapturaScript = document.createElement('script');
    termoCapturaScript.src = 'js/termo-captura.js?v=20261229-9';
    termoCapturaScript.dataset.termoCaptura = 'true';
    document.body.appendChild(termoCapturaScript);
  }

  if (!document.querySelector('script[data-colab-painel]')) {
    const colabPainelScript = document.createElement('script');
    colabPainelScript.src = 'js/colab-painel.js?v=20261229-3';
    colabPainelScript.dataset.colabPainel = 'true';
    document.body.appendChild(colabPainelScript);
  }

  if (!document.querySelector('script[data-colab-celular]')) {
    const colabCelScript = document.createElement('script');
    colabCelScript.src = 'js/colab-celular.js?v=20261229-3';
    colabCelScript.dataset.colabCelular = 'true';
    document.body.appendChild(colabCelScript);
  }

  if (!document.querySelector('script[data-historico]')) {
    const historicoScript = document.createElement('script');
    historicoScript.src = 'js/historico-colab.js?v=20261116-2';
    historicoScript.dataset.historico = 'true';
    document.body.appendChild(historicoScript);
  }

  if (!document.querySelector('script[data-face]')) {
    const faceScript = document.createElement('script');
    faceScript.src = 'js/face-compare.js?v=20261019-1';
    faceScript.dataset.face = 'true';
    document.body.appendChild(faceScript);
  }
}, { once: true });
