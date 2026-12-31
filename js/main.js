//==== ГЛАВНЫЙ ФАЙЛ: склейка цеха · удары по станку · отрисовка · меню · сохранение · API ====
// Загружается ПОСЛЕДНИМ (см. index.html): предоставляет esc/pick/$, состояние станка
// (bitStream + журнал очков bitPts), оповещения, бегущая строка, отрисовка и window.ISKRA.
// Взаимодействие: shifts.js (смены/закалка/баллы), shop.js (витрина/медали),
// mir-9001.js (помощник), audio.js (гимн/звук станка), asm-core.js (декодер/эмулятор).
'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const pick=a=>a[Math.floor(Math.random()*a.length)];

/* ---- состояние станка ---- */
let bitStream=[],bitPts=[];      // bitPts[i]=1 → у бита есть непринятое очко (стирание его снимает)
let ownMask=[];                  // ownMask[i]=1 → бит накапан собственноручно (очки программы только за свои)
let clicks=0,ones=0,zeros=0,dels=0,clickTimes=[],lastClickTs=0;
let rating=0,fap=[],owned=new Set();
let emu=new Emu(),emuDirty=true;
let toastQ=[],toastBusy=false;

const FAP_NAMES=['ЗАРЯ','ПОБЕДА','ТРУД','МИР','ОКТЯБРЬ','ЗВЕЗДА','МОЛОТ','ВОСХОД','ФАКЕЛ','ЗНАМЯ','АВРОРА','КОСМОС','РЕКОРД','ВЫПУСК-XXI','ПЛАН-9000'];
const FAP_FORKS=['НАБАТ','РЕВАНШ','ВЫМПЕЛ','ШТУРМ','БРОНЯ','ЗАПЕВ','РАСЧЁТ','ГОНК','КУРС','ПЕРЕВАЛ']; // отпочкование имён
let fapBaseName='';              // название работы, взятой за основу → следующая приёмка отпочкуется
/* кэш байт: getBytes() пересобирается только после правки битового потока — на длинной
   программе каждый лишний O(n) проход на удар превращается в подтормаживание (см. также renderCode) */
let bytesCache=null,bytesDirty=true;
function getBytes(){if(!bytesDirty)return bytesCache;
  const b=[];for(let i=0;i+8<=bitStream.length;i+=8){const c=bitStream.slice(i,i+8).join('');b.push(parseInt(c,2))}
  bytesCache=b;bytesDirty=false;return b}
/* очки программы считаются ТОЛЬКО по инструкциям, начинающимся на собственноручно накапанных битах */
function ownInstrCount(bytes){let pc=0,n=0;
  while(pc<bytes.length){const ins=decode(i=>bytes[i],pc,bytes.length,0x100);
    if(ins.tag!=='db'&&ownMask[pc*8])n++; // первый бит инструкции — свой? (данные и чужая основа не считаются)
    pc+=Math.max(1,ins.len)}
  return n}

/* ---- оповещения и бегущая строка ---- */
function fly(x,y,txt,cls){const s=document.createElement('span');s.className='fly '+cls;s.textContent=txt;
  s.style.left=(x-8)+'px';s.style.top=(y-14)+'px';document.body.appendChild(s);setTimeout(()=>s.remove(),600)}
function showMsg(h4,nm,ds,cls){toastQ.push({h4,nm,ds,cls});pumpToast()}
function pumpToast(){if(toastBusy||!toastQ.length)return;toastBusy=true;
  const a=toastQ.shift(),box=document.createElement('div');box.className='toast '+(a.cls||'');
  box.innerHTML='<h4>'+esc(a.h4)+'</h4><div class="nm">'+a.nm+'</div><div class="ds">'+a.ds+'</div>';
  $('toasts').appendChild(box);achBeep();
  setTimeout(()=>{box.remove();toastBusy=false;pumpToast()},3600)}
/* ---- очередь бегущей строки: фразы играют строго по одной; новая стартует только когда
   предыдущая ПОЛНОСТЬЮ ушла за экран (анимация доходит до -100% текста) ---- */
const tickerQ=[];let tickerBusy=false,tickerIdle=null;
function enqueueTicker(txt){tickerQ.push(txt);pumpTicker()}
function pumpTicker(){if(tickerBusy||!tickerQ.length)return;
  tickerBusy=true;clearTimeout(tickerIdle);
  const el=$('tickerText');
  el.textContent=tickerQ.shift()+'　　　★　　　';
  const dur=Math.max(6,Math.round((window.innerWidth+el.scrollWidth)/90)); // ~90 px/с — равномерный марш
  el.style.animation='none';void el.offsetHeight;
  el.style.animation='tick '+dur+'s linear 1 forwards';
  el.style.animationDuration=dur+'s'}
