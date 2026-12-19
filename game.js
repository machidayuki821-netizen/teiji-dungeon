// 『迷宮サラリーマン』 v2.1 - オリジナル作品。素材・名称・音はすべて自作。
'use strict';
const $ = id => document.getElementById(id);
const cv = $('game'), ctx = cv.getContext('2d');
ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality='high';
const TILE = 72, VIEW = 11, MW = 44, MH = 30;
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
  // 戻り値: スティック連続移動を続けてよいか（定時ダンジョン方式）
  if(mode!=='dungeon'||!run)return false;
  const p=run.player;
  p.dir=DIRS.findIndex(d=>d[0]===dx&&d[1]===dy);
  if(faceMode){faceMode=false;log('向きを変えた。');update();return false;}
  if(p.status.sleep>0){log('眠っていて動けない！');endTurn();return false;}
  if(p.status.freeze>0){log('金縛りで動けない！');endTurn();return false;}
  if(p.status.confuse>0&&chance(.6)){const d=pick(DIRS);dx=d[0];dy=d[1];log('混乱してふらついた！');}
  const nx=p.x+dx,ny=p.y+dy,m=monsterAt(nx,ny);
  if(m){attackMonster(m);endTurn();return false;} // 攻撃したら連続移動は止める
  if(tileAt(nx,ny)===0){update();return false;} // 壁: 向きだけ変わる
  if(dx&&dy&&(tileAt(p.x+dx,p.y)===0&&tileAt(p.x,p.y+dy)===0)){update();return false;}
  const prevRoom=roomAt(p.x,p.y), hpBefore=p.hp, invBefore=run.inventory.length;
  const seenBefore=new Set(run.monsters.filter(mm=>mm.hp>0&&visible(mm.x,mm.y)));
  p.x=nx;p.y=ny;lastMoveAt=performance.now();
  onStep();if(!run)return false;endTurn();if(!run)return false;
  // 連続移動を止める場所: 階段・拾い物・部屋と通路の境目・分かれ道・新しい敵・隣の敵・被弾
  let keep=true;
  if(run.stairs&&p.x===run.stairs.x&&p.y===run.stairs.y)keep=false;
  if(run.inventory.length!==invBefore)keep=false;
  const nowRoom=roomAt(p.x,p.y);
  if((!prevRoom&&nowRoom)||(prevRoom&&!nowRoom))keep=false;
  if(!nowRoom){let n=0;for(const d of [[0,-1],[1,0],[0,1],[-1,0]])if(tileAt(p.x+d[0],p.y+d[1])>0)n++;if(n>=3)keep=false;}
  for(const mm of run.monsters){if(mm.hp<=0)continue;
    if(visible(mm.x,mm.y)&&!seenBefore.has(mm))keep=false;
    if(dist(p,mm)<=1)keep=false;}
  if(p.hp<hpBefore)keep=false;
  return keep;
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
  m.hp-=dmg;m.awake=true;sfx('hit');fxHit(m,dmg);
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
  log(d.name+'を倒した！経験値'+d.exp);fxBurst(m.x,m.y,'#ffe082');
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
  const p=run.player;p.hp-=n;fxHurt(n);if(msg)log(msg+'（'+n+'ダメージ）');sfx('hurt');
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
  '<h3>操作</h3><p>スティック：なぞって8方向移動（短く倒すと1歩、倒し続けると連続移動）／タップ：その方向へ移動・攻撃／長押し：調べる<br>攻撃・待つ・向き変更ボタンも使える。「向き」を押してからスティックを倒すと、向きだけ変えられる。キーボードは矢印＋QWEADZXC、Space待機、Enter階段、I持ち物。</p>'+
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

// ---------- 描画 v2.1（オリジナル生成スプライト＋手描き風タイル） ----------
const IMG={};
for(const k of['hero','monsters_a','monsters_b','items']){const im=new Image();im.src=(window.SPRITE_DATA&&window.SPRITE_DATA[k])||('img/v2/'+k+'.webp');im.onload=()=>draw();IMG[k]=im;}
const MON_SPRITE={slime:['monsters_a',0],rat:['monsters_a',1],bat:['monsters_a',2],goblin:['monsters_a',3],mushroom:['monsters_a',4],thief:['monsters_a',5],skeleton:['monsters_a',6],orc:['monsters_a',7],mimic:['monsters_a',8],mage:['monsters_a',9],sleeper:['monsters_a',10],splitter:['monsters_a',11],ogre:['monsters_b',0],gargoyle:['monsters_b',1],dullahan:['monsters_b',2],ghost:['monsters_b',3],wyvern:['monsters_b',4],reaper:['monsters_b',5],dragon:['monsters_b',6]};
const MON_SIZE={dragon:220,ogre:150,gargoyle:146,wyvern:150,reaper:140,dullahan:140,orc:130,mage:124,skeleton:124,thief:118,goblin:114,slime:104,splitter:112,rat:108,bat:118,mushroom:112,mimic:112,sleeper:112,ghost:124};
function itemSprite(it){
  if(it.id==='treasure')return['monsters_b',7];
  if(it.id==='w_flame')return['items',8]; if(it.id==='w_ice'||it.id==='w_thunder'||it.id==='w_holy')return['items',9];
  if(it.id==='w_wood')return['items',10]; if(it.id==='s_wood')return['items',11];
  const k=def(it).kind;
  return['items',{weapon:0,shield:1,scroll:2,pot:3,staff:4,herb:5,food:it.id==='bento_deluxe'?7:6}[k]??0];
}
function drawSprite(sheet,idx,cx,bottom,size,flip){
  const im=IMG[sheet];if(!im||!im.complete||!im.naturalWidth)return false;
  const cell=256,sx=(idx%4)*cell,sy=Math.floor(idx/4)*cell;
  ctx.save();ctx.translate(cx,bottom);if(flip)ctx.scale(-1,1);
  ctx.drawImage(im,sx,sy,cell,cell,-size/2,-size,size,size);ctx.restore();return true;
}
function drawHeroSprite(row,frame,cx,bottom,size,flip){
  const im=IMG.hero;if(!im||!im.complete||!im.naturalWidth)return false;
  ctx.save();ctx.translate(cx,bottom);if(flip)ctx.scale(-1,1);
  ctx.drawImage(im,frame*256,row*256,256,256,-size/2,-size,size,size);ctx.restore();return true;
}
// --- アニメーション状態 ---
let fx=[],lastMoveAt=0,heroAttackAt=0,heroHurtAt=0,heroRow=0;
const dispP={x:null,y:null},dispM=new WeakMap(),hitAt=new WeakMap();
function fxHit(m,dmg){hitAt.set(m,performance.now());heroAttackAt=performance.now();
  fx.push({type:'slash',x:m.x,y:m.y,t0:performance.now(),dur:260});
  fx.push({type:'num',x:m.x,y:m.y,t0:performance.now(),dur:750,text:dmg,color:'#fff176'});}
