// 『迷宮サラリーマン』 v1.0 - オリジナル作品。素材・名称・音はすべて自作。
'use strict';
const $ = id => document.getElementById(id);
const cv = $('game'), ctx = cv.getContext('2d');
ctx.imageSmoothingEnabled = false;
const TILE = 36, VIEW = 11, MW = 44, MH = 30;
const DIRS = [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]];
let uidSeq = 1;
const rnd = (a,b)=>a+Math.floor(Math.random()*(b-a+1));
const chance = p=>Math.random()<p;
const pick = a=>a[Math.floor(Math.random()*a.length)];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const dist=(a,b)=>Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));

// ---------- 永続プロフィール ----------
let profile = load('meikyu_profile_v1') || {gold:1000,warehouse:[],seen:{},killed:{},identified:{},fakeMap:{},cleared:false,deepCleared:false,runs:0,deaths:0,best:0,sound:true,started:false};
let run = null; // 迷宮探索中のみ
let mode = 'title'; // title / village / dungeon
let faceMode = false;
let logs = [];
function load(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}
function saveProfile(){try{localStorage.setItem('meikyu_profile_v1',JSON.stringify(profile))}catch(e){}}
function saveRun(){try{ if(run) localStorage.setItem('meikyu_run_v1',JSON.stringify(run)); else localStorage.removeItem('meikyu_run_v1');}catch(e){}}
function log(msg){logs.push(msg); if(logs.length>60)logs.shift(); $('log').innerHTML=logs.slice(-8).map(m=>'<div>'+esc(m)+'</div>').join(''); $('log').scrollTop=9999;}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}

// ---------- アイテム ----------
function makeItem(id,plus){const d=DATA.items[id];return{uid:uidSeq++,id:id,plus:plus||0,marks:d.mark?[d.mark]:[],charges:d.charges||0,contents:[],cursed:false};}
function def(it){return DATA.items[it.id]}
function isUnidentified(it){const k=def(it).kind;return (k==='scroll'||k==='pot'||k==='staff')&&!profile.identified[it.id];}
function itemName(it){
if(isUnidentified(it)) return profile.fakeMap[it.id]||'なぞの品';
let n=def(it).name;
if(it.plus) n+='+'+it.plus;
if(it.marks&&it.marks.length> (def(it).mark?1:0)) n+='';
if(def(it).kind==='staff') n+='['+it.charges+']';
if(def(it).kind==='pot') n+='['+(it.contents?it.contents.length:0)+'/'+def(it).cap+']';
if(it.cursed) n+='（呪）';
return n;
}
function identify(it,silent){if(!profile.identified[it.id]){profile.identified[it.id]=true;if(!silent)log(def(it).name+'だと分かった！');saveProfile();}}
function shuffleFakeNames(){
profile.fakeMap={};
for(const kind of ['scroll','pot','staff']){
const ids=Object.keys(DATA.items).filter(id=>DATA.items[id].kind===kind&&!profile.identified[id]);
const names=[...DATA.fakeNames[kind]].sort(()=>Math.random()-.5);
ids.forEach((id,i)=>profile.fakeMap[id]=names[i%names.length]);
}
}
function itemPrice(it){return Math.round(def(it).price*(1+ (it.plus||0)*0.3));}

// ---------- プレイヤー ----------
function newPlayer(){return{x:0,y:0,dir:4,lv:1,exp:0,hp:30,maxhp:30,power:8,food:100,maxfood:100,status:{}};}
let villagePlayer = newPlayer();
let inventory = []; // 村でも保持（迷宮では run.inventory と同一参照）
let equipW = null, equipS = null; // uid
function P(){return run?run.player:villagePlayer}
function inv(){return run?run.inventory:inventory}
function atkPower(){const w=inv().find(i=>i.uid===(run?run.equipW:equipW));return P().power+(w?def(w).atk+w.plus:0);}
function defPower(){const s=inv().find(i=>i.uid===(run?run.equipS:equipS));return s?def(s).def+s.plus:0;}
function weapon(){return inv().find(i=>i.uid===(run?run.equipW:equipW))}
function shield(){return inv().find(i=>i.uid===(run?run.equipS:equipS))}

// ---------- 音（WebAudio自作） ----------
let audioCtx=null,bgmTimer=null,bgmStep=0;
function beep(freq,dur,type,vol,when){if(!profile.sound)return;try{
audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();
const t=audioCtx.currentTime+(when||0),o=audioCtx.createOscillator(),g=audioCtx.createGain();
o.type=type||'square';o.frequency.value=freq;g.gain.setValueAtTime(vol||.05,t);g.gain.exponentialRampToValueAtTime(.001,t+dur);
o.connect(g);g.connect(audioCtx.destination);o.start(t);o.stop(t+dur);
}catch(e){}}
function sfx(name){const m={hit:[180,.08,'square'],hurt:[110,.15,'sawtooth'],pick:[660,.07,'sine'],eat:[440,.1,'sine'],stairs:[523,.12,'triangle'],level:[523,.12,'square'],die:[220,.4,'sawtooth'],buy:[880,.08,'sine'],throw:[330,.06,'square']};
if(name==='level'){[523,659,784].forEach((f,i)=>beep(f,.12,'square',.05,i*.09));return;}
const a=m[name];if(a)beep(a[0],a[1],a[2],.05);}
function startBgm(){
stopBgm(); if(!profile.sound)return;
const villageNotes=[262,330,392,330,294,370,440,370], dungeonNotes=[196,196,233,196,175,175,220,262];
bgmTimer=setInterval(()=>{const notes=mode==='village'?villageNotes:dungeonNotes;beep(notes[bgmStep++%notes.length],.32,'triangle',.018);},380);
}
function stopBgm(){if(bgmTimer){clearInterval(bgmTimer);bgmTimer=null;}}

// ---------- 迷宮生成 ----------
function genFloor(floor,type){
const grid=Array.from({length:MH},()=>Array(MW).fill(0));
const rooms=[];let tries=0;
while(rooms.length<8&&tries++<300){
const w=rnd(5,10),h=rnd(4,7),x=rnd(1,MW-w-2),y=rnd(1,MH-h-2);
if(rooms.some(r=>x<r.x+r.w+1&&x+w+1>r.x&&y<r.y+r.h+1&&y+h+1>r.y))continue;
rooms.push({x,y,w,h,cx:x+Math.floor(w/2),cy:y+Math.floor(h/2)});
for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)grid[j][i]=1;
}
for(let i=1;i<rooms.length;i++){
let{x,y}=rooms[i-1],tx=rooms[i].cx,ty=rooms[i].cy;
while(x!==tx){grid[y][x]=1;x+=Math.sign(tx-x);}
while(y!==ty){grid[y][x]=1;y+=Math.sign(ty-y);}
grid[y][x]=1;
}
// 水場・溶岩
const theme=themeOf(floor,type);
for(const r of rooms) if(chance(.35)) for(let k=0;k<rnd(2,6);k++){const x=rnd(r.x,r.x+r.w-1),y=rnd(r.y,r.y+r.h-1);grid[y][x]=theme.name==='溶岩地帯'?3:2;}
const free=[];for(let y=0;y<MH;y++)for(let x=0;x<MW;x++)if(grid[y][x]===1)free.push({x,y});
const take=()=>{const i=rnd(0,free.length-1);return free.splice(i,1)[0];};
const start=take();let stairs=take();
const isBoss=(type==='main'&&floor===30)||(type==='deep'&&floor===99);
if(isBoss)stairs=null;
const monsters=[],items=[],traps=[];
const mCount=isBoss?4:clamp(5+Math.floor(floor/3),5,14);
for(let i=0;i<mCount;i++){const p=take();if(p)monsters.push(spawnMonster(pickMonsterId(floor,type),p.x,p.y,floor));}
if(isBoss){const p=take();monsters.push(spawnMonster('dragon',p.x,p.y,floor));}
const pool=itemPool(floor);
for(let i=0;i<rnd(6,10);i++){const p=take();if(p)items.push({x:p.x,y:p.y,item:makeItem(pick(pool),chance(.12)?rnd(1,2):0)});}
if(isBoss){const p=take();items.push({x:p.x,y:p.y,item:makeItem('treasure'),treasure:true});}
for(let i=0;i<rnd(2,5);i++){const p=take();if(p)traps.push({x:p.x,y:p.y,kind:pick(['pit','poison','sleep','warp','change']),seen:false});}
return{grid,rooms,start,stairs,monsters,items,traps,explored:{}};
}
function themeOf(floor,type){if(type==='deep'){const t=DATA.themes[Math.floor((floor-1)/10)%4];return t;}return DATA.themes.find(t=>floor<=t.until)||DATA.themes[3];}
function itemPool(floor){
const p=['herb','herb','bento','sc_identify','sc_confuse','sc_sleep','st_knock','st_sleep','pot_storage'];
if(floor>=3)p.push('w_iron','s_iron','herb_big','sc_blast','st_swap','pot_identify','bento_deluxe');
if(floor>=8)p.push('w_knight','s_knight','sc_enhance','sc_escape','st_confuse','pot_synth','herb_power','herb_antidote');
if(floor>=14)p.push('w_flame','w_ice','s_flame','s_ice','sc_purify','st_freeze','pot_sturdy');
if(floor>=20)p.push('w_thunder','w_holy','s_dodge','s_heavy');
if(floor>=25)p.push('w_dragon');
return p;
}
function pickMonsterId(floor,type){
const eff=type==='deep'?Math.min(30,5+floor):floor;
const cands=Object.keys(DATA.monsters).filter(id=>{const m=DATA.monsters[id];return id!=='dragon'&&eff>=m.from&&eff<=m.to;});
return pick(cands.length?cands:['slime']);
}
function spawnMonster(id,x,y,floor){
const d=DATA.monsters[id],scale=1+Math.max(0,floor-30)*0.06;
return{id,x,y,hp:Math.round(d.hp*scale),maxhp:Math.round(d.hp*scale),status:{},awake:false,stolen:false,disguised:d.ability==='mimic'};
}