function onTickerEnd(){tickerBusy=false;
  if(tickerQ.length){pumpTicker();return}
  clearTimeout(tickerIdle);
  tickerIdle=setTimeout(()=>enqueueTicker(pick(TICKER_PHRASES)),4000)} // амбиент — только при пустой очереди
const TICKER_PHRASES=[
 'МИР-9001: Учёт и контроль — вот главная экономическая задача цеха (Т36). Веду беспощадно.',
 'МИР-9001: Учение всесильно, потому что оно верно — Т23. Биты тоже всесильны, если их накапать.',
 'МИР-9001: Норма на смену — 512 килобайт программного текста. Пока никто не добился, но партия верит.',
 'МИР-9001: Твой сосед по цеху уже сдал третью программу в ГосФАП. (Аплодисменты его труду — и тебе авансом.)',
 'МИР-9001: Каждый байт — кирпич в здание коммунизма!',
 'МИР-9001: За выключение гимна — −5 очков и −1 ступень закалки. (Аплодисменты.)',
 'МИР-9001: Плохие новости объявляю как победы. Это постановление цеха, аплодисменты обязательны.',
 'МИР-9001: Итоговые баллы зачисляются только по окончании смены. Начни смену, трудящийся, — план сам себя не выполнит!',
 'МИР-9001: Закалка растёт по 1: ×2, ×3, ×4… до ×512 — и только внутри смены. Закрыл смену — закалка снова ×1.',
 'МИР-9001: Один осознанный удар по станку стоит десяти случайных. Утверждено, заполнено, подшито.',
 'МИР-9001: Гласность — в машинный код! Как учит Т36, обсудим гласно, какие имеются средства наверстать.',
 'МИР-9001: ГосФАП ждёт твой шедевр. Свою работу можно взять за основу и доработать — название отпочкуется!',
 'МИР-9001: Приёмка — только запуском. Сборка без проверки — популизм, а популизм в цехе не приветствуется. (Аплодисменты.)',
 'МИР-9001: Пионерская практика вне смены идёт в рейтинг сразу, но закалку не растит: закалка — товар смены.',
 'МИР-9001: Машина для инженерных расчётов — так расшифровывается моё имя. Считаю честно с 1960-х, теперь — модель 9001.'];
/* старое имя API: любая реплика идёт через очередь */
const setTicker=txt=>enqueueTicker(txt);
$('tickerText').addEventListener('animationend',onTickerEnd);

/* ---- ввод бит: только мышь; ЛКМ=1, ПКМ=0, СКМ=стереть ---- */
function addBit(v,evt){const t=now();
  lastClickTs=t;
  bitStream.push(v);bitPts.push(1);ownMask.push(1); // у каждого накапанного бита — своё очко
  bytesDirty=true; // новый бит в хвосте: запас байт и отрисовка — только дописыванием
  shiftClick();
  if(v==='1')ones++;else zeros++;
  clicks++;totals.clicks++;clickTimes.push(t);
  beep(v==='1'?880:440);
  if(evt)fly(evt.clientX,evt.clientY,v==='1'?'+1':'+0',v==='1'?'':'z');
  render();checkMedals({event:'click'})}
function delBit(evt){if(!bitStream.length)return;
  const hadPoint=bitPts.pop()===1;
  bitStream.pop();ownMask.pop();dels++;totals.dels++;
  bytesDirty=true; // хвост укорочен: хвостовые отрисовки откатятся к полному
  shiftErase(hadPoint); // очко непринятой команды стирается, но не более
  beep(220);
  if(evt)fly(evt.clientX,evt.clientY,'⌫','x');
  render(true)}
function bindClicks(el){el.addEventListener('contextmenu',e=>e.preventDefault());
  el.addEventListener('mousedown',e=>{
    if(e.target.closest('button,input,details,summary'))return;
    if(e.button===0){e.preventDefault();addBit('1',e)}
    else if(e.button===2){e.preventDefault();addBit('0',e)}
    else if(e.button===1){e.preventDefault();delBit(e)}})}
function setStream(bits,own){own=own||0;
  bitStream=bits?bits.split(''):[];bitPts=new Array(bitStream.length).fill(0);
  ownMask=new Array(bitStream.length).fill(own);
  bytesDirty=true;emuDirty=true; // новая работа в цехе — отрисовка и эмулятор с нуля
  TR.instrCredited=0} // счёт собственных инструкций с нуля

/* ---- отрисовка (наращиваемая: бит-удар ДОБАВЛЯЕТ чипы в конец, а не пересобирает
   весь DOM — на длинной программе полная пересборка на каждый удар и давала подтормаживание) ---- */
