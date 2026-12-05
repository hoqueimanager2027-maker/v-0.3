#!/usr/bin/env python3
"""
Gera a versão móbile (página web) do Hóquei Manager 2027 a partir do jogo original.
O jogo original NÃO é alterado: copia-se só o que corre no browser e juntam-se a camada móbile e
pequenas inserções no index.html da CÓPIA.

Uso:  python3 make_mobile.py <jogo.zip | pasta do jogo> <pasta de saída>
"""
import glob, os, shutil, sys, zipfile, tempfile, re

AQUI = os.path.dirname(os.path.abspath(__file__))

def erro(msg):
    print("::error::" + msg); sys.exit(1)

def localizar(origem):
    if os.path.isfile(origem) and origem.lower().endswith(".zip"):
        tmp = tempfile.mkdtemp(prefix="hm2027_")
        zipfile.ZipFile(origem).extractall(tmp)
        origem = tmp
    achados = sorted(glob.glob(os.path.join(origem, "**", "index.html"), recursive=True), key=len)
    if not achados: erro("Não encontrei o index.html do jogo em " + origem)
    return os.path.dirname(achados[0])

def substituir_uma_vez(txt, antigo, novo, descricao):
    if txt.count(antigo) != 1:
        erro("index.html do jogo mudou: não encontrei (ou encontrei mais de uma vez) " + descricao + ".")
    return txt.replace(antigo, novo, 1)

CABECA = """<!-- Versão móbile (página web, sem instalação). No iPhone: Partilhar → "Adicionar ao ecrã principal" cria só um atalho. -->
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="img/icon-180.png">
<meta name="theme-color" content="#0e1634">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="HM Mobile">
<meta name="format-detection" content="telephone=no">
<script>document.documentElement.classList.add("is-mobile");</script>
"""
CORPO = """<body class="modern-theme">
<div id="hmCarregar"><img src="img/logo.png" alt=""><span>A carregar o jogo…</span></div>
<script>window.addEventListener("load",function(){var c=document.getElementById("hmCarregar");if(c){c.classList.add("fora");setTimeout(function(){c.remove()},500);}});</script>
<div id="hmRodar" aria-hidden="true"><div class="hm-rodar-in"><div class="hm-rodar-ico">📱</div><b>Roda o telemóvel</b><span>O Hóquei Manager Mobile joga-se na horizontal.</span></div></div>
"""

# 0.4.22: contar na carreira do treinador TODOS os jogos oficiais do utilizador (taças, supertaças, Europa, playoffs...),
# não só os do campeonato (o jogo original só conta os que passam pelas classificações). Os de preparação não contam.
# Única alteração ao app.js da cópia móbile; o jogo original (desktop) não muda. Se o trecho não encaixar, o script falha.
APP_ANTIGO = "    const r = finalizeMatchBookkeepingCore(ctx);\n"
APP_NOVO = """    // [Hóquei Manager Mobile] conta o jogo no mandato do treinador se o jogo original ainda não o contou (taças, Europa, playoffs...); amigáveis ficam de fora
    let _hmC = null;
    try { if(!state.pendingAmigavel && ctx && ctx.score && (ctx.homeId === state.userTeamId || ctx.awayId === state.userTeamId)){ const g = ensureManagerCareer(); if(!g.mandatoAtual) g.mandatoAtual = defaultTreinadorMandato(g.epocaInicioClube, g.dataInicioClube); _hmC = { g:g, m:g.mandatoAtual, n:g.mandatoAtual.jogos }; } } catch(e){ _hmC = null; }
    const r = finalizeMatchBookkeepingCore(ctx);
    try { if(_hmC && _hmC.g.mandatoAtual === _hmC.m && _hmC.m.jogos === _hmC.n){
      const casa = ctx.homeId === state.userTeamId, a = casa ? ctx.score.home : ctx.score.away, b = casa ? ctx.score.away : ctx.score.home;
      const res = a > b ? "V" : a < b ? "D" : (ctx.soWinner ? (ctx.soWinner === (casa ? "home" : "away") ? "V" : "D") : "E");
      _hmC.m.jogos++; if(res === "V") _hmC.m.vitorias++; else if(res === "E") _hmC.m.empates++; else _hmC.m.derrotas++;
    } } catch(e){ console.warn("[HM Mobile] mandato", e); }
"""