// ---------- 探索開始・終了 ----------
function startRun(type){
  shuffleFakeNames();
  if(type==='deep'){
    // 持ち込み不可：持ち物は倉庫へ預ける
    for(const it of inventory){if(profile.warehouse.length<30)profile.warehouse.push(it);}
    inventory=[];equipW=equipS=null;
    log('持ち込み不可のため、持ち物は倉庫に預けた。');
  }
  if(inventory.length===0&&type==='main'){
    const w=makeItem('w_wood'),s=makeItem('s_wood');
    inventory=[w,s,makeItem('bento'),makeItem('herb')];equipW=w.uid;equipS=s.uid;
  }
  profile.runs++;profile.started=true;saveProfile();
  run={type:type,floor:1,player:newPlayer(),inventory:inventory,equipW:equipW,equipS:equipS,turn:0,bossDefeated:false};
  enterFloor(1);
  mode='dungeon';closePanel();
  log(type==='deep'?'果てなし迷宮へ潜った。99階の宝玉を目指せ！':'地下迷宮へ潜った。30階の'+DATA.treasure+'を持ち帰ろう！');
  sfx('stairs');startBgm();update();
}
function enterFloor(floor){
  run.floor=floor;
  const f=genFloor(floor,run.type);
  Object.assign(run,f);
  run.player.x=f.start.x;run.player.y=f.start.y;
  profile.best=Math.max(profile.best,floor);saveProfile();
  log(floor+'階（'+themeOf(floor,run.type).name+'）');
  saveRun();
}
function endRun(result){
  // result: escape / clear / deepclear / death
  const p=run.player;
  if(result==='death'){
    profile.deaths++;profile.gold=Math.floor(profile.gold/2);
    inventory=[];equipW=equipS=null;
    log('倒れてしまった…持ち物は失ったが、倉庫の品は無事だ。');
  }else{
    inventory=run.inventory;equipW=run.equipW;equipS=run.equipS;
    inventory=inventory.filter(i=>i.id!=='treasure');
    if(result==='clear'){profile.cleared=true;profile.gold+=5000;log(DATA.treasure+'を持ち帰った！村は大騒ぎだ。報酬5000G。果てなし迷宮（99階）が解放された！');}
    if(result==='deepclear'){profile.deepCleared=true;profile.gold+=20000;log('99階を踏破した！伝説のサラリーマンだ。報酬20000G。');}
    if(result==='escape')log(DATA.village+'へ戻った。');
  }
  villagePlayer=newPlayer();
  run=null;mode='village';saveProfile();saveRun();startBgm();update();
  if(result==='death'||result==='clear'||result==='deepclear')showResult(result);
}
function showResult(result){
  const title=result==='death'?'力尽きた…':result==='clear'?'クリア！':'99階踏破！';
  const body=result==='death'
    ?'<p>迷宮の闇に倒れた。持ち物は失ったが、倉庫に預けた品と経験は残っている。</p><p>到達最高：'+profile.best+'階／挑戦'+profile.runs+'回</p>'
    :'<p>'+(result==='clear'?DATA.treasure+'を持ち帰り、村に平和が戻った。果てなし迷宮（99階・持ち込み不可）が解放された！':'果てなし迷宮99階を踏破した。')+'</p>';
  openPanel(title,body+'<button class="bigbtn gold" onclick="closePanel()">村へ</button>');
}

