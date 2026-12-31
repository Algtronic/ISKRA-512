//==== ЗАВОДСКАЯ СЕТЬ · СТОРОНА ЦЕХА: УЧЁТ РАБОЧЕГО (вход, живая смена, сдача итогов) ====
// Заводная часть сети в цеху: меню «Заводская сеть» (вход по позывному/паролю, доска
// почёта завода), живая смена в базе (только метрики, раз в ~15 с), сдача итогов
// закрытой смены. Особый отдел (допросы, учебный куратор) — ОТДЕЛЬНЫЕ файлы
// (js/kgb.js, js/net-gb.js, js/captcha.js, js/curator-link.js): завод их не знает.
// Если файлы ГБ подключены, свой блок в это меню они достроят сами: listenят
// событие 'netmenu:rendered' на #netMenu (рассылается ниже после каждой перерисовки).
// Нет конфига (NET_CONFIG.url пуст) → «ЛОКАЛЬНЫЙ РЕЖИМ», всё работает без сети.
'use strict';
(function(){
  const hasNet=()=>typeof NET!=='undefined'&&NET.available;

  /* ---- меню «Заводская сеть» ---- */
  function renderMenu(){
    const m=$('netMenu');if(!m)return;
    const net=hasNet(),me=net?NET.me():{ok:false};
    /* адрес базы — в строке статуса: чтобы мгновенно сверить, ТУ ЛИ базу
       открыл браузер и в КАКОЙ проект смотришь в Supabase (два проекта —
       классическая причина «в базе ничего не меняется») */
    const host=net?(NET_CONFIG.url||'').replace(/^https?:\/\//,''):'';
    let h='<div class="net-status '+(net?'net-on':'net-off')+'">'+
      (net?'СЕТЬ ПРЯМАЯ · '+esc(host):'ЛОКАЛЬНЫЙ РЕЖИМ · сеть не настроена (js/net-config.js)')+'</div>';
    if(me.ok)h+='<div class="net-row">В сети как: <b>'+esc(me.data.nick)+'</b> · соцрейтинг ★'+
      (typeof me.data.rating==='number'?me.data.rating:'—')+
      (typeof me.data.programs==='number'?' · кусков в ГосФАП: '+me.data.programs:'')+
      ' <button data-a="logout">выйти</button></div>';
    else h+='<div class="net-row"><input id="netNick" placeholder="позывной" maxlength="16">'+
      '<input id="netPass" type="password" placeholder="пароль" maxlength="64">'+
      '<div class="net-btns"><button data-a="login">Войти</button><button data-a="register">Встать на учёт</button></div>'+
      '<div class="net-note">PBKDF2 ×100000, пароль в базу не уходит. Не помнишь пароль — дело утеряно: отдел кадров не воскрешает.</div></div>';
    h+='<div class="net-row net-links"><a href="leaders.html" target="_blank">Доска почёта завода →</a></div>';
    h+='<div class="net-row net-note">Кусок ГосФАП при живом входе сдаётся в базу сразу; байты и очки смены, награды, литература — закрытием смены. Код и очки цеха базу не покидают.</div>';
    m.innerHTML=h;
    const lg=m.querySelector('[data-a="logout"]');
    if(lg)lg.onclick=()=>{NET.logout();renderMenu()};
    const li=m.querySelector('[data-a="login"]'),ri=m.querySelector('[data-a="register"]');
    const nick=()=>m.querySelector('#netNick').value.trim(),pass=()=>m.querySelector('#netPass').value;
    if(li)li.onclick=()=>{NET.login(nick(),pass()).then(r=>{msg(r,'Вход принят');renderMenu()})};
    if(ri)ri.onclick=()=>{NET.register(nick(),pass()).then(r=>{msg(r,'Трудящийся встал на учёт');renderMenu()})};
    function msg(r,okT){showMsg(r.ok?'ЗАВОДСКАЯ СЕТЬ · '+okT:'ЗАВОДСКАЯ СЕТЬ · ОТКАЗ',
      r.ok?'Товарищ '+esc((r.data&&r.data.nick)||'')+' в сети':esc(r.error||(r.offline?'нет сети':'ошибка')),
      r.ok?'База видит только метрики твоего труда.':'Проверь конфиг js/net-config.js или работай локально.',r.ok?'':'brak')}
    /* Особый отдел (если его файлы подключены) перестроит свой блок сам: */
    try{m.dispatchEvent(new CustomEvent('netmenu:rendered'))}catch(e){}
  }

  /* ---- хуки смен: живая смена в сети + сдача итогов (только метрики) ---- */
  const _startShift=startShift,_closeShift=closeShift;
  let beatTimer=null;
  startShift=function(){
    _startShift();
    if(!hasNet())return;
    NET.sessionStart().then(r=>{if(!r.ok&&r.error)setTicker('ВС-1: '+r.error)});
    clearInterval(beatTimer);
    beatTimer=setInterval(()=>{ // живые метрики раз в ~15 с: надзор видит смену, код не покидает цех
      if(!SH.active||!hasNet()){clearInterval(beatTimer);beatTimer=null;return}
      const s=shiftStatus();
      NET.sessionUpdate({p_metrics:{normPct:+s.pct.toFixed(4),bytes:s.bytesDone,
        clicks:SH.clicks,bits:SH.bits,peak:+SH.peak.toFixed(2),checked:SH.checked}})},15000)};
  closeShift=function(){
    _closeShift();
    clearInterval(beatTimer);beatTimer=null;
    if(!hasNet())return;
    const last=shiftsLog[shiftsLog.length-1];
    if(!last)return;
    const lit=[...owned].filter(id=>{const it=SHOP.find(x=>x.id===id);return it&&(it.vol||it.link)}).length;
    NET.submitShift({p_metrics:{normPct:last.normPct,bytes:last.bytes,clicks:last.clicks,
        bits:last.bits,peak:last.peakBps,checked:last.checked},
      /* куски уже сданы приёмкой (kgb_fap) — счёт программ закрытием отменён,
         иначе кусок одной смены считался бы дважды */
      p_score:last.score,p_bytes:last.bytes,p_programs:0,
      p_awards:medalNames().length,p_literature:lit})
      .then(r=>{
        if(r.ok){setTicker('ВС-1: смена сдана в базу — доска почёта завода обновлена');renderMenu()}
        else{ /* отказ молчаливым не остаётся: окно в лицо, строка в бегущую, причина в журнал */
          console.error('ВС-1: сдача смены не прошла:',r);
          setTicker('ВС-1: СМЕНА НЕ СДАНА — '+(r.error||(r.offline?'сеть не настроена':'причина в журнале (F12)')));
          showMsg('ВС-1 · СМЕНА НЕ СДАНА', esc(r.error||'сеть не настроена'),
            'Баллы остались в личном деле, но до базы не доехали — доска почёта не обновлена. '+
            'Адрес базы — в меню «Заводская сеть»; подробности — в журнале консоли (F12).','brak')}})};

  /* ---- приёмка куска ГосФАП при живом входе: картотека обновляется СРАЗУ ----
     Раньше сеть узнавала о куске только закрытием смены (и то +1 за смену, а
     не за кусок): вошедший сдавал программу — а в сетевой статистике позывного
     её не было, кусок жил лишь в локальном личном деле. Теперь каждый принятый
     кусок уходит на сервер немедленно: в смене — только счётчик (очки куска —
     товар смены, их сдаёт закрытие), вне смены — и пионерские очки, которые
     прежде до базы не добирались вовсе. Повторную приёмку фонд не принимает:
     пинга на неё нет (кроме очков вне смены — их партия обязана учесть). */
  const _pushFap=pushFap;
  pushFap=function(bytes,pts){
    const added=_pushFap(bytes);          // false: кусок уже числится в фонде
    if(added&&hasNet()&&NET.me().ok)
      NET.fapSubmit(1,pts||0).then(r=>{
        if(r.ok){setTicker('ВС-1: кусок принят в ГосФАП — картотека завода обновлена');renderMenu()}
        else if(r.error)setTicker('ВС-1: '+r.error)});
    else if(!added&&pts>0&&hasNet()&&NET.me().ok)
      NET.fapSubmit(0,pts).then(r=>{      // повтор куска вне смены: очки — в картотеку, счётчик — нет
        if(r.ok){setTicker('ВС-1: пионерские очки учтены в картотеке');renderMenu()}
        else if(r.error)setTicker('ВС-1: '+r.error)});
    return added};

  /* ---- запуск ---- */
  function init(){if($('netMenu'))renderMenu()}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();

  /* ---- отладочные хуки ---- */
  window.ISKRA_NETUI={rerenderMenu:renderMenu,online:hasNet};
})();
