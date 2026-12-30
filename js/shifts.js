//==== СМЕНЫ · ЗАКАЛКА · ПИОНЕРСКАЯ ПРАКТИКА · НАЧИСЛЕНИЕ ИТОГОВЫХ БАЛЛОВ ====
// Порядок на заводе:
//  • Смена начинается с ЧИСТОГО СТАНКА: всё накопанное вне смены в зачёт смены не идёт.
//    Ведётся учёт ударов, битов, скорости (бит/с), времени и % нормы (512 КБ).
//  • Каждый удар по станку = +1 очко. Стирание команды (СКМ) стирает её очко, но не более
//    (в минус не уходит; принятые приёмкой очки закреплены намертво — их стиранием не достать).
//  • ИТОГОВЫЕ баллы зачисляются ТОЛЬКО по окончании смены, по 1 за единицу:
//      - программа выполнилась → накопанное идёт целиком; не выполнилась → делится на 2;
//      - плюс очки программы — по 1 за инструкцию на СОБСТВЕННЫХ битах (ownMask):
//        работа, взятая за основу из ГосФАП, сама не кормит — кормит только твой надбавок;
//      - трудящийся жал «Проверить»: автопроверке на конец смены подлежит только последний
//        непроверенный кусок (×1/÷2 по факту выполнения) + очки за все непроверенные биты
//        и программу; закреплённое приёмками уже учтено и нерушимо.
//  • ЗАКАЛКА (экс-серия): верные приёмки В СМЕНЕ растят множитель по 1: ×1→×2→…→×512,
//    после чего любая проверка даёт ×512. Брак обнуляет множитель. Закалка — товар смены:
//    после её закрытия множитель снова ×1 (рекорд ×best хранится в личном деле).
//  • ПИОНЕРСКАЯ ПРАКТИКА (вне смены, для пионеров): механика баллов та же — удары копятся,
//    приёмка закрепляет (×1, брак ÷2), очки идут в соцрейтинг сразу, значок голубой и
//    подписан «пионерские». Закалка практикой не растёт.
'use strict';
const NORM_BYTES=524288;      // 512 КБ — норма смены
const STREAK_MAX=512;         // потолок закалки
const SH={active:false,startTs:0,clicks:0,bits:0,dels:0,peak:0,
  pending:0,locked:0,checked:false,checks:0,maxStreak:1,bytesDone:0};
let streak={mult:1,best:1,wins:0,fails:0};
let TR={pending:0,locked:0,instrCredited:0,accepts:0}; // пионерская копилка (вне смены)
let shiftsLog=[],totals={clicks:0,bits:0,dels:0,bytes:0,shifts:0,activeMs:0,bestPeak:0,bestScore:0};
const now=()=>Date.now();

/* ---- время ---- */
function fmtTime(ms){const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor(s%3600/60),ss=s%60;
  const p=n=>String(n).padStart(2,'0');
  return h?p(h)+':'+p(m)+':'+p(ss):p(m)+':'+p(ss)}

