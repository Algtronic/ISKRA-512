//==== ЯДРО АССЕМБЛЕРА: декодер 8086 + эмулятор + DOS-кодировка + примеры ====
// Файл извлечён из прототипа почти дословно (это проверенный код).
// Снаружи (в других файлах) используются: decode, Emu, hex2, hex4, s8v, s16v, it16,
// cp866s, cp866б, DEMOS, countInstr, CRASH_RE.
'use strict';
//==== CORE START ====
'use strict';
const R8=['AL','CL','DL','BL','AH','CH','DH','BH'];
const R16=['AX','CX','DX','BX','SP','BP','SI','DI'];
const SREGS=['ES','CS','SS','DS'];
const GRP1=['ADD','OR','ADC','SBB','AND','SUB','XOR','CMP'];
const JCCN=['JO','JNO','JB','JAE','JE','JNE','JBE','JA','JS','JNS','JP','JNP','JL','JGE','JLE','JG'];
const SHFN=['ROL','ROR','RCL','RCR','SHL','SHR','SAL','SAR'];
const PAR=(()=>{const t=new Uint8Array(256);for(let i=0;i<256;i++){let p=0,x=i;while(x){p^=x&1;x>>=1}t[i]=p?0:1}return t})();
function hex2(n){return (n&0xFF).toString(16).toUpperCase().padStart(2,'0')+'h'}
function hex4(n){return (n&0xFFFF).toString(16).toUpperCase().padStart(4,'0')+'h'}
function s8v(v){return (v<<24)>>24}
function s16v(v){return (v<<16)>>16}
function it16(v){return v>0x7FFF?String(s16v(v)):hex4(v)}
const RMBASE=['BX+SI','BX+DI','BP+SI','BP+DI','SI','DI','BP','BX'];
function rmTxt(m){
  if(m.mod===3)return (m.size===16?R16:R8)[m.rm];
  if(m.mod===0&&m.rm===6)return '['+hex4(m.disp)+']';
  if(m.mod===0)return '['+RMBASE[m.rm]+']';
  if(m.mod===2)return '['+RMBASE[m.rm]+(m.disp?'+'+hex4(m.disp):'')+']';
  const d=s8v(m.disp);
  return '['+RMBASE[m.rm]+(d===0?'':(d<0?'-'+hex2(-d):'+'+hex2(d)))+']';
}
// Декодер: единая точка правды для дизассемблера и эмулятора.
// get(i) — байт по индексу (для эмулятора абсолютный, для UI относительный), end — граница.
function decode(get,pc,end,base){
  const oob=o=>o>=end;
  const rd8=o=>get(o)&0xFF;
  const rd16=o=>get(o)|(get(o+1)<<8);
  let p=pc,pref='',rep=null;
  for(;;){
    if(p>=end)return{tag:'pending',len:Math.max(1,end-pc),text:pref||''};
    const v=get(p);
    if(v===0x26||v===0x2E||v===0x36||v===0x3E){pref=SREGS[(v>>3)&3]+': ';p++;continue}
    if(v===0xF0){pref+='LOCK ';p++;continue}
    if(v===0xF3){rep='rep';pref+='REP ';p++;continue}
    if(v===0xF2){rep='repne';pref+='REPNE ';p++;continue}
    break;
  }
  const op=get(p),q=p+1;
  const pend=name=>({tag:'pending',len:Math.max(1,end-pc),text:name+' <?>'});
  const R=(s,i)=>({t:'r',s,r:i,txt:(s===16?R16:R8)[i]});
  function modrmAt(sq,size){
    if(sq>=end)return null;
    const mv=get(sq),m={mod:mv>>6,reg:(mv>>3)&7,rm:mv&7,size,disp:0};
    const dn=m.mod===1?1:(m.mod===2?2:((m.mod===0&&m.rm===6)?2:0));
    if(sq+1+dn>end)return null;
    if(dn===1)m.disp=rd8(sq+1);else if(dn===2)m.disp=rd16(sq+1);
    m.nxt=sq+1+dn;m.txt=rmTxt(m);
    return m;
  }
  const M=s=>{const m=modrmAt(q,s);return m};
  const OM=m=>m.mod===3?{t:'r',s:m.size,r:m.rm,txt:m.txt}:{t:'m',s:m.size,ea:m,txt:m.txt};
  const SZP=m=>m.mod===3?'':(m.size===8?'BYTE ':'WORD ');
  let o=null; // инструкция
  if(op===0x0F)return{tag:'db',len:1,text:'DB '+hex2(op)+' ; 0Fh'};
  if(op<0x40){ // семейство ALU 00-3F
    const gi=op>>3,lo=op&7,g=GRP1[gi],k=g.toLowerCase();
    if(lo<=5){
      if(lo===4){if(oob(q))return pend(g+' AL,');o={tag:'alu',kind:k,store:g!=='CMP',a:R(8,0),b:{t:'i',s:8,v:rd8(q)},len:2,text:pref+g+' AL, '+hex2(rd8(q))};return o}
      if(lo===5){if(oob(q+1))return pend(g+' AX,');o={tag:'alu',kind:k,store:g!=='CMP',a:R(16,0),b:{t:'i',s:16,v:rd16(q)},len:3,text:pref+g+' AX, '+it16(rd16(q))};return o}
      const s=(lo&1)?16:8,m=M(s);if(!m)return pend(g);
      const rO=R(s,m.reg),mo=OM(m);
      const [a,b]=lo<2?[mo,rO]:[rO,mo];
      o={tag:'alu',kind:k,store:g!=='CMP',a,b,len:m.nxt-pc,text:pref+g+' '+a.txt+', '+b.txt};return o;
    }
    if(gi<=3){ // 06/07/0E/16/17/1E/1F — PUSH/POP сегментных
      o=lo===6?{tag:'push',len:1,a:{t:'i',s:16,v:0,txt:SREGS[gi]},text:pref+'PUSH '+SREGS[gi]}
              :{tag:'pop',len:1,a:{t:'s',s:16},text:pref+'POP '+SREGS[gi]};
      return o;
    }
    return{tag:'db',len:1,text:'DB '+hex2(op)};
  }
  if(op>=0x40&&op<=0x4F){const s=op<0x48?1:-1;o={tag:op<0x48?'inc':'dec',len:1,a:R(16,op&7),text:pref+(op<0x48?'INC ':'DEC ')+R16[op&7]};return o}
  if(op>=0x50&&op<=0x57){o={tag:'push',len:1,a:R(16,op&7),text:pref+'PUSH '+R16[op&7]};return o}
  if(op>=0x58&&op<=0x5F){o={tag:'pop',len:1,a:R(16,op&7),text:pref+'POP '+R16[op&7]};return o}
  if(op===0x60){o={tag:'pusha',len:1,text:pref+'PUSHA'};return o}
  if(op===0x61){o={tag:'popa',len:1,text:pref+'POPA'};return o}
  if(op===0x68){if(oob(q+1))return pend('PUSH');const v=rd16(q);o={tag:'push',len:3,a:{t:'i',s:16,v},text:pref+'PUSH '+it16(v)};return o}
  if(op===0x6A){if(oob(q))return pend('PUSH');const v=s8v(rd8(q))&0xFFFF;o={tag:'push',len:2,a:{t:'i',s:16,v},text:pref+'PUSH '+String(s8v(rd8(q)))};return o}
  if(op>=0x70&&op<=0x7F){if(oob(q))return pend(JCCN[op&15]);const rel=s8v(rd8(q));o={tag:'jcc',cc:op&15,len:2,target:(base+pc+2+rel)&0xFFFF,text:pref+JCCN[op&15]+' '+hex4((base+pc+2+rel)&0xFFFF)};return o}
  if(op===0x80||op===0x82){
    const m=M(8);if(!m)return pend('GRP1');
    if(m.nxt>=end)return pend('GRP1');
    const g=GRP1[m.reg],v=rd8(m.nxt);
    o={tag:'alu',kind:g.toLowerCase(),store:g!=='CMP',a:OM(m),b:{t:'i',s:8,v},len:m.nxt+1-pc,text:pref+g+' '+SZP(m)+m.txt+', '+hex2(v)};return o;
  }
  if(op===0x81){
    const m=M(16);if(!m)return pend('GRP1');
    if(m.nxt+1>=end)return pend('GRP1');
    const g=GRP1[m.reg],v=rd16(m.nxt);
    o={tag:'alu',kind:g.toLowerCase(),store:g!=='CMP',a:OM(m),b:{t:'i',s:16,v},len:m.nxt+2-pc,text:pref+g+' '+SZP(m)+m.txt+', '+it16(v)};return o;
  }
  if(op===0x83){
    const m=M(16);if(!m)return pend('GRP1');
    if(m.nxt>=end)return pend('GRP1');
    const g=GRP1[m.reg],raw=rd8(m.nxt),v=s8v(raw)&0xFFFF;
    o={tag:'alu',kind:g.toLowerCase(),store:g!=='CMP',a:OM(m),b:{t:'i',s:16,v},len:m.nxt+1-pc,text:pref+g+' '+SZP(m)+m.txt+', '+(raw>0x7F?String(s8v(raw)):hex2(raw))};return o;
  }
  if(op===0x84||op===0x85){
    const s=op===0x84?8:16,m=M(s);if(!m)return pend('TEST');
    const rO=R(s,m.reg);
    o={tag:'alu',kind:'test',store:false,a:OM(m),b:rO,len:m.nxt-pc,text:pref+'TEST '+m.txt+', '+rO.txt};return o;
  }
  if(op===0x86||op===0x87){
    const s=op===0x86?8:16,m=M(s);if(!m)return pend('XCHG');
    const rO=R(s,m.reg);
    o={tag:'xchg',len:m.nxt-pc,a:OM(m),b:rO,text:pref+'XCHG '+m.txt+', '+rO.txt};return o;
  }
  if(op>=0x88&&op<=0x8B){
    const w=op&1,s=w?16:8,m=M(s);if(!m)return pend('MOV');
    const rO=R(s,m.reg),mo=OM(m);
    o=op===0x88||op===0x89?{tag:'mov',len:m.nxt-pc,a:mo,b:rO,text:pref+'MOV '+mo.txt+', '+rO.txt}
                          :{tag:'mov',len:m.nxt-pc,a:rO,b:mo,text:pref+'MOV '+rO.txt+', '+mo.txt};
    return o;
  }
  if(op===0x8D){
    const m=M(16);if(!m)return pend('LEA');
    if(m.mod===3)return{tag:'db',len:1,text:'DB '+hex2(op)};
    const rO=R(16,m.reg);
    o={tag:'lea',len:m.nxt-pc,a:rO,b:{t:'m',s:16,ea:m,txt:m.txt},text:pref+'LEA '+rO.txt+', '+m.txt};return o;
  }
  if(op===0x8F){const m=M(16);if(!m)return pend('POP');o={tag:'pop',len:m.nxt-pc,a:OM(m),text:pref+'POP '+m.txt};return o}
  if(op===0x90){o={tag:'nop',len:1,text:pref+'NOP'};return o}
  if(op>=0x91&&op<=0x97){o={tag:'xchg',len:1,a:R(16,0),b:R(16,op&7),text:pref+'XCHG AX, '+R16[op&7]};return o}
  if(op===0x98){o={tag:'cbw',len:1,text:pref+'CBW'};return o}
  if(op===0x99){o={tag:'cwd',len:1,text:pref+'CWD'};return o}
  if(op===0x9B){o={tag:'nop',len:1,text:pref+'WAIT'};return o}
  if(op===0x9C){o={tag:'pushf',len:1,text:pref+'PUSHF'};return o}
  if(op===0x9D){o={tag:'popf',len:1,text:pref+'POPF'};return o}
  if(op===0x9E){o={tag:'sahf',len:1,text:pref+'SAHF'};return o}
  if(op===0x9F){o={tag:'lahf',len:1,text:pref+'LAHF'};return o}
  if(op>=0xA0&&op<=0xA3){
    if(oob(q+1))return pend('MOV');
    const v=rd16(q),w=op&1,s=w?16:8;
    const mo={t:'m',s,ea:{mod:0,reg:0,rm:6,disp:v,txt:'['+hex4(v)+']'},txt:'['+hex4(v)+']'};
    if(op===0xA0)o={tag:'mov',len:3,a:R(8,0),b:mo,text:pref+'MOV AL, '+mo.txt};
    else if(op===0xA1)o={tag:'mov',len:3,a:R(16,0),b:mo,text:pref+'MOV AX, '+mo.txt};
    else if(op===0xA2)o={tag:'mov',len:3,a:mo,b:R(8,0),text:pref+'MOV '+mo.txt+', AL'};
    else o={tag:'mov',len:3,a:mo,b:R(16,0),text:pref+'MOV '+mo.txt+', AX'};
    return o;
  }
  if(op>=0xA4&&op<=0xA7||op>=0xAA&&op<=0xAF){
    const names={0xA4:'MOVSB',0xA5:'MOVSW',0xA6:'CMPSB',0xA7:'CMPSW',0xAA:'STOSB',0xAB:'STOSW',0xAC:'LODSB',0xAD:'LODSW',0xAE:'SCASB',0xAF:'SCASW'};
    o={tag:'str',s:(op&1)?16:8,kind:names[op].slice(0,4).toLowerCase(),rep,len:1,text:pref+names[op]};return o;
  }
  if(op===0xA8){if(oob(q))return pend('TEST AL,');o={tag:'alu',kind:'test',store:false,a:R(8,0),b:{t:'i',s:8,v:rd8(q)},len:2,text:pref+'TEST AL, '+hex2(rd8(q))};return o}
  if(op===0xA9){if(oob(q+1))return pend('TEST AX,');o={tag:'alu',kind:'test',store:false,a:R(16,0),b:{t:'i',s:16,v:rd16(q)},len:3,text:pref+'TEST AX, '+it16(rd16(q))};return o}
  if(op>=0xB0&&op<=0xB7){if(oob(q))return pend('MOV '+R8[op&0x0F]+',');o={tag:'mov',len:2,a:R(8,op&7),b:{t:'i',s:8,v:rd8(q)},text:pref+'MOV '+R8[op&7]+', '+hex2(rd8(q))};return o}
  if(op>=0xB8&&op<=0xBF){if(oob(q+1))return pend('MOV '+R16[op&7]+',');o={tag:'mov',len:3,a:R(16,op&7),b:{t:'i',s:16,v:rd16(q)},text:pref+'MOV '+R16[op&7]+', '+it16(rd16(q))};return o}
  if(op===0xC0||op===0xC1){
    const s=op===0xC0?8:16,m=M(s);if(!m)return pend('SHIFT');
    if(m.nxt>=end)return pend('SHIFT');
    const n=rd8(m.nxt);
    o={tag:'shift',kind:SHFN[m.reg].toLowerCase(),a:OM(m),cnt:{v:n===1?'1':n},len:m.nxt+1-pc,text:pref+SHFN[m.reg]+' '+SZP(m)+m.txt+', '+(n===1?'1':hex2(n))};return o;
  }
  if(op===0xC2){if(oob(q+1))return pend('RET');o={tag:'retimm',a:{t:'i',s:16,v:rd16(q)},len:3,text:pref+'RET '+hex4(rd16(q))};return o}
  if(op===0xC3){o={tag:'ret',len:1,text:pref+'RET'};return o}
  if(op===0xC6||op===0xC7){
    const s=op===0xC6?8:16,m=M(s);if(!m)return pend('MOV');
    const im=s===8?1:2;
    if(m.nxt+im-1>=end)return pend('MOV');
    const v=s===8?rd8(m.nxt):rd16(m.nxt);
    o={tag:'mov',len:m.nxt+im-pc,a:OM(m),b:{t:'i',s,v},text:pref+'MOV '+SZP(m)+m.txt+', '+(s===8?hex2(v):it16(v))};return o;
  }
  if(op===0xCA){if(oob(q+1))return pend('RETF');o={tag:'retfimm',a:{t:'i',s:16,v:rd16(q)},len:3,text:pref+'RETF '+hex4(rd16(q))};return o}
  if(op===0xCB){o={tag:'retf',len:1,text:pref+'RETF'};return o}
  if(op===0xCC){o={tag:'int3',len:1,text:pref+'INT 3'};return o}
  if(op===0xCD){if(oob(q))return pend('INT ');o={tag:'int',a:{t:'i',s:8,v:rd8(q)},len:2,text:pref+'INT '+hex2(rd8(q))};return o}
  if(op===0xCE){o={tag:'into',len:1,text:pref+'INTO'};return o}
  if(op===0xCF){o={tag:'iret',len:1,text:pref+'IRET'};return o}
  if(op>=0xD0&&op<=0xD3){
    const s=(op&1)?16:8,m=M(s);if(!m)return pend('SHIFT');
    const byCl=op>=0xD2;
    o={tag:'shift',kind:SHFN[m.reg].toLowerCase(),a:OM(m),cnt:byCl?'cl':'1',len:m.nxt-pc,text:pref+SHFN[m.reg]+' '+SZP(m)+m.txt+', '+(byCl?'CL':'1')};return o;
  }
  if(op===0xD4){if(oob(q))return pend('AAM');o={tag:'aam',a:{t:'i',s:8,v:rd8(q)},len:2,text:pref+'AAM '+hex2(rd8(q))};return o}
  if(op===0xD5){if(oob(q))return pend('AAD');o={tag:'aad',a:{t:'i',s:8,v:rd8(q)},len:2,text:pref+'AAD '+hex2(rd8(q))};return o}
  if(op===0xD7){o={tag:'xlat',len:1,text:pref+'XLAT'};return o}
  if(op>=0xD8&&op<=0xDF)return{tag:'db',len:1,text:'DB '+hex2(op)+' ; FPU'};
  if(op>=0xE0&&op<=0xE3){
    if(oob(q))return pend('LOOP');
    const rel=s8v(rd8(q)),tgt=(base+pc+2+rel)&0xFFFF;
    const nm={0xE0:'LOOPNZ',0xE1:'LOOPZ',0xE2:'LOOP',0xE3:'JCXZ'}[op];
    o={tag:op===0xE3?'jcxz':'loop',kind:nm.toLowerCase(),len:2,target:tgt,text:pref+nm+' '+hex4(tgt)};return o;
  }
  if(op>=0xE4&&op<=0xE7){
    if(oob(q))return pend(op<0xE6?'IN':'OUT');
    const w=op&1,s=w?16:8;
    o=op<0xE6?{tag:'in',len:2,a:R(s,0),text:pref+'IN '+(w?'AX':'AL')+', '+hex2(rd8(q))}
             :{tag:'out',len:2,text:pref+'OUT '+hex2(rd8(q))+', '+(w?'AX':'AL')};
    return o;
  }
  if(op===0xE8){if(oob(q+1))return pend('CALL');const rel=s16v(rd16(q)),tgt=(base+pc+3+rel)&0xFFFF;o={tag:'call',len:3,target:tgt,text:pref+'CALL '+hex4(tgt)};return o}
  if(op===0xE9){if(oob(q+1))return pend('JMP');const rel=s16v(rd16(q)),tgt=(base+pc+3+rel)&0xFFFF;o={tag:'jmp',len:3,target:tgt,text:pref+'JMP '+hex4(tgt)};return o}
  if(op===0xEB){if(oob(q))return pend('JMP');const rel=s8v(rd8(q)),tgt=(base+pc+2+rel)&0xFFFF;o={tag:'jmp',len:2,target:tgt,text:pref+'JMP SHORT '+hex4(tgt)};return o}
  if(op>=0xEC&&op<=0xEF){
    const w=op&1,s=w?16:8;
    o=op<0xEE?{tag:'in',len:1,a:R(s,0),text:pref+'IN '+(w?'AX':'AL')+', DX'}:{tag:'out',len:1,text:pref+'OUT DX, '+(w?'AX':'AL')};
    return o;
  }
  if(op===0xF4){o={tag:'hlt',len:1,text:pref+'HLT'};return o}
  if(op===0xF5){o={tag:'cmc',len:1,text:pref+'CMC'};return o}
  if(op===0xF6||op===0xF7){
    const s=op===0xF6?8:16,m=M(s);if(!m)return pend('GRP3');
    const g=['TEST','TEST','NOT','NEG','MUL','IMUL','DIV','IDIV'][m.reg];
    const imSz=(m.reg<2)?(s===8?1:2):0;
    if(imSz&&m.nxt+imSz-1>=end)return pend('GRP3');
    const txt=SZP(m)+m.txt;
    if(m.reg<2){const v=s===8?rd8(m.nxt):rd16(m.nxt);
      o={tag:'alu',kind:'test',store:false,a:OM(m),b:{t:'i',s,v},len:m.nxt+imSz-pc,text:pref+'TEST '+txt+', '+(s===8?hex2(v):it16(v))};return o}
    o={tag:'grp3',kind:g.toLowerCase(),s,a:OM(m),len:m.nxt-pc,text:pref+g+' '+txt};return o;
  }
  if(op===0xF8){o={tag:'clc',len:1,text:pref+'CLC'};return o}
  if(op===0xF9){o={tag:'stc',len:1,text:pref+'STC'};return o}
  if(op===0xFA){o={tag:'cli',len:1,text:pref+'CLI'};return o}
  if(op===0xFB){o={tag:'sti',len:1,text:pref+'STI'};return o}
  if(op===0xFC){o={tag:'cld',len:1,text:pref+'CLD'};return o}
  if(op===0xFD){o={tag:'std',len:1,text:pref+'STD'};return o}
  if(op===0xFE){
    const m=M(8);if(!m)return pend('GRP4');
    if(m.reg>1)return{tag:'db',len:1,text:'DB '+hex2(op)};
    o={tag:m.reg?'dec':'inc',a:OM(m),len:m.nxt-pc,text:pref+(m.reg?'DEC ':'INC ')+SZP(m)+m.txt};return o;
  }
  if(op===0xFF){
    const m=M(16);if(!m)return pend('GRP5');
    const mo=OM(m);
    if(m.reg===0||m.reg===1){o={tag:m.reg?'dec':'inc',a:mo,len:m.nxt-pc,text:pref+(m.reg?'DEC ':'INC ')+SZP(m)+m.txt};return o}
    if(m.reg===2){o={tag:'callrm',len:m.nxt-pc,a:mo,text:pref+'CALL '+m.txt};return o}
    if(m.reg===4){o={tag:'jmprm',len:m.nxt-pc,a:mo,text:pref+'JMP '+m.txt};return o}
    if(m.reg===6){o={tag:'push',len:m.nxt-pc,a:mo,text:pref+'PUSH '+SZP(m)+m.txt};return o}
    return{tag:'db',len:1,text:'DB '+hex2(op)};
  }
  return{tag:'db',len:1,text:'DB '+hex2(op)};
}
//==== CORE END ====