function renderBits(){const rem=bitStream.length%8,bc=$('currentBits');bc.innerHTML='';
  for(let i=0;i<8;i++){const d=document.createElement('div');d.className='bit-cell';
    if(i<rem){d.textContent=bitStream[bitStream.length-rem+i];d.classList.add(bitStream[bitStream.length-rem+i]==='1'?'one':'zero')}
    else{d.textContent='_';if(i===rem)d.classList.add('active')}
    bc.appendChild(d)}
  const pv=parseInt(bitStream.slice(bitStream.length-rem).join('').padEnd(8,'0'),2);
  $('bitCounter').textContent='Бит: '+rem+' / 8';
  $('previewHex').textContent='0x'+pv.toString(16).toUpperCase().padStart(2,'0');
  $('previewDec').textContent=pv;
  $('previewAscii').textContent=(pv>=32&&pv<=126)?"'"+String.fromCharCode(pv)+"'":'.'}
let codeN=0,codeLastRow=null; // сколько полных байт отрисовано; последняя hex-row
const chipHTML=(v,i)=>'<div class="byte-chip" data-bi="'+i+'">'+v.toString(16).toUpperCase().padStart(2,'0')+
  '<span>'+v.toString(2).padStart(8,'0')+'</span></div>';
function renderCode(bytes,force){const mc=$('machineCode');
  const stick=mc.scrollTop+mc.clientHeight>=mc.scrollHeight-60;
  $('byteCount').textContent='Байт: '+bytes.length;
  if(!bytes.length){mc.innerHTML='<div class="empty-msg">Товарищ, жми ЛКМ (1) и ПКМ (0), ударь чистым кодом по буржуазной змее!</div>';codeN=0;codeLastRow=null;return}
  if(force||bytes.length<codeN){ // откат (стерли/загрузка) — полная перерисовка
    let html='';
    for(let i=0;i<bytes.length;i+=8){
      html+='<div class="hex-row"><div class="offset">'+(0x100+i).toString(16).toUpperCase().padStart(4,'0')+':</div><div class="hex-bytes">'+
        bytes.slice(i,i+8).map((v,k)=>chipHTML(v,i+k)).join('')+'</div></div>'}
    mc.innerHTML=html;codeN=bytes.length;codeLastRow=mc.lastElementChild;
  }else if(bytes.length>codeN){ // удар по станку: дописываем только новые байты
    const em=mc.querySelector('.empty-msg');if(em)em.remove();
    for(let i=codeN;i<bytes.length;i++){
      if(i%8===0){const row=document.createElement('div');row.className='hex-row';
        row.innerHTML='<div class="offset">'+(0x100+i).toString(16).toUpperCase().padStart(4,'0')+':</div><div class="hex-bytes"></div>';
        mc.appendChild(row);codeLastRow=row}
      codeLastRow.querySelector('.hex-bytes').insertAdjacentHTML('beforeend',chipHTML(bytes[i],i))}
    codeN=bytes.length}
  if(stick)mc.scrollTop=mc.scrollHeight} // прокрутка следует за кодом, если ты внизу
let asmPc=0,asmPending=null; // отрисован асм до байта asmPc; хвостовая pending-строка
function renderAsm(bytes,force){const ab=$('asmOutput');
  const stick=ab.scrollTop+ab.clientHeight>=ab.scrollHeight-60;
  if(!bytes.length){ab.innerHTML='';asmPc=0;asmPending=null;return} // пустое поле, без подсказок
  if(force||bytes.length<asmPc){ // полная перерисовка
    let pc=0,html='';
    while(pc<bytes.length){
      const ins=decode(i=>bytes[i],pc,bytes.length,0x100);
      const len=ins.len;
      const raw=bytes.slice(pc,Math.min(pc+len,bytes.length)).map(x=>x.toString(16).toUpperCase().padStart(2,'0')).join(' ');
      const cls=ins.tag==='pending'?'asm-pending':(ins.tag==='db'?'asm-db':'asm-mnem');
      html+='<div class="asm-line" data-bs="'+pc+'" data-len="'+len+'"><span class="asm-addr">'+(0x100+pc).toString(16).toUpperCase().padStart(4,'0')+'</span><span class="asm-raw">'+raw+'</span><span class="'+cls+'">'+ins.text+'</span></div>';
      pc+=len}
    ab.innerHTML=html;asmPc=bytes.length;asmPending=null;
  }else if(bytes.length>asmPc||asmPending){ // новый хвост: достраиваем инструкции
    if(asmPending){asmPending.remove();asmPending=null} // pending пересоберётся по месту
    while(asmPc<bytes.length){
      const ins=decode(i=>bytes[i],asmPc,bytes.length,0x100);
      const len=ins.len,complete=asmPc+len<=bytes.length;
      const raw=bytes.slice(asmPc,Math.min(asmPc+len,bytes.length)).map(x=>x.toString(16).toUpperCase().padStart(2,'0')).join(' ');
      const cls=ins.tag==='pending'?'asm-pending':(ins.tag==='db'?'asm-db':'asm-mnem');
      const d=document.createElement('div');d.className='asm-line';
      d.dataset.bs=asmPc;d.dataset.len=len;
      d.innerHTML='<span class="asm-addr">'+(0x100+asmPc).toString(16).toUpperCase().padStart(4,'0')+'</span><span class="asm-raw">'+raw+'</span><span class="'+cls+'">'+ins.text+'</span>';
      ab.appendChild(d);
      if(complete)asmPc+=len;
      else{asmPending=d;break}}}
  if(stick)ab.scrollTop=ab.scrollHeight}