/* ---- жизненный цикл смены ---- */
function startShift(){
  if(SH.active)return;
  setStream(''); // станок чистится: накопанное вне смены в зачёт смены не идёт
  SH.active=true;SH.startTs=now();SH.clicks=0;SH.bits=0;SH.dels=0;SH.peak=0;SH.bytesDone=0;
  SH.pending=0;SH.locked=0;SH.checked=false;SH.checks=0;
  SH.maxStreak=streak.mult;
  TR.pending=0;TR.locked=0;TR.instrCredited=0; // пионерская копилка обнуляется: смена — отдельно
  fanfare();setTicker('МИР-9001: СМЕНА НАЧАТА С ЧИСТОГО СТАНКА (ПОСТАНОВЛЕНИЕ ЦЕХА). НОРМА — 512 КБ. ВСЕМ МИРОМ — К СТАНКАМ!');
  mirReact('shiftStart');render();renderShiftUI();save();
}
function closeShift(){
  if(!SH.active)return;
  SH.active=false;
  const bytes=getBytes();
  /* автопроверка набитого: программа обязана честно выполниться на стенде */
  emu.reset(bytes);
  const finished=emu.run(200000);
  const ok=finished&&emu.halted&&!CRASH_RE.test(emu.reason);
  /* очки написанной программы: только инструкции на собственных битах (основа из фонда не кормит) */
  const instr=ownInstrCount(bytes);
  /* последний непроверенный кусок (если проверок не было — вся смена и есть этот кусок) */
  let chunk=ok?SH.pending:Math.floor(SH.pending/2);
  const score=SH.locked+chunk+instr;
  const было=rating;rating+=score;
  SH.bytesDone=Math.floor((SH.bits-SH.dels)/8);
  const pct=(SH.bytesDone/NORM_BYTES*100);
  const hero=SH.bytesDone>=NORM_BYTES;
  const dur=now()-SH.startTs;
  const kb=(SH.bytesDone/1024).toFixed(1);
  /* вердикт: 512 КБ накапать нереально, но план есть план */
  const verdict=hero
    ?'ВОТ ОН УДАРНИК ТРУДА! НОРМА ВЫПОЛНЕНА: '+kb+' КБ ИЗ 512!'
    :pick(['ОПЯТЬ ФИЛОНИТЕ, ТОВАРИЩ! Норма — 512 КБ, а вышло — '+kb+' КБ.',
           '512 КБ НАКОПАТЬ НЕРЕАЛЬНО, ТОВАРИЩ, — НО ДРУГИХ ТУТ НЕТ. Вышло '+kb+' КБ.',
           'ПЛАН — 512 КБ. ФАКТ — '+kb+' КБ. ФИЛОНИТЕ, ТОВАРИЩ!']);
  totals.shifts++;totals.activeMs+=dur;totals.bestScore=Math.max(totals.bestScore,score);
  totals.bestPeak=Math.max(totals.bestPeak,SH.peak);
  shiftsLog.push({n:totals.shifts,date:new Date().toLocaleString('ru-RU'),durMs:dur,
    clicks:SH.clicks,bits:SH.bits,dels:SH.dels,bytes:SH.bytesDone,normPct:+pct.toFixed(4),
    peakBps:+SH.peak.toFixed(2),checked:SH.checked,checks:SH.checks,programOk:ok,
    programBytes:bytes.length,instr,locked:SH.locked,chunk,score,maxStreak:SH.maxStreak,verdict});
  const lockedScore=SH.locked,checksN=SH.checks;
  /* после завершения смены всё закреплено намертво, а закалка уходит вместе со сменой */
  SH.pending=0;SH.locked=0;SH.checked=false;SH.checks=0;
  for(let i=0;i<bitPts.length;i++)bitPts[i]=0;
  streak.mult=1;
  achBeep();
  showMsg(hero?'★ СМЕНА ЗАКРЫТА · ВОТ ОН УДАРНИК ТРУДА':'СМЕНА ЗАКРЫТА · ИТОГ +'+score+' ★ (было ★'+было+')',
    verdict,
    'Накопано: '+SH.bits+' бит (очков за кусок: '+chunk+(ok?' — программа выполнилась':' — ÷2, программа не выполнилась')+
    '); закреплено приёмками ('+checksN+'): '+lockedScore+'; очки программы (свои инструкции): '+instr+'.',
    hero?'':'brak');
  mirReact(hero?'shiftHero':'shiftSlack',{kb,score});
  if(ok&&bytes.length)pushFap(bytes); // выполнившаяся программа идёт в ГосФАП
  checkMedals({event:'shiftEnd',shift:shiftsLog[shiftsLog.length-1]});
  renderShiftUI();renderRating();renderStatus(getBytes());save();
}

/* ---- журнал очков: параллелен битам (1 = очко непринятого бита) ---- */
function shiftClick(){if(SH.active){SH.clicks++;SH.bits++;SH.pending++}
  else TR.pending++} // пионерская практика: тот же журнал, голубая копилка
function shiftErase(hadPoint){if(SH.active){SH.dels++;
    if(hadPoint&&SH.pending>0)SH.pending--} // очко стирается, но не более
  else if(hadPoint&&TR.pending>0)TR.pending--}
function shiftSpeed(bps){if(SH.active&&bps>SH.peak){SH.peak=bps;totals.bestPeak=Math.max(totals.bestPeak,bps)}}
function shiftIdleMs(){return SH.active?now()-SH.startTs:0}

/* ---- приёмка: закрепляет очки непроверенного куска, ведёт закалку.
   Вне смены — пионерская практика: та же механика (×1, брак ÷2), очки сразу в рейтинг,
   закалка не трогается; очки программы — только за собственные инструкции ---- */