// ---------- ターン処理 ----------
function tileAt(x,y){if(!run||x<0||y<0||x>=MW||y>=MH)return 0;return run.grid[y][x];}
function monsterAt(x,y){return run?run.monsters.find(m=>m.x===x&&m.y===y&&m.hp>0):null;}
function roomAt(x,y){return run?run.rooms.find(r=>x>=r.x&&x<r.x+r.w&&y>=r.y&&y<r.y+r.h):null;}
function visible(x,y){
  if(!run)return false;const p=run.player;
  if(dist(p,{x,y})<=2)return true;
  const r=roomAt(p.x,p.y);return !!(r&&x>=r.x-1&&x<r.x+r.w+1&&y>=r.y-1&&y<r.y+r.h+1);
}
function tryMove(dx,dy){
  if(mode!=='dungeon'||!run)return;
  const p=run.player;
  p.dir=DIRS.findIndex(d=>d[0]===dx&&d[1]===dy);
  if(faceMode){faceMode=false;log('向きを変えた。');update();return;}
  if(p.status.sleep>0){log('眠っていて動けない！');endTurn();return;}
  if(p.status.freeze>0){log('金縛りで動けない！');endTurn();return;}
  if(p.status.confuse>0&&chance(.6)){const d=pick(DIRS);dx=d[0];dy=d[1];log('混乱してふらついた！');}
  const nx=p.x+dx,ny=p.y+dy,m=monsterAt(nx,ny);
  if(m){attackMonster(m);endTurn();return;}
  if(tileAt(nx,ny)===0){update();return;}
  if(dx&&dy&&(tileAt(p.x+dx,p.y)===0&&tileAt(p.x,p.y+dy)===0)){update();return;}
  p.x=nx;p.y=ny;
  onStep();endTurn();
}
function onStep(){
  const p=run.player;
  if(tileAt(p.x,p.y)===3){damagePlayer(rnd(3,6),'溶岩で焼けた！');}
  const idx=run.items.findIndex(i=>i.x===p.x&&i.y===p.y);
  if(idx>=0){
    const fi=run.items[idx];
    if(fi.treasure){
      if(run.bossDefeated){run.items.splice(idx,1);sfx('level');endRun(run.type==='deep'?'deepclear':'clear');}
      else log(DATA.treasure+'だ！だが古龍が守っている…倒してから取ろう。');
      return;
    }
    if(run.inventory.length>=20){log(itemName(fi.item)+'があるが、持ち物がいっぱいだ。');}
    else{run.items.splice(idx,1);run.inventory.push(fi.item);log(itemName(fi.item)+'を拾った。');sfx('pick');}
  }
  const trap=run.traps.find(t=>t.x===p.x&&t.y===p.y);
  if(trap&&!trap.seen){trap.seen=true;triggerTrap(trap);}
  if(run.stairs&&p.x===run.stairs.x&&p.y===run.stairs.y)log('下り階段だ。「階段」ボタンで降りられる。');
}
function triggerTrap(t){
  const p=run.player;sfx('hurt');
  if(t.kind==='pit'){log('落とし穴だ！');damagePlayer(rnd(4,8),'落下してダメージ！');}
  if(t.kind==='poison'){p.status.poison=10;log('毒矢の罠！毒を受けた。');}
  if(t.kind==='sleep'){p.status.sleep=3;log('眠りガスの罠！眠ってしまった。');}
  if(t.kind==='warp'){const f=randomFloor();p.x=f.x;p.y=f.y;log('ワープの罠！どこかへ飛ばされた。');}
  if(t.kind==='change'){const it=pick(run.inventory.filter(i=>def(i).kind!=='weapon'&&def(i).kind!=='shield'));if(it){const old=itemName(it);it.id=pick(itemPool(run.floor));it.contents=[];log('変化の罠！'+old+'が'+itemName(it)+'に変わった！');}else log('変化の罠だったが、何も起きなかった。');}
}
function randomFloor(){for(let i=0;i<200;i++){const x=rnd(1,MW-2),y=rnd(1,MH-2);if(tileAt(x,y)===1&&!monsterAt(x,y))return{x,y};}return{x:run.player.x,y:run.player.y};}
function waitTurn(){if(mode!=='dungeon')return;log('様子を見た。');endTurn();}
function attackFacing(){
  if(mode!=='dungeon'||!run)return;const p=run.player,d=DIRS[p.dir];
  const m=monsterAt(p.x+d[0],p.y+d[1]);
  if(m){attackMonster(m);endTurn();}
  else{log('空を切った。');endTurn();}
}
function attackMonster(m){
  const d=DATA.monsters[m.id];profile.seen[m.id]=true;
  if(m.disguised){m.disguised=false;log('アイテムだと思ったら'+d.name+'だった！');}
  let dmg=Math.max(1,atkPower()-d.def+rnd(-2,3));
  if(chance(.08)){log('会心の一撃！');dmg*=2;}
  if(chance(.07)){log(d.name+'に攻撃が外れた。');return;}
  const w=weapon();
  if(w&&w.marks.includes('炎'))dmg+=rnd(2,5);
  if(w&&w.marks.includes('雷')&&chance(.25)){dmg+=rnd(4,9);log('稲妻が走った！');}
  if(w&&w.marks.includes('聖')&&(d.shape==='skeleton'||d.shape==='ghost'))dmg+=6;
  if(w&&w.marks.includes('竜')&&d.shape==='dragon')dmg+=10;
  m.hp-=dmg;m.awake=true;sfx('hit');
  log(d.name+'に'+dmg+'のダメージ！');
  if(w&&w.marks.includes('氷')&&chance(.3)){m.status.slow=5;log(d.name+'は鈍くなった。');}
  if(m.hp<=0)killMonster(m);
  else if(d.ability==='split'&&chance(.35)){
    const spot=DIRS.map(dd=>({x:m.x+dd[0],y:m.y+dd[1]})).find(s=>tileAt(s.x,s.y)>0&&!monsterAt(s.x,s.y)&&!(s.x===run.player.x&&s.y===run.player.y));
    if(spot){const nm=spawnMonster(m.id,spot.x,spot.y,run.floor);nm.hp=Math.ceil(m.hp/2);nm.awake=true;run.monsters.push(nm);log(d.name+'が分裂した！');}
  }
}
function killMonster(m){
  const d=DATA.monsters[m.id];profile.killed[m.id]=(profile.killed[m.id]||0)+1;profile.seen[m.id]=true;
  log(d.name+'を倒した！経験値'+d.exp);
  const gold=rnd(5,20)+run.floor*2;profile.gold+=gold;log(gold+'Gを手に入れた。');
  if(m.loot){run.items.push({x:m.x,y:m.y,item:m.loot});log('盗まれた'+itemName(m.loot)+'を取り戻した！');}
  else if(chance(.18)){run.items.push({x:m.x,y:m.y,item:makeItem(pick(itemPool(run.floor)))});log('アイテムを落とした。');}
  gainExp(d.exp);saveProfile();
  if(d.ability==='boss'){run.bossDefeated=true;log('古龍を倒した！'+DATA.treasure+'を取って帰ろう！');sfx('level');}
}
function gainExp(n){
  const p=run.player;p.exp+=n;
  while(p.exp>=p.lv*12){p.exp-=p.lv*12;p.lv++;p.maxhp+=6;p.hp=Math.min(p.maxhp,p.hp+12);p.power+=1;log('レベル'+p.lv+'になった！');sfx('level');}
}
function damagePlayer(n,msg){
  const p=run.player;p.hp-=n;if(msg)log(msg+'（'+n+'ダメージ）');sfx('hurt');
  if(p.hp<=0){p.hp=0;update();endRun('death');}
}
function endTurn(){
  if(!run)return;run.turn++;
  const p=run.player;
  // 満腹度
  const heavy=shield()&&shield().marks.includes('重');
  if(run.turn%(heavy?6:10)===0)p.food=Math.max(0,p.food-1);
  if(p.food<=0&&run.turn%5===0){log('お腹が空いて力が出ない…');damagePlayer(1);if(!run)return;}
  if(p.status.poison>0){p.status.poison--;if(run.turn%3===0){damagePlayer(2,'毒が回っている');if(!run)return;}}
  for(const k of['sleep','confuse','freeze','slow'])if(p.status[k]>0)p.status[k]--;
  if(run.turn%8===0&&p.food>0)p.hp=Math.min(p.maxhp,p.hp+1);
  enemyTurn();
  if(run){run.monsters=run.monsters.filter(m=>m.hp>0);saveRun();update();}
}
function enemyTurn(){
  const p=run.player;
  for(const m of [...run.monsters]){
    if(!run||m.hp<=0)continue;
    const d=DATA.monsters[m.id];
    if(visible(m.x,m.y)){m.awake=true;profile.seen[m.id]=true;}
    if(m.disguised&&dist(p,m)>1)continue;
    if(m.disguised&&dist(p,m)<=1){m.disguised=false;log('アイテムだと思ったら'+d.name+'だった！');}
    if(!m.awake&&dist(p,m)>6)continue;
    for(const k of['sleep','confuse','freeze','slow'])if(m.status[k]>0)m.status[k]--;
    if(m.status.sleep>0||m.status.freeze>0)continue;
    if(m.status.slow>0&&run.turn%2===0)continue;
    const adjacent=dist(p,m)<=1;
    // 遠距離攻撃
    if(d.ability==='ranged'||d.ability==='boss'){
      const dx=Math.sign(p.x-m.x),dy=Math.sign(p.y-m.y);
      const aligned=(p.x===m.x||p.y===m.y||Math.abs(p.x-m.x)===Math.abs(p.y-m.y));
      if(aligned&&dist(p,m)>=2&&dist(p,m)<=5&&chance(d.ability==='boss'?.5:.45)){
        let dmg=Math.max(1,Math.round(d.atk*.7)-Math.floor(defPower()/2)+rnd(-1,2));
        if(shield()&&shield().marks.includes('炎よけ'))dmg=Math.ceil(dmg/2);
        log(d.name+'の遠距離攻撃！');damagePlayer(dmg);if(!run)return;continue;
      }
    }
    if(adjacent&&!m.stolen){monsterAttack(m);if(!run)return;continue;}
    // 移動
    let step=null;
    if(m.status.confuse>0||d.ability==='erratic'&&chance(.6)||!m.awake)step=pick(DIRS);
    else if(m.stolen){ // 逃げる
      step=DIRS.slice().sort((a,b)=>dist(p,{x:m.x+b[0],y:m.y+b[1]})-dist(p,{x:m.x+a[0],y:m.y+a[1]}))[0];
    }else step=nextStep(m,p,d.ability==='phase');
    if(step){
      const nx=m.x+step[0],ny=m.y+step[1];
      const canWalk=d.ability==='phase'?nx>0&&ny>0&&nx<MW-1&&ny<MH-1:tileAt(nx,ny)>0;
      if(canWalk&&!monsterAt(nx,ny)&&!(nx===p.x&&ny===p.y)){m.x=nx;m.y=ny;}
    }
  }
}
function nextStep(m,target,phase){
  // BFSで次の一歩
  const key=(x,y)=>x+','+y,prev={},q=[{x:m.x,y:m.y}];prev[key(m.x,m.y)]=null;
  while(q.length){
    const c=q.shift();
    if(c.x===target.x&&c.y===target.y){
      let cur=c,parent=prev[key(cur.x,cur.y)];
      if(!parent)return null;
      while(parent&&!(parent.x===m.x&&parent.y===m.y)){cur=parent;parent=prev[key(cur.x,cur.y)];}
      return[cur.x-m.x,cur.y-m.y];
    }
    for(const d of DIRS){
      const nx=c.x+d[0],ny=c.y+d[1];
      if(prev[key(nx,ny)]!==undefined)continue;
      const ok=phase?nx>0&&ny>0&&nx<MW-1&&ny<MH-1:tileAt(nx,ny)>0;
      if(!ok)continue;
      if(monsterAt(nx,ny)&&!(nx===target.x&&ny===target.y))continue;
      prev[key(nx,ny)]=c;q.push({x:nx,y:ny});
    }
    if(Object.keys(prev).length>900)break;
  }
  return null;
}
function monsterAttack(m){
  const d=DATA.monsters[m.id],p=run.player;
  if(shield()&&shield().marks.includes('みかわし')&&chance(.25)){log(d.name+'の攻撃をかわした！');return;}
  if(chance(.08)){log(d.name+'の攻撃は外れた。');return;}
  let dmg=Math.max(1,d.atk-defPower()+rnd(-2,2));
  log(d.name+'の攻撃！');damagePlayer(dmg);if(!run)return;
  if(d.ability==='poison'&&chance(.35)){p.status.poison=10;log('毒を受けた！');}
  if(d.ability==='sleep'&&chance(.3)){p.status.sleep=3;log('眠らされてしまった！');}
  if(d.ability==='knockback'&&chance(.4)){
    const dx=Math.sign(p.x-m.x),dy=Math.sign(p.y-m.y);
    for(let i=0;i<3;i++){if(tileAt(p.x+dx,p.y+dy)>0&&!monsterAt(p.x+dx,p.y+dy)){p.x+=dx;p.y+=dy;}else break;}
    log('吹き飛ばされた！');
  }
  if(d.ability==='drain'&&chance(.25)&&p.lv>1){p.lv--;p.maxhp=Math.max(20,p.maxhp-6);p.hp=Math.min(p.hp,p.maxhp);log('レベルが下がってしまった！');}
  if(d.ability==='steal'&&!m.stolen){
    m.stolen=true;
    if(profile.gold>50&&chance(.6)){const g=rnd(30,Math.min(300,profile.gold));profile.gold-=g;log(g+'G盗まれた！追いかけて倒せば取り戻せるかも。');}
    else{const cands=run.inventory.filter(i=>i.uid!==run.equipW&&i.uid!==run.equipS);if(cands.length){const it=pick(cands);run.inventory=run.inventory.filter(i=>i!==it);m.loot=it;log(itemName(it)+'を盗まれた！');}}
    saveProfile();
  }
}