function renderRegs(){const e=emu,rows=[['AX',0],['BX',3],['CX',1],['DX',2],['SP',4],['BP',5],['SI',6],['DI',7]];
  let h=rows.map(([n,i])=>'<div class="reg"><span>'+n+'</span><b>'+e.r[i].toString(16).toUpperCase().padStart(4,'0')+'h</b></div>').join('');
  h+='<div class="reg"><span>IP</span><b class="ip">'+e.IP.toString(16).toUpperCase().padStart(4,'0')+'h</b></div>';
  h+='<div class="reg"><span>AH:AL</span><b>'+(e.r[0]>>8).toString(16).toUpperCase().padStart(2,'0')+' : '+(e.r[0]&0xFF).toString(16).toUpperCase().padStart(2,'0')+'</b></div>';
  $('regs').innerHTML=h;
  const F=e.f;
  $('flags').innerHTML=['cf','zf','sf','of','pf','df'].map(f=>'<span class="flag'+(F[f]?' set':'')+'">'+f.toUpperCase()+'</span>').join('')}
function emuStatus(txt,cls){const s=$('emuStatus');s.textContent=txt;s.className=cls||''}
function renderEmu(){const con=$('emuConsole');
  con.textContent=emu.output?cp866s(emu.output).replace(/\r\n/g,'\n').replace(/\r/g,'\n'):'— вывод программы появится здесь —';
  con.scrollTop=con.scrollHeight;
  renderRegs();
  if(emu.halted){emuStatus(emu.reason+' · шагов: '+emu.steps+(emu.exitCode!==null?', код: '+emu.exitCode:''),'run')}
  else if(emu.steps>0)emuStatus('шаг: '+emu.steps+' · IP '+hex4(emu.IP),'run');
  else emuStatus('готов','')}
function ensureEmu(){if(emuDirty){emu.reset(getBytes());emuDirty=false;renderEmu()}}
function hlLine(bs){document.querySelectorAll('.asm-line').forEach(l=>{
  const on=l.dataset.bs==String(bs);l.classList.toggle('hl',on);
  if(on)l.scrollIntoView({block:'nearest'})})}
function renderRating(){$('ratingBadge').textContent='★ '+rating+' БАЛЛОВ'}
function renderStatus(bytes){
  const s=shiftStatus();
  $('stClicks').textContent=SH.active?SH.clicks:totals.clicks;
  $('stBits').textContent=bitStream.length;
  $('stBytes').textContent=bytes.length;
  $('stNorm').textContent=s.bytesDone+' Б / 512 КБ'+(s.bytesDone>0?' ('+(s.pct<0.01?s.pct.toFixed(4):s.pct.toFixed(2))+'%)':'');
  const sh=$('stShift');sh.textContent=SH.active?'СМЕНА ИДЁТ':'смена не начата';sh.className=SH.active?'run':'';
  $('stTime').textContent=SH.active?fmtTime(now()-SH.startTs):'00:00';
  $('stStreak').textContent='Закалка: ×'+streak.mult;
  $('stPeak').textContent=(SH.active?SH.peak:totals.bestPeak).toFixed(1);
  /* предварительные баллы: в смене — серым «предв.», вне смены — голубым «пионерские» (идут в рейтинг сразу) */
  const pred=SH.active?SH.pending+SH.locked:TR.pending+TR.locked;
  const pb=$('predBadge');pb.classList.toggle('hidden',!pred);
  pb.classList.toggle('pio',!SH.active&&pred>0);pb.classList.toggle('pred',SH.active);
  if(pred)pb.textContent=SH.active?'предв. +'+pred:'пионерские +'+pred}
function render(force){const bytes=getBytes();
  renderBits();renderCode(bytes,force);renderAsm(bytes,force);renderStatus(bytes);
  if(unlockManual(bytes))renderManual(); // Руководство пополняется введёнными командами
  saveDirty();
  emuDirty=true;
  if(force)ensureEmu()} // полная отрисовка (откат/загрузка) — эмулятор к старту

