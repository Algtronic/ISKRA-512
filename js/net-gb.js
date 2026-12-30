//==== ЗАВОДСКАЯ СЕТЬ · API ОСОБОГО ОТДЕЛА ГБ (надстройка над net.js) ====
// Файл ОСОБОГО ОТДЕЛА: подгружается только вместе с ГБ (после js/net.js).
// Добавляет к объекту NET методы допросов, рапортов, снятий, расстрелов и опроса
// состояния. Завод эти методы не вызывает: вырежь весь особый отдел (вместе с этим
// файлом) — заводская часть сети не заметит. Единственная точка стыка — шлюз
// NET.rpcCall из net.js; сами вызовы идут в серверные функции sql/gb-init.sql.
'use strict';
(function(){
  if(typeof NET==='undefined')return; // нет сети — нет и надстройки
  const call=NET.rpcCall;

  /* --- API ГБ --- */
  NET.sessions=()=>call('kgb_sessions');          // живые смены трудящихся (только метрики!)
  NET.interrogate=p=>call('kgb_interrogate',p);   // допрос подопечного (окно/ранг считает сервер)
  NET.raport=p=>call('kgb_raport',p);             // рапорт трудящегося (сквозь проверку)
  NET.miss=p=>call('kgb_miss',p);                 // срыв нормы: снятие по званию (сервер считает)
  NET.execute=p=>call('kgb_execute',p);           // расстрел: порог/звание проверяет сервер
  NET.appeal=p=>call('kgb_appeal',p);             // протест в партком
  NET.poll=()=>call('kgb_poll');                  // свой допрос + состояние (жив/расстрелян)
  NET.curatorRating=()=>{const m=NET.me();return m.ok?(m.data.curator_rating||0):0};
  NET.isCurator=()=>{const m=NET.me();return!!(m.ok&&m.data.role==='curator')};
})();
