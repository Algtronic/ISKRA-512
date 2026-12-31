//==== ДОСКА ПОЧЁТА ЗАВОДА: байты / программы / награды / литература ====
// Только завод. Доска особого отдела ГБ («ТАБЛИЦА ГБ») живёт в curator.html —
// логики не пересекаются: этот файл не знает ни KGB, ни допросов, и завод
// работает без файлов ГБ (хвостов нет).
// В сети — kgb_leaderboard('coders'); локально — личное дело из localStorage
// этой машины плюс учебные записи «(учебн.)», чтобы доска не стояла пустой.
// ПРАВИЛО ПОЗЫВНОГО: вошёл в сеть — значит, ты и ЕСТЬ свой позывной в картотеке.
// Отдельной строки «ты (локально)» на сетевой доске НЕТ: своя строка подсвечивается
// меткой «ЭТО ТЫ». Локальная строка — только когда сети нет или вход не выполнен.
'use strict';
const LEADERS=(()=>{
  const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

  /* ---- локальное личное дело (если эта машина — цех) ---- */
  function localWorker(){
    try{
      const d=JSON.parse(localStorage.getItem('iskra512_v2')||'null');
      if(!d)return null;
      const lit=(d.owned||[]).filter(id=>['vol1','vol2','vol3','vol4','vol5','vol6','vol7','vol8','vol9','vol99','volМЭ'].includes(id)).length;
      return{nick:'ты (локально)',rating:d.rating||0,bytes:(d.totals&&d.totals.bytes)||0,
        programs:(d.fap||[]).length,awards:(d.medals&&d.medals.earned&&Object.keys(d.medals.earned).length)||0,
        literature:lit,local:true}
    }catch(e){return null}
  }

  const SEED_CODERS=[
    {nick:'ЗОЯ-КРУТОВА (учебн.)',rating:912,bytes:83411,programs:17,awards:9,literature:6},
    {nick:'МАШИНИСТ-ПЕТРОВ (учебн.)',rating:703,bytes:61288,programs:12,awards:6,literature:4},
    {nick:'СТАКАНОВ И. В. (учебн.)',rating:512,bytes:43992,programs:9,awards:4,literature:3},
  ];

  function table(host,rows,cols,sortKey,sortDir){
    rows=rows.slice();
    rows.sort((a,b)=>{const va=a[sortKey]||0,vb=b[sortKey]||0;return(va>vb?1:va<vb?-1:0)*sortDir});
    const host2=document.getElementById(host);
    host2.innerHTML='<table><thead><tr>'+cols.map(c=>'<th data-k="'+c[0]+'" class="'+(sortKey===c[0]?'sorted':'')+'">'+
      c[1]+(sortKey===c[0]?(sortDir<0?' ▼':' ▲'):'')+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(r=>'<tr'+(r.local?' class="me"':'')+'>'+cols.map(c=>{
        const v=r[c[0]]!=null?r[c[0]]:'—';
        const safe=(c[0]==='nick')?esc(String(v)):v;
        /* nickDisp — уже готовая разметка (подсветка «ЭТО ТЫ» своей строки в сети) */
        const td=(c[0]==='nick')?(r.nickDisp||'<b>'+safe+'</b>'):safe;
        return '<td>'+td+'</td>'}).join('')+'</tr>').join('')+'</tbody></table>';
    host2.querySelectorAll('th[data-k]').forEach(th=>th.onclick=()=>{
      if(sortKey===th.dataset.k)sortDir*=-1;else{sortKey=th.dataset.k;sortDir=-1}
      render()})}

  const CODER_COLS=[['nick','Товарищ'],['bytes','Байты'],['programs','Программы'],['awards','Награды'],['literature','Литература']];
  let cs={key:'bytes',dir:-1};

  async function render(){
    let coders=null,codNet=false,meNick=null,meIn=false;
    if(typeof NET!=='undefined'&&NET.available){
      const rc=await NET.leaderboard('coders');
      if(rc.ok){coders=rc.data||[];codNet=true;
        /* позывной берём только при живой сетевой доске: нет доски — нет и правил позывного */
        const me=NET.me();
        if(me.ok&&me.data&&me.data.nick)meNick=me.data.nick}
    }
    if(!coders)coders=SEED_CODERS.slice();
    const lw=localWorker();
    if(meNick){
      /* В СЕТИ ПОД ПОЗЫВНЫМ: ты — это твой ник в картотеке, дубликата «ты (локально)»
         на доске не бывает. Своя строка подсвечивается, чужие не трогаются. */
      coders=coders.map(r=>{
        if(r.nick!==meNick)return r;
        meIn=true;
        return Object.assign({},r,{local:true,
          nickDisp:'<b>'+esc(r.nick)+'</b> <span class="metag">ЭТО ТЫ</span>'})});
    }else if(lw){
      coders=[lw].concat(coders.filter(r=>r.nick!==lw.nick));
    }
    const st=document.getElementById('codStat');
    st.textContent=codNet?'сеть: Supabase':'локальный режим';
    st.className='status '+(codNet?'on':'off');
    const mn=document.getElementById('meNote');
    if(mn){ /* вошёл, но в сотню не попал (доска отдаёт топ-100) — честно сказать об этом */
      if(meNick&&!meIn){mn.hidden=false;
        mn.textContent='Ты в сети как '+meNick+' — в сотню доски пока не попал: копай, товарищ!'}
      else mn.hidden=true}
    table('codTable',coders,CODER_COLS,cs.key,cs.dir);
  }
  document.readyState==='loading'?document.addEventListener('DOMContentLoaded',render):render();
  setInterval(render,(typeof NET!=='undefined'&&NET.available)?5000:30000);
  return{render};
})();