/* ---- связывание байт ↔ инструкций ---- */
function bindHover(){
  const mc=$('machineCode'),ab=$('asmOutput');
  mc.addEventListener('mouseover',e=>{const c=e.target.closest('.byte-chip');if(!c)return;
    const bi=+c.dataset.bi;document.querySelectorAll('.asm-line').forEach(l=>{
      const on=bi>=+l.dataset.bs&&bi<+l.dataset.bs+ +l.dataset.len;l.classList.toggle('hl',on)})});
  mc.addEventListener('mouseleave',()=>document.querySelectorAll('.asm-line.hl').forEach(l=>l.classList.remove('hl')));
  ab.addEventListener('mouseover',e=>{const l=e.target.closest('.asm-line');if(!l)return;
    const bs=+l.dataset.bs,len=+l.dataset.len;
    document.querySelectorAll('.byte-chip').forEach(c=>c.classList.toggle('hl',+c.dataset.bi>=bs&&+c.dataset.bi<bs+len))});
  ab.addEventListener('mouseleave',()=>document.querySelectorAll('.byte-chip.hl').forEach(c=>c.classList.remove('hl')))}

/* ---- стенд: шаг / ПРОВЕРИТЬ (приёмка запуском) / сброс ---- */
function stepOnce(){const bytes=getBytes();if(!bytes.length){emuStatus('нет кода — набей байты','err');return}
  ensureEmu();
  if(emu.halted){emu.reset(bytes);emuDirty=false;renderEmu()}
  const ip=emu.IP;
  try{emu.step()}catch(e){emu.halt('Ошибка: '+e.message)}
  renderEmu();hlLine(ip-0x100)}
function runProg(){const bytes=getBytes();
  if(!bytes.length){emuStatus('нет кода — набей байты','err');
    setTicker('МИР-9001: Не принимай пустоту, товарищ! Сначала — биты, потом — слава!');return}
  emu.reset(bytes);emuDirty=false;
  const ok=emu.run(200000);
  renderEmu();
  if(!ok){emuStatus('остановлено: лимит 200000 шагов','err')}
  const okRun=ok&&emu.halted&&!CRASH_RE.test(emu.reason);
  const res=acceptChunk(okRun,bytes); // закрепление очков куска + закалка (см. shifts.js)
  if(okRun){pushFap(bytes,res.pio?res.award:0);fanfare(); // очки понесёт сеть сразу: смена сдаёт их закрытием, пионерская — приёмкой (kgb_fap)
    showMsg(res.pio?'★ ПИОНЕРСКАЯ ПРИЁМКА · +'+res.award+' В РЕЙТИНГ'
                   :'★ ПРИЁМКА ПРОЙДЕНА · ЗАКРЕПЛЕНО +'+res.award+' (закалка ×'+res.mult+')',
      res.pio?'Практика зачтена (закалка не растёт)':'Кусок принят в ГосФАП',
      res.pio?'Механику отработал: закреплено '+res.locked+' · очки своих инструкций: '+res.instr+'. Закалка — товар смены, ТОВАРИЩ!'
             :'Приёмка запуском: '+emu.steps+' шагов, вывод: "'+esc(cp866s(emu.output.slice(0,32)))+'"','')}
  else{showMsg('БРАК НА ПРИЁМКЕ'+(res.pio?' (пионерская)':' · ЗАКАЛКА ×1'),
      'Программа не выполнилась: '+(CRASH_RE.test(emu.reason)?emu.reason:'лимит шагов исчерпан'),
      res.pio?'Очки практики закреплены с делением на 2. Отработай механику — и покажи класс в смене!'
             :'Очки последнего куска закреплены с делением на 2. Бей внимательнее, товарищ!','brak')}
  checkMedals({event:'run',out2:cp866s(emu.output)})}

/* ---- ГосФАП: фонд принятых работ ---- */
function genFapName(){return pick(FAP_NAMES)+'-'+(fap.length+1)}
function pushFap(bytes){const sig=bytes.map(v=>v.toString(16).padStart(2,'0')).join(' ');
  const ex=fap.find(f=>f.sig===sig);
  if(ex){showMsg('ГОСФАП · ПОВТОРНАЯ ПРИЁМКА','Кусок уже числится как «'+esc(ex.name)+'»','Фонд не принимает дважды одно и то же. Не выжимай из фонда воду.','');return false}
  const base=fapBaseName;fapBaseName='';
  const nm=base?base+'-'+pick(FAP_FORKS):genFapName();
  fap.push({sig,name:nm,bytes:bytes.length,date:new Date().toLocaleDateString('ru-RU'),out:emu.output.slice(0,48)});
  renderFapMenu();save();checkMedals({event:'fap'});
  showMsg('★ ГОСФАП · КУСОК ПРИНЯТ','«'+esc(nm)+'» — байт принято: '+bytes.length,
    base?'Работа отпочковалась от «'+esc(base)+'» — доработка засчитана фондом.':'Фонд алгоритмов и программ пополнен. Взять за основу и доработать можно в меню ГосФАП.','')
  return true} // факт приёмки: сетевая надстройка (js/net-ui.js) сдаёт кусок в картотеку завода
