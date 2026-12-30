//==== ИДЕОЛОГИЧЕСКАЯ ВИТРИНА · МЕДАЛИ · ЛИЧНЫЕ ОТЛИЧИЯ ====
// Торговый ряд переименован: это не лавка, а идеологическая витрина.
// Закалка растёт по 1 за верную приёмку (×1→×2→…→×512) и обнуляется после смены —
// цены подняты соответствующе (×1000 против черновика: ×100 — и пионеры скупали
// всю идеологию до обеда).
// Тома идут в порядке выхода работ; одиночные тома, дублирующие финальный сборник,
// из витрины убраны — вместо них Манифест (Э1) и архивы классиков.
'use strict';
const SHOP=[
 {id:'volЭ1',vol:'Э1',nm:'Манифест Коммунистической партии — К. Маркс и Ф. Энгельс (1848)',ds:'Программный документ Союза коммунистов. Локальный текст, читается прямо в комплексе.',price:15000},
 {id:'vol23',vol:'Т23',nm:'Том 23 — Три источника и три основные составные части марксизма (1913)',ds:'Краткий свод основ учения. Локальный текст, читается в комплексе.',price:20000},
 {id:'vol31',vol:'Т31',nm:'Том 31 — О задачах пролетариата в данной революции. Апрельские тезисы (1917)',ds:'Тезисы 1917 года. Локальный текст, читается в комплексе.',price:15000},
 {id:'vol33',vol:'Т33',nm:'Том 33 — Государство и революция (1917)',ds:'Учение марксизма о государстве. Полный локальный текст.',price:60000},
 {id:'vol34',vol:'Т34',nm:'Том 34 — Грозящая катастрофа и как с ней бороться (1917)',ds:'Экономика на переломе, 1917. Локальный текст.',price:25000},
 {id:'vol36',vol:'Т36',nm:'Том 36 — Очередные задачи Советской власти (1918)',ds:'Программа строительства, 1918. Локальный текст.',price:35000},
 {id:'vol99',link:1,nm:'Полное собрание сочинений Ленина — все 55 томов (финальный сборник)',ds:'Весь Ленин в открытом архиве marxists.org (нужна сеть). Тома витрины входят в сборник, поэтому дубли не продаём.',price:55000},
 {id:'volМЭ',link:1,nm:'Архив Маркса и Энгельса — открытый доступ',ds:'Сочинения классиков в открытом архиве marxists.org (нужна сеть).',price:45000},
 {id:'flag',nm:'Флаг над цехом',ds:'Настоящий флаг СССР (из открытого архива Викисклада) поднимется над шапкой цеха и начнёт волноваться за выполнение плана.',price:100000},
 {id:'order',nm:'Орден Ленина',ds:'Высшее отличие. Звезда встанет в шапку цеха — к вождям, над лозунгом.',price:500000},
];