function acceptChunk(ok,bytes){
  if(!SH.active){
    const pts=ok?TR.pending:Math.floor(TR.pending/2);
    const own=ownInstrCount(bytes||[]);
    const instr=Math.max(0,own-TR.instrCredited); // только новые собственные инструкции
    TR.instrCredited=own;
    const award=pts+instr;
    TR.locked+=pts;TR.pending=0;TR.accepts++;
    rating+=award;renderRating(); // пионерские очки — сразу в соцрейтинг
    for(let i=0;i<bitPts.length;i++)bitPts[i]=0; // закрепление намертво — как в смене
    return{ok,award,locked:pts,instr,mult:streak.mult,shift:false,pio:true};
  }
  let msg;
  if(ok){
    const award=SH.pending*streak.mult;
    SH.locked+=award;streak.wins++;
    streak.mult=Math.min(streak.mult+1,STREAK_MAX); // закалка растёт по 1: ×1→×2→×3… до ×512, далее любая проверка даёт столько
    streak.best=Math.max(streak.best,streak.mult);SH.maxStreak=Math.max(SH.maxStreak,streak.mult);
    msg={ok:true,award,mult:streak.mult,shift:true,locked:award,instr:0};
    SH.checked=true;SH.checks++;
    mirReact('acceptOk',{award,mult:streak.mult});
    if(streak.mult>=STREAK_MAX)setTicker('МИР-9001: ЗАКАЛКА ×512! ЛЕГЕНДА ЦЕХА, ТОВАРИЩ!');
    else if(streak.mult>=8)setTicker('МИР-9001: ЗАКАЛКА ×'+streak.mult+'! ДЕРЖИ РИТМ, УДАРНИК!');
  }else{
    const award=Math.floor(SH.pending/2); // программа не выполнилась — очки куска делятся на 2
    SH.locked+=award;streak.fails++;streak.mult=1; // брак обнуляет закалку
    msg={ok:false,award,mult:1,shift:true,locked:award,instr:0};
    SH.checked=true;SH.checks++;
    mirReact('acceptFail');
  }
  /* приёмка закрепляет очки намертво: стиранием их больше не достать */
  SH.pending=0;
  for(let i=0;i<bitPts.length;i++)bitPts[i]=0;
  return msg;
}

/* ---- ГИМН СМЕНЫ: выключение — идеологический проступок (постановление цеха №512) ----
   Штраф за глушение: −5 очков (в минус не уходит, не ниже нуля) и −1 ступень
   закалки (не ниже ×1). Через 15 минут возвращается только гимн — очки и
   закалка ведут учёт и контроль (Т36) и обратно не отдаются.
   Вызывает audio.js при каждом глушении (кнопка «ГИМН»); возврат звука — без штрафа. */
function anthemPenalty(){
  const wasR=rating||0;
  rating=Math.max(0,(rating||0)-5);
  const wasM=streak.mult||1;
  streak.mult=Math.max(1,(streak.mult||1)-1);
  /* UI и оповещения — в try: штраф обязан сработать даже при сбое отрисовки */
  try{
    if(typeof renderRating==='function')renderRating();
    if(typeof renderShiftUI==='function')renderShiftUI();
    if(typeof renderStatus==='function')renderStatus(getBytes());
    if(typeof save==='function')save();
    if(typeof showMsg==='function')showMsg('ГИМН ВЫКЛЮЧЕН · (БУРНЫЕ АПЛОДИСМЕНТЫ)',
      '−5 очков: ★'+wasR+' → ★'+rating+' · закалка: ×'+wasM+' → ×'+streak.mult,
      'Через 15 минут марш вернётся сам (это приказ), а очки и закалка — нет: '+
      'партия аплодирует, но ведёт учёт и контроль (Т36).','brak');
    if(typeof mirReact==='function')mirReact('anthemOff',{wasR,rating,wasM,mult:streak.mult});
  }catch(e){}
  return{wasR,rating,wasM,mult:streak.mult}}

/* ---- статусы для панели ---- */
function shiftStatus(){
  const bytesDone=SH.active?Math.floor((SH.bits-SH.dels)/8):0;
  return{active:SH.active,durMs:SH.active?now()-SH.startTs:0,bytesDone,
    pct:bytesDone/NORM_BYTES*100,pending:SH.pending,locked:SH.locked}}
function renderShiftUI(){
  const s=shiftStatus();
  $('btnShift').textContent=SH.active?'☑ Завершить смену':'⚠ Начать смену';
  $('btnShift').classList.toggle('stop',SH.active);
  $('btnShift').classList.toggle('primary',!SH.active);
  $('stStreak').textContent='Закалка: ×'+streak.mult;
}