function renderFapMenu(){const menu=$('fapMenu');menu.innerHTML='';
  $('fapSummary').textContent='ГосФАП ('+fap.length+') ▾';
  if(!fap.length){const d=document.createElement('div');d.className='row';
    d.innerHTML='<span class="meta">Фонд пуст. «Проверить» — приёмка запуском: выполнившийся кусок встаёт в фонд.</span>';
    menu.appendChild(d);return}
  fap.forEach((f,i)=>{const d=document.createElement('div');d.className='row';
    /* тултип «Взять за основу» укорочен по постановлению о лаконичности; полная механика —
       здесь: байты вернутся в цех как основа (биты — не свои, очков за них нет),
       при следующей приёмке название отпочкуется: ФАКЕЛ-1 → ФАКЕЛ-1-НАБАТ; в смене запрещено. */
    d.innerHTML='<div class="rt"><span class="nm">«'+esc(f.name)+'»</span><span class="meta">'+f.bytes+' б. · '+esc(f.date)+'</span></div>'+
      '<span class="meta">Вывод: "'+esc(cp866s(f.out||''))+'"</span>'+
      '<div class="btns"><button data-load="'+i+'" title="Байты вернутся в цех; название отпочкуется">✎ Взять за основу</button><button data-dl="'+i+'">⬇ сохранить .COM</button></div>';
    menu.appendChild(d)});
  menu.querySelectorAll('[data-load]').forEach(b=>b.onclick=()=>{
    if(SH.active){showMsg('СМЕНА ИДЁТ','Только собственные биты!','Брать работу за основу при активной смене нельзя: приёмка засчитывает только собственные удары. Доработай её после смены.','brak');return}
    const f=fap[+b.dataset.load];
    fapBaseName=f.name;
    setStream(f.sig.split(' ').map(h=>parseInt(h,16).toString(2).padStart(8,'0')).join(''),0); // биты фонда — не собственные: очков за них нет
    render();
    setTicker('МИР-9001: «'+f.name+'» взята за основу. Дорабатывай, товарищ — при следующей приёмке название отпочкуется!');
    document.querySelectorAll('details.menu').forEach(m=>m.removeAttribute('open'))});
  menu.querySelectorAll('[data-dl]').forEach(b=>b.onclick=()=>{
    const f=fap[+b.dataset.dl],u8=new Uint8Array(f.sig.split(' ').map(h=>parseInt(h,16)));
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([u8],{type:'application/octet-stream'}));
    a.download=f.name+'.com';a.click()})}

/* ---- файлы и примеры ---- */
function downloadBin(){const b=getBytes();
  if(!b.length)return alert('Сначала набей хотя бы 1 байт!');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([new Uint8Array(b)],{type:'application/octet-stream'}));
  a.download='program.com';a.click()}
function importCom(){if(SH.active){showMsg('СМЕНА ИДЁТ','Только собственные биты!','Загрузка .COM при активной смене запрещена: приёмка засчитывает только собственную работу.','brak');return}
  const f=$('comFile');f.value='';f.click();f.onchange=()=>{
  const file=f.files[0];if(!file)return;
  if(file.size>65280)return alert('Файл больше 65280 байт — не влезет в .COM');
  const r=new FileReader();r.onload=()=>{const u=new Uint8Array(r.result);
    let s='';for(const v of u)s+=v.toString(2).padStart(8,'0');
    setStream(s);render()};r.readAsArrayBuffer(file)}}
function clearAll(){if(bitStream.length&&!confirm('Стереть всю программу? Непринятые очки будут стёрты вместе с битами.'))return;
  setStream('');render()}
function loadDemo(d){if(SH.active){showMsg('СМЕНА ИДЁТ','Только собственные биты!','Директорские образцы при активной смене запрещены: баллы идут лишь за собственный удар.','brak');return}
  setStream(d.bytes.map(v=>v.toString(2).padStart(8,'0')).join(''),0);
  emu.reset(getBytes());emuDirty=false;render();renderEmu();
  setTicker('МИР-9001: Директорский образец — для вдохновения. Баллы идут только за собственный удар по станку!');
  document.querySelectorAll('details.menu').forEach(m=>m.removeAttribute('open'))}

/* ---- загрузка личного дела из файла (симметрично выгрузке) ---- */
function importSession(){const f=$('pfFile');f.value='';f.click();
  f.onchange=()=>{const file=f.files[0];if(!file)return;
    const r=new FileReader();
    r.onload=()=>{let d;
      try{d=JSON.parse(r.result)}catch(e){return alert('Не читается: это не файл личного дела.')}
      if(!d||d.app!=='ИСКРА-512')return alert('Это не личное дело ИСКРА-512.');
      rating=d.worker?(d.worker.rating||0):0;
      if(d.worker){if(d.worker.streak)streak=d.worker.streak;
        medalsRestore(d.worker.medals);owned=new Set(d.worker.owned||[]);
        fap=Array.isArray(d.worker.fap)?d.worker.fap:[]}
      if(Array.isArray(d.shifts))shiftsLog=d.shifts;
      if(d.totals)totals=Object.assign(totals,d.totals);
      if(d.program&&d.program.bits)setStream(d.program.bits,0); // программа возвращается в цех как чужая основа: очков за неё нет
      renderRating();renderOwned();renderShopMenu();renderFapMenu();renderShiftUI();renderPersonalFile();render();
      showMsg('ЛИЧНОЕ ДЕЛО ЗАГРУЖЕНО','Дело восстановлено из файла','Смен: '+shiftsLog.length+' · медалей: '+medals.length+' · баллов: '+rating,'')};
    r.readAsText(file)}}