//==== EMU START ====
class Emu{
  constructor(){this.mem=new Uint8Array(0x10000);this.r=new Uint16Array(8);this.f={};this.output='';this.keyQ=[];this.reset(null)}
  reset(bytes){
    this.mem.fill(0);this.r.fill(0);
    this.f={cf:0,zf:0,sf:0,of:0,pf:0,df:0,if_:1};
    this.output='';this.steps=0;this.halted=false;this.reason='';this.exitCode=null;
    this.used=new Set();this.usedInput=false;this.allFlags=false;this.hadOF=false;
    this.mem[0]=0xCD;this.mem[1]=0x20; // PSP: INT 20h — честный выход по RET на адрес 0
    if(bytes)for(let i=0;i<bytes.length&&i<0xFE00;i++)this.mem[0x100+i]=bytes[i];
    this.r[4]=0xFFFE;this.wr16(0xFFFE,0);this.IP=0x100;this.keyQ=[];
  }
  gr8(i){return i<4?this.r[i]&0xFF:this.r[i-4]>>8}
  sr8(i,v){if(i<4)this.r[i]=(this.r[i]&0xFF00)|(v&0xFF);else this.r[i-4]=(this.r[i-4]&0xFF)|((v&0xFF)<<8)}
  gr16(i){return this.r[i]}
  sr16(i,v){this.r[i]=v&0xFFFF}
  rd8(a){return this.mem[a&0xFFFF]}
  wr8(a,v){this.mem[a&0xFFFF]=v&0xFF}
  rd16(a){return this.mem[a&0xFFFF]|(this.mem[(a+1)&0xFFFF]<<8)}
  wr16(a,v){this.mem[a&0xFFFF]=v&0xFF;this.mem[(a+1)&0xFFFF]=(v>>8)&0xFF}
  eaAddr(ea){let x;
    switch(ea.rm){
      case 0:x=this.r[3]+this.r[6];break;case 1:x=this.r[3]+this.r[7];break;
      case 2:x=this.r[5]+this.r[6];break;case 3:x=this.r[5]+this.r[7];break;
      case 4:x=this.r[6];break;case 5:x=this.r[7];break;
      case 6:x=(ea.mod===0)?0:this.r[5];break;case 7:x=this.r[3];break;
    }
    return (x+ea.disp)&0xFFFF;
  }
  rop(o){if(o.t==='r')return o.s===16?this.gr16(o.r):this.gr8(o.r);
    if(o.t==='m'){const a=this.eaAddr(o.ea);return o.s===16?this.rd16(a):this.rd8(a)}
    return o.v&(o.s===16?0xFFFF:0xFF)}
  wop(o,v){if(o.t==='r'){o.s===16?this.sr16(o.r,v):this.sr8(o.r,v)}
    else if(o.t==='m'){const a=this.eaAddr(o.ea);o.s===16?this.wr16(a,v):this.wr8(a,v)}}
  setZSP(res,size){const mk=size===16?0xFFFF:0xFF;res&=mk;
    this.f.zf=res===0?1:0;this.f.sf=(res&(size===16?0x8000:0x80))?1:0;this.f.pf=PAR[res&0xFF]}
  alu(kind,a,b,size){const mk=size===16?0xFFFF:0xFF,sgn=size===16?0x8000:0x80;let res,cf,of;
    switch(kind){
      case 'add':res=a+b;cf=res>mk?1:0;of=((~(a^b))&(a^res)&sgn)?1:0;break;
      case 'adc':res=a+b+this.f.cf;cf=res>mk?1:0;of=((~(a^b))&(a^res)&sgn)?1:0;break;
      case 'sub':case 'cmp':res=a-b;cf=b>a?1:0;of=((a^b)&(a^res)&sgn)?1:0;break;
      case 'sbb':res=a-b-this.f.cf;cf=(b+this.f.cf)>a?1:0;of=((a^b)&(a^res)&sgn)?1:0;break;
      case 'and':case 'test':res=a&b;cf=0;of=0;break;
      case 'or':res=a|b;cf=0;of=0;break;
      case 'xor':res=a^b;cf=0;of=0;break;
    }
    this.f.cf=cf;this.f.of=of;this.setZSP(res,size);return res&mk}
  push(v){this.r[4]=(this.r[4]-2)&0xFFFF;this.wr16(this.r[4],v)}
  pop(){const v=this.rd16(this.r[4]);this.r[4]=(this.r[4]+2)&0xFFFF;return v}
  out(c){this.output+=String.fromCharCode(c);if(this.output.length>16000)this.output='…'+this.output.slice(-15000)}
  halt(reason,code){this.halted=true;this.reason=reason;this.exitCode=code===undefined?null:code}
  flagsWord(){const F=this.f;return (F.cf?1:0)|2|(F.pf?4:0)|(F.zf?0x40:0)|(F.sf?0x80:0)|(F.if_?0x200:0)|(F.df?0x400:0)|(F.of?0x800:0)}
  setFlagsWord(v){const F=this.f;F.cf=v&1;F.pf=(v>>2)&1;F.zf=(v>>6)&1;F.sf=(v>>7)&1;F.if_=(v>>9)&1;F.df=(v>>10)&1;F.of=(v>>11)&1}
  testCC(cc){const F=this.f;
    switch(cc){case 0:return F.of===1;case 1:return F.of===0;case 2:return F.cf===1;case 3:return F.cf===0;
      case 4:return F.zf===1;case 5:return F.zf===0;case 6:return F.cf===1||F.zf===1;case 7:return F.cf===0&&F.zf===0;
      case 8:return F.sf===1;case 9:return F.sf===0;case 10:return F.pf===1;case 11:return F.pf===0;
      case 12:return F.sf!==F.of;case 13:return F.sf===F.of;case 14:return F.zf===1||F.sf!==F.of;case 15:return F.zf===0&&F.sf===F.of}}
  keyRead(){return this.keyQ.length?this.keyQ.shift():0}
  pullStdin(text){if(text)for(const ch of String(text)){const c=ch.charCodeAt(0)&0xFF;this.keyQ.push(c===10?13:c)}}
  doStr(i){const F=this.f,dw=i.s===16?2:1,dir=F.df?-1:1;
    const one=()=>{
      switch(i.kind){
        case 'movs':{const v=i.s===16?this.rd16(this.r[6]):this.rd8(this.r[6]);
          i.s===16?this.wr16(this.r[7],v):this.wr8(this.r[7],v);
          this.r[6]=(this.r[6]+dir*dw)&0xFFFF;this.r[7]=(this.r[7]+dir*dw)&0xFFFF;break}
        case 'stos':{i.s===16?this.wr16(this.r[7],this.r[0]):this.wr8(this.r[7],this.r[0]&0xFF);
          this.r[7]=(this.r[7]+dir*dw)&0xFFFF;break}
        case 'lods':{if(i.s===16)this.r[0]=this.rd16(this.r[6]);else this.sr8(0,this.rd8(this.r[6]));
          this.r[6]=(this.r[6]+dir*dw)&0xFFFF;break}
        case 'cmps':{const x=i.s===16?this.rd16(this.r[6]):this.rd8(this.r[6]);
          const y=i.s===16?this.rd16(this.r[7]):this.rd8(this.r[7]);
          this.alu('cmp',x,y,i.s);
          this.r[6]=(this.r[6]+dir*dw)&0xFFFF;this.r[7]=(this.r[7]+dir*dw)&0xFFFF;break}
        case 'scas':{const x=i.s===16?this.r[0]:this.r[0]&0xFF;
          const y=i.s===16?this.rd16(this.r[7]):this.rd8(this.r[7]);
          this.alu('cmp',x,y,i.s);
          this.r[7]=(this.r[7]+dir*dw)&0xFFFF;break}
      }
    };
    if(i.rep){while(this.r[1]!==0){one();this.r[1]=(this.r[1]-1)&0xFFFF;this.steps++;
      if(i.kind==='cmps'||i.kind==='scas'){
        if(i.rep==='rep'&&this.f.zf===0)break;
        if(i.rep==='repne'&&this.f.zf===1)break;
      }}}
    else one();
  }
  doShift(i){const s=i.a.s,mk=s===16?0xFFFF:0xFF,w=s===16?16:8,sgn=s===16?0x8000:0x80;
    let n=i.cnt==='1'?1:(i.cnt==='cl'?this.gr8(1):i.cnt.v);
    n&=0xFF;if(n>32)n=32;
    if(n===0)return;
    const v0=this.rop(i.a);
    let v=v0,res=v0,cf=this.f.cf;
    for(let k=0;k<n;k++){
      switch(i.kind){
        case 'rol':cf=(v>>>(w-1))&1;res=((v<<1)|(v>>>(w-1)))&mk;break;
        case 'ror':cf=v&1;res=((v>>>1)|((v&1)<<(w-1)))&mk;break;
        case 'rcl':{const nc=(v>>>(w-1))&1;res=((v<<1)|(cf?1:0))&mk;cf=nc;break}
        case 'rcr':{const nc=v&1;res=((v>>>1)|((cf?1:0)<<(w-1)))&mk;cf=nc;break}
        case 'shl':case 'sal':cf=(v>>>(w-1))&1;res=(v<<1)&mk;break;
        case 'shr':cf=v&1;res=(v>>>1)&mk;break;
        case 'sar':cf=(v&sgn)?1:0;res=((v|((v&sgn)?~mk:0))>>1)&mk;break;
      }
      v=res;
    }
    if(i.kind==='shl'||i.kind==='sal'||i.kind==='shr'||i.kind==='sar'){
      this.f.cf=cf;
      this.f.of=n===1?((i.kind==='shl'||i.kind==='sal')?(((res&sgn)?1:0)^cf):((v0&sgn)?1:0)):0;
      this.setZSP(res,s);
    }else{
      this.f.cf=cf;
      if(n===1&&i.kind==='rol')this.f.of=(((res&sgn)?1:0)^cf);
      if(n===1&&i.kind==='ror')this.f.of=(((res&sgn)?1:0)^((res&(sgn>>1))?1:0));
    }
    this.wop(i.a,res);
  }
  doGrp3(i){const s=i.s,k=i.kind,v=this.rop(i.a);
    if(k==='not'){this.wop(i.a,~v&(s===16?0xFFFF:0xFF));return}
    if(k==='neg'){const mk=s===16?0xFFFF:0xFF,sgn=s===16?0x8000:0x80,res=(0-v)&mk;
      this.f.cf=v!==0?1:0;this.f.of=v===sgn?1:0;this.setZSP(res,s);this.wop(i.a,res);return}
    if(k==='mul'){if(s===8){const p=this.gr8(0)*v;this.sr16(0,p&0xFFFF);
        this.f.cf=this.f.of=(p>0xFF)?1:0}
      else{const p=this.r[0]*v;this.sr16(2,(p>>>16)&0xFFFF);this.sr16(0,p&0xFFFF);
        this.f.cf=this.f.of=(p>0xFFFF)?1:0}
      this.f.zf=this.f.sf=this.f.pf=0;return}
    if(k==='imul'){if(s===8){const p=s8v(this.gr8(0))*s8v(v);this.sr16(0,p&0xFFFF);
        this.f.cf=this.f.of=(p<-128||p>127)?1:0}
      else{const p=s16v(this.r[0])*s16v(v);this.sr16(0,p&0xFFFF);this.sr16(2,(p>>16)&0xFFFF);
        this.f.cf=this.f.of=(p<-32768||p>32767)?1:0}
      this.f.zf=this.f.sf=this.f.pf=0;return}
    if(k==='div'){if(v===0)throw new Error('Деление на ноль (INT 0) по адресу '+hex4(this.IP));
      if(s===8){const n=this.r[0],q=Math.floor(n/v),r=n%v;
        if(q>0xFF)throw new Error('Переполнение деления (INT 0) по адресу '+hex4(this.IP));
        this.sr8(0,q);this.sr8(4,r)}
      else{const n=this.r[2]*65536+this.r[0],q=Math.floor(n/v),r=n%v;
        if(q>0xFFFF)throw new Error('Переполнение деления (INT 0) по адресу '+hex4(this.IP));
        this.sr16(0,q);this.sr16(2,r)}return}
    if(k==='idiv'){if(s===8){const n=s16v(this.r[0]),d=s8v(v);
        if(d===0)throw new Error('Деление на ноль (INT 0) по адресу '+hex4(this.IP));
        const q=Math.trunc(n/d),r=n-q*d;
        if(q<-128||q>127)throw new Error('Переполнение деления (INT 0) по адресу '+hex4(this.IP));
        this.sr8(0,q&0xFF);this.sr8(4,r&0xFF)}
      else{let n=this.r[2]*65536+this.r[0];if(n>=2147483648)n-=4294967296;
        const d=s16v(v);
        if(d===0)throw new Error('Деление на ноль (INT 0) по адресу '+hex4(this.IP));
        const q=Math.trunc(n/d),r=n-q*d;
        if(q<-32768||q>32767)throw new Error('Переполнение деления (INT 0) по адресу '+hex4(this.IP));
        this.sr16(0,q&0xFFFF);this.sr16(2,r&0xFFFF)}return}
  }
  doInt(n){
    if(n===0x03){this.halt('INT 3 (точка останова)');return}
    if(n===0x20){this.halt('DOS INT 20h',0);return}
    if(n===0x21){
      const AH=this.gr8(4);
      switch(AH){
        case 0x00:this.halt('DOS INT 21h AH=00h',this.gr8(0));return;
        case 0x01:{this.usedInput=true;const c=this.keyRead();this.sr8(0,c);if(c)this.out(c);return}
        case 0x02:{this.out(this.gr8(2));return}
        case 0x06:{const DL=this.gr8(2);if(DL!==0xFF)this.out(DL);return}
        case 0x07:case 0x08:this.usedInput=true;this.sr8(0,this.keyRead());return;
        case 0x09:{let p=this.r[2],guard=0;
          while(this.mem[p]!==0x24&&guard<0x10000){this.out(this.mem[p]);p=(p+1)&0xFFFF;guard++}return}
        case 0x0A:{this.usedInput=true;const max=this.mem[this.r[2]];let cnt=0,p=(this.r[2]+2)&0xFFFF;
          for(;;){const c=this.keyRead();if(!c||c===13||cnt>=max)break;this.mem[p]=c;p=(p+1)&0xFFFF;cnt++}
          this.mem[(this.r[2]+1)&0xFFFF]=cnt;return}
        case 0x4C:this.halt('DOS INT 21h AH=4Ch',this.gr8(0));return;
        default:return;
      }
    }
    if(n===0x10){
      const AH=this.gr8(4);
      if(AH===0x0E)this.out(this.gr8(0));
      else if(AH===0x13){const BP=this.r[5],len=this.r[1];
        for(let k=0;k<len;k++)this.out(this.mem[(BP+k)&0xFFFF])}
      return;
    }
    if(n===0x16){
      const AH=this.gr8(4);
      if(AH===0x00||AH===0x10){this.usedInput=true;this.sr16(0,this.keyRead())}
      else if(AH===0x01){if(this.keyQ.length){this.sr16(0,this.keyQ[0]);this.f.zf=0}else this.f.zf=1}
      else if(AH===0x02)this.sr8(0,0);
      return;
    }
    if(n===0x29){this.out(this.gr8(0));return}
    // прочие прерывания игнорируем
  }
  step(){
    if(this.halted)return;
    const i=decode(a=>this.mem[a&0xFFFF],this.IP,0x10002,0); // операнды заворачиваются через 64K, как на 8086
    if(i.tag==='pending'||i.tag==='db')
      throw new Error('Неизвестный опкод '+hex2(this.mem[this.IP])+' по адресу '+hex4(this.IP));
    const a=i.a,F=this.f;
    let nip=(this.IP+i.len)&0xFFFF;
    switch(i.tag){
      case 'alu':{const x=this.rop(a),y=this.rop(i.b);const res=this.alu(i.kind,x,y,a.s);if(i.store)this.wop(a,res);break}
      case 'mov':this.wop(a,this.rop(i.b));break;
      case 'xchg':{const x=this.rop(a),y=this.rop(i.b);this.wop(a,y);this.wop(i.b,x);break}
      case 'lea':this.wop(a,this.eaAddr(i.b.ea));break;
      case 'inc':{const x=this.rop(a),sgn=a.s===16?0x8000:0x80,res=(x+1)&(a.s===16?0xFFFF:0xFF);
        F.of=res===sgn?1:0;this.setZSP(res,a.s);this.wop(a,res);break}
      case 'dec':{const x=this.rop(a),sgn=a.s===16?0x8000:0x80,res=(x-1)&(a.s===16?0xFFFF:0xFF);
        F.of=x===sgn?1:0;this.setZSP(res,a.s);this.wop(a,res);break}
      case 'push':this.push(this.rop(a));break;
      case 'pop':this.wop(a,this.pop());break;
      case 'pusha':{const sp0=this.r[4];
        this.push(this.r[0]);this.push(this.r[1]);this.push(this.r[2]);this.push(this.r[3]);
        this.push(sp0);this.push(this.r[5]);this.push(this.r[6]);this.push(this.r[7]);break}
      case 'popa':{this.sr16(7,this.pop());this.sr16(6,this.pop());this.sr16(5,this.pop());
        this.pop();this.sr16(3,this.pop());this.sr16(2,this.pop());this.sr16(1,this.pop());this.sr16(0,this.pop());break}
      case 'pushf':this.push(this.flagsWord());break;
      case 'popf':this.setFlagsWord(this.pop());break;
      case 'sahf':{const v=this.gr8(0);F.cf=v&1;F.pf=(v>>2)&1;F.zf=(v>>6)&1;F.sf=(v>>7)&1;break}
      case 'lahf':this.sr8(0,(F.sf?0x80:0)|(F.zf?0x40:0)|(F.pf?4:0)|(F.cf?1:0)|2);break;
      case 'cbw':{const al=this.gr8(0);this.sr16(0,al&0x80?0xFF00|al:al);break}
      case 'cwd':this.sr16(2,this.r[0]&0x8000?0xFFFF:0);break;
      case 'jmp':nip=i.target;break;
      case 'jcc':if(this.testCC(i.cc))nip=i.target;break;
      case 'loop':{this.sr16(1,(this.r[1]-1)&0xFFFF);
        const cx=this.r[1]!==0,zz=i.kind==='loopz'?F.zf===1:i.kind==='loopnz'?F.zf===0:true;
        if(cx&&zz)nip=i.target;break}
      case 'jcxz':if(this.r[1]===0)nip=i.target;break;
      case 'call':this.push(nip);nip=i.target;break;
      case 'callrm':this.push(nip);nip=this.rop(a);break;
      case 'jmprm':nip=this.rop(a);break;
      case 'ret':nip=this.pop();break;
      case 'retimm':nip=this.pop();this.r[4]=(this.r[4]+i.a.v)&0xFFFF;break;
      case 'retf':nip=this.pop();this.pop();break;
      case 'retfimm':nip=this.pop();this.pop();this.r[4]=(this.r[4]+i.a.v)&0xFFFF;break;
      case 'iret':nip=this.pop();this.pop();this.setFlagsWord(this.pop());break;
      case 'int':this.doInt(i.a.v);break;
      case 'int3':this.halt('INT 3 (точка останова)');break;
      case 'into':if(F.of)this.halt('INTO: переполнение (OF=1)');break;
      case 'hlt':this.halt('HLT');break;
      case 'nop':break;
      case 'clc':F.cf=0;break;case 'stc':F.cf=1;break;case 'cmc':F.cf=F.cf?0:1;break;
      case 'cli':F.if_=0;break;case 'sti':F.if_=1;break;
      case 'cld':F.df=0;break;case 'std':F.df=1;break;
      case 'grp3':this.doGrp3(i);break;
      case 'shift':this.doShift(i);break;
      case 'str':this.doStr(i);break;
      case 'in':this.wop(a,0);break;
      case 'out':break;
      case 'xlat':this.sr8(0,this.rd8((this.r[3]+this.gr8(0))&0xFFFF));break;
      case 'aam':{const v=i.a.v;if(!v)throw new Error('AAM: деление на ноль');
        const al=this.gr8(0);this.sr8(4,Math.floor(al/v));this.sr8(0,al%v);
        this.setZSP(al%v,8);F.cf=0;F.of=0;break}
      case 'aad':{const v=i.a.v,res=(this.gr8(4)*v+this.gr8(0))&0xFF;
        this.sr16(0,res);this.setZSP(res,8);F.cf=0;F.of=0;break}
      default:throw new Error('Опкод не поддерживается эмулятором: '+i.text);
    }
    this.used.add(i.tag);
    if(i.tag==='mov'&&i.a.t==='m')this.used.add('movmem');
    if(i.tag==='grp3'&&/mul|div/.test(i.kind))this.used.add(i.kind);
    if(i.tag==='str'&&i.rep)this.used.add('repstr');
    if(F.cf&&F.zf&&F.sf&&F.of&&F.pf&&F.df)this.allFlags=true;
    if(F.of)this.hadOF=true;
    this.IP=nip;this.steps++;
  }
  run(max){const t0=this.steps;
    try{while(!this.halted&&this.steps-t0<max)this.step()}
    catch(e){this.halt('Ошибка: '+e.message)}
    if(!this.halted)return false;
    return true}
}
/* ---- кодировка DOS (CP866) для русских букв на стенде ---- */
function cp866s(стр){let с='';for(const б of String(стр)){const c=б.charCodeAt(0);
  if(c>=0x80&&c<=0xAF)с+=String.fromCharCode(0x410+(c-0x80));
  else if(c>=0xE0&&c<=0xEF)с+=String.fromCharCode(0x440+(c-0xE0));
  else if(c===0xF0)с+='Ё';else if(c===0xF1)с+='ё';
  else с+=б}return с}