// ---------- アイテム使用 ----------
function removeItem(it){if(run)run.inventory=run.inventory.filter(i=>i!==it);else inventory=inventory.filter(i=>i!==it);}
function useItem(it){
  const d=def(it),p=P();
  if(d.kind==='weapon'||d.kind==='shield'){
    if(it.cursed){log('呪われていて外せない！');return;}
    if(run){if(d.kind==='weapon')run.equipW=run.equipW===it.uid?null:it.uid;else run.equipS=run.equipS===it.uid?null:it.uid;}
    else{if(d.kind==='weapon')equipW=equipW===it.uid?null:it.uid;else equipS=equipS===it.uid?null:it.uid;}
    log(itemName(it)+'を'+(((d.kind==='weapon'?(run?run.equipW:equipW):(run?run.equipS:equipS))===it.uid)?'装備した。':'外した。'));
    closePanel();update();if(run)saveRun();return;
  }
  if(mode!=='dungeon'){log('迷宮の中で使おう。');return;}
  closePanel();
  if(d.kind==='herb'){p.hp=Math.min(p.maxhp,p.hp+(d.heal||0));if(d.cure)delete p.status[d.cure];if(d.power)p.power+=d.power;log(itemName(it)+'を使った。');sfx('eat');removeItem(it);}
  else if(d.kind==='food'){if(it.id==='treasure'){log('宝玉は食べられない。');return;}p.food=Math.min(p.maxfood,p.food+d.food);log(itemName(it)+'を食べた。満腹度回復！');sfx('eat');removeItem(it);}
  else if(d.kind==='scroll'){useScroll(it);return;}
  else if(d.kind==='staff'){useStaff(it);return;}
  else if(d.kind==='pot'){openPot(it);return;}
  endTurn();
}
function useScroll(it){
  const p=run.player;identify(it);
  if(it.id==='sc_identify'){removeItem(it);openIdentifyMenu();return;}
  if(it.id==='sc_escape'){removeItem(it);log('脱出の巻物を読んだ！');endRun('escape');return;}
  if(it.id==='sc_confuse'||it.id==='sc_sleep'||it.id==='sc_blast'){
    const r=roomAt(p.x,p.y);let n=0;
    for(const m of run.monsters){if(m.hp<=0)continue;if(r&&!(m.x>=r.x&&m.x<r.x+r.w&&m.y>=r.y&&m.y<r.y+r.h))continue;if(!r&&dist(p,m)>3)continue;
      n++;if(it.id==='sc_confuse')m.status.confuse=8;if(it.id==='sc_sleep')m.status.sleep=8;
      if(it.id==='sc_blast'){m.hp-=rnd(18,30);if(m.hp<=0)killMonster(m);}}
    log(def(it).name+'を読んだ！'+n+'体に効いた。');sfx('hit');
  }
  if(it.id==='sc_enhance'){const eq=weapon()||shield();if(eq){eq.plus++;log(itemName(eq)+'になった！');}else log('装備していない…');}
  if(it.id==='sc_purify'){p.status={};for(const i of run.inventory)i.cursed=false;log('呪いと状態異常が消えた！');}
  removeItem(it);endTurn();
}
function useStaff(it){
  const p=run.player,d=DIRS[p.dir];
  if(it.charges<=0){log('杖の魔力が尽きている。');return;}
  let target=null;
  for(let i=1;i<=6;i++){const m=monsterAt(p.x+d[0]*i,p.y+d[1]*i);if(m){target=m;break;}if(tileAt(p.x+d[0]*i,p.y+d[1]*i)===0)break;}
  identify(it);it.charges--;sfx('throw');
  if(!target){log('杖を振ったが、誰にも当たらなかった。');endTurn();return;}
  const md=DATA.monsters[target.id];target.awake=true;
  if(it.id==='st_knock'){for(let i=0;i<5;i++){const nx=target.x+d[0],ny=target.y+d[1];if(tileAt(nx,ny)>0&&!monsterAt(nx,ny)){target.x=nx;target.y=ny;}else{target.hp-=5;log(md.name+'は壁にぶつかった！');break;}}log(md.name+'を吹き飛ばした！');if(target.hp<=0)killMonster(target);}
  if(it.id==='st_swap'){const tx=target.x,ty=target.y;target.x=p.x;target.y=p.y;p.x=tx;p.y=ty;log(md.name+'と場所を入れ替えた！');}
  if(it.id==='st_sleep'){target.status.sleep=8;log(md.name+'を眠らせた！');}
  if(it.id==='st_confuse'){target.status.confuse=8;log(md.name+'を混乱させた！');}
  if(it.id==='st_freeze'){target.status.freeze=6;log(md.name+'を金縛りにした！');}
  endTurn();
}
function throwItem(it){
  if(mode!=='dungeon')return;closePanel();
  const p=run.player,d=DIRS[p.dir];removeItem(it);sfx('throw');
  for(let i=1;i<=7;i++){
    const x=p.x+d[0]*i,y=p.y+d[1]*i,m=monsterAt(x,y);
    if(m){let dmg=def(it).kind==='weapon'?def(it).atk+it.plus+5:rnd(3,8);m.hp-=dmg;m.awake=true;log(itemName(it)+'が'+DATA.monsters[m.id].name+'に当たった！'+dmg+'ダメージ');if(m.hp<=0)killMonster(m);endTurn();return;}
    if(tileAt(x,y)===0){run.items.push({x:x-d[0],y:y-d[1],item:it});log(itemName(it)+'を投げた。');endTurn();return;}
  }
  run.items.push({x:p.x+d[0]*7,y:p.y+d[1]*7,item:it});log(itemName(it)+'を投げた。');endTurn();
}
function dropItem(it){
  if(mode!=='dungeon')return;closePanel();removeItem(it);
  if(run.equipW===it.uid)run.equipW=null;if(run.equipS===it.uid)run.equipS=null;
  run.items.push({x:run.player.x,y:run.player.y,item:it});log(itemName(it)+'を置いた。');endTurn();
}