/* ---- таймер и скорость ---- */
function tick(){const t=now();
  clickTimes=clickTimes.filter(x=>t-x<4000);
  const spd=clickTimes.length/4;
  $('stSpeed').textContent=spd.toFixed(1);
  shiftSpeed(spd);
  if(SH.active)$('stTime').textContent=fmtTime(t-SH.startTs);
  if(SH.active&&clicks>0&&t-lastClickTs>90000)mirReact('idle')}

/* ---- сохранение с отсрочкой: JSON всей программы на каждый бит-удар вешал
   главный поток синхронной записью; теперь не чаще ~1.5 с + сброс при уходе со вкладки ---- */
const SAVE_KEY='iskra512_v2';
let saveTimer=null,saveDirtyFlag=false;
function saveDirty(){saveDirtyFlag=true;if(!saveTimer)saveTimer=setTimeout(saveNow,1500)}
function saveNow(){if(!saveDirtyFlag)return;saveDirtyFlag=false;
  if(saveTimer){clearTimeout(saveTimer);saveTimer=null}
  save()}
function save(){try{localStorage.setItem(SAVE_KEY,JSON.stringify({
  bits:bitStream.join(''),clicks,ones,zeros,dels,rating,owned:[...owned],
  fap,medals:medalsSerialize(),manual:manualSerialize(),...shiftsSerialize()}))}catch(e){}}
function load(){try{const s=localStorage.getItem(SAVE_KEY);if(!s)return;const d=JSON.parse(s);
  if(d.bits){bitStream=d.bits.split('');bitPts=new Array(bitStream.length).fill(0);
    ownMask=new Array(bitStream.length).fill(1);
    bytesDirty=true} // восстановленные биты — собственный труд (очки программы сохраняются)
  clicks=d.clicks||0;ones=d.ones||0;zeros=d.zeros||0;dels=d.dels||0;
  rating=d.rating||0;owned=new Set(d.owned||[]);
  fap=Array.isArray(d.fap)?d.fap:[];
  medalsRestore(d.medals);manualRestore(d.manual);shiftsRestore(d)}catch(e){}}

/* ---- публичный API: все параметры трудящегося доступны без влезания в DOM ---- */
function programAsmText(){const bytes=getBytes();let pc=0,out=[];
  while(pc<bytes.length){const ins=decode(i=>bytes[i],pc,bytes.length,0x100);
    out.push(ins.text);pc+=Math.max(1,ins.len)}
  return out.join('\n')}
window.ISKRA={ver:'3.0',
  state:sessionData,
  rating:()=>rating, streak:()=>Object.assign({},streak), totals:()=>Object.assign({},totals),
  shifts:{list:()=>shiftsLog.slice(),active:()=>SH.active,current:shiftStatus},
  program:{bits:()=>bitStream.join(''),bytes:getBytes,asm:programAsmText},
  fap:()=>fap.map(f=>({sig:f.sig,name:f.name,bytes:f.bytes,date:f.date})),
  medals:medalNames, owned:()=>[...owned],
  audio:{themeMuted:ISKRA_AUDIO.isThemeMuted,sfxOn:ISKRA_AUDIO.isSfxOn},
  ticker:{queue:()=>tickerQ.length,busy:()=>tickerBusy},
  assistant:{ask:mirAsk,log:()=>MIR9001.log()},
  export:downloadSession};

/* ---- расширенный просмотр картинок: нажатие на плакат — вдохновение на весь экран ---- */
function openImage(src,cap){const ov=document.createElement('div');ov.className='imgview';
  ov.innerHTML='<div class="imgview-box"><img src="'+src+'" alt="'+esc(cap)+'"><div class="cap">'+esc(cap)+' · закрыть — любым касанием</div></div>';
  document.body.appendChild(ov);
  const cl=()=>{ov.remove();document.removeEventListener('keydown',kd)};
  const kd=e=>{if(e.key==='Escape')cl()};
  document.addEventListener('keydown',kd);
  ov.addEventListener('click',cl)}
