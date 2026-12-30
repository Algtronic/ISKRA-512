//==== РУКОВОДСТВО: СПРАВОЧНИК КОМАНД ЭВМ 8086 ====
// Справочник пуст до первой команды: набил команду — она (единожды)
// встала в справочник с назначением. Все данные всегда открыты — кто из.
'use strict';
const MANUAL=[
 {hdr:'Регистры'},
 {nm:'AX · AL · AH',ds:'Аккумулятор. AL — младший байт, AH — старший. Вывод символа и арифметика идут через него.'},
 {nm:'BX · BL · BH',ds:'База: обычно хранит адрес данных (по умолчанию в паре с DS).'},
 {nm:'CX · CL · CH',ds:'Счётчик циклов и строковых операций (LOOP, REP).'},
 {nm:'DX · DL · DH',ds:'Регистр данных: номер функции печати, порт ввода-вывода.'},
 {nm:'SP',ds:'Указатель стека. PUSH кладёт, POP снимает.'},
 {nm:'BP',ds:'Указатель кадра стека: доступ к параметрам через [BP+смещение].'},
 {nm:'SI · DI',ds:'Индексы источника и приёмника в строковых командах.'},
 {nm:'IP',ds:'Указатель команд: адрес следующей инструкции.'},
 {hdr:'Флаги'},
 {nm:'CF · ZF · SF · OF · PF · DF',ds:'Перенос, ноль, знак, переполнение, чётность, направление строки. По ним прыгают условные переходы.'},
 {hdr:'Пересылка данных'},
 {nm:'MOV',ds:'Переслать: MOV AL, 41h · MOV AX, BX · MOV [BX], AL · MOV [число], AX.'},
 {nm:'LEA',ds:'Взять адрес: LEA BX, [SI+4] — в BX попадает сам адрес, а не содержимое.'},
 {nm:'XCHG',ds:'Обменять два операнда: XCHG AX, BX.'},
 {nm:'XLAT',ds:'Перевод байта по таблице: AL = DS:[BX + AL].'},
 {nm:'CBW · CWD',ds:'Расширить байт до слова (AL→AX) и слово до двойного (AX→DX:AX) со знаком — перед делением.'},
 {hdr:'Арифметика'},
 {nm:'ADD · ADC',ds:'Сложить; ADC — с учётом переноса.'},
 {nm:'SUB · SBB',ds:'Вычесть; SBB — с учётом заёма.'},
 {nm:'CMP',ds:'Сравнить (вычесть без записи результата) — только флаги. Ставится перед условным переходом.'},
 {nm:'INC · DEC',ds:'Увеличить / уменьшить на 1. Флаги, кроме переноса, ставятся.'},
 {nm:'NEG',ds:'Сменить знак операнда (0 − операнд).'},
 {nm:'MUL · IMUL',ds:'Умножение беззнаковое / со знаком. Результат — в AX (или DX:AX).'},
 {nm:'DIV · IDIV',ds:'Деление беззнаковое / со знаком. Частное — в AL/AX, остаток — в AH/DX. Деление на ноль — авария.'},
 {nm:'AAM · AAD',ds:'Коррекция BCD после умножения и перед делением.'},
 {hdr:'Логика'},
 {nm:'AND · OR · XOR',ds:'Поразрядно: И, ИЛИ, исключающее ИЛИ. XOR AL, AL обнуляет регистр.'},
 {nm:'NOT',ds:'Инверсия всех бит операнда.'},
 {nm:'TEST',ds:'Как AND, но результат не записывается — только флаги.'},
 {hdr:'Сдвиги и повороты'},
 {nm:'SHL · SHR · SAR',ds:'Сдвиг влево / вправо / арифметический вправо (знак сохраняется). Счёт — CL или 1.'},
 {nm:'ROL · ROR · RCL · RCR',ds:'Циклический сдвиг байтовой окружности; RCL/RCR вращают через флаг переноса.'},
 {hdr:'Переходы и циклы'},
 {nm:'JMP',ds:'Безусловный прыжок на адрес.'},
 {nm:'JE/JZ · JNE/JNZ',ds:'Прыгнуть, если равно (ZF=1) / не равно (ZF=0).'},
 {nm:'JB/JAE · JBE/JA',ds:'Ниже / не ниже / ниже-или-равно / выше — по беззнаковому CF/ZF.'},
 {nm:'JS · JNS · JO · JNO',ds:'По знаку (SF) и переполнению (OF).'},
 {nm:'JL/JGE · JLE/JG',ds:'Сравнение чисел со знаком: меньше / больше-или-равно и т. д.'},
 {nm:'LOOP · LOOPZ · LOOPNZ',ds:'CX уменьшить и прыгнуть, пока CX ≠ 0 (Z/NZ — ещё и по ZF).'},
 {nm:'JCXZ',ds:'Прыгнуть, если CX уже ноль (до первого шага цикла).'},
 {nm:'CALL · RET',ds:'Пойти в подпрограмму (адрес возврата — в стек) и вернуться из неё.'},
 {nm:'IRET · INTO · INT 3',ds:'Выход из прерывания; INTO — по переполнению; INT 3 — точка останова.'},
 {hdr:'Стек'},
 {nm:'PUSH · POP',ds:'Положить слово в стек / снять слово со стека.'},
 {nm:'PUSHA · POPA',ds:'Сохранить / восстановить сразу все общие регистры.'},
 {nm:'PUSHF · POPF',ds:'Сохранить / восстановить слово флагов.'},
 {hdr:'Строковые операции'},
 {nm:'MOVSB · MOVSW',ds:'Переслать байт/слово: DS:[SI] → ES:[DI], SI и DI шагают по DF.'},
 {nm:'STOSB · STOSW',ds:'Заполнить: AL/AX → ES:[DI].'},
 {nm:'LODSB · LODSW',ds:'Загрузить: DS:[SI] → AL/AX.'},
 {nm:'CMPSB · SCASB',ds:'Сравнить строки / искать байт: результат — во флагах.'},
 {nm:'REP · REPNE',ds:'Повторять строковую команду CX раз (REPNE — пока не совпадёт).'},
 {hdr:'Флаги и процессор'},
 {nm:'CLC · STC · CMC',ds:'Сбросить / поставить / инвертировать флаг переноса CF.'},
 {nm:'CLD · STD',ds:'Направление строк: вперёд / назад (DF).'},
 {nm:'CLI · STI',ds:'Запретить / разрешить прерывания (IF).'},
 {nm:'SAHF · LAHF',ds:'Флаги → AH и AH → флаги.'},
 {nm:'NOP · HLT · WAIT',ds:'Ничего не делать / остановиться / ждать. В коде NOP выравнивает адреса.'},
 {nm:'IN · OUT',ds:'Обмен с портом ввода-вывода. На стенде чтение порта даёт ноль.'},
 {hdr:'Прерывания стенда'},
 {nm:'INT',ds:'Программное прерывание: обращение к DOS/BIOS. INT 21h — DOS: AH=01h ввод с эхом, 02h символ из DL, 06h прямой консольный ввод-вывод, 07h/08h ввод без эха, 09h строка DS:DX до «$», 0Ah строка в DS:DX, 4Ch выход с кодом AL. INT 20h — завершить программу (честный выход по RET на адрес 0). INT 10h: 0Eh телетайп, 13h строка ES:BP длиной CX. INT 16h: ожидание/проверка клавиши. INT 29h — быстрый вывод AL.'},
];
const MANUAL_ВСЕГО=MANUAL.filter(a=>a.nm).length;

