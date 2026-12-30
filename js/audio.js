//==== ЗВУК: ГИМН СМЕНЫ (с повтором) + ЗВУК СТАНКА (отдельный тумблер) ====
// Гимн — SOVIET MARCH (Red Alert 3, Russian cover). Авторскую запись нельзя вложить в репозиторий,
// поэтому: если рядом с index.html лежит assets/soviet_march.mp3 — играет она (с повтором),
// иначе — синтезированный марш в духе советских песен (WebAudio, локально, без сети).
// Кнопка «Гимн» только ГЛУШИТ: через 15 минут тема сама возвращается и начинается заново.
// Выключить гимн навсегда нельзя. Звук станка (сигналы) — отдельная кнопка, выключается по желанию.
// ПОСТАНОВЛЕНИЕ ЦЕХА №512: ЗА КАЖДОЕ ГЛУШЕНИЕ ГИМНА — ШТРАФ (shifts.js:anthemPenalty):
// −5 очков (не ниже нуля) и −1 ступень закалки. (Бурные аплодисменты.) Возврат — бесплатно.
// v3.2.2: ВОЗВРАТ ТОЙ ЖЕ КНОПКОЙ ЧИНЕН — при глушении stopSynth() убивает шедулер
// (clearInterval), поэтому при включении назад его надо ПОДНЯТЬ ЗАНОВО (startSynth());
// раньше возвращался только гейн, и в режиме синтеза стояла вечная тишина.
'use strict';
const ISKRA_AUDIO=(()=>{
  const MUTE_MS=15*60*1000;              // 15 минут тишины — потом гимн сам вернётся
  let ctx=null, sfx=true, muted=false, started=false, mode='synth', muteTimer=null, cdTimer=null;
  let themeGain=null, schedTimer=null, step=0, nextT=0;
  let el=null; // <audio> для настоящей записи

  /* ---- синтез марша: ре-минор, бас-«вприсядку», барабаны, медная мелодия ---- */
  const m2f=m=>440*Math.pow(2,(m-69)/12);
  const MEL=[ // 8 тактов × 8 восьмых (MIDI, 0 = пауза)
    62,62,65,65,69,69,74,0,  72,69,65,69,67,0,0,0,
    62,62,65,65,69,69,72,0,  70,67,64,67,65,0,0,0,
    69,69,69,69,70,72,74,0,  76,74,72,70,69,67,65,0,
    64,65,67,69,70,72,74,72, 74,0,69,65,62,0,0,0];
  const BASS=[38,43,38,41, 38,43,45,38]; // корни по тактам (D2 G2 D2 F2 D2 G2 A2 D2)
  const STEP=60/128/2, TOTAL=MEL.length; // 128 BPM, восьмые

  function ensureCtx(){if(ctx)return;const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    ctx=new AC();themeGain=ctx.createGain();themeGain.gain.value=muted?0:0.22;themeGain.connect(ctx.destination)}

  function tone(f,t,dur,type,vol,dest){const o=ctx.createOscillator(),g=ctx.createGain();
    o.type=type;o.frequency.value=f;g.gain.setValueAtTime(vol,t);
    g.gain.exponentialRampToValueAtTime(0.001,t+dur);o.connect(g).connect(dest||themeGain);
    o.start(t);o.stop(t+dur+0.02)}

  function noise(t,dur,vol){const n=ctx.createBufferSource(),buf=ctx.createBuffer(1,2205,44100);
    const d=buf.getChannelData(0);for(let i=0;i<2205;i++)d[i]=(Math.random()*2-1)*(1-i/2205);
    const g=ctx.createGain();g.gain.value=vol;n.buffer=buf;n.connect(g).connect(themeGain);n.start(t)}

  function sched(){
    if(!ctx||mode!=='synth')return;
    while(nextT<ctx.currentTime+0.30){
      const s=step%TOTAL,bar=(s/8)|0,ei=s%8,root=BASS[bar];
      if(ei===0||ei===4)tone(90,nextT,0.10,'sine',0.5);                 // бочка на 1 и 3
      if(ei===2||ei===6)noise(nextT,0.05,0.25);                          // малый барабан на 2 и 4
      tone(m2f(root),nextT,0.16,'square',0.16);                          // бас «вприсядку»
      if(ei%2===1)tone(m2f(root+7),nextT,0.12,'square',0.10);
      const m=MEL[s];
      if(m){tone(m2f(m),nextT,STEP*0.9,'sawtooth',0.13);tone(m2f(m)*1.004,nextT,STEP*0.9,'square',0.05)} // медь + подстройка
      nextT+=STEP;step=(step+1)%TOTAL}
  }
  /* синт и файл никогда не играют вместе: в режиме файла шедулер останавливается,
     а уже запланированные ноты мгновенно глушатся нулевым гейном */
  function stopSynth(){if(schedTimer){clearInterval(schedTimer);schedTimer=null}
    if(themeGain)themeGain.gain.value=0}
  function startSynth(){if(mode==='file'&&el)return; // файл есть — синт не нужен
    ensureCtx();if(!ctx)return;mode='synth';
    if(ctx.state==='suspended')ctx.resume();
    themeGain.gain.value=muted?0:0.22;
    if(!schedTimer){step=0;nextT=ctx.currentTime+0.06;schedTimer=setInterval(sched,110);sched()}}

  function tryFile(){el=new Audio('assets/soviet_march.mp3');el.loop=true;el.volume=0.4;el.muted=muted;
    el.addEventListener('canplaythrough',()=>{mode='file';stopSynth()}, {once:true});
    el.addEventListener('error',()=>{mode='synth'},{once:true});
    const p=el.play();if(p)p.then(()=>{mode='file';stopSynth();started=true;updateBtns()}).catch(()=>{});
  }

  function start(){if(started)return;started=true;
    tryFile();
    setTimeout(()=>{if(mode!=='file')startSynth()},900); // файла нет / жест ещё не был — включаем синтез
  }
  function restart(){ // гимн начинается заново
    if(mode==='file'&&el){try{el.currentTime=0;const pr=el.play();if(pr)pr.catch(()=>{})}catch(e){}}
    else if(ctx){step=0;nextT=ctx.currentTime+0.05;if(ctx.state==='suspended')ctx.resume()}}

  function setMuted(m){muted=m;
    if(el)el.muted=m;                              // запись из ассетов — гасим всегда
    if(themeGain)themeGain.gain.value=m?0:0.22;    // синт — тоже всегда
    if(m)stopSynth();                              // глушим при живом шедулере: ноты замолкают немедленно
    else startSynth();                             // ВОЗВРАТ (v3.2.2): шедулер был убит при глушении —
                                                   // поднимаем заново; в режиме файла startSynth сам уступает записи
    clearTimeout(muteTimer);clearInterval(cdTimer);muteTimer=null;cdTimer=null;
    if(m){ // через 15 минут гимн сам возвращается и начинает играть заново
      let left=MUTE_MS;
      const label=()=>{const s=Math.ceil(left/1000),mm=String((s/60)|0).padStart(2,'0'),ss=String(s%60).padStart(2,'0');
        btnTheme('🔇 ГИМН −'+mm+':'+ss)};
      label();cdTimer=setInterval(()=>{left-=1000;if(left<=0)return;label()},1000);
      muteTimer=setTimeout(()=>{setMuted(false);restart()},MUTE_MS);
    }else btnTheme('🔊 ГИМН');
    updateBtns();
    /* глушение по кнопке = идеологический проступок: штрафует anthemPenalty (shifts.js).
       Автоматический возврат таймером сюда не попадает: setMuted(false) — без штрафа. */
    if(m&&typeof anthemPenalty==='function'){try{anthemPenalty()}catch(e){}}}

  /* ---- кнопки ---- */
  let btnThemeEl=null,btnSfxEl=null;
  function btnTheme(t){if(btnThemeEl)btnThemeEl.textContent=t}
  function updateBtns(){
    if(btnThemeEl)btnThemeEl.classList.toggle('on',!muted);
    if(btnSfxEl){btnSfxEl.textContent=sfx?'🔊 Звук станка':'🔇 Звук станка';btnSfxEl.classList.toggle('on',sfx)}}

  function bind(bTheme,bSfx){btnThemeEl=bTheme;btnSfxEl=bSfx;
    bTheme.onclick=()=>setMuted(!muted);
    bSfx.onclick=()=>{sfx=!sfx;updateBtns();try{localStorage.setItem('iskra512_sfx',sfx?'1':'0')}catch(e){}}; // без оповещений снизу
    updateBtns()}

  try{if(localStorage.getItem('iskra512_sfx')==='0')sfx=false}catch(e){}
  /* гимн должен играть сам при загрузке. Современные машины (Edge/Chrome) запрещают
     автозвук без взаимодействия — поэтому: пытаемся сразу, допл по таймеру каждые 500 мс,
     дожимаем на ЛЮБОМ жесте (нажатие/клавиша/касание/колесо) и честно подсказываем, если политика
     машины держит звук до первого касания */
  start();
  let hinted=false;
  const autoPlay=setInterval(()=>{
    if(mode==='file'&&el){
      if(!el.paused){clearInterval(autoPlay);return}
      const pp=el.play();if(pp)pp.catch(()=>{})}
    else if(ctx){
      if(ctx.state==='running'&&schedTimer){clearInterval(autoPlay);return}
      ctx.resume();startSynth()}
    if(!hinted&&performance.now()>7000){ // гимн ещё не заиграл — подсказка в очередь бегущей строки
      hinted=true;
      try{if(typeof setTicker==='function')setTicker('МИР-9001: ГИМН ЖДЁТ ПЕРВОГО КАСАНИЯ ЦЕХА — НАЖМИ КЛАВИШУ ИЛИ КОСНИСЬ, И МАРШ ЗАИГРАЕТ!')}catch(e){}}
  },500);
  const kick=()=>{ // любой жест: немедленный пуск рабочей ветки (без дублей поверх записи)
    if(mode==='file'&&el){if(el.paused){const pk=el.play();if(pk)pk.catch(()=>{})}return}
    if(ctx&&ctx.state==='suspended')ctx.resume();
    else if(!ctx&&started)startSynth()};
  ['pointerdown','keydown','touchstart','wheel'].forEach(ev=>
    document.addEventListener(ev,kick,{capture:true,passive:true}));

  /* ---- звук станка (SFX), отключается навсегда отдельной кнопкой ---- */
  function tone1(f,dur,vol,type){if(!sfx)return;try{const c=ISKRA_AUDIO.ctx||(ISKRA_AUDIO.ctx=new (window.AudioContext||window.webkitAudioContext)());
    const o=c.createOscillator(),g=c.createGain();o.type=type||'triangle';o.frequency.value=f;
    g.gain.setValueAtTime(vol,c.currentTime);g.gain.exponentialRampToValueAtTime(0.001,c.currentTime+dur);
    o.connect(g).connect(c.destination);o.start();o.stop(c.currentTime+dur+0.01)}catch(e){}}
  return{
    start,bind,setMuted,
    debug:()=>({mode,elExists:!!el,elPaused:el?el.paused:null,elMuted:el?el.muted:null,synthRunning:!!schedTimer}),
    toggleTheme:()=>setMuted(!muted),
    toggleSfx:()=>{sfx=!sfx;updateBtns();try{localStorage.setItem('iskra512_sfx',sfx?'1':'0')}catch(e){}},
    isThemeMuted:()=>muted,isSfxOn:()=>sfx,
    beep:f=>tone1(f,0.06,0.06),
    achBeep:()=>{if(!sfx)return;tone1(660,0.06,0.06);setTimeout(()=>tone1(990,0.06,0.06),120)},
    fanfare:()=>{if(!sfx)return;[523,659,784,1046].forEach((f,i)=>setTimeout(()=>tone1(f,0.09,0.06),i*140))}
  };
})();
function beep(f){ISKRA_AUDIO.beep(f)}
function achBeep(){ISKRA_AUDIO.achBeep()}
function fanfare(){ISKRA_AUDIO.fanfare()}