function fxHurt(n){heroHurtAt=performance.now();if(run)fx.push({type:'num',x:run.player.x,y:run.player.y,t0:performance.now(),dur:750,text:n,color:'#ff8a80'});}
function fxBurst(x,y,color){for(let i=0;i<16;i++)fx.push({type:'particle',x,y,t0:performance.now(),dur:520+Math.random()*320,vx:(Math.random()-.5)*2.6,vy:-Math.random()*2.2-.4,color});}
function hash(x,y){let h=(x*374761393+y*668265263)^0x5bf03635;h=(h^(h>>13))*1274126177;return((h^(h>>16))>>>0)/4294967295;}
function rr(x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r);}
function shadow(cx,cy,w){ctx.save();ctx.fillStyle='rgba(0,0,0,.38)';ctx.beginPath();ctx.ellipse(cx,cy,w,w*.30,0,0,Math.PI*2);ctx.fill();ctx.restore();}
const PAL={
 '洞窟':{floor:['#a07a52','#96714c','#aa845c'],grout:'#6b4f33',wallTop:'#4f3d2f',wallFace:'#3a2b20',wallDark:'#241a12',accent:'#ffb74d',prop:'#a1887f'},
 '古代遺跡':{floor:['#b3a37e','#a6956f','#bcae8a'],grout:'#7d7050',wallTop:'#9a8a66',wallFace:'#6f6248',wallDark:'#524734',accent:'#ffd54f',prop:'#8d7f5c'},
 '溶岩地帯':{floor:['#77503f','#6b4636','#825846'],grout:'#402a20',wallTop:'#3d2a24',wallFace:'#33201b',wallDark:'#211310',accent:'#ff7043',prop:'#795548'},
 '最深部の神殿':{floor:['#546e7a','#4a626e','#5d7885'],grout:'#2e424c',wallTop:'#455a64',wallFace:'#2c3a41',wallDark:'#1a262c',accent:'#80deea',prop:'#607d8b'},
};
function drawFloorTile(sx,sy,x,y,pal,themeName,now){
  const h=hash(x,y),T=TILE;
  ctx.fillStyle=pal.floor[Math.floor(h*3)];ctx.fillRect(sx,sy,T,T);
  // 石畳の目地と面取り
  ctx.strokeStyle=pal.grout;ctx.lineWidth=3;ctx.strokeRect(sx+1.5,sy+1.5,T-3,T-3);
  ctx.strokeStyle='rgba(255,255,255,.13)';ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(sx+3,sy+T-3);ctx.lineTo(sx+3,sy+3);ctx.lineTo(sx+T-3,sy+3);ctx.stroke();
  ctx.strokeStyle='rgba(0,0,0,.18)';
  ctx.beginPath();ctx.moveTo(sx+T-3,sy+3);ctx.lineTo(sx+T-3,sy+T-3);ctx.lineTo(sx+3,sy+T-3);ctx.stroke();
  // 斑点・ひび
  for(let i=0;i<7;i++){const hx=hash(x*7+i,y*13-i),hy=hash(x*3-i,y*11+i);
    ctx.fillStyle=i%2?'rgba(0,0,0,.10)':'rgba(255,255,255,.07)';
    ctx.beginPath();ctx.ellipse(sx+8+hx*(T-16),sy+8+hy*(T-16),2+hx*4,1.5+hy*3,hx*3,0,Math.PI*2);ctx.fill();}
  if(h>.72){ctx.strokeStyle='rgba(0,0,0,.28)';ctx.lineWidth=1.6;ctx.beginPath();
    let cx=sx+12+h*40,cy=sy+10;ctx.moveTo(cx,cy);
    for(let i=0;i<4;i++){cx+=(hash(x+i,y)-.5)*22;cy+=13;ctx.lineTo(cx,cy);}ctx.stroke();}
  // 小道具（隅に小さく）
  if(h>.86){ // 小石／結晶／骨
    const px0=sx+10+h*44,py0=sy+T-13;
    if(themeName==='洞窟'||themeName==='最深部の神殿'){
      const g=ctx.createRadialGradient(px0,py0-8,1,px0,py0-8,20);
      g.addColorStop(0,themeName==='洞窟'?'rgba(255,183,77,.55)':'rgba(128,222,234,.55)');g.addColorStop(1,'rgba(0,0,0,0)');
      ctx.fillStyle=g;ctx.fillRect(px0-20,py0-28,40,40);
      ctx.fillStyle=themeName==='洞窟'?'#ffb74d':'#80deea';
      ctx.beginPath();ctx.moveTo(px0,py0-20);ctx.lineTo(px0+6,py0);ctx.lineTo(px0-6,py0);ctx.closePath();ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.75)';ctx.beginPath();ctx.moveTo(px0,py0-20);ctx.lineTo(px0+3,py0-4);ctx.lineTo(px0-1,py0-4);ctx.closePath();ctx.fill();
    }else{ctx.fillStyle=pal.prop;ctx.beginPath();ctx.ellipse(px0,py0,9,5.5,0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.18)';ctx.beginPath();ctx.ellipse(px0-3,py0-2,4.5,2.4,0,0,Math.PI*2);ctx.fill();}
  }
}
function drawWallTile(sx,sy,x,y,pal,belowFloor,now){
  const T=TILE,h=hash(x,y);
  // 天面
  ctx.fillStyle=pal.wallTop;ctx.fillRect(sx,sy,T,T);
  for(let i=0;i<6;i++){const hx=hash(x*5+i,y*7-i),hy=hash(x*9-i,y*3+i);
    ctx.fillStyle=i%2?'rgba(0,0,0,.14)':'rgba(255,255,255,.08)';
    ctx.beginPath();ctx.ellipse(sx+7+hx*(T-14),sy+7+hy*(T-30),3+hx*6,2+hy*4,0,0,Math.PI*2);ctx.fill();}
  if(belowFloor){
    // 正面（高さの表現）
    const fy=sy+T-30;
    const grad=ctx.createLinearGradient(0,fy,0,sy+T);
    grad.addColorStop(0,pal.wallFace);grad.addColorStop(1,pal.wallDark);
    ctx.fillStyle=grad;ctx.fillRect(sx,fy,T,30);
    ctx.fillStyle='rgba(255,255,255,.22)';ctx.fillRect(sx,fy,T,3);
    ctx.strokeStyle='rgba(0,0,0,.35)';ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(sx,fy+15);ctx.lineTo(sx+T,fy+15);ctx.stroke();
    const off=(y%2)*24+h*8;
    for(let bx=sx+off-24;bx<sx+T;bx+=36){ctx.beginPath();ctx.moveTo(bx,fy);ctx.lineTo(bx,fy+15);ctx.moveTo(bx+18,fy+15);ctx.lineTo(bx+18,sy+T);ctx.stroke();}
    // 松明（ときどき）
    if(h>.78){
      const tx=sx+T/2,ty=fy+8,flick=Math.sin(now/90+x*7)*2;
      const g=ctx.createRadialGradient(tx,ty-8,2,tx,ty-8,58);
      g.addColorStop(0,'rgba(255,190,80,.65)');g.addColorStop(1,'rgba(255,120,0,0)');
      ctx.fillStyle=g;ctx.fillRect(tx-58,ty-66,116,116);
      ctx.fillStyle='#4e342e';ctx.fillRect(tx-2.5,ty,5,13);
      const fg=ctx.createRadialGradient(tx,ty-6+flick*.3,1,tx,ty-6,13);
      fg.addColorStop(0,'#fff8e1');fg.addColorStop(.45,'#ffb300');fg.addColorStop(1,'rgba(230,81,0,.15)');
      ctx.fillStyle=fg;ctx.beginPath();ctx.ellipse(tx,ty-7,6.5,11+flick,0,0,Math.PI*2);ctx.fill();
    }
  }
  ctx.strokeStyle='rgba(0,0,0,.30)';ctx.lineWidth=2;ctx.strokeRect(sx+1,sy+1,T-2,T-2);
}
function draw(){
  const now=performance.now();
  ctx.clearRect(0,0,cv.width,cv.height);
  if(mode==='village'||mode==='title'){drawVillage(now);return;}
  if(!run)return;
  const p=run.player,theme=themeOf(run.floor,run.type),pal=PAL[theme.name]||PAL['洞窟'];
  // 主人公の表示位置をなめらかに追従
  if(dispP.x===null||Math.abs(dispP.x-p.x)>2.5||Math.abs(dispP.y-p.y)>2.5){dispP.x=p.x;dispP.y=p.y;}
  dispP.x+=(p.x-dispP.x)*.28;dispP.y+=(p.y-dispP.y)*.28;
  const camX=dispP.x-(VIEW-1)/2,camY=dispP.y-(VIEW-1)/2;
  const W=cv.width;
  ctx.fillStyle='#06090b';ctx.fillRect(0,0,W,W);
  const x0=Math.floor(camX)-1,x1=Math.ceil(camX)+VIEW,y0=Math.floor(camY)-1,y1=Math.ceil(camY)+VIEW;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const sx=(x-camX)*TILE,sy=(y-camY)*TILE;
    if(x<0||y<0||x>=MW||y>=MH){ctx.fillStyle='#04070a';ctx.fillRect(sx,sy,TILE,TILE);continue;}
    const vis=visible(x,y),key=x+','+y;
    if(vis)run.explored[key]=true;
    if(!run.explored[key]){ctx.fillStyle='#05080a';ctx.fillRect(sx,sy,TILE,TILE);continue;}
    const t=run.grid[y][x];
    if(t===0)drawWallTile(sx,sy,x,y,pal,y+1<MH&&run.grid[y+1][x]>0,now);
    else{
      drawFloorTile(sx,sy,x,y,pal,theme.name,now);
      if(t===2){ // 水場
        const g=ctx.createLinearGradient(sx,sy,sx,sy+TILE);
        g.addColorStop(0,'rgba(41,182,246,.78)');g.addColorStop(1,'rgba(2,119,189,.88)');
        ctx.fillStyle=g;rr(sx+3,sy+3,TILE-6,TILE-6,10);ctx.fill();
        ctx.strokeStyle='rgba(255,255,255,.55)';ctx.lineWidth=2.4;
        for(let i=0;i<2;i++){const wy=sy+22+i*26+Math.sin(now/420+x+i*2)*3;
          ctx.beginPath();ctx.moveTo(sx+12,wy);
          ctx.quadraticCurveTo(sx+26,wy-6,sx+38,wy);ctx.quadraticCurveTo(sx+50,wy+6,sx+60,wy);ctx.stroke();}
      }
      if(t===3){ // 溶岩
        const g=ctx.createRadialGradient(sx+TILE/2,sy+TILE/2,4,sx+TILE/2,sy+TILE/2,TILE*.72);
        g.addColorStop(0,'#ffeb3b');g.addColorStop(.45,'#fb8c00');g.addColorStop(1,'#bf360c');
        ctx.fillStyle=g;rr(sx+2,sy+2,TILE-4,TILE-4,9);ctx.fill();
        ctx.fillStyle='rgba(62,39,35,.85)';
        for(let i=0;i<3;i++){const hx=hash(x*3+i,y*7),hy=hash(x,y*5+i);
          ctx.beginPath();ctx.ellipse(sx+14+hx*44,sy+14+hy*44,7+hx*8,4+hy*5,hx*3,0,Math.PI*2);ctx.fill();}
        const bub=Math.sin(now/300+x*9+y*5);
        if(bub>.55){ctx.fillStyle='rgba(255,248,225,.9)';ctx.beginPath();ctx.arc(sx+20+hash(x,y)*32,sy+24+hash(y,x)*26,3+bub*3,0,Math.PI*2);ctx.fill();}
      }
    }
    if(!vis){ctx.fillStyle='rgba(4,10,24,.46)';ctx.fillRect(sx,sy,TILE,TILE);}
  }
  const toScreen=(x,y)=>({x:(x-camX)*TILE+TILE/2,y:(y-camY)*TILE+TILE/2});
  // 階段
  if(run.stairs&&run.explored[run.stairs.x+','+run.stairs.y]){
    const s=toScreen(run.stairs.x,run.stairs.y);
    ctx.fillStyle='#0a0f14';rr(s.x-30,s.y-26,60,56,8);ctx.fill();
    for(let i=0;i<5;i++){const w=56-i*8,yy=s.y-22+i*11;
      const g=ctx.createLinearGradient(0,yy,0,yy+10);
      g.addColorStop(0,'#eceff1');g.addColorStop(1,'#78909c');
      ctx.fillStyle=g;rr(s.x-w/2,yy,w,10,3);ctx.fill();
      ctx.fillStyle='rgba(0,0,0,.25)';ctx.fillRect(s.x-w/2,yy+8,w,2);}
    const g=ctx.createRadialGradient(s.x,s.y,2,s.x,s.y,52);
    g.addColorStop(0,'rgba(255,224,130,.28)');g.addColorStop(1,'rgba(255,224,130,0)');
    ctx.fillStyle=g;ctx.fillRect(s.x-52,s.y-52,104,104);
  }
  for(const t of run.traps)if(t.seen&&visible(t.x,t.y)){
    const s=toScreen(t.x,t.y);
    ctx.fillStyle='#546e7a';rr(s.x-24,s.y-16,48,34,6);ctx.fill();
    ctx.strokeStyle='#263238';ctx.lineWidth=3;rr(s.x-24,s.y-16,48,34,6);ctx.stroke();
    ctx.fillStyle='#cfd8dc';
    for(let i=-1;i<=1;i++){ctx.beginPath();ctx.moveTo(s.x+i*15-6,s.y+12);ctx.lineTo(s.x+i*15,s.y-12);ctx.lineTo(s.x+i*15+6,s.y+12);ctx.closePath();ctx.fill();}
  }
  // エンティティ（Yソート）
  const ents=[];
  for(const fi of run.items)if(visible(fi.x,fi.y))ents.push({y:fi.y,kind:'item',fi});
  for(const m of run.monsters)if(m.hp>0&&visible(m.x,m.y))ents.push({y:m.y,kind:'mon',m});
  ents.push({y:dispP.y,kind:'hero'});
  ents.sort((a,b)=>a.y-b.y);
  for(const e of ents){
    if(e.kind==='item'){
      const s=toScreen(e.fi.x,e.fi.y),bob=Math.sin(now/380+e.fi.x*3+e.fi.y)*3;
      const g=ctx.createRadialGradient(s.x,s.y,2,s.x,s.y,36);
      g.addColorStop(0,'rgba(255,236,179,.50)');g.addColorStop(1,'rgba(255,236,179,0)');
      ctx.fillStyle=g;ctx.fillRect(s.x-36,s.y-36,72,72);
      shadow(s.x,s.y+24,20);
      const[sheet,idx]=itemSprite(e.fi.item);
      drawSprite(sheet,idx,s.x,s.y+28+bob,e.fi.item.id==='treasure'?112:80);
    }else if(e.kind==='mon'){
      const m=e.m;
      let d=dispM.get(m);if(!d||Math.abs(d.x-m.x)>2.5||Math.abs(d.y-m.y)>2.5){d={x:m.x,y:m.y};dispM.set(m,d);}
      d.x+=(m.x-d.x)*.24;d.y+=(m.y-d.y)*.24;
      const s=toScreen(d.x,d.y),size=MON_SIZE[m.id]||88;
      const hover=(DATA.monsters[m.id].shape==='bird'||DATA.monsters[m.id].shape==='ghost')?Math.sin(now/300+m.x*5)*6-8:0;
      const squash=DATA.monsters[m.id].shape==='slime'?1+Math.sin(now/240+m.x*7)*.06:1;
      shadow(s.x,s.y+30,size*.30);
      ctx.save();ctx.translate(s.x,s.y+34+hover);ctx.scale(2-squash,squash);ctx.translate(-s.x,-(s.y+34+hover));
      const hit=now-(hitAt.get(m)||0)<130;
      if(hit)ctx.filter='brightness(2.4) saturate(.4)';
      if(m.status&&m.status.sleep>0)ctx.globalAlpha=.82;
      if(m.disguised)drawSprite('items',5,s.x,s.y+30+bobSmall(now),56);
      else{const[sheet,idx]=MON_SPRITE[m.id];drawSprite(sheet,idx,s.x,s.y+34+hover,size,p.x<m.x);}
      ctx.restore();ctx.filter='none';ctx.globalAlpha=1;
      if(m.hp<m.maxhp){
        const w=Math.min(64,size*.72);
        ctx.fillStyle='rgba(0,0,0,.65)';rr(s.x-w/2,s.y+38,w,8,4);ctx.fill();
        const hg=ctx.createLinearGradient(0,s.y+38,0,s.y+46);
        hg.addColorStop(0,'#ff8a80');hg.addColorStop(1,'#c62828');
        ctx.fillStyle=hg;rr(s.x-w/2+1,s.y+39,(w-2)*clamp(m.hp/m.maxhp,0,1),6,3);ctx.fill();
      }
      if(m.status&&m.status.sleep>0){ctx.fillStyle='#bbdefb';ctx.font='bold 26px sans-serif';
        ctx.fillText('Z',s.x+size*.30,s.y-size*.55+Math.sin(now/400)*3);}
      if(m.status&&m.status.confuse>0){ctx.fillStyle='#fff59d';ctx.font='bold 22px sans-serif';ctx.fillText('？',s.x+size*.28,s.y-size*.55);}
    }else{
      const s=toScreen(dispP.x,dispP.y);
      const row=p.dir===0||p.dir===1||p.dir===7?3:(p.dir===2||p.dir===3)?2:(p.dir===6||p.dir===5)?1:0;
      heroRow=row;
      const moving=Math.abs(dispP.x-p.x)>.04||Math.abs(dispP.y-p.y)>.04||now-lastMoveAt<280;
      const frame=moving?Math.floor(now/130)%4:0;
      const atkT=(now-heroAttackAt)/260;
      const lunge=atkT<1?Math.sin(atkT*Math.PI)*16:0;
      const dvec=DIRS[p.dir];
      const hurt=now-heroHurtAt<200;
      const shake=hurt?(Math.random()-.5)*6:0;
      // 向きマーカー
      ctx.save();ctx.fillStyle='rgba(255,213,79,.85)';
      ctx.translate(s.x+dvec[0]*34,s.y+30+dvec[1]*16);ctx.rotate(Math.atan2(dvec[1],dvec[0]));
      ctx.beginPath();ctx.moveTo(9,0);ctx.lineTo(-6,-6);ctx.lineTo(-6,6);ctx.closePath();ctx.fill();ctx.restore();
      shadow(s.x,s.y+34,30);
      ctx.save();
      if(hurt)ctx.filter='brightness(2.2) sepia(.6) hue-rotate(-35deg)';
      const idleBob=moving?0:Math.sin(now/520)*1.6;
      drawHeroSprite(row,frame,s.x+dvec[0]*lunge+shake,s.y+40+dvec[1]*lunge*.6+idleBob,152);
      ctx.restore();ctx.filter='none';
      if(p.status.sleep>0){ctx.fillStyle='#bbdefb';ctx.font='bold 26px sans-serif';ctx.fillText('Z',s.x+34,s.y-52+Math.sin(now/400)*3);}
    }
  }
  // エフェクト
  fx=fx.filter(f=>now-f.t0<f.dur);
  for(const f of fx){
    const t=(now-f.t0)/f.dur,s=toScreen(f.x,f.y);
    if(f.type==='slash'){
      ctx.save();ctx.translate(s.x,s.y-8);ctx.rotate(-.7+t*1.5);
      ctx.strokeStyle='rgba(255,255,255,'+(1-t)+')';ctx.lineWidth=9-t*5;ctx.lineCap='round';
      ctx.beginPath();ctx.arc(0,0,40,-.9,.9);ctx.stroke();
      ctx.strokeStyle='rgba(255,213,79,'+(1-t)*.8+')';ctx.lineWidth=4;
      ctx.beginPath();ctx.arc(0,0,48,-.8,.8);ctx.stroke();ctx.restore();
    }else if(f.type==='num'){
      ctx.save();ctx.globalAlpha=1-t*t;ctx.font='bold 30px sans-serif';ctx.textAlign='center';
      ctx.lineWidth=5;ctx.strokeStyle='rgba(0,0,0,.75)';
      const yy=s.y-58-t*44;ctx.strokeText(f.text,s.x,yy);ctx.fillStyle=f.color;ctx.fillText(f.text,s.x,yy);ctx.restore();
    }else if(f.type==='particle'){
      ctx.save();ctx.globalAlpha=1-t;ctx.fillStyle=f.color;
      ctx.beginPath();ctx.arc(s.x+f.vx*t*46,s.y-14+f.vy*t*46+t*t*56,3.4*(1-t)+1,0,Math.PI*2);ctx.fill();ctx.restore();
    }
  }
  // 照明とビネット
  const ps=toScreen(dispP.x,dispP.y);
  const lg=ctx.createRadialGradient(ps.x,ps.y-10,TILE*1.7,ps.x,ps.y-10,TILE*5.6);
  lg.addColorStop(0,'rgba(0,0,10,0)');lg.addColorStop(.62,'rgba(0,0,16,.16)');lg.addColorStop(1,'rgba(0,0,12,.62)');
  ctx.fillStyle=lg;ctx.fillRect(0,0,W,W);
  drawMinimap(now);
}
function bobSmall(now){return Math.sin(now/380)*3;}
function drawMinimap(now){
  const mm=$('minimap');if(!mm||!run)return;mm.style.display='block';
  const c=mm.getContext('2d');c.clearRect(0,0,132,90);
  c.fillStyle='rgba(8,12,16,.78)';c.fillRect(0,0,132,90);
  for(let y=0;y<MH;y++)for(let x=0;x<MW;x++){
    if(!run.explored[x+','+y])continue;
    c.fillStyle=run.grid[y][x]===0?'#37474f':'#b0a284';
    c.fillRect(x*3,y*3,3,3);
  }
  if(run.stairs&&run.explored[run.stairs.x+','+run.stairs.y]){c.fillStyle='#ffd54f';c.fillRect(run.stairs.x*3-1,run.stairs.y*3-1,5,5);}
  c.fillStyle='#ef5350';
  for(const m of run.monsters)if(m.hp>0&&visible(m.x,m.y))c.fillRect(m.x*3,m.y*3,3,3);
  c.fillStyle='#fff';c.beginPath();c.arc(run.player.x*3+1.5,run.player.y*3+1.5,3.4,0,Math.PI*2);c.fill();
  c.strokeStyle='#1565c0';c.lineWidth=2;c.stroke();
}
function drawNPC(cx,baseY,scale,hair,dress,skin){
  ctx.save();ctx.translate(cx,baseY);ctx.scale(scale,scale);
  shadow(0,2,26);
  ctx.fillStyle=dress;ctx.beginPath();ctx.moveTo(-17,0);ctx.quadraticCurveTo(-14,-42,-7,-52);ctx.lineTo(7,-52);ctx.quadraticCurveTo(14,-42,17,0);ctx.closePath();ctx.fill();
  ctx.fillStyle='rgba(255,255,255,.92)';ctx.beginPath();ctx.moveTo(-9,-2);ctx.lineTo(-7,-38);ctx.lineTo(7,-38);ctx.lineTo(9,-2);ctx.closePath();ctx.fill();
  ctx.fillStyle=skin;ctx.beginPath();ctx.arc(0,-66,17,0,Math.PI*2);ctx.fill();
  ctx.fillStyle=hair;ctx.beginPath();ctx.arc(0,-72,18,Math.PI*.95,Math.PI*2.05);ctx.quadraticCurveTo(16,-52,11,-48);ctx.quadraticCurveTo(8,-66,0,-67);ctx.quadraticCurveTo(-8,-66,-11,-48);ctx.quadraticCurveTo(-16,-52,-18,-70);ctx.closePath();ctx.fill();
  ctx.fillStyle='#263238';ctx.beginPath();ctx.arc(-6,-65,2,0,Math.PI*2);ctx.arc(6,-65,2,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#b23b3b';ctx.lineWidth=2;ctx.beginPath();ctx.arc(0,-58,4.5,.15*Math.PI,.85*Math.PI);ctx.stroke();
  ctx.restore();
}
function drawVillage(now){
  const W=cv.width;
  const sky=ctx.createLinearGradient(0,0,0,430);
  sky.addColorStop(0,'#5aa7dd');sky.addColorStop(.6,'#a8d4f0');sky.addColorStop(1,'#e3f2fd');
  ctx.fillStyle=sky;ctx.fillRect(0,0,W,440);
  const sg=ctx.createRadialGradient(668,96,8,668,96,120);
  sg.addColorStop(0,'rgba(255,248,190,1)');sg.addColorStop(.25,'rgba(255,235,140,.85)');sg.addColorStop(1,'rgba(255,235,140,0)');
  ctx.fillStyle=sg;ctx.fillRect(520,0,272,240);
  ctx.fillStyle='#fff59d';ctx.beginPath();ctx.arc(668,96,38,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='rgba(255,255,255,.92)';
  for(let i=0;i<4;i++){const cx=((now/90+i*230)%980)-90,cy=62+i*44;
    for(const[dx,dy,r]of[[0,0,30],[30,4,23],[-30,6,21],[8,-12,22]]){ctx.beginPath();ctx.arc(cx+dx,cy+dy,r,0,Math.PI*2);ctx.fill();}}
  // 山と丘
  ctx.fillStyle='#7fa8c9';ctx.beginPath();ctx.moveTo(0,360);ctx.lineTo(130,210);ctx.lineTo(250,330);ctx.lineTo(380,190);ctx.lineTo(520,340);ctx.lineTo(650,230);ctx.lineTo(792,350);ctx.lineTo(792,440);ctx.lineTo(0,440);ctx.closePath();ctx.fill();
  ctx.fillStyle='rgba(255,255,255,.85)';
  for(const[mx,my]of[[130,210],[380,190],[650,230]]){ctx.beginPath();ctx.moveTo(mx-34,my+42);ctx.lineTo(mx,my);ctx.lineTo(mx+34,my+42);ctx.lineTo(mx+12,my+30);ctx.lineTo(mx,my+42);ctx.lineTo(mx-14,my+28);ctx.closePath();ctx.fill();}
  const gr=ctx.createLinearGradient(0,400,0,W);
  gr.addColorStop(0,'#8bc34a');gr.addColorStop(1,'#558b2f');
  ctx.fillStyle=gr;ctx.fillRect(0,408,W,W-408);
  for(let i=0;i<260;i++){const gx=hash(i,7)*W,gy=420+hash(3,i)*360;
    ctx.strokeStyle=i%3?'rgba(46,125,50,.55)':'rgba(174,213,129,.6)';ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(gx,gy);ctx.lineTo(gx+3,gy-8-hash(i,i)*7);ctx.stroke();}
  // 広場の石畳
  ctx.save();ctx.beginPath();ctx.ellipse(396,690,330,105,0,0,Math.PI*2);ctx.clip();
  ctx.fillStyle='#c9b48c';ctx.fillRect(40,580,712,220);
  for(let y=0;y<6;y++)for(let x=0;x<16;x++){
    ctx.fillStyle=(x+y)%2?'#d6c298':'#bfa87e';
    rr(52+x*44+(y%2)*20,592+y*34,40,30,9);ctx.fill();
    ctx.strokeStyle='rgba(90,70,40,.35)';ctx.lineWidth=2;ctx.stroke();}
  ctx.restore();
  const houses=[
    {x:38,label:'道具屋',roof:'#c62828',wall:'#fff3e0',npc:['#6d4c41','#ef6c00','#ffcc99']},
    {x:296,label:'倉庫',roof:'#2e7d32',wall:'#f1f8e9',npc:['#263238','#546e7a','#ffcc99']},
    {x:554,label:'合成屋',roof:'#1565c0',wall:'#e3f2fd',npc:['#4e342e','#6a1b9a','#e8b088']},
  ];
  ctx.textAlign='center';
  for(const h of houses){
    shadow(h.x+100,478,104);
    // 壁（漆喰＋木組み）
    ctx.fillStyle=h.wall;rr(h.x,330,200,148,8);ctx.fill();
    ctx.strokeStyle='#6d4c41';ctx.lineWidth=7;rr(h.x,330,200,148,8);ctx.stroke();
    ctx.lineWidth=5;ctx.beginPath();
    ctx.moveTo(h.x+52,330);ctx.lineTo(h.x+52,478);ctx.moveTo(h.x+148,330);ctx.lineTo(h.x+148,478);
    ctx.moveTo(h.x,404);ctx.lineTo(h.x+200,404);ctx.stroke();
    // 屋根
    const rg=ctx.createLinearGradient(0,258,0,348);
    rg.addColorStop(0,h.roof);rg.addColorStop(1,'#4e342e');
    ctx.fillStyle=rg;ctx.beginPath();
    ctx.moveTo(h.x-26,348);ctx.lineTo(h.x+100,252);ctx.lineTo(h.x+226,348);
    ctx.quadraticCurveTo(h.x+100,322,h.x-26,348);ctx.closePath();ctx.fill();
    ctx.strokeStyle='rgba(0,0,0,.35)';ctx.lineWidth=4;ctx.stroke();
    ctx.strokeStyle='rgba(0,0,0,.28)';ctx.lineWidth=3;
    for(let i=1;i<5;i++){ctx.beginPath();ctx.moveTo(h.x-24+i*8,344-i*3);
      ctx.quadraticCurveTo(h.x+100,252+i*19,h.x+224-i*8,344-i*3);ctx.stroke();}
    ctx.fillStyle='#8d6e63';rr(h.x+150,262,26,44,4);ctx.fill();
    // 窓と扉
    for(const wx of[h.x+18,h.x+140]){
      ctx.fillStyle='#ffe082';rr(wx,356,42,44,6);ctx.fill();
      ctx.strokeStyle='#5d4037';ctx.lineWidth=5;rr(wx,356,42,44,6);ctx.stroke();
      ctx.beginPath();ctx.moveTo(wx+21,356);ctx.lineTo(wx+21,400);ctx.moveTo(wx,378);ctx.lineTo(wx+42,378);ctx.stroke();}
    ctx.fillStyle='#5d4037';rr(h.x+76,392,48,86,20);ctx.fill();
    ctx.strokeStyle='#3e2723';ctx.lineWidth=4;rr(h.x+76,392,48,86,20);ctx.stroke();
    ctx.fillStyle='#ffd54f';ctx.beginPath();ctx.arc(h.x+112,438,5,0,Math.PI*2);ctx.fill();
    // 看板
    ctx.fillStyle='#6d4c41';rr(h.x+42,300,116,40,9);ctx.fill();
    ctx.strokeStyle='#ffd54f';ctx.lineWidth=3;rr(h.x+42,300,116,40,9);ctx.stroke();
    ctx.fillStyle='#fff8e1';ctx.font='bold 27px sans-serif';ctx.fillText(h.label,h.x+100,329);
  }
  // 木
  for(const[tx,ty,s]of[[18,560,1],[742,566,1.1],[86,640,.8],[700,652,.85]]){
    ctx.fillStyle='#5d4037';ctx.fillRect(tx-7*s,ty-58*s,14*s,62*s);
    for(const[dx,dy,r,c]of[[0,-96,46,'#2e7d32'],[-34,-72,34,'#388e3c'],[34,-72,34,'#43a047'],[0,-66,38,'#66bb6a']]){
      ctx.fillStyle=c;ctx.beginPath();ctx.arc(tx+dx*s,ty+dy*s,r*s,0,Math.PI*2);ctx.fill();}
    ctx.fillStyle='rgba(255,255,255,.20)';ctx.beginPath();ctx.arc(tx-14*s,ty-104*s,18*s,0,Math.PI*2);ctx.fill();
  }
  for(const h of houses)drawNPC(h.x+168,490,.98,h.npc[0],h.npc[1],h.npc[2]);
  // 迷宮入口
  shadow(396,772,118);
  ctx.fillStyle='#607d8b';rr(292,586,208,188,18);ctx.fill();
  ctx.strokeStyle='#37474f';ctx.lineWidth=6;rr(292,586,208,188,18);ctx.stroke();
  ctx.strokeStyle='rgba(0,0,0,.25)';ctx.lineWidth=3;
  for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(292,586+i*47);ctx.lineTo(500,586+i*47);ctx.stroke();}
  const dg=ctx.createRadialGradient(396,700,10,396,700,110);
  dg.addColorStop(0,'#000');dg.addColorStop(.75,'#10181d');dg.addColorStop(1,'#263238');
  ctx.fillStyle=dg;ctx.beginPath();ctx.moveTo(330,774);ctx.lineTo(330,668);ctx.quadraticCurveTo(396,596,462,668);ctx.lineTo(462,774);ctx.closePath();ctx.fill();
  ctx.strokeStyle='#ffd54f';ctx.lineWidth=4;ctx.stroke();
  ctx.fillStyle='#37474f';rr(316,560,160,42,10);ctx.fill();
  ctx.strokeStyle='#ffd54f';ctx.lineWidth=3;rr(316,560,160,42,10);ctx.stroke();
  ctx.fillStyle='#ffe082';ctx.font='bold 28px sans-serif';ctx.fillText('地下迷宮',396,591);
  for(const tx of[306,486]){
    const flick=Math.sin(now/90+tx)*2.4;
    const g=ctx.createRadialGradient(tx,646,2,tx,646,52);
    g.addColorStop(0,'rgba(255,190,80,.7)');g.addColorStop(1,'rgba(255,120,0,0)');
    ctx.fillStyle=g;ctx.fillRect(tx-52,594,104,104);
    ctx.fillStyle='#4e342e';ctx.fillRect(tx-3,650,6,26);
    ctx.fillStyle='#ffb300';ctx.beginPath();ctx.ellipse(tx,640,8,14+flick,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#fff8e1';ctx.beginPath();ctx.ellipse(tx,644,3.6,7,0,0,Math.PI*2);ctx.fill();
  }
  const frame=Math.floor(now/300)%4;
  drawHeroSprite(0,frame,396,782,150);
  ctx.fillStyle='rgba(38,50,56,.92)';rr(226,18,340,48,24);ctx.fill();
  ctx.strokeStyle='#ffd54f';ctx.lineWidth=3;rr(226,18,340,48,24);ctx.stroke();
  ctx.fillStyle='#fff8e1';ctx.font='bold 28px sans-serif';
  ctx.fillText(DATA.village+'　'+profile.gold+'G',396,51);
  ctx.textAlign='left';
  const mm=$('minimap');if(mm)mm.style.display='none';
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
requestAnimationFrame(function loop(){draw();requestAnimationFrame(loop);});

// ---------- 入力 ----------
// ---------- 操作: 8方向スティック（定時ダンジョン方式） ----------
// 短く倒すと1歩、倒し続けると連続移動。斜めは判定を広めにしている
const STICK={deadZone:22,radius:60,hysteresis:10,changeDelay:120,repeatDelay:500,repeatInterval:170};
const stick={active:false,id:null,ox:0,oy:0,dir:null,halted:false,timer:null};
const stickZone=$('stick-zone'),stickBase=$('stick-base'),stickKnob=$('stick-knob');
function angleDiff(a,b){const d=Math.abs(a-b)%360;return d>180?360-d:d;}
// 角度を8方向に吸着（上下左右は35度、斜めは55度の幅。現在の方向は少し広めに保つ）
function snapDir(angleDeg,current){
  const center=i=>(i*45-90+360)%360; // DIRS[0]=北
  if(current!==null){const half=(current%2===0?17.5:27.5)+STICK.hysteresis;
    if(angleDiff(angleDeg,center(current))<=half)return current;}
  for(let i=0;i<8;i++){const half=i%2===0?17.5:27.5;
    if(angleDiff(angleDeg,center(i))<=half)return i;}
  return 0;
}
function setStickDir(d){
  if(d===stick.dir)return;
  const prev=stick.dir;
  clearTimeout(stick.timer);
  stick.dir=d;stick.halted=false;
  if(d===null)return;
  if(faceMode){ // 向き変えモード: 向きだけ変えて移動しない
    if(mode==='dungeon'&&run){run.player.dir=d;update();}
    return;
  }
  if(prev===null)firstStickStep(); // 中央から倒した瞬間はすぐに1歩
  else stick.timer=setTimeout(firstStickStep,STICK.changeDelay); // 方向転換時は少し待つ
}
function firstStickStep(){
  if(!stick.active||stick.dir===null)return;
  if(!$('overlay').hidden){stick.halted=true;return;}
  const[dx,dy]=DIRS[stick.dir];
  if(!tryMove(dx,dy))stick.halted=true;
  stick.timer=setTimeout(repeatStickStep,STICK.repeatDelay);
}
function repeatStickStep(){
  if(!stick.active||stick.dir===null||stick.halted)return;
  if(!$('overlay').hidden){stick.halted=true;return;}
  const[dx,dy]=DIRS[stick.dir];
  if(!tryMove(dx,dy))stick.halted=true;
  stick.timer=setTimeout(repeatStickStep,STICK.repeatInterval);
}
function updateStick(e){
  const rect=stickZone.getBoundingClientRect();
  const dx=e.clientX-rect.left-stick.ox,dy=e.clientY-rect.top-stick.oy;
  const len=Math.hypot(dx,dy);
  if(len<STICK.deadZone){stickKnob.style.transform='translate(0px,0px)';setStickDir(null);return;}
  let angle=Math.atan2(dy,dx)*180/Math.PI;if(angle<0)angle+=360;
  const d=snapDir(angle,stick.dir);
  const[sx,sy]=DIRS[d],sl=Math.hypot(sx,sy),r=Math.min(len,STICK.radius);
  stickKnob.style.transform='translate('+((sx/sl)*r)+'px,'+((sy/sl)*r)+'px)';
  setStickDir(d);
}
function releaseStick(){
  stick.active=false;stick.id=null;clearTimeout(stick.timer);
  stick.dir=null;stick.halted=false;
  if(faceMode)faceMode=false; // 向き変えモードは指を離したら終わる
  stickBase.classList.remove('active');
  stickBase.style.left='';stickBase.style.top='';
  stickKnob.style.transform='translate(0px,0px)';
}
stickZone.addEventListener('pointerdown',e=>{
  e.preventDefault();
  if(stick.active)return;
  if(mode==='village'){openVillageMenu();return;}
  if(mode!=='dungeon'||!$('overlay').hidden)return;
  try{stickZone.setPointerCapture(e.pointerId);}catch(err){}
  const rect=stickZone.getBoundingClientRect();
  stick.active=true;stick.id=e.pointerId;
  stick.ox=e.clientX-rect.left;stick.oy=e.clientY-rect.top;
  stickBase.style.left=stick.ox+'px';stickBase.style.top=stick.oy+'px'; // 触れた場所に土台を移動
  stickBase.classList.add('active');
  $('stick-hint').style.display='none';
});
stickZone.addEventListener('pointermove',e=>{if(stick.active&&e.pointerId===stick.id)updateStick(e);});
stickZone.addEventListener('pointerup',e=>{if(e.pointerId===stick.id)releaseStick();});
stickZone.addEventListener('pointercancel',e=>{if(e.pointerId===stick.id)releaseStick();});
$('btn-wait').addEventListener('click',()=>{if(mode==='village')openVillageMenu();else waitTurn();});
$('btn-attack').addEventListener('click',()=>{if(mode==='village')openVillageMenu();else attackFacing();});
$('btn-stairs').addEventListener('click',()=>{if(mode==='village')openVillageMenu();else useStairs();});
$('btn-items').addEventListener('click',openInventory);
$('btn-menu').addEventListener('click',openMenu);
$('btn-face').addEventListener('click',()=>{faceMode=true;log('スティックで向きだけ変えられる（ターンは進まない）。指を離すと終わる。');});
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
    '<p class="small">v2.1　挑戦'+profile.runs+'回　最高到達'+profile.best+'階'+(profile.cleared?'　クリア済み':'')+'</p>');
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
window.MEIKYU={stick,snapDir,get run(){return run},get mode(){return mode},get profile(){return profile},startRun,tryMove,useStairs,enterVillage,DATA,makeItem,genFloor};
showTitle();
log('迷宮サラリーマン v2.1');