function cp866б(симв){const c=симв.codePointAt(0);
  if(c>=0x410&&c<=0x41F)return 0x80+(c-0x410);
  if(c>=0x420&&c<=0x42F)return 0x90+(c-0x420);
  if(c>=0x430&&c<=0x43F)return 0xA0+(c-0x430);
  if(c>=0x440&&c<=0x44F)return 0xE0+(c-0x440);
  if(симв==='Ё')return 0xF0;
  if(симв==='ё')return 0xF1;
  return c&0xFF}

const DEMOS=[
  {name:'Вывод символа',desc:'MOV AH,02 / INT 21h → печатает «A»',
   bytes:[0xB4,0x02,0xB2,0x41,0xCD,0x21,0xC3]},
  {name:'ПРИВЕТ, МИР!',desc:'INT 21h AH=09h — строка из данных (23 байта = 184 нажатия), кириллица в DOS-кодировке',
   bytes:(()=>{const code=[0xB4,0x09,0xBA,0,0,0xCD,0x21,0xC3];
     const addr=0x100+code.length;code[3]=addr&0xFF;code[4]=(addr>>8)&0xFF;
     return code.concat([...'ПРИВЕТ, МИР!\r\n$'].map(c=>cp866б(c)))})()},
  {name:'2+3=5',desc:'арифметика: MOV/ADD в AL, затем печать',
   bytes:[0xB0,0x02,0x04,0x03,0x04,0x30,0x88,0xC2,0xB4,0x02,0xCD,0x21,0xC3]},
  {name:'Счёт 0–9',desc:'цикл: INC DL / DEC CL / JNZ',
   bytes:[0xB2,0x30,0xB1,0x0A,0xB4,0x02,0xCD,0x21,0xFE,0xC2,0xFE,0xC9,0x75,0xF6,0xC3]},
];
//==== EMU END ====

/* ---- брак приёмки: что считается неисправимой ошибкой выполнения ---- */
const CRASH_RE=/Деление на ноль|Неизвестный опкод|Переполнение деления|Ошибка/;

/* ---- счётчик инструкций в набитых байтах (очки написанной программы) ---- */
function countInstr(bytes){let pc=0,n=0;
  while(pc<bytes.length){
    const ins=decode(i=>bytes[i],pc,bytes.length,0x100);
    if(ins.tag!=='db')n++;
    pc+=Math.max(1,ins.len)}
  return n}
//==== ЯДРО КОНЕЦ ====