/* ---- ЛИЧНОЕ ДЕЛО: вкладка со сменами и их параметрами ---- */
function renderPersonalFile(){
  const menu=$('pfMenu');menu.innerHTML='';
  const tot=document.createElement('div');tot.className='pf-totals';
  tot.innerHTML='Смен закрыто: <b>'+totals.shifts+'</b> · баллов за смены: <b>'+shiftsLog.reduce((s,x)=>s+x.score,0)+
    '</b> · лучший итог смены: <b>'+totals.bestScore+'</b> · лучший пик: <b>'+totals.bestPeak.toFixed(1)+'</b> бит/с'+
    (SH.active?'<br>Идёт смена: ударов <b>'+SH.clicks+'</b> · бит <b>'+SH.bits+'</b> · закреплено <b>'+SH.locked+'</b> · в куске <b>'+SH.pending+'</b>'
      :'<br>Пионерская практика: в куске <b>'+TR.pending+'</b> · закреплено <b>'+TR.locked+'</b> · приёмок <b>'+TR.accepts+'</b>');
  menu.appendChild(tot);
  const bar=document.createElement('div');bar.className='pf-row';
  const b1=document.createElement('button');b1.textContent='💾 Сохранить дело';b1.onclick=downloadSession;
  const b2=document.createElement('button');b2.textContent='📂 Загрузить дело';b2.onclick=importSession;
  bar.appendChild(b1);bar.appendChild(b2);menu.appendChild(bar);
  if(!shiftsLog.length){const d=document.createElement('div');d.className='row';
    d.innerHTML='<span class="meta">Смен не значится. Заверши первую смену — запись появится здесь.</span>';
    menu.appendChild(d);return}
  shiftsLog.slice().reverse().forEach(x=>{
    const d=document.createElement('div');d.className='pf-row';
    d.innerHTML='<div class="rt"><span class="nm">Смена №'+x.n+' · '+esc(x.date)+'</span>'+
      '<span class="meta">'+fmtTime(x.durMs)+' · пик '+x.peakBps.toFixed(1)+' бит/с</span></div>'+
      '<span class="meta">ударов: '+x.clicks+' · бит: '+x.bits+' · байт: '+x.bytes+' ('+x.normPct.toFixed(4)+'% нормы 512 КБ) · стерто: '+x.dels+'</span>'+
      '<span class="meta">программа: '+(x.programOk?'выполнилась':'НЕ выполнилась')+' · проверок приёмкой: '+x.checks+
      ' · закреплено: '+x.locked+' · кусок: '+x.chunk+' · программа: '+x.instr+' инстр.</span>'+
      '<span class="'+(x.bytes>=NORM_BYTES?'pf-verdict hero':'pf-verdict')+'">'+esc(x.verdict)+' Итог: +'+x.score+' ★ · закалка до ×'+x.maxStreak+'</span>';
    menu.appendChild(d)});
}

/* ---- выгрузка/загрузка сессии (как .COM, только вся биография трудящегося) ---- */
function sessionData(){
  return{app:'ИСКРА-512',ver:'3.0',exported:new Date().toISOString(),
    worker:{rating,streak,medals:medalNames(),owned:[...owned],
      fap:fap.map(f=>({sig:f.sig,name:f.name,bytes:f.bytes,date:f.date}))},
    totals,shifts:shiftsLog,
    program:{bits:bitStream.join(''),bytes:getBytes().length}}}
function downloadSession(){
  const data=sessionData();
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,1)],{type:'application/json'}));
  const d=new Date(),p=n=>String(n).padStart(2,'0');
  a.download='iskra-session-'+d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes())+'.json';
  a.click();achBeep();
  showMsg('ЛИЧНОЕ ДЕЛО СОХРАНЕНО','Сессия выгружена файлом .json','Достижения, смены, ГосФАП и медали — всё внутри. Для партии, для архива.','')}

/* ---- сериализация для localStorage ---- */
function shiftsSerialize(){return{streak,shiftsLog,totals}}
function shiftsRestore(d){if(!d)return;
  if(d.streak)streak=d.streak;
  if(Array.isArray(d.shiftsLog))shiftsLog=d.shiftsLog;
  if(d.totals)totals=Object.assign(totals,d.totals)}

/* ---- публичный доступ (для будущих сетевых версий: все параметры легко получить) ---- */
window.ISKRA_SHIFTS={start:startShift,close:closeShift,status:shiftStatus,
  list:()=>shiftsLog.slice(),streak:()=>Object.assign({},streak),totals:()=>Object.assign({},totals),
  session:sessionData,anthem:anthemPenalty};