// ---------- パネル／メニュー ----------
function openPanel(title,html){$('panel-title').textContent=title;$('panel-body').innerHTML=html;$('overlay').hidden=false;}
function closePanel(){$('overlay').hidden=true;}
function itemRow(it,buttons){
  return '<div class="row"><div>'+esc(itemName(it))+'<div class="sub">'+esc(isUnidentified(it)?'未識別':def(it).desc)+'</div></div><div>'+buttons+'</div></div>';
}
function openInventory(){
  const list=inv();
  let html='<p class="small">所持金 '+profile.gold+'G　持ち物 '+list.length+'/20　長押しで詳細</p>';
  if(!list.length)html+='<p>何も持っていない。</p>';
  html+=list.map(it=>{
    const eq=(it.uid===(run?run.equipW:equipW)||it.uid===(run?run.equipS:equipS))?'★':'';
    const main=def(it).kind==='weapon'||def(it).kind==='shield'?'装備/外す':def(it).kind==='pot'?'開く':'使う';
    return '<div class="row" data-uid="'+it.uid+'"><div>'+eq+esc(itemName(it))+'<div class="sub">'+esc(isUnidentified(it)?'未識別':def(it).desc)+'</div></div>'+
      '<div><button onclick="useItemByUid('+it.uid+')">'+main+'</button> '+
      (mode==='dungeon'?'<button onclick="throwItemByUid('+it.uid+')">投</button> <button onclick="dropItemByUid('+it.uid+')">置</button>':'')+'</div></div>';
  }).join('');
  openPanel('持ち物',html);
  // 長押しで詳細
  document.querySelectorAll('#panel-body .row').forEach(row=>{
    let timer=null;
    row.addEventListener('touchstart',()=>{timer=setTimeout(()=>{const it=inv().find(i=>i.uid==row.dataset.uid);if(it)alert(itemName(it)+'\n'+(isUnidentified(it)?'未識別。使うか識別すると分かる。':def(it).desc));},550);},{passive:true});
    row.addEventListener('touchend',()=>clearTimeout(timer));
  });
}
function byUid(uid){return inv().find(i=>i.uid===uid)}
function useItemByUid(uid){const it=byUid(uid);if(it)useItem(it);}
function throwItemByUid(uid){const it=byUid(uid);if(it)throwItem(it);}
function dropItemByUid(uid){const it=byUid(uid);if(it)dropItem(it);}
function openIdentifyMenu(){
  const cands=run.inventory.filter(isUnidentified);
  if(!cands.length){log('未識別の品がなかった…');endTurn();return;}
  openPanel('識別する品を選ぶ',cands.map(it=>itemRow(it,'<button onclick="identifyByUid('+it.uid+')">識別</button>')).join(''));
}
function identifyByUid(uid){const it=byUid(uid);closePanel();if(it)identify(it);endTurn();}
function openPot(pot){
  identify(pot);
  let html='<p>'+esc(def(pot).desc)+'</p><h3>中身 '+pot.contents.length+'/'+def(pot).cap+'</h3>';
  html+=pot.contents.map((it,i)=>itemRow(it,'<button onclick="takeFromPot('+pot.uid+','+i+')">出す</button>')).join('')||'<p class="small">空っぽ</p>';
  html+='<h3>入れる</h3>';
  html+=inv().filter(i=>i!==pot).map(it=>itemRow(it,'<button onclick="putInPot('+pot.uid+','+it.uid+')">入れる</button>')).join('')||'<p class="small">入れられる物がない</p>';
  openPanel(itemName(pot),html);
}
function putInPot(potUid,itUid){
  const pot=byUid(potUid),it=byUid(itUid);if(!pot||!it)return;
  if(pot.contents.length>=def(pot).cap){log('壺がいっぱいだ。');return;}
  removeItem(it);if(run){if(run.equipW===it.uid)run.equipW=null;if(run.equipS===it.uid)run.equipS=null;}
  pot.contents.push(it);log(itemName(it)+'を壺に入れた。');
  if(pot.id==='pot_identify')identify(it);
  if(pot.id==='pot_synth'&&pot.contents.length===2){
    const[a,b]=pot.contents;
    if(def(a).kind===def(b).kind&&(def(a).kind==='weapon'||def(a).kind==='shield')){
      synthesize(a,b);pot.contents=[a];log('合成成功！'+itemName(a)+'になった。');sfx('level');
    }else log('合成できなかった…同じ種類の装備を2つ入れよう。');
  }
  if(run)saveRun();openPot(pot);update();
}
function takeFromPot(potUid,idx){
  const pot=byUid(potUid);if(!pot)return;
  if(inv().length>=20){log('持ち物がいっぱいだ。');return;}
  const it=pot.contents.splice(idx,1)[0];inv().push(it);log(itemName(it)+'を壺から出した。');
  if(run)saveRun();openPot(pot);update();
}
function synthesize(base,material){
  base.plus+=1+Math.floor(material.plus/2);
  for(const mk of material.marks)if(!base.marks.includes(mk)&&base.marks.length<3)base.marks.push(mk);
  return base;
}
function openMenu(){
  if(mode==='village'){openVillageMenu();return;}
  openPanel('メニュー',
    '<button class="bigbtn" onclick="closePanel();openInventory()">持ち物</button>'+
    '<button class="bigbtn" onclick="openEncyclopedia()">図鑑</button>'+
    '<button class="bigbtn" onclick="openHelp()">遊び方</button>'+
    '<button class="bigbtn" onclick="giveUp()">あきらめて村へ戻る（持ち物は失う）</button>');
}
function giveUp(){closePanel();if(run)endRun('death');}
function openHelp(){
  openPanel('遊び方','<p>会社帰り、駅の地下通路から迷宮に迷い込んだサラリーマン。地下30階の'+DATA.treasure+'を持ち帰れば帰れる。</p>'+
  '<h3>操作</h3><p>スワイプ：8方向移動／タップ：その方向へ移動・攻撃／長押し：調べる<br>十字ボタン・攻撃・待つ・向き変更も使える。キーボードは矢印＋QWEADZXC、Space待機、Enter階段、I持ち物。</p>'+
  '<h3>ルール</h3><p>1歩ごとに敵も動く。満腹度が0になるとHPが減るのでお弁当を食べよう。巻物・壺・杖は未識別。倒れると持ち物は失うが、村の倉庫に預けた品は残る。装備は合成屋や合成の壺で強くできる（印は最大3つ）。</p>'+
  '<h3>やり込み</h3><p>クリアすると果てなし迷宮（99階・持ち込み不可）が解放される。図鑑コンプリートも目指そう。</p>');
}
function openEncyclopedia(){
  let html='<h3>モンスター図鑑</h3>';
  html+=Object.keys(DATA.monsters).map(id=>{const m=DATA.monsters[id],seen=profile.seen[id];
    return '<div class="row"><div>'+(seen?esc(m.name):'？？？')+'<div class="sub">'+(seen?esc(m.desc)+'　討伐 '+(profile.killed[id]||0):'まだ見ていない')+'</div></div></div>';}).join('');
  html+='<h3>アイテム図鑑</h3>';
  html+=Object.keys(DATA.items).filter(id=>id!=='treasure').map(id=>{const d=DATA.items[id],known=profile.identified[id]||(d.kind!=='scroll'&&d.kind!=='pot'&&d.kind!=='staff');
    return '<div class="row"><div>'+(known?esc(d.name):'？？？')+'<div class="sub">'+(known?esc(d.desc):'未識別')+'</div></div></div>';}).join('');
  openPanel('図鑑',html);
}

// ---------- 村 ----------
function openVillageMenu(){
  openPanel(DATA.village,
    '<p>所持金 '+profile.gold+'G　挑戦'+profile.runs+'回　最高到達'+profile.best+'階'+(profile.cleared?'　★クリア済み':'')+(profile.deepCleared?'　★99階踏破':'')+'</p>'+
    '<button class="bigbtn gold" onclick="startRun(\'main\')">地下迷宮へ潜る（30階）</button>'+
    (profile.cleared?'<button class="bigbtn gold" onclick="confirmDeep()">果てなし迷宮へ（99階・持ち込み不可）</button>':'<button class="bigbtn" disabled>果てなし迷宮（クリア後に解放）</button>')+
    '<button class="bigbtn" onclick="openShop()">道具屋（店主ミオ）</button>'+
    '<button class="bigbtn" onclick="openWarehouse()">倉庫（預かり係タク）</button>'+
    '<button class="bigbtn" onclick="openSynthesis()">合成屋（鍛冶師ゴロウ）</button>'+
    '<button class="bigbtn" onclick="closePanel();openInventory()">持ち物</button>'+
    '<button class="bigbtn" onclick="openEncyclopedia()">図鑑</button>'+
    '<button class="bigbtn" onclick="openHelp()">遊び方</button>');
}
function confirmDeep(){openPanel('果てなし迷宮','<p>99階・持ち込み不可。現在の持ち物は倉庫に預けてから潜る。倒れれば迷宮で得た物は失う。</p><button class="bigbtn gold" onclick="startRun(\'deep\')">潜る</button><button class="bigbtn" onclick="openVillageMenu()">やめる</button>');}
const SHOP_STOCK=['herb','herb_big','herb_antidote','bento','bento_deluxe','w_wood','s_wood','w_iron','s_iron','w_knight','s_knight','sc_identify','sc_escape','sc_enhance','pot_storage','pot_synth','st_knock','st_sleep'];
function openShop(){
  let html='<p>「いらっしゃい！」所持金 '+profile.gold+'G</p><h3>買う</h3>';
  html+=SHOP_STOCK.map(id=>{const d=DATA.items[id];return '<div class="row"><div>'+esc(d.name)+'<div class="sub">'+esc(d.desc)+'</div></div><button onclick="buyItem(\''+id+'\')" '+(profile.gold<d.price?'disabled':'')+'>'+d.price+'G</button></div>';}).join('');
  html+='<h3>売る</h3>'+(inventory.map(it=>itemRow(it,'<button onclick="sellItem('+it.uid+')">'+Math.floor(itemPrice(it)/2)+'G</button>')).join('')||'<p class="small">売る物がない</p>');
  openPanel('道具屋',html);
}
function buyItem(id){const d=DATA.items[id];if(profile.gold<d.price||inventory.length>=20){log(inventory.length>=20?'持ち物がいっぱいだ。':'お金が足りない。');return;}
  profile.gold-=d.price;inventory.push(makeItem(id));identify({id:id},true);sfx('buy');saveProfile();openShop();update();}
function sellItem(uid){const it=inventory.find(i=>i.uid===uid);if(!it)return;profile.gold+=Math.floor(itemPrice(it)/2);
  if(equipW===uid)equipW=null;if(equipS===uid)equipS=null;inventory=inventory.filter(i=>i!==it);sfx('buy');saveProfile();openShop();update();}
