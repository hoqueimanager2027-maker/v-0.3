// =====================================================================================================
// Hóquei Manager Mobile — versão móbile independente. Corre DEPOIS do app.js e não altera nenhum módulo
// do jogo: só mexe no DOM e no browser (por isso o jogo original fica exatamente como está).
//  1. Pede ao browser para não apagar os dados do jogo (navigator.storage.persist).
//  2. Bloqueia o arrastar nativo (HTML5 drag & drop não funciona bem no iOS): nas Tácticas e nas
//     substituições toca-se no jogador e depois no lugar.
//  3. Gravações no aparelho. O jogo original só grava em FICHEIRO (o JSON tem ~10 MB e não cabe no
//     localStorage, que no Safari tem ~5 MB). Aqui o descarregamento que o jogo tenta fazer é intercetado:
//     o jogo é guardado em IndexedDB (últimas 5 gravações) e abre-se uma janela com "Exportar ficheiro"
//     (folha de partilha do iOS → Ficheiros), porque os descarregamentos automáticos falham no iOS.
//     Os botões "Carregar" passam a listar as gravações do aparelho (e "Escolher ficheiro…").
//     O carregamento reutiliza o <input type=file> do jogo, por isso o jogo não precisa de alterações.
//  4. Dica no menu inicial: o atalho do ecrã principal e o Safari têm gravações separadas.
//  5. Modo simples (por defeito) / Modo completo: botão na gaveta. O modo simples só esconde (por CSS)
//     Staff, Carreira, "Clube e treino" nas Tácticas, três separadores das Finanças e três do Mercado.
// =====================================================================================================
(function(){
  const $ = id => document.getElementById(id);
  const standalone = () => { try{ return window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches; }catch(e){ return false; } };
  const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

  // 0. Sem zoom: o jogo é uma app, não uma página (o Safari ignora parte disto, mas ajuda no atalho do ecrã principal)
  try{ const mv = document.querySelector('meta[name="viewport"]'); if(mv) mv.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"); }catch(e){}
  document.addEventListener("gesturestart", e => e.preventDefault());
  document.addEventListener("dblclick", e => e.preventDefault(), { passive:false });
  // 1. armazenamento persistente
  try{ if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(()=>{}); }catch(e){}

  // 2. sem arrastar nativo
  document.addEventListener("dragstart", e => e.preventDefault(), true);

  // 3. exportar o ficheiro de gravação
  function exportar(json, nome){
    try{
      const f = new File([json], nome, { type: "application/json" });
      if(navigator.canShare && navigator.canShare({ files: [f] }) && navigator.share){
        navigator.share({ files: [f], title: "Gravação do Hóquei Manager Mobile" }).catch(()=>{});
        return;
      }
    }catch(e){}
    try{
      const url = origCreate(new Blob([json], { type: "application/json" }));
      const a = document.createElement("a"); a.href = url; a.download = nome;
      document.body.appendChild(a); origClick.call(a); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }catch(e){ alert("Não foi possível exportar o ficheiro neste navegador."); }
  }
  // ---- IndexedDB: uma gravação por clube (máx. 5 clubes) ----
  const MAX_SAVES = 5;
  function abrirBD(){
    return new Promise((res, rej) => {
      const r = indexedDB.open("hm2027_web", 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("meta", { keyPath: "id" }); d.createObjectStore("dados"); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  const fim = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });
  const pedido = rq => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  // 0.4.38: uma gravação por clube. O jogo nomeia o ficheiro com a data (pista-<clube>-<dia-mes-ano>.json); aqui o nome
  // fica fixo (pista-<clube>.json), por isso cada "Guardar" substitui a gravação anterior do mesmo clube, no aparelho
  // e no ficheiro exportado. A data do jogo passa para os detalhes (meta.jogo). As gravações antigas com data no nome
  // do mesmo clube são substituídas na primeira vez que se guarda.
  const RE_DATA = /^(pista-.+)-(\d{1,2}-\d{1,2}-\d{2,4}|save)\.json$/;
  function nomeFixo(nome){ const m = RE_DATA.exec(nome); return m ? { nome: m[1] + ".json", jogo: m[2] } : { nome, jogo: "" }; }
  async function guardarNoAparelho(json, nome, jogo){
    const db = await abrirBD();
    const metas = await pedido(db.transaction("meta").objectStore("meta").getAll());
    const id = Date.now();
    const base = nome.replace(/\.json$/, "");
    const mesmoClube = m => m.nome === nome || (m.nome.indexOf(base + "-") === 0 && RE_DATA.test(m.nome) && RE_DATA.exec(m.nome)[1] === base);
    const tx = db.transaction(["meta", "dados"], "readwrite");
    metas.filter(mesmoClube).forEach(m => { tx.objectStore("meta").delete(m.id); tx.objectStore("dados").delete(m.id); });
    const resto = metas.filter(m => !mesmoClube(m)).sort((a, b) => b.id - a.id);
    resto.slice(MAX_SAVES - 1).forEach(m => { tx.objectStore("meta").delete(m.id); tx.objectStore("dados").delete(m.id); });
    tx.objectStore("dados").put(json, id);
    tx.objectStore("meta").put({ id, nome, tamanho: json.length, jogo: jogo || "" });
    await fim(tx); db.close();
  }
  async function listarSaves(){
    const db = await abrirBD();
    const metas = await pedido(db.transaction("meta").objectStore("meta").getAll()); db.close();
    return metas.sort((a, b) => b.id - a.id);
  }
  async function lerSave(id){
    const db = await abrirBD();
    const txt = await pedido(db.transaction("dados").objectStore("dados").get(id)); db.close();
    return txt;
  }
  async function apagarSave(id){
    const db = await abrirBD();
    const tx = db.transaction(["meta", "dados"], "readwrite");
    tx.objectStore("meta").delete(id); tx.objectStore("dados").delete(id);
    await fim(tx); db.close();
  }
  const fmtQuando = id => { const d = new Date(id); const p = n => String(n).padStart(2, "0"); return p(d.getDate()) + "/" + p(d.getMonth() + 1) + " " + p(d.getHours()) + ":" + p(d.getMinutes()); };
  const fmtMB = n => (n / 1e6).toFixed(1).replace(".", ",") + " MB";

  function janela(id, html){
    let o = $(id); if(o) o.remove();
    o = document.createElement("div");
    o.id = id; o.className = "overlay"; o.style.zIndex = "1500";
    o.innerHTML = '<div class="select-card" style="max-width:560px;text-align:center;">' + html + '</div>';
    document.body.appendChild(o);
    const fechar = () => o.remove();
    o.addEventListener("click", e => { if(e.target === o) fechar(); });
    return { o, fechar };
  }
  function oferecerExportacao(json, nome, guardouNoAparelho){
    const j = janela("hmExportarSave",
      '<h2>💾 Jogo guardado</h2>' +
      (guardouNoAparelho
        ? '<p>O jogo ficou guardado neste aparelho e substituiu a gravação anterior deste clube. Em <b>Carregar</b> voltas a abri-lo. Para teres também uma cópia de segurança (por exemplo, se mudares de telemóvel ou limpares os dados do Safari), exporta o ficheiro e guarda-o em Ficheiros.</p>'
        : '<p>Não foi possível guardar neste aparelho. Exporta o ficheiro e guarda-o em Ficheiros; para continuares mais tarde, usa <b>Carregar</b> e escolhe esse ficheiro.</p>') +
      '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">' +
      '<button class="btn btn-primary" id="hmExpBtn">📤 Exportar ficheiro</button>' +
      '<button class="btn btn-ghost" id="hmExpFechar">Fechar</button></div>');
    $("hmExpBtn").addEventListener("click", () => exportar(json, nome));
    $("hmExpFechar").addEventListener("click", j.fechar);
  }
  // iOS só abre o seletor de ficheiros dentro do toque do utilizador: por isso a janela abre logo (sem esperar
  // pela lista) e "Escolher ficheiro…" é uma <label for=loadFileInput> (ativação nativa, não um .click() atrasado).
  async function janelaCarregar(){
    const cab = '<h2>📂 Carregar jogo</h2>';
    const rod = '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:10px">' +
      '<label class="btn btn-primary" id="hmCarFich" for="loadFileInput" style="cursor:pointer">📁 Escolher ficheiro…</label><button class="btn btn-ghost" id="hmCarFechar">Fechar</button></div>';
    const j = janela("hmCarregarSave", cab + '<div id="hmCarLista" style="max-height:46dvh;overflow-y:auto"><p style="opacity:.7">A procurar gravações neste aparelho…</p></div>' + rod);
    $("hmCarFechar").addEventListener("click", j.fechar);
    $("hmCarFich").addEventListener("click", () => setTimeout(j.fechar, 400));
    let lista = [];
    try{ lista = await listarSaves(); }catch(e){}
    const cx = $("hmCarLista"); if(!cx) return;
    if(!lista.length){ cx.innerHTML = '<p style="opacity:.8">Não há gravações guardadas neste aparelho.<br>Toca em <b>Escolher ficheiro…</b> para abrir um ficheiro exportado (em Ficheiros).</p>'; return; }
    cx.innerHTML = lista.map(m =>
      '<div class="hm-save-lin" data-id="' + m.id + '" style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 6px;border-top:1px solid rgba(255,255,255,.12);text-align:left;">' +
      '<div style="min-width:0"><div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + m.nome.replace(/^pista-/, "").replace(/\.json$/, "") + '</div>' +
      '<div style="font-size:13px;opacity:.7">' + (m.jogo ? 'jogo a ' + m.jogo.replace(/-/g, "/") + ' · ' : '') + 'guardado ' + fmtQuando(m.id) + ' · ' + fmtMB(m.tamanho) + '</div></div>' +
      '<div style="display:flex;gap:6px;flex:none"><button class="btn btn-primary" data-acao="abrir">Carregar</button><button class="btn btn-ghost" data-acao="apagar" aria-label="Apagar">🗑</button></div></div>').join("");
    cx.addEventListener("click", async e => {
      const b = e.target.closest("button[data-acao]"); if(!b) return;
      const lin = b.closest(".hm-save-lin"), id = Number(lin.dataset.id);
      if(b.dataset.acao === "apagar"){
        if(!confirm("Apagar esta gravação do aparelho?")) return;
        try{ await apagarSave(id); }catch(er){}
        lin.remove(); if(!cx.querySelector(".hm-save-lin")) cx.innerHTML = '<p style="opacity:.8">Não há gravações guardadas neste aparelho.</p>';
        return;
      }
      b.disabled = true; b.textContent = "A abrir…";
      try{
        const txt = await lerSave(id), m = lista.find(x => x.id === id);
        const f = new File([txt], m.nome, { type: "application/json" });
        const inp = $("loadFileInput"), dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files;
        j.fechar(); inp.dispatchEvent(new Event("change", { bubbles: true }));
      }catch(er){ b.disabled = false; b.textContent = "Carregar"; alert("Não foi possível abrir esta gravação neste aparelho. Usa Escolher ficheiro…"); }
    });
  }
  // os botões "Carregar" do jogo passam a abrir a lista de gravações do aparelho
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("#loadGameBtn, #menuLoadGameBtn"); if(!b) return;
    e.stopPropagation(); e.preventDefault();
    if(b.id === "loadGameBtn" && !confirm("Isto substitui o teu progresso atual pelo jogo que vais escolher. Continuar?")) return;
    janelaCarregar();
  }, true);
  // o jogo guarda com: Blob → URL.createObjectURL → <a download="pista-….json"> → a.click() → alert("Jogo guardado!…")
  const blobs = new Map();
  const origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function(b){ const u = origCreate(b); if(b instanceof Blob) blobs.set(u, b); return u; };
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function(){
    const nome = this.getAttribute("download");
    if(nome && /^pista-.*\.json$/.test(nome) && blobs.has(this.href)){
      const fx = nomeFixo(nome);
      blobs.get(this.href).text().then(txt => guardarNoAparelho(txt, fx.nome, fx.jogo).then(() => oferecerExportacao(txt, fx.nome, true), () => oferecerExportacao(txt, fx.nome, false)));
      return;
    }
    return origClick.apply(this, arguments);
  };
  const origAlert = window.alert;
  window.alert = function(msg){ if(/^Jogo guardado!/.test(String(msg))) return; return origAlert.apply(this, arguments); };

  // 4. aviso no menu inicial
  function dicaMenu(){
    const card = document.querySelector("#mainMenuOverlay .select-card");
    if(!card || card.querySelector(".hm-web-dica")) return;
    const mv = (document.querySelector('meta[name="hm-mobile-versao"]')||{}).content || "";
    const sel = document.createElement("section");
    sel.className = "hm-selo-mobile";
    sel.innerHTML = '<span class="hm-selo-ico">📱</span><span class="hm-selo-txt"><b>VERSÃO MOBILE</b><small>Edição para telemóvel' + (mv ? " · v" + mv : "") + '</small></span>';
    card.appendChild(sel);
    const p = document.createElement("p");
    p.className = "hm-web-dica";
    p.innerHTML = standalone()
      ? "Uma gravação por clube neste atalho (cada Guardar substitui a anterior). Usa <b>Guardar</b> e exporta o ficheiro de vez em quando."
      : (ios()
          ? "Ecrã inteiro: <b>Partilhar</b> → <b>Adicionar ao ecrã principal</b>. As gravações do atalho e do Safari são separadas."
          : "Dica: adiciona esta página ao ecrã principal para jogares em ecrã inteiro.");
    card.appendChild(p);
  }
  dicaMenu();
  document.addEventListener("DOMContentLoaded", dicaMenu);

  // 5. Modo simples / completo
  const CHAVE_MODO = "hm2027_movel_modo";
  const lerModo = () => { try{ return localStorage.getItem(CHAVE_MODO) === "completo" ? "completo" : "simples"; }catch(e){ return "simples"; } };
  function aplicarModo(m){
    document.documentElement.classList.toggle("hm-lite", m === "simples");
    const b = $("hmModoBtn");
    if(b) b.textContent = m === "simples" ? "📱 Modo simples ⇄" : "🖥️ Modo completo ⇄";
  }
  function criarBotaoModo(){
    if($("hmModoBtn")) return;
    const ref = $("settingsBtn"); if(!ref) return;
    const b = document.createElement("button");
    b.id = "hmModoBtn"; b.className = "cm3-side-action"; b.title = "Alternar entre modo simples e modo completo";
    ref.parentNode.insertBefore(b, ref);
    b.addEventListener("click", () => {
      const novo = lerModo() === "simples" ? "completo" : "simples";
      try{ localStorage.setItem(CHAVE_MODO, novo); }catch(e){}
      aplicarModo(novo);
    });
    aplicarModo(lerModo());
  }
  aplicarModo(lerModo());
  criarBotaoModo();
  document.addEventListener("DOMContentLoaded", criarBotaoModo);
  // 6. Páginas (modo app, sem scroll): ecrãs altos são divididos em páginas com uma tira de separadores.
  //    Cada configuração indica o contentor estável (que não é recriado), o filho que o jogo recria e,
  //    por página, os seletores dos blocos que ficam visíveis. O resto é escondido por CSS.
  const PAGINAS = [
    { stable:"#resumoDash", child:".rs2", pages:[["Jogo",[".rs2-hero"]],["Competições",[".rs2-comps"]],["Mundo",[".rs2-mundo"]],["Clube",[".rs2-bottom"]]] }
  ];
  function montarPaginas(){
    const css = [];
    PAGINAS.forEach((cfg, ci) => {
      const host = document.querySelector(cfg.stable); if(!host || (host.previousElementSibling && host.previousElementSibling.classList.contains("hm-pg"))) return;
      const bar = document.createElement("div"); bar.className = "hm-pg"; bar.dataset.cfg = ci;
      cfg.pages.forEach((pg, i) => {
        const b = document.createElement("button"); b.type = "button"; b.textContent = pg[0]; b.dataset.i = i;
        b.addEventListener("click", () => { host.dataset.hmPg = i; bar.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); });
        bar.appendChild(b);
      });
      host.parentNode.insertBefore(bar, host);
      host.dataset.hmPg = "0"; bar.firstChild.classList.add("on");
    });
    if(!document.getElementById("hmPgCss")){
      PAGINAS.forEach(cfg => cfg.pages.forEach((pg, i) => {
        css.push(cfg.stable + '[data-hm-pg="' + i + '"] ' + cfg.child + ' > :not(' + pg[1].join(",") + '){display:none!important}');
      }));
      const st = document.createElement("style"); st.id = "hmPgCss"; st.textContent = css.join("\n"); document.head.appendChild(st);
    }
  }
  // 6b. Finanças (modo simples): os 4 gráficos mostram-se um de cada vez, com separadores curtos por cima.
  let _gfIdx = 0;
  const GF_ROT = ["Saldo", "Rec. e desp.", "Dívida", "Fim de época"];
  function montarGrafFin(){
    const box = document.getElementById("financeCharts"); if(!box) return;
    const grelha = box.querySelector(".graf-grelha-cartoes"); if(!grelha) return;
    const cards = [...grelha.children]; if(cards.length < 2) return;
    let bar = box.querySelector(":scope > .hm-gtabs");
    if(!bar){
      bar = document.createElement("div"); bar.className = "hm-gtabs";
      cards.forEach((c, i) => {
        const bt = document.createElement("button"); bt.type = "button"; bt.textContent = GF_ROT[i] || ("Gráfico " + (i + 1));
        bt.addEventListener("click", () => { _gfIdx = i; aplicarGrafFin(); });
        bar.appendChild(bt);
      });
      box.insertBefore(bar, grelha);
    }
    aplicarGrafFin();
  }
  function aplicarGrafFin(){
    const box = document.getElementById("financeCharts"); if(!box) return;
    const grelha = box.querySelector(".graf-grelha-cartoes"); const bar = box.querySelector(":scope > .hm-gtabs"); if(!grelha || !bar) return;
    [...grelha.children].forEach((c, i) => c.classList.toggle("hm-gc-off", i !== _gfIdx));
    bar.querySelectorAll("button").forEach((b, i) => b.classList.toggle("on", i === _gfIdx));
  }
  montarPaginas(); montarGrafFin();
  document.addEventListener("DOMContentLoaded", () => { montarPaginas(); montarGrafFin(); });
  let _pgRaf = 0;
  new MutationObserver(() => { if(_pgRaf) return; _pgRaf = requestAnimationFrame(() => { _pgRaf = 0; montarPaginas(); montarGrafFin(); }); }).observe(document.documentElement, { childList:true, subtree:true });
  // 7. Paginação automática de ecrãs altos: agrupa os blocos (cada título ".eyebrow" abre um bloco) em páginas
  //    que cabem na altura disponível; mostra uma tira com as páginas. Se um bloco sozinho for mais alto
  //    do que o ecrã, essa página desliza dentro da sua caixa (sem barra visível).
  const AUTO = ["#viewDirecao .subtab-pane", "#viewFinancas .subtab-pane", "#viewTaticas .subtab-pane"];
  const curAuto = new WeakMap();
  function etiqueta(el, i){
    const t = el && el.textContent ? el.textContent.trim().replace(/\s+/g, " ") : "";
    return t ? (t.length > 20 ? t.slice(0, 19).replace(/[ ,·—-]+$/, "") + "…" : t) : String(i + 1);
  }
  function repaginar(host){
    if(!host || !host.offsetParent) return;
    const antes = host.previousElementSibling;
    if(antes && antes.classList.contains("hm-auto")) antes.remove();
    host.querySelectorAll(":scope > .hm-off").forEach(e => e.classList.remove("hm-off"));
    host.style.position = "relative"; host.classList.add("hm-autohost");
    const kids = [...host.children].filter(e => getComputedStyle(e).display !== "none" && e.offsetHeight > 0);
    if(!kids.length) return;
    const ehTitulo = e => e.classList.contains("eyebrow") || e.classList.contains("section-label") || e.id === "financeCharts";
    const secs = [];
    kids.forEach(e => { if(!secs.length || ehTitulo(e)) secs.push({ els: [e] }); else secs[secs.length - 1].els.push(e); });
    // reservar espaço da tira antes de medir
    const bar = document.createElement("div"); bar.className = "hm-pg hm-auto";
    const ph = document.createElement("button"); ph.type = "button"; ph.textContent = "•"; bar.appendChild(ph);
    host.parentNode.insertBefore(bar, host);
    const disp = host.clientHeight;
    secs.forEach(sc => {
      const a = sc.els[0], z = sc.els[sc.els.length - 1];
      sc.h = (z.offsetTop + z.offsetHeight) - a.offsetTop + 6;
    });
    // blocos mais altos do que o ecrã: partem-se em unidades (um filho de cada vez); o título fica na primeira
    const unidades = [];
    secs.forEach(sc => {
      if(sc.h > disp && sc.els.length > 1){
        // o título vai sempre junto do primeiro bloco (nunca fica sozinho no fim de uma página)
        const e0 = sc.els[0], e1 = sc.els[1], comTitulo = ehTitulo(e0);
        if(comTitulo) unidades.push({ els: [e0, e1], h: (e1.offsetTop + e1.offsetHeight) - e0.offsetTop + 6, titulo: e0, cont: false });
        sc.els.slice(comTitulo ? 2 : 0).forEach((e, k) => unidades.push({ els: [e], h: e.offsetHeight + 6, titulo: null, cont: comTitulo || k > 0 }));
      } else unidades.push(sc);
    });
    secs.length = 0; unidades.forEach(u => secs.push(u));
    const pages = []; let cur = null, used = 0;
    secs.forEach(sc => {
      if(sc.cont && cur && used + sc.h <= disp){ cur.secs.push(sc); used += sc.h; return; }
      if(!cur || used + sc.h > disp){
        let lab;
        if(ehTitulo(sc.els[0])) lab = etiqueta(sc.els[0], pages.length);
        else if(pages.length){ const base = pages[pages.length - 1]; base.n = (base.n || 1); lab = base.label.replace(/ \d+$/, "") + " " + (base.n + 1); }
        else lab = "Resumo";
        cur = { secs: [], label: lab, n: ehTitulo(sc.els[0]) ? 1 : ((pages.length && pages[pages.length - 1].n || 1) + 1) }; pages.push(cur); used = 0;
      }
      cur.secs.push(sc); used += sc.h;
    });
    host._hmDbg = { disp, secs: secs.map(sc => sc.h), pages: pages.length };
    if(pages.length < 2){ bar.remove(); return; }
    // se a primeira página for só o bloco sem título, rotula-a de "Resumo"
    bar.textContent = "";
    let idx = Math.min(curAuto.get(host) || 0, pages.length - 1);
    const mostrar = i => {
      idx = i; curAuto.set(host, i);
      pages.forEach((pg, k) => pg.secs.forEach(sc => sc.els.forEach(e => e.classList.toggle("hm-off", k !== i))));
      bar.querySelectorAll("button").forEach((b, k) => b.classList.toggle("on", k === i));
      host.scrollTop = 0;
    };
    pages.forEach((pg, k) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = document.documentElement.classList.contains("hm-lite") ? String(k + 1) : pg.label;
      b.title = pg.label;
      b.addEventListener("click", () => mostrar(k)); bar.appendChild(b);
    });
    // deslizar o dedo para o lado muda de página
    if(!host._hmSw){
      host._hmSw = true; let x0 = null, y0 = 0;
      host.addEventListener("touchstart", e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive:true });
      host.addEventListener("touchend", e => {
        if(x0 == null) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
        if(Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
        const btns = host._hmBar ? host._hmBar.querySelectorAll("button") : []; const cur = curAuto.get(host) || 0;
        const alvo = btns[cur + (dx < 0 ? 1 : -1)]; if(alvo) alvo.click();
      }, { passive:true });
    }
    host._hmBar = bar;
    mostrar(idx);
  }
  let _autoT = 0;
  function agendarAuto(){
    clearTimeout(_autoT);
    _autoT = setTimeout(() => AUTO.forEach(sel => document.querySelectorAll(sel).forEach(repaginar)), 120);
  }
  const obsAuto = new MutationObserver(m => {
    // ignorar alterações causadas pela própria paginação (classes) — só interessam filhos novos
    if(m.some(x => x.type === "childList")) agendarAuto();
  });
  let _vistaAuto = "";
  function ligarAuto(){
    let novo = false;
    AUTO.forEach(sel => document.querySelectorAll(sel).forEach(h => { if(!h._hmObs){ h._hmObs = true; novo = true; obsAuto.observe(h, { childList: true, subtree: true }); } }));
    // só repagina quando há ecrãs novos ou quando muda a vista visível (antes repaginava sem parar, a cada alteração de classe)
    const v = document.querySelector(".hm-main > .hub-view:not(.hidden)");
    const id = v ? v.id + "|" + Array.from(v.querySelectorAll(".subtab-pane.active")).map(x => x.dataset.pane).join(",") : "";
    if(novo || id !== _vistaAuto){ _vistaAuto = id; agendarAuto(); }
  }
  ligarAuto();
  document.addEventListener("DOMContentLoaded", ligarAuto);
  new MutationObserver(() => ligarAuto()).observe(document.body || document.documentElement, { attributes: true, subtree: true, attributeFilter: ["class"] });
  window.addEventListener("resize", agendarAuto);
  // 8. Estrutura nova do Modo simples (pensada para o telemóvel, não uma cópia do computador).
  //    Barra lateral fina com 5 destinos (Hoje · Equipa · Mercado · Clube · Tabela), um cabeçalho com o botão
  //    "Continuar" sempre à mão, uma tira de opções por destino e o ecrã "Hoje" (próximo jogo + o que precisa
  //    de ti). Tudo isto LÊ o ecrã do jogo e CLICA nos botões do jogo; o motor não é alterado.
  const TABS = [
    { id:"hoje",    ico:"🏠", nome:"Hoje",    segs:[{ n:"Hoje", view:"clube" }] },
    { id:"equipa",  ico:"👥", nome:"Equipa",  segs:[{ n:"Plantel", view:"plantel" }, { n:"Táticas", view:"taticas", modo:"presets" }, { n:"5 inicial", view:"taticas", modo:"onze" }] },
    { id:"clube",   ico:"🏛️", nome:"Clube",   segs:[{ n:"Finanças", view:"financas" }, { n:"Direção", view:"direcao" }, { n:"Staff", view:"staff" }, { n:"E-mail", view:"noticias" }, { n:"Relatórios", view:"noticias", rel:true }, { n:"Calendário", view:"calendario" }] },
    { id:"tabela",  ico:"🏆", nome:"Tabela",  segs:[{ n:"Classificação", view:"competicoes", tab:"tabStandings" }, { n:"Jogos", view:"competicoes", tab:"tabFixtures" }, { n:"Estatísticas", view:"competicoes", tab:"tabStats" }, { n:"Playoff", view:"competicoes", tab:"tabPlayoff" }] },
    { id:"mercado", ico:"🔄", nome:"Mercado", segs:[{ n:"Propostas", view:"mercado", mt:"negociacoes" }, { n:"Livres", view:"mercado", mt:"livres" }, { n:"Contratos", view:"mercado", mt:"contratos" }, { n:"Empréstimos", view:"mercado", mt:"emprestimos" }, { n:"Lista", view:"mercado", mt:"lista" }] },
    { id:"treinador", ico:"🧑‍💼", nome:"Treinador", segs:[{ n:"Carreira", view:"carreira" }] }   // 0.4.42: a carreira é pessoal, fora do clube
  ];
  // 0.4.42: contexto Clube / Seleção (o jogo põe html[data-ctx]); na seleção só ficam as vistas que existem para ela
  const SO_CLUBE = ["financas", "staff", "mercado"];   // 0.4.43: na seleção há Plantel, Táticas e a Direção da federação
  const emSel = () => document.documentElement.getAttribute("data-ctx") === "selecao";
  const segOk = s => !(emSel() && SO_CLUBE.indexOf(s.view) >= 0);
  const segMail = () => { const c = TABS.find(t => t.id === "clube"); return c.segs.findIndex(s => s.view === "noticias" && !s.rel); };
  const MAPA_TAB = { clube:"hoje", taticas:"equipa", plantel:"equipa", mercado:"mercado", financas:"clube", direcao:"clube", noticias:"clube", historico:"clube", staff:"clube", carreira:"treinador", competicoes:"tabela", calendario:"clube" };
  const PRESETS = [
    { id:"def", nome:"Defensivo",   ico:"🛡️", txt:"Fechar a baliza e sair em contra-ataque", v:{ mentalidade:"defensivo",   pressao:"baixa", defesa:"zona", transicao:"direta" } },
    { id:"eq",  nome:"Equilibrado", ico:"⚖️", txt:"Um pouco de tudo — a escolha segura",      v:{ mentalidade:"equilibrado", pressao:"media", defesa:"zona", transicao:"equilibrada" } },
    { id:"of",  nome:"Ofensivo",    ico:"⚔️", txt:"Pressão alta e construção apoiada",        v:{ mentalidade:"ofensivo",    pressao:"alta",  defesa:"mista", transicao:"apoiada" } }
  ];
  let ultimaTab = "hoje", vistaAnt = "", tatModo = "onze", mercadoSeg = "negociacoes", compTab = "tabStandings";
  const ultimaSeg = {};
  const q = (s, r) => (r || document).querySelector(s);
  const qa = (s, r) => Array.from((r || document).querySelectorAll(s));
  const vistaAtiva = () => { const v = q(".hm-main > .hub-view:not(.hidden)"); return v ? v.id.replace(/^view/, "").toLowerCase() : ""; };
  const irVista = v => { const b = q('.hub-nav-btn[data-view="' + v + '"]'); if(b) b.click(); };
  const MESES = { janeiro:"Jan", fevereiro:"Fev", "março":"Mar", abril:"Abr", maio:"Mai", junho:"Jun", julho:"Jul", agosto:"Ago", setembro:"Set", outubro:"Out", novembro:"Nov", dezembro:"Dez" };
  function dataCurta(t){
    const m = /(\d+)\s+de\s+([A-Za-zçÇ]+)\s+de\s+(\d{4})/.exec(t || "");
    return m ? m[1] + " " + (MESES[m[2].toLowerCase()] || m[2].slice(0, 3)) + " " + m[3] : (t || "");
  }
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));

  // 0.4.21: a contagem do envelope vem do número vermelho do botão "E-mail" do jogo (é o que o jogo mantém
  // actualizado ao ler, arquivar ou chegar mensagens); antes só mudava quando o ecrã "Hoje" era redesenhado.
  function nMailNav(alt){
    const b = q('.hub-nav-btn[data-view="noticias"]'); if(!b) return alt || 0;
    const e = b.querySelector(".nav-unread-badge"); if(!e) return 0;
    const t = (e.textContent || "").trim(); return t === "99+" ? 100 : (parseInt(t, 10) || 0);
  }
  function pintarMail(){
    const n = nMailNav(), hm = $("hmMail"); if(!hm) return n;
    const ii = hm.querySelector("i"); if(ii) ii.textContent = n > 99 ? "99+" : String(n);
    { const nr = parseInt(document.documentElement.getAttribute("data-rel-unread"), 10) || 0, tc = TABS.find(x => x.id === "clube"), k = tc ? tc.segs.findIndex(x => x.rel) : -1, sb = qa("#hmSeg > button")[k];
      if(sb && $("hmSeg").dataset.t === "clube"){ if(nr) sb.setAttribute("data-n", nr > 99 ? "99+" : String(nr)); else sb.removeAttribute("data-n"); } }
    hm.classList.toggle("has", n > 0); hm.setAttribute("aria-label", n ? n + (n > 1 ? " e-mails por ler" : " e-mail por ler") : "E-mails");
    const big = $("hmMailBig");
    if(big){ const bi = big.querySelector("i"); big.classList.toggle("has", n > 0); if(bi) bi.textContent = n > 99 ? "99+" : String(n); else if(n){ const x = document.createElement("i"); x.textContent = n > 99 ? "99+" : String(n); big.appendChild(x); } }
    return n;
  }
  function ligarMail(){
    const b = q('.hub-nav-btn[data-view="noticias"]'); if(!b || b._hmMailObs) return;
    b._hmMailObs = true;
    new MutationObserver(pintarMail).observe(b, { childList:true, subtree:true, characterData:true });
    pintarMail();
  }
  setInterval(() => { ligarMail(); pintarMail(); }, 1500);

  function criarEstrutura(){
    const main = q(".hm-main"); if(!main || $("hmRail")) return;
    const rail = document.createElement("nav"); rail.id = "hmRail"; rail.setAttribute("aria-label", "Navegação");
    TABS.forEach(t => {
      const b = document.createElement("button"); b.type = "button"; b.dataset.tab = t.id;
      b.innerHTML = '<i>' + t.ico + '</i><span>' + t.nome + '</span>';
      b.addEventListener("click", () => irTab(t.id));
      rail.appendChild(b);
    });
    const head = document.createElement("div"); head.id = "hmHead";
    head.innerHTML = '<button type="button" id="hmMenu" aria-label="Menu">☰</button><button type="button" id="hmBuscar" aria-label="Pesquisar">🔎</button><button type="button" id="hmCtx" class="hidden" aria-label="Alternar entre clube e seleção"></button><button type="button" id="hmMail" aria-label="E-mails">✉️<i></i></button><button type="button" id="hmBack" class="hidden">←</button><b id="hmTitle"></b><span id="hmData"></span><button type="button" id="hmGo"></button>';
    const seg = document.createElement("div"); seg.id = "hmSeg";
    main.insertBefore(seg, main.firstChild); main.insertBefore(head, main.firstChild); main.insertBefore(rail, main.firstChild);
    $("hmMenu").addEventListener("click", () => { const t = $("cm3NavToggle"); if(t) t.click(); });
    $("hmBack").addEventListener("click", () => { const b = $("backViewBtn"); if(b) b.click(); });
    { // 0.4.21: o envelope abre sempre a lista de e-mails (ao toque e ao clique, uma só vez), a partir de qualquer ecrã,
      // e também quando já se está a ler uma mensagem (volta à lista). Confirma que a vista mudou e repete se não mudou.
      let tMail = 0;
      const abrirMail = () => {
        const n = Date.now(); if(n - tMail < 450) return; tMail = n;
        const clube = TABS.find(t => t.id === "clube");
        if(vistaAtiva() === "noticias"){ if(window.__hmLendo) window.__hmLendo(false); return; }
        document.body.classList.remove("cm3-nav-open");
        ativarSeg(clube, segMail());
        setTimeout(() => { if(vistaAtiva() !== "noticias"){ irVista("noticias"); sync(); } }, 160);
      };
      window.__hmAbrirMail = abrirMail;
      const m = $("hmMail");
      m.addEventListener("click", abrirMail);
      m.addEventListener("touchend", e => { if(e.cancelable) e.preventDefault(); abrirMail(); }, { passive:false });
    }
    $("hmGo").addEventListener("click", () => { const b = $("continuarBtn"); if(b) b.click(); });
    $("hmCtx").addEventListener("click", () => { const bs = qa("#ctxSwitch [data-ctx-set]"); if(!bs.length) return; const k = bs.findIndex(b => b.classList.contains("active")); bs[(k + 1) % bs.length].click(); });   // 0.4.43: clube → seleção A → Sub-19 → clube
    const vh = q("#viewClube .panel-body");
    if(vh && !$("hmHoje")){ const h = document.createElement("div"); h.id = "hmHoje"; vh.insertBefore(h, vh.firstChild); }
    const vt = $("viewTaticas");
    if(vt && !$("hmPresets")){ const p = document.createElement("div"); p.id = "hmPresets"; vt.appendChild(p); }
    // ecrã baixo (Safari na horizontal, ~230 px): a tira de opções sobe para a linha do cabeçalho
    const mq = window.matchMedia("(max-height:330px)");
    const juntar = () => {
      const sg = $("hmSeg"), hd = $("hmHead"), go = $("hmGo"); if(!sg || !hd || !go) return;
      if(mq.matches){ if(sg.parentNode !== hd) hd.insertBefore(sg, go); }
      else if(sg.parentNode === hd) main.insertBefore(sg, hd.nextSibling);
    };
    juntar();
    if(mq.addEventListener) mq.addEventListener("change", juntar); else if(mq.addListener) mq.addListener(juntar);
  }
  // 0.4.30: separadores do Calendário (Vista mensal / Vista geral / Pré-época) respondem ao toque à primeira
  // (alvo maior + clique garantido no touchend), como o envelope do e-mail.
  (function(){
    let b0 = null, x0 = 0, y0 = 0, t0 = 0;
    document.addEventListener("touchstart", e => { const b = e.target.closest && e.target.closest("#calendarioTabs [data-cal-tab]"); b0 = b || null; if(b){ const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; } }, { passive:true });
    document.addEventListener("touchend", e => {
      if(!b0) return; const b = b0; b0 = null;
      const t = e.changedTouches[0]; if(Math.abs(t.clientX - x0) > 12 || Math.abs(t.clientY - y0) > 12) return;
      const n = Date.now(); if(n - t0 < 400) return; t0 = n;
      if(e.cancelable) e.preventDefault(); b.click();
    }, { passive:false });
  })();
  function irTab(id){
    const t = TABS.find(x => x.id === id); if(!t) return;
    let i = Math.min(ultimaSeg[id] || 0, t.segs.length - 1);
    if(!segOk(t.segs[i])){ const k = t.segs.findIndex(segOk); if(k >= 0) i = k; }
    ativarSeg(t, i);
  }
  function ativarSeg(t, i){
    const s = t.segs[i]; if(!s) return;
    ultimaSeg[t.id] = i;
    if(s.view === "taticas") tatModo = s.modo || "onze";
    if(s.mt) mercadoSeg = s.mt;
    if(s.tab) compTab = s.tab;
    if(vistaAtiva() !== s.view) irVista(s.view);
    setTimeout(() => {
      if(s.view === "noticias"){ filtrarMail(!!s.rel); if(window.__hmLendo) window.__hmLendo(false); }
      if(s.mt){ const b = q('#mercadoSubtabs [data-mtab-btn="' + s.mt + '"]'); if(b) b.click(); }
      if(s.tab){ const b = q('#viewCompeticoes .tabs [data-tab="' + s.tab + '"]'); if(b) b.click(); }
      if(s.view === "taticas") aplicarModoTat();
      sync();
    }, 40);
    sync();
  }
  // 0.4.29: E-mail e Relatórios partilham a mesma vista do jogo; o que muda é o filtro da caixa de entrada.
  function filtrarMail(rel){
    const sel = $("newsFilterSelect"); if(!sel) return;
    const quer = rel ? "__rel" : "";
    if(sel.value === quer) return;
    sel.value = quer; if(sel.value !== quer) return;
    sel.dispatchEvent(new Event("change"));
  }
  function segAtivo(t, v){
    if(t.id === "clube" && v === "noticias"){ const sel = $("newsFilterSelect"); return t.segs.findIndex(s => s.view === "noticias" && !!s.rel === !!(sel && sel.value === "__rel")); }
    if(t.id === "equipa") return v === "plantel" ? 0 : (tatModo === "presets" || tatModo === "fino" ? 1 : 2);
    if(t.id === "mercado") { const k = t.segs.findIndex(s => s.mt === mercadoSeg); return k < 0 ? 0 : k; }
    if(t.id === "tabela") { const k = t.segs.findIndex(s => s.tab === compTab); return k < 0 ? 0 : k; }
    const k = t.segs.findIndex(s => s.view === v); return k < 0 ? (ultimaSeg[t.id] || 0) : k;
  }

  // ---- Táticas simples ----
  function subtab(nome){ const b = q('#viewTaticas .subtabs-bar [data-subtab="' + nome + '"]'); if(b) b.click(); }
  function aplicarModoTat(){
    const v = $("viewTaticas"); if(!v) return;
    v.classList.toggle("hm-tat-presets", tatModo === "presets");
    v.classList.toggle("hm-tat-fino", tatModo === "fino");
    if(tatModo === "onze") subtab("sistema"); else if(tatModo === "fino") subtab("detalhes");
    renderPresets();
  }
  function ativoDe(attr){ const b = q('#viewTaticas .subtab-pane [data-' + attr + '].active'); return b ? b.getAttribute("data-" + attr) : ""; }
  function aplicarPreset(p){
    Object.keys(p.v).forEach(attr => { const b = q('#viewTaticas [data-' + attr + '="' + p.v[attr] + '"]'); if(b && !b.classList.contains("active")) b.click(); });
    setTimeout(renderPresets, 60);
  }
  function renderPresets(){
    const box = $("hmPresets"); if(!box) return;
    if(tatModo !== "presets"){ box.innerHTML = ""; return; }
    const atual = { mentalidade:ativoDe("mentalidade"), pressao:ativoDe("pressao"), defesa:ativoDe("defesa"), transicao:ativoDe("transicao") };
    const igual = p => Object.keys(p.v).every(k => atual[k] === p.v[k]);
    const sist = qa('#viewTaticas .subtab-pane[data-pane="sistema"] .tactic-btn').filter(b => /^\d-\d/.test(b.textContent.trim())).slice(0, 3);
    const rot = { defensivo:"Defensiva", equilibrado:"Equilibrada", ofensivo:"Ofensiva" }[atual.mentalidade] || "—";
    const info = '<div class="hm-p-atual">Agora: <b>' + rot + '</b> · pressão ' + (atual.pressao || "—") + ' · defesa ' + (atual.defesa || "—") + '</div>';
    box.innerHTML = '<div class="hm-p-blk"><div class="hm-p-lab">Sistema</div><div class="hm-p-sis">' + sist.map((b, i) => '<button type="button" class="' + (b.classList.contains("active") ? 'on' : '') + '" data-s="' + i + '" title="' + esc((b.textContent.replace(/^\s*\d(?:-\d){1,2}\s*\d*/, "").trim())) + '">' + esc((/^\d(?:-\d){1,2}/.exec(b.textContent.trim()) || ["?"])[0]) + '</button>').join("") + '</div></div>'
      + '<div class="hm-p-blk"><div class="hm-p-lab">Mentalidade</div><div class="hm-p-cards">' + PRESETS.map(p => '<button type="button" class="hm-p-card' + (igual(p) ? ' on' : '') + '" data-p="' + p.id + '" title="' + esc(p.txt) + '"><i>' + p.ico + '</i><b>' + p.nome + '</b></button>').join("") + '</div></div>'
      + '<div class="hm-p-row">' + info + '<button type="button" class="hm-p-fino">Ajustes finos ›</button></div>';
    qa(".hm-p-card", box).forEach(b => b.addEventListener("click", () => aplicarPreset(PRESETS.find(p => p.id === b.dataset.p))));
    qa(".hm-p-sis button", box).forEach(b => b.addEventListener("click", () => { const o = sist[+b.dataset.s]; if(o) o.click(); setTimeout(renderPresets, 60); }));
    q(".hm-p-fino", box).addEventListener("click", () => { tatModo = "fino"; aplicarModoTat(); sync(); });
    const capEl = q("#balnearioPanel .bal-cap"), capNome = capEl ? capEl.textContent.replace(/^\s*Capit[ãa]o:\s*/i, "").replace(/\(autom[áa]tico\)/i, "").replace(/\s+/g, " ").trim() : "";
    const marc = tipo => { const sel = q('#viewTaticas .marcador-select[data-marcador="' + tipo + '"]'); if(!sel) return null; const o = sel.options[sel.selectedIndex]; return { sel, nome: !sel.value ? "Automático" : (o ? o.textContent.split(" — ")[0].replace(/\s*\(indispon[ií]vel\)/, "").trim() : "—") }; };
    const mL = marc("livre"), mP = marc("penalti");
    const chip = (rot, nome, id) => '<button type="button" class="hm-p-chip" id="' + id + '"><small>' + rot + '</small><b>' + esc(nome || "—") + '</b></button>';
    const capRow = document.createElement("div"); capRow.className = "hm-p-cap";
    capRow.innerHTML = chip("Capitão", capNome, "hmCapBtn")
      + '<label class="hm-p-chip" id="hmLivreBtn"><small>Livres diretos</small><b>' + esc(mL ? mL.nome : "—") + '</b><select aria-label="Livres diretos"></select></label>'
      + '<label class="hm-p-chip" id="hmPenBtn"><small>Penáltis</small><b>' + esc(mP ? mP.nome : "—") + '</b><select aria-label="Penáltis"></select></label>';
    box.appendChild(capRow);
    q("#hmCapBtn", capRow).addEventListener("click", abrirCapitao);
    [["#hmLivreBtn", mL], ["#hmPenBtn", mP]].forEach(([id, m]) => {
      const lab = q(id, capRow), sel = q("select", lab);
      if(!m){ lab.classList.add("off"); sel.disabled = true; return; }
      sel.innerHTML = m.sel.innerHTML;
      sel.value = m.sel.value;
      sel.addEventListener("change", () => { m.sel.value = sel.value; m.sel.dispatchEvent(new Event("change", { bubbles:true })); setTimeout(renderPresets, 80); });
    });
  }
  // Capitão (já existia no Plantel do Modo completo): abre a mesma janela do jogo a partir das Táticas
  function abrirCapitao(){
    let b = $("balCapitaoBtn"), tmp = false;
    if(!b){ b = document.createElement("button"); b.id = "balCapitaoBtn"; b.hidden = true; document.body.appendChild(b); tmp = true; }
    b.click();
    if(tmp) b.remove();
  }
  (function(){ const painel = $("balnearioPanel"); if(painel && !painel._hmObs){ painel._hmObs = true; let t; new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { if(tatModo === "presets") renderPresets(); }, 40); }).observe(painel, { childList:true, subtree:true, characterData:true }); } })();

  // ---- Ecrã "Hoje" ----
  function irParaTexto(t){
    if(/e-mail/i.test(t)) return ["clube", segMail()];
    if(/proposta|empr[ée]stimo/i.test(t)) return ["mercado", 0];
    return ["equipa", 0];
  }
  // 0.4.26: o texto de cada prova nunca é cortado (nome e fase quebram linha). `ajustarComps` mede a altura natural da grelha com
  // 2, 3, 1 ou 4 colunas (por esta ordem de preferência) e escolhe a primeira em que cabe tudo; o cartaz encolhe o que for preciso
  // (nunca abaixo de ~96 px, 84 px em altura curta) e continua o maior; as linhas esticam (1fr) para encher o espaço que sobrar e o
  // último rectângulo ocupa as colunas que sobram. Se nem assim couber, escolhe a grelha mais baixa e desliza na vertical.
  function ajustarComps(cs){
    const itens = Array.prototype.slice.call(cs.children).filter(e => e.tagName === "BUTTON");
    const N = itens.length, left = cs.parentNode && cs.parentNode.parentNode; if(!N || !left) return;
    const gap = 8, avail = left.clientHeight - gap; if(avail < 60) return;
    const curta = window.innerHeight <= 330, P0 = curta ? 84 : 118, minP = curta ? 84 : 96;
    const aplicar = (cols, medir) => {
      cs.style.gridTemplateColumns = "repeat(" + cols + ",minmax(0,1fr))";
      cs.style.setProperty("grid-auto-rows", medir ? "min-content" : "minmax(min-content,1fr)", "important");
      cs.style.setProperty("align-content", medir ? "start" : "stretch", "important");
      cs.parentNode.style.setProperty("flex", medir ? "0 0 auto" : "", "important");
      itens.forEach(b => { b.style.gridColumn = ""; });
      const resto = N % cols; if(resto) itens[N - 1].style.gridColumn = "span " + (cols - resto + 1);
    };
    const ordem = N > 3 ? [2, 3, 4] : [2, 1, 3];
    const res = ordem.map(c => { aplicar(c, true); return { c, nat: cs.parentNode.offsetHeight }; });
    let melhor = res.find(r => avail - r.nat >= minP);
    if(!melhor) melhor = res.filter(r => r.c <= 3).sort((a, b) => a.nat - b.nat)[0];
    const P = Math.max(minP, Math.min(P0, avail - melhor.nat));
    left.style.setProperty("--hm-poster", P + "px");
    aplicar(melhor.c, false);
    cs.dataset.cols = melhor.c;
  }
  function renderHoje(){
    const box = $("hmHoje"), dash = $("resumoDash"); if(!box || !dash) return;
    const vs = q(".rs2-vs", dash);
    const poster = vs ? vs.outerHTML : '<div class="rs2-vazio">' + esc((q(".rs2-vazio", dash) || {}).textContent || "Sem jogos agendados.") + '</div>';
    // 0.4.24: poster com o nome da prova e a jornada/fase sempre visíveis; faixa deslizante com TODAS as provas em que estás
    // (lê os cartões `.rs-comp` do jogo; tocar abre a prova); saldo clicável (abre as Finanças); sem "Condição".
    const comps = qa(".rs-comp", dash).map(c => {
      const nome = (q(".rs-comp-h b", c) || {}).textContent || "", fase = ((q(".rs-comp-fase", c) || {}).textContent || "").trim(), lugar = ((q(".rs-comp-lugar", c) || {}).textContent || "").trim();
      const est = (/\brs-(ativa|campea|afastada|terminada|[a-z]+)\b/.exec(c.className.replace(/\brs-(comp|click)\b/g, "")) || [])[1] || "ativa";
      return { alvo:c.getAttribute("data-alvo") || "", nome:nome.trim(), fase, lugar, est };
    });
    const curto = n => n.replace(/^Campeonato\s+/, "").replace(/\s+António Livramento$/, "").trim();
    const tmp = document.createElement("div"); tmp.innerHTML = poster;
    const pn = q(".rs2-comp-nome", tmp);
    let provaAtual = "";
    if(pn){
      const full = pn.textContent.trim(); provaAtual = full;
      const m = /^(.*?)\s+(?:—|·|-)\s+(.+)$/.exec(full);
      let nome = m ? m[1] : full, fase = m ? m[2] : "";
      if(!fase){ const c = comps.find(x => x.nome && full.indexOf(x.nome) === 0); if(c) fase = c.fase; }
      fase = fase.replace(/^Fase regular\s*·\s*/i, "");
      fase = fase.charAt(0).toUpperCase() + fase.slice(1);
      pn.innerHTML = '<b>' + esc(curto(nome)) + '</b>' + (fase ? '<em>' + esc(fase) + '</em>' : '');
    }
    qa(".rs2-forma", tmp).forEach(f => { if(/sem jogos/i.test(f.textContent)) f.remove(); });
    const posterOk = tmp.innerHTML;
    const LOGO = { "elite-cup":"png", "europa-champions":"png", "europa-cup":"png", "europa-trophy":"png", "ok-liga":"png", "placard":"png", "serie-a1":"png", "supertaca":"png", "taca-portugal":"svg", "europa-continental":"svg", "europa-mundialclubes":"svg", "europa-panamericano":"svg", "selecoes-europeu":"svg", "selecoes-mundial":"svg" };
    const pills = comps.map(c => {
      const base = c.alvo.replace(/-\d{4}-\d{2}$/, ""), ext = LOGO[base];
      const m = /^(\d+\.º)/.exec(c.lugar), partes = [];
      if(m) partes.push(m[1]);
      const f = c.fase.replace(/^Fase regular\s*·\s*/i, ""); if(f) partes.push(f.charAt(0).toUpperCase() + f.slice(1));
      const on = provaAtual && c.nome && provaAtual.indexOf(c.nome) === 0;
      return '<button type="button" class="hm-cp st-' + esc(c.est) + (on ? ' on' : '') + '" data-alvo="' + esc(c.alvo) + '"><i>' + (ext ? '<img src="img/competitions/' + base + '.' + ext + '" alt="">' : '🏒') + '</i><span><b>' + esc(curto(c.nome)) + '</b><small>' + esc(partes.join(" · ")) + '</small></span></button>';
    }).join("");
    const saldo = ((q(".rs2-saldo", dash) || {}).textContent || "").replace(/saldo$/, "").trim();
    // 0.4.26: o saldo é mais um rectângulo da grelha; `ajustarComps` escolhe colunas/linhas para a grelha ocupar sempre todo o espaço livre
    const saldoBtn = saldo ? '<button type="button" class="hm-saldo" id="hmSaldoBig" aria-label="Finanças"><span>Saldo</span><b>' + esc(saldo) + '</b><em>›</em></button>' : "";
    const chips = ['<div class="hm-comps" id="hmComps">' + (pills || '<span class="hm-cp-vazio">Sem provas em curso</span>') + saldoBtn + '</div>'];
    const linhas = [];
    const nMail = nMailNav(parseInt((q(".rs2-badge-n", dash) || {}).textContent, 10) || 0);
    pintarMail();
    if(nMail){ const pre = (q(".rs2-mail-t small", dash) || {}).textContent || ""; linhas.push(['✉️', nMail + (nMail > 1 ? " e-mails por ler" : " e-mail por ler"), pre, "e-mail"]); }
    qa(".rs2-alerts span", dash).forEach(sp => linhas.push(['⚠️', sp.textContent.trim(), "", sp.textContent]));
    linhas.push(['👥', '5 inicial e táticas', 'Escolher os 5 iniciais e a mentalidade', "onze"]);
    const fim = $("defesoEndBtn"), fimTxt = fim && !fim.classList.contains("hidden") ? fim.textContent.trim() : "";
    const oldCs = $("hmComps"), oldSc = oldCs ? oldCs.scrollTop : 0;
    box.innerHTML = '<div class="hm-h-left"><div class="hm-h-poster">' + posterOk + '</div><div class="hm-h-chips">' + chips.join("") + '</div></div>'
      + '<div class="hm-h-right"><div class="hm-h-top"><button type="button" class="hm-h-go" id="hmGoBig"></button><button type="button" class="hm-h-mail' + (nMail ? ' has' : '') + '" id="hmMailBig" aria-label="Notícias">✉️' + (nMail ? '<i>' + (nMail > 99 ? '99+' : nMail) + '</i>' : '') + '</button><button type="button" class="hm-h-mail hm-h-cal" id="hmCalBig" aria-label="Calendário">📅</button></div>' + (fimTxt ? '<button type="button" class="hm-h-fim" id="hmFimBig">' + esc(fimTxt) + '</button>' : '')
      + '<div class="hm-h-tit">Precisa de ti</div><div class="hm-h-list">' + linhas.map((l, i) => '<button type="button" class="hm-h-row" data-i="' + i + '"><i>' + l[0] + '</i><span><b>' + esc(l[1]) + '</b>' + (l[2] ? '<small>' + esc(l[2]) + '</small>' : '') + '</span><em>›</em></button>').join("") + '</div></div>';
    $("hmGoBig").addEventListener("click", () => { const b = $("continuarBtn"); if(b) b.click(); });
    const mb = $("hmMailBig"); if(mb) mb.addEventListener("click", () => { if(window.__hmAbrirMail) window.__hmAbrirMail(); else ativarSeg(TABS.find(t => t.id === "clube"), segMail()); });
    const cb = $("hmCalBig"); if(cb) cb.addEventListener("click", () => { const t = TABS.find(x => x.id === "clube"); ativarSeg(t, t.segs.findIndex(x => x.view === "calendario")); });
    const sb = $("hmSaldoBig"); if(sb) sb.addEventListener("click", () => ativarSeg(TABS.find(t => t.id === "clube"), 0));
    qa(".hm-cp", box).forEach(b => b.addEventListener("click", () => {
      const alvo = b.dataset.alvo, orig = qa(".rs-comp", dash).find(x => x.getAttribute("data-alvo") === alvo);
      if(orig) orig.click();
    }));
    qa(".hm-cp img", box).forEach(im => im.addEventListener("error", () => { const i = im.parentNode; if(i) i.textContent = "🏒"; }));
    { const cs = $("hmComps"); if(cs){ ajustarComps(cs); if(window.ResizeObserver) new ResizeObserver(() => ajustarComps(cs)).observe(cs); cs.scrollTop = oldSc; const marca = () => cs.classList.toggle("more", cs.scrollHeight - cs.clientHeight - cs.scrollTop > 6); requestAnimationFrame(marca); setTimeout(marca, 250); cs.addEventListener("scroll", marca, { passive:true }); } }
    const fb = $("hmFimBig"); if(fb) fb.addEventListener("click", () => { const b = $("defesoEndBtn"); if(b) b.click(); });
    qa(".hm-h-row", box).forEach(b => b.addEventListener("click", () => {
      const l = linhas[+b.dataset.i];
      if(l[3] === "onze") return ativarSeg(TABS[1], 2);
      const d = irParaTexto(l[3]); ativarSeg(TABS.find(t => t.id === d[0]), d[1]);
    }));
    sync(true);
  }

  window.addEventListener("resize", () => { const cs = $("hmComps"); if(cs) ajustarComps(cs); });
  // altura real do ecrã (Safari deixa o dvh desatualizado depois de rodar)
  (function(){
    function medir(){ try{ const h = Math.round((window.visualViewport && window.visualViewport.height) || window.innerHeight); if(h > 100) document.documentElement.style.setProperty("--hm-h", h + "px"); }catch(_){} }
    function medirVarias(){ medir(); [60, 200, 450, 900, 1600].forEach(t => setTimeout(medir, t)); }
    medir();
    window.addEventListener("resize", medirVarias);
    window.addEventListener("orientationchange", medirVarias);
    if(window.visualViewport) window.visualViewport.addEventListener("resize", medir);
    window.addEventListener("pageshow", medirVarias);
  })();
  // nomes no banco ao vivo: texto solto passa a elemento, para poder cortar com reticências
  (function(){
    function envolverPista(){ document.querySelectorAll("#ltPlay .tp-nm .lt-g").forEach(g => { if(g.textContent.indexOf("\u26AB") >= 0) g.textContent = g.textContent.replace("\u26AB", "\u26BD"); }); document.querySelectorAll("#ltPlay .tp-nm").forEach(nm => { if(nm.querySelector(".hm-nm2")) return; const n = [...nm.childNodes].find(x => x.nodeType === 3 && x.textContent.trim()); if(!n) return; const sp = document.createElement("span"); sp.className = "hm-nm2"; sp.textContent = n.textContent.trim(); nm.replaceChild(sp, n); }); }
    function envolver(){ envolverPista(); const b = document.getElementById("ltBench"); if(!b) return; b.querySelectorAll(".lt-chip").forEach(c => { if(c.querySelector(".hm-nm")) return; const n = [...c.childNodes].find(x => x.nodeType === 3 && x.textContent.trim()); if(!n) return; const sp = document.createElement("span"); sp.className = "hm-nm"; sp.textContent = n.textContent.trim(); c.replaceChild(sp, n); }); }
    let ag = false;
    new MutationObserver(() => { if(ag) return; ag = true; requestAnimationFrame(() => { ag = false; envolver(); }); }).observe(document.body, {childList:true, subtree:true});
    envolver();
  })();
  window.addEventListener("orientationchange", () => setTimeout(() => { const cs = $("hmComps"); if(cs) ajustarComps(cs); }, 300));

  // ---- Sincronização: cabeçalho, barra, tira de opções ----
  function sync(soBotao){
    const cont = $("continuarBtn"), v = vistaAtiva();
    const txt = cont ? cont.textContent.trim() : "▶ Continuar";
    [$("hmGo"), $("hmGoBig")].forEach(b => { if(b){ b.textContent = txt; b.disabled = !!(cont && cont.disabled); b.classList.toggle("hm-go-long", txt.length > 12); } });
    if(soBotao === true) return;
    if(v !== "noticias" && window.__hmLendo) window.__hmLendo(false);
    if(MAPA_TAB[v]) ultimaTab = MAPA_TAB[v];
    if(v === "taticas" && vistaAnt !== "taticas" && tatModo === "fino") tatModo = "onze";
    if(v === "taticas" && vistaAnt !== "taticas") aplicarModoTat();
    vistaAnt = v;
    let t = TABS.find(x => x.id === ultimaTab) || TABS[0];
    if(emSel() && t.id === "mercado") t = TABS[0];
    qa("#hmRail button").forEach(b => b.classList.toggle("on", b.dataset.tab === t.id));
    const i = segAtivo(t, v);
    const seg = $("hmSeg"); if(!seg) return;
    const chave = t.id + ":" + i + ":" + tatModo;
    const ctxAtual = emSel() ? "selecao" : "clube";
    if(seg.dataset.t !== t.id || seg.dataset.c !== ctxAtual){
      seg.dataset.t = t.id; seg.dataset.c = ctxAtual; seg.innerHTML = "";
      if(t.segs.length > 1){
        t.segs.forEach((s, k) => { const b = document.createElement("button"); b.type = "button"; b.textContent = s.n; if(!segOk(s)) b.style.display = "none"; b.addEventListener("click", () => ativarSeg(t, k)); seg.appendChild(b); });
        const x = document.createElement("span"); x.id = "hmSegX"; seg.appendChild(x);
      }
    }
    qa("#hmSeg > button").forEach((b, k) => b.classList.toggle("on", k === i));
    const x = $("hmSegX");
    if(x){
      let h = "";
      if(t.id === "equipa" && i === 2) h = '<button type="button" id="hmAuto">⚡ Melhor 5</button>';
      if(t.id === "equipa" && tatModo === "fino") h = '<button type="button" id="hmPre">‹ Predefinições</button>';
      if(x.dataset.h !== h){
        x.dataset.h = h; x.innerHTML = h;
        const a = $("hmAuto"); if(a) a.addEventListener("click", () => { const b = $("tpAuto"); if(b) b.click(); });
        const p = $("hmPre"); if(p) p.addEventListener("click", () => { tatModo = "presets"; aplicarModoTat(); sync(); });
      }
    }
    { // 0.4.42: separador "Clube" passa a "Seleção"; botão de alternar cargo no cabeçalho
      const rc = q('#hmRail [data-tab="clube"] span'); if(rc) rc.textContent = emSel() ? (document.documentElement.getAttribute("data-ctx-eq") === "sub19" ? "Sub-19" : "Seleção") : "Clube";
      const hc = $("hmCtx"), sw = $("ctxSwitch");
      if(hc){
        const tem = !!(sw && !sw.classList.contains("hidden"));
        hc.classList.toggle("hidden", !tem);
        if(tem){
          const ativo = q("#ctxSwitch .ctx-btn.active"), pill = q("#ctxSwitch .ctx-btn:not(.active) .ctx-pill");
          const ic = ativo ? (ativo.querySelector("img") ? ativo.querySelector("img").outerHTML : "🏟️") : "🏟️";
          const html = ic + (pill ? '<i>' + pill.textContent + '</i>' : "");
          if(hc.dataset.h !== html){ hc.dataset.h = html; hc.innerHTML = html; }
        }
      }
    }
    const tit = $("hmTitle");
    if(tit) { const nm = (emSel() && t.id === "clube") ? "Seleção" : t.nome; tit.textContent = MAPA_TAB[v] ? (t.segs.length > 1 ? nm + " · " + t.segs[i].n : nm) : ((q("#cm3ContextTitle") || {}).textContent || nm); }
    const dt = $("hmData"); if(dt) dt.textContent = dataCurta((q("#hubDateVal") || {}).textContent);
    const bk = $("backViewBtn"), hb = $("hmBack");
    if(hb) hb.classList.toggle("hidden", !bk || bk.classList.contains("hidden") || (!!MAPA_TAB[v] && !(v === "ficha" || v === "jogador")));
    document.documentElement.dataset.hmView = v;
    document.documentElement.dataset.hmTab = t.id;
    document.documentElement.dataset.hmSeg = String(i);
  }
  let _syncRaf = 0;
  const agendarSync = () => { if(_syncRaf) return; _syncRaf = requestAnimationFrame(() => { _syncRaf = 0; sync(); }); };
  let _hojeT = 0, _tatT = 0;
  function ligarEstrutura(){
    criarEstrutura();
    const dash = $("resumoDash");
    if(dash && !dash._hmObs){ dash._hmObs = true; new MutationObserver(() => { clearTimeout(_hojeT); _hojeT = setTimeout(renderHoje, 30); }).observe(dash, { childList:true, subtree:true }); renderHoje(); }
    const tc = $("taticasContent");
    if(tc && !tc._hmObs){ tc._hmObs = true; new MutationObserver(() => { clearTimeout(_tatT); _tatT = setTimeout(() => { if(tatModo === "presets") renderPresets(); }, 40); }).observe(tc, { childList:true, subtree:true, attributes:true, attributeFilter:["class"] }); }
    const nav = q(".hub-nav"), bar = q(".hub-bar"), main = q(".hm-main");
    [nav, bar].forEach(el => { if(el && !el._hmObs){ el._hmObs = true; new MutationObserver(agendarSync).observe(el, { childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:["class", "disabled"] }); } });
    if(main && !main._hmObs){ main._hmObs = true; new MutationObserver(agendarSync).observe(main, { attributes:true, subtree:true, attributeFilter:["class"] }); }
    sync();
  }
  ligarEstrutura();
  document.addEventListener("DOMContentLoaded", ligarEstrutura);
  new MutationObserver(() => { if(!$("hmRail")) ligarEstrutura(); }).observe(document.documentElement, { childList:true, subtree:true });
  // 9. Dieta de texto (Modo simples): ninguém quer ler parágrafos no telemóvel. Textos explicativos longos ficam
  //    em 2 linhas; toca-se neles para abrir. Não mexe em tabelas, botões, e-mails nem janelas de decisão.
  const LONGO = 80;
  const EXCLUI = ".pm-retro-titlebar,table,button,a,label,select,option,input,textarea,.modal-overlay,.overlay,#viewNoticias .email-reading,#viewNoticias .email-reading *,.hm-p-card,.hm-h-row,.tp-row,.ps-opt";
  function dieta(){
    if(!document.documentElement.classList.contains("hm-lite")) return;
    const v = q(".hm-main > .hub-view:not(.hidden)"); if(!v) return;
    if(v.id === "viewJogo") return;   // no jogo ao vivo o relato lê-se inteiro
    let novo = false;
    v.querySelectorAll("p,div,li,small,span,td").forEach(e => {
      if(e.classList.contains("hm-long") || e.querySelector("div,p,ul,ol,table,button,select,input,section,h1,h2,h3,h4,li,form")) return;
      const t = e.textContent || ""; if(t.trim().length < LONGO) return;
      if(e.tagName === "TD" || e.closest(EXCLUI)) return;
      e.classList.add("hm-long"); novo = true;
    });
    if(novo) agendarAuto();   // as alturas mudaram: refazer as páginas
  }
  let _dietaT = 0;
  const agendarDieta = () => { clearTimeout(_dietaT); _dietaT = setTimeout(dieta, 150); };
  document.addEventListener("click", e => {
    const l = e.target.closest && e.target.closest(".hm-long"); if(!l) return;
    if(e.target.closest("button,a,select,input")) return;
    l.classList.toggle("hm-open");
  });
  new MutationObserver(agendarDieta).observe(document.documentElement, { childList:true, subtree:true, attributes:true, attributeFilter:["class"] });
  agendarDieta();

  // ---- 10. Notícias (e-mail) em duas fases: lista, depois leitura a ecrã inteiro ----
  (function noticias(){
    const H = document.documentElement;
    function lendo(on){
      const v = $("viewNoticias"); if(v) v.classList.toggle("hm-lendo", !!on);
      H.classList.toggle("hm-lendo-on", !!on);
      if(on){ const rp = $("emailReadingPane"); if(rp) rp.scrollTop = 0; }
    }
    window.__hmLendo = lendo;
    function botao(){
      const hd = $("hmHead"); if(!hd || $("hmNewsBack")) return;
      const b = document.createElement("button"); b.type = "button"; b.id = "hmNewsBack"; b.textContent = "←"; b.setAttribute("aria-label", "Voltar às notícias");
      b.addEventListener("click", () => lendo(false));
      hd.insertBefore(b, hd.firstChild);
    }
    document.addEventListener("click", e => {
      if(!H.classList.contains("hm-lite")) return;
      if(e.target.closest && e.target.closest("#viewNoticias .email-row")){ botao(); lendo(true); }
    }, true);
    botao(); setTimeout(botao, 600);
  })();
  // ---- 11. Plantel: bandeira bem visível nos jogadores que não se podem convocar ----
  // (selecção nacional, lesionado, suspenso, equipa B…). O jogo mostra só um seletor desativado com "—";
  // aqui troca-se por uma etiqueta colorida e pinta-se a linha.
  (function(){
    const MAPA = [
      [/suspens/i, "🟥", "Suspenso", "sus"],
      [/lesion/i, "🚑", "Lesionado", "les"],
      [/sele[cç]+[aã]o/i, "🌍", "Selecção", "sel"],
      [/equipa b/i, "🅱️", "Equipa B", "eqb"],
      [/inscri/i, "⏳", "Inscrição", "ins"]
    ];
    let t = 0;
    function marcar(){
      document.querySelectorAll("#viewPlantel select.conv-status-select[disabled]:not([data-hm])").forEach(sel => {
        sel.dataset.hm = "1";
        const motivo = (sel.getAttribute("title") || "").replace(/^Indisponível:\s*/i, "");
        const m = MAPA.find(x => x[0].test(motivo)) || [null, "⛔", "Indisponível", "out"];
        const b = document.createElement("span");
        b.className = "hm-indisp hm-indisp-" + m[3]; b.title = motivo || "Indisponível";
        b.innerHTML = '<i>' + m[1] + '</i>' + m[2];
        sel.style.display = "none";
        sel.parentNode.insertBefore(b, sel);
        const tr = sel.closest("tr"); if(tr) tr.classList.add("hm-indisp-row", "hm-indisp-row-" + m[3]);
      });
    }
    const agendar = () => { clearTimeout(t); t = setTimeout(marcar, 40); };
    const lig = () => { const v = $("viewPlantel"); if(v && !v._hmInd){ v._hmInd = true; new MutationObserver(agendar).observe(v, { childList:true, subtree:true }); marcar(); } };
    lig(); new MutationObserver(lig).observe(document.documentElement, { childList:true, subtree:true });
  })();
  // ---- 12. Gaveta (☰): fecha ao tocar fora, no ✕ ou ao deslizar para a esquerda ----
  // O fundo escuro é um pseudo-elemento do <body> e o iPhone não gera "click" nele: usa-se pointerdown/touchstart.
  (function(){
    const aberta = () => document.body.classList.contains("cm3-nav-open");
    const fechar = () => document.body.classList.remove("cm3-nav-open");
    const fora = t => !(t.closest && (t.closest(".hub-nav") || t.closest("#hmMenu") || t.closest("#cm3NavToggle")));
    const tocar = e => { if(aberta() && fora(e.target)){ fechar(); } };
    document.addEventListener("pointerdown", tocar, true);
    document.addEventListener("touchstart", tocar, { capture:true, passive:true });
    let x0 = null;
    document.addEventListener("touchstart", e => { x0 = (aberta() && e.touches[0]) ? e.touches[0].clientX : null; }, { capture:true, passive:true });
    document.addEventListener("touchend", e => { if(x0 != null && aberta() && e.changedTouches[0] && x0 - e.changedTouches[0].clientX > 50) fechar(); x0 = null; }, { capture:true, passive:true });
    function botao(){
      const nav = document.querySelector(".hub-nav"); if(!nav || $("hmFechaGaveta")) return;
      const b = document.createElement("button");
      b.type = "button"; b.id = "hmFechaGaveta"; b.textContent = "✕ Fechar menu";
      b.addEventListener("click", fechar);
      nav.insertBefore(b, nav.firstChild);
    }
    botao(); document.addEventListener("DOMContentLoaded", botao);
    new MutationObserver(botao).observe(document.documentElement, { childList:true, subtree:true });
  })();
  // ---- 13. Textos da versão móbile: objetivos impostos pela Direção; sem frase extra na pausa ----
  (function(){
    const RE_PAUSA = /\s*\(aproveita para ajustar a equipa\)/;
    function pausa(){
      const b = $("pauseBtn"); if(!b) return;
      const t = b.textContent || "";
      if(RE_PAUSA.test(t)) b.textContent = t.replace(RE_PAUSA, "");
    }
    const ANTES = "O objetivo principal pode ser negociado uma vez por época no separador Direção; a avaliação";
    const DEPOIS = "Os objetivos são definidos pela Direção; a avaliação";
    function mail(){
      const v = $("viewNoticias");
      if(v){ const w = document.createTreeWalker(v, NodeFilter.SHOW_TEXT);
        let n; while((n = w.nextNode())){ if(n.nodeValue.indexOf(ANTES) >= 0) n.nodeValue = n.nodeValue.replace(ANTES, DEPOIS); } }
      const d = $("viewDirecao");
      if(d){ const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
        let n; while((n = w.nextNode())){ if(n.nodeValue.indexOf("Objetivos da direção — Época") >= 0) n.nodeValue = n.nodeValue.replace("Objetivos da direção — Época", "Objetivos impostos pela Direção — Época"); } }
    }
    let t = 0;
    const agendar = () => { clearTimeout(t); t = setTimeout(() => { pausa(); mail(); }, 30); };
    new MutationObserver(agendar).observe(document.documentElement, { childList:true, subtree:true, characterData:true });
    pausa(); mail();
    // o jogo reescreve o rótulo a cada passo: retirar a frase na hora (antes de pintar), senão pisca
    const pb = $("pauseBtn");
    if(pb && !pb._hmObs){ pb._hmObs = true; new MutationObserver(pausa).observe(pb, { childList:true, characterData:true, subtree:true }); }
  })();
  // ---- 14. Pesquisa à mão (🔎 no cabeçalho): a caixa de pesquisa da gaveta passa para uma camada própria ----
  (function(){
    function camada(){
      let c = $("hmBusca"); if(c) return c;
      const wrap = $("globalSearchWrap"); if(!wrap) return null;
      c = document.createElement("div"); c.id = "hmBusca";
      const x = document.createElement("button"); x.type = "button"; x.id = "hmBuscaX"; x.textContent = "✕"; x.setAttribute("aria-label", "Fechar pesquisa");
      c.appendChild(wrap); c.appendChild(x); document.body.appendChild(c);
      x.addEventListener("click", fechar);
      c.addEventListener("pointerdown", e => { if(e.target === c) fechar(); });
      const res = $("globalSearchResults");
      if(res) res.addEventListener("click", () => setTimeout(fechar, 60));
      return c;
    }
    function abrir(){
      document.body.classList.remove("cm3-nav-open");
      const c = camada(); if(!c) return;
      document.body.classList.add("hm-busca-on");
      const i = $("globalSearchInput"); if(i){ i.value = ""; i.dispatchEvent(new Event("input", { bubbles:true })); i.focus(); }
    }
    function fechar(){
      document.body.classList.remove("hm-busca-on");
      const i = $("globalSearchInput"); if(i){ i.blur(); i.value = ""; i.dispatchEvent(new Event("input", { bubbles:true })); }
    }
    document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("#hmBuscar"); if(b){ e.preventDefault(); abrir(); } });
    document.addEventListener("keydown", e => { if(e.key === "Escape" && document.body.classList.contains("hm-busca-on")) fechar(); });
  })();
  // 16. (0.4.21) Carreira do treinador: ecrã próprio e compacto (percentagem de vitórias, J-V-E-D, títulos e clubes).
  //     Lê o que o jogo já mostra em "Carreira do Treinador" e na ficha do treinador (abre-a e fecha-a no mesmo instante,
  //     sem se ver). O resto do ecrã do jogo (candidaturas, selecções, gráficos) fica atrás do botão "Mais".
  (function(){
    const num = t => parseInt(String(t || "").replace(/[^\d-]/g, ""), 10) || 0;
    const pct = (v, j) => j > 0 ? Math.round(v * 100 / j) : 0;
    function lerFicha(){
      const r = { nome:"", clube:"", mandato:null, linhas:[] };
      const btn = $("gestorVerFichaBtn"), modal = $("treinadorModal");
      if(!btn || !modal) return r;
      const jaAberta = !modal.classList.contains("hidden");
      try{
        btn.click();
        const tt = q("#treinadorModal .pm-retro-titlebar .ttl");
        if(tt){ r.nome = (tt.firstChild ? tt.firstChild.textContent : "").trim(); const sp = tt.querySelector("span"); r.clube = sp ? sp.textContent.replace(/[()]/g, "").trim() : ""; }
        const tb = q("#treinadorModal .pm-retro-body table tbody tr");
        if(tb){ const c = qa("td", tb).map(x => num(x.textContent)); if(c.length >= 5) r.mandato = { j:c[0], v:c[1], e:c[2], d:c[3], p:pct(c[1], c[0]) }; }
        const th = q('#treinadorModal .pm-retro-tab[data-tab="historico"]'); if(th) th.click();
        qa("#treinadorModal .pm-retro-body table tbody tr").forEach(tr => {
          const c = qa("td", tr).map(x => x.textContent.trim()); if(c.length < 7) return;
          r.linhas.push({ epoca:c[0].replace(/\s*\(actual\)\s*/i, ""), clube:c[1], j:num(c[2]), v:num(c[3]), e:num(c[4]), d:num(c[5]), atual:/actual/i.test(c[0]) });
        });
      } catch(e){}
      if(!jaAberta){ const f = $("tmCloseBtn"); if(f) f.click(); else modal.classList.add("hidden"); }
      return r;
    }
    function lerPagina(){
      const box = $("managerCareerContent"); if(!box) return null;
      const out = { rep:"", sit:"", curr:{}, titulos:[] };
      const grids = qa(".pm-postmatch-grid", box);
      grids.forEach(g => qa(":scope > div", g).forEach(d => {
        const b = d.querySelector("b"); if(!b) return;
        const k = b.textContent.trim().toLowerCase(), v = d.textContent.replace(b.textContent, "").trim();
        if(k === "reputação pessoal") out.rep = v; else if(k === "situação") out.sit = v; else out.curr[k] = v;
      }));
      const ebs = qa(".eyebrow", box);
      const hall = ebs.find(e => /hall da fama/i.test(e.textContent));
      if(hall){ let t = hall.nextElementSibling; while(t && t.tagName !== "TABLE") t = t.nextElementSibling;
        if(t) qa("tbody tr", t).forEach(tr => { const c = qa("td", tr); if(c.length >= 3) out.titulos.push({ t:c[0].textContent.trim(), c:c[1].textContent.trim(), e:c[2].textContent.trim() }); }); }
      return out;
    }
    let ocupado = false, ultimo = "";
    function montar(){
      if(ocupado) return; const view = $("viewCarreira"); const body = view && q(".panel-body", view); if(!body) return;
      const box = $("managerCareerContent"); if(!box) return;
      const pg = lerPagina(); if(!pg) return;
      ocupado = true;
      let f; try{ f = lerFicha(); } finally { ocupado = false; }
      const sig = box.textContent.length + "|" + JSON.stringify(f);
      let card = $("hmCarr");
      if(!card){ card = document.createElement("div"); card.id = "hmCarr"; body.insertBefore(card, body.firstChild); }
      else if(sig === ultimo) return;
      ultimo = sig;
      const linhas = f.linhas.length ? f.linhas : [];
      let J = 0, V = 0, E = 0, D = 0; linhas.forEach(l => { J += l.j; V += l.v; E += l.e; D += l.d; });
      if(!linhas.length && f.mandato){ J = f.mandato.j; V = f.mandato.v; E = f.mandato.e; D = f.mandato.d; }
      const tit = pg.curr["títulos conquistados"] || String(pg.titulos.length), camp = pg.curr["vezes campeão"] || "0";
      const man = f.mandato ? f.mandato.p + "%" : "—";
      const kpi = (v, l, cl) => '<div class="hc-k' + (cl ? ' ' + cl : '') + '"><b>' + esc(v) + '</b><span>' + esc(l) + '</span></div>';
      const rows = linhas.filter(l => l.atual).concat(linhas.filter(l => !l.atual)).map(l => '<tr' + (l.atual ? ' class="on"' : '') + '><td>' + esc(l.epoca) + '</td><td>' + esc(l.clube) + '</td><td>' + l.j + '</td><td>' + l.v + '-' + l.e + '-' + l.d + '</td><td>' + pct(l.v, l.j) + '%</td></tr>').join("");
      const trof = pg.titulos.length ? pg.titulos.map(t => '<li><b>🏆 ' + esc(t.t) + '</b><small>' + esc(t.c.replace(/\s*\(atual\)\s*/i, '')) + ' · ' + esc(t.e) + '</small></li>').join("") : '<li class="vazio">Ainda sem títulos conquistados.</li>';
      // 0.4.40: propostas de outros clubes (treinador) — o painel original fica escondido no telemóvel, por isso mostram-se aqui, com os mesmos botões
      const ofs = qa("tr[data-gestor-oferta]", box).map(tr => { const td = qa("td", tr); return { id:tr.getAttribute("data-gestor-oferta"), clube:(td[0] ? td[0].textContent.trim() : ""), ate:(td[2] ? td[2].textContent.trim().replace(/(\d{4})-(\d{2})-(\d{2})/, "$3/$2/$1") : ""), adi:!!(tr.querySelector(".gestorAdiarOfertaBtn") && tr.querySelector(".gestorAdiarOfertaBtn").disabled) }; });
      const ofHtml = ofs.length ? '<div class="hc-ofertas"><h4>Propostas recebidas</h4>' + ofs.map(o => '<div class="hc-of"><div class="hc-of-t"><b>' + esc(o.clube) + '</b><small>responder até ' + esc(o.ate) + '</small></div><button type="button" class="p" data-hc-of="ac" data-id="' + esc(o.id) + '">Aceitar</button><button type="button" data-hc-of="rec" data-id="' + esc(o.id) + '">Recusar</button><button type="button" data-hc-of="adi" data-id="' + esc(o.id) + '"' + (o.adi ? ' disabled' : '') + '>Mais tempo</button></div>').join("") + '</div>' : '';
      card.innerHTML = '<div class="hc-top"><div class="hc-nome"><b>' + esc(f.nome || "Treinador") + '</b><small>' + esc(f.clube) + (pg.rep ? ' · reputação ' + esc(pg.rep) : '') + (pg.sit ? ' · ' + esc(pg.sit) : '') + '</small></div>'
        + '<button type="button" id="hcFicha">Ficha</button><button type="button" id="hcMais">Mais</button></div>'
        + ofHtml
        + '<div class="hc-kpis">' + kpi(pct(V, J) + "%", "vitórias (carreira)", "hc-big") + kpi(J, "jogos") + kpi(V, "vitórias") + kpi(E, "empates") + kpi(D, "derrotas") + kpi(man, "mandato actual") + kpi(tit, "títulos", "hc-ouro") + kpi(camp, "vezes campeão", "hc-ouro") + '</div>'
        + '<div class="hc-cols"><div class="hc-col"><h4>Títulos</h4><ul class="hc-tit">' + trof + '</ul></div>'
        + '<div class="hc-col"><h4>Clubes</h4><table class="hc-tab"><thead><tr><th>Época</th><th>Clube</th><th>J</th><th>V-E-D</th><th>%V</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="vazio">Sem jogos ainda.</td></tr>') + '</tbody></table></div></div>';
      qa("[data-hc-of]", card).forEach(b => b.addEventListener("click", () => { const sel = { ac:".gestorAceitarOfertaBtn", rec:".gestorRecusarOfertaBtn", adi:".gestorAdiarOfertaBtn" }[b.getAttribute("data-hc-of")]; const orig = qa(sel, box).find(x => x.getAttribute("data-offer-id") === b.getAttribute("data-id")); if(orig) orig.click(); }));
      $("hcFicha").addEventListener("click", () => { const b = $("gestorVerFichaBtn"); if(b) b.click(); });
      $("hcMais").addEventListener("click", () => { const on = view.classList.toggle("hm-carr-mais"); $("hcMais").classList.toggle("on", on); });
    }
    let t = 0; const agendar = () => { clearTimeout(t); t = setTimeout(montar, 60); };
    function ligar(){
      const box = $("managerCareerContent"); if(!box || box._hmCarr) return; box._hmCarr = true;
      new MutationObserver(agendar).observe(box, { childList:true });
      agendar();
    }
    ligar(); document.addEventListener("DOMContentLoaded", ligar);
    setInterval(ligar, 1500);
  })();
  // 15. (0.4.17) Ficha de jogador: a linha "Carreira" repetia os cartões (já estão na tabela de estatísticas); fica só jogos, golos e assistências.
  (function(){
    function limpar(){
      const sb = $("pmScoutingBox"); if(sb) sb.remove(); // 0.4.18: sem pedidos de relatório de scouting no telemóvel
      qa("#viewJogador .pm-retro-subline").forEach(e => {
        const t = e.textContent;
        if(/^Carreira:/.test(t) && /🟨/.test(t)) e.textContent = t.replace(/,?\s*\d+\s*🟨.*$/, "");
      });
    }
    let r = 0;
    new MutationObserver(() => { if(r) return; r = requestAnimationFrame(() => { r = 0; limpar(); }); }).observe(document.documentElement, { childList:true, subtree:true });
    limpar();
  })();
  // 16. (0.4.36) Amigáveis no telemóvel: (a) o formulário do dia abre numa folha por cima do calendário;
  //     (b) o e-mail "Convite para amigável" traz Aceitar / Recusar (sem ir ao Calendário).
  (function(){
    let r = 0;
    function folha(){
      const box = $("calFormBox"); if(!box) return;
      const grande = !!box.querySelector(".cal-modos");
      box.classList.toggle("hm-sheet", grande);
      if(grande && !box.querySelector(".hm-sheet-x")){
        const x = document.createElement("button"); x.type = "button"; x.className = "hm-sheet-x"; x.textContent = "✕ Fechar";
        x.addEventListener("click", ev => { ev.stopPropagation(); box.classList.add("hm-sheet-off"); });
        box.insertBefore(x, box.firstChild);
      }
    }
    function convites(){
      const pane = $("emailReadingPane"); if(!pane || pane.querySelector(".hm-conv")) return;
      const subj = pane.querySelector(".email-reading-subject"), body = pane.querySelector(".email-reading-body");
      if(!subj || !body || !/Convite para amig[áa]vel/i.test(subj.textContent)) return;
      const link = body.querySelector("[data-team]"); if(!link) return;
      const opp = link.getAttribute("data-team");
      const bx = document.createElement("div"); bx.className = "hm-conv";
      bx.innerHTML = '<button type="button" class="btn btn-primary hm-conv-sim">Aceitar</button><button type="button" class="btn btn-ghost hm-conv-nao">Recusar</button><span class="hm-conv-msg"></span>';
      body.appendChild(bx);
      const linha = () => {
        const t = q('#calendarioTabs [data-cal-tab="mensal"]'); if(t) t.click();   // volta a desenhar o calendário (funciona mesmo escondido)
        return qa("#calendarioBody .cal-convite").find(l => l.querySelector('[data-team="' + opp + '"]'));
      };
      const resp = aceitar => {
        const l = linha(), b = l && q(aceitar ? ".cal-conv-aceitar" : ".cal-conv-recusar", l);
        const msg = q(".hm-conv-msg", bx);
        if(!b){ msg.textContent = "Este convite já não está ativo."; qa("button", bx).forEach(x => x.disabled = true); return; }
        b.click();
        msg.textContent = aceitar ? "Convite aceite ✓" : "Convite recusado";
        qa("button", bx).forEach(x => x.disabled = true);
      };
      q(".hm-conv-sim", bx).addEventListener("click", () => resp(true));
      q(".hm-conv-nao", bx).addEventListener("click", () => resp(false));
    }
    new MutationObserver(() => { if(r) return; r = requestAnimationFrame(() => { r = 0; folha(); convites(); }); }).observe(document.documentElement, { childList:true, subtree:true });
    folha(); convites();
  })();
})();
