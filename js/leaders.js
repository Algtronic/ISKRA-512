//==== ДОСКА ПОЧЁТА ЗАВОДА: байты / программы / награды / литература ====
// Только завод. Доска особого отдела ГБ («ТАБЛИЦА ГБ») живёт в curator.html —
// логики не пересекаются: этот файл не знает ни KGB, ни допросов, и завод
// работает без файлов ГБ (хвостов нет).
// В сети — kgb_leaderboard('coders'); локально — личное дело из localStorage
// этой машины плюс учебные записи «(учебн.)», чтобы доска не стояла пустой.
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
        return '<td>'+(c[0]==='nick'?'<b>'+safe+'</b>':safe)+'</td>'}).join('')+'</tr>').join('')+'</tbody></table>';
    host2.querySelectorAll('th[data-k]').forEach(th=>th.onclick=()=>{
      if(sortKey===th.dataset.k)sortDir*=-1;else{sortKey=th.dataset.k;sortDir=-1}
      render()})}

  const CODER_COLS=[['nick','Товарищ'],['bytes','Байты'],['programs','Программы'],['awards','Награды'],['literature','Литература']];
  let cs={key:'bytes',dir:-1};

  async function render(){
    let coders,codNet=false;
    if(typeof NET!=='undefined'&&NET.available){
      const rc=await NET.leaderboard('coders');
      if(rc.ok){coders=rc.data||[];codNet=true}
    }
    if(!coders)coders=SEED_CODERS.slice();
    const lw=localWorker();
    if(lw)coders=[lw].concat(coders.filter(r=>r.nick!==lw.nick));
    const st=document.getElementById('codStat');
    st.textContent=codNet?'сеть: Supabase':'локальный режим';
    st.className='status '+(codNet?'on':'off');
    table('codTable',coders,CODER_COLS,cs.key,cs.dir);
  }
  document.readyState==='loading'?document.addEventListener('DOMContentLoaded',render):render();
  setInterval(render,(typeof NET!=='undefined'&&NET.available)?5000:30000);
  return{render};
})();