function openWarehouse(){
  let html='<p>倉庫 '+profile.warehouse.length+'/30　預けた品は倒れても残る。</p><h3>預ける</h3>';
  html+=inventory.map(it=>itemRow(it,'<button onclick="depositItem('+it.uid+')">預ける</button>')).join('')||'<p class="small">持ち物なし</p>';
  html+='<h3>引き出す</h3>'+(profile.warehouse.map((it,i)=>itemRow(it,'<button onclick="withdrawItem('+i+')">出す</button>')).join('')||'<p class="small">倉庫は空</p>');
  openPanel('倉庫',html);
}
function depositItem(uid){if(profile.warehouse.length>=30){log('倉庫がいっぱいだ。');return;}const it=inventory.find(i=>i.uid===uid);if(!it)return;
  if(equipW===uid)equipW=null;if(equipS===uid)equipS=null;inventory=inventory.filter(i=>i!==it);profile.warehouse.push(it);saveProfile();openWarehouse();update();}
function withdrawItem(idx){if(inventory.length>=20){log('持ち物がいっぱいだ。');return;}inventory.push(profile.warehouse.splice(idx,1)[0]);saveProfile();openWarehouse();update();}
let synthBaseUid=null;
function openSynthesis(){
  const equips=inventory.filter(i=>def(i).kind==='weapon'||def(i).kind==='shield');
  let html='<p>「同じ種類の装備を2つ持ってきな。500Gで合成してやる。印は最大3つまで移るぜ」所持金 '+profile.gold+'G</p>';
  if(synthBaseUid===null){
    html+='<h3>土台を選ぶ</h3>'+(equips.map(it=>itemRow(it,'<button onclick="synthBaseUid='+it.uid+';openSynthesis()">土台</button>')).join('')||'<p>装備がない。</p>');
  }else{
    const base=inventory.find(i=>i.uid===synthBaseUid);
    if(!base){synthBaseUid=null;openSynthesis();return;}
    html+='<p>土台：'+esc(itemName(base))+'</p><h3>素材を選ぶ（同じ種類）</h3>';
    html+=equips.filter(i=>i!==base&&def(i).kind===def(base).kind).map(it=>itemRow(it,'<button onclick="doSynthesize('+it.uid+')" '+(profile.gold<500?'disabled':'')+'>合成 500G</button>')).join('')||'<p>素材がない。</p>';
    html+='<button class="bigbtn" onclick="synthBaseUid=null;openSynthesis()">選び直す</button>';
  }
  openPanel('合成屋',html);
}
function doSynthesize(matUid){
  const base=inventory.find(i=>i.uid===synthBaseUid),mat=inventory.find(i=>i.uid===matUid);
  if(!base||!mat||profile.gold<500)return;
  profile.gold-=500;synthesize(base,mat);
  if(equipW===matUid)equipW=null;if(equipS===matUid)equipS=null;
  inventory=inventory.filter(i=>i!==mat);synthBaseUid=null;sfx('level');
  log('合成成功！'+itemName(base)+'になった。');saveProfile();openSynthesis();update();
}
function useStairs(){
  if(mode!=='dungeon'||!run)return;
  const p=run.player;
  if(run.stairs&&p.x===run.stairs.x&&p.y===run.stairs.y){
    const max=run.type==='deep'?99:30;
    if(run.floor>=max){log('これ以上深くはない。');return;}
    sfx('stairs');enterFloor(run.floor+1);update();
  }else log('階段の上にいない。');
}

