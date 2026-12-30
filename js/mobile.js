(() => {
  'use strict';
  // As folhas dos módulos são inseridas dinamicamente antes deste script.
  const mobileStyle = document.querySelector('link[href^="css/mobile.css"]');
  if (mobileStyle) document.head.appendChild(mobileStyle);
  const media = matchMedia('(max-width:720px)');
  const app = document.getElementById('epiApp');
  const sidebar = app?.querySelector('.sidebar');
  const topbar = app?.querySelector('.topbar');
  const main = app?.querySelector('.main');
  if (!sidebar || !topbar) return;
  const icon = (name) => `<i data-lucide="${name}" aria-hidden="true"></i>`;
  const menuButton = document.createElement('button');
  menuButton.type = 'button';
  menuButton.className = 'mobile-only mobile-icon-btn';
  menuButton.innerHTML = icon('menu');
  menuButton.setAttribute('aria-label', 'Abrir menu');
  menuButton.setAttribute('aria-expanded', 'false');
  sidebar.id = 'mobileMenu';
  menuButton.setAttribute('aria-controls', sidebar.id);
  topbar.prepend(menuButton);
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'mobile-only mobile-icon-btn mobile-menu-close';
  closeButton.setAttribute('aria-label', 'Fechar menu');
  closeButton.innerHTML = icon('x');
  sidebar.prepend(closeButton);
  const backdrop = document.createElement('button');
  backdrop.type = 'button';
  backdrop.className = 'mobile-only mobile-backdrop';
  backdrop.hidden = true;
  backdrop.tabIndex = -1;
  backdrop.setAttribute('aria-label', 'Fechar menu');
  app.appendChild(backdrop);
  const signOut = document.createElement('button');
  signOut.type = 'button';
  signOut.className = 'mobile-only btn mobile-sair';
  signOut.setAttribute('aria-label', 'Sair da conta');
  signOut.innerHTML = `${icon('log-out')}<span>Sair?</span>`;
  // Ícone ao lado do perfil: o primeiro toque pergunta, o segundo sai.
  let sairTimer = 0;
  function sairNormal() { clearTimeout(sairTimer); signOut.classList.remove('is-pergunta'); signOut.setAttribute('aria-label', 'Sair da conta'); }
  signOut.addEventListener('click', () => {
    if (signOut.classList.contains('is-pergunta')) { sairNormal(); closeMenu(); document.getElementById('signOutBtn').click(); return; }
    signOut.classList.add('is-pergunta');
    signOut.setAttribute('aria-label', 'Toque de novo para sair da conta');
    sairTimer = setTimeout(sairNormal, 3500);
  });
  sidebar.appendChild(signOut);
  let returnFocus = menuButton;
  function closeMenu() {
    const wasOpen = document.body.classList.contains('mobile-menu-open');
    document.body.classList.remove('mobile-menu-open');
    sairNormal();
    backdrop.hidden = true;
    menuButton.setAttribute('aria-expanded', 'false');
    sidebar.removeAttribute('role');
    sidebar.removeAttribute('aria-modal');
    main.inert = false;
    if (wasOpen && media.matches) returnFocus.focus();
  }
  function openMenu(event) {
    if (!media.matches) return;
    returnFocus = event.currentTarget;
    const nomePerfil = document.getElementById('sideUserName');
    if (nomePerfil) nomePerfil.dataset.cargo = typeof currentIsAdmin !== 'undefined' && currentIsAdmin === true ? 'Administrador' : 'Usuário';
    document.body.classList.add('mobile-menu-open');
    backdrop.hidden = false;
    menuButton.setAttribute('aria-expanded', 'true');
    sidebar.setAttribute('role', 'dialog');
    sidebar.setAttribute('aria-modal', 'true');
    sidebar.setAttribute('aria-label', 'Menu do aplicativo');
    main.inert = true;
    closeButton.focus();
  }
  menuButton.addEventListener('click', openMenu);
  closeButton.addEventListener('click', closeMenu);
  backdrop.addEventListener('click', closeMenu);
  sidebar.addEventListener('click', (event) => {
    if (event.target.closest('[data-page],#sideUserProfile')) closeMenu();
  });
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) return;
    if (!document.body.classList.contains('mobile-menu-open')) return;
    if (event.key === 'Escape') { event.preventDefault(); closeMenu(); }
    if (event.key !== 'Tab') return;
    const focusable = [...sidebar.querySelectorAll('button,a,input,select,[tabindex="0"]')].filter((node) => !node.disabled && node.getClientRects().length);
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  // Início: página de entrada do celular, com saudação e atalhos grandes para
  // as páginas do menu. O botão é mobile-only; no computador nada aparece.
  const navList = sidebar.querySelector('.nav');
  const homeButton = document.createElement('button');
  homeButton.type = 'button';
  homeButton.className = 'mobile-only';
  homeButton.dataset.page = 'inicio';
  homeButton.innerHTML = `<span class="ico">${icon('house')}</span><span class="text">Início</span>`;
  navList.prepend(homeButton);
  const homePage = document.createElement('section');
  homePage.className = 'page mobile-home';
  homePage.dataset.pageContent = 'inicio';
  app.querySelector('.content').prepend(homePage);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  // Barra inferior do celular: Início, C.A., Entrega (botão central), Termo e
  // Estoque. Cada item aciona o botão correspondente do menu lateral, que no
  // celular fica escondido (mobile.css). `action` abre um fluxo próprio (Termo:
  // js/termo-captura.js, só administrador). Sem `page` nem `action`: em breve.
  const TABS = [
    { page: 'inicio', label: 'Início', icon: 'house' },
    { page: 'caepi', label: 'C.A.', icon: 'search' },
    { page: 'nova', label: 'Entrega', icon: 'clipboard-list', main: true },
    { action: 'termo', label: 'Termo', icon: 'shield-check' },
    { page: 'checklist', label: 'Check-list', icon: 'list-checks' }
  ];
  const tabbar = document.createElement('nav');
  tabbar.className = 'mobile-only mobile-tabbar';
  tabbar.setAttribute('aria-label', 'Navegação principal');
  tabbar.innerHTML = TABS.map((tab) => `
    <button type="button" class="mobile-tab${tab.main ? ' is-main' : ''}${tab.page || tab.action ? '' : ' is-soon'}"
      ${tab.page ? `data-tab="${tab.page}"` : tab.action ? `data-action="${tab.action}"` : 'disabled aria-disabled="true" title="Em breve"'}>
      <span class="mobile-tab-icon">${icon(tab.icon)}</span>
      <span class="mobile-tab-label">${escapeHtml(tab.label)}</span>
    </button>`).join('');
  app.appendChild(tabbar);
  tabbar.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="termo"]')) { window.EPI_TERMO_CAPTURA?.abrir(); return; }
    const tab = event.target.closest('[data-tab]');
    if (tab) navList.querySelector(`[data-page="${CSS.escape(tab.dataset.tab)}"]`)?.click();
  });
  window.addEventListener('epi:termo-lista', syncTabbar);
  function syncTabbar() {
    // A lista do Termo cobre a página aberta: enquanto está na tela, só ela acende.
    const noTermo = document.documentElement.classList.contains('tc-lista-aberta');
    const active = noTermo ? '' : sidebar.querySelector('[data-page].active')?.dataset.page;
    tabbar.querySelectorAll('[data-tab]').forEach((tab) => {
      // Item que a pessoa não pode abrir (ex.: Entrega para leitor) some da barra.
      const target = navList.querySelector(`[data-page="${CSS.escape(tab.dataset.tab)}"]`);
      tab.hidden = !target || target.hidden;
      tab.classList.toggle('active', tab.dataset.tab === active);
    });
    const termo = tabbar.querySelector('[data-action="termo"]');
    if (termo) { let admin = false; try { admin = typeof window.epiPode === 'function' ? window.epiPode('entregar.entregar') : currentIsAdmin === true; } catch (_) {} termo.hidden = !admin; termo.classList.toggle('active', noTermo); }
  }

  // Início: resumo rápido das saídas (os atalhos agora estão na barra).
  // As movimentações chegam com a data em "dd/mm/aaaa" (app.js); aceita também "aaaa-mm-dd".
  const toIso = (v) => { const s = String(v || ''); const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return br ? `${br[3]}-${br[2]}-${br[1]}` : s.slice(0, 10); };
  const fmtDate = (v) => { const m = toIso(v).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}` : '—'; };
  let lastHomeHtml = '';
  const MES_CURTO = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  const lanc = (n) => `${n} ${n === 1 ? 'lançamento' : 'lançamentos'}`;
  // Foto da saída: a do C.A. entregue; sem ela, a do C.A. principal do EPI.
  function fotoDe(row) {
    try {
      const vars = typeof epiVariants !== 'undefined' ? epiVariants : [];
      const ca = String(row.ca || '').trim();
      const v = ca && vars.find((x) => x.imagem_path && String(x.ca || '').trim() === ca && (!row.epi_id || x.epi_id === row.epi_id));
      if (v) return v.imagem_path;
      return row.epi_id ? (vars.find((x) => x.epi_id === row.epi_id && x.imagem_path && x.ativo !== false) || {}).imagem_path || null : null;
    } catch (_) { return null; }
  }
  async function pintarFotos() {
    if (typeof variantImageUrl !== 'function') return;
    for (const box of homePage.querySelectorAll('[data-home-foto]')) {
      try { const url = await variantImageUrl(box.dataset.homeFoto); if (url) box.innerHTML = `<img src="${escapeHtml(url)}" alt="" loading="lazy">`; } catch (_) {}
    }
  }
  function renderHome() {
    if (!homePage.classList.contains('active')) return;
    const name = (document.getElementById('sideUserName')?.textContent || '').trim();
    const firstName = name && name !== 'Usuário' ? name.split(/\s+/)[0] : '';
    const list = typeof movements !== 'undefined' && Array.isArray(movements) ? movements : [];
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const month = today.slice(0, 7);
    const qty = (rows) => rows.reduce((sum, row) => sum + (Number(row.quantidade) || 0), 0);
    const hoje = list.filter((row) => toIso(row.data) === today);
    const mes = list.filter((row) => toIso(row.data).slice(0, 7) === month);
    const ultimas = list.slice().sort((a, b) => toIso(b.data).localeCompare(toIso(a.data)) || (b._order ?? 0) - (a._order ?? 0)).slice(0, 20);
    const data = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    const html = `
      <header class="mh-ola">
        <h2>Olá${firstName ? `, ${escapeHtml(firstName)}` : ''} <span aria-hidden="true">👋</span></h2>
        <p>${escapeHtml(data.charAt(0).toUpperCase() + data.slice(1))}</p>
      </header>
      <div class="mh-kpis">
        <div class="mh-kpi is-hoje">${icon('calendar')}<div><span>Saídas hoje</span><strong>${qty(hoje)}</strong><small>${lanc(hoje.length)}</small></div></div>
        <div class="mh-kpi is-mes">${icon('calendar-days')}<div><span>Saídas no mês</span><strong>${qty(mes)}</strong><small>${lanc(mes.length)}</small></div></div>
      </div>
      <section class="mh-ultimas">
        <h3>${icon('package')}Últimas entregas</h3>
        ${ultimas.length ? `<ul>${ultimas.map((row) => {
          const m = toIso(row.data).match(/^(\d{4})-(\d{2})-(\d{2})/);
          const foto = fotoDe(row);
          return `<li>
            <span class="mh-foto"${foto ? ` data-home-foto="${escapeHtml(foto)}"` : ''}>${icon('hard-hat')}</span>
            <span class="mh-info"><strong>${escapeHtml(row.epi || 'EPI')}</strong><small>${escapeHtml(row.colaborador || 'Sem colaborador')}</small></span>
            <span class="mh-qtd">${escapeHtml(row.quantidade ?? '—')}</span>
            <span class="mh-data">${m ? `<b>${m[3]}</b>${MES_CURTO[Number(m[2]) - 1]}` : '—'}</span>
          </li>`;
        }).join('')}</ul>` : '<p class="mobile-home-empty">Nenhuma entrega registrada ainda.</p>'}
      </section>`;
    if (html === lastHomeHtml && homePage.childElementCount) return;
    lastHomeHtml = html;
    homePage.innerHTML = html;
    window.lucide?.createIcons();
    pintarFotos();
  }
  // Os números do resumo vêm do carregamento de dados do app.
  window.addEventListener('epi:data-loaded', renderHome);
  homeButton.addEventListener('click', () => { window.nav?.('inicio'); renderHome(); });

  // Páginas que o celular não mostra (o mobile.css esconde os botões). Se uma
  // delas estiver aberta — o app abre no Dashboard —, vai para a primeira
  // página permitida, que é o Início (primeiro botão do menu).
  const MOBILE_HIDDEN_PAGES = ['dashboard', 'movimentacoes', 'notas', 'ciepi', 'programar', 'estoque'];
  // Celular deitado (a assinatura vira a tela) passa dos 720px, mas continua celular:
  // sem isto o app achava que virou PC e trocava a página aberta por trás.
  const telefone = () => matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) <= 720;
  let autoPage = null;
  function leaveHiddenPage() {
    if (!media.matches || app.classList.contains('app-hidden')) return;
    const active = sidebar.querySelector('[data-page].active');
    const preferred = [...sidebar.querySelectorAll('.nav [data-page]')]
      .find((button) => !button.hidden && !MOBILE_HIDDEN_PAGES.includes(button.dataset.page));
    if (!preferred) return;
    // Programar é só do PC: no celular, quem é mandado para ela cai na Fila.
    const fila = active?.dataset.page === 'programar' && navList.querySelector('[data-page="fila"]');
    if (fila && !fila.hidden) { fila.click(); return; }
    const onHidden = !active || MOBILE_HIDDEN_PAGES.includes(active.dataset.page);
    const betterAuto = autoPage && active?.dataset.page === autoPage && preferred.dataset.page !== autoPage;
    if (onHidden || betterAuto) {
      autoPage = preferred.dataset.page;
      preferred.click();
    }
  }
  sidebar.addEventListener('click', (event) => {
    if (event.isTrusted && event.target.closest('[data-page]')) autoPage = null;
  });
  let previousPage = '';
  function syncNavigation() {
    leaveHiddenPage();
    // Tela que cresceu para computador com o Início aberto: volta ao Dashboard.
    const pc = !media.matches && !telefone();
    if (pc && homeButton.classList.contains('active')) navList.querySelector('[data-page="dashboard"]')?.click();
    // Entrega avulsa não tem botão no menu do PC: com ela aberta, vai para a Programar.
    if (pc && navList.querySelector('[data-page="nova"].active')) {
      const prog = navList.querySelector('[data-page="programar"]');
      (prog && !prog.hidden ? prog : navList.querySelector('[data-page="dashboard"]'))?.click();
    }
    renderHome();
    syncTabbar();
    const active = sidebar.querySelector('[data-page].active')?.dataset.page;
    if (media.matches && active !== previousPage) {
      closeMenu();
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    previousPage = active;
    if (app.classList.contains('app-hidden')) closeMenu();
  }
  new MutationObserver(syncNavigation).observe(sidebar.querySelector('.nav'), { subtree: true, attributes: true, attributeFilter: ['hidden', 'class'], childList: true });
  new MutationObserver(syncNavigation).observe(app, { attributes: true, attributeFilter: ['class'] });
  const filters = app.querySelector('.filters');
  if (filters) {
    filters.id = 'mobileDashboardFilters';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'mobile-only mobile-filter-toggle';
    toggle.setAttribute('aria-controls', filters.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = `${icon('sliders-horizontal')}<span>Filtrar indicadores</span>${icon('chevron-down')}`;
    toggle.addEventListener('click', () => {
      const open = filters.classList.toggle('mobile-filters-open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    filters.before(toggle);
  }
  function labelTables() {
    app.querySelectorAll('[data-page-content="dashboard"] .table-wrap table,.movement-table,.authz-table').forEach((table) => {
      table.classList.add('mobile-card-table');
      const labels = [...table.querySelectorAll('thead th')].map((cell) => cell.textContent.trim());
      table.querySelectorAll('tbody tr').forEach((row) => [...row.cells].forEach((cell, index) => {
        if (cell.dataset.mobileLabel !== labels[index]) cell.dataset.mobileLabel = labels[index] || '';
      }));
    });
  }
  const adaptNoteHint = () => {
    const hint = app.querySelector('.nfe-view-hint');
    if (!hint) return;
    const text = media.matches ? 'Use + e − para ampliar a nota. Depois de ampliar, arraste com o dedo. Ajustar volta à nota inteira.' : 'Use + e − para ajustar o zoom. Arraste para mover a nota ampliada. A roda do mouse apenas rola o documento.';
    if (hint.textContent !== text) hint.textContent = text;
  };
  new MutationObserver(() => { if (media.matches) labelTables(); adaptNoteHint(); }).observe(app.querySelector('.content'), { childList: true, subtree: true });
  // Consulta C.A.: no celular a descrição vem recolhida (4 linhas, mobile.css);
  // o botão só aparece quando há texto escondido.
  const caDesc = document.getElementById('caDescricao');
  if (caDesc) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'mobile-only ca-desc-more';
    more.hidden = true;
    caDesc.after(more);
    const syncDesc = () => {
      caDesc.classList.remove('is-open');
      more.textContent = 'Ver descrição completa';
      requestAnimationFrame(() => { more.hidden = !(media.matches && caDesc.scrollHeight > caDesc.clientHeight + 2); });
    };
    more.addEventListener('click', () => {
      const open = caDesc.classList.toggle('is-open');
      more.textContent = open ? 'Mostrar menos' : 'Ver descrição completa';
    });
    new MutationObserver(syncDesc).observe(caDesc, { childList: true, characterData: true, subtree: true });
  }
  media.addEventListener('change', () => { closeMenu(); if (media.matches) labelTables(); adaptNoteHint(); syncNavigation(); });
  // O topo do Início só fica transparente (foto à mostra) enquanto não rolou.
  const marcarRolagem = () => document.body.classList.toggle('m-rolou', window.scrollY > 8);
  window.addEventListener('scroll', marcarRolagem, { passive: true });
  marcarRolagem();
  syncNavigation();
  if (media.matches) labelTables();
  adaptNoteHint();
  window.lucide?.createIcons();
})();