def main():
    if len(sys.argv) != 3: erro("Uso: make_mobile.py <jogo.zip | pasta> <saida>")
    proj = localizar(sys.argv[1]); saida = sys.argv[2]
    shutil.rmtree(saida, ignore_errors=True); os.makedirs(saida)
    for rel in ["index.html", "css", "fonts", "img", os.path.join("database", "database.js"), os.path.join("js", "app.js")]:
        o = os.path.join(proj, rel)
        if not os.path.exists(o): erro("Falta no jogo: " + rel)
        d = os.path.join(saida, rel); os.makedirs(os.path.dirname(d), exist_ok=True)
        shutil.copytree(o, d) if os.path.isdir(o) else shutil.copy2(o, d)
    pa = os.path.join(saida, "js", "app.js"); ta = open(pa, encoding="utf-8").read()
    if ta.count(APP_ANTIGO) != 1: erro("app.js do jogo mudou: não encontrei (ou encontrei mais de uma vez) finalizeMatchBookkeeping.")
    open(pa, "w", encoding="utf-8").write(ta.replace(APP_ANTIGO, APP_NOVO, 1))
    # camada móbile
    for rel in ["css/mobile.css", "js/mobile.js", "manifest.webmanifest", "img/icon-180.png", "img/icon-192.png", "img/icon-512.png"]:
        d = os.path.join(saida, rel); os.makedirs(os.path.dirname(d), exist_ok=True)
        shutil.copy2(os.path.join(AQUI, rel), d)
    # index.html da cópia
    p = os.path.join(saida, "index.html"); t = open(p, encoding="utf-8").read()
    t = substituir_uma_vez(t, '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
                           '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n' + CABECA, "o <meta viewport>")
    t = substituir_uma_vez(t, '<link rel="stylesheet" href="css/modern-theme.css">',
                           '<link rel="stylesheet" href="css/modern-theme.css">\n<link rel="stylesheet" href="css/mobile.css">', "o link para modern-theme.css")
    t = substituir_uma_vez(t, '<body class="modern-theme">', CORPO, "o <body>")
    t = substituir_uma_vez(t, '<script src="js/app.js"></script>', '<script src="js/app.js"></script>\n<script src="js/mobile.js"></script>', "o script js/app.js")
    # contador opcional (GoatCounter): só se camada/contador.txt tiver um código
    codigo = ""
    try:
        for linha in open(os.path.join(AQUI, "contador.txt"), encoding="utf-8"):
            linha = linha.strip()
            if linha and not linha.startswith("#"): codigo = linha; break
    except OSError: pass
    codigo = codigo.lower().replace("https://", "").replace(".goatcounter.com", "").strip("/ ")
    if codigo:
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,40}", codigo): erro("camada/contador.txt: código GoatCounter inválido: " + codigo)
        js = open(os.path.join(AQUI, "js", "contador.js"), encoding="utf-8").read().replace("__CODIGO__", codigo)
        open(os.path.join(saida, "js", "contador.js"), "w", encoding="utf-8").write(js)
        t = t.replace('<script src="js/mobile.js"></script>', '<script src="js/mobile.js"></script>\n<script src="js/contador.js"></script>', 1)
    # nome da versão móbile (só na cópia; o jogo original mantém o nome)
    t = substituir_uma_vez(t, "<title>Hóquei Manager 2027 · Campeonato Placard</title>", "<title>Hóquei Manager Mobile · Campeonato Placard</title>", "o <title>")
    t = substituir_uma_vez(t, "<b>O Hóquei Manager 2027 é um projeto amador", "<b>O Hóquei Manager Mobile é um projeto amador", "o texto do aviso legal")
    t = substituir_uma_vez(t, '<div class="cm3-sidebar-brand">HÓQUEI<br><strong>MANAGER 2027</strong></div>', '<div class="cm3-sidebar-brand">HÓQUEI<br><strong>MANAGER MOBILE</strong></div>', "a marca da gaveta")
    if t.count('alt="Hóquei Manager 2027"') < 1: erro("index.html do jogo mudou: não encontrei os alt do logótipo.")
    t = t.replace('alt="Hóquei Manager 2027"', 'alt="Hóquei Manager Mobile"')
    # versão própria da versão móbile (independente da versão do jogo desktop)
    mv = open(os.path.join(AQUI, "VERSAO.txt"), encoding="utf-8").read().strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", mv): erro("camada/VERSAO.txt inválido: " + mv)
    gv = re.search(r"Versão (\d+\.\d+\.\d+)", t)
    if not gv: erro("index.html do jogo mudou: não encontrei a versão do jogo.")
    gv = gv.group(1)
    t = t.replace("Versão " + gv, "Versão " + mv).replace("v" + gv + "<br>", "v" + mv + "<br>")
    t = t.replace("<title>", '<meta name="hm-mobile-versao" content="%s">\n<meta name="hm-jogo-base" content="%s">\n<title>' % (mv, gv), 1)
    open(os.path.join(saida, "versao.txt"), "w").write("Hóquei Manager Mobile %s (jogo base %s)\n" % (mv, gv))
    open(p, "w", encoding="utf-8").write(t)
    open(os.path.join(saida, ".nojekyll"), "w").close()
    print("Versão móbile %s pronta em %s (jogo base %s, a partir de %s)%s" % (mv, saida, gv, proj, " · contador: " + codigo if codigo else " · contador desligado"))

main()