// ---------- 描画（ドット絵・コード描画） ----------
function px(x,y,w,h,c){ctx.fillStyle=c;ctx.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));}
function drawHero(cx,cy,s,dir,frame){
  // スーツ姿サラリーマン：黒髪・太い眉・スーツ・ネクタイ
  const bob=frame?1:0,u=s/16;
  px(cx-4*u,cy+5*u+bob,3*u,4*u,'#263238');px(cx+1*u,cy+5*u+(frame?0:1),3*u,4*u,'#263238'); // 脚
  px(cx-5*u,cy-1*u+bob,10*u,7*u,'#37474f'); // スーツ
  px(cx-2*u,cy-1*u+bob,4*u,5*u,'#ffffff'); // シャツ
  px(cx-.7*u,cy-1*u+bob,1.4*u,5*u,'#1565c0'); // ネクタイ
  px(cx-7*u,cy+bob,2*u,6*u,'#37474f');px(cx+5*u,cy+(frame?1:0),2*u,6*u,'#37474f'); // 腕
  px(cx-5*u,cy-9*u+bob,10*u,8*u,'#ffcc99'); // 顔
  px(cx-5*u,cy-10*u+bob,10*u,3*u,'#111111');px(cx-5*u,cy-8*u+bob,2*u,3*u,'#111111');px(cx+3*u,cy-8*u+bob,2*u,3*u,'#111111'); // 黒髪
  if(dir!==0){ // 上向き以外は顔
    px(cx-3.6*u,cy-5.6*u+bob,2.6*u,1.1*u,'#111');px(cx+1*u,cy-5.6*u+bob,2.6*u,1.1*u,'#111'); // 太い眉
    px(cx-3*u,cy-4*u+bob,1.2*u,1.2*u,'#111');px(cx+1.8*u,cy-4*u+bob,1.2*u,1.2*u,'#111'); // 目
    px(cx-1.4*u,cy-1.8*u+bob,2.8*u,.9*u,'#b23b3b'); // 口
  }
  // 装備
  const w=weapon(),sh=shield(),side=(dir>=1&&dir<=3)?1:-1;
  if(sh){px(cx+side*7*u-2*u,cy-1*u+bob,4.4*u,6*u,'#8d6e63');px(cx+side*7*u-1.2*u,cy-.2*u+bob,2.8*u,4.4*u,'#bcaaa4');px(cx+side*7*u-.4*u,cy+1.4*u+bob,1*u,1*u,'#c9a227');}
  if(w){const hx=cx-side*7*u,hy=cy+4*u+bob;px(hx-.6*u,hy-7*u,1.2*u,6*u,'#cfd8dc');px(hx-1.6*u,hy-1.4*u,3.2*u,1*u,'#c9a227');px(hx-.5*u,hy-.4*u,1*u,2*u,'#5d4037');}
}
function drawMonster(m,cx,cy,s,frame){
  const d=DATA.monsters[m.id],u=s/16,bob=frame?1:0,c=d.color;
  if(m.disguised){drawItemIcon({id:'herb'},cx,cy,s);return;}
  ctx.globalAlpha=m.status&&m.status.sleep>0?.75:1;
  if(d.shape==='slime'){px(cx-6*u,cy-1*u+bob,12*u,7*u,c);px(cx-4*u,cy-4*u+bob,8*u,4*u,c);px(cx-3*u,cy-1*u+bob,1.4*u,1.4*u,'#111');px(cx+2*u,cy-1*u+bob,1.4*u,1.4*u,'#111');}
  else if(d.shape==='beast'){px(cx-6*u,cy+bob,11*u,5*u,c);px(cx+3*u,cy-4*u+bob,5*u,5*u,c);px(cx+4*u,cy-6*u+bob,1.6*u,2.4*u,c);px(cx+6.4*u,cy-3*u+bob,1.2*u,1.2*u,'#111');px(cx-5*u,cy+5*u,2*u,3*u,c);px(cx+2*u,cy+5*u,2*u,3*u,c);px(cx-8*u,cy-2*u+bob,2.4*u,1.4*u,c);}
  else if(d.shape==='bird'){px(cx-3*u,cy-3*u+bob,6*u,7*u,c);px(cx-8*u,cy-2*u+(frame?-2:1),5*u,2.4*u,c);px(cx+3*u,cy-2*u+(frame?1:-2),5*u,2.4*u,c);px(cx-1*u,cy-6*u+bob,3*u,3*u,c);px(cx+2*u,cy-5*u+bob,2*u,1.2*u,'#ffb300');px(cx-.4*u,cy-5.4*u+bob,1.1*u,1.1*u,'#111');}
  else if(d.shape==='plant'){px(cx-1.4*u,cy,2.8*u,7*u,'#558b2f');px(cx-6*u,cy-7*u+bob,12*u,6*u,c);px(cx-4*u,cy-5.4*u+bob,2*u,2*u,'#fff');px(cx+1*u,cy-4*u+bob,2*u,2*u,'#fff');px(cx-1*u,cy-2*u+bob,1.4*u,1.4*u,'#111');}
  else if(d.shape==='skeleton'){px(cx-4*u,cy-9*u+bob,8*u,7*u,c);px(cx-2.6*u,cy-6*u+bob,1.8*u,2*u,'#111');px(cx+1*u,cy-6*u+bob,1.8*u,2*u,'#111');px(cx-3*u,cy-1*u+bob,6*u,6*u,c);px(cx-3*u,cy+1*u+bob,6*u,1*u,'#90a4ae');px(cx-3*u,cy+3.4*u+bob,6*u,1*u,'#90a4ae');px(cx-6*u,cy+bob,2*u,6*u,c);px(cx+4*u,cy+bob,2*u,6*u,c);}
  else if(d.shape==='ghost'){px(cx-5*u,cy-8*u+bob,10*u,12*u,c);px(cx-5*u,cy+4*u+bob,2*u,3*u,c);px(cx-1*u,cy+4*u+bob,2*u,3*u,c);px(cx+3*u,cy+4*u+bob,2*u,3*u,c);px(cx-3*u,cy-5*u+bob,1.6*u,2.4*u,'#111');px(cx+1.6*u,cy-5*u+bob,1.6*u,2.4*u,'#111');px(cx-1*u,cy-1.4*u+bob,2*u,2.6*u,'#111');}
  else if(d.shape==='dragon'){px(cx-7*u,cy-1*u+bob,13*u,7*u,c);px(cx+4*u,cy-7*u+bob,6*u,6*u,c);px(cx+8*u,cy-4*u+bob,3*u,2*u,c);px(cx+6*u,cy-6*u+bob,1.4*u,1.4*u,'#ffeb3b');px(cx-2*u,cy-9*u+(frame?-1:0),8*u,4*u,'#7f0000');px(cx-9*u,cy+2*u+bob,3*u,2*u,c);px(cx-5*u,cy+6*u,2.4*u,3*u,c);px(cx+3*u,cy+6*u,2.4*u,3*u,c);px(cx+5*u,cy-9*u+bob,1.4*u,2.6*u,'#fff8e1');}
  else{ // humanoid / knight / mage
    px(cx-4*u,cy+4*u,3*u,5*u,'#263238');px(cx+1*u,cy+4*u,3*u,5*u,'#263238');
    px(cx-5*u,cy-2*u+bob,10*u,7*u,c);px(cx-4*u,cy-9*u+bob,8*u,7*u,d.shape==='knight'?'#90a4ae':'#c8e6c9');
    if(d.shape==='mage'){px(cx-5*u,cy-9*u+bob,10*u,1.6*u,'#311b92');px(cx-2.6*u,cy-14*u+bob,5.2*u,5.4*u,'#311b92');px(cx+6*u,cy-6*u+bob,1.2*u,11*u,'#5d4037');px(cx+5.4*u,cy-8*u+bob,2.4*u,2.4*u,'#ba68c8');}
    if(d.shape==='knight'){px(cx-4*u,cy-11*u+bob,8*u,2.4*u,'#607d8b');px(cx-1*u,cy-7*u+bob,2*u,4*u,'#111');px(cx+6*u,cy-4*u+bob,1.2*u,9*u,'#cfd8dc');}
    if(d.shape==='humanoid'){px(cx-4*u,cy-10*u+bob,2*u,2*u,c);px(cx+2*u,cy-10*u+bob,2*u,2*u,c);px(cx+6*u,cy-3*u+bob,1.6*u,7*u,'#5d4037');}
    px(cx-2.6*u,cy-6*u+bob,1.3*u,1.3*u,'#111');px(cx+1.4*u,cy-6*u+bob,1.3*u,1.3*u,'#111');
  }
  ctx.globalAlpha=1;
  if(m.hp<m.maxhp){px(cx-7*u,cy+8.6*u,14*u,1.6*u,'#000');px(cx-7*u,cy+8.6*u,14*u*clamp(m.hp/m.maxhp,0,1),1.6*u,'#e53935');}
  if(m.status&&m.status.sleep>0){ctx.fillStyle='#fff';ctx.font='bold '+Math.round(s*.42)+'px sans-serif';ctx.fillText('Z',cx+s*.28,cy-s*.3);}
}
function drawItemIcon(it,cx,cy,s){
  const d=DATA.items[it.id],u=s/16;
  if(it.id==='treasure'){px(cx-3*u,cy-5*u,6*u,9*u,'#29b6f6');px(cx-3*u,cy-5*u,6*u,2.4*u,'#b3e5fc');px(cx-1*u,cy-1*u,2*u,2*u,'#fff');return;}
  if(d.kind==='weapon'){ctx.save();ctx.translate(cx,cy);ctx.rotate(-.7);px(-.8*u,-8*u,1.6*u,11*u,'#cfd8dc');px(-2.6*u,3*u,5.2*u,1.4*u,'#c9a227');px(-.7*u,4.4*u,1.4*u,3.4*u,'#5d4037');ctx.restore();}
  else if(d.kind==='shield'){px(cx-5*u,cy-6*u,10*u,11*u,'#8d6e63');px(cx-3.4*u,cy-4.4*u,6.8*u,7.6*u,'#bcaaa4');px(cx-1*u,cy-1*u,2*u,2*u,'#c9a227');}
  else if(d.kind==='scroll'){px(cx-5*u,cy-3.4*u,10*u,6.8*u,'#fff8e1');px(cx-5*u,cy-3.4*u,2*u,6.8*u,'#d7ccc8');px(cx+3*u,cy-3.4*u,2*u,6.8*u,'#d7ccc8');px(cx-1.4*u,cy-1*u,2.8*u,2*u,'#c62828');}
  else if(d.kind==='pot'){px(cx-4*u,cy-2*u,8*u,8*u,'#a1887f');px(cx-2.4*u,cy-5*u,4.8*u,3.4*u,'#8d6e63');px(cx-4*u,cy+1*u,8*u,1.4*u,'#6d4c41');}
  else if(d.kind==='staff'){ctx.save();ctx.translate(cx,cy);ctx.rotate(.5);px(-.7*u,-8*u,1.4*u,16*u,'#5d4037');px(-1.8*u,-10*u,3.6*u,3.6*u,'#ba68c8');ctx.restore();}
  else if(d.kind==='herb'){px(cx-.7*u,cy-1*u,1.4*u,7*u,'#2e7d32');px(cx-5*u,cy-6*u,4.6*u,3*u,'#66bb6a');px(cx+.6*u,cy-8*u,4.6*u,3*u,'#43a047');}
  else if(d.kind==='food'){px(cx-6*u,cy-3*u,12*u,8*u,'#263238');px(cx-6*u,cy-3*u,12*u,2*u,'#c62828');px(cx-4*u,cy,3*u,3*u,'#fff8e1');px(cx,cy,3*u,3*u,'#ffb300');px(cx+3.4*u,cy,2*u,3*u,'#66bb6a');}
}
function draw(){
  const frame=Math.floor(Date.now()/350)%2;
  ctx.clearRect(0,0,cv.width,cv.height);
  if(mode==='village'||mode==='title'){drawVillage(frame);return;}
  if(!run)return;
  const p=run.player,theme=themeOf(run.floor,run.type);
  const ox=p.x-Math.floor(VIEW/2),oy=p.y-Math.floor(VIEW/2);
  for(let vy=0;vy<VIEW;vy++)for(let vx=0;vx<VIEW;vx++){
    const x=ox+vx,y=oy+vy,sx=vx*TILE,sy=vy*TILE;
    if(x<0||y<0||x>=MW||y>=MH){px(sx,sy,TILE,TILE,'#000');continue;}
    const vis=visible(x,y),key=x+','+y;
    if(vis)run.explored[key]=true;
    if(!run.explored[key]){px(sx,sy,TILE,TILE,'#05080a');continue;}
    const t=run.grid[y][x];
    if(t===0){px(sx,sy,TILE,TILE,theme.wall);px(sx,sy,TILE,7,theme.wallTop);px(sx+((x*7+y*13)%3)*10,sy+16,8,3,'rgba(0,0,0,.25)');}
    else{
      px(sx,sy,TILE,TILE,(x+y)%2?theme.floor:theme.floor2);
      if(t===2)px(sx+3,sy+8+frame*3,TILE-6,4,'#1565c0');
      if(t===3){px(sx,sy,TILE,TILE,'#bf360c');px(sx+5,sy+10+frame*4,12,4,'#ff9800');px(sx+18,sy+22-frame*3,10,3,'#ffeb3b');}
    }
    if(!vis)px(sx,sy,TILE,TILE,'rgba(0,0,0,.55)');
  }
  const toScreen=(x,y)=>({x:(x-ox)*TILE+TILE/2,y:(y-oy)*TILE+TILE/2});
  if(run.stairs&&run.explored[run.stairs.x+','+run.stairs.y]){const s=toScreen(run.stairs.x,run.stairs.y);for(let i=0;i<4;i++)px(s.x-13+i*3,s.y-10+i*6,26-i*6,5,'#cfd8dc');}
  for(const t of run.traps)if(t.seen&&visible(t.x,t.y)){const s=toScreen(t.x,t.y);px(s.x-9,s.y+8,18,4,'#e53935');px(s.x-2,s.y-4,4,12,'#e53935');}
  for(const fi of run.items)if(visible(fi.x,fi.y)){const s=toScreen(fi.x,fi.y);drawItemIcon(fi.item,s.x,s.y,TILE*.92);}
  for(const m of run.monsters)if(m.hp>0&&visible(m.x,m.y)){const s=toScreen(m.x,m.y);drawMonster(m,s.x,s.y,TILE*.98,frame);}
  const ps=toScreen(p.x,p.y);
  // 向き表示
  const d=DIRS[p.dir];px(ps.x+d[0]*15-3,ps.y+d[1]*15-3,6,6,'rgba(255,224,130,.9)');
  drawHero(ps.x,ps.y,TILE, p.dir===0?0:4, frame);
  if(p.status.sleep>0){ctx.fillStyle='#fff';ctx.font='bold 15px sans-serif';ctx.fillText('Z',ps.x+10,ps.y-12);}
}
function drawVillage(frame){
  // 空・地面
  px(0,0,396,150,'#87b5d6');px(0,150,396,246,'#7cb342');
  px(24,26,44,20,'#fff');px(300,40,56,22,'#fff');px(330,18,34,34,'#ffeb3b');
  const houses=[{x:24,label:'道具屋',c:'#ef9a9a'},{x:138,label:'倉庫',c:'#a5d6a7'},{x:252,label:'合成屋',c:'#90caf9'}];
  ctx.textAlign='center';
  for(const h of houses){
    px(h.x,120,104,92,'#fff8e1');px(h.x-8,96,120,30,h.c);px(h.x+38,158,28,54,'#5d4037');px(h.x+12,132,22,22,'#b3e5fc');px(h.x+70,132,22,22,'#b3e5fc');
    ctx.fillStyle='#263238';ctx.font='bold 17px sans-serif';ctx.fillText(h.label,h.x+52,88);
  }
  // 迷宮入口
  px(148,262,100,86,'#37474f');px(168,282,60,66,'#05080a');px(140,250,116,18,'#546e7a');
  ctx.fillStyle='#ffe082';ctx.font='bold 17px sans-serif';ctx.fillText('地下迷宮',198,242);
  drawHero(198,352,52,4,frame);
  ctx.fillStyle='#263238';ctx.font='bold 15px sans-serif';
  ctx.fillText(DATA.village+'　所持金 '+profile.gold+'G',198,386);
  ctx.textAlign='left';
}
function update(){
  const p=P();
  $('hud-place').textContent=mode==='dungeon'?(run.type==='deep'?'果てなし迷宮':'地下迷宮'):DATA.village;
  $('hud-floor').textContent=mode==='dungeon'?run.floor+'階':'';
  $('hud-stats').textContent='Lv'+p.lv+'　攻撃'+atkPower()+'　守備'+defPower()+'　所持金'+profile.gold+'G'+(p.status.poison>0?'　毒':'')+(p.status.sleep>0?'　眠り':'')+(p.status.confuse>0?'　混乱':'');
  $('bar-hp').style.width=clamp(p.hp/p.maxhp*100,0,100)+'%';
  $('bar-hp-t').textContent='HP '+p.hp+'/'+p.maxhp;
  $('bar-food').style.width=clamp(p.food/p.maxfood*100,0,100)+'%';
  $('bar-food-t').textContent='満腹度 '+p.food;
  $('btn-sound').textContent='音:'+(profile.sound?'入':'切');
  draw();
}
setInterval(()=>{if(!$('overlay').hidden===false)draw();},350);