/* ---- справочник пуст, пока не набил команд: каждая новая команда твоего кода ----
   ---- встаёт в справочник (уникально) вместе с назначением. Состояние хранится. ---- */
let manualUnlocked=new Set();
const manualSerialize=()=>[...manualUnlocked];
function manualRestore(a){manualUnlocked=new Set(Array.isArray(a)?a:[])}
function mnemEntry(m){
  return MANUAL.find(a=>a.nm&&a.nm.trim()===m)||MANUAL.find(a=>a.nm&&a.nm.split(/[·/]\s*/).map(t=>t.trim()).includes(m))}
function unlockManual(bytes){
  let changed=false,pc=0;
  while(pc<bytes.length){
    const ins=decode(i=>bytes[i],pc,bytes.length,0x100);
    const words=ins.text.replace(/^(ES|CS|SS|DS):\s*/,'').split(/[\s,]+/).filter(Boolean);
    if(words[0]==='REP'||words[0]==='REPNE'||words[0]==='LOCK'){
      const add2=m=>{if(m&&!manualUnlocked.has(m)){manualUnlocked.add(m);changed=true}};
      add2(words[0]);add2(words[1])}
    else if(words[0]&&!manualUnlocked.has(words[0])){manualUnlocked.add(words[0]);changed=true}
    pc+=Math.max(1,ins.len)}
  return changed}
function renderManual(){
  const menu=$('manMenu');menu.innerHTML='';
  const pre=document.createElement('div');pre.className='ach-hdr';
  pre.textContent='Справочник команд ЭВМ 8086 · открыто '+manualUnlocked.size+' из '+MANUAL_ВСЕГО+' · пополняется твоим кодом';
  menu.appendChild(pre);
  if(!manualUnlocked.size){const d=document.createElement('div');d.className='row';
    d.innerHTML='<span class="meta">Справочник пуст. Набей программу — каждая новая команда встанет сюда с назначением.</span>';
    menu.appendChild(d);return}
  const shown=new Set(),unknown=[];
  manualUnlocked.forEach(m=>{const e=mnemEntry(m);if(e)shown.add(e.nm);else unknown.push(m)});
  MANUAL.forEach(a=>{if(a.hdr||!a.nm||!shown.has(a.nm))return;
    const d=document.createElement('div');d.className='ach-item';
    d.innerHTML='<span><span class="nm">'+esc(a.nm)+'</span><span class="ds">'+esc(a.ds)+'</span></span>';
    menu.appendChild(d)});
  unknown.forEach(m=>{ // команды вне классического справочника
    const d=document.createElement('div');d.className='ach-item';
    d.innerHTML='<span><span class="nm">'+esc(m)+'</span><span class="ds">Команда из твоего кода. Назначение — на стенде: приёмка только запуском.</span></span>';
    menu.appendChild(d)})}