/* ---- медали: не продаются, зарабатываются ---- */
const MEDALS=[
 {id:'hero_truda',ic:'⚒',nm:'Герой Труда',ds:'Норма смены — 512 КБ — накопать нереально. Накопал 512 КБ — ВОТ ОН УДАРНИК ТРУДА.',chk:c=>c.event==='shiftEnd'&&c.shift&&c.shift.bytes>=NORM_BYTES},
 {id:'krasny_oktyabr',ic:'★',nm:'Красный Октябрь',ds:'Закрыть смену, программа которой выполнилась на стенде.',chk:c=>c.event==='shiftEnd'&&c.shift&&c.shift.programOk},
 {id:'udarnik',ic:'✊',nm:'Ударник коммунистического труда',ds:'Закрыть смену с итогом 1024 очка и выше.',chk:c=>c.event==='shiftEnd'&&c.shift&&c.shift.score>=1024},
 {id:'ord_znam',ic:'♛',nm:'Орден Трудового Красного Знамени',ds:'Довести закалку до ×64.',chk:c=>streak.best>=64},
 {id:'ord_lenina_m',ic:'☆',nm:'Орден Ленина',ds:'Довести закалку до ×512. Дальше любая проверка даёт столько.',chk:c=>streak.best>=512},
 {id:'med_otlichie',ic:'✚',nm:'Медаль «За трудовое отличие»',ds:'10 000 ударов по станку за всю биографию.',chk:c=>totals.clicks>=10000},
 {id:'veteran',ic:'⚑',nm:'Медаль «Ветеран битового труда»',ds:'Закрыть 10 смен.',chk:c=>totals.shifts>=10},
 {id:'gosfap_otl',ic:'⬢',nm:'Отличник ГосФАП',ds:'Сдать 10 кусков в ГосФАП.',chk:c=>fap.length>=10},
 {id:'privet',ic:'☺',nm:'«ПРИВЕТ, МИР!»',ds:'Вывести «ПРИВЕТ, МИР!» настоящей программой на ЭВМ 8086 (см. Примеры).',chk:c=>/ПРИВЕТ/.test(c.out2||'')},
];
let medals=new Set();
const medalNames=()=>[...medals];
const medalsSerialize=()=>[...medals];
function medalsRestore(a){medals=new Set(Array.isArray(a)?a:[])}
function checkMedals(ctx){
  MEDALS.forEach(m=>{if(medals.has(m.id))return;
    let ok=false;try{ok=m.chk(ctx||{})}catch(e){}
    if(ok){medals.add(m.id);fanfare();
      showMsg('★ МЕДАЛЬ · ЛИЧНОЕ ДЕЛО ОПОЛНЕНО',m.nm,m.ds,'');
      mirReact('medal');renderShopMenu();save()}})}

/* ---- читалка томов ---- */
const томАвтор=ключ=>ключ==='Э1'?'К. Маркс и Ф. Энгельс':'В. И. Ленин';
function читатьТом(ключ){
  const т=ТОМА_ТЕКСТЫ[ключ];if(!т)return;
  const об=document.createElement('div');об.id='tread';
  об.innerHTML='<div class="tread-box"><button class="tclose">✕ ЗАКРЫТЬ</button><h3>'+esc(ТОМА_НАЗВАНИЯ[ключ]||('Том '+ключ))+'</h3>'+
    '<div class="tsub">'+томАвтор(ключ)+' · текст из открытого архива marxists.org, выгружен локально</div>'+
    '<div class="tx">'+esc(т)+'</div></div>';
  document.body.appendChild(об);
  const зак=()=>об.remove();
  об.querySelector('.tclose').onclick=зак;
  об.addEventListener('mousedown',e=>{if(e.target===об)зак()});
  const кд=e=>{if(e.key==='Escape'){зак();document.removeEventListener('keydown',кд)}};
  document.addEventListener('keydown',кд)}

/* ---- открытые архивы marxists.org: нажатие открывает вкладку в любом состоянии (доступ свободный) ---- */
function openArch(it){const ref=ТОМА_ССЫЛКИ[it.id];const url=ref&&ref[1];if(!url)return;
  const w=window.open(url,'_blank','noopener');
  if(!w)showMsg('ВКЛАДКА ПРИДЕРЖАНА МАШИНОЙ','Архив не открылся: новые вкладки задержаны',
    'Разреши открытие вкладок для этой страницы и нажми ещё раз — либо открывай строку «ОТКРЫТЬ В АРХИВЕ».','')}