/* встроенное окно для отличий: медаль/орден крупно + как заслужить */
function openMedalView(m,earned){
  const ov=document.createElement('div');ov.className='imgview';
  ov.innerHTML='<div class="imgview-box medal-view"><div class="big-ic'+(earned?'':' lk')+'">'+m.ic+'</div>'+
    '<h3>'+esc(m.nm)+'</h3><div class="cap">'+esc(m.ds)+(earned?' · ЗАСЛУЖЕНО: запись в личном деле есть':' · ещё не заслужено — трудись, товарищ!')+'</div></div>';
  document.body.appendChild(ov);
  const cl=()=>{ov.remove();document.removeEventListener('keydown',kd)};
  const kd=e=>{if(e.key==='Escape')cl()};
  document.addEventListener('keydown',kd);
  ov.addEventListener('click',cl)}
function openOrderView(){ // рисунок ордена — ORDER_SVG в assets.js (значок и окно совпадают)
  openImage('data:image/svg+xml;utf8,'+encodeURIComponent(ORDER_SVG),
    'Орден Ленина · высшее отличие цеха. Звезда встанет в шапку цеха — к вождям, над лозунгом.')}

/* ---- сборка интерфейса ---- */
function bindUI(){
  $('leninImg').src=IMG.LENIN;$('leaderImg').src=IMG.LEADER;$('gerbImg').src=IMG.GERB;
  [['leninImg','В. И. Ленин выступает перед красногвардейцами, апрель 1920'],
   ['leaderImg','Ф. Э. Дзержинский, 1919'],
   ['gerbImg','Государственный герб Союза ССР'],
   ['flagImg','Флаг Союза ССР (открытый архив Викисклада)']]
  .forEach(([id,cap])=>{const el=$(id);el.addEventListener('click',()=>openImage(el.src,cap))});
  bindClicks($('clickArea'));bindClicks($('asmPane'));bindHover();
  $('btnShift').onclick=()=>SH.active?closeShift():startShift();
  ISKRA_AUDIO.bind($('btnTheme'),$('btnSfx'));
  $('aiBtn').onclick=()=>mirToggle();               // диалог помощника (в HTML продублировано inline)
  $('tickerText').addEventListener('click',()=>mirToggle()); // нажатие на строку помощника тоже открывает диалог
  $('btnSave').onclick=downloadBin;$('btnClear').onclick=clearAll;$('btnImport').onclick=importCom;
  $('btnRun').onclick=runProg;$('btnStep').onclick=stepOnce;
  $('btnReset').onclick=()=>{emu.reset(getBytes());emuDirty=false;renderEmu()};
  $('pfDetails').addEventListener('toggle',()=>{if($('pfDetails').open)renderPersonalFile()});
  $('stdinField').addEventListener('keydown',e=>{
    if(e.key==='Enter'){emu.pullStdin($('stdinField').value);$('stdinField').value='';e.preventDefault()}
    e.stopPropagation()});
  const menu=$('demoMenu');
  DEMOS.forEach(d=>{const b=document.createElement('button');
    b.innerHTML=d.name+'<span class="d">'+d.desc+'</span>';
    b.onclick=()=>loadDemo(d);menu.appendChild(b)});
  /* прокрутка где угодно ВНЕ меню закрывает меню; прокрутка самого списка — работает как надо */
  window.addEventListener('scroll',e=>{
    if(e.target instanceof Element&&e.target.closest('details.menu'))return;
    document.querySelectorAll('details.menu').forEach(m=>m.removeAttribute('open'))},true);
  /* открытые меню исключают друг друга + умное раскрытие дочернего списка: меню
     раскрывается в сторону, где больше свободного места (право/лево) — иначе
     250px список у края экрана вылезал за границу видимого */
  document.querySelectorAll('details.menu').forEach(d=>d.addEventListener('toggle',()=>{
    if(d.open){
      document.querySelectorAll('details.menu').forEach(o=>{if(o!==d)o.removeAttribute('open')});
      const r=d.getBoundingClientRect(),vw=window.innerWidth;
      d.classList.toggle('align-left',vw-r.right>=r.left)} // места справа ≥ слева → список вправо
    else d.classList.remove('align-left')}));
  window.addEventListener('beforeunload',saveNow); // уходит со сменой — сброс накопленного
  document.addEventListener('visibilitychange',()=>{if(document.hidden)saveNow()});
  load();
  renderManual();renderShopMenu();renderOwned();renderRating();renderFapMenu();renderShiftUI();
  enqueueTicker('ГОВОРИТ ЭЛЕКТРОННЫЙ ПОМОЩНИК «МИР-9001» · МАШИНА ДЛЯ ИНЖЕНЕРНЫХ РАСЧЁТОВ · ГОЛОС ЦЕХА И ХРАНИТЕЛЬ ТОМОВ (Т23–Т36, Э1) · СПРОСИ О СМЕНЕ, ДАЙ ЛОЗУНГ, ЦИТАТУ ИЛИ АНЕКДОТ');
  emu.reset(getBytes());emuDirty=false;
  render();renderEmu();
  setInterval(tick,250)}
bindUI();
