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
  // ---- IndexedDB: últimas 5 gravações ----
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
  async function guardarNoAparelho(json, nome){
    const db = await abrirBD();
    const metas = await pedido(db.transaction("meta").objectStore("meta").getAll());
    const id = Date.now();
    const tx = db.transaction(["meta", "dados"], "readwrite");
    metas.filter(m => m.nome === nome).forEach(m => { tx.objectStore("meta").delete(m.id); tx.objectStore("dados").delete(m.id); });
    const resto = metas.filter(m => m.nome !== nome).sort((a, b) => b.id - a.id);
    resto.slice(MAX_SAVES - 1).forEach(m => { tx.objectStore("meta").delete(m.id); tx.objectStore("dados").delete(m.id); });
    tx.objectStore("dados").put(json, id);
    tx.objectStore("meta").put({ id, nome, tamanho: json.length });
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
        ? '<p>O jogo ficou guardado neste aparelho (as últimas 5 gravações). Em <b>Carregar</b> voltas a abri-lo. Para teres também uma cópia de segurança (por exemplo, se mudares de telemóvel ou limpares os dados do Safari), exporta o ficheiro e guarda-o em Ficheiros.</p>'
        : '<p>Não foi possível guardar neste aparelho. Exporta o ficheiro e guarda-o em Ficheiros; para continuares mais tarde, usa <b>Carregar</b> e escolhe esse ficheiro.</p>') +
      '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">' +
      '<button class="btn btn-primary" id="hmExpBtn">📤 Exportar ficheiro</button>' +
      '<button class="btn btn-ghost" id="hmExpFechar">Fechar</button></div>');
    $("hmExpBtn").addEventListener("click", () => exportar(json, nome));
    $("hmExpFechar").addEventListener("click", j.fechar);
  }
  async function janelaCarregar(){
    let lista = [];
    try{ lista = await listarSaves(); }catch(e){}
    const escolherFicheiro = () => { const i = $("loadFileInput"); if(i) i.click(); };
    if(!lista.length){ escolherFicheiro(); return; }
    const linhas = lista.map(m =>
      '<div class="hm-save-lin" data-id="' + m.id + '" style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 6px;border-top:1px solid rgba(255,255,255,.12);text-align:left;">' +
      '<div style="min-width:0"><div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + m.nome.replace(/^pista-/, "").replace(/\.json$/, "") + '</div>' +
      '<div style="font-size:13px;opacity:.7">' + fmtQuando(m.id) + ' · ' + fmtMB(m.tamanho) + '</div></div>' +
      '<div style="display:flex;gap:6px;flex:none"><button class="btn btn-primary" data-acao="abrir">Carregar</button><button class="btn btn-ghost" data-acao="apagar" aria-label="Apagar">🗑</button></div></div>').join("");
    const j = janela("hmCarregarSave",
      '<h2>📂 Carregar jogo</h2><div style="max-height:46dvh;overflow-y:auto">' + linhas + '</div>' +
      '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:10px">' +
      '<button class="btn btn-ghost" id="hmCarFich">📁 Escolher ficheiro…</button><button class="btn btn-ghost" id="hmCarFechar">Fechar</button></div>');
    $("hmCarFich").addEventListener("click", () => { j.fechar(); escolherFicheiro(); });
    $("hmCarFechar").addEventListener("click", j.fechar);
    j.o.addEventListener("click", async e => {
      const b = e.target.closest("button[data-acao]"); if(!b) return;
      const lin = b.closest(".hm-save-lin"), id = Number(lin.dataset.id);
      if(b.dataset.acao === "apagar"){
        if(!confirm("Apagar esta gravação do aparelho?")) return;
        try{ await apagarSave(id); }catch(er){}
        lin.remove(); if(!j.o.querySelector(".hm-save-lin")) j.fechar();
        return;
      }
      try{
        const txt = await lerSave(id), m = lista.find(x => x.id === id);
        const f = new File([txt], m.nome, { type: "application/json" });
        const inp = $("loadFileInput"), dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files;
        j.fechar(); inp.dispatchEvent(new Event("change", { bubbles: true }));
      }catch(er){ alert("Não foi possível abrir esta gravação."); }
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
      blobs.get(this.href).text().then(txt => guardarNoAparelho(txt, nome).then(() => oferecerExportacao(txt, nome, true), () => oferecerExportacao(txt, nome, false)));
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
    const p = document.createElement("p");
    p.className = "hm-web-dica";
    p.innerHTML = standalone()
      ? "Estás a jogar a partir do ecrã principal. As gravações ficam guardadas neste atalho (as últimas 5). Usa <b>Guardar</b> e exporta o ficheiro de vez em quando para teres cópia de segurança."
      : (ios()
          ? "Para jogares em ecrã inteiro: <b>Partilhar</b> → <b>Adicionar ao ecrã principal</b>. Atenção: as gravações do atalho e as do Safari são separadas — escolhe um e fica com ele."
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
  montarPaginas();
  document.addEventListener("DOMContentLoaded", montarPaginas);
  let _pgRaf = 0;
  new MutationObserver(() => { if(_pgRaf) return; _pgRaf = requestAnimationFrame(() => { _pgRaf = 0; montarPaginas(); }); }).observe(document.documentElement, { childList:true, subtree:true });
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
    const kids = [...host.children].filter(e => getComputedStyle(e).display !== "none");
    if(!kids.length) return;
    const ehTitulo = e => e.classList.contains("eyebrow") || e.classList.contains("section-label");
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
    const id = v ? v.id + "|" + Array.from(v.querySelectorAll(".subtab-pane.active, .subtab-pane:not(.hidden)")).map(x => x.dataset.pane).join(",") : "";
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
    { id:"equipa",  ico:"👥", nome:"Equipa",  segs:[{ n:"5 inicial", view:"taticas", modo:"onze" }, { n:"Táticas", view:"taticas", modo:"presets" }, { n:"Plantel", view:"plantel" }] },
    { id:"mercado", ico:"🔄", nome:"Mercado", segs:[{ n:"Propostas", view:"mercado", mt:"negociacoes" }, { n:"Livres", view:"mercado", mt:"livres" }, { n:"Contratos", view:"mercado", mt:"contratos" }, { n:"Empréstimos", view:"mercado", mt:"emprestimos" }, { n:"Lista", view:"mercado", mt:"lista" }] },
    { id:"clube",   ico:"🏛️", nome:"Clube",   segs:[{ n:"Finanças", view:"financas" }, { n:"Direção", view:"direcao" }, { n:"E-mail", view:"noticias" }, { n:"Histórico", view:"historico" }] },
    { id:"tabela",  ico:"🏆", nome:"Tabela",  segs:[{ n:"Classificação", view:"competicoes", tab:"tabStandings" }, { n:"Jogos", view:"competicoes", tab:"tabFixtures" }, { n:"Estatísticas", view:"competicoes", tab:"tabStats" }, { n:"Playoff", view:"competicoes", tab:"tabPlayoff" }, { n:"Calendário", view:"calendario" }] }
  ];
  const MAPA_TAB = { clube:"hoje", taticas:"equipa", plantel:"equipa", mercado:"mercado", financas:"clube", direcao:"clube", noticias:"clube", historico:"clube", staff:"clube", carreira:"clube", competicoes:"tabela", calendario:"tabela" };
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
    head.innerHTML = '<button type="button" id="hmMenu" aria-label="Menu">☰</button><button type="button" id="hmBack" class="hidden">←</button><b id="hmTitle"></b><span id="hmData"></span><button type="button" id="hmGo"></button>';
    const seg = document.createElement("div"); seg.id = "hmSeg";
    main.insertBefore(seg, main.firstChild); main.insertBefore(head, main.firstChild); main.insertBefore(rail, main.firstChild);
    $("hmMenu").addEventListener("click", () => { const t = $("cm3NavToggle"); if(t) t.click(); });
    $("hmBack").addEventListener("click", () => { const b = $("backViewBtn"); if(b) b.click(); });
    $("hmGo").addEventListener("click", () => { const b = $("continuarBtn"); if(b) b.click(); });
    const vh = q("#viewClube .panel-body");
    if(vh && !$("hmHoje")){ const h = document.createElement("div"); h.id = "hmHoje"; vh.insertBefore(h, vh.firstChild); }
    const vt = $("viewTaticas");
    if(vt && !$("hmPresets")){ const p = document.createElement("div"); p.id = "hmPresets"; vt.appendChild(p); }
  }
  function irTab(id){
    const t = TABS.find(x => x.id === id); if(!t) return;
    const i = Math.min(ultimaSeg[id] || 0, t.segs.length - 1);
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
      if(s.mt){ const b = q('#mercadoSubtabs [data-mtab-btn="' + s.mt + '"]'); if(b) b.click(); }
      if(s.tab){ const b = q('#viewCompeticoes .tabs [data-tab="' + s.tab + '"]'); if(b) b.click(); }
      if(s.view === "taticas") aplicarModoTat();
      sync();
    }, 40);
    sync();
  }
  function segAtivo(t, v){
    if(t.id === "equipa") return v === "plantel" ? 2 : (tatModo === "presets" || tatModo === "fino" ? 1 : 0);
    if(t.id === "mercado") { const k = t.segs.findIndex(s => s.mt === mercadoSeg); return k < 0 ? 0 : k; }
    if(t.id === "tabela") { if(v === "calendario") return 4; const k = t.segs.findIndex(s => s.tab === compTab); return k < 0 ? 0 : k; }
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
  }

  // ---- Ecrã "Hoje" ----
  function irParaTexto(t){
    if(/e-mail/i.test(t)) return ["clube", 2];
    if(/proposta|empr[ée]stimo/i.test(t)) return ["mercado", 0];
    return ["equipa", 2];
  }
  function renderHoje(){
    const box = $("hmHoje"), dash = $("resumoDash"); if(!box || !dash) return;
    const vs = q(".rs2-vs", dash);
    const poster = vs ? vs.outerHTML : '<div class="rs2-vazio">' + esc((q(".rs2-vazio", dash) || {}).textContent || "Sem jogos agendados.") + '</div>';
    const comp = q(".rs-comp", dash);
    const chips = [];
    if(comp){
      const nome = (q(".rs-comp-h b", comp) || {}).textContent || "", fase = (q(".rs-comp-fase", comp) || {}).textContent || "", lugar = (q(".rs-comp-lugar", comp) || {}).textContent || "";
      chips.push('<div class="hm-chip"><span>' + esc(nome.replace(/^Campeonato\s+/, "")) + '</span><b>' + esc((lugar || fase).replace(/\s+lugar/, "").replace(/\s*·\s*/, " · ")) + '</b></div>');
    }
    const saldo = (q(".rs2-saldo", dash) || {}).textContent || "";
    if(saldo) chips.push('<div class="hm-chip"><span>Saldo</span><b>' + esc(saldo.replace(/saldo$/, "")) + '</b></div>');
    const cond = /Condição do plantel\s*([\d]+%)/.exec((q(".rs2-strip", dash) || {}).textContent || "");
    if(cond) chips.push('<div class="hm-chip"><span>Condição</span><b>' + cond[1] + '</b></div>');
    const linhas = [];
    const nMail = parseInt((q(".rs2-badge-n", dash) || {}).textContent, 10) || 0;
    if(nMail){ const pre = (q(".rs2-mail-t small", dash) || {}).textContent || ""; linhas.push(['✉️', nMail + (nMail > 1 ? " e-mails por ler" : " e-mail por ler"), pre, "e-mail"]); }
    qa(".rs2-alerts span", dash).forEach(sp => linhas.push(['⚠️', sp.textContent.trim(), "", sp.textContent]));
    linhas.push(['👥', '5 inicial e táticas', 'Escolher os 5 iniciais e a mentalidade', "onze"]);
    const fim = $("defesoEndBtn"), fimTxt = fim && !fim.classList.contains("hidden") ? fim.textContent.trim() : "";
    box.innerHTML = '<div class="hm-h-left"><div class="hm-h-poster">' + poster + '</div><div class="hm-h-chips">' + chips.join("") + '</div></div>'
      + '<div class="hm-h-right"><button type="button" class="hm-h-go" id="hmGoBig"></button>' + (fimTxt ? '<button type="button" class="hm-h-fim" id="hmFimBig">' + esc(fimTxt) + '</button>' : '')
      + '<div class="hm-h-tit">Precisa de ti</div><div class="hm-h-list">' + linhas.map((l, i) => '<button type="button" class="hm-h-row" data-i="' + i + '"><i>' + l[0] + '</i><span><b>' + esc(l[1]) + '</b>' + (l[2] ? '<small>' + esc(l[2]) + '</small>' : '') + '</span><em>›</em></button>').join("") + '</div></div>';
    $("hmGoBig").addEventListener("click", () => { const b = $("continuarBtn"); if(b) b.click(); });
    const fb = $("hmFimBig"); if(fb) fb.addEventListener("click", () => { const b = $("defesoEndBtn"); if(b) b.click(); });
    qa(".hm-h-row", box).forEach(b => b.addEventListener("click", () => {
      const l = linhas[+b.dataset.i];
      if(l[3] === "onze") return ativarSeg(TABS[1], 0);
      const d = irParaTexto(l[3]); ativarSeg(TABS.find(t => t.id === d[0]), d[1]);
    }));
    sync(true);
  }

  // ---- Sincronização: cabeçalho, barra, tira de opções ----
  function sync(soBotao){
    const cont = $("continuarBtn"), v = vistaAtiva();
    const txt = cont ? cont.textContent.trim() : "▶ Continuar";
    [$("hmGo"), $("hmGoBig")].forEach(b => { if(b){ b.textContent = txt; b.disabled = !!(cont && cont.disabled); } });
    if(soBotao === true) return;
    if(MAPA_TAB[v]) ultimaTab = MAPA_TAB[v];
    if(v === "taticas" && vistaAnt !== "taticas" && tatModo === "fino") tatModo = "onze";
    if(v === "taticas" && vistaAnt !== "taticas") aplicarModoTat();
    vistaAnt = v;
    const t = TABS.find(x => x.id === ultimaTab) || TABS[0];
    qa("#hmRail button").forEach(b => b.classList.toggle("on", b.dataset.tab === t.id));
    const i = segAtivo(t, v);
    const seg = $("hmSeg"); if(!seg) return;
    const chave = t.id + ":" + i + ":" + tatModo;
    if(seg.dataset.t !== t.id){
      seg.dataset.t = t.id; seg.innerHTML = "";
      if(t.segs.length > 1){
        t.segs.forEach((s, k) => { const b = document.createElement("button"); b.type = "button"; b.textContent = s.n; b.addEventListener("click", () => ativarSeg(t, k)); seg.appendChild(b); });
        const x = document.createElement("span"); x.id = "hmSegX"; seg.appendChild(x);
      }
    }
    qa("#hmSeg > button").forEach((b, k) => b.classList.toggle("on", k === i));
    const x = $("hmSegX");
    if(x){
      let h = "";
      if(t.id === "equipa" && i === 0) h = '<button type="button" id="hmAuto">⚡ Melhor 5</button>';
      if(t.id === "equipa" && tatModo === "fino") h = '<button type="button" id="hmPre">‹ Predefinições</button>';
      if(x.dataset.h !== h){
        x.dataset.h = h; x.innerHTML = h;
        const a = $("hmAuto"); if(a) a.addEventListener("click", () => { const b = $("tpAuto"); if(b) b.click(); });
        const p = $("hmPre"); if(p) p.addEventListener("click", () => { tatModo = "presets"; aplicarModoTat(); sync(); });
      }
    }
    const tit = $("hmTitle");
    if(tit) tit.textContent = MAPA_TAB[v] ? (t.segs.length > 1 ? t.nome + " · " + t.segs[i].n : t.nome) : ((q("#cm3ContextTitle") || {}).textContent || t.nome);
    const dt = $("hmData"); if(dt) dt.textContent = dataCurta((q("#hubDateVal") || {}).textContent);
    const bk = $("backViewBtn"), hb = $("hmBack");
    if(hb) hb.classList.toggle("hidden", !bk || bk.classList.contains("hidden") || (!!MAPA_TAB[v] && !(v === "ficha" || v === "jogador")));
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
  const EXCLUI = "table,button,a,label,select,option,input,textarea,.modal-overlay,.overlay,#viewNoticias .email-reading,#viewNoticias .email-reading *,.hm-p-card,.hm-h-row,.tp-row,.ps-opt";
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
})();