/* ---- витрина ---- */
function renderShopMenu(){
  const menu=$('shopMenu');menu.innerHTML='';
  const h=document.createElement('div');h.className='ach-hdr';h.textContent='Медали и отличия · зарабатываются трудом · нажатие — регламент';
  menu.appendChild(h);
  MEDALS.forEach(m=>{const d=document.createElement('div');d.className='medal'+(medals.has(m.id)?'':' lk');
    d.title='Нажмите — регламент отличия';
    d.innerHTML='<span class="ic">'+m.ic+'</span><span><span class="nm">'+esc(m.nm)+'</span><span class="ds">'+esc(m.ds)+'</span></span>';
    d.onclick=()=>openMedalView(m,medals.has(m.id));
    menu.appendChild(d)});
  const h2=document.createElement('div');h2.className='ach-hdr';h2.textContent='Витрина · валюта — баллы соцрейтинга';
  menu.appendChild(h2);
  SHOP.forEach(it=>{const d=document.createElement('div');d.className='row';const own=owned.has(it.id);
    d.innerHTML='<div class="rt"><span class="nm">'+esc(it.nm)+'</span>'+
      (own?'<span class="owned-mark">✓ В ЛИЧНОМ ДЕЛЕ</span>':'<span class="price">★ '+it.price+'</span>')+'</div>'+
      '<span class="meta">'+esc(it.ds)+'</span>'+
      (own?'<div class="btns"></div>':'<div class="btns"><button data-buy="'+it.id+'">КУПИТЬ</button></div>');
    const кн=d.querySelector('.btns');
    if(own&&it.vol){const b=document.createElement('button');b.textContent='ЧИТАТЬ';b.onclick=()=>читатьТом(it.vol);кн.appendChild(b)}
    if(it.link){const a=document.createElement('a');a.href=ТОМА_ССЫЛКИ[it.id][1];a.target='_blank';a.rel='noopener';
      a.style.cssText='color:var(--org);font-size:10px';a.textContent='ОТКРЫТЬ В АРХИВЕ'+(own?'':' · открытый доступ');кн.appendChild(a)}
    if(own&&it.id==='flag'){const b=document.createElement('button');b.textContent='ПОКАЗАТЬ';b.onclick=()=>openImage(IMG.FLAG,'Флаг Союза ССР — сияет над цехом за выполнение плана');кн.appendChild(b)}
    if(own&&it.id==='order'){const b=document.createElement('button');b.textContent='ПОКАЗАТЬ';b.onclick=()=>openOrderView();кн.appendChild(b)}
    if(it.link){d.title='Архив откроется в новой вкладке';d.style.cursor='pointer';
      d.addEventListener('click',e=>{if(e.target.closest('a,button'))return;openArch(it)})}
    menu.appendChild(d)});
  menu.querySelectorAll('[data-buy]').forEach(b=>b.onclick=()=>{
    const it=SHOP.find(x=>x.id===b.dataset.buy);
    if(rating<it.price){showMsg('ГОСКОМТОРГ · ОТКАЗ','НЕДОСТАТОЧНО БАЛЛОВ СОЦРЕЙТИНГА','Требуется: '+it.price+', имеется: '+rating+'. Закалка ×512 ещё никем не отменена, трудись, товарищ.','brak');return}
    rating-=it.price;owned.add(it.id);renderRating();renderOwned();renderShopMenu();save();
    mirReact('buy');
    showMsg('ИДЕОЛОГИЧЕСКАЯ ВИТРИНА · ПРОДАНО',esc(it.nm),'Проверка качества товара отменена комиссией по мелкой торговле.','');
    if(it.vol)читатьТом(it.vol)})}
function renderOwned(){
  $('flagBox').classList.toggle('wavy',owned.has('flag'));
  $('flagImg').src=IMG.FLAG;$('flagImg').classList.toggle('hidden',!owned.has('flag'));
  $('orderBadge').classList.toggle('hidden',!owned.has('order'));
  const sh=$('shelf'),items=[];
  SHOP.forEach(it=>{if(owned.has(it.id))items.push(it)});
  sh.innerHTML=items.map(it=>'<span class="shelf-item" data-shelf="'+it.id+'">'+esc(it.nm)+'</span>').join('');
  sh.classList.toggle('hidden',!items.length);
  sh.querySelectorAll('[data-shelf]').forEach(s=>s.onclick=()=>{
    const it=SHOP.find(x=>x.id===s.dataset.shelf);
    if(it&&it.vol)читатьТом(it.vol);
    else if(it&&it.id==='flag')openImage(IMG.FLAG,'Флаг Союза ССР — сияет над цехом за выполнение плана');
    else if(it&&it.id==='order')openOrderView()})}
