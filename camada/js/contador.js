// Contador de utilizadores (GoatCounter: sem cookies, sem dados pessoais, sem rastreio entre sites).
// Regista (1) cada abertura da página (visitantes únicos por dia no painel) e (2) o evento "aparelho-novo",
// enviado UMA vez por aparelho/browser, que dá o total de pessoas diferentes que já usaram. Se falhar
// (offline, bloqueador de anúncios), o jogo não é afetado.
(function(){
  var CODIGO = "__CODIGO__";
  if(!CODIGO || CODIGO.indexOf("__")===0) return;
  window.goatcounter = { no_onload: false, allow_local: false };
  var s = document.createElement("script");
  s.async = true;
  s.dataset.goatcounter = "https://" + CODIGO + ".goatcounter.com/count";
  s.src = "https://gc.zgo.at/count.js";
  s.onload = function(){
    try{
      if(localStorage.getItem("hm2027_contado")) return;
      var tentar = function(n){
        if(window.goatcounter && window.goatcounter.count){
          window.goatcounter.count({ path: "aparelho-novo", title: "Aparelho novo", event: true });
          localStorage.setItem("hm2027_contado", "1");
        } else if(n < 10){ setTimeout(function(){ tentar(n+1); }, 500); }
      };
      tentar(0);
    }catch(e){}
  };
  document.head.appendChild(s);
})();
