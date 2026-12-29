(() => {
  'use strict';

  // Assinatura do termo no celular (botão "Termo" da barra de baixo):
  // 1) escolhe o colaborador; 2) captura de face com moldura oval — o detector
  // do MediaPipe roda no próprio aparelho; com o rosto no enquadramento a barra
  // enche em laranja e bate a foto, e se o rosto sai ela fica vermelha e recomeça;
  // 3) termo para ler e assinar com o dedo; 4) foto e assinatura vão para a pasta
  // privada termos-epi (R2) e o termo para a tabela termos_epi.
  if (window.__EPI_TERMO_CAPTURA__) return;
  window.__EPI_TERMO_CAPTURA__ = true;

  const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODELO = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
  const TEMPO_LEITURA = 1500; // ms com o rosto parado no oval para bater a foto
  const $ = (id) => document.getElementById(id);

  function db() { try { return typeof sb !== 'undefined' ? sb : null; } catch (_) { return null; } }
  function isAdmin() { try { if (typeof window.epiPode === 'function') return window.epiPode('entregar.entregar'); return typeof currentIsAdmin !== 'undefined' && currentIsAdmin === true; } catch (_) { return false; } }
  function colaboradores() { try { return Array.isArray(collaborators) ? collaborators : []; } catch (_) { return []; } }
  function escHtml(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function icons() { if (window.lucide?.createIcons) window.lucide.createIcons({ attrs: { 'aria-hidden': 'true' } }); }

  let tela = null;
  let colaborador = null;
  let stream = null;
  let detector = null;
  let loop = 0;
  let selfie = null; // Blob JPEG
  let cameraFrente = true; // câmera da frente (selfie) ou de trás
  // Pedido avulso da tela de entrega: só a face ou só a assinatura, devolvida
  // por uma Promise (EPI_TERMO_CAPTURA.face / .assinatura), sem salvar termo.
  let pedido = null; // { tipo: 'face' | 'assinatura', resolve }
  function responder(valor) { const p = pedido; pedido = null; if (p) p.resolve(valor); }

  // ---------- estrutura ----------
  function montar() {
    if (tela) return;
    tela = document.createElement('div');
    tela.className = 'tc-tela';
    tela.hidden = true;
    tela.innerHTML = `
      <section class="tc-passo" data-passo="colaborador">
        <h2 class="tc-titulo">Termo de autorização</h2>
        <p class="tc-sub">Escolha quem vai assinar.</p>
        <label class="tc-busca-caixa"><i data-lucide="search"></i><input type="search" class="tc-busca" id="tcBusca" placeholder="Buscar colaborador" aria-label="Buscar colaborador" autocomplete="off"></label>
        <div class="tc-card">
          <h3><i data-lucide="shield-check"></i>Colaboradores<span id="tcConta"></span></h3>
          <div class="tc-lista" id="tcLista"></div>
          <footer class="tc-rodape" id="tcRodape"></footer>
        </div>
      </section>

      <section class="tc-passo tc-camera" data-passo="face">
        <header class="tc-topo"><button type="button" class="tc-x" data-tc-voltar aria-label="Voltar"><i data-lucide="x"></i></button><h2>Captura de face</h2></header>
        <button type="button" class="tc-cam-icone" id="tcGirar" aria-label="Girar câmera" title="Girar câmera"><i data-lucide="switch-camera"></i></button>
        <p class="tc-instrucao">Encaixe seu rosto no formato abaixo</p>
        <div class="tc-oval-area">
          <div class="tc-oval"><video id="tcVideo" playsinline muted autoplay></video></div>
          <svg class="tc-anel" viewBox="0 0 280 360" aria-hidden="true">
            <ellipse cx="140" cy="180" rx="134" ry="174" class="tc-anel-base"/>
            <path d="M140 6 A134 174 0 1 1 139.99 6" class="tc-anel-prog" id="tcAnel" pathLength="100"/>
          </svg>
        </div>
        <p class="tc-status" id="tcStatus">Abrindo a câmera…</p>
        <p class="tc-quem" id="tcQuem"></p>
      </section>

      <section class="tc-passo tc-termo" data-passo="termo">
        <header class="tc-topo"><button type="button" class="tc-x" data-tc-voltar aria-label="Voltar"><i data-lucide="x"></i></button><h2>Termo de autorização</h2></header>
        <div class="tc-termo-quem"><img id="tcSelfie" alt="Foto capturada"><div><strong id="tcNome"></strong><small>Biometria facial registrada</small></div></div>
        <div class="tc-texto" id="tcTexto"></div>
        <label class="tc-aceite"><input type="checkbox" id="tcAceite"><span>Li e concordo com o termo acima</span></label>
        <button type="button" class="btn primary tc-concluir" id="tcAssinar" disabled><i data-lucide="pen-line"></i>Assinar</button>
      </section>

      <section class="tc-pad" id="tcPad" hidden>
        <div class="tc-pad-topo"><span>Assine com o dedo</span><small id="tcPadNome"></small></div>
        <div class="tc-pad-area"><canvas class="tc-assinatura" id="tcAssinatura"></canvas><span class="tc-pad-linha" aria-hidden="true"></span></div>
        <p class="tc-msg" id="tcMsg"></p>
        <div class="tc-pad-acoes">
          <button type="button" class="btn" id="tcLimpar"><i data-lucide="eraser"></i>Limpar</button>
          <button type="button" class="btn" id="tcCancelar"><i data-lucide="x"></i>Cancelar</button>
          <button type="button" class="btn primary" id="tcConfirmar" disabled><i data-lucide="check"></i>Confirmar</button>
        </div>
      </section>`;
    document.body.appendChild(tela);

    tela.addEventListener('click', (e) => {
      const pg = e.target.closest('[data-tc-pagina]');
      if (pg && !pg.disabled) { pagina = Number(pg.dataset.tcPagina) || 1; renderLista(); return; }
      if (e.target.closest('[data-tc-voltar]')) { if (pedido || (direto && tela.dataset.passo === 'face')) { fechar(); return; } passo(tela.dataset.passo === 'termo' ? 'face' : 'colaborador'); }
      const item = e.target.closest('[data-tc-colab]');
      if (item) { colaborador = colaboradores().find((c) => c.id === item.dataset.tcColab) || null; if (colaborador) passo('face'); }
    });
    $('tcBusca').addEventListener('input', () => { pagina = 1; renderLista(); });
    $('tcAceite').addEventListener('change', validar);
    $('tcAssinar').addEventListener('click', abrirPad);
    $('tcLimpar').addEventListener('click', () => { assinatura.limpar(); validar(); });
    $('tcCancelar').addEventListener('click', () => { if (pedido) fechar(); else fecharPad(); });
    $('tcConfirmar').addEventListener('click', async () => {
      if (pedido?.tipo === 'assinatura') { const blob = await assinatura.blob(); responder(blob); fechar(); return; }
      salvar();
    });
    window.addEventListener('resize', () => { if (!$('tcPad').hidden) ajustarPad(); if (naLista()) renderLista(); });
    $('tcGirar').addEventListener('click', () => {
      cameraFrente = !cameraFrente;
      pararCamera();
      iniciarCamera();
    });
    assinatura.iniciar($('tcAssinatura'));
    icons();
  }

  function passo(nome) {
    tela.dataset.passo = nome;
    tela.querySelectorAll('.tc-passo').forEach((p) => { p.hidden = p.dataset.passo !== nome; });
    if (nome === 'face') iniciarCamera(); else pararCamera();
    document.documentElement.classList.toggle('tc-lista-aberta', nome === 'colaborador' && !tela.hidden);
    if (nome === 'colaborador') renderLista();
    avisar();
    if (nome === 'termo') abrirTermo();
  }

  // abrir(c): vai direto para a foto da pessoa (ficha do colaborador no celular).
  let direto = false;
  function abrir(c) {
    if (!isAdmin()) return;
    montar();
    colaborador = c?.id ? c : null;
    direto = !!colaborador;
    tela.hidden = false;
    document.documentElement.classList.add('tc-aberto');
    if (!direto) { $('tcBusca').value = ''; pagina = 1; }
    passo(colaborador ? 'face' : 'colaborador');
  }

  function fechar() {
    responder(null); // pedido da entrega cancelado
    if (tela && !$('tcPad').hidden) fecharPad();
    pararCamera();
    if (tela) tela.hidden = true;
    document.documentElement.classList.remove('tc-aberto', 'tc-lista-aberta');
    avisar();
  }

  // ---------- 1. colaborador ----------
  // A lista é uma tela do app: fica entre o topo e a barra de baixo. A barra
  // (js/mobile.js) ouve epi:termo-lista para acender o "Termo".
  let pagina = 1;
  const alturaLinha = () => (window.innerHeight <= 720 ? 60 : 64);
  function naLista() { return !!tela && !tela.hidden && tela.dataset.passo === 'colaborador'; }
  function avisar() { window.dispatchEvent(new CustomEvent('epi:termo-lista')); }
  document.addEventListener('click', (e) => { if (naLista() && e.target.closest('.sidebar [data-page],#sideUserProfile')) fechar(); }, true);
  window.addEventListener('epi:termos-carregados', () => { if (naLista()) renderLista(); });

  function paginacao(paginas) {
    if (paginas <= 1) return '';
    const fim = Math.min(paginas, Math.max(1, pagina - 1) + 3), ini = Math.max(1, fim - 3);
    const botao = (p, dentro, extra = '') => `<button type="button" data-tc-pagina="${p}"${extra}>${dentro}</button>`;
    let nums = '';
    for (let p = ini; p <= fim; p++) nums += botao(p, p, ` aria-label="Página ${p}"${p === pagina ? ' class="is-atual" aria-current="page"' : ''}`);
    return `<nav aria-label="Páginas">${botao(pagina - 1, '<i data-lucide="chevron-left"></i>', ` aria-label="Página anterior"${pagina <= 1 ? ' disabled' : ''}`)}${nums}${botao(pagina + 1, '<i data-lucide="chevron-right"></i>', ` aria-label="Próxima página"${pagina >= paginas ? ' disabled' : ''}`)}</nav>`;
  }

  function renderLista() {
    const topo = document.querySelector('#epiApp .topbar');
    tela.style.setProperty('--tc-topo', `${topo ? topo.offsetHeight : 0}px`);
    const q = norm($('tcBusca').value.trim());
    const assinou = (id) => window.EPI_TERMO?.temAssinatura?.(id);
    // Quem não usa EPI não assina termo; só aparece se já tiver assinado.
    const todos = colaboradores().filter((c) => c.ativo !== false && (c.nao_usa_epi !== true || assinou(c.id)));
    const achados = todos.filter((c) => !q || norm(c.nome).includes(q)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const caixa = $('tcLista');
    const porPagina = Math.max(3, Math.floor(caixa.clientHeight / alturaLinha()));
    const paginas = Math.max(1, Math.ceil(achados.length / porPagina));
    pagina = Math.min(Math.max(1, pagina), paginas);
    const lista = achados.slice((pagina - 1) * porPagina, pagina * porPagina);
    caixa.style.gridTemplateRows = `repeat(${porPagina},minmax(${alturaLinha()}px,1fr))`;
    $('tcConta').textContent = `${todos.filter((c) => assinou(c.id)).length} de ${todos.length} assinados`;
    const de = (pagina - 1) * porPagina + 1;
    $('tcRodape').innerHTML = `<span>${achados.length ? `${de}–${de + lista.length - 1} de ${achados.length}` : ''}</span>${paginacao(paginas)}`;
    caixa.innerHTML = lista.length ? lista.map((c) => `
      <button type="button" class="tc-item" data-tc-colab="${escHtml(c.id)}">
        <span class="tc-item-nome">${escHtml(c.nome)}<small>${escHtml([c.cargo, c.setor].filter(Boolean).join(' • ') || 'Sem cargo informado')}</small></span>
        ${assinou(c.id) ? '<span class="tc-item-ok"><i data-lucide="badge-check"></i>Assinado</span>' : '<i data-lucide="chevron-right"></i>'}
      </button>`).join('') : '<p class="tc-ajuda">Nenhum colaborador encontrado.</p>';
    icons();
  }

  // ---------- 2. captura de face ----------
  async function carregarDetector() {
    if (detector) return detector;
    const vision = await import(`${MP}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`${MP}/wasm`);
    detector = await vision.FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODELO, delegate: 'CPU' },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.5
    });
    return detector;
  }

  function status(texto, tipo = '') {
    const el = $('tcStatus');
    el.textContent = texto;
    el.dataset.tipo = tipo;
  }

  function anel(progresso, cor) {
    const el = $('tcAnel');
    el.style.strokeDasharray = `${Math.max(0, Math.min(100, progresso))} 100`;
    el.dataset.cor = cor || '';
  }

  async function iniciarCamera() {
    $('tcQuem').textContent = colaborador ? colaborador.nome : '';
    anel(0);
    status('Abrindo a câmera…');
    selfie = null;
    try {
      if (!stream) stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: cameraFrente ? 'user' : 'environment', width: { ideal: 720 }, height: { ideal: 960 } }, audio: false });
      const video = $('tcVideo');
      video.classList.toggle('is-traseira', !cameraFrente); // só a da frente aparece espelhada
      video.srcObject = stream;
      await video.play().catch(() => {});
      status('Carregando a leitura facial…');
      await carregarDetector();
      if (tela.dataset.passo !== 'face') return;
      status('Nenhum rosto detectado', 'erro');
      lerFace();
    } catch (err) {
      console.error('[TERMO FACE]', err);
      status(err?.name === 'NotAllowedError' ? 'Permita o uso da câmera para continuar.' : 'Não foi possível abrir a câmera ou a leitura facial.', 'erro');
    }
  }

  function pararCamera() {
    clearTimeout(loop);
    loop = 0;
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    const video = $('tcVideo');
    if (video) video.srcObject = null;
  }

  // Nitidez: variação do contorno (Laplaciano) no rosto reduzido. Valor baixo = desfocado.
  const nitidezCanvas = document.createElement('canvas');
  function nitidez(video, box) {
    const w = 64, h = 64;
    nitidezCanvas.width = w; nitidezCanvas.height = h;
    const g = nitidezCanvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(video, box.originX, box.originY, box.width, box.height, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    const cinza = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) cinza[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
    let soma = 0, soma2 = 0, n = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = cinza[i - w] + cinza[i + w] + cinza[i - 1] + cinza[i + 1] - 4 * cinza[i];
      soma += l; soma2 += l * l; n++;
    }
    const media = soma / n;
    return soma2 / n - media * media;
  }

  // O oval mostra o centro do vídeo (object-fit: cover). Converte a caixa do rosto
  // para coordenadas 0–1 dentro do oval e confere se está dentro e com bom tamanho.
  function enquadrado(video, box) {
    const oval = video.parentElement.getBoundingClientRect();
    const vw = video.videoWidth, vh = video.videoHeight;
    const escala = Math.max(oval.width / vw, oval.height / vh);
    const visW = oval.width / escala, visH = oval.height / escala;
    const x0 = (vw - visW) / 2, y0 = (vh - visH) / 2;
    const cx = (box.originX + box.width / 2 - x0) / visW;
    const cy = (box.originY + box.height / 2 - y0) / visH;
    const tam = box.width / visW;
    const dx = (cx - 0.5) / 0.5, dy = (cy - 0.5) / 0.5;
    const dentro = dx * dx + dy * dy <= 0.45 * 0.45; // centro do rosto perto do centro do oval
    return dentro && tam >= 0.22 && tam <= 1.1;
  }

  function lerFace() {
    const video = $('tcVideo');
    let progresso = 0, ultimo = performance.now(), vermelhoAte = 0;
    const tick = () => {
      if (tela.dataset.passo !== 'face' || !detector) return;
      const agora = performance.now();
      const dt = agora - ultimo; ultimo = agora;
      let ok = false, motivo = 'Nenhum rosto detectado';
      if (video.readyState >= 2 && video.videoWidth) {
        const res = detector.detectForVideo(video, agora);
        const face = res.detections?.[0];
        if (face && (face.categories?.[0]?.score ?? 0) >= 0.6) {
          if (!enquadrado(video, face.boundingBox)) motivo = 'Centralize o rosto no formato';
          else if (nitidez(video, face.boundingBox) < 12) motivo = 'Imagem desfocada — segure o celular parado';
          else ok = true;
        }
      }
      if (ok) {
        progresso += (dt / TEMPO_LEITURA) * 100;
        anel(progresso, 'laranja');
        status('Mantenha o rosto parado…', 'lendo');
        if (progresso >= 100) { capturar(video); return; }
      } else {
        if (progresso > 0) vermelhoAte = agora + 700; // saiu no meio: fica vermelho e recomeça
        progresso = 0;
        const vermelho = agora < vermelhoAte;
        anel(vermelho ? 100 : 0, vermelho ? 'vermelho' : '');
        status(vermelho ? 'Leitura interrompida — recomeçando' : motivo, 'erro');
      }
      loop = setTimeout(tick, 80);
    };
    loop = setTimeout(tick, 80);
  }

  function capturar(video) {
    const lado = Math.min(1080, Math.max(video.videoWidth, video.videoHeight));
    const k = lado / Math.max(video.videoWidth, video.videoHeight);
    const c = document.createElement('canvas');
    c.width = Math.round(video.videoWidth * k);
    c.height = Math.round(video.videoHeight * k);
    c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
    status('Rosto capturado', 'ok');
    c.toBlob((blob) => {
      if (pedido?.tipo === 'face') { responder(blob); fechar(); return; }
      selfie = blob; passo('termo');
    }, 'image/jpeg', 0.88);
  }

  // ---------- 3. termo e assinatura ----------
  const assinatura = {
    canvas: null, ctx: null, vazio: true, desenhando: false, girado: false,
    iniciar(canvas) {
      this.canvas = canvas;
      // Com o quadro girado 90° por CSS, o ponto da tela (x, y) vira (y, largura − x)
      // no quadro; depois desconta a posição do canvas dentro dele.
      const pos = (e) => {
        if (!this.girado) { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
        let ox = 0, oy = 0;
        for (let el = canvas; el && el !== $('tcPad'); el = el.offsetParent) { ox += el.offsetLeft; oy += el.offsetTop; }
        return [e.clientY - ox, window.innerWidth - e.clientX - oy];
      };
      canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); this.desenhando = true; const [x, y] = pos(e); this.ctx.beginPath(); this.ctx.moveTo(x, y); this.ctx.lineTo(x + 0.1, y + 0.1); this.ctx.stroke(); });
      canvas.addEventListener('pointermove', (e) => { if (!this.desenhando) return; e.preventDefault(); const [x, y] = pos(e); this.ctx.lineTo(x, y); this.ctx.stroke(); if (this.vazio) { this.vazio = false; validar(); } });
      const fim = () => { this.desenhando = false; };
      canvas.addEventListener('pointerup', fim);
      canvas.addEventListener('pointercancel', fim);
    },
    preparar() {
      const dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.round(this.canvas.clientWidth * dpr);
      this.canvas.height = Math.round(this.canvas.clientHeight * dpr);
      this.ctx = this.canvas.getContext('2d');
      this.ctx.scale(dpr, dpr);
      this.limpar();
    },
    limpar() {
      this.ctx.save();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.fillStyle = '#ffffff';
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.restore();
      Object.assign(this.ctx, { strokeStyle: '#111111', lineWidth: 2.4, lineCap: 'round', lineJoin: 'round' });
      this.vazio = true;
    },
    blob() { return new Promise((ok) => this.canvas.toBlob(ok, 'image/png')); }
  };

  function textoHtml(texto) {
    const linhas = String(texto || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let html = '', lista = [];
    const fecha = () => { if (lista.length) { html += `<ul>${lista.map((l) => `<li>${escHtml(l)}</li>`).join('')}</ul>`; lista = []; } };
    for (const l of linhas) { if (l.startsWith('*')) lista.push(l.replace(/^\*\s*/, '')); else { fecha(); html += `<p>${escHtml(l)}</p>`; } }
    fecha();
    return html;
  }

  function abrirTermo() {
    $('tcNome').textContent = colaborador?.nome || '';
    if (selfie) $('tcSelfie').src = URL.createObjectURL(selfie);
    $('tcSelfie').classList.toggle('is-traseira', !cameraFrente);
    $('tcTexto').innerHTML = textoHtml(window.EPI_TERMO?.texto || '');
    $('tcAceite').checked = false;
    validar();
  }

  function validar() {
    $('tcAssinar').disabled = !($('tcAceite').checked && selfie && colaborador);
    $('tcConfirmar').disabled = !(assinatura.ctx && !assinatura.vazio && (pedido || $('tcAceite').checked));
  }

  // Quadro de assinatura deitado: a tela fica travada em pé e só o quadro gira 90°
  // por CSS. Girar a tela de verdade fazia o app largo (de PC) piscar na volta.
  async function abrirPad() {
    if (!pedido && $('tcAssinar').disabled) return;
    $('tcPadNome').textContent = colaborador?.nome || '';
    $('tcMsg').textContent = '';
    $('tcPad').hidden = false;
    try { if (!document.fullscreenElement) await tela.requestFullscreen?.(); } catch (_) {}
    try { await screen.orientation?.lock?.('portrait'); } catch (_) {}
    setTimeout(() => { ajustarPad(true); validar(); }, 120);
  }

  function ajustarPad(limpar = false) {
    const pad = $('tcPad');
    const girar = window.innerWidth < window.innerHeight;
    pad.classList.toggle('is-girado', girar);
    pad.style.width = girar ? `${window.innerHeight}px` : '';
    pad.style.height = girar ? `${window.innerWidth}px` : '';
    if (limpar || girar !== assinatura.girado || assinatura.vazio) {
      assinatura.girado = girar;
      assinatura.preparar();
    }
  }

  // Reserva, para aparelho que não trava em pé (iPhone) e foi virado na mão: um fundo escuro cobre a tela
  // até ele terminar de girar, senão aparece por um instante o app largo de PC.
  function cobrirGiro() {
    const deitado = () => window.innerWidth > window.innerHeight;
    if (!deitado() || !matchMedia('(pointer:coarse)').matches || Math.min(screen.width, screen.height) > 720) return;
    document.querySelector('.tc-giro')?.remove();
    const capa = document.createElement('div');
    capa.className = 'tc-giro';
    capa.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#090D12;transition:opacity .18s';
    document.body.append(capa);
    const inicio = Date.now();
    const espera = setInterval(() => {
      // Se a pessoa segurar o celular deitado, não prende a tela: sai em 2 s.
      if (deitado() && Date.now() - inicio < 2000) return;
      clearInterval(espera);
      setTimeout(() => { capa.style.opacity = '0'; setTimeout(() => capa.remove(), 200); }, 120);
    }, 50);
  }

  function fecharPad() {
    cobrirGiro();
    $('tcPad').hidden = true;
    // Quem assinou ainda está com o celular virado na mão: sair da tela cheia solta a
    // trava, então trava em pé de novo (vale no app instalado; no navegador é ignorado).
    const travar = async () => {
      try { if (document.fullscreenElement) await document.exitFullscreen?.(); } catch (_) {}
      try {
        if (Math.min(screen.width, screen.height) <= 720) await screen.orientation?.lock?.('portrait');
        else screen.orientation?.unlock?.();
      } catch (_) {}
    };
    travar();
    if (assinatura.ctx) assinatura.limpar();
    validar();
  }

  // ---------- 4. salvar ----------
  async function salvar() {
    const client = db();
    const bucket = window.EPI_TERMO?.bucket || 'termos-epi';
    const botao = $('tcConfirmar');
    const msg = $('tcMsg');
    botao.disabled = true;
    msg.textContent = 'Salvando o termo…';
    msg.dataset.tipo = '';
    const base = `${colaborador.id}/${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const enviados = [];
    let etapa = 'preparar a assinatura';
    // Falha de rede ("Failed to fetch") no celular costuma ser passageira:
    // cada envio tenta até 3 vezes antes de desistir, e a mensagem diz em
    // qual etapa parou.
    const ehRede = (e) => e instanceof TypeError || /fetch|network|load failed|rede/i.test(String(e?.message || e));
    const tentar = async (fn) => {
      for (let n = 1; ; n++) {
        try {
          const r = await fn();
          if (r?.error) { if (n < 3 && ehRede(r.error)) throw r.error; return r; }
          return r;
        } catch (e) {
          if (n >= 3 || !ehRede(e)) throw e;
          msg.textContent = `Conexão instável, tentando de novo (${n + 1}/3)…`;
          await new Promise((ok) => setTimeout(ok, 1200 * n));
        }
      }
    };
    try {
      const sig = await assinatura.blob();
      if (!selfie || !sig) throw new Error('a foto ou a assinatura não foi gerada; refaça a captura.');
      // Login renovado antes de enviar (o celular pode ter ficado parado com o login vencido).
      etapa = 'renovar o login';
      await tentar(() => client.auth.getSession());
      etapa = 'enviar a selfie';
      const up1 = await tentar(() => client.storage.from(bucket).upload(`${base}-selfie.jpg`, selfie, { contentType: 'image/jpeg', upsert: false }));
      if (up1.error) throw up1.error;
      enviados.push(`${base}-selfie.jpg`);
      etapa = 'enviar a assinatura';
      const up2 = await tentar(() => client.storage.from(bucket).upload(`${base}-assinatura.png`, sig, { contentType: 'image/png', upsert: false }));
      if (up2.error) throw up2.error;
      enviados.push(`${base}-assinatura.png`);
      etapa = 'gravar o termo';
      const { error } = await tentar(() => client.from('termos_epi').insert({
        colaborador_id: colaborador.id,
        texto: window.EPI_TERMO?.texto || '',
        selfie_path: `${base}-selfie.jpg`,
        assinatura_path: `${base}-assinatura.png`,
        dispositivo: navigator.userAgent.slice(0, 300)
      }));
      if (error) throw error;
      await window.EPI_TERMO?.recarregar?.();
      msg.textContent = `Termo de ${colaborador.nome} assinado.`;
      msg.dataset.tipo = 'ok';
      // Veio da lista: volta para ela, na mesma página, para o próximo assinar.
      setTimeout(() => { if (tela.hidden) return; if (direto) fechar(); else { fecharPad(); passo('colaborador'); } }, 1600);
    } catch (err) {
      console.error('[TERMO SALVAR]', etapa, err);
      if (enviados.length) await client.storage.from(bucket).remove(enviados).catch(() => {});
      const semInternet = navigator.onLine === false;
      msg.textContent = semInternet
        ? `Sem internet no celular ao ${etapa}. Confira o Wi-Fi ou os dados e toque em confirmar de novo.`
        : `Não foi possível ${etapa}: ${err.message || err}${ehRede(err) ? ' (falha de conexão; tente de novo ou troque de rede)' : ''}`;
      msg.dataset.tipo = 'erro';
      botao.disabled = false;
    }
  }

  // Para a entrega: abre direto a captura de face ou o quadro de assinatura do
  // colaborador e devolve a imagem (Blob) — ou null se cancelar.
  function capturarFace(colab) {
    montar();
    responder(null);
    return new Promise((resolve) => {
      pedido = { tipo: 'face', resolve };
      colaborador = colab || null;
      tela.hidden = false;
      document.documentElement.classList.add('tc-aberto');
      passo('face');
    });
  }
  function capturarAssinatura(colab) {
    montar();
    responder(null);
    return new Promise((resolve) => {
      pedido = { tipo: 'assinatura', resolve };
      colaborador = colab || null;
      tela.hidden = false;
      document.documentElement.classList.add('tc-aberto');
      tela.dataset.passo = '';
      tela.querySelectorAll('.tc-passo').forEach((p) => { p.hidden = true; });
      pararCamera();
      abrirPad();
    });
  }

  window.EPI_TERMO_CAPTURA = { abrir, fechar, face: capturarFace, assinatura: capturarAssinatura };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tela && !tela.hidden) fechar(); });
})();