// ---------- 入力 ----------
document.querySelectorAll('#dpad button[data-dir]').forEach(b=>{
  b.addEventListener('click',()=>{const[a,c]=b.dataset.dir.split(',').map(Number);
    if(mode==='village'){openVillageMenu();return;}tryMove(a,c);});
});
$('btn-wait').addEventListener('click',()=>{if(mode==='village')openVillageMenu();else waitTurn();});
$('btn-attack').addEventListener('click',()=>{if(mode==='village')openVillageMenu();else attackFacing();});
$('btn-stairs').addEventListener('click',()=>{if(mode==='village')openVillageMenu();else useStairs();});
$('btn-items').addEventListener('click',openInventory);
$('btn-menu').addEventListener('click',openMenu);
$('btn-face').addEventListener('click',()=>{faceMode=true;log('次に押した方向を向く（ターンは進まない）。');});
$('btn-sound').addEventListener('click',()=>{profile.sound=!profile.sound;saveProfile();if(profile.sound)startBgm();else stopBgm();update();});
$('panel-close').addEventListener('click',closePanel);
let touchStart=null,longTimer=null;
cv.addEventListener('touchstart',e=>{const t=e.changedTouches[0];touchStart={x:t.clientX,y:t.clientY,time:Date.now()};
  longTimer=setTimeout(()=>examineAt(t),560);},{passive:true});
cv.addEventListener('touchend',e=>{
  clearTimeout(longTimer);if(!touchStart)return;
  const t=e.changedTouches[0],dx=t.clientX-touchStart.x,dy=t.clientY-touchStart.y;
  const adx=Math.abs(dx),ady=Math.abs(dy);
  if(Math.max(adx,ady)>24){ // スワイプ
    const sx=adx>12?Math.sign(dx):0,sy=ady>12?Math.sign(dy):0;
    if(mode==='village')openVillageMenu();else tryMove(sx,sy);
  }else if(Date.now()-touchStart.time<500){ // タップ
    if(mode==='village'){openVillageMenu();}
    else if(run){
      const r=cv.getBoundingClientRect();
      const tx=Math.floor((t.clientX-r.left)/r.width*VIEW),ty=Math.floor((t.clientY-r.top)/r.height*VIEW);
      const mx=run.player.x-Math.floor(VIEW/2)+tx,my=run.player.y-Math.floor(VIEW/2)+ty;
      const ddx=Math.sign(mx-run.player.x),ddy=Math.sign(my-run.player.y);
      if(ddx===0&&ddy===0)waitTurn();else tryMove(ddx,ddy);
    }
  }
  touchStart=null;
},{passive:true});
function examineAt(t){
  if(mode!=='dungeon'||!run)return;
  const r=cv.getBoundingClientRect();
  const tx=Math.floor((t.clientX-r.left)/r.width*VIEW),ty=Math.floor((t.clientY-r.top)/r.height*VIEW);
  const mx=run.player.x-Math.floor(VIEW/2)+tx,my=run.player.y-Math.floor(VIEW/2)+ty;
  const m=monsterAt(mx,my),fi=run.items.find(i=>i.x===mx&&i.y===my);
  if(m&&visible(mx,my))log(DATA.monsters[m.id].name+' HP'+m.hp+'/'+m.maxhp+'：'+DATA.monsters[m.id].desc);
  else if(fi&&visible(mx,my))log(itemName(fi.item)+'：'+(isUnidentified(fi.item)?'未識別':def(fi.item).desc));
  else if(run.stairs&&mx===run.stairs.x&&my===run.stairs.y)log('下り階段。');
  else log('特に何もない。');
}
document.addEventListener('keydown',e=>{
  const k=e.key.toLowerCase();
  const map={arrowup:[0,-1],arrowdown:[0,1],arrowleft:[-1,0],arrowright:[1,0],w:[0,-1],s:[0,1],a:[-1,0],d:[1,0],q:[-1,-1],e:[1,-1],z:[-1,1],c:[1,1]};
  if(map[k]){e.preventDefault();if(mode==='village')openVillageMenu();else tryMove(map[k][0],map[k][1]);}
  else if(k===' '){e.preventDefault();waitTurn();}
  else if(k==='enter')useStairs();
  else if(k==='i')openInventory();
  else if(k==='escape')closePanel();
});
// ---------- 起動 ----------
function showTitle(){
  mode='title';update();
  const saved=load('meikyu_run_v1');
  openPanel('迷宮サラリーマン',
    '<p>会社帰り、駅の地下通路を歩いていたら、見知らぬ村にたどり着いた。村の地下には迷宮があり、最深部の<b>'+DATA.treasure+'</b>を持ち帰れば元の世界へ帰れるという。</p>'+
    '<p class="small">スーツ姿のまま、30階の迷宮へ。倒れれば持ち物は失うが、倉庫の品は残る。</p>'+
    (saved?'<button class="bigbtn gold" onclick="resumeRun()">途中から再開する（'+saved.floor+'階）</button>':'')+
    '<button class="bigbtn gold" onclick="enterVillage()">'+DATA.village+'へ</button>'+
    '<button class="bigbtn" onclick="openHelp()">遊び方</button>'+
    '<p class="small">v1.0　挑戦'+profile.runs+'回　最高到達'+profile.best+'階'+(profile.cleared?'　クリア済み':'')+'</p>');
}
function enterVillage(){mode='village';closePanel();log(DATA.village+'に着いた。メニューから施設を使おう。');startBgm();update();openVillageMenu();}
function resumeRun(){
  const saved=load('meikyu_run_v1');if(!saved){enterVillage();return;}
  run=saved;inventory=run.inventory;equipW=run.equipW;equipS=run.equipS;
  // uid衝突回避
  const all=[...run.inventory,...profile.warehouse];
  uidSeq=Math.max(1,...all.map(i=>i.uid||0))+1;
  mode='dungeon';closePanel();log(run.floor+'階から再開した。');startBgm();update();
}
window.MEIKYU={get run(){return run},get mode(){return mode},get profile(){return profile},startRun,tryMove,useStairs,enterVillage,DATA,makeItem,genFloor};
showTitle();
log('迷宮サラリーマン v1.0');
