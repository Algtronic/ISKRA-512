//==== ЗАВОДСКАЯ СЕТЬ · ВС-1 · ЗАВОДНАЯ ЧАСТЬ (Supabase REST, без SDK) ====
// Пульты (цех/доска) — статика на GitHub Pages; вся динамика — в Supabase.
// Это общая труба сети + API ЗАВОДА: вход, живая смена, сдача итогов, доска почёта.
// API особого отдела ГБ (допросы, снятия, расстрелы) — ОТДЕЛЬНЫЙ файл js/net-gb.js:
// он подгружается только вместе с ГБ и добавляет методы к этому же объекту NET.
// Завод без net-gb.js работает — пересечений в коде нет.
// Всё через PostgREST RPC (см. sql/supabase-init.sql): таблицы от anon закрыты (RLS),
// пишут только SECURITY DEFINER-функции, проверяющие права на сервере.
// Креденшелы: PBKDF2-SHA256, 100 000 итераций, 16-байтная соль (WebCrypto); сервер хранит
// только хэш+соль; вход выдаёт пропуск сессии (таблица auth_tokens) на 7 дней.
// Соль до входа выдаёт сервер (RPC kgb_salt): хэш считается на клиенте, и без соли
// войти после выхода/из другого браузера было невозможно — см. login() ниже.
// Никаких паролей по сети в открытом виде.
// Нет конфига (js/net-config.js удалён или пуст) → любой вызов возвращает
// {ok:false,offline:true}, интерфейсы честно показывают «ЛОКАЛЬНЫЙ РЕЖИМ»,
// ничего не падает: файл необязателен, сеть спит, пока его нет.
'use strict';
const NET=(()=>{
  const KEY='iskra512_net';
  /* Файл конфига НЕОБЯЗАТЕЛЕН: в репозитории его может не быть вовсе — тогда
     NET_CONFIG не существует как переменная, и голая ссылка на неё уронила бы
     весь net.js (а с ним — NET и планер допросов curator-link.js). Поэтому
     только typeof: нет файла — сеть спит, остальное живёт. */
  const available=(typeof NET_CONFIG!=='undefined')&&!!(NET_CONFIG.url&&NET_CONFIG.anon);
  let session=null;
  try{session=JSON.parse(localStorage.getItem(KEY)||'null')}catch(e){}

  const fromHex=h=>new Uint8Array((h.match(/../g)||[]).map(b=>parseInt(b,16)));
  const toHex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
  const randSalt=()=>toHex(crypto.getRandomValues(new Uint8Array(16)));
  /* PBKDF2 ×100000 — в отдельном воркере: главный поток и гимн не дёргаются,
     Edge остаётся плавным. Воркер собирается инлайн (Blob) — лишний файл не нужен. */
  const PBK=(()=>{
    try{
      const src='self.onmessage=async e=>{const{pass,salt,id}=e.data;'+
        'const enc=new TextEncoder();'+
        'const fh=h=>new Uint8Array((h.match(/../g)||[]).map(x=>parseInt(x,16)));'+
        'const key=await crypto.subtle.importKey("raw",enc.encode(pass),"PBKDF2",false,["deriveBits"]);'+
        'const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:fh(salt),iterations:100000},key,256);'+
        'const hex=[...new Uint8Array(bits)].map(x=>x.toString(16).padStart(2,"0")).join("");'+
        'self.postMessage({id,hex})};';
      const w=new Worker(URL.createObjectURL(new Blob([src],{type:'text/javascript'})));
      const wait={};
      w.onmessage=e=>{const f=wait[e.data.id];if(f){delete wait[e.data.id];f(e.data.hex)}};
      return{run:e=>new Promise(res=>{wait[e.id]=res;w.postMessage(e)})}
    }catch(e){return null}
  })();
  async function pbkdf2(pass,salt){
    if(PBK)return PBK.run({pass,salt,id:Math.random()});
    // запасной путь без воркера: WebCrypto всё равно асинхронный
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveBits']);
    const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',
      salt:fromHex(salt),iterations:100000},key,256);
    return toHex(bits)}

  async function rpc(fn,body){
    if(!available)return{ok:false,offline:true};
    try{
      const r=await fetch(NET_CONFIG.url+'/rest/v1/rpc/'+fn,{method:'POST',
        headers:{'Content-Type':'application/json',apikey:NET_CONFIG.anon,Authorization:'Bearer '+NET_CONFIG.anon},
        body:JSON.stringify(body||{})});
      const txt=await r.text();
      let data=null;try{data=txt?JSON.parse(txt):null}catch(e){}
      if(!r.ok){const msg=(data&&data.message)||(data&&data.details)||(txt||('HTTP '+r.status));
        return{ok:false,error:String(msg).slice(0,160)}}
      return{ok:true,data}
    }catch(e){return{ok:false,error:'СЕТЬ НЕ ОТВЕЧАЕТ: '+e.message}}
  }

  const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify(session))}catch(e){}};
  async function register(nick,pass){
    if(!nick||!pass)return{ok:false,error:'Нужны позывной и пароль'};
    if(!/^[A-Za-zА-Яа-яЁё0-9_-]{2,16}$/.test(nick))return{ok:false,error:'Позывной: 2–16 знаков, буквы/цифры/дефис'};
    if(pass.length<4)return{ok:false,error:'Пароль — от 4 знаков: дело серьёзное, но не до такой степени'};
    const salt=randSalt(),hash=await pbkdf2(pass,salt);
    const r=await rpc('kgb_register',{p_nick:nick,p_hash:hash,p_salt:salt});
    if(r.ok){session=r.data;persist()}return r}
  async function login(nick,pass){
    if(!available)return{ok:false,offline:true};
    /* Хэш считается на клиенте — значит, соль нужна ДО входа. Тайник (последняя
       сессия) годится только тому же позывному в том же браузере; после выхода,
       из другого браузера или под другим позывным тайник пуст — берём соль у
       отдела кадров (kgb_salt). Старая база без kgb_salt → запасной путь как
       раньше: нулевая соль, сервер откажет, но без молчаливых чудес. */
    let salt=(session&&session.nick===nick&&session.salt)?session.salt:null;
    if(!salt){
      const s=await rpc('kgb_salt',{p_nick:nick});
      if(s.ok&&s.data&&s.data.salt)salt=String(s.data.salt)}
    const h=await pbkdf2(pass,salt||'00000000000000000000000000000000');
    const r=await rpc('kgb_login',{p_nick:nick,p_hash:h});
    if(r.ok){session=r.data;persist()}return r}
  /* при выходе сервер уведомлять не обязательно: пропуск просрочится сам через 7 дней */
  function logout(){session=null;try{localStorage.removeItem(KEY)}catch(e){}}

  const auth=()=>{if(!available)return{ok:false,offline:true};
    if(!session||!session.token)return{ok:false,error:'Нет пропуска: войдите в Заводскую сеть'};
    return null}; // null = всё хорошо
  const call=(fn,body)=>{const a=auth();return a?Promise.resolve(a):rpc(fn,Object.assign({p_token:session.token},body))};

  /* --- API завода --- */
  /* Сдача смены: сервер отвечает свежими итогами картотеки — обновляем тайник,
     чтобы рейтинг у поля входа и доска показывали правду БЕЗ перезахода.
     Раньше kgb_submit возвращал только {ok:true}: баллы в базе росли, а тайник
     молчал — меню цеха и строка «В сети как» врали до следующего входа. */
  const submitShift=p=>call('kgb_submit',p).then(r=>{
    if(r.ok&&r.data&&session){['rating','bytes','programs','awards','literature'].forEach(k=>{
      if(typeof r.data[k]==='number')session[k]=r.data[k]});persist()}
    return r});
  const sessionStart=()=>call('kgb_session_start');                 // живая смена в сети
  const sessionUpdate=p=>call('kgb_session_update',p);              // живые метрики смены (раз в ~15 с)
  /* Приёмка куска ГосФАП при живом входе: картотека узнаёт о куске СРАЗУ, а не
     закрытием смены — раньше вошедший сдавал программу, а сетевая статистика
     оставалась пустой: кусок жил только в локальном личном деле, и пионерская
     практика (приёмка вне смены) до базы не доходила вовсе. Очки — только
     пионерские (в смене очки куска — товар смены, их сдаёт kgb_submit,
     двойного счёта нет). Сервер отвечает свежими итогами — обновляем тайник,
     чтобы меню цеха показывало правду без перезахода. */
  const fapSubmit=(programs,points)=>call('kgb_fap',{p_programs:programs,p_points:points}).then(r=>{
    if(r.ok&&r.data&&session){['rating','bytes','programs','awards','literature'].forEach(k=>{
      if(typeof r.data[k]==='number')session[k]=r.data[k]});persist()}
    return r});
  const leaderboard=kind=>rpc('kgb_leaderboard',{p_kind:kind});     // без пропуска: доску читают все
  const me=()=>session?{ok:true,data:session}:{ok:false,offline:!available,error:'нет пропуска'};

  return{available,pbkdf2,register,login,logout,me,
    submitShift,sessionStart,sessionUpdate,fapSubmit,leaderboard,
    rpcCall:(fn,body)=>call(fn,body),   // общий шлюз для надстройки особого отдела (js/net-gb.js)
    nick:()=>session?session.nick:null};
})();
