//==== ОСОБЫЙ ОТДЕЛ ГБ · СТОРОНА ЦЕХА: ДОПРОСЫ, УЧЕБНЫЙ КУРАТОР, РАССТРЕЛ ====
// Файл ОСОБОГО ОТДЕЛА: завод его не вызывает и работает без него (см. index.html —
// подключение раскомментировано только вместе с ГБ). Загружается ПОСЛЕДНИМ
// (после kgb.js/net-gb.js/captcha.js): обслуживает допросы куратора в цеху.
// Свой блок в меню «Заводская сеть» достраивает САМ: слушает событие
// 'netmenu:rendered' на #netMenu (его рассылает js/net-ui.js при каждой
// перерисовке меню) — заводная часть про ГБ ничего не знает.
// Два режима:
//  • СЕТЬ (NET_CONFIG задан): допросы приходят сервером (kgb_poll), снятия/расстрел
//    считает сервер (клиенту не верим), рейтинг синхронизируется с базой.
//  • УЧЕБНЫЙ КУРАТОР МИР-9001 (работает без сети, ВНЕ СМЕН ТОЖЕ — ГБ не спит):
//    злой режим — допрос каждые ~5 с, окно рапорта 10 с, снятие ★25, проверка до 5-го ранга.
//    Расстрел ХОЛОСТОЙ: срывы амнистирует с шумом, личное дело не трогает («он не убьёт»).
//    Настоящий расстрел — только в сети, и его ставит сервер.
// Обхода допроса нет: РАПОРТ (через проверку) или молчание (срыв). Проверку куратор
// ГОТОВИТ: каждые лишние 10 с ожидания — ранг выше (до авторитета звания); у максимума,
// при дальнейшем бездействии, рассыпается в ноль — то надежда, то страх перед партией.
// Окно рапорта проверку НЕ останавливает.
// Производительность: один таймер-планировщик (700 мс), на скрытой вкладке спит (2 с),
// ползунок окна — transform:scaleX (композитор, без layout), PBKDF2 — в воркере (см. net.js).
'use strict';
const CUR=(()=>{
  const KEY='iskra512_kgb', DEMO_KEY='iskra512_demo_cur';
  const DEMO_RANK=8;        // Комиссар ГБ (для показа множителя снятия и потолка проверки)
  const DEMO_INTERVAL=5;    // допрос каждые ~5 с — поагрессивнее
  const DEMO_WINDOW=10;     // окно рапорта 10 с
  const DEMO_POWER=25;      // снятие ★25 за срыв
  let K={misses:0,lastResolved:null,log:[]};
  try{K=Object.assign(K,JSON.parse(localStorage.getItem(KEY)||'{}'))}catch(e){}
  const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify(K))}catch(e){}};
  const demoOn=()=>{try{return localStorage.getItem(DEMO_KEY)==='1'}catch(e){return false}};
  const now=()=>Date.now();

  let ov=null,curQ=null,nextAt=0;
  let prep=null; // «готовка проверки»: {until,rank,collapsed} — лишние 10 с ожидания = +1 ранг

  /* ---- показ допроса ---- */
  function showInterrogation(q){ // q={mode:'demo'|'net',id,qtext,windowS,captRank,curator,endsAt}
    if(ov)ov.remove();
    curQ=q;
    ov=document.createElement('div');ov.className='gehna-ov';
    ov.innerHTML='<div class="gehna-hdr">КОНТРОЛЬ ГБ · '+esc(q.curator||'МИР-9001 · учебный куратор')+'</div>'+
      '<div class="gehna-q">«'+esc(q.qtext)+'»</div>'+
      '<div class="gehna-bar"><div class="gehna-fill" id="gehnaFill"></div></div>'+
      '<div class="gehna-meta">Проверка благонадёжности: ранг <b class="gehna-rank">'+q.captRank+'</b>'+
      ' «'+esc(KGB.CAPTCHAS[q.captRank].nm)+'» · куратор готовил проверку ожиданием'+
      '<div class="gehna-hint">обхода нет: рапортуй через проверку или срывай смену молча</div></div>'+
      '<div class="gehna-btns"><button class="primary" id="gehnaRaport">ПОДАТЬ РАПОРТ</button></div>';
    document.body.appendChild(ov);
    ov.querySelector('#gehnaRaport').onclick=doRaport;
    beep(330)}
  function updBar(){if(!ov||!curQ)return;
    const left=Math.max(0,curQ.endsAt-now()),f=ov.querySelector('#gehnaFill');
    // scaleX вместо width: гоняется композитором, layout не дёргает (Edge, привет)
    if(f)f.style.transform='scaleX('+Math.max(0,left/(curQ.windowS*1000)).toFixed(4)+')'}

  /* ---- рапорт: через проверку; окно не останавливается ---- */
  let raporting=false;
  function doRaport(){
    if(!curQ||raporting)return;raporting=true;
    const q=curQ; // проверка отвечает в СВОЁ окно: пока решаем, окно тикает — допрос может истечь (miss() занулит curQ) или смениться сетевым
    KGBCAPTCHA.open(q.captRank).then(ok=>{
      raporting=false;
      if(!ok)return; // сдался: молчание продолжается, окно тикает
      if(curQ!==q){ // окно истекло (срыв уже учтён) или допрос сменился — приписывать рапорт чужому окну нельзя
        setTicker('МИР-9001: рапорт опоздал, товарищ — окно истекло, срыв смены уже учтён. Работай быстрее.');return}
      if(q.mode==='net'&&q.id)NET.raport({p_interrogation:q.id});
      K.lastResolved=now();persist(); // ожидание началось заново
      prep=null;
      nextAt=now()+DEMO_INTERVAL*1000; // регламент учебного куратора: следующий допрос через ~5 с
      curQ=null;if(ov){ov.remove();ov=null}
      achBeep();
      showMsg('РАПОРТ ПРИНЯТ ГБ','Проверку благонадёжности прошёл','Рапорт зачтён: серия куратора продолжается. Работай дальше, товарищ.','')})}

  /* ---- срыв: снятие по званию; расстрел по порогу ---- */
  function miss(){
    const q=curQ;curQ=null;if(ov){ov.remove();ov=null}
    nextAt=now()+DEMO_INTERVAL*1000; // после срыва — перерыв по регламенту учебного куратора
    K.lastResolved=now();persist();prep=null;
    if(q.mode==='net'&&q.id&&NET.available){NET.miss({p_interrogation:q.id})} // сервер сам снимет
    const pw=q.power!=null?q.power:KGB.strikePower(q.curRankIdx==null?DEMO_RANK:q.curRankIdx);
    if(q.mode==='demo'){rating=Math.max(0,rating-pw);renderRating();save()}
    K.misses++;K.log.push({t:new Date().toLocaleTimeString('ru-RU'),pw,q:q.qtext});
    if(K.log.length>40)K.log=K.log.slice(-40);
    persist();
    beep(196);
    showMsg('ГБ · СРЫВ НОРМЫ ЗАФИКСИРОВАН','Снято ★'+pw+' (снятие по званию куратора: ×'+KGB.rank(q.curRankIdx==null?DEMO_RANK:q.curRankIdx).x+')',
      '«'+q.qtext+'» — молчание приравнено к саботажу. Срывов: '+K.misses,'brak');
    checkExec(q)}

  function checkExec(q){
    const idx=q.curRankIdx==null?DEMO_RANK:q.curRankIdx;
    const th=KGB.execThreshold(idx);
    if(th===null||K.misses<th)return;
    if(q.mode!=='demo')return; // в сети расстрел ставит сервер (kgb_execute): придёт alive=false
    K.log.push({t:new Date().toLocaleTimeString('ru-RU'),exec:true,demo:true});
    // УЧЕБНЫЙ РАССТРЕЛ — холостой: МИР-9001 не убивает, но амнистирует с драмой
    showMsg('ГБ · УЧЕБНЫЙ РАССТРЕЛ (холостой)','Щёлк. Пустая обойма… пока что',
      'Срывов: '+K.misses+' при пороге '+th+'. Настоящий расстрел — в сети, и там личное дело '+
      'сжигают по-настоящему. Учебный расстрел срывы обнулил, рейтинг цел — работай дальше.','');
    beep(147);
    setTicker('МИР-9001: Учебный расстрел выполнен. Смывай кровь с совести и работай!');
    K.misses=0;persist()}

  /* ---- цикл ---- */
  function tick(){
    updBar();
    if(curQ&&now()>=curQ.endsAt){miss();return}
    if(demoOn()&&!curQ&&!raporting&&now()>=nextAt){ // ГБ не спит: допросы и вне смены
      const cap=KGB.captchaCap(DEMO_RANK);
      if(!prep){ // решает: бить сразу (проверка-ноль) или готовить подлянку ожиданием
        const r=Math.random();let extra;
        if(r<0.45)extra=0;                                    // 45% — мгновенный удар
        else if(r<0.75)extra=(10+Math.floor(Math.random()*11))*1000;      // 30% — 10-20 с: ранг 1-2
        else if(r<0.92)extra=(20+Math.floor(Math.random()*31))*1000;      // 17% — 20-50 с: ранг 2-5
        else extra=(cap+1)*10*1000+5000;                       // 8% — ждёт до рассыпания: ноль
        prep={until:now()+extra,rank:0,collapsed:false};
        if(extra>=10000)setTicker('МИР-9001: готовлю проверку, товарищ. Каждые лишние 10 с ожидания — ранг выше!')}
      const waited=Math.max(0,now()-nextAt); // лишние секунды ожидания куратора
      prep.rank=KGB.captchaRank(waited,DEMO_RANK);
      if(!prep.collapsed&&waited>=(cap+1)*10000){ // потолок: проверка рассыпалась в ноль — надежда!
        prep.collapsed=true;prep.rank=0;prep.until=now()+4000;
        setTicker('МИР-9001: проверка рассыпалась в ноль! Лови момент… пока я добрый.')}
      if(now()>=prep.until){ // удар: проверка готова
        showInterrogation({mode:'demo',qtext:pick(KGB.QUESTIONS),windowS:DEMO_WINDOW,
          captRank:prep.rank,curRankIdx:DEMO_RANK,power:DEMO_POWER,endsAt:now()+DEMO_WINDOW*1000});
        prep=null}}
  }
  /* ---- сеть: опрос допросов и состояния ---- */
  function netTick(){
    /* вырезан js/net-gb.js (завод без ГБ) → сетевых допросов нет: NET.poll не существует,
       опрос состояния пропускаем целиком — учебный куратор работает, планер не умирает */
    if(!NET.available||typeof NET.poll!=='function')return;
    NET.poll().then(r=>{
      if(!r.ok){if(r.error&&/ТОКЕН/.test(r.error)){sessionExpired()}return}
      const d=r.data;
      if(d.alive===false){ // расстрелян сервером
        try{localStorage.removeItem('iskra512_v2')}catch(e){}
        try{localStorage.removeItem(KEY)}catch(e){}
        showMsg('ГБ · РАССТРЕЛ ПО БАЗЕ ДАННЫХ','Личное дело сожжено','Куратор достал тебя даже в сети.','');
        setTimeout(()=>location.reload(),2600);return}
      if(typeof d.rating==='number'&&d.session){rating=d.rating;renderRating()} // сервер — источник истины в смене
      if(d.interrogation&&(!curQ||curQ.mode!=='net'||curQ.id!==d.interrogation.id)){
        const it=d.interrogation;
        showInterrogation({mode:'net',id:it.id,qtext:it.qtext,windowS:it.windowS,captRank:it.captchaRank,
          curator:(d.session&&d.session.curator)||'куратор ГБ',endsAt:now()+Math.max(2,it.windowS)*1000,
          curRankIdx:null,power:null})}})}
  function sessionExpired(){showMsg('ЗАВОДСКАЯ СЕТЬ','Токен протух: войди заново','7 дней срока — как семилетка, только быстрее.','brak')}

  /* ---- хуки смен: расписание учебного куратора (сеть и сдача итогов — в js/net-ui.js) ---- */
  const _startShift=startShift,_closeShift=closeShift;
  startShift=function(){
    _startShift();
    nextAt=now()+9000; // первый допрос учебного куратора — через 9 с после начала смены
    K.lastResolved=now();persist();prep=null};
  closeShift=function(){
    _closeShift();
    if(curQ){curQ=null;if(ov){ov.remove();ov=null}} // смена закрыта — допросы прекращены
    K.lastResolved=now();persist();prep=null};

  /* ---- блок ОСОБОГО ОТДЕЛА в меню «Заводская сеть» (достраивается сам поверх заводской части) ---- */
  function renderGbBlock(){
    const m=$('netMenu');if(!m)return;
    let g=m.querySelector('#gbBlock');
    if(g)g.remove();
    const on=demoOn();
    g=document.createElement('div');g.id='gbBlock';
    g.innerHTML='<div class="net-row"><button data-a="demo" class="'+(on?'on':'')+'">'+(on?'✓ ':'')+'Учебный куратор МИР-9001'+(on?' · ВКЛЮЧЁН':'')+'</button>'+
      '<div class="net-note">Злой режим БЕЗ сети и ВНЕ смен: МИР-9001 допрашивает каждые ~5 с, '+
      'окно рапорта 10 с, снятие ★25. Проверку ГОТОВИТ: иногда бьёт сразу (ранг 0), иногда ждёт — '+
      'каждые лишние 10 с ожидания ранг выше, до 5-го. '+
      'Расстрел холостой: срывы обнулит, дело не тронет. Обхода нет — рапортуй или молчи.</div></div>';
    m.appendChild(g);
    g.querySelector('[data-a="demo"]').onclick=()=>{try{localStorage.setItem(DEMO_KEY,on?'0':'1')}catch(e){}
      if(!on){ // заступил: первый допрос через 5 секунд, хоть на улице, хоть в смене
        nextAt=now()+5000;K.lastResolved=now();persist();prep=null;
        showMsg('УЧЕБНЫЙ КУРАТОР ЗАСТУПИЛ','МИР-9001 надел фуражку Комиссара ГБ',
          'Первый допрос — через 5 секунд. Дальше каждые ~5 с, даже вне смены. Окно рапорта 10 с, '+
          'снятие ★25. Проверку готовит ожиданием: у потолка она рассыпается в ноль. Расстрел холостой.','')}
      else showMsg('УЧЕБНЫЙ КУРАТОР ОТЗВАН','МИР-9001 сдал фуражку в каптёрку','Пока тишина. Но партия помнит, кто молчал.','');
      setTicker(on?'МИР-9001: Учебный куратор отозван в министерство.':'МИР-9001: Я теперь и учебный куратор, товарищ. Работайте — проверять буду!');
      renderGbBlock()}}

  /* ---- инициализация: ОДИН таймер вместо двух; вкладка скрыта — спим глубоко ---- */
  function init(){
    if(!$('netMenu'))return;
    renderGbBlock();
    /* заводная часть меню (js/net-ui.js) перерисовывает содержимое целиком —
       блок особого отдела восстанавливаем сами, по событию; работает и без net-ui.js */
    $('netMenu').addEventListener('netmenu:rendered',renderGbBlock);
    let beat=0;
    const loop=()=>{
      if(!document.hidden){
        beat++;
        tick();
        if(NET.available&&beat%4===0)netTick() // ~каждые 2.8 с, только когда сеть настроена
      }
      setTimeout(loop,document.hidden?2000:700)};
    setTimeout(loop,700);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();

  /* ---- тестовые/отладочные хуки особого отдела (заводные — в js/net-ui.js) ---- */
  window.ISKRA_GBUI={state:()=>K,demoOn,
    forceInterrogate:()=>{if(!curQ)showInterrogation({mode:'demo',qtext:pick(KGB.QUESTIONS),
      windowS:DEMO_WINDOW,captRank:KGB.captchaRank(Math.max(0,now()-nextAt),DEMO_RANK),
      curRankIdx:DEMO_RANK,power:DEMO_POWER,endsAt:now()+DEMO_WINDOW*1000})},
    forceMiss:()=>{if(curQ)curQ.endsAt=now()-1},reset:()=>{K={misses:0,lastResolved:null,log:[]};persist()},
    interrogating:()=>!!curQ,rerenderMenu:renderGbBlock};
  return{state:()=>K,demoOn};
})();
