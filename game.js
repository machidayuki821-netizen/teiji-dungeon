// ============================================================
// game.js ― ゲームの仕組み（段階⑦：敵・状態異常・鍛冶屋）
// ============================================================
'use strict';
const GAME_VERSION = '7.14'; // プログラムのバージョン（画面右下に表示）

// ---- 定数 ----
const T_WALL = 0;   // 壁
const T_ROOM = 1;   // 部屋の床
const T_CORR = 2;   // 通路
// 8方向（右から時計回り）。画面は下向きがY+
const DIRS = [
  [1, 0], [1, 1], [0, 1], [-1, 1],
  [-1, 0], [-1, -1], [0, -1], [1, -1],
];

// ---- ゲームの状態 ----
const state = {
  dungeonId: 'cave',
  floor: 1,
  turn: 0,
  map: null,        // map[y][x] = タイル種別
  rooms: [],        // 部屋の一覧 {x, y, w, h, dummy}
  explored: null,   // 一度でも見たマス
  visible: null,    // 今見えているマス
  stairs: { x: 0, y: 0 },
  player: null,     // startDungeon で作る
  enemies: [],      // この階にいる敵
  floorItems: [],   // この階に落ちているアイテム {x, y, item}
  bag: [],          // 持ち物 [{uid, id}]
  identified: new Set(), // 識別済みのアイテムID
  looks: {},        // 未識別のときの見た目 {アイテムID: '青い草'}
  bagOpen: false,   // 持ち物画面を開いているか
  bagMode: 'normal',// normal=通常 / identify=識別の巻物 / oracle=神託（帰還の糸）
  sensed: false,    // 危険察知を使った階か（敵の位置が分かる）
  bagSel: null,     // 選んでいるアイテムのuid
  popups: [],       // ダメージ数字などの表示
  logs: [],
  showMini: false,  // 地図の常時表示
  turnMode: false,  // 向き変えモード（スティックで向きだけ変える）
  locked: false,    // オーバーレイ表示中など、操作を受け付けない状態
  inVillage: false, // 村の画面を開いているか
  runTony: 0,       // 今回の探索で拾ったトニー（生還すると持ち帰れる）
  threadsUsed: 0,   // 今回の探索で使った帰還の糸の本数（今日の迷宮の記録用）
  portal: false,    // この階の階段が「帰還の魔法陣」か（ボスの階）
  ovSel: 0,         // メッセージ画面で選んでいるボタン（ジョイスティック操作用）
  test: false,      // テスト用の開始か
  effects: [],      // 攻撃のエフェクト（斬撃・火花など）
  corpses: [],      // 倒れて消えていく途中の敵
  shake: 0,         // 画面の揺れ
  animUntil: 0,     // 攻撃の演出が終わる時刻（それまでは操作を受け付けない）
  popDelay: 0,      // ダメージ数字などを出すまでの待ち時間（攻撃が当たる瞬間に合わせる）
  inRun: false,     // 迷宮の探索中か（途中再開セーブの対象か）
  pendingResume: false, // 起動時に途中再開データがあり、タイトル後に確認するか
  logExpanded: false,   // ログを広げて表示しているか
};
let nextEnemyId = 1;
let nextItemUid = 1;

// ---- 便利関数 ----
const $ = (id) => document.getElementById(id);
// 乱数。今日の迷宮では、地形などを作る間だけ「日付から決まる乱数」に切り替える
let RNG = Math.random;
function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function withSeed(seed, fn) {
  RNG = seededRandom(seed);
  try { fn(); } finally { RNG = Math.random; }
}
// 今日の日付（端末の時刻で）
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dateSeed(key) {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
function rand(a, b) { return a + Math.floor(RNG() * (b - a + 1)); }
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(RNG() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
function idx(x, y) { return y * DATA.map.width + x; }
function inMap(x, y) {
  return x >= 0 && y >= 0 && x < DATA.map.width && y < DATA.map.height;
}
function walkable(x, y) { return inMap(x, y) && state.map[y][x] !== T_WALL; }
function dist(ax, ay, bx, by) { return Math.max(Math.abs(ax - bx), Math.abs(ay - by)); }
function dirTo(ax, ay, bx, by) {
  const dx = Math.sign(bx - ax), dy = Math.sign(by - ay);
  return DIRS.findIndex(([x, y]) => x === dx && y === dy);
}
function enemyAt(x, y) { return state.enemies.find((e) => e.x === x && e.y === y) || null; }
function isOccupied(x, y) {
  const p = state.player;
  return (p.x === x && p.y === y) || !!enemyAt(x, y);
}
function floorItemAt(x, y) { return state.floorItems.find((f) => f.x === x && f.y === y) || null; }
// 操作を受け付けない状態か（メッセージ画面や持ち物画面を開いている）
function busy() {
  return state.locked || state.bagOpen || state.inVillage ||
    !!(state.player && state.player.status && state.player.status.sleep > 0);
}

// ---- アイテム関連の便利関数 ----
function itemDef(item) { return DATA.items[item.id]; }
function newItem(id) {
  const def = DATA.items[id];
  const item = { uid: nextItemUid++, id };
  if (def.stack) item.count = rand(def.stack[0], def.stack[1]); // 束で持てるもの
  return item;
}
// 表示名（束の数つき）
// 強化値の表示（+2、-1 など）
function plusText(plus) { return plus > 0 ? `+${plus}` : plus < 0 ? `${plus}` : ''; }
function itemLabel(item) {
  if (item.id === 'tony') return `${item.amount}トニー`;
  return itemName(item) + plusText(item.plus || 0) + (item.count ? `（${item.count}）` : '');
}
// アイコンの <img>（item_icons.js が無い・該当が無いときは ''）
function iconHTMLFor(item, known) {
  if (typeof itemIconHTML !== 'function') return '';
  return itemIconHTML(item.id, known, state.looks[item.id]);
}
// アイコン画像があれば <img>、無ければ今までの色つき文字アイコン
function iconSpanFor(item, known) {
  const img = iconHTMLFor(item, known);
  if (img) return img;
  const cat = DATA.itemCats[itemDef(item).cat];
  return `<span class="item-icon" style="background:${cat.color}">${cat.symbol}</span>`;
}
function isKnown(id) {
  const cat = DATA.items[id].cat;
  if (!DATA.unknownNames[cat]) return true;            // 武器・盾・投げ物は最初から分かる
  if (DATA.dungeons[state.dungeonId].identifyAll) return true;
  return state.identified.has(id);
}
function itemName(item) {
  return isKnown(item.id) ? itemDef(item).name : state.looks[item.id];
}
function identify(id) {
  if (isKnown(id)) return false;
  state.identified.add(id);
  return true;
}
// 時刻の表示（24時を過ぎたら 25:10 のように表示する）
function formatClock(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}
function clockPhase() {
  const c = state.player.clock, C = DATA.clock;
  if (c >= C.lastTrain) return 'late';
  if (c >= C.overtime) return 'overtime';
  return 'work';
}

// 装備込みの攻撃力・防御力
function playerAtk() {
  const p = state.player;
  if (!p.weapon) return p.atk;
  const w = itemDef(p.weapon);
  let atk = p.atk + w.atk + (p.weapon.plus || 0);
  const overtime = p.clock >= DATA.clock.overtime;
  if (w.teijiBonus && !overtime) atk += w.teijiBonus;
  if (w.overtimeBonus && overtime) atk += w.overtimeBonus;
  return Math.max(0, atk);
}
function playerDef() {
  const p = state.player;
  if (!p.shield) return p.def;
  return Math.max(0, p.def + itemDef(p.shield).def + (p.shield.plus || 0));
}
// 装備中の盾の効果（immune / reflect / regenMul）
function shieldDef() { const p = state.player; return p.shield ? itemDef(p.shield) : {}; }
function weaponDef() { const p = state.player; return p.weapon ? itemDef(p.weapon) : {}; }

// ============================================================
// 状態異常（寝不足・居眠り・電話中）。経費削減は敵がトニーを持っている間だけ表示
// ============================================================
function hasStatus(id) { const p = state.player; return !!(p.status && p.status[id] > 0); }
function applyStatus(id) {
  const p = state.player;
  const S = DATA.status[id];
  if (shieldDef().immune === id) { addLog(`${itemDef(p.shield).name}のおかげで${S.name}にならなかった。`); return; }
  if ((id === 'confuse' || id === 'sleep') && p.caffeine > 0) { addLog(`缶コーヒーが効いていて、${S.name}にならなかった。`); return; }
  const was = hasStatus(id);
  p.status[id] = S.turns;
  if (!was) {
    addLog(S.start);
    addPopup(p.x, p.y, S.icon, '#ffd84a');
  }
  updateUI();
  if (id === 'sleep') scheduleSleepTick(250);
}
function cureStatus(id, quiet) {
  const p = state.player;
  if (!hasStatus(id)) return false;
  p.status[id] = 0;
  if (!quiet) addLog(DATA.status[id].end);
  return true;
}
// 居眠り中は、目が覚めるまで自動でターンが進む
// （居眠りを重ねがけされても、タイマーは1本だけにする。二重に進むのを防ぐ）
let sleepTimerOn = false;
function scheduleSleepTick(ms) {
  if (sleepTimerOn) return;
  sleepTimerOn = true;
  setTimeout(() => { sleepTimerOn = false; sleepTick(); }, ms);
}
function sleepTick() {
  const p = state.player;
  if (!hasStatus('sleep') || p.hp <= 0 || state.inVillage) return;
  if (overlayOpen() || state.bagOpen) { scheduleSleepTick(300); return; }
  addLog('居眠りしている……');
  endTurn();
  if (hasStatus('sleep')) scheduleSleepTick(280);
}

// ============================================================
// マップ生成
// 3×3の区画に部屋（または通路の分岐点）を置き、隣同士を通路でつなぐ
// ============================================================
function generateFloor() {
  const dungeon0 = DATA.dungeons[state.dungeonId];
  if (dungeon0.daily) withSeed(dateSeed(state.dailyKey) + state.floor * 7919, buildFloor);
  else buildFloor();
  buildTerrain();
  updateVisibility();
}

function buildFloor() {
  const cfg = DATA.map;
  const W = cfg.width, H = cfg.height;
  const cw = Math.floor(W / cfg.gridX);
  const ch = Math.floor(H / cfg.gridY);
  const map = Array.from({ length: H }, () => new Uint8Array(W));

  // どの区画を分岐点（ダミー）にするか
  const total = cfg.gridX * cfg.gridY;
  const dummyCount = rand(0, cfg.dummyMax);
  const dummySet = new Set(shuffle([...Array(total).keys()]).slice(0, dummyCount));

  // 区画ごとに部屋を作る
  const rooms = [];
  for (let gy = 0; gy < cfg.gridY; gy++) {
    for (let gx = 0; gx < cfg.gridX; gx++) {
      const i = gy * cfg.gridX + gx;
      const cx = gx * cw, cy = gy * ch;
      let room;
      if (dummySet.has(i)) {
        room = { x: rand(cx + 2, cx + cw - 3), y: rand(cy + 2, cy + ch - 3), w: 1, h: 1, dummy: true };
      } else {
        const w = rand(4, cw - 4);
        const h = rand(3, ch - 4);
        room = { x: rand(cx + 1, cx + cw - 1 - w), y: rand(cy + 1, cy + ch - 1 - h), w, h, dummy: false };
      }
      rooms.push(room);
      for (let y = room.y; y < room.y + room.h; y++) {
        for (let x = room.x; x < room.x + room.w; x++) {
          map[y][x] = room.dummy ? T_CORR : T_ROOM;
        }
      }
    }
  }

  // 区画のつながりを決める（全体が必ずつながるように木構造を作り、少し追加）
  const links = [];
  const linked = new Set();
  const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const neighbors = (i) => {
    const gx = i % cfg.gridX, gy = Math.floor(i / cfg.gridX);
    const list = [];
    if (gx > 0) list.push(i - 1);
    if (gx < cfg.gridX - 1) list.push(i + 1);
    if (gy > 0) list.push(i - cfg.gridX);
    if (gy < cfg.gridY - 1) list.push(i + cfg.gridX);
    return list;
  };
  const visited = new Set([rand(0, total - 1)]);
  const stack = [...visited];
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const next = shuffle(neighbors(cur)).find((n) => !visited.has(n));
    if (next === undefined) { stack.pop(); continue; }
    visited.add(next);
    stack.push(next);
    links.push([cur, next]);
    linked.add(key(cur, next));
  }
  const candidates = [];
  for (let i = 0; i < total; i++) {
    for (const n of neighbors(i)) {
      if (i < n && !linked.has(key(i, n))) candidates.push([i, n]);
    }
  }
  shuffle(candidates).slice(0, cfg.extraLinks).forEach((l) => links.push(l));

  // 通路を掘る
  const carve = (x, y) => { if (map[y][x] === T_WALL) map[y][x] = T_CORR; };
  for (let [a, b] of links) {
    if (a > b) [a, b] = [b, a];
    const A = rooms[a], B = rooms[b];
    if (b - a === 1) {
      // 横につながる（AがBの左）
      const ay = rand(A.y, A.y + A.h - 1);
      const by = rand(B.y, B.y + B.h - 1);
      const bx = rand(A.x + A.w, B.x - 1);
      for (let x = A.x + A.w - 1; x <= bx; x++) carve(x, ay);
      for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) carve(bx, y);
      for (let x = bx; x <= B.x; x++) carve(x, by);
    } else {
      // 縦につながる（AがBの上）
      const ax = rand(A.x, A.x + A.w - 1);
      const bx = rand(B.x, B.x + B.w - 1);
      const by = rand(A.y + A.h, B.y - 1);
      for (let y = A.y + A.h - 1; y <= by; y++) carve(ax, y);
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) carve(x, by);
      for (let y = by; y <= B.y; y++) carve(bx, y);
    }
  }

  // 階段と主人公の配置（別々の部屋に置く）
  const realRooms = shuffle(rooms.filter((r) => !r.dummy));
  const stairsRoom = realRooms[0];
  const startRoom = realRooms.length > 1 ? realRooms[1] : realRooms[0];
  const pickIn = (r) => ({ x: rand(r.x, r.x + r.w - 1), y: rand(r.y, r.y + r.h - 1) });
  const stairs = pickIn(stairsRoom);
  let start = pickIn(startRoom);
  while (start.x === stairs.x && start.y === stairs.y) start = pickIn(startRoom);

  state.map = map;
  state.rooms = rooms;
  state.stairs = stairs;
  state.explored = new Uint8Array(W * H);
  state.visible = new Uint8Array(W * H);
  state.enemies = [];
  state.floorItems = [];
  state.popups = [];
  state.sensed = false;
  const p = state.player;
  p.x = p.rx = start.x;
  p.y = p.ry = start.y;

  // 敵を配置（主人公のいる部屋には置かない）
  const dungeon = DATA.dungeons[state.dungeonId];
  const count = rand(dungeon.enemyStart[0], dungeon.enemyStart[1]);
  const startRoomIndex = rooms.indexOf(startRoom);
  for (let i = 0; i < count; i++) spawnEnemy(startRoomIndex);

  // アイテムを配置（階段と主人公の足元には置かない）
  const itemCount = rand(dungeon.itemStart[0], dungeon.itemStart[1]);
  const realList = rooms.filter((r) => !r.dummy);
  for (let i = 0; i < itemCount; i++) {
    for (let tries = 0; tries < 30; tries++) {
      const r = realList[rand(0, realList.length - 1)];
      const x = rand(r.x, r.x + r.w - 1), y = rand(r.y, r.y + r.h - 1);
      if (floorItemAt(x, y)) continue;
      if (x === stairs.x && y === stairs.y) continue;
      if (x === p.x && y === p.y) continue;
      state.floorItems.push({ x, y, item: newItem(pickItemType()) });
      break;
    }
  }

  // トニーの山を配置（額は階数に比例）
  const T = DATA.tony;
  const piles = rand(T.piles[0], T.piles[1]);
  for (let i = 0; i < piles; i++) {
    for (let tries = 0; tries < 30; tries++) {
      const r = realList[rand(0, realList.length - 1)];
      const x = rand(r.x, r.x + r.w - 1), y = rand(r.y, r.y + r.h - 1);
      if (floorItemAt(x, y)) continue;
      if (x === stairs.x && y === stairs.y) continue;
      if (x === p.x && y === p.y) continue;
      const item = { uid: nextItemUid++, id: 'tony', amount: rand(T.amount[0], T.amount[1]) * state.floor };
      state.floorItems.push({ x, y, item });
      break;
    }
  }

  // 最下層：階段のかわりに帰還の魔法陣。ボスがその前に立ちはだかる
  state.portal = !!(dungeon.floors && state.floor >= dungeon.floors && dungeon.boss);
  if (state.portal) {
    const spots = DIRS.map(([dx, dy]) => [stairs.x + dx, stairs.y + dy])
      .filter(([x, y]) => walkable(x, y) && !isOccupied(x, y));
    const [bx, by] = spots.length ? spots[rand(0, spots.length - 1)] : [stairs.x, stairs.y];
    addEnemy(dungeon.boss, bx, by);
  }
}

function pickItemType() {
  const all = DATA.dungeons[state.dungeonId].itemTable;
  const table = all.filter((s) => state.floor >= s.from && state.floor <= s.to);
  if (!table.length) return all[all.length - 1].id; // 表の範囲外の階でも落ちないように
  const total = table.reduce((sum, s) => sum + s.weight, 0);
  let r = RNG() * total;
  for (const s of table) {
    r -= s.weight;
    if (r < 0) return s.id;
  }
  return table[0].id;
}

// その位置がどの部屋の中か（通路なら -1）
function roomAt(x, y) {
  for (let i = 0; i < state.rooms.length; i++) {
    const r = state.rooms[i];
    if (r.dummy) continue;
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return i;
  }
  return -1;
}

// ============================================================
// 敵の出現
// ============================================================
function pickEnemyType() {
  const all = DATA.dungeons[state.dungeonId].spawnTable;
  const table = all.filter((s) => state.floor >= s.from && state.floor <= s.to);
  if (!table.length) return all[all.length - 1].id;
  const total = table.reduce((sum, s) => sum + s.weight, 0);
  let r = RNG() * total;
  for (const s of table) {
    r -= s.weight;
    if (r < 0) return s.id;
  }
  return table[0].id;
}

// 敵を1体出す。avoidRoom の部屋と、主人公から見えている場所には出さない
// 途中で湧くとき（periodic）に「降ってくる敵」が選ばれたら、主人公の近くに降らせる
function spawnEnemy(avoidRoom, periodic) {
  if (periodic) {
    const type = pickEnemyType();
    if (DATA.enemies[type].dropIn) {
      const p = state.player;
      const spots = [];
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const x = p.x + dx, y = p.y + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (d >= 2 && walkable(x, y) && !isOccupied(x, y) && !(x === state.stairs.x && y === state.stairs.y)) spots.push([x, y]);
      }
      if (spots.length) {
        const [x, y] = spots[rand(0, spots.length - 1)];
        const e = addEnemy(type, x, y);
        e.alert = DATA.ai.alertTurns;
        addLog(`${DATA.enemies[type].name}が天から降ってきた！`);
        return;
      }
    }
  }
  const rooms = state.rooms
    .map((r, i) => ({ r, i }))
    .filter(({ r, i }) => !r.dummy && i !== avoidRoom);
  for (let tries = 0; tries < 30; tries++) {
    const { r } = rooms[rand(0, rooms.length - 1)];
    const x = rand(r.x, r.x + r.w - 1);
    const y = rand(r.y, r.y + r.h - 1);
    if (isOccupied(x, y)) continue;
    if (x === state.stairs.x && y === state.stairs.y) continue;
    if (state.visible && state.visible[idx(x, y)]) continue;
    addEnemy(pickEnemyType(), x, y);
    return;
  }
}

// 敵を置く。深い階では強くなる（迷宮の scale）
function addEnemy(type, x, y) {
  const def = DATA.enemies[type];
  const sc = DATA.dungeons[state.dungeonId].scale;
  const over = sc ? Math.max(0, state.floor - sc.from) : 0;
  const hp = Math.round(def.hp * (1 + (sc ? sc.hp : 0) * over));
  const e = {
    id: nextEnemyId++, type, x, y, rx: x, ry: y,
    hp, maxHp: hp,
    atk: Math.round(def.atk * (1 + (sc ? sc.atk : 0) * over)),
    exp: Math.round(def.exp * (1 + (sc ? sc.hp : 0) * over)),
    alert: 0, tx: null, ty: null, flash: 0, sleep: 0, summonTimer: 0,
    dir: 2, hop: 0, armor: def.armor || 0, stolen: 0, buff: 0, stun: 0,
    home: roomAt(x, y), // 自分の部屋（縄張りの敵用）
  };
  state.enemies.push(e);
  return e;
}

// ============================================================
// 視界：部屋の中なら部屋全体、通路なら周囲1マスだけ見える
// ============================================================
function updateVisibility() {
  const p = state.player;
  state.visible.fill(0);
  const mark = (x, y) => {
    if (!inMap(x, y)) return;
    state.visible[idx(x, y)] = 1;
    state.explored[idx(x, y)] = 1;
  };
  const r = roomAt(p.x, p.y);
  if (r >= 0) {
    const room = state.rooms[r];
    for (let y = room.y - 1; y <= room.y + room.h; y++) {
      for (let x = room.x - 1; x <= room.x + room.w; x++) mark(x, y);
    }
  }
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) mark(p.x + dx, p.y + dy);
  }
}

function visibleEnemyIds() {
  return new Set(state.enemies.filter((e) => state.visible[idx(e.x, e.y)]).map((e) => e.id));
}

// ============================================================
// 移動・攻撃（主人公）
// ============================================================
// 地形だけを見て、その方向に1マス進めるか（斜めは角の壁をすり抜けられない）
function canMove(x, y, d) {
  const [dx, dy] = DIRS[d];
  if (!walkable(x + dx, y + dy)) return false;
  if (dx !== 0 && dy !== 0) {
    if (!walkable(x + dx, y) || !walkable(x, y + dy)) return false;
  }
  return true;
}

// その方向に攻撃できる敵がいれば返す
function enemyInDir(d) {
  const p = state.player;
  if (!canMove(p.x, p.y, d)) return null;
  return enemyAt(p.x + DIRS[d][0], p.y + DIRS[d][1]);
}

// 1歩動く（敵がいれば攻撃）。連続移動を続けてよければ true を返す
function stepPlayer(d) {
  if (busy() || animBusy()) return false;
  const p = state.player;
  // 寝不足：半分の確率で違う方向へ
  if (hasStatus('confuse') && Math.random() < 0.5) d = rand(0, 7);
  p.dir = d;

  const target = enemyInDir(d);
  if (target) {
    if (hasStatus('phone')) { addLog('電話中で手が離せない！'); return false; }
    playerAttack(target);
    endTurn();
    return false; // 攻撃したら連続移動は止める
  }
  if (!canMove(p.x, p.y, d)) return false; // 壁：向きだけ変わる（ターンは進まない）

  const seenBefore = visibleEnemyIds();
  const prevRoom = roomAt(p.x, p.y);
  p.x += DIRS[d][0];
  p.y += DIRS[d][1];
  p.hop = 1;
  p.stepSide = -(p.stepSide || 1); // 1歩ごとに傾く向きを左右入れ替える
  updateVisibility();
  const hpBefore = p.hp;
  // 足元のアイテムを拾う（拾うのはターンを使わない）
  const pickedSomething = !!floorItemAt(p.x, p.y);
  if (pickedSomething) pickUp();
  endTurn();
  if (state.locked) return false;

  // 連続移動を止める場所
  let keepGoing = true;
  if (pickedSomething) keepGoing = false; // アイテムのあるマスに乗った
  const nowRoom = roomAt(p.x, p.y);
  if (onStairs()) {
    keepGoing = false;
    askStairs();
  }
  if (prevRoom === -1 && nowRoom !== -1) keepGoing = false; // 通路から部屋に入った
  if (prevRoom !== -1 && nowRoom === -1) keepGoing = false; // 部屋から通路に出た
  if (nowRoom === -1 && isJunction(p.x, p.y)) keepGoing = false; // 通路の分かれ道
  // 新しい敵が見えた、敵が隣にいる、攻撃を受けた
  const seenNow = visibleEnemyIds();
  for (const id of seenNow) if (!seenBefore.has(id)) keepGoing = false;
  if (state.enemies.some((e) => dist(e.x, e.y, p.x, p.y) <= 1)) keepGoing = false;
  if (p.hp < hpBefore) keepGoing = false;

  return keepGoing;
}

// 通路の分かれ道か（上下左右のうち3方向以上に進める）
function isJunction(x, y) {
  let n = 0;
  for (const d of [0, 2, 4, 6]) {
    if (walkable(x + DIRS[d][0], y + DIRS[d][1])) n++;
  }
  return n >= 3;
}

// その場で向きだけ変える（ターンは進まない）
function turnPlayer(d) {
  if (busy()) return;
  state.player.dir = d;
  updateUI();
}

function onStairs() {
  const p = state.player;
  return p.x === state.stairs.x && p.y === state.stairs.y;
}

// ダメージ計算：攻撃力 − 防御力 に、±12%のゆらぎ（最低1）
function calcDamage(atk, def) {
  const base = Math.max(1, atk - def);
  return Math.max(1, Math.round(base * (0.88 + Math.random() * 0.24)));
}

// 敵にダメージを与える。'armor' = 張りぼてが受けた / 'hit' = 当たった / 'dead' = 倒れた
function hitEnemy(e, dmg) {
  const def = DATA.enemies[e.type];
  e.flash = 1;
  e.sleep = 0; // 攻撃されたら目を覚ます
  e.alert = DATA.ai.alertTurns;
  if (e.armor > 0) {
    e.armor--;
    addPopup(e.x, e.y, 'ガード', '#ffd84a');
    if (e.armor === 0) { addLog(`${def.name}の張りぼてがはがれた！`); e.fleeing = true; }
    else addLog(`${def.name}の張りぼてが攻撃を受け止めた。`);
    return 'armor';
  }
  e.hp -= dmg;
  addPopup(e.x, e.y, String(dmg), DATA.colors.dmgToEnemy);
  if (e.hp <= 0) {
    if (def.lastStand && !e.lastUsed) {
      e.lastUsed = true;
      e.hp = 1;
      e.doomed = true;
      addLog(`${def.name}は倒れない……最後のひと仕事だ！`);
      return 'hit';
    }
    return 'dead';
  }
  return 'hit';
}

function playerAttack(e) {
  const p = state.player;
  const def = DATA.enemies[e.type];
  const w = weaponDef();
  startAttack(p, p.dir);
  state.popDelay = impactDelay();
  if (Math.random() > DATA.player.hitRate + (w.hitMod || 0)) {
    addLog(`${def.name}への攻撃は外れた。`);
    addPopup(e.x, e.y, 'ミス', DATA.colors.dmgToEnemy);
    addEffect(p.weapon ? 'slash' : 'punch', e.x, e.y, p.dir, null);
    state.popDelay = 0;
    return;
  }
  const dmg = calcDamage(playerAtk(), def.def);
  const big = dmg >= Math.max(8, e.maxHp * 0.4);
  addEffect(p.weapon ? 'slash' : 'punch', e.x, e.y, p.dir, e, { big });
  const r = hitEnemy(e, dmg);
  state.popDelay = 0;
  if (r === 'dead') {
    addLog(`${def.name}をたおした。経験値${e.exp || def.exp}`);
    killEnemy(e);
  } else if (r === 'hit') {
    if (!e.doomed) addLog(`${def.name}に${dmg}のダメージ。`);
    if (w.stun) { e.stun = w.stun; addLog(`${def.name}はハンコを押されて動けない！`); }
  }
}

// 敵を倒したあとの処理（経験値・落とし物・ボスのごほうび）
function killEnemy(e) {
  const def = DATA.enemies[e.type];
  state.enemies = state.enemies.filter((x) => x !== e);
  // 半透明で点滅しながら消えていく（攻撃が当たる瞬間までは、そのままの姿）
  state.corpses.push({ e, t: -state.popDelay });
  gainExp(e.exp || def.exp);
  // 盗まれたトニーと、敵が持っていたトニー
  let tony = e.stolen || 0;
  if (def.tonyDrop) tony += rand(def.tonyDrop[0], def.tonyDrop[1]) * state.floor;
  const w = weaponDef();
  if (w.tonyOnKill) tony += rand(w.tonyOnKill[0], w.tonyOnKill[1]);
  if (tony > 0) {
    state.runTony += tony;
    addLog(e.stolen ? `取られたトニーを取り返した！（${tony}トニー）` : `${tony}トニーを手に入れた。`);
    addPopup(e.x, e.y, `+${tony}ト`, '#f2c94c');
  }
  if (!def.boss) { dropLoot(e); return; }
  // ボスのごほうび
  const R = def.reward;
  state.runTony += R.tony;
  addLog(`${def.name}をたおした！　${R.tony}トニーを手に入れた。`);
  addPopup(e.x, e.y, `+${R.tony}ト`, DATA.colors.heal);
  placeDrop(e.x, e.y, R.items[rand(0, R.items.length - 1)], def.name);
  if (!save.bossBeaten[e.type] && !state.test) {
    save.bossBeaten[e.type] = true;
    addRevival(R.revival);
    writeSave();
    addLog('村の復興が少し進んだ！');
  }
}

function gainExp(amount) {
  const p = state.player;
  p.exp += amount;
  const table = DATA.player.expTable;
  while (p.level - 1 < table.length && p.exp >= table[p.level - 1]) {
    p.level++;
    p.maxHp += DATA.player.levelUp.hp;
    p.hp += DATA.player.levelUp.hp;
    p.atk += DATA.player.levelUp.atk;
    addLog(`レベル${p.level}に上がった！`);
    addPopup(p.x, p.y, 'LvUP', DATA.colors.heal);
  }
}

// 決定ボタン：向いている方向に敵がいれば攻撃、階段の上なら降りる、それ以外は足踏み
function doAction() {
  if (overlayOpen()) { pressOvSel(); return; }
  if (busy()) return;
  // 攻撃の演出中に押されたら、終わってから実行する（1回分だけ）
  if (animBusy()) {
    if (!state.actionQueued) {
      state.actionQueued = true;
      setTimeout(() => { state.actionQueued = false; doAction(); }, state.animUntil - performance.now() + 10);
    }
    return;
  }
  const p = state.player;
  if (hasStatus('confuse') && enemyInDir(p.dir) === null && Math.random() < 0.5) p.dir = rand(0, 7);
  const target = enemyInDir(p.dir);
  if (target) {
    if (hasStatus('phone')) { addLog('電話中で手が離せない！'); return; }
    playerAttack(target);
    endTurn();
  } else if (onStairs()) {
    descend();
  } else if (floorItemAt(p.x, p.y)) {
    if (pickUp()) endTurn();
  } else {
    addLog('足踏みした。');
    endTurn();
  }
}

// ============================================================
// ターンの終わり：自然回復 → 敵の行動 → 敵の出現 → 力尽きたか確認
// ============================================================
function endTurn() {
  const p = state.player;
  state.turn++;

  // 隠れ身の効果時間
  if (p.hidden > 0) {
    p.hidden--;
    if (p.hidden === 0) addLog('隠れ身の効果が切れた。');
  }

  // 時計を進める（24:00で止まる。17:00と24:00でお知らせ）
  const C = DATA.clock;
  const before = p.clock;
  p.clock = Math.min(C.lastTrain, p.clock + C.perTurn);
  if (before < C.overtime && p.clock >= C.overtime) showNotice('overtime');
  if (before < C.lastTrain && p.clock >= C.lastTrain) showNotice('lastTrain');

  // 状態異常の残りターン
  for (const id of Object.keys(p.status)) {
    if (p.status[id] > 0) {
      p.status[id]--;
      if (p.status[id] === 0) addLog(DATA.status[id].end);
    }
  }
  if (p.caffeine > 0) p.caffeine--;

  // エナジードリンクの効果時間
  if (p.boost > 0) {
    p.boost--;
    if (p.boost === 0) addLog('エナジードリンクの効果が切れた。');
  }

  // 自然回復：勤務時間は通常、残業中は半分、終電後はなし
  // エナジードリンク中は2倍（終電後も回復するが、HPの減少は止まらない）
  const phase = clockPhase();
  let rate = phase === 'work' ? 1 : phase === 'overtime' ? C.overtimeRegen : 0;
  if (p.boost > 0) rate = (rate || C.overtimeRegen) * 2;
  rate *= shieldDef().regenMul || 1;
  if (rate > 0 && p.hp < p.maxHp) {
    p.regen += p.maxHp * DATA.player.regenRate * rate;
    if (p.regen >= 1) {
      const heal = Math.floor(p.regen);
      p.regen -= heal;
      p.hp = Math.min(p.maxHp, p.hp + heal);
    }
  } else if (p.hp >= p.maxHp) {
    p.regen = 0;
  }
  if (phase === 'late') blinkClock();

  // 終電後は毎ターンHPが減る
  if (phase === 'late') {
    p.hp = Math.max(0, p.hp - C.drain);
    if (p.hp <= 0) state.deathCause = '終電を逃し、力尽きた';
  }

  // 敵の行動
  for (const e of [...state.enemies]) {
    if (p.hp <= 0) break;
    enemyAct(e);
  }

  // 敵の出現
  const dungeon = DATA.dungeons[state.dungeonId];
  if (state.turn % dungeon.spawnEvery === 0 && state.enemies.length < dungeon.enemyMax) {
    spawnEnemy(roomAt(p.x, p.y), true);
  }

  updateVisibility();
  updateUI();

  if (p.hp <= 0) onDeath();
  else writeRunSave(); // 途中再開用に、毎ターン保存する
}

// ============================================================
// 敵の行動
// ============================================================
function enemyCanSeePlayer(e) {
  const p = state.player;
  if (p.hidden > 0) return false;
  const er = roomAt(e.x, e.y);
  if (er !== -1 && er === roomAt(p.x, p.y)) return true;
  const d = dist(e.x, e.y, p.x, p.y);
  if (d > DATA.ai.sightRange) return false;
  if (d <= 1) return canMove(e.x, e.y, dirTo(e.x, e.y, p.x, p.y));
  // 壁越し・角の向こうは見えない（まっすぐ／斜めの線が通っているときだけ）
  return clearLine(e, p, DATA.ai.sightRange);
}

function enemyAct(e) {
  const fx = e.x, fy = e.y;
  enemyActInner(e);
  if (e.x !== fx || e.y !== fy) { e.dir = dirTo(fx, fy, e.x, e.y); e.hop = 1; }
  // 最後のひと仕事を終えた敵は倒れる
  if (e.doomed && state.enemies.includes(e)) {
    addLog(`${DATA.enemies[e.type].name}は力尽きた。経験値${e.exp}`);
    killEnemy(e);
  }
}

function enemyActInner(e) {
  const def = DATA.enemies[e.type];
  const p = state.player;
  if (e.buff > 0) e.buff--;

  // 眠っている敵・止められた敵は動かない
  if (e.sleep > 0) {
    e.sleep--;
    return;
  }
  if (e.stun > 0) {
    e.stun--;
    return;
  }

  // 主人公に気づいているか
  const wasAlert = e.alert > 0;
  if (enemyCanSeePlayer(e)) {
    e.alert = DATA.ai.alertTurns;
    e.tx = p.x; e.ty = p.y;
  } else if (e.alert > 0) {
    e.alert--;
  }

  // 根回し：気づいたら、階じゅうの敵に居場所を知らせる（1回だけ）
  if (def.rumor && !wasAlert && e.alert > 0 && !e.rumored) {
    e.rumored = true;
    for (const o of state.enemies) {
      if (o === e) continue;
      o.alert = DATA.ai.alertTurns * 2;
      o.tx = p.x; o.ty = p.y;
      if (def.rumorBuff) o.buff = def.rumorBuff;
    }
    addLog(`${def.name}が根回しをした！　階じゅうの魔物が集まってくる……`);
    return;
  }

  // 近くにいるだけでかかる状態異常（ぽかぽか・小言）
  if (def.aura && e.alert > 0 && dist(e.x, e.y, p.x, p.y) <= def.aura.range &&
      (dist(e.x, e.y, p.x, p.y) <= 1 || state.visible[idx(e.x, e.y)]) && !hasStatus(def.aura.status) &&
      Math.random() < def.aura.chance) {
    addLog(def.aura.text);
    applyStatus(def.aura.status);
    return;
  }

  // 離れた所からの攻撃（書類を投げる）
  if (def.ranged && e.alert > 0 && dist(e.x, e.y, p.x, p.y) > 1 && Math.random() < def.ranged.chance && clearLine(e, p, def.ranged.range)) {
    e.dir = dirTo(e.x, e.y, p.x, p.y);
    startAttack(e, e.dir);
    for (let i = 0; i < def.ranged.times && p.hp > 0 && state.enemies.includes(e); i++) {
      addLog(`${def.name}は${def.ranged.text}！`);
      // 書類が飛んでいく（距離に合わせて少し時間がかかる）
      const flight = impactDelay() + 0.05 * dist(e.x, e.y, p.x, p.y) + i * 0.15;
      state.animUntil = Math.max(state.animUntil, performance.now() + flight * 1000 + 80);
      addEffect('proj', p.x, p.y, e.dir, null, { delay: 0, dur: flight, fx: e.x, fy: e.y });
      state.popDelay = flight;
      if (Math.random() > def.hitRate) { addLog('当たらなかった。'); state.popDelay = 0; continue; }
      const sd = shieldDef();
      if (sd.reflect && Math.random() < sd.reflect) {
        const dmg = calcDamage(enemyAtk(e), def.def);
        addLog(`${itemDef(p.shield).name}で跳ね返した！`);
        if (hitEnemy(e, dmg) === 'dead') { addLog(`${def.name}をたおした。経験値${e.exp}`); killEnemy(e); }
        continue;
      }
      const dmg = calcDamage(enemyAtk(e), playerDef());
      addEffect('spark', p.x, p.y, e.dir, p, { delay: flight });
      damagePlayer(dmg, def.name);
      state.popDelay = 0;
    }
    state.popDelay = 0;
    return;
  }

  // 動かない敵：隣にいれば、ときどき攻撃するだけ
  if (def.move === 'still') {
    if (e.alert > 0 && dist(e.x, e.y, p.x, p.y) === 1 && Math.random() < (def.attackRate || 1)) {
      const d = dirTo(e.x, e.y, p.x, p.y);
      if (canMove(e.x, e.y, d)) { e.dir = d; enemyAttack(e); }
    }
    return;
  }

  // 逃げる敵（張りぼてがはがれた・トニーを盗んだ）、近づかれると離れる敵
  const near = dist(e.x, e.y, p.x, p.y);
  if ((e.fleeing && e.alert > 0) || (def.move === 'keepAway' && e.alert > 0 && near <= 2)) {
    if (fleeStep(e)) return;
  }

  // 手下を呼ぶ（ボス）
  if (def.summon && e.alert > 0) {
    e.summonTimer++;
    const minions = state.enemies.filter((m) => m.minionOf === e.id).length;
    if (e.summonTimer >= def.summon.every && minions < def.summon.max) {
      const spots = DIRS.map(([dx, dy]) => [e.x + dx, e.y + dy]).filter(([x, y]) => walkable(x, y) && !isOccupied(x, y));
      if (spots.length) {
        e.summonTimer = 0;
        const [mx, my] = spots[rand(0, spots.length - 1)];
        const m = addEnemy(def.summon.ids[rand(0, def.summon.ids.length - 1)], mx, my);
        m.minionOf = e.id;
        m.alert = DATA.ai.alertTurns;
        m.tx = p.x; m.ty = p.y;
        addLog(def.summon.text);
        return; // 呼んだターンは動かない
      }
    }
  }

  // ふらふら動く敵は、半分の確率でランダムに動く
  if (def.move === 'erratic' && Math.random() < 0.5) {
    const dirs = shuffle([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const d of dirs) {
      const nx = e.x + DIRS[d][0], ny = e.y + DIRS[d][1];
      if (nx === p.x && ny === p.y && canMove(e.x, e.y, d)) { enemyAttack(e); return; }
      if (canMove(e.x, e.y, d) && !isOccupied(nx, ny)) { e.x = nx; e.y = ny; return; }
    }
    return;
  }

  // 隣にいれば攻撃
  if (e.alert > 0 && dist(e.x, e.y, p.x, p.y) === 1) {
    const d = dirTo(e.x, e.y, p.x, p.y);
    if (canMove(e.x, e.y, d)) { e.dir = d; enemyAttack(e); return; }
  }

  // 背中側に回り込む敵：主人公の後ろのマスを目指す
  if (def.move === 'flank' && e.alert > 0) {
    const bx = p.x - DIRS[p.dir][0], by = p.y - DIRS[p.dir][1];
    if (walkable(bx, by) && !isOccupied(bx, by)) { e.tx = bx; e.ty = by; }
  }

  // 目的地を決める
  if (e.alert > 0 && def.move !== 'flank') {
    if (enemyCanSeePlayer(e)) {
      // 近づいたら、主人公の周りを囲むように各自の担当マスへ回る（全員が同じ列に並ばない）
      const nearP = dist(e.x, e.y, p.x, p.y);
      if (nearP <= 5 && nearP > 1 && (def.move === 'chase' || def.move === 'territory')) {
        let placed = false;
        for (let k = 0; k < 8; k++) {
          const dd = (e.id + k) % 8;
          const gx = p.x + DIRS[dd][0], gy = p.y + DIRS[dd][1];
          if (!walkable(gx, gy)) continue;
          if (isOccupied(gx, gy) && !(gx === e.x && gy === e.y)) continue;
          if (gx === state.stairs.x && gy === state.stairs.y) continue;
          e.tx = gx; e.ty = gy; placed = true; break;
        }
        if (!placed) { e.tx = p.x; e.ty = p.y; }
      } else { e.tx = p.x; e.ty = p.y; }
    } else if (e.tx !== null && e.x === e.tx && e.y === e.ty) {
      // 見失った場所に着いたら、辺りを探し回る（その場で固まらない）
      const rooms = state.rooms.filter((r) => !r.dummy);
      const r = rooms[rand(0, rooms.length - 1)];
      e.tx = rand(r.x, r.x + r.w - 1);
      e.ty = rand(r.y, r.y + r.h - 1);
    }
  }
  if (e.alert <= 0) {
    if (def.move === 'territory' && e.home !== -1) {
      // 縄張りの敵は、見失ったら自分の部屋へ戻る
      const r = state.rooms[e.home];
      e.tx = r.x + Math.floor(r.w / 2);
      e.ty = r.y + Math.floor(r.h / 2);
      if (e.x === e.tx && e.y === e.ty) return;
    } else if (e.tx === null || (e.x === e.tx && e.y === e.ty) || Math.random() < 0.02) {
      const rooms = state.rooms.filter((r) => !r.dummy);
      const r = rooms[rand(0, rooms.length - 1)];
      e.tx = rand(r.x, r.x + r.w - 1);
      e.ty = rand(r.y, r.y + r.h - 1);
    }
  }
  if (e.tx === null) return;

  const stepOnce = () => {
    const d = nextStepToward(e, e.tx, e.ty);
    if (d === null) {
      if (e.alert <= 0) e.tx = null; // 行けないなら目的地を決め直す
      return false;
    }
    // 縄張りの敵は、自分の部屋から出ない
    if (def.move === 'territory' && e.home !== -1 && roomAt(e.x + DIRS[d][0], e.y + DIRS[d][1]) !== e.home) {
      e.tx = null;
      return false;
    }
    e.x += DIRS[d][0];
    e.y += DIRS[d][1];
    return true;
  };
  if (!stepOnce()) return;
  // 身軽な敵は、離れているときだけ、ときどきもう1歩進む（攻撃は1回だけ）
  if (def.swift && e.alert > 0 && dist(e.x, e.y, p.x, p.y) > 2 && Math.random() < def.swift) stepOnce();
}

// 主人公から離れる方向へ1歩。動けたら true
function fleeStep(e) {
  const p = state.player;
  let best = null, bestD = dist(e.x, e.y, p.x, p.y);
  for (let d = 0; d < 8; d++) {
    const nx = e.x + DIRS[d][0], ny = e.y + DIRS[d][1];
    if (!canMove(e.x, e.y, d) || isOccupied(nx, ny)) continue;
    if (nx === state.stairs.x && ny === state.stairs.y) continue;
    const nd = dist(nx, ny, p.x, p.y);
    if (nd > bestD) { bestD = nd; best = d; }
  }
  if (best === null) return false;
  e.x += DIRS[best][0];
  e.y += DIRS[best][1];
  return true;
}

// 敵から主人公まで、まっすぐ（8方向）でさえぎる物がないか
function clearLine(e, p, range) {
  const dx = p.x - e.x, dy = p.y - e.y;
  if (!(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) return false;
  if (Math.max(Math.abs(dx), Math.abs(dy)) > range) return false;
  const d = dirTo(e.x, e.y, p.x, p.y);
  let x = e.x, y = e.y;
  while (true) {
    if (!canMove(x, y, d)) return false;
    x += DIRS[d][0]; y += DIRS[d][1];
    if (x === p.x && y === p.y) return true;
    if (enemyAt(x, y)) return false;
  }
}

// 目的地までの最短ルートの1歩目を探す（他の敵と主人公は通れない）
function nextStepToward(e, tx, ty) {
  const W = DATA.map.width;
  const prev = new Int32Array(W * DATA.map.height).fill(-1);
  const start = idx(e.x, e.y);
  prev[start] = start;
  const queue = [start];
  let found = -1;
  let head = 0;
  const cap = W * DATA.map.height;
  while (head < queue.length && head < cap) {
    const cur = queue[head++];
    const cx = cur % W, cy = Math.floor(cur / W);
    if (cx === tx && cy === ty) { found = cur; break; }
    // 同じ距離の道が複数あるとき、敵ごとに選ぶ向きをずらす（全員が同じ列に並ばない）
    const rot = (e.id + state.turn) % 8;
    for (let k = 0; k < 8; k++) {
      const d = (rot + k) % 8;
      if (!canMove(cx, cy, d)) continue;
      const nx = cx + DIRS[d][0], ny = cy + DIRS[d][1];
      const ni = idx(nx, ny);
      if (prev[ni] !== -1) continue;
      const isGoal = nx === tx && ny === ty;
      if (!isGoal && isOccupied(nx, ny)) continue;
      if (!isGoal && nx === state.stairs.x && ny === state.stairs.y) continue; // 階段をふさがない
      prev[ni] = cur;
      queue.push(ni);
    }
  }
  if (found === -1) return null;
  // ゴールからさかのぼって1歩目を求める
  let step = found;
  while (prev[step] !== start) step = prev[step];
  const sx = step % W, sy = Math.floor(step / W);
  if (isOccupied(sx, sy)) return null; // ゴールが主人公などで埋まっている
  return dirTo(e.x, e.y, sx, sy);
}

function enemyAttack(e) {
  const def = DATA.enemies[e.type];
  const p = state.player;
  const d = dirTo(e.x, e.y, p.x, p.y);
  e.dir = d;
  startAttack(e, d);
  state.popDelay = impactDelay();
  if (Math.random() > def.hitRate) {
    addLog(`${def.name}の攻撃は外れた。`);
    addPopup(p.x, p.y, 'ミス', DATA.colors.dmgToPlayer);
    state.popDelay = 0;
    return;
  }
  const dmg = calcDamage(enemyAtk(e), playerDef());
  addEffect('claw', p.x, p.y, d, p, { big: dmg >= p.maxHp * 0.25 });
  damagePlayer(dmg, def.name);
  state.popDelay = 0;
  addLog(`${def.name}の攻撃。${dmg}のダメージ。`);
  if (p.hp > 0) applyOnHit(e);
}

// 敵の攻撃力（残業時間・ネマワシ専務の強化・ソンタク秘書のそば）
function enemyAtk(e) {
  const def = DATA.enemies[e.type];
  let atk = e.atk || def.atk;
  if (def.overtimeAtk && state.player.clock >= DATA.clock.overtime) atk = Math.round(atk * def.overtimeAtk);
  if (e.buff > 0) atk += 2;
  for (const o of state.enemies) {
    const od = DATA.enemies[o.type];
    if (o !== e && od.buffAura && dist(o.x, o.y, e.x, e.y) <= od.buffAura.range) atk += od.buffAura.atk;
  }
  return atk;
}

function damagePlayer(dmg, who) {
  const p = state.player;
  p.hp = Math.max(0, p.hp - dmg);
  if (p.hp <= 0) state.deathCause = `${who}にやられた`;
  p.hurt = 1;
  addPopup(p.x, p.y, String(dmg), DATA.colors.dmgToPlayer);
}

// 攻撃が当たったときの追加効果
function applyOnHit(e) {
  const def = DATA.enemies[e.type];
  const h = def.onHit;
  const p = state.player;
  if (!h || Math.random() >= h.rate) return;
  if (h.status) applyStatus(h.status);
  if (h.rust && p.weapon) {
    if (weaponDef().noRust) addLog(`${itemDef(p.weapon).name}は錆びなかった。`);
    else {
      p.weapon.plus = Math.max(DATA.smith.min, (p.weapon.plus || 0) - h.rust);
      addLog(`${itemDef(p.weapon).name}が錆びてしまった！（${itemLabel(p.weapon)}）`);
    }
  }
  if (h.steal && state.runTony > 0) {
    if (shieldDef().immune === 'theft') { addLog('アタッシュケースがトニーを守った！'); return; }
    const amount = Math.max(1, Math.floor(state.runTony * h.steal));
    state.runTony -= amount;
    e.stolen += amount;
    e.fleeing = true;
    addLog(`経費削減！　${def.name}に${amount}トニーを持っていかれた！`);
    // 遠くへ飛んでいく
    const spots = [];
    for (const r of state.rooms) {
      if (r.dummy) continue;
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
        if (!isOccupied(x, y) && dist(x, y, p.x, p.y) >= 8) spots.push([x, y]);
      }
    }
    if (spots.length) {
      const [x, y] = spots[rand(0, spots.length - 1)];
      e.x = e.rx = x; e.y = e.ry = y;
      addLog(`${def.name}は傘を広げて飛んでいった。`);
    }
  }
}

// ============================================================
// 階の移動・開始・力尽きる
// ============================================================
// 階段に乗ったときの確認
function askStairs() {
  const dungeon = DATA.dungeons[state.dungeonId];
  if (state.portal) {
    const bossAlive = state.enemies.some((e) => DATA.enemies[e.type].boss);
    if (bossAlive) {
      showOverlay(
        '帰還の魔法陣',
        '魔法陣は封じられている。<br>ボスを倒さないと帰れない！',
        [{ label: 'そのまま', primary: true, onClick: () => { hideOverlay(); addLog('魔法陣の上にいる。'); } }]
      );
      return;
    }
    showOverlay(
      '帰還の魔法陣',
      'この魔法陣に乗れば、地上へ帰れる。<br>帰りますか？',
      [
        { label: '帰る', primary: true, onClick: () => { hideOverlay(); descend(); } },
        { label: 'そのまま', onClick: () => { hideOverlay(); addLog('魔法陣の上にいる。'); } },
      ]
    );
    return;
  }
  const last = dungeon.floors && state.floor >= dungeon.floors;
  showOverlay(
    '階段がある',
    last ? 'この先は出口だ。<br>地上へ戻りますか？' : `${state.floor + 1}階へ降りますか？`,
    [
      { label: last ? '戻る' : '降りる', primary: true, onClick: () => { hideOverlay(); descend(); } },
      { label: 'そのまま', onClick: () => { hideOverlay(); addLog('階段の上にいる。'); } },
    ]
  );
}

function descend() {
  const dungeon = DATA.dungeons[state.dungeonId];
  // ボスが生きている間は、魔法陣から帰れない（決定ボタンから直接降りる場合も含む）
  if (state.portal && state.enemies.some((e) => DATA.enemies[e.type].boss)) {
    addLog('魔法陣は封じられている。ボスを倒さないと帰れない！');
    return;
  }
  if (state.portal || (dungeon.floors && state.floor >= dungeon.floors)) {
    survive('踏破');
    return;
  }
  state.floor++;
  generateFloor();
  addLog(`${state.floor}階に降りた。`);
  updateUI();
  writeRunSave();
}

function createPlayer() {
  const P = DATA.player;
  return {
    x: 0, y: 0, rx: 0, ry: 0, dir: 2,
    level: 1, exp: 0,
    hp: P.hp, maxHp: P.hp, atk: P.atk, def: P.def,
    regen: 0, lunge: 0, hurt: 0,
    weapon: null, shield: null, // 装備中のアイテム
    quiver: null,               // 装備中の投げ物（武器・盾とは別枠）
    hidden: 0,                  // 隠れ身の残りターン
    clock: DATA.clock.start,    // 現在時刻（0時からの分）
    boost: 0,                   // エナジードリンクの残りターン
    threads: DATA.dungeons[state.dungeonId].threads, // 帰還の糸の残り本数
    status: { confuse: 0, sleep: 0, phone: 0 }, // 状態異常の残りターン
    caffeine: 0,                // 缶コーヒーの効果の残りターン
    hop: 0,                     // 歩いたときに跳ねる動き
    stepSide: 1,                // 歩くときに傾く向き（1 / -1 を交互に）
  };
}

// 迷宮に入る。carried = 村から持ち込むアイテム（倉庫の形式 {id, count, unk}）
// opts = { test: true } でテスト開始（ボスの階から、強い状態で始める）
function startDungeon(carried, opts) {
  const o = opts || {};
  hideOverlay();
  state.dailyKey = todayKey();
  state.test = !!o.test;
  state.threadsUsed = 0;
  state.floor = 1;
  state.turn = 0;
  state.logs = [];
  state.player = createPlayer();
  state.bag = [];
  state.runTony = 0;
  state.deathCause = '';
  // 今日の迷宮は、未識別の見た目も全員同じにする
  if (DATA.dungeons[state.dungeonId].daily) withSeed(dateSeed(state.dailyKey) + 424243, setupUnknownNames);
  else setupUnknownNames();
  // 持ち込んだアイテム。正体が分かっているものは、この迷宮でも最初から識別済み
  for (const x of carried || []) {
    const item = { uid: nextItemUid++, id: x.id };
    if (x.count) item.count = x.count;
    if (x.plus) item.plus = x.plus;
    state.bag.push(item);
    if (!x.unk) state.identified.add(x.id);
  }
  // テスト：ボスの階から、レベルを上げて装備を持った状態で始める
  if (state.test) {
    const D = DATA.debug;
    state.floor = DATA.dungeons[state.dungeonId].floors || 1;
    gainExp(DATA.player.expTable[D.testLevel - 2] || 0);
    state.logs = [];
    for (const id of D.testItems) {
      if (state.bag.length >= DATA.bag.size) break;
      const item = newItem(id);
      state.bag.push(item);
      const cat = DATA.items[id].cat;
      if (cat === 'weapon' && !state.player.weapon) state.player.weapon = item;
      if (cat === 'shield' && !state.player.shield) state.player.shield = item;
    }
  }
  generateFloor();
  addLog(`${DATA.dungeons[state.dungeonId].name}に入った。${state.test ? '（テスト）' : ''}`);
  updateUI();
  writeRunSave();
}

// 力尽きた：糸が残っていれば復活を確認する
function onDeath() {
  clearRunSave(); // 力尽きたら途中再開データは消える（復活を選ぶ前に閉じても、持ち物は失う）
  releaseStick();
  closeBag();
  const p = state.player;
  if (p.threads > 0) {
    showOverlay(
      '力尽きそうだ……',
      `<div class="aria">アリア「${DATA.aria.revive}」</div>帰還の糸を使って復活しますか？（残り${p.threads}本）`,
      [
        { label: '糸を使って復活', primary: true, onClick: () => watchAd(() => {
          p.threads--;
          state.threadsUsed++;
          p.hp = p.maxHp;
          p.hurt = 0;
          addLog('帰還の糸が光り、立ち上がった！');
          addPopup(p.x, p.y, '復活', DATA.colors.heal);
          updateUI();
        }, finalDeath) },
        { label: 'あきらめる', onClick: finalDeath },
      ]
    );
    return;
  }
  finalDeath();
}

function finalDeath() {
  hideOverlay();
  addLog('力尽きた……');
  if (DATA.dungeons[state.dungeonId].daily) {
    const isNew = recordDaily();
    writeSave();
    const p = state.player;
    showOverlay(
      '力尽きた……',
      `${state.deathCause || '力尽きた'}。<br>${DATA.dungeons[state.dungeonId].name} ${state.floor}階　${formatClock(p.clock)}　糸${state.threadsUsed}本` +
      (isNew ? '<br><b>今日の自己ベスト更新！</b>' : '') +
      (state.runTony ? `<br>拾った${state.runTony}トニーは失った` : ''),
      [
        { label: 'Xに貼る文章をコピー', primary: true, onClick: (ev) => copyShare(ev.currentTarget, false) },
        { label: '村へ戻る', onClick: openVillage },
      ]
    );
    return;
  }
  showDeathResult();
}

// 力尽きた結果。持ち物があれば、広告で1つだけ回収できる（遺品回収）
function showDeathResult(recovered) {
  const dungeon = DATA.dungeons[state.dungeonId];
  const p = state.player;
  const lost = state.runTony > 0 ? `拾った${state.runTony}トニーと持ち物は失った` : '持ち物はすべて失った';
  const buttons = [];
  if (!recovered && !state.test && state.bag.length > 0) { // テスト開始の持ち物は回収できない
    buttons.push({ label: '遺品を1つ回収する（広告）', primary: true, onClick: () => {
      hideOverlay();
      watchAd(chooseRelic, showDeathResult, { title: '遺品回収', line: DATA.aria.relic });
    } });
  }
  buttons.push({ label: '村へ戻る', primary: buttons.length === 0, onClick: openVillage });
  showOverlay(
    '力尽きた……',
    `${state.deathCause || '力尽きた'}。<br>${dungeon.name} ${state.floor}階　${formatClock(p.clock)}<br>Lv${p.level}　${lost}` +
    (recovered ? `<br>${recovered}を回収して倉庫に送った。` : ''),
    buttons
  );
}

// 遺品回収：失った持ち物から1つ選んで倉庫に送る
function chooseRelic() {
  const buttons = state.bag.map((item) => ({
    label: itemLabel(item),
    onClick: () => {
      hideOverlay();
      const label = itemLabel(item);
      storeFromRun(item);
      writeSave();
      showDeathResult(label);
    },
  }));
  showOverlay('遺品回収', 'どれを持ち帰りますか？', buttons, true);
}

// 生還：帰ってきた時刻で評価する
function survive(how) {
  clearRunSave();
  releaseStick();
  closeBag();
  hideOverlay();
  updateUI();
  const dungeon = DATA.dungeons[state.dungeonId];
  const p = state.player;
  const C = DATA.clock;
  let title, line;
  if (p.clock <= C.overtime) { title = '定時退社！'; line = DATA.aria.ontime; }
  else if (p.clock < C.lastTrain) {
    const over = p.clock - C.overtime;
    title = `残業 ${Math.floor(over / 60)}時間${over % 60}分`;
    line = DATA.aria.overtime;
  } else { title = '終電を逃した……'; line = DATA.aria.late; }

  // トニー：帰った時刻で倍率が変わる
  const M = DATA.tony.mult;
  const phase = p.clock <= C.overtime ? 'ontime' : p.clock < C.lastTrain ? 'overtime' : 'late';
  const multName = { ontime: '定時退社', overtime: '残業', late: '終電後' }[phase];
  const earned = state.test ? 0 : Math.floor(state.runTony * M[phase]); // テスト開始では報酬なし
  save.tony += earned;
  // 持ち物は倉庫へ（入りきらない分は売る）。今日の迷宮はトニーだけ
  const daily = !!dungeon.daily;
  const count = (daily || state.test) ? 0 : state.bag.length;
  let soldTony = 0;
  if (!daily && !state.test) for (const item of state.bag) soldTony += storeFromRun(item);
  save.tony += soldTony;
  if (!dungeon.daily && !state.test) save.cleared[state.dungeonId] = true;
  const isNew = daily ? recordDaily() : false;
  writeSave();

  showOverlay(
    `生還！　${title}`,
    `<div class="aria">アリア「${line}」</div>` +
    `${dungeon.name} ${state.floor}階から${how === '踏破' ? '踏破して' : ''}帰還<br>` +
    `帰還時刻 ${formatClock(p.clock)}　Lv${p.level}<br>` +
    `トニー ${state.runTony} × ${M[phase].toFixed(1)}（${multName}）＝ <b>${earned}トニー</b><br>` +
    (daily ? `糸${state.threadsUsed}本` + (isNew ? '<br><b>今日の自己ベスト更新！</b>' : '') + '<br>今日の迷宮のアイテムは持ち帰れない'
      : `持ち帰ったアイテム：${count}個（倉庫へ）`) +
    (soldTony ? `<br>倉庫に入りきらない分を${soldTony}トニーで売った` : ''),
    daily ? [
      { label: 'Xに貼る文章をコピー', primary: true, onClick: (ev) => copyShare(ev.currentTarget, true) },
      { label: '村へ戻る', onClick: openVillage },
    ] : [{ label: '村へ戻る', primary: true, onClick: openVillage }]
  );
}

// 17:00・24:00のお知らせ（操作を止めて表示する）
function showNotice(key) {
  const n = DATA.notices[key];
  releaseStick();
  closeBag();
  showOverlay(n.title, n.text, [{ label: n.button, primary: true, onClick: () => { hideOverlay(); updateUI(); } }]);
}

// 24:00以降、1ターンごとに時計の文字を点滅させる
function blinkClock() {
  const el = $('clock');
  el.classList.remove('blink');
  void el.offsetWidth; // アニメーションをやり直すため
  el.classList.add('blink');
}

// 敵を倒したとき、確率でアイテムを落とす（足元が埋まっていれば周りに）
function dropLoot(e) {
  const drop = DATA.enemies[e.type].drop;
  if (!drop || Math.random() >= drop.rate) return;
  placeDrop(e.x, e.y, drop.items[rand(0, drop.items.length - 1)], DATA.enemies[e.type].name);
}
// アイテムを足元に落とす（埋まっていれば周りに）
function placeDrop(ex, ey, id, who) {
  const spots = [[0, 0], ...DIRS];
  for (const [dx, dy] of spots) {
    const x = ex + dx, y = ey + dy;
    if (!walkable(x, y) || floorItemAt(x, y)) continue;
    if (x === state.stairs.x && y === state.stairs.y) continue;
    const item = newItem(id);
    state.floorItems.push({ x, y, item });
    addLog(`${who}は${itemLabel(item)}を落とした。`);
    return;
  }
}

// ============================================================
// 帰還の糸（広告で使う命綱）
// ============================================================
// 広告を見る（試作では、ボタンを押すと見たことになる）
// opts = { title, line } で見出しとアリアのセリフを変えられる
function watchAd(onDone, onCancel, opts) {
  const o = opts || {};
  showOverlay(
    o.title || '帰還の糸',
    `<div class="aria">アリア「${o.line || DATA.aria.thread}」</div><span class="ad-note">（ここで広告が流れます）</span>`,
    [
      { label: '広告を見た（試作）', primary: true, onClick: () => { hideOverlay(); onDone(); } },
      { label: 'やめる', onClick: () => { hideOverlay(); if (onCancel) onCancel(); } },
    ]
  );
}

function openThreadMenu() {
  if (busy()) return;
  const p = state.player;
  if (p.threads <= 0) {
    addLog('帰還の糸はもう残っていない。');
    return;
  }
  releaseStick();
  const hasUnknown = state.bag.some((x) => !isKnown(x.id));
  const use = (fn) => () => { hideOverlay(); watchAd(() => { p.threads--; state.threadsUsed++; fn(); updateUI(); }); };
  showOverlay(
    '帰還の糸',
    `どの力を借りますか？（残り${p.threads}本）`,
    [
      { label: '緊急脱出：持ち物を持って生還', primary: true, onClick: use(() => survive('脱出')) },
      { label: '危険察知：地形・階段・敵が分かる', onClick: use(() => {
        revealMap();
        state.sensed = true;
        addLog('糸が震え、この階の様子が分かった。');
      }) },
      { label: `時を戻す：時計を${DATA.threads.rewind / 60}時間戻す`, onClick: use(() => {
        p.clock = Math.max(DATA.clock.start, p.clock - DATA.threads.rewind);
        addLog(`時が巻き戻った。（${formatClock(p.clock)}）`);
      }) },
      { label: hasUnknown ? '神託：未識別のアイテムを1つ識別' : '神託：（識別するものがない）', dim: !hasUnknown, onClick: hasUnknown ? use(() => {
        state.bagOpen = true;
        state.bagMode = 'oracle';
        state.bagSel = null;
        renderBag();
        $('bag').classList.remove('hidden');
      }) : () => {} },
      { label: 'やめる', onClick: hideOverlay },
    ],
    true
  );
}

// ============================================================
// アイテム：拾う・使う・装備・投げる・置く
// ============================================================
// 迷宮に入るたびに、草と巻物の見た目をシャッフルする
function setupUnknownNames() {
  state.identified = new Set();
  state.looks = {};
  for (const cat of Object.keys(DATA.unknownNames)) {
    const names = shuffle([...DATA.unknownNames[cat]]);
    const ids = Object.keys(DATA.items).filter((id) => DATA.items[id].cat === cat);
    ids.forEach((id, i) => { state.looks[id] = names[i % names.length]; });
  }
}

// 足元のアイテムを拾う。拾えたら true
function pickUp() {
  const p = state.player;
  const f = floorItemAt(p.x, p.y);
  if (!f) return false;
  // トニーは持ち物に入れず、所持金に足す
  if (f.item.id === 'tony') {
    state.runTony += f.item.amount;
    state.floorItems = state.floorItems.filter((x) => x !== f);
    addLog(`${f.item.amount}トニーを拾った。`);
    return true;
  }
  // 帰還の糸は持ち物に入れず、糸の本数を増やす
  if (itemDef(f.item).cat === 'thread') {
    if (p.threads >= DATA.threads.max) {
      addLog('帰還の糸はこれ以上持てない。');
      return false;
    }
    p.threads++;
    state.floorItems = state.floorItems.filter((x) => x !== f);
    addLog('帰還の糸を拾った！　（使うときは広告が必要です）');
    return true;
  }
  // 束で持てるものは、同じものがあれば1枠にまとめる（持ち物がいっぱいでも拾える）
  if (f.item.count) {
    const same = state.bag.find((x) => x.id === f.item.id);
    if (same) {
      same.count += f.item.count;
      state.floorItems = state.floorItems.filter((x) => x !== f);
      addLog(`${itemLabel(f.item)}を拾った。`);
      return true;
    }
  }
  if (state.bag.length >= DATA.bag.size) {
    addLog(`持ち物がいっぱいで、${itemName(f.item)}を拾えない。`);
    return false;
  }
  state.floorItems = state.floorItems.filter((x) => x !== f);
  state.bag.push(f.item);
  addLog(`${itemLabel(f.item)}を拾った。`);
  return true;
}

function removeFromBag(item) {
  const p = state.player;
  state.bag = state.bag.filter((x) => x !== item);
  if (p.weapon === item) p.weapon = null;
  if (p.shield === item) p.shield = null;
  if (p.quiver === item) p.quiver = null;
}

function isEquipped(item) {
  const p = state.player;
  return p.weapon === item || p.shield === item || p.quiver === item;
}

// 装備する／外す
function toggleEquip(item) {
  const p = state.player;
  const def = itemDef(item);
  // 装備枠：武器・盾・投げ物（投げ物は武器・盾とは別枠）
  const slot = def.cat === 'weapon' ? 'weapon' : def.cat === 'shield' ? 'shield' : 'quiver';
  if (p[slot] === item) {
    p[slot] = null;
    addLog(`${itemLabel(item)}を外した。`);
  } else {
    p[slot] = item;
    addLog(`${itemLabel(item)}を装備した。`);
  }
}

// 草を飲む・巻物を読む。ターンを使う場合は true
function useItem(item) {
  const p = state.player;
  const def = itemDef(item);
  const before = itemName(item);

  if (def.cat === 'herb') {
    removeFromBag(item);
    const wasUnknown = identify(item.id);
    addLog(wasUnknown ? `${before}を食べた。これは${def.name}だった！` : `${def.name}を食べた。`);
    if (def.cureAll) {
      let any = false;
      for (const id of Object.keys(p.status)) any = cureStatus(id) || any;
      if (!any) addLog('体が軽くなった気がする。');
    }
    if (def.heal) {
      if (p.hp >= p.maxHp && def.maxUp) {
        p.maxHp += def.maxUp;
        p.hp = p.maxHp;
        addLog(`最大HPが${def.maxUp}上がった。`);
      } else {
        const heal = Math.min(def.heal, p.maxHp - p.hp);
        p.hp += heal;
        if (heal > 0) addPopup(p.x, p.y, `+${heal}`, DATA.colors.heal);
      }
    }
    if (def.damage) {
      p.hp = Math.max(1, p.hp - def.damage);
      p.hurt = 1;
      addPopup(p.x, p.y, String(def.damage), DATA.colors.dmgToPlayer);
      addLog(`まずい！ ${def.damage}のダメージ。`);
    }
    if (def.atkDown) {
      p.atk = Math.max(1, p.atk - def.atkDown);
      addLog(`力が${def.atkDown}下がった。`);
    }
    if (def.atkUp) {
      p.atk += def.atkUp;
      addLog(`力が${def.atkUp}上がった！`);
    }
    if (def.levelUp) {
      const table = DATA.player.expTable;
      const need = table[p.level - 1];
      if (need !== undefined) gainExp(need - p.exp);
    }
    return true;
  }

  if (def.cat === 'scroll') {
    removeFromBag(item);
    const wasUnknown = identify(item.id);
    addLog(wasUnknown ? `${before}を読んだ。これは${def.name}だった！` : `${def.name}を読んだ。`);
    if (def.effect === 'map') {
      revealMap();
      addLog('この階の地形が分かった。');
    } else if (def.effect === 'sleep') {
      const targets = state.enemies.filter((e) => state.visible[idx(e.x, e.y)]);
      targets.forEach((e) => { e.sleep = DATA.effects.sleepTurns; });
      addLog(targets.length ? '敵は眠ってしまった。' : 'しかし何も起こらなかった。');
    } else if (def.effect === 'hide') {
      p.hidden = DATA.effects.hideTurns;
      state.enemies.forEach((e) => { e.alert = 0; });
      addLog('姿が見えにくくなった。');
    } else if (def.effect === 'whet') {
      const target = p.weapon || p.shield;
      if (!target) addLog('しかし装備がなかった。');
      else {
        const cur = target.plus || 0;
        if (cur >= DATA.smith.max) addLog(`${itemLabel(target)}はこれ以上鍛えられない。`);
        else { target.plus = cur < 0 ? 0 : cur + 1; addLog(`${itemDef(target).name}が研がれた！（${itemLabel(target)}）`); }
      }
    } else if (def.effect === 'broadcast') {
      const targets = state.enemies.filter((e) => state.visible[idx(e.x, e.y)]);
      if (!targets.length) addLog('しかし誰も読んでいなかった。');
      for (const e of targets) {
        const edef = DATA.enemies[e.type];
        const dmg = calcDamage(def.power, 0);
        if (hitEnemy(e, dmg) === 'dead') { addLog(`${edef.name}をたおした。経験値${e.exp}`); killEnemy(e); }
      }
      if (targets.length) addLog('一斉送信のメールが魔物たちを襲った！');
    } else if (def.effect === 'teiji') {
      if (p.clock > DATA.clock.overtime) {
        p.clock = def.to;
        addLog(`時計の針が戻っていく……（${formatClock(p.clock)}）`);
      } else addLog('まだ定時前だ。何も起こらなかった。');
    } else if (def.effect === 'return') {
      addLog('体が光に包まれた……');
      survive('巻物');
      return false;
    } else if (def.effect === 'identify') {
      // 識別するアイテムを選ぶ画面に切り替える（ターンは選んだ後に使う）
      const unknown = state.bag.filter((x) => !isKnown(x.id));
      if (unknown.length === 0) {
        addLog('しかし識別するものがなかった。');
        return true;
      }
      state.bagMode = 'identify';
      state.bagSel = null;
      renderBag();
      return false;
    }
    return true;
  }

  if (def.cat === 'time') {
    removeFromBag(item);
    const old = p.clock;
    if (def.resetStart) p.clock = DATA.clock.start;
    else p.clock = Math.max(DATA.clock.start, p.clock - def.rewind);
    addLog(`${def.name}を使った。時が巻き戻る……（${formatClock(old)} → ${formatClock(p.clock)}）`);
    if (def.damage) {
      p.hp = Math.max(1, p.hp - def.damage);
      p.hurt = 1;
      addPopup(p.x, p.y, String(def.damage), DATA.colors.dmgToPlayer);
      addLog(`ひびから砂がこぼれ、${def.damage}のダメージ。`);
    }
    return true;
  }

  if (def.cat === 'drink') {
    removeFromBag(item);
    if (def.caffeine) {
      addLog(`${def.name}を飲んだ。目がさえてきた！`);
      cureStatus('confuse');
      cureStatus('sleep');
      p.caffeine = DATA.caffeineTurns;
      return true;
    }
    p.boost = def.boostTurns;
    addLog(`${def.name}を飲んだ。体の奥から力がわいてくる！`);
    return true;
  }
  return false;
}

function revealMap() {
  const W = DATA.map.width, H = DATA.map.height;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (state.map[y][x] === T_WALL) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (inMap(x + dx, y + dy)) state.explored[idx(x + dx, y + dy)] = 1;
        }
      }
    }
  }
}

// 向いている方向に投げる
function throwItem(item) {
  const p = state.player;
  const def = itemDef(item);
  const name = itemName(item);
  // 束になっているものは1つだけ投げる
  if (item.count && item.count > 1) {
    item.count--;
    item = { uid: nextItemUid++, id: item.id, count: 1 };
  } else {
    removeFromBag(item);
  }
  const [dx, dy] = DIRS[p.dir];
  let x = p.x, y = p.y;
  for (let i = 0; i < DATA.bag.throwRange; i++) {
    if (!canMove(x, y, p.dir)) break;
    x += dx; y += dy;
    const e = enemyAt(x, y);
    if (e) {
      const edef = DATA.enemies[e.type];
      const base = def.throwDmg || DATA.bag.throwBaseDmg;
      const dmg = calcDamage(base, 0);
      const r = hitEnemy(e, dmg);
      if (r === 'dead') {
        addLog(`${name}が${edef.name}に当たった。${edef.name}をたおした。経験値${e.exp || edef.exp}`);
        killEnemy(e);
      } else if (r === 'hit' && !e.doomed) {
        addLog(`${name}が${edef.name}に当たった。${dmg}のダメージ。`);
      }
      // 投げた武器・盾は消えずに、その場（埋まっていれば周り）に落ちる
      if (def.cat === 'weapon' || def.cat === 'shield') {
        const spots = [[x, y], ...DIRS.map(([ddx, ddy]) => [x + ddx, y + ddy])];
        for (const [sx2, sy2] of spots) {
          if (!walkable(sx2, sy2) || floorItemAt(sx2, sy2) || enemyAt(sx2, sy2)) continue;
          if (sx2 === state.stairs.x && sy2 === state.stairs.y) continue;
          if (sx2 === p.x && sy2 === p.y) continue;
          state.floorItems.push({ x: sx2, y: sy2, item });
          break;
        }
      }
      return;
    }
  }
  // 当たらなかったら、止まった場所に落ちる（すでに何かあれば消える）
  if (!floorItemAt(x, y) && !(x === state.stairs.x && y === state.stairs.y) && !(x === p.x && y === p.y)) {
    state.floorItems.push({ x, y, item });
    addLog(`${name}を投げた。`);
  } else {
    addLog(`${name}を投げた。${name}はどこかへ消えた。`);
  }
}

// 足元に置く
function dropItem(item) {
  const p = state.player;
  if (floorItemAt(p.x, p.y) || onStairs()) {
    addLog('ここには置けない。');
    return false;
  }
  const name = itemName(item);
  removeFromBag(item);
  state.floorItems.push({ x: p.x, y: p.y, item });
  addLog(`${name}を置いた。`);
  return true;
}

// 「投げる」ボタン：装備中の投げ物を、向いている方向に投げる
function quickThrow() {
  if (busy() || animBusy()) return;
  const p = state.player;
  if (hasStatus('phone')) { addLog('電話中で手が離せない！'); return; }
  if (hasStatus('confuse') && Math.random() < 0.5) p.dir = rand(0, 7);
  if (!p.quiver) {
    addLog('投げ物を装備していない。（道具から装備できます）');
    return;
  }
  throwItem(p.quiver);
  endTurn();
}

// ============================================================
// 持ち物画面
// ============================================================
function openBag() {
  if (busy()) return;
  releaseStick();
  state.bagOpen = true;
  state.bagMode = 'normal';
  state.bagSel = null;
  renderBag();
  $('bag').classList.remove('hidden');
}

function closeBag() {
  state.bagOpen = false;
  state.bagMode = 'normal';
  state.bagSel = null;
  $('bag').classList.add('hidden');
}

// 持ち物画面での操作のあと、ターンを進めて画面を閉じる
function bagActionDone(usedTurn) {
  closeBag();
  if (usedTurn) endTurn();
  else { updateUI(); writeRunSave(); }
}

function renderBag() {
  const oracleMode = state.bagMode === 'oracle';
  const identifyMode = state.bagMode === 'identify' || oracleMode;
  $('bag-title').textContent = identifyMode ? 'どれを識別する？' : `持ち物（${state.bag.length}/${DATA.bag.size}）`;
  $('bag-stats').textContent = `HP ${state.player.hp}/${state.player.maxHp}　${formatClock(state.player.clock)}　攻撃 ${playerAtk()}　防御 ${playerDef()}`;

  const list = $('bag-list');
  list.innerHTML = '';
  const catOrder = { weapon: 0, shield: 1, throw: 2, herb: 3, scroll: 4, time: 5, drink: 6, thread: 7 };
  const items = (identifyMode ? state.bag.filter((x) => !isKnown(x.id)) : [...state.bag])
    .sort((a, b) => (isEquipped(b) - isEquipped(a)) ||
      ((catOrder[itemDef(a).cat] ?? 9) - (catOrder[itemDef(b).cat] ?? 9)));
  if (items.length === 0) {
    list.innerHTML = '<div class="bag-empty">何も持っていない</div>';
  }
  for (const item of items) {
    const def = itemDef(item);
    const row = document.createElement('button');
    row.className = 'item-row' + (state.bagSel === item.uid ? ' selected' : '');
    row.innerHTML =
      iconSpanFor(item, isKnown(item.id)) +
      `<span class="item-name${isKnown(item.id) ? '' : ' unknown'}">${itemLabel(item)}</span>` +
      (isEquipped(item) ? '<span class="item-equip">装備中</span>' : '');
    row.onclick = () => {
      if (identifyMode) {
        identify(item.id);
        addLog(`${state.looks[item.id]}は${def.name}だった！`);
        bagActionDone(!oracleMode); // 神託はターンを使わない
        return;
      }
      state.bagSel = item.uid;
      renderBag();
    };
    list.appendChild(row);
  }

  // 説明と操作ボタン
  const sel = state.bag.find((x) => x.uid === state.bagSel);
  const desc = $('bag-desc');
  const actions = $('bag-actions');
  actions.innerHTML = '';
  const addBtn = (label, fn, primary) => {
    const b = document.createElement('button');
    b.textContent = label;
    if (primary) b.classList.add('primary');
    b.onclick = fn;
    actions.appendChild(b);
  };

  if (identifyMode) {
    desc.textContent = '識別したいアイテムを選んでください。';
    // 神託は糸をすでに使っているので、やめられない
    if (!oracleMode) addBtn('やめる', () => { addLog('識別をやめた。'); bagActionDone(true); });
    return;
  }
  if (!sel) {
    desc.textContent = items.length ? 'アイテムを選んでください。' : '';
    addBtn('閉じる', closeBag);
    return;
  }

  const def = itemDef(sel);
  desc.textContent = isKnown(sel.id) ? def.desc : 'まだ正体が分からない。';
  if (hasStatus('phone')) {
    desc.textContent += '　（電話中で使えない）';
    addBtn('閉じる', closeBag);
    return;
  }
  if (def.cat === 'weapon' || def.cat === 'shield' || def.cat === 'throw') {
    addBtn(isEquipped(sel) ? '外す' : '装備', () => { toggleEquip(sel); bagActionDone(true); }, true);
  } else if (def.cat === 'herb') {
    addBtn('食べる', () => { const t = useItem(sel); if (state.bagMode !== 'identify') bagActionDone(t); }, true);
  } else if (def.cat === 'scroll') {
    addBtn('読む', () => {
      const t = useItem(sel);
      if (state.bagMode === 'identify') return; // 識別の選択画面に切り替わった
      if (state.locked) { closeBag(); return; }  // 帰還の巻物で生還した
      bagActionDone(t);
    }, true);
  } else if (def.cat === 'time' || def.cat === 'drink') {
    addBtn(def.cat === 'drink' ? '飲む' : '使う', () => { const t = useItem(sel); bagActionDone(t); }, true);
  }
  addBtn('投げる', () => { throwItem(sel); bagActionDone(true); });
  addBtn('置く', () => { const t = dropItem(sel); bagActionDone(t); });
  addBtn('閉じる', closeBag);
}

// ============================================================
// セーブ（トニー・倉庫・持ち込み・村の復興）
// アイテムは {uid, id, count?, unk?} の形で持つ。unk = 正体不明
// ============================================================
const SAVE_KEY = 'teijiDungeonSave';
const save = {
  tony: 0, revival: 0, revivalProgress: 0, storage: [], carry: [],
  cleared: {},      // 生還したことのある迷宮
  bossBeaten: {},   // 倒したことのあるボス
  daily: null,      // 今日の迷宮 { date, tries, adUsed, best: { floor, threads, clock } }
};

function toStored(x) {
  const o = { id: x.id };
  if (x.count) o.count = x.count;
  if (x.plus) o.plus = x.plus;
  if (x.unk) o.unk = true;
  return o;
}
function fromStored(x) {
  return Object.assign({ uid: nextItemUid++ }, toStored(x));
}
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s) {
      const num = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
      save.tony = num(s.tony);
      save.revival = Math.min(num(s.revival), DATA.village.revival.length);
      save.revivalProgress = num(s.revivalProgress);
      save.cleared = s.cleared || {};
      save.bossBeaten = s.bossBeaten || {};
      save.daily = s.daily || null;
      save.storage = (s.storage || []).filter((x) => DATA.items[x.id]).map(fromStored);
      save.carry = (s.carry || []).filter((x) => DATA.items[x.id]).map(fromStored);
    }
  } catch (err) { /* 読めなければ最初から */ }
}
function writeSave() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      tony: save.tony,
      revival: save.revival,
      revivalProgress: save.revivalProgress,
      cleared: save.cleared,
      bossBeaten: save.bossBeaten,
      daily: save.daily,
      storage: save.storage.map(toStored),
      carry: save.carry.map(toStored),
    }));
  } catch (err) { /* 保存できない環境でも遊べる */ }
}

// 村の復興を進める（寄付やボス討伐）。目標額に届いたら次の段階へ
function addRevival(amount) {
  save.revivalProgress += amount;
  let next = DATA.village.revival[save.revival];
  while (next && save.revivalProgress >= next.cost) {
    save.revivalProgress -= next.cost;
    save.revival++;
    next = DATA.village.revival[save.revival];
  }
  if (!next) save.revivalProgress = 0;
}

// 今日の迷宮：日付が変わっていたら記録をリセット
function dailyState() {
  const key = todayKey();
  if (!save.daily || save.daily.date !== key) save.daily = { date: key, tries: 0, adUsed: false, best: null };
  return save.daily;
}
// 記録の比較：深い階 → 糸が少ない → 時刻が早い
function betterRecord(a, b) {
  if (!b) return true;
  if (a.floor !== b.floor) return a.floor > b.floor;
  if (a.threads !== b.threads) return a.threads < b.threads;
  return a.clock < b.clock;
}
// 今回の記録を保存。自己ベストなら true
function recordDaily() {
  const d = dailyState();
  const rec = { floor: state.floor, threads: state.threadsUsed, clock: state.player.clock };
  if (betterRecord(rec, d.best)) { d.best = rec; return true; }
  return false;
}
function recordText(r) {
  return `${r.floor}階・糸${r.threads}本・${formatClock(r.clock)}`;
}
// Xに貼る文章をコピー
function copyShare(btn, survived) {
  const [, m, d] = state.dailyKey.split('-').map(Number);
  const text = `${DATA.dungeons.daily.name}（${m}/${d}）\n` +
    `地下${state.floor}階${survived ? 'から生還' : 'で力尽きた'}・糸${state.threadsUsed}本・${formatClock(state.player.clock)}\n` +
    DATA.share.hashtag;
  const done = () => { btn.textContent = 'コピーしました！'; };
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (err) { btn.textContent = 'コピーできませんでした'; }
    ta.remove();
  };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
  else fallback();
}

// 束で持てるものは同じものにまとめて入れる
function addToList(list, x) {
  if (x.count) {
    const same = list.find((y) => y.id === x.id && !y.unk);
    if (same) { same.count += x.count; return; }
  }
  list.push(x);
}
// 売値
function sellPrice(x) {
  if (x.unk) return DATA.village.unknownSell;
  const def = DATA.items[x.id];
  // 鍛えた分も売値に反映する（+n の価値は鍛冶費用の半分ほど。錆びていると下がる）
  const plus = x.plus || 0;
  const plusValue = plus > 0 ? DATA.smith.costBase * plus * plus * DATA.village.sellRate
    : plus * DATA.smith.costBase * DATA.village.sellRate;
  return Math.max(1, Math.floor((def.price || 0) * (x.count || 1) * DATA.village.sellRate + plusValue));
}
// 迷宮から持ち帰ったアイテムを倉庫へ。入りきらなければ売って、その額を返す
function storeFromRun(item) {
  const x = { uid: nextItemUid++, id: item.id };
  if (item.count) x.count = item.count;
  if (item.plus) x.plus = item.plus;
  if (!isKnown(item.id)) x.unk = true;
  const fits = save.storage.length < DATA.village.storageSize ||
    (x.count && save.storage.some((y) => y.id === x.id && !y.unk));
  if (fits) { addToList(save.storage, x); return 0; }
  return sellPrice(x);
}
// 村での表示名
function storedName(x) {
  const def = DATA.items[x.id];
  const name = x.unk ? `正体不明の${DATA.itemCats[def.cat].label}` : def.name + plusText(x.plus || 0);
  return name + (x.count ? `（${x.count}）` : '');
}


// ============================================================
// 途中再開セーブ（迷宮の中で閉じても、続きから遊べる）
// 探索中は毎ターン保存し、生還・力尽きたときに消す。
// テスト開始と、村にいる間は保存しない。
// ============================================================
const RUN_KEY = 'teijiDungeonRun';
function writeRunSave() {
  if (!state.inRun || state.test || state.inVillage) return;
  const p = state.player;
  if (!p || p.hp <= 0 || !state.map) return;
  try {
    localStorage.setItem(RUN_KEY, JSON.stringify({
      v: 1,
      dungeonId: state.dungeonId,
      dailyKey: state.dailyKey,
      floor: state.floor,
      turn: state.turn,
      map: state.map.map((row) => Array.from(row)),
      rooms: state.rooms,
      explored: Array.from(state.explored),
      visible: Array.from(state.visible),
      stairs: state.stairs,
      portal: state.portal,
      sensed: state.sensed,
      player: Object.assign({}, p, {
        weapon: p.weapon ? p.weapon.uid : null,
        shield: p.shield ? p.shield.uid : null,
        quiver: p.quiver ? p.quiver.uid : null,
        atkT: 0, kb: 0, hurt: 0, hop: 0,
      }),
      bag: state.bag,
      enemies: state.enemies.map((e) => Object.assign({}, e, { atkT: 0, kb: 0, flash: 0, hop: 0 })),
      floorItems: state.floorItems,
      identified: [...state.identified],
      looks: state.looks,
      runTony: state.runTony,
      threadsUsed: state.threadsUsed,
      logs: state.logs,
      nextEnemyId, nextItemUid,
    }));
  } catch (err) { /* 保存できない環境でも遊べる */ }
}
function clearRunSave() {
  state.inRun = false;
  try { localStorage.removeItem(RUN_KEY); } catch (err) { /* 何もしない */ }
}
// 保存データがあれば読み込んで状態を復元し、true を返す
function restoreRunSave() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(RUN_KEY)); } catch (err) { s = null; }
  if (!s || s.v !== 1 || !DATA.dungeons[s.dungeonId] || DATA.dungeons[s.dungeonId].locked) return false;
  // 今日の迷宮は、日付が変わっていたら再開できない（挑戦回数は消費済み）
  if (DATA.dungeons[s.dungeonId].daily && s.dailyKey !== todayKey()) { clearRunSave(); return false; }
  const itemOk = (x) => x && DATA.items[x.id];
  if (!Array.isArray(s.map) || !s.player || !(s.player.hp > 0)) return false;
  if (!Array.isArray(s.bag) || !s.bag.every(itemOk)) return false;
  if (!Array.isArray(s.enemies) || !s.enemies.every((e) => DATA.enemies[e.type])) return false;
  if (!Array.isArray(s.floorItems) || !s.floorItems.every((f) => itemOk(f.item))) return false;

  state.dungeonId = s.dungeonId;
  state.dailyKey = s.dailyKey;
  state.floor = s.floor;
  state.turn = s.turn || 0;
  state.map = s.map.map((row) => Uint8Array.from(row));
  state.rooms = s.rooms;
  state.explored = Uint8Array.from(s.explored);
  state.visible = Uint8Array.from(s.visible);
  state.stairs = s.stairs;
  state.portal = !!s.portal;
  state.sensed = !!s.sensed;
  state.bag = s.bag;
  state.player = s.player;
  const byUid = (uid) => state.bag.find((x) => x.uid === uid) || null;
  state.player.weapon = byUid(s.player.weapon);
  state.player.shield = byUid(s.player.shield);
  state.player.quiver = byUid(s.player.quiver);
  state.player.rx = state.player.x;
  state.player.ry = state.player.y;
  state.enemies = s.enemies;
  for (const e of state.enemies) { e.rx = e.x; e.ry = e.y; }
  state.floorItems = s.floorItems;
  state.identified = new Set(s.identified || []);
  state.looks = s.looks || {};
  state.runTony = s.runTony || 0;
  state.threadsUsed = s.threadsUsed || 0;
  state.logs = s.logs || [];
  state.popups = [];
  state.effects = [];
  state.corpses = [];
  state.test = false;
  state.inRun = true;
  nextEnemyId = s.nextEnemyId || (Math.max(0, ...state.enemies.map((e) => e.id)) + 1);
  nextItemUid = s.nextItemUid || (Math.max(0, ...state.bag.map((x) => x.uid)) + 1);
  buildTerrain();
  updateVisibility();
  return true;
}
// タイトルのあと、続きから遊ぶか確認する
function askResume() {
  const dg = DATA.dungeons[state.dungeonId];
  showOverlay(
    '途中から再開しますか？',
    `${dg.name}　${state.floor}階　${formatClock(state.player.clock)}<br>Lv${state.player.level}　HP ${state.player.hp}/${state.player.maxHp}`,
    [
      { label: '続きから遊ぶ', primary: true, onClick: () => {
        hideOverlay();
        addLog('途中から再開した。');
        updateUI();
        if (hasStatus('sleep')) scheduleSleepTick(300);
      } },
      { label: 'あきらめて村へ戻る', onClick: () => { clearRunSave(); openVillage(); } },
    ],
    true
  );
}

// ============================================================
// 村
// ============================================================
const village = { tab: 'shrine', shopMode: 'buy', msg: '' };

function openVillage() {
  state.inRun = false;
  hideOverlay();
  releaseStick();
  closeBag();
  state.inVillage = true;
  village.tab = 'shrine';
  village.msg = '';
  writeSave();
  renderVillage();
  $('village').classList.remove('hidden');
}

// 出発。opts = { test: true } でテスト開始
function depart(id, opts) {
  const dungeon = DATA.dungeons[id || 'cave'];
  state.dungeonId = id || 'cave';
  let carried = [];
  if (!dungeon.noCarry) {
    carried = save.carry.map(toStored);
    save.carry = []; // 持ち込んだ物は、迷宮の中で失うこともある
  }
  if (dungeon.daily) dailyState().tries++;
  writeSave();
  state.inRun = !(opts && opts.test);
  state.inVillage = false;
  $('village').classList.add('hidden');
  startDungeon(carried, opts);
}

function facilityOpen(f) { return save.revival >= f.need; }

function vMsg(text) { village.msg = text; renderVillage(); }

function renderVillage() {
  const V = DATA.village;
  $('v-name').textContent = V.name;
  $('v-tony').textContent = `💰 ${save.tony} トニー`;

  // 村の復興
  const next = V.revival[save.revival];
  const stars = '★'.repeat(save.revival) + '☆'.repeat(V.revival.length - save.revival);
  const rv = $('v-revival');
  rv.innerHTML = `<div>村の復興 <span class="stars">${stars}</span></div>`;
  if (next) {
    const remain = next.cost - save.revivalProgress;
    const b = document.createElement('button');
    b.textContent = `${remain}トニーを寄付（${next.text}）`;
    if (save.tony < remain) b.classList.add('dim');
    b.onclick = () => {
      if (save.tony < remain) { vMsg('トニーが足りない。'); return; }
      save.tony -= remain;
      addRevival(remain);
      writeSave();
      vMsg(`村が少し元気になった！　${next.text}。`);
    };
    rv.appendChild(b);
  } else {
    rv.insertAdjacentHTML('beforeend', '<div class="v-note">村はすっかり元気になった。</div>');
  }

  // 施設ボタン
  const fac = $('v-facilities');
  fac.innerHTML = '';
  for (const f of V.facilities) {
    const b = document.createElement('button');
    const open = facilityOpen(f);
    b.innerHTML = `<span class="v-icon">${open ? f.icon : '🔒'}</span>${f.name}`;
    if (village.tab === f.key) b.classList.add('on');
    if (!open) b.classList.add('dim');
    b.onclick = () => {
      if (!open) { vMsg(`${f.name}は、村がもう少し復興すると開く。`); return; }
      village.tab = f.key;
      village.msg = '';
      renderVillage();
    };
    fac.appendChild(b);
  }

  $('v-msg').textContent = village.msg;
  const panel = $('v-panel');
  panel.innerHTML = '';
  ({ shrine: vShrine, storage: vStorage, shop: vShop, appraiser: vAppraiser, smith: vSmith })[village.tab](panel);
}

// 一覧の1行（名前 + 右側のボタン）
function vRow(list, x, btnLabel, onClick, dim, extra) {
  const def = DATA.items[x.id];
  const row = document.createElement('div');
  row.className = 'v-row';
  row.innerHTML =
    iconSpanFor(x, !x.unk) +
    `<span class="item-name${x.unk ? ' unknown' : ''}">${storedName(x)}</span>` +
    (extra ? `<span class="v-price">${extra}</span>` : '');
  if (btnLabel) {
    const b = document.createElement('button');
    b.textContent = btnLabel;
    if (dim) b.classList.add('dim');
    b.onclick = onClick;
    row.appendChild(b);
  }
  list.appendChild(row);
}
function vHead(panel, text) {
  const h = document.createElement('div');
  h.className = 'v-head2';
  h.textContent = text;
  panel.appendChild(h);
}
function vList(panel, emptyText) {
  const list = document.createElement('div');
  list.className = 'v-list';
  panel.appendChild(list);
  list.dataset.empty = emptyText || 'なし';
  return list;
}
function vFinishList(list) {
  if (!list.children.length) list.innerHTML = `<div class="bag-empty">${list.dataset.empty}</div>`;
}

// アリアの祠：行き先を選んで出発
function vShrine(panel) {
  panel.insertAdjacentHTML('beforeend', `<div class="aria">アリア「${DATA.aria.shrine}」</div>`);
  for (const id of DATA.dungeonOrder) {
    const dg = DATA.dungeons[id];
    const card = document.createElement('div');
    card.className = 'v-card';
    const btns = document.createElement('div');
    btns.className = 'v-card-btns';
    const addBtn = (label, fn, cls) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (cls) b.className = cls;
      b.onclick = fn;
      btns.appendChild(b);
    };
    let info = '';
    if (dg.locked) {
      info = '🔒 準備中';
    } else if (dg.needClear && !save.cleared[dg.needClear]) {
      info = `🔒 ${DATA.dungeons[dg.needClear].name}から一度生還すると挑戦できます`;
    } else if (dg.daily) {
      const d = dailyState();
      const left = dg.tries - d.tries;
      info = `持ち込みなし・持ち帰りはトニーだけ<br>今日の記録：${d.best ? recordText(d.best) : 'まだありません'}`;
      if (left > 0) {
        info += `<br>残り挑戦：${left}回`;
        addBtn('挑戦する', () => depart(id), 'primary');
      } else if (!d.adUsed && dg.adTries > 0) {
        info += '<br>今日の挑戦は終わりました';
        addBtn('広告を見てもう1回挑戦', () => watchAd(() => {
          d.adUsed = true;
          d.tries -= dg.adTries;
          writeSave();
          renderVillage();
        }, null, { title: 'もう1回挑戦', line: 'しょうがないですね、もう1回だけですよ？' }));
      } else {
        info += '<br>今日の挑戦は終わりました。また明日！';
      }
    } else {
      info = `全${dg.floors}階${dg.boss ? '・最下層にボス' : ''}<br>持ち込み：${save.carry.length}/${DATA.bag.size}個（倉庫で準備）`;
      if (save.carry.length) info += `<br><span class="small">${save.carry.map(storedName).join('、')}</span>`;
      addBtn('出発する', () => depart(id), 'primary');
      if (DATA.debug && DATA.debug.bossTest && dg.boss) addBtn('🧪 10階から（テスト）', () => depart(id, { test: true }));
    }
    card.innerHTML = `<div class="v-card-name">${dg.name}</div><div class="v-note">${info}</div>`;
    if (btns.children.length) card.appendChild(btns);
    panel.appendChild(card);
  }
}

// 倉庫：倉庫 ⇄ 持ち込み
function vStorage(panel) {
  vHead(panel, `持ち込み（${save.carry.length}/${DATA.bag.size}）　タップで倉庫へ戻す`);
  const carry = vList(panel, '何も持っていかない');
  for (const x of save.carry) {
    vRow(carry, x, '戻す', () => {
      const merges = x.count && save.storage.some((y) => y.id === x.id && !y.unk);
      if (!merges && save.storage.length >= DATA.village.storageSize) { vMsg('倉庫がいっぱいだ。'); return; }
      save.carry = save.carry.filter((y) => y !== x);
      addToList(save.storage, x);
      writeSave();
      vMsg(`${storedName(x)}を倉庫に戻した。`);
    });
  }
  vFinishList(carry);
  vHead(panel, `倉庫（${save.storage.length}/${DATA.village.storageSize}）　タップで持ち込みへ`);
  const store = vList(panel, '倉庫は空っぽ');
  for (const x of save.storage) {
    const merges = x.count && save.carry.some((y) => y.id === x.id && !y.unk);
    const full = save.carry.length >= DATA.bag.size && !merges;
    vRow(store, x, '持っていく', () => {
      if (full) { vMsg(`一度に持ち込めるのは${DATA.bag.size}個まで。`); return; }
      save.storage = save.storage.filter((y) => y !== x);
      addToList(save.carry, x);
      writeSave();
      vMsg(`${storedName(x)}を持ち込みに入れた。`);
    }, full);
  }
  vFinishList(store);
}

// 道具屋：買う・売る
function vShop(panel) {
  const tabs = document.createElement('div');
  tabs.className = 'v-tabs';
  for (const [mode, label] of [['buy', '買う'], ['sell', '売る']]) {
    const b = document.createElement('button');
    b.textContent = label;
    if (village.shopMode === mode) b.classList.add('on');
    b.onclick = () => { village.shopMode = mode; village.msg = ''; renderVillage(); };
    tabs.appendChild(b);
  }
  panel.appendChild(tabs);

  if (village.shopMode === 'buy') {
    vHead(panel, '買ったものは持ち込みへ（いっぱいなら倉庫へ）');
    const list = vList(panel);
    for (const s of DATA.village.shop) {
      const x = { id: s.id };
      if (s.count) x.count = s.count;
      vRow(list, x, '買う', () => {
        if (save.tony < s.price) { vMsg('トニーが足りない。'); return; }
        const item = { uid: nextItemUid++, id: s.id };
        if (s.count) item.count = s.count;
        const toCarry = save.carry.length < DATA.bag.size || (item.count && save.carry.some((y) => y.id === item.id && !y.unk));
        if (!toCarry && save.storage.length >= DATA.village.storageSize) { vMsg('持ち込みも倉庫もいっぱいだ。'); return; }
        save.tony -= s.price;
        addToList(toCarry ? save.carry : save.storage, item);
        writeSave();
        vMsg(`${storedName(item)}を買った。（${toCarry ? '持ち込み' : '倉庫'}へ）`);
      }, save.tony < s.price, `${s.price}ト`);
    }
    vFinishList(list);
    return;
  }

  // 売る：持ち込み → 倉庫の順に並べる
  vHead(panel, `売値は半額（正体不明のものは${DATA.village.unknownSell}トニー）`);
  const list = vList(panel, '売るものがない');
  for (const [src, where] of [['carry', '持'], ['storage', '倉']]) {
    for (const x of save[src]) {
      const price = sellPrice(x);
      vRow(list, x, '売る', () => {
        save[src] = save[src].filter((y) => y !== x);
        save.tony += price;
        writeSave();
        vMsg(`${storedName(x)}を${price}トニーで売った。`);
      }, false, `${where}・${price}ト`);
    }
  }
  vFinishList(list);
}

// 鑑定屋：正体不明のアイテムを鑑定
function vAppraiser(panel) {
  const cost = DATA.village.appraiseCost;
  vHead(panel, `鑑定料は1個${cost}トニー`);
  const list = vList(panel, '鑑定するものがない');
  for (const src of ['carry', 'storage']) {
    for (const x of save[src]) {
      if (!x.unk) continue;
      vRow(list, x, '鑑定', () => {
        if (save.tony < cost) { vMsg('トニーが足りない。'); return; }
        const before = storedName(x);
        save.tony -= cost;
        x.unk = false;
        // 同じもの（束）がすでにあればまとめる
        save[src] = save[src].filter((y) => y !== x);
        addToList(save[src], x);
        writeSave();
        vMsg(`${before}は「${DATA.items[x.id].name}」だった！`);
      }, save.tony < cost, src === 'carry' ? '持' : '倉');
    }
  }
  vFinishList(list);
}

// 鍛冶屋：武器と盾を強化する（錆びたものは修理）
function smithCost(x) {
  const next = (x.plus || 0) + 1;
  return DATA.smith.costBase * Math.max(1, next) * Math.max(1, next);
}
function vSmith(panel) {
  vHead(panel, `武器と盾を+${DATA.smith.max}まで鍛えられます（必ず成功）`);
  const list = vList(panel, '鍛えられる武器・盾がない');
  for (const src of ['carry', 'storage']) {
    for (const x of save[src]) {
      const cat = DATA.items[x.id].cat;
      if (x.unk || (cat !== 'weapon' && cat !== 'shield')) continue;
      const plus = x.plus || 0;
      if (plus >= DATA.smith.max) { vRow(list, x, null, null, false, '最大'); continue; }
      const cost = smithCost(x);
      const label = plus < 0 ? '修理' : '強化';
      vRow(list, x, label, () => {
        if (save.tony < cost) { vMsg('トニーが足りない。'); return; }
        save.tony -= cost;
        x.plus = plus < 0 ? plus + 1 : plus + 1;
        writeSave();
        vMsg(`カン、カン……${DATA.items[x.id].name}が${plusText(x.plus) || '元通り'}になった！`);
      }, save.tony < cost, `${src === 'carry' ? '持' : '倉'}・${cost}ト`);
    }
  }
  vFinishList(list);
}

// ============================================================
// タイトル画面
// ============================================================
function titleOpen() { return !$('title').classList.contains('hidden'); }
function openTitle() {
  const T = DATA.title;
  $('title-logo').src = T.logo;
  const cast = $('title-cast');
  cast.innerHTML = '';
  T.cast.forEach((c, i) => {
    const el = document.createElement('div');
    el.className = `t-chara idle-${c.idle || 'breathe'}`;
    el.style.left = `${c.x}%`;
    el.style.top = `${c.y}%`;
    el.style.width = `${c.size}%`;
    el.style.zIndex = String(Math.round(c.y));
    el.style.animationDelay = `0s, ${-((i * 0.37) % 3)}s`;
    const inner = document.createElement('div');
    inner.className = 't-img';
    if (c.hero) {
      inner.style.backgroundImage = `url(${DATA.view.hero.down})`;
      inner.style.backgroundSize = '100% 100%';
    } else {
      // 敵の絵は5コマ並び。1コマ目（正面）を使う
      inner.style.backgroundImage = `url(${DATA.view.enemy.path.replace('{sprite}', c.sprite)})`;
      inner.style.backgroundSize = '500% 100%';
      inner.style.backgroundPosition = '0 0';
    }
    const tf = [];
    if (c.flip) tf.push('scaleX(-1)');
    if (c.rot) { tf.push(`rotate(${c.rot}deg)`); inner.style.transformOrigin = '50% 90%'; }
    if (tf.length) inner.style.transform = tf.join(' ');
    if (c.tint) inner.style.filter = c.tint;
    el.appendChild(inner);
    cast.appendChild(el);
  });
  $('title').classList.remove('hidden', 'leaving');
}
function closeTitle() {
  const t = $('title');
  if (t.classList.contains('leaving')) return;
  t.classList.add('leaving');
  setTimeout(() => {
    t.classList.add('hidden');
    if (state.pendingResume) { state.pendingResume = false; askResume(); }
  }, 450);
}
$('title').addEventListener('pointerdown', (e) => { e.preventDefault(); closeTitle(); });

// ============================================================
// 画面表示（UI部分）
// ============================================================
function addLog(msg) {
  state.logs.push(msg);
  if (state.logs.length > 30) state.logs.shift();
  renderLog();
}
function renderLog() {
  const show = state.logExpanded ? state.logs : state.logs.slice(-3);
  $('log').innerHTML = show.map((m) => `<div>${m}</div>`).join('');
  $('log').classList.toggle('expanded', state.logExpanded);
  $('log').scrollTop = $('log').scrollHeight;
}

function addPopup(x, y, text, color) {
  state.popups.push({ x, y, text, color, t: -state.popDelay * 1.4 });
}

// ============================================================
// 演出：攻撃のモーション・エフェクト・倒れる敵
// ============================================================
function animBusy() { return performance.now() < state.animUntil; }
// 攻撃の動きを始める（溜め → 踏み込み → 戻る）
function startAttack(actor, dir) {
  actor.atkT = 0.0001;
  actor.atkDir = dir;
  state.animUntil = Math.max(state.animUntil, performance.now() + DATA.view.anim.lock);
}
// 攻撃の動きの位置（1マスに対する割合。マイナスは後ろに引いている）
function attackOffset(t) {
  if (!t) return 0;
  const A = DATA.view.anim;
  if (t < 0.35) return -A.windup * (t / 0.35);
  if (t < 0.6) return -A.windup + (A.reach + A.windup) * ((t - 0.35) / 0.25);
  return A.reach * (1 - (t - 0.6) / 0.4);
}
// 攻撃が当たる瞬間までの秒数
function impactDelay() { return DATA.view.anim.attack * 0.6; }
// エフェクトを出す。target を渡すと、当たる瞬間にのけぞらせる
function addEffect(kind, x, y, dir, target, opts) {
  const o = opts || {};
  state.effects.push({ kind, x, y, dir, target, t: -(o.delay !== undefined ? o.delay : impactDelay()), dur: o.dur || 0.28,
    big: !!o.big, fx: o.fx, fy: o.fy, triggered: false });
}

function updateUI() {
  const p = state.player;
  $('dungeon-name').textContent = DATA.dungeons[state.dungeonId].name;
  $('floor').textContent = `${state.floor}F`;
  $('tony').textContent = `💰${state.runTony}`;
  // 時計と帰還の糸
  const clock = $('clock');
  clock.textContent = `🕘 ${formatClock(p.clock)}`;
  const phase = clockPhase();
  clock.classList.toggle('overtime', phase === 'overtime');
  clock.classList.toggle('late', phase === 'late');
  $('threads').textContent = p.threads > 0
    ? '🧵'.repeat(p.threads) + '・'.repeat(DATA.threads.max - p.threads)
    : '糸なし';
  let cond = '';
  for (const id of Object.keys(p.status)) if (p.status[id] > 0) cond += DATA.status[id].icon;
  if (state.enemies.some((e) => e.stolen > 0)) cond += '💸';
  if (p.caffeine > 0) cond += '☕';
  $('cond').textContent = cond + (p.boost > 0 ? '⚡' : '') + (p.hidden > 0 ? '👻' : '');
  $('lv').textContent = `Lv${p.level}`;
  $('hp').textContent = `HP ${p.hp}/${p.maxHp}`;
  const ratio = p.hp / p.maxHp;
  const fill = $('hpfill');
  fill.style.width = `${Math.max(0, ratio * 100)}%`;
  fill.classList.toggle('mid', ratio <= 0.5 && ratio > 0.25);
  fill.classList.toggle('low', ratio <= 0.25);

  let label = '足踏み';
  if (enemyInDir(p.dir)) label = '攻撃';
  else if (onStairs()) label = state.portal ? '帰る' : '降りる';
  else if (floorItemAt(p.x, p.y)) label = '拾う';
  $('btn-action').textContent = overlayOpen() ? '決定' : label;

  // 投げるボタン：装備中の投げ物の残り数を表示
  const tb = $('btn-throw');
  tb.textContent = p.quiver ? `投げる×${p.quiver.count || 1}` : '投げる';
  tb.classList.toggle('dim', !p.quiver);
}

// メッセージ画面を出す。buttons は [{ label, onClick, primary }] の配列
function showOverlay(title, text, buttons, vertical) {
  state.locked = true;
  $('ov-buttons').classList.toggle('vertical', !!vertical);
  $('ov-title').textContent = title;
  $('ov-text').innerHTML = text;
  const box = $('ov-buttons');
  box.innerHTML = '';
  buttons.forEach((b, i) => {
    const btn = document.createElement('button');
    btn.textContent = b.label;
    if (b.primary) btn.classList.add('primary');
    if (b.dim) btn.classList.add('dim');
    btn.dataset.index = i;
    btn.onclick = b.onClick;
    box.appendChild(btn);
  });
  // 最初は「primary」のボタン（なければ1つ目）を選んだ状態にする
  const first = buttons.findIndex((b) => b.primary);
  setOvSel(first >= 0 ? first : 0);
  // 迷宮の中では、操作エリア（ジョイスティックと決定ボタン）を隠さない
  const ov = $('overlay');
  if (state.inVillage) {
    ov.style.bottom = '0px';
  } else {
    const top = $('controls').getBoundingClientRect().top;
    ov.style.bottom = `${Math.max(0, window.innerHeight - top)}px`;
  }
  ov.classList.remove('hidden');
  $('btn-action').textContent = '決定';
}
function hideOverlay() {
  state.locked = false;
  $('overlay').classList.add('hidden');
  if (state.player && state.map) updateUI();
}
function overlayOpen() { return state.locked && !$('overlay').classList.contains('hidden'); }
// メッセージ画面で選ぶボタンを変える
function setOvSel(i) {
  const btns = $('ov-buttons').querySelectorAll('button');
  if (!btns.length) return;
  state.ovSel = (i + btns.length) % btns.length;
  btns.forEach((b, j) => b.classList.toggle('sel', j === state.ovSel));
  btns[state.ovSel].scrollIntoView({ block: 'nearest' });
}
// ジョイスティックの向きで選択を動かす（縦並びは上下、横並びは左右）
function moveOvSel(d) {
  const [dx, dy] = DIRS[d];
  const vertical = $('ov-buttons').classList.contains('vertical');
  const delta = vertical ? (dy || dx) : (dx || dy);
  setOvSel(state.ovSel + delta);
}
// 選んでいるボタンを押す
function pressOvSel() {
  const btns = $('ov-buttons').querySelectorAll('button');
  if (btns[state.ovSel]) btns[state.ovSel].click();
}

// ============================================================
// 描画（キャンバス）
// ============================================================
const canvas = $('map');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}


// ============================================================
// 地形の事前描画（洞窟テーマ）
// 階層が作られたときに、地形だけを裏側のキャンバスへ描いておく。
// 床の色揺れ・小石・装飾は座標から決まる固定パターン（チラつかない）。
// テーマが無いダンジョンでは何もせず、従来の単色描画のままになる。
// ============================================================
let terrainCanvas = null;

function tileHash(x, y, salt) {
  let h = (x * 374761393 + y * 668265263 + (salt | 0) * 974634211) ^ (state.floor * 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// 色を f 倍する（f<1 で暗く、f>1 で明るく）
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) * f);
  const g = Math.min(255, ((n >> 8) & 255) * f);
  const b = Math.min(255, (n & 255) * f);
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

function caveBand() {
  const t = DATA.terrain && DATA.terrain.cave;
  if (!t || state.dungeonId !== 'cave') return null;
  return t.bands.find((b) => state.floor <= b.maxFloor) || t.bands[t.bands.length - 1];
}

function buildTerrain() {
  terrainCanvas = null;
  const th = caveBand();
  if (!th) return;
  const W = DATA.map.width, H = DATA.map.height, TP = DATA.terrain.tilePx;
  const cv = document.createElement('canvas');
  cv.width = W * TP; cv.height = H * TP;
  const g = cv.getContext('2d');
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? T_WALL : state.map[y][x];
  const isFloor = (x, y) => at(x, y) !== T_WALL;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = x * TP, py = y * TP, t = at(x, y);
      if (t === T_WALL) { drawWallTile(g, px, py, TP, x, y, th, isFloor); continue; }
      // ---- 床 ----
      const base = t === T_ROOM ? th.room : th.corridor;
      g.fillStyle = shade(base, 0.92 + tileHash(x, y, 1) * 0.16);
      g.fillRect(px, py, TP, TP);
      // 小石・砂利
      const n = 2 + Math.floor(tileHash(x, y, 2) * 4);
      for (let i = 0; i < n; i++) {
        g.fillStyle = tileHash(x, y, 40 + i) > 0.5 ? 'rgba(0,0,0,0.20)' : 'rgba(255,240,210,0.13)';
        g.beginPath();
        g.arc(px + tileHash(x, y, 10 + i) * TP, py + tileHash(x, y, 20 + i) * TP, 1 + tileHash(x, y, 30 + i) * 2.2, 0, Math.PI * 2);
        g.fill();
      }
      // ひび
      if (tileHash(x, y, 3) < 0.16) {
        g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 1;
        const cx0 = px + TP * (0.2 + tileHash(x, y, 4) * 0.5), cy0 = py + TP * (0.2 + tileHash(x, y, 5) * 0.5);
        g.beginPath(); g.moveTo(cx0, cy0);
        g.lineTo(cx0 + (tileHash(x, y, 6) - 0.5) * TP * 0.5, cy0 + (tileHash(x, y, 7) - 0.5) * TP * 0.5);
        g.lineTo(cx0 + (tileHash(x, y, 8) - 0.5) * TP * 0.7, cy0 + (tileHash(x, y, 9) - 0.5) * TP * 0.7);
        g.stroke();
      }
      // 北側が壁なら、上端に壁の影を落とす
      if (!isFloor(x, y - 1)) {
        const gr = g.createLinearGradient(0, py, 0, py + TP * 0.35);
        gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(px, py, TP, TP * 0.35);
      }
      const nearWall = !isFloor(x, y - 1) || !isFloor(x, y + 1) || !isFloor(x - 1, y) || !isFloor(x + 1, y);
      // 苔（壁際の床）
      if (th.moss > 0 && nearWall && tileHash(x, y, 50) < th.moss) {
        g.fillStyle = 'rgba(96,142,66,0.5)';
        for (let i = 0; i < 3; i++) {
          g.beginPath();
          g.ellipse(px + tileHash(x, y, 51 + i) * TP, py + tileHash(x, y, 54 + i) * TP,
            4 + tileHash(x, y, 57 + i) * 7, 3 + tileHash(x, y, 60 + i) * 4, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
      // 水たまり（部屋の床だけ）
      if (th.puddle > 0 && t === T_ROOM && tileHash(x, y, 70) < th.puddle) {
        g.fillStyle = 'rgba(148,178,199,0.4)';
        g.beginPath(); g.ellipse(px + TP / 2, py + TP / 2, TP * 0.36, TP * 0.22, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(220,240,255,0.35)'; g.lineWidth = 1.5;
        g.beginPath(); g.ellipse(px + TP / 2, py + TP / 2, TP * 0.3, TP * 0.17, 0, Math.PI * 1.15, Math.PI * 1.7); g.stroke();
      }
      // 結晶（北側が壁の床に生える。円状の光は付けず、結晶の形そのもので見せる）
      if (th.crystal > 0 && !isFloor(x, y - 1) && tileHash(x, y, 80) < th.crystal) {
        const bx = px + TP * (0.25 + tileHash(x, y, 81) * 0.45), by = py + TP * 0.36;
        // 足元の影だけ（光の円は付けない）
        g.fillStyle = 'rgba(0,0,0,0.28)';
        g.beginPath(); g.ellipse(bx, by + 2, TP * 0.2, TP * 0.07, 0, 0, Math.PI * 2); g.fill();
        for (let i = 0; i < 4; i++) {
          const w2 = 5 + tileHash(x, y, 82 + i) * 4, h2 = 13 + tileHash(x, y, 85 + i) * 13, ox = (i - 1.5) * 8;
          g.fillStyle = 'rgba(158,236,224,0.95)';
          g.strokeStyle = 'rgba(64,150,146,0.9)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(bx + ox - w2 / 2, by); g.lineTo(bx + ox, by - h2); g.lineTo(bx + ox + w2 / 2, by);
          g.closePath(); g.fill(); g.stroke();
          // 結晶の稜線（白いハイライト）
          g.strokeStyle = 'rgba(255,255,255,0.75)';
          g.beginPath(); g.moveTo(bx + ox, by - h2); g.lineTo(bx + ox, by - h2 * 0.35); g.stroke();
        }
      }
      // グリッド（薄く残す）
      g.strokeStyle = 'rgba(0,0,0,0.15)'; g.lineWidth = 1;
      g.strokeRect(px + 0.5, py + 0.5, TP - 1, TP - 1);
    }
  }
  terrainCanvas = cv;
}

function drawWallTile(g, px, py, TP, x, y, th, isFloor) {
  const adj = isFloor(x, y + 1) || isFloor(x, y - 1) || isFloor(x + 1, y) || isFloor(x - 1, y) ||
    isFloor(x + 1, y + 1) || isFloor(x - 1, y + 1) || isFloor(x + 1, y - 1) || isFloor(x - 1, y - 1);
  if (!adj) {
    // 床に接しない壁は、ほぼ黒に微かな岩肌だけ
    g.fillStyle = th.wallDeep;
    g.fillRect(px, py, TP, TP);
    if (tileHash(x, y, 90) < 0.3) {
      g.fillStyle = 'rgba(255,255,255,0.03)';
      g.beginPath();
      g.ellipse(px + tileHash(x, y, 91) * TP, py + tileHash(x, y, 92) * TP, TP * 0.3, TP * 0.2, 0, 0, Math.PI * 2);
      g.fill();
    }
    return;
  }
  // 床に接する壁は「岩の断面」として描く
  g.fillStyle = shade(th.wallFace, 0.9 + tileHash(x, y, 93) * 0.2);
  g.fillRect(px, py, TP, TP);
  for (let i = 0; i < 3; i++) {
    g.fillStyle = i % 2 ? 'rgba(0,0,0,0.16)' : 'rgba(255,235,200,0.06)';
    g.beginPath();
    g.ellipse(px + tileHash(x, y, 94 + i) * TP, py + tileHash(x, y, 97 + i) * TP,
      TP * (0.16 + tileHash(x, y, 100 + i) * 0.2), TP * 0.12, 0, 0, Math.PI * 2);
    g.fill();
  }
  // 床に接する縁を明るくして、掘られた断面の輪郭を出す
  g.fillStyle = th.rim;
  if (isFloor(x, y + 1)) g.fillRect(px, py + TP - 3, TP, 3);
  if (isFloor(x, y - 1)) g.fillRect(px, py, TP, 3);
  if (isFloor(x + 1, y)) g.fillRect(px + TP - 3, py, 3, TP);
  if (isFloor(x - 1, y)) g.fillRect(px, py, 3, TP);
  if (isFloor(x, y + 1)) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px, py + TP - 6, TP, 2); }
  // 岩の突起（下が床の壁にだけ、縁から小さな三角）
  if (isFloor(x, y + 1) && tileHash(x, y, 110) < th.stalactite) {
    g.fillStyle = shade(th.wallFace, 1.3);
    const n = 2 + Math.floor(tileHash(x, y, 111) * 2);
    for (let i = 0; i < n; i++) {
      const sx = px + TP * (0.25 + 0.25 * i + tileHash(x, y, 112 + i) * 0.12);
      const len = TP * (0.14 + tileHash(x, y, 114 + i) * 0.12);
      g.beginPath();
      g.moveTo(sx - 3.5, py + TP - 3); g.lineTo(sx, py + TP - 3 - len); g.lineTo(sx + 3.5, py + TP - 3);
      g.closePath(); g.fill();
    }
  }
}

function render() {
  const C = DATA.colors;
  const { w, h } = resizeCanvas();
  const ts = w / DATA.view.cols; // 1マスの大きさ
  const p = state.player;

  ctx.fillStyle = C.void;
  ctx.fillRect(0, 0, w, h);

  // カメラ（主人公が画面中央に来るように）。大きなダメージのときは揺らす
  const shake = state.shake * ts * 0.08;
  const camX = p.rx * ts + ts / 2 - w / 2 + (shake ? (Math.random() - 0.5) * shake * 2 : 0);
  const camY = p.ry * ts + ts / 2 - h / 2 + (shake ? (Math.random() - 0.5) * shake * 2 : 0);
  const x0 = Math.max(0, Math.floor(camX / ts) - 1);
  const y0 = Math.max(0, Math.floor(camY / ts) - 1);
  const x1 = Math.min(DATA.map.width - 1, Math.ceil((camX + w) / ts) + 1);
  const y1 = Math.min(DATA.map.height - 1, Math.ceil((camY + h) / ts) + 1);

  if (terrainCanvas) {
    // 事前に描いた地形のうち、画面に見える部分だけを貼る（全体を毎フレーム縮小しない）
    const tScale = terrainCanvas.width / (DATA.map.width * ts);
    const vx0 = Math.max(0, camX), vy0 = Math.max(0, camY);
    const vx1 = Math.min(DATA.map.width * ts, camX + w), vy1 = Math.min(DATA.map.height * ts, camY + h);
    if (vx1 > vx0 && vy1 > vy0) {
      ctx.drawImage(terrainCanvas,
        vx0 * tScale, vy0 * tScale, (vx1 - vx0) * tScale, (vy1 - vy0) * tScale,
        vx0 - camX, vy0 - camY, vx1 - vx0, vy1 - vy0);
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = idx(x, y);
        const sx = x * ts - camX, sy = y * ts - camY;
        if (!state.explored[i]) {
          ctx.fillStyle = C.void;
          ctx.fillRect(sx, sy, ts + 0.5, ts + 0.5);
          continue;
        }
        if (x === state.stairs.x && y === state.stairs.y) drawStairs(sx, sy, ts);
        if (!state.visible[i]) {
          ctx.fillStyle = C.fog;
          ctx.fillRect(sx, sy, ts + 0.5, ts + 0.5);
        }
      }
    }
  } else {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = idx(x, y);
        if (!state.explored[i]) continue;
        const sx = x * ts - camX, sy = y * ts - camY;
        const t = state.map[y][x];
        ctx.fillStyle = t === T_WALL ? C.wall : t === T_ROOM ? C.room : C.corridor;
        ctx.fillRect(sx, sy, ts + 0.5, ts + 0.5);
        if (t !== T_WALL) {
          ctx.strokeStyle = C.gridLine;
          ctx.lineWidth = 1;
          ctx.strokeRect(sx + 0.5, sy + 0.5, ts - 1, ts - 1);
        }
        if (x === state.stairs.x && y === state.stairs.y) drawStairs(sx, sy, ts);
        if (!state.visible[i]) {
          ctx.fillStyle = C.fog;
          ctx.fillRect(sx, sy, ts + 0.5, ts + 0.5);
        }
      }
    }
  }

  // スティックで狙っているマスを枠で表示
  // 白：進める / 赤い枠：壁 / 濃い赤：敵（攻撃） / 黄色：向き変え
  if (stick.active && stick.dir !== null) {
    const [dx, dy] = DIRS[stick.dir];
    if (state.turnMode) ctx.strokeStyle = C.targetTurn;
    else if (enemyInDir(stick.dir)) ctx.strokeStyle = C.targetAttack;
    else ctx.strokeStyle = canMove(p.x, p.y, stick.dir) ? C.target : 'rgba(255,80,80,0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect((p.x + dx) * ts - camX + 2, (p.y + dy) * ts - camY + 2, ts - 4, ts - 4);
  }

  // 落ちているアイテム（一度見えた場所のもの）
  for (const f of state.floorItems) {
    if (!state.explored[idx(f.x, f.y)]) continue;
    drawFloorItem(f, f.x * ts - camX, f.y * ts - camY, ts, !state.visible[idx(f.x, f.y)]);
  }

  // 敵と主人公は、画面の奥（上）にいるものから順に描く（絵が重なっても自然に見えるように）
  const actors = [];
  for (const e of state.enemies) {
    const seen = state.visible[idx(e.x, e.y)];
    if (!seen && !state.sensed) continue; // 見えている敵だけ。危険察知を使った階では全部（見えない敵は薄く）
    actors.push({ y: e.ry, draw: () => {
      ctx.globalAlpha = seen ? 1 : 0.5;
      const [ox, oy] = animOffset(e, ts);
      drawEnemy(e, e.rx * ts - camX + ox, e.ry * ts - camY + oy, ts);
      ctx.globalAlpha = 1;
    } });
  }
  // 倒れて消えていく敵：半透明で高速に点滅する
  for (const c of state.corpses) {
    const e = c.e;
    actors.push({ y: e.ry, draw: () => {
      if (c.t >= 0) {
        if (Math.floor(c.t * DATA.view.anim.deathBlinks) % 2) return;
        ctx.globalAlpha = 0.6 * (1 - c.t);
      }
      const [ox, oy] = animOffset(e, ts);
      drawEnemy(e, e.rx * ts - camX + ox, e.ry * ts - camY + oy, ts);
      ctx.globalAlpha = 1;
    } });
  }
  actors.push({ y: p.ry, draw: () => {
    const [pox, poy] = animOffset(p, ts);
    if (p.hidden > 0) ctx.globalAlpha = 0.45; // 隠れ身中は半透明
    drawPlayer(p.rx * ts - camX + pox, p.ry * ts - camY + poy, ts, p.dir, p.hurt);
    ctx.globalAlpha = 1;
  } });
  actors.sort((a, b) => a.y - b.y).forEach((a) => a.draw());

  // 攻撃のエフェクト
  for (const fx of state.effects) drawEffect(fx, ts, camX, camY);

  // ダメージ数字
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const pop of state.popups) {
    const a = 1 - pop.t;
    ctx.globalAlpha = Math.max(0, a);
    ctx.font = `bold ${Math.round(ts * 0.38)}px sans-serif`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    const px = pop.x * ts - camX + ts / 2;
    const py = pop.y * ts - camY + ts * 0.2 - pop.t * ts * 0.5;
    ctx.strokeText(pop.text, px, py);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, px, py);
  }
  ctx.globalAlpha = 1;

  if (state.showMini) drawMiniMap(w, h);
}

function drawStairs(sx, sy, ts) {
  // 帰還の魔法陣（ボスの階）
  if (state.portal) {
    const cx = sx + ts / 2, cy = sy + ts / 2;
    const t = performance.now() / 1000;
    ctx.save();
    ctx.globalAlpha = 0.75 + Math.sin(t * 3) * 0.2;
    ctx.strokeStyle = '#b78cff';
    ctx.lineWidth = Math.max(2, ts * 0.06);
    ctx.beginPath(); ctx.arc(cx, cy, ts * 0.4, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, ts * 0.26, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = t * 0.8 + (i * Math.PI) / 3;
      const x = cx + Math.cos(a) * ts * 0.4, y = cy + Math.sin(a) * ts * 0.4;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      const b = a + (2 * Math.PI) / 3;
      ctx.lineTo(cx + Math.cos(b) * ts * 0.4, cy + Math.sin(b) * ts * 0.4);
      ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(183,140,255,0.25)';
    ctx.beginPath(); ctx.arc(cx, cy, ts * 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }
  // 石段：岩を刻んだ階段。上が奥（暗く狭く）、下が手前（明るく広く）
  const pad = ts * 0.07;
  const w0 = ts - pad * 2, h0 = ts - pad * 2;
  const x0 = sx + pad, y0 = sy + pad;
  ctx.fillStyle = '#171310';
  ctx.fillRect(x0, y0, w0, h0);
  const steps = 4, sh = h0 / steps;
  for (let i = 0; i < steps; i++) {
    const f = i / (steps - 1); // 0=奥, 1=手前
    const inset = (1 - f) * ts * 0.1;
    const bw = w0 - inset * 2, bx = x0 + inset, by = y0 + i * sh;
    ctx.fillStyle = `rgb(${(86 + f * 40) | 0},${(72 + f * 32) | 0},${(56 + f * 24) | 0})`;
    ctx.fillRect(bx, by, bw, sh - 1);
    ctx.fillStyle = 'rgba(255,240,210,0.28)';
    ctx.fillRect(bx, by, bw, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(bx, by + sh - 3, bw, 2);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x0 + 1, y0 + 1, w0 - 2, h0 - 2);
  ctx.strokeStyle = 'rgba(255,240,210,0.18)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 2.5, y0 + 2.5, w0 - 5, h0 - 5);
}

// ---- 敵の絵 ----
// 1枚の絵に「正面・背面・左向き・左下向き・左上向き」が並んでいる。向き（DIRSの番号）ごとに使うコマと反転
const ENEMY_FRAMES = [[2, true], [3, true], [0, false], [3, false], [2, false], [4, false], [1, false], [4, true]];
const enemyImg = {};   // sprite名 → Image
const enemyCache = {}; // 敵の種類 → 色を変えた5コマのキャンバス
function enemySheet(def) {
  if (!def.sprite) return null;
  if (!(def.sprite in enemyImg)) {
    const img = new Image();
    img.onerror = () => { img.failed = true; };
    img.src = DATA.view.enemy.path.replace('{sprite}', def.sprite);
    enemyImg[def.sprite] = img;
  }
  const img = enemyImg[def.sprite];
  return img.complete && img.naturalWidth > 0 && !img.failed ? img : null;
}
// 色違い（上位版）は、最初に一度だけ色を変えたコマを作っておく
function enemyFrames(type) {
  if (enemyCache[type]) return enemyCache[type];
  const def = DATA.enemies[type];
  const img = enemySheet(def);
  if (!img) return null;
  const fw = img.naturalWidth / 5, fh = img.naturalHeight;
  const frames = [];
  for (let i = 0; i < 5; i++) {
    const c = document.createElement('canvas');
    c.width = fw; c.height = fh;
    const g = c.getContext('2d');
    if (def.tint) g.filter = def.tint;
    g.drawImage(img, i * fw, 0, fw, fh, 0, 0, fw, fh);
    frames.push(c);
  }
  enemyCache[type] = frames;
  return frames;
}
const flashCanvas = document.createElement('canvas');
const flashCtx = flashCanvas.getContext('2d');

// 絵で敵を描く。描けたら true
function drawEnemySprite(e, sx, sy, ts) {
  const frames = enemyFrames(e.type);
  if (!frames) {
    // 読み込み中は影だけ（丸は、絵が本当にないときだけ出す）
    const def = DATA.enemies[e.type];
    const img = def.sprite ? enemyImg[def.sprite] : null;
    if (img && !img.failed) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(sx + ts / 2, sy + ts * 0.9, ts * 0.28, ts * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      return true;
    }
    return false;
  }
  const [fi, flip] = ENEMY_FRAMES[e.dir === undefined ? 2 : e.dir];
  let src = frames[fi];
  const V = DATA.view.enemy;
  const size = ts * V.size;
  const hop = Math.sin((e.hop || 0) * Math.PI) * ts * V.hop;
  // 影
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(sx + ts / 2, sy + ts * 0.9, ts * 0.28, ts * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
  // 攻撃を受けた直後は白く光らせる
  if (e.flash > 0) {
    if (flashCanvas.width !== src.width || flashCanvas.height !== src.height) { flashCanvas.width = src.width; flashCanvas.height = src.height; }
    flashCtx.globalCompositeOperation = 'source-over';
    flashCtx.drawImage(src, 0, 0);
    flashCtx.globalCompositeOperation = 'source-atop';
    flashCtx.fillStyle = `rgba(255,255,255,${Math.min(1, e.flash) * 0.8})`;
    flashCtx.fillRect(0, 0, src.width, src.height);
    src = flashCanvas;
  }
  const def = DATA.enemies[e.type];
  const [ir, isx, isy, ifl] = idleMotion(def.idle, (e.id || 0) * 0.73);
  const footX = sx + ts / 2;
  const footY = sy + ts + ts * 0.05 - hop - ifl * ts;
  ctx.save();
  ctx.translate(footX, footY);
  ctx.rotate(ir + attackLean(e));
  ctx.scale(isx * (flip ? -1 : 1), isy);
  ctx.drawImage(src, -size / 2, -size, size, size);
  ctx.restore();
  return true;
}

// 敵を描く。絵がなければ色つきの丸＋文字（残りHPはあえて表示しない）
function drawEnemy(e, sx, sy, ts) {
  const def = DATA.enemies[e.type];
  const cx = sx + ts / 2, cy = sy + ts / 2;
  if (drawEnemySprite(e, sx, sy, ts)) {
    if (e.sleep > 0 || e.stun > 0) {
      ctx.font = `bold ${Math.round(ts * 0.26)}px sans-serif`;
      ctx.fillStyle = '#9fd3ff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.sleep > 0 ? 'Zz' : '★', cx + ts * 0.3, cy - ts * 0.4);
    }
    return;
  }
  const r = def.boss ? 0.5 : 0.36; // ボスは大きく描く
  ctx.fillStyle = e.flash > 0 ? '#ffffff' : def.color;
  ctx.beginPath(); ctx.arc(cx, cy, ts * r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = def.boss ? '#ffd84a' : 'rgba(0,0,0,0.5)';
  ctx.lineWidth = def.boss ? 3 : 2;
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.round(ts * r)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def.symbol, cx, cy + 1);
  // 眠っている敵
  if (e.sleep > 0) {
    ctx.font = `bold ${Math.round(ts * 0.26)}px sans-serif`;
    ctx.fillStyle = '#9fd3ff';
    ctx.fillText('Zz', cx + ts * 0.3, cy - ts * 0.3);
  }
}

// 攻撃の動き（踏み込み）とのけぞりの位置ずれ
function animOffset(o, ts) {
  let ox = 0, oy = 0;
  if (o.atkT && o.atkDir !== undefined) {
    const a = attackOffset(o.atkT) * ts;
    ox += DIRS[o.atkDir][0] * a; oy += DIRS[o.atkDir][1] * a;
  }
  if (o.kb > 0 && o.kbDir >= 0) {
    const k = Math.sin(o.kb * Math.PI) * ts * DATA.view.anim.recoil;
    ox += DIRS[o.kbDir][0] * k; oy += DIRS[o.kbDir][1] * k;
  }
  return [ox, oy];
}
// 踏み込むときの体の傾き（ラジアン）
function attackLean(o) {
  if (!o.atkT || o.atkDir === undefined) return 0;
  const a = attackOffset(o.atkT) / DATA.view.anim.reach;
  const dx = DIRS[o.atkDir][0] || (o.atkDir === 2 ? 0.3 : -0.3);
  return a * dx * DATA.view.anim.lean;
}

// エフェクトを描く
function drawEffect(fx, ts, camX, camY) {
  if (fx.t < 0) return;
  const t = fx.t;
  const cx = fx.x * ts - camX + ts / 2, cy = fx.y * ts - camY + ts / 2;
  const ang = Math.atan2(DIRS[fx.dir][1], DIRS[fx.dir][0]);
  ctx.save();
  ctx.lineCap = 'round';
  if (fx.kind === 'slash') {
    // 武器を振った白い弧
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = ts * 0.09 * (1 - t * 0.6);
    ctx.shadowColor = '#bfe6ff'; ctx.shadowBlur = ts * 0.2;
    const start = ang - 1.6 + t * 0.6;
    ctx.beginPath(); ctx.arc(cx - Math.cos(ang) * ts * 0.25, cy - Math.sin(ang) * ts * 0.25, ts * 0.5, start, start + 1.4 + t * 1.4); ctx.stroke();
    drawSpark(cx, cy, ts, t, '#fff6b0');
  } else if (fx.kind === 'punch') {
    // 素手：広がる輪
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = ts * 0.06;
    ctx.beginPath(); ctx.arc(cx, cy, ts * (0.15 + t * 0.35), 0, Math.PI * 2); ctx.stroke();
    drawSpark(cx, cy, ts, t, '#fff6b0');
  } else if (fx.kind === 'claw') {
    // 敵の攻撃：3本の引っかき傷
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = '#ff7a5a';
    ctx.lineWidth = ts * 0.06;
    const len = ts * 0.55 * Math.min(1, t * 3);
    for (let i = -1; i <= 1; i++) {
      const ox = Math.cos(ang + Math.PI / 2) * i * ts * 0.14, oy = Math.sin(ang + Math.PI / 2) * i * ts * 0.14;
      const a2 = ang + 0.6;
      ctx.beginPath();
      ctx.moveTo(cx + ox - Math.cos(a2) * len / 2, cy + oy - Math.sin(a2) * len / 2);
      ctx.lineTo(cx + ox + Math.cos(a2) * len / 2, cy + oy + Math.sin(a2) * len / 2);
      ctx.stroke();
    }
  } else if (fx.kind === 'spark') {
    drawSpark(cx, cy, ts, t, '#ffd84a');
  } else if (fx.kind === 'proj') {
    // 飛んでいく書類
    const sx = fx.fx * ts - camX + ts / 2, sy = fx.fy * ts - camY + ts / 2;
    const k = t;
    const x = sx + (cx - sx) * k, y = sy + (cy - sy) * k - Math.sin(k * Math.PI) * ts * 0.3;
    ctx.translate(x, y);
    ctx.rotate(k * 10);
    ctx.fillStyle = '#f4efe2';
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-ts * 0.13, -ts * 0.17, ts * 0.26, ts * 0.34);
    ctx.strokeRect(-ts * 0.13, -ts * 0.17, ts * 0.26, ts * 0.34);
  }
  ctx.restore();
}
// 当たった瞬間の火花
function drawSpark(cx, cy, ts, t, color) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - t * 1.5);
  ctx.strokeStyle = color;
  ctx.lineWidth = ts * 0.045;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const r1 = ts * (0.08 + t * 0.2), r2 = ts * (0.2 + t * 0.35);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    ctx.stroke();
  }
  ctx.restore();
}

// 待機中の動き（ターンが止まっていても、ゆらゆら動く）
// 返り値：[回転, 横の伸び, 縦の伸び, 上に浮く量（1マスに対する割合）]
function idleMotion(kind, phase) {
  const t = performance.now() / 1000 + phase;
  const I = DATA.view.idle;
  switch (kind) {
    case 'sway':   return [Math.sin(t * 2.0) * I.sway, 1, 1, 0];
    case 'float':  return [Math.sin(t * 1.3) * I.sway * 0.5, 1, 1, I.float * (1 + Math.sin(t * 2.2)) / 2 + I.float * 0.5];
    case 'jitter': return [Math.sin(t * 9) * I.sway * 0.5, 1, 1 + Math.abs(Math.sin(t * 4.5)) * I.breathe * 0.5, 0];
    case 'slow':   { const b = Math.sin(t * 1.2) * I.breathe * 1.3; return [0, 1 - b * 0.5, 1 + b, 0]; }
    default:       { const b = Math.sin(t * 2.4) * I.breathe; return [0, 1 - b * 0.5, 1 + b, 0]; } // breathe
  }
}

// 床のアイテム：アイコン画像で描く（読めない間は仮の四角＋文字）
function drawFloorItem(f, sx, sy, ts, dim) {
  const icon = (typeof itemIconImage === 'function')
    ? itemIconImage(f.item.id, isKnown(f.item.id), state.looks[f.item.id]) : null;
  if (icon && icon.complete && icon.naturalWidth > 0) {
    const s = ts * 0.9;
    ctx.globalAlpha = dim ? 0.5 : 1;
    ctx.drawImage(icon, sx + (ts - s) / 2, sy + (ts - s) / 2, s, s);
    ctx.globalAlpha = 1;
    return;
  }
  const cat = DATA.itemCats[itemDef(f.item).cat];
  const s = ts * 0.62;
  const x = sx + (ts - s) / 2, y = sy + (ts - s) / 2;
  ctx.globalAlpha = dim ? 0.5 : 1;
  ctx.fillStyle = cat.color;
  ctx.fillRect(x, y, s, s);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, s, s);
  ctx.fillStyle = '#222';
  ctx.font = `bold ${Math.round(s * 0.62)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cat.symbol, sx + ts / 2, sy + ts / 2 + 1);
  ctx.globalAlpha = 1;
}

// ---- 主人公の絵 ----
// 向き（DIRSの番号）ごとに使う絵と、左右反転するか
const HERO_FRAMES = [
  ['side', true],   // 0 右
  ['diag', true],   // 1 右下
  ['down', false],  // 2 下
  ['diag', false],  // 3 左下
  ['side', false],  // 4 左
  ['updiag', false], // 5 左上
  ['up', false],    // 6 上
  ['updiag', true], // 7 右上
];
const heroImg = {};
for (const key of ['down', 'up', 'side', 'diag', 'updiag']) {
  const img = new Image();
  img.src = DATA.view.hero[key];
  heroImg[key] = img;
}

// コマ送り版スプライト（方向ごとに8コマを横に並べた画像）
const heroSheet = {};
if (DATA.view.hero.sheets) {
  for (const key of ['down', 'up', 'side', 'diag', 'updiag']) {
    const img = new Image();
    img.src = DATA.view.hero.sheets[key];
    heroSheet[key] = img;
  }
}
// 今の状態から使うコマ番号を決める（0=待機 1〜3=歩き 4=攻撃 5=やられ 6=倒れる 7=待機2）
function heroAnimFrame(p, hurt) {
  if (p.hp <= 0) return 6;
  if (p.atkT) return p.atkT < 0.7 ? 4 : 0;
  if (hurt > 0.45) return 5;
  if (p.hop > 0) {
    // 1歩では「踏み出し→足そろえ」の2コマだけを使い、踏み出す足を1歩ごとに入れ替える
    // （4コマ全部を1歩で回すと、足だけ高速で回転して見えるため）
    const stride = (p.stepSide === 1) ? 1 : 3;
    return (1 - p.hop) < 0.5 ? stride : 2;
  }
  const sec = (DATA.view.hero.sheets && DATA.view.hero.sheets.idleSec) || 1.6;
  return Math.floor(performance.now() / (sec * 1000)) % 2 === 0 ? 0 : 7;
}
function heroReady(dir) {
  const [key] = HERO_FRAMES[dir === undefined ? 2 : dir];
  const sheet = heroSheet[key];
  if (sheet && sheet.complete && sheet.naturalWidth > 0) return true;
  const img = heroImg[key];
  return !!(img && img.complete && img.naturalWidth > 0);
}
// 主人公の絵のキャッシュ（向き・コマ・反転・ダメージの赤みごとに使い回す）
const heroTintCache = new Map();
function heroTinted(key, flip, useAnim, frame, hurt, px) {
  const hurtBucket = Math.round(Math.max(0, Math.min(1, hurt)) * 5);
  const cacheKey = `${key}|${flip ? 1 : 0}|${useAnim ? frame : 's'}|${hurtBucket}|${px}`;
  const hit = heroTintCache.get(cacheKey);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = px; c.height = px;
  const g2 = c.getContext('2d');
  if (flip) { g2.translate(px, 0); g2.scale(-1, 1); }
  if (useAnim) g2.drawImage(heroSheet[key], frame * 256, 0, 256, 256, 0, 0, px, px);
  else g2.drawImage(heroImg[key], 0, 0, px, px);
  g2.setTransform(1, 0, 0, 1, 0, 0);
  if (hurtBucket > 0) {
    g2.globalCompositeOperation = 'source-atop';
    g2.fillStyle = `rgba(255,40,40,${(hurtBucket / 5) * 0.6})`;
    g2.fillRect(0, 0, px, px);
  }
  if (heroTintCache.size > 120) heroTintCache.clear();
  heroTintCache.set(cacheKey, c);
  return c;
}

// ============================================================
// 装備の描画（主人公専用の絵として描く）
// メニュー用アイコンを貼ると、大きさ・角度・光の当たり方が主人公と合わず浮いて見える。
// そのため装備は、主人公と同じ太い輪郭・平たい塗りで、その場で描く。
// 握り位置は主人公の拳の位置に合わせ、袖と拳を重ねて「持っている」ように見せる。
// ============================================================
const EQUIP_PALETTES = {
  bokuto:          { blade: '#c99a5b', bladeDark: '#a87c42', guard: '#8a6238', grip: '#6e4a26' },
  sword_copper:    { blade: '#e0a06a', bladeDark: '#b97a45', guard: '#8a5a30', grip: '#5a3a22' },
  sword_iron:      { blade: '#cfd6de', bladeDark: '#98a2ae', guard: '#7a5a34', grip: '#4a3421' },
  sword_steel:     { blade: '#e8f0f8', bladeDark: '#aebfd2', guard: '#3c4a5e', grip: '#26304a' },
  sword_president: { blade: '#ffe9a8', bladeDark: '#d9b45a', guard: '#b8860b', grip: '#7a2432' },
  sword_norust:    { blade: '#d8e6e2', bladeDark: '#9fb8b2', guard: '#4a7a72', grip: '#2e4a44' },
  sword_teiji:     { blade: '#cfe8ff', bladeDark: '#8fb8d9', guard: '#e8c35a', grip: '#26304a' },
  sword_zangyo:    { blade: '#d9d2e8', bladeDark: '#9a8fb8', guard: '#2b2735', grip: '#17131f' },
  hammer_hanko:    { blade: '#8a6238', bladeDark: '#6e4a26', guard: '#c0392b', grip: '#5a3a22' },
  sword_keihi:     { blade: '#d8e2c8', bladeDark: '#a8b88f', guard: '#e8c35a', grip: '#4a5a34' },
  shield_wood:      { face: '#b98a56', faceDark: '#8f683c', rim: '#6e4a26', emblem: '#8f683c' },
  shield_iron:      { face: '#b9c2cc', faceDark: '#828e9c', rim: '#5a6572', emblem: '#e8edf2' },
  shield_steel:     { face: '#d5e2ee', faceDark: '#9db2c6', rim: '#3c4a5e', emblem: '#ffffff' },
  shield_president: { face: '#f2d98a', faceDark: '#c9a24d', rim: '#8a6a1e', emblem: '#7a2432' },
  shield_silent:    { face: '#8fa3c8', faceDark: '#64769c', rim: '#3c4a6e', emblem: '#ffe9a8' },
  shield_alarm:     { face: '#f4efe2', faceDark: '#d9d2c0', rim: '#c0392b', emblem: '#2b2735' },
  shield_case:      { face: '#5a4632', faceDark: '#3e2f20', rim: '#2b1f14', emblem: '#e8c35a' },
  shield_claim:     { face: '#c8d8e8', faceDark: '#94aec6', rim: '#4a6a8a', emblem: '#c0392b' },
  shield_file:      { face: '#e8dca8', faceDark: '#c9b878', rim: '#8a7a4a', emblem: '#7a2432' },
  shield_paid:      { face: '#a8d8b9', faceDark: '#74b28c', rim: '#3e7a56', emblem: '#ffffff' },
};
function equipPalette(item) {
  return EQUIP_PALETTES[item.id] || { blade: '#cfd6de', bladeDark: '#98a2ae', guard: '#7a5a34', grip: '#4a3421', face: '#b9c2cc', faceDark: '#828e9c', rim: '#5a6572', emblem: '#fff' };
}
// 武器を描く。原点 = 握っている拳の中心、刃は上（-Y）方向。rot で傾ける
function drawWeaponShape(item, size, rot) {
  const pal = equipPalette(item);
  const u = size; // 単位
  ctx.save();
  ctx.rotate(rot);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if ((item.plus || 0) >= 5) { ctx.shadowColor = 'rgba(232,195,90,0.8)'; ctx.shadowBlur = u * 0.05; }
  const outline = '#20242c';
  if (item.id === 'hammer_hanko') {
    // ハンコハンマー：柄＋大きな頭
    ctx.fillStyle = pal.bladeDark;
    ctx.strokeStyle = outline; ctx.lineWidth = u * 0.014;
    ctx.beginPath(); ctx.roundRect(-u * 0.026, -u * 0.42, u * 0.052, u * 0.5, u * 0.02); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9c8a8';
    ctx.beginPath(); ctx.roundRect(-u * 0.13, -u * 0.56, u * 0.26, u * 0.17, u * 0.035); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.guard;
    ctx.beginPath(); ctx.arc(0, -u * 0.475, u * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(u * 0.055)}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('判', 0, -u * 0.472);
    ctx.restore();
    return;
  }
  const isKatana = item.id === 'sword_zangyo';
  const isBokuto = item.id === 'bokuto';
  const L = u * (isBokuto ? 0.5 : 0.56);       // 刃の長さ
  const W = u * (isBokuto ? 0.062 : 0.058);    // 刃の幅
  const curve = isKatana ? u * 0.07 : 0;       // 刀の反り
  // 刃（左半分を明るく、右半分を暗くして、光の向きを主人公とそろえる）
  const bladePath = (side) => {
    ctx.beginPath();
    ctx.moveTo(0, -u * 0.03);
    ctx.quadraticCurveTo(side * W / 2 + curve * 0.4, -L * 0.55, side * W * 0.28 + curve, -L * 0.82);
    ctx.quadraticCurveTo(side * W * 0.12 + curve, -L * 0.94, curve, -L);
    ctx.lineTo(0, -u * 0.03);
    ctx.closePath();
  };
  ctx.strokeStyle = outline; ctx.lineWidth = u * 0.013;
  ctx.fillStyle = pal.blade; bladePath(-1); ctx.fill();
  ctx.fillStyle = pal.bladeDark; bladePath(1); ctx.fill();
  // 輪郭と中心の稜線
  ctx.beginPath();
  ctx.moveTo(-W / 2, -u * 0.03);
  ctx.quadraticCurveTo(-W / 2 + curve * 0.4, -L * 0.55, -W * 0.28 + curve, -L * 0.82);
  ctx.quadraticCurveTo(-W * 0.12 + curve, -L * 0.94, curve, -L);
  ctx.quadraticCurveTo(W * 0.12 + curve, -L * 0.94, W * 0.28 + curve, -L * 0.82);
  ctx.quadraticCurveTo(W / 2 + curve * 0.4, -L * 0.55, W / 2, -u * 0.03);
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = 'rgba(32,36,44,0.35)'; ctx.lineWidth = u * 0.008;
  ctx.beginPath(); ctx.moveTo(0, -u * 0.05);
  ctx.quadraticCurveTo(curve * 0.5, -L * 0.55, curve, -L * 0.96); ctx.stroke();
  if (isBokuto) {
    ctx.strokeStyle = 'rgba(110,74,38,0.6)';
    ctx.beginPath(); ctx.moveTo(-W * 0.2, -L * 0.2); ctx.lineTo(-W * 0.15, -L * 0.75); ctx.stroke();
  }
  // 錆び（強化値がマイナスのとき）
  if ((item.plus || 0) < 0) {
    ctx.fillStyle = 'rgba(138,75,42,0.85)';
    for (const [rx, ry, rr] of [[-0.012, -0.2, 0.016], [0.014, -0.34, 0.013], [-0.006, -0.44, 0.011]]) {
      ctx.beginPath(); ctx.arc(rx * u + curve * 0.5, ry * u, rr * u, 0, Math.PI * 2); ctx.fill();
    }
  }
  // つば（鍔）
  if (!isBokuto) {
    ctx.fillStyle = pal.guard;
    ctx.strokeStyle = outline; ctx.lineWidth = u * 0.012;
    ctx.beginPath(); ctx.roundRect(-u * 0.085, -u * 0.045, u * 0.17, u * 0.038, u * 0.016); ctx.fill(); ctx.stroke();
    if (item.id === 'sword_keihi') {
      ctx.fillStyle = '#f2c94c';
      ctx.beginPath(); ctx.arc(0, -u * 0.026, u * 0.032, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
  // 柄（拳に隠れる部分）と柄頭
  ctx.fillStyle = pal.grip;
  ctx.strokeStyle = outline; ctx.lineWidth = u * 0.012;
  ctx.beginPath(); ctx.roundRect(-u * 0.027, -u * 0.01, u * 0.054, u * 0.1, u * 0.018); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = u * 0.009;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-u * 0.024, u * (0.012 + i * 0.026));
    ctx.lineTo(u * 0.024, u * (0.028 + i * 0.026));
    ctx.stroke();
  }
  ctx.fillStyle = pal.guard;
  ctx.strokeStyle = outline;
  ctx.beginPath(); ctx.arc(0, u * 0.1, u * 0.034, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}
// 盾を描く。原点 = 盾の中心
// v7.14: 真正面の平面を貼る描き方をやめ、
//  ・向きに合わせた角度（横幅の圧縮＋斜めのせん断）で「体の横で構えている」向きにする
//  ・厚み（側面）を体の側へずらして描き、縁の立体感を出す
//  ・表面は湾曲した陰影（外側ハイライト〜内側の落ち影）で、のっぺり感を消す
//  ・裏側が見える向き（上・斜め上）では内側の面＋ベルト＋持ち手を描く
// view: { mode:'front'|'back'|'side', f:向いている左右, squeeze:横圧縮率, sway:歩行の揺れ(-1..1) }
function shieldSilhouette(item, u, W, H) {
  ctx.beginPath();
  if (item.id === 'shield_case') {
    ctx.roundRect(-W / 2, -H * 0.38, W, H * 0.76, u * 0.04);
  } else if (item.id === 'shield_file') {
    ctx.roundRect(-W / 2, -H / 2, W, H, u * 0.025);
  } else if (item.id === 'shield_alarm') {
    ctx.arc(0, 0, W * 0.52, 0, Math.PI * 2);
  } else {
    const w = W / 2, h = H / 2;
    ctx.moveTo(-w, -h + u * 0.03);
    ctx.quadraticCurveTo(0, -h - u * 0.035, w, -h + u * 0.03);
    ctx.quadraticCurveTo(w, h * 0.25, 0, h);
    ctx.quadraticCurveTo(-w, h * 0.25, -w, -h + u * 0.03);
    ctx.closePath();
  }
}
function drawShieldShape(item, size, tilt, view) {
  const pal = equipPalette(item);
  const u = size;
  const v = view || { mode: 'front', f: 1, squeeze: 0.85, sway: 0 };
  const W = u * 0.33, H = u * 0.40;
  const outline = '#20242c';
  ctx.save();
  ctx.rotate(tilt);
  ctx.lineJoin = 'round';
  if ((item.plus || 0) >= 5) { ctx.shadowColor = 'rgba(232,195,90,0.8)'; ctx.shadowBlur = u * 0.05; }

  // 盾の面の向き：横圧縮＋せん断で、体の横に角度をつけて構えた面にする。
  // 歩行の揺れ(sway)で圧縮率もわずかに変わり、面が首を振るように見える。
  const squeeze = Math.max(0.3, Math.min(0.95, v.squeeze + v.sway * 0.045));
  const shear = -v.f * (v.mode === 'side' ? 0.10 : 0.055) + v.sway * 0.03;
  // 厚みの方向（体の側＝内側へ、少し下へ）
  const tx = v.f * u * 0.045, ty = u * 0.022; // 体の側へ

  // 体に落ちる影（盾が体から離れて前に出ていることを示す）
  ctx.save();
  ctx.translate(tx * 1.7, ty * 2.4);
  ctx.transform(squeeze, shear, 0, 1, 0, 0);
  ctx.fillStyle = 'rgba(10,10,18,0.34)';
  shieldSilhouette(item, u, W, H); ctx.fill();
  ctx.restore();

  // 厚み（側面）：シルエットを体の側へずらして暗く描く。数段重ねて縁をなめらかに
  for (let i = 3; i >= 1; i--) {
    ctx.save();
    ctx.translate(tx * i / 3, ty * i / 3);
    ctx.transform(squeeze, shear, 0, 1, 0, 0);
    ctx.fillStyle = i === 3 ? pal.rim : shadeColor(pal.rim, -18 * (3 - i));
    ctx.strokeStyle = outline; ctx.lineWidth = u * 0.013;
    shieldSilhouette(item, u, W, H); ctx.fill(); if (i === 3) ctx.stroke();
    ctx.restore();
  }
  // 側面のハイライト（厚みの上縁に光）
  ctx.save();
  ctx.translate(tx, ty);
  ctx.transform(squeeze, shear, 0, 1, 0, 0);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = u * 0.012;
  ctx.beginPath();
  ctx.moveTo(-W / 2 + u * 0.01, -H / 2 + u * 0.045);
  ctx.quadraticCurveTo(0, -H / 2 - u * 0.02, W / 2 - u * 0.01, -H / 2 + u * 0.045);
  ctx.stroke();
  ctx.restore();

  // 表面（ここから面の座標系）
  ctx.save();
  ctx.transform(squeeze, shear, 0, 1, 0, 0);
  const grad = ctx.createLinearGradient(-W / 2, -H / 2, W / 2, H / 2);
  grad.addColorStop(0, pal.face);
  grad.addColorStop(1, pal.faceDark);
  ctx.strokeStyle = outline; ctx.lineWidth = u * 0.015;

  if (v.mode === 'back') {
    // 裏側：内側の面（暗め）＋十字ベルト＋持ち手。腕が通っていることが分かる
    const bg = ctx.createLinearGradient(-W / 2, 0, W / 2, 0);
    bg.addColorStop(0, shadeColor(pal.faceDark, -26));
    bg.addColorStop(0.55, shadeColor(pal.faceDark, -6));
    bg.addColorStop(1, shadeColor(pal.faceDark, -34));
    ctx.fillStyle = bg;
    shieldSilhouette(item, u, W, H); ctx.fill(); ctx.stroke();
    // 内側の縁（表側のふちが巻き込んでいる）
    ctx.strokeStyle = pal.rim; ctx.lineWidth = u * 0.026;
    shieldSilhouette(item, u, W - u * 0.045, H - u * 0.045); ctx.stroke();
    // ベルト（前腕を通す帯）と持ち手
    ctx.save();
    shieldSilhouette(item, u, W, H); ctx.clip();
    ctx.fillStyle = '#4a3421';
    ctx.save(); ctx.rotate(0.5); ctx.fillRect(-W * 0.7, -u * 0.045, W * 1.4, u * 0.09); ctx.restore();
    ctx.fillStyle = '#5a3f27';
    ctx.save(); ctx.rotate(-0.5); ctx.fillRect(-W * 0.7, -u * 0.04, W * 1.4, u * 0.08); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = u * 0.01;
    ctx.beginPath(); ctx.moveTo(-W * 0.4, -H * 0.28); ctx.lineTo(W * 0.35, H * 0.3); ctx.stroke();
    ctx.restore();
    // 持ち手（横棒）と鋲
    ctx.fillStyle = '#2b2735'; ctx.strokeStyle = outline; ctx.lineWidth = u * 0.011;
    ctx.beginPath(); ctx.roundRect(-u * 0.075, -u * 0.026, u * 0.15, u * 0.052, u * 0.02); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    for (const [rx, ry] of [[-0.12, -0.15], [0.12, -0.15], [-0.13, 0.03], [0.13, 0.03]]) {
      ctx.beginPath(); ctx.arc(rx * u, ry * u, u * 0.013, 0, Math.PI * 2); ctx.fill();
    }
  } else if (item.id === 'shield_case') {
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.roundRect(-W / 2, -H * 0.38, W, H * 0.76, u * 0.04); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = pal.rim; ctx.lineWidth = u * 0.03;
    ctx.beginPath(); ctx.moveTo(-W / 2, -H * 0.05); ctx.lineTo(W / 2, -H * 0.05); ctx.stroke();
    ctx.strokeStyle = outline; ctx.lineWidth = u * 0.02;
    ctx.beginPath(); ctx.arc(0, -H * 0.38, u * 0.07, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = pal.emblem;
    ctx.beginPath(); ctx.roundRect(-u * 0.035, -H * 0.1, u * 0.07, u * 0.06, u * 0.012); ctx.fill();
  } else if (item.id === 'shield_file') {
    for (let i = 2; i >= 0; i--) {
      ctx.fillStyle = i === 0 ? grad : '#f4efe2';
      ctx.strokeStyle = outline; ctx.lineWidth = u * 0.012;
      ctx.beginPath(); ctx.roundRect(-W / 2 + i * u * 0.018, -H / 2 + i * u * 0.014, W, H, u * 0.025); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = pal.rim;
    ctx.fillRect(-W / 2, -H / 2, u * 0.055, H);
    ctx.fillStyle = pal.emblem;
    ctx.beginPath(); ctx.arc(u * 0.03, -H * 0.18, u * 0.045, 0, Math.PI * 2); ctx.fill();
  } else if (item.id === 'shield_alarm') {
    ctx.fillStyle = pal.rim;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.arc(s * W * 0.34, -H * 0.42, u * 0.07, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, W * 0.52, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = pal.rim; ctx.lineWidth = u * 0.045;
    ctx.beginPath(); ctx.arc(0, 0, W * 0.47, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = pal.emblem; ctx.lineWidth = u * 0.02; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -W * 0.3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 0.22, W * 0.1); ctx.stroke();
    ctx.fillStyle = pal.emblem;
    ctx.beginPath(); ctx.arc(0, 0, u * 0.022, 0, Math.PI * 2); ctx.fill();
  } else {
    const shieldPath = (inset) => {
      const w = W / 2 - inset, h = H / 2 - inset;
      ctx.beginPath();
      ctx.moveTo(-w, -h + u * 0.03);
      ctx.quadraticCurveTo(0, -h - u * 0.035, w, -h + u * 0.03);
      ctx.quadraticCurveTo(w, h * 0.25, 0, h);
      ctx.quadraticCurveTo(-w, h * 0.25, -w, -h + u * 0.03);
      ctx.closePath();
    };
    ctx.fillStyle = pal.rim;
    shieldPath(0); ctx.fill(); ctx.stroke();
    ctx.fillStyle = grad;
    shieldPath(u * 0.038); ctx.fill();
    ctx.strokeStyle = 'rgba(32,36,44,0.4)'; ctx.lineWidth = u * 0.009;
    shieldPath(u * 0.038); ctx.stroke();
    if (item.id === 'shield_wood') {
      ctx.strokeStyle = 'rgba(110,74,38,0.55)'; ctx.lineWidth = u * 0.012;
      for (const fx of [-0.09, 0, 0.09]) {
        ctx.beginPath(); ctx.moveTo(fx * u, -H * 0.4); ctx.quadraticCurveTo(fx * u * 0.7, 0, fx * u * 0.3, H * 0.34); ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (const [rx, ry] of [[-0.13, -0.16], [0.13, -0.16], [-0.145, 0.02], [0.145, 0.02], [0, 0.16]]) {
      ctx.beginPath(); ctx.arc(rx * u, ry * u, u * 0.014, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = pal.emblem;
    ctx.strokeStyle = outline; ctx.lineWidth = u * 0.01;
    if (item.id === 'shield_president') {
      ctx.beginPath();
      ctx.moveTo(-u * 0.09, u * 0.03); ctx.lineTo(-u * 0.09, -u * 0.06); ctx.lineTo(-u * 0.04, -u * 0.01);
      ctx.lineTo(0, -u * 0.09); ctx.lineTo(u * 0.04, -u * 0.01); ctx.lineTo(u * 0.09, -u * 0.06);
      ctx.lineTo(u * 0.09, u * 0.03); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (item.id === 'shield_silent') {
      ctx.beginPath(); ctx.arc(u * 0.015, -u * 0.02, u * 0.07, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.faceDark;
      ctx.beginPath(); ctx.arc(u * 0.05, -u * 0.045, u * 0.06, 0, Math.PI * 2); ctx.fill();
    } else if (item.id === 'shield_claim') {
      ctx.beginPath(); ctx.roundRect(-u * 0.085, -u * 0.1, u * 0.17, u * 0.13, u * 0.035); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-u * 0.02, u * 0.03); ctx.lineTo(-u * 0.05, u * 0.09); ctx.lineTo(u * 0.03, u * 0.03); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(u * 0.11)}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, -u * 0.032);
    } else if (item.id === 'shield_paid') {
      ctx.font = `bold ${Math.round(u * 0.15)}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('有', 0, -u * 0.02);
    } else {
      const bg = ctx.createRadialGradient(-u * 0.02, -u * 0.05, u * 0.01, 0, -u * 0.02, u * 0.075);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, pal.faceDark);
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(0, -u * 0.02, u * 0.07, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
  if ((item.plus || 0) < 0 && v.mode !== 'back') {
    ctx.fillStyle = 'rgba(138,75,42,0.8)';
    for (const [rx, ry, rr] of [[-0.08, 0.08, 0.02], [0.1, -0.1, 0.016]]) {
      ctx.beginPath(); ctx.arc(rx * u, ry * u, rr * u, 0, Math.PI * 2); ctx.fill();
    }
  }
  // 湾曲の陰影：外側（光が当たる側）から内側（体に近い側）へ落とす。
  // 平面のまま貼った感じを消す要。歩行の揺れで光の帯もわずかに動く。
  ctx.save();
  shieldSilhouette(item, u, W, H); ctx.clip();
  const innerX = v.f > 0 ? W / 2 : -W / 2;   // 体に近い側
  const outerX = -innerX;
  const curve = ctx.createLinearGradient(outerX, 0, innerX, 0);
  curve.addColorStop(0, 'rgba(255,255,255,0.30)');
  curve.addColorStop(0.28 + v.sway * 0.05, 'rgba(255,255,255,0.05)');
  curve.addColorStop(0.62, 'rgba(0,0,0,0)');
  curve.addColorStop(1, 'rgba(8,10,20,0.42)');
  ctx.fillStyle = curve;
  ctx.fillRect(-W / 2 - u * 0.02, -H / 2 - u * 0.05, W + u * 0.04, H + u * 0.1);
  // 上からの光と下端の影
  const vert = ctx.createLinearGradient(0, -H / 2, 0, H / 2);
  vert.addColorStop(0, 'rgba(255,255,255,0.18)');
  vert.addColorStop(0.35, 'rgba(255,255,255,0)');
  vert.addColorStop(1, 'rgba(8,10,20,0.30)');
  ctx.fillStyle = vert;
  ctx.fillRect(-W / 2 - u * 0.02, -H / 2 - u * 0.05, W + u * 0.04, H + u * 0.1);
  ctx.restore();
  // 輪郭を最後に締める
  ctx.strokeStyle = outline; ctx.lineWidth = u * 0.014;
  shieldSilhouette(item, u, W, H); ctx.stroke();
  ctx.restore(); // 面の座標系
  ctx.restore();
}
// 色を明るく／暗くする（#rrggbb 前提）
function shadeColor(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (x) => Math.max(0, Math.min(255, x + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}
// 袖（肩から拳まで）と拳。装備の上から拳を重ねると「握っている」ように見える
function drawSleeve(x0, y0, x1, y1, size) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#20242c'; ctx.lineWidth = size * 0.095;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.strokeStyle = '#26304a'; ctx.lineWidth = size * 0.072;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  // 袖口（白いカフス）
  const t = 0.82;
  ctx.strokeStyle = '#f4efe2'; ctx.lineWidth = size * 0.078;
  ctx.beginPath();
  ctx.moveTo(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
  ctx.lineTo(x0 + (x1 - x0) * 0.94, y0 + (y1 - y0) * 0.94);
  ctx.stroke();
  ctx.restore();
}
function drawFist(x, y, size) {
  ctx.save();
  ctx.fillStyle = '#f1d2b6';
  ctx.strokeStyle = '#20242c'; ctx.lineWidth = size * 0.013;
  ctx.beginPath(); ctx.ellipse(x, y, size * 0.047, size * 0.052, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(32,36,44,0.45)'; ctx.lineWidth = size * 0.008;
  for (const fx of [-0.02, 0, 0.02]) {
    ctx.beginPath();
    ctx.moveTo(x + fx * size, y - size * 0.038);
    ctx.quadraticCurveTo(x + fx * size * 1.2, y, x + fx * size, y + size * 0.03);
    ctx.stroke();
  }
  ctx.restore();
}

// 絵で主人公を描く。ダメージ直後は赤く光らせる
function drawHeroSprite(sx, sy, ts, dir, hurt) {
  const [key, flip] = HERO_FRAMES[dir];
  const img = heroImg[key];
  // コマ送り版が読めていれば、そちらを使う（歩き・攻撃などのコマが切り替わる）
  const sheet = heroSheet[key];
  const useAnim = !!(sheet && sheet.complete && sheet.naturalWidth > 0);
  const frame = useAnim ? heroAnimFrame(state.player, hurt) : 0;
  const size = ts * DATA.view.hero.size;
  const hop = useAnim ? 0 : Math.sin(state.player.hop * Math.PI) * ts * DATA.view.hero.hop;
  const x = sx + (ts - size) / 2;
  const y = sy + ts - size + ts * 0.05 - hop;

  // 影
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(sx + ts / 2, sy + ts * 0.9, ts * 0.28, ts * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  // 赤い光は別のキャンバスで絵の形に合わせて塗る（キャッシュして使い回す）
  const dpr = window.devicePixelRatio || 1;
  const px = Math.ceil(size * dpr);
  const heroCanvas = heroTinted(key, flip, useAnim, frame, hurt, px);
  // 歩く動き：足元を軸に、左右に傾けて縦に少し伸ばす
  const swing = Math.sin(state.player.hop * Math.PI); // 0 → 1 → 0
  const H = DATA.view.hero;
  const footX = x + size / 2;
  const footY = y + size * 0.97;
  // 歩いていないときは、待機の動き（呼吸）。コマ送り版ではコマ自体が動くので揺らさない
  const sw = useAnim ? 0 : swing;
  const [ir, isx, isy] = (useAnim || swing > 0) ? [0, 1, 1] : idleMotion(H.idle, 0);
  ctx.save();
  ctx.translate(footX, footY);
  ctx.rotate(sw * H.tilt * (state.player.stepSide || 1) + ir + attackLean(state.player));
  ctx.scale((1 - sw * H.stretch * 0.5) * isx, (1 + sw * H.stretch) * isy);
  // 装備中の剣・盾：主人公の拳の位置に握らせ、袖と拳を重ねて描く
  // （メニュー用アイコンは貼らない。drawWeaponShape / drawShieldShape 参照）
  const p = state.player;
  const f = (key === 'down' || key === 'up') ? 1 : (flip ? 1 : -1); // 向いている左右
  const frameNow = useAnim ? frame : 0;
  const down6 = frameNow === 6;
  // 向きごとの握り位置 [武器x, 武器y, 盾x, 盾y, 武器の前後, 盾の前後]（size に対する割合）
  // 主人公の絵で拳がある場所に合わせている（体の外・上すぎると浮いて見える）
  const EQ = {
    down:   [ 0.155, -0.325, -0.215, -0.315, 'F', 'F'],
    up:     [ 0.20,  -0.33,  -0.235, -0.32,  'B', 'B'],
    side:   [ 0.10,  -0.325, -0.185, -0.32,  'F', 'B'],
    diag:   [ 0.16,  -0.325, -0.215, -0.315, 'F', 'F'],
    updiag: [ 0.19,  -0.33,  -0.225, -0.32,  'B', 'B'],
  }[key] || [0.155, -0.325, -0.175, -0.345, 'F', 'F'];
  // 歩き・待機で手が少し上下する（体と一緒に動くので一体感が出る）
  const bob = down6 ? 0 : Math.sin(state.player.hop * Math.PI) * 0.018
    + (frameNow === 1 || frameNow === 3 ? -0.01 : frameNow === 2 ? 0.008 : 0);
  let gx = EQ[0] * f * size;
  let gy = (EQ[1] + bob) * size;
  const sx2 = EQ[2] * f * size;
  const sy2 = (EQ[3] - bob * 0.6) * size;
  // 剣の構え：刃先を外側・前方へ倒す
  let rot = f * (key === 'side' ? 0.8 : 0.58);
  if (frameNow === 5) rot = f * 0.3; // やられ：だらりと下がる
  if (down6) { gx = 0.3 * size; gy = -0.07 * size; rot = 1.45; }
  // 攻撃：振りかぶり → 振り下ろし → 構えに戻る（戻りも滑らかに）
  if (p.atkT > 0 && !down6) {
    const t = p.atkT;
    const ease = (a, b, k) => a + (b - a) * (k * k * (3 - 2 * k));
    if (t < 0.35) {
      const k = t / 0.35;
      rot = ease(f * 0.58, f * -0.55, k);
      gx = ease(gx, gx - f * size * 0.04, k);
      gy = ease(gy, gy - size * 0.06, k);
    } else if (t < 0.62) {
      const k = (t - 0.35) / 0.27;
      rot = ease(f * -0.55, f * 1.85, k);
      gx = ease(gx - f * size * 0.04, gx + f * size * 0.13, k);
      gy = ease(gy - size * 0.06, gy + size * 0.05, k);
    } else {
      const k = (t - 0.62) / 0.38;
      rot = ease(f * 1.85, f * 0.58, k);
      gx = ease(gx + f * size * 0.13, gx, k);
      gy = ease(gy + size * 0.05, gy, k);
    }
  }
  // 肩の位置（袖の付け根）
  const shW = [f * (key === 'side' ? 0.01 : 0.105) * size, -0.465 * size];
  const shS = [-f * (key === 'side' ? 0.04 : 0.105) * size, -0.465 * size];
  const drawWeapon = (layer) => {
    if (!p.weapon || EQ[4] !== layer) return;
    if (!down6 && key !== 'up' && key !== 'updiag') drawSleeve(shW[0], shW[1], gx, gy, size);
    ctx.save();
    ctx.translate(gx, gy);
    drawWeaponShape(p.weapon, size, rot);
    ctx.restore();
    if (!down6) drawFist(gx, gy, size); // 拳を柄の上に重ねる
  };
  const drawShield = (layer) => {
    if (!p.shield || EQ[5] !== layer) return;
    // 歩行連動：体の上下動に対して盾は少し遅れて揺れる。
    // hop は 1→0 と減るので、位相をずらした波で「持って歩いている」遅れを作る。
    const phase = (1 - Math.max(0, Math.min(1, p.hop))) * Math.PI;
    const walking = p.hop > 0.02;
    const sway = walking ? Math.sin(phase - 0.7) * (p.stepSide || 1) : Math.sin(performance.now() / 900) * 0.12;
    const lagY = walking ? Math.sin(phase - 0.9) * 0.016 : 0;      // 上下の遅れ
    const lagX = walking ? Math.cos(phase - 0.6) * 0.008 * (p.stepSide || 1) : 0;
    const raise = (p.atkT > 0 && !down6) ? -0.02 * Math.sin(Math.min(1, p.atkT) * Math.PI) : 0; // 攻撃時に構える
    const cx2 = down6 ? -0.3 * size : sx2 + lagX * size;
    const cy2 = down6 ? -0.12 * size : sy2 + (lagY + raise) * size;
    const mode = (key === 'up' || key === 'updiag') ? 'back' : (key === 'side' ? 'side' : 'front');
    const squeeze = { down: 0.84, diag: 0.70, side: 0.42, up: 0.78, updiag: 0.66 }[key] || 0.84;
    // 前腕：肩から盾の内側（持ち手）へ。盾の後ろに隠れる部分まで描き、
    // 体と盾が腕でつながっていることを見せる
    const gripX = cx2 + f * size * 0.055, gripY = cy2 + size * 0.01;
    if (!down6 && key !== 'up' && key !== 'updiag') drawSleeve(shS[0], shS[1], gripX, gripY, size);
    if (!down6 && (key === 'up' || key === 'updiag')) {
      // 背面：マントの横から前腕だけ盾へ伸びる
      drawSleeve(-f * size * 0.13, -0.44 * size, gripX, gripY, size);
    }
    ctx.save();
    ctx.translate(cx2, cy2);
    const tiltS = down6 ? -0.2 : -f * (0.10 + squeeze * 0.05) + sway * 0.055;
    drawShieldShape(p.shield, size, tiltS, { mode, f, squeeze, sway });
    ctx.restore();
    // 指：盾の内側の縁を握る指先を表面に重ねる（貼り付け感を消す決め手）
    if (!down6 && mode !== 'side') {
      const edgeX = cx2 + f * size * 0.33 * squeeze * 0.5;
      ctx.save();
      ctx.fillStyle = '#f1d2b6';
      ctx.strokeStyle = '#20242c'; ctx.lineWidth = size * 0.011;
      // 手のひら（縁の裏側から回り込む部分）
      ctx.beginPath();
      ctx.ellipse(edgeX + f * size * 0.018, cy2 + lagY * size * 0.5, size * 0.034, size * 0.085, f * 0.18, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const fy = cy2 - size * 0.05 + i * size * 0.048 + lagY * size * 0.5;
        ctx.beginPath();
        ctx.ellipse(edgeX - f * size * 0.016, fy, size * 0.038, size * 0.020, f * 0.35, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
      // 親指
      ctx.beginPath();
      ctx.ellipse(edgeX - f * size * 0.045, cy2 + size * 0.075, size * 0.026, size * 0.019, -f * 0.6, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  };
  drawShield('B'); drawWeapon('B');
  ctx.drawImage(heroCanvas, -size / 2, -size * 0.97, size, size);
  drawShield('F'); drawWeapon('F');
  ctx.restore();

  // 状態異常のアイコン（頭の上）
  const statusIcons = Object.keys(state.player.status)
    .filter((id) => state.player.status[id] > 0)
    .map((id) => DATA.status[id].icon).join('');
  if (statusIcons) {
    ctx.font = `${Math.round(ts * 0.34)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bobY = Math.sin(performance.now() / 280) * ts * 0.03;
    ctx.fillText(statusIcons, sx + ts / 2, sy - ts * 0.18 + bobY);
  }

  // 向きの目印（足元の小さな矢印）
  const [dx, dy] = DIRS[dir];
  const len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len;
  const cx = sx + ts / 2, cy = sy + ts * 0.9;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.moveTo(cx + ux * ts * 0.42, cy + uy * ts * 0.2);
  ctx.lineTo(cx + ux * ts * 0.3 - uy * ts * 0.07, cy + uy * ts * 0.13 + ux * ts * 0.04);
  ctx.lineTo(cx + ux * ts * 0.3 + uy * ts * 0.07, cy + uy * ts * 0.13 - ux * ts * 0.04);
  ctx.closePath();
  ctx.fill();
}

// 主人公を描く（絵が読み込めていなければ、仮の丸で描く）
function drawPlayer(sx, sy, ts, dir, hurt) {
  if (heroReady(dir)) {
    drawHeroSprite(sx, sy, ts, dir, hurt);
    return;
  }
  const C = DATA.colors;
  const cx = sx + ts / 2, cy = sy + ts / 2;
  ctx.fillStyle = C.cape;
  ctx.beginPath(); ctx.arc(cx, cy + ts * 0.06, ts * 0.38, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = C.suit;
  ctx.beginPath(); ctx.arc(cx, cy + ts * 0.08, ts * 0.24, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = C.face;
  ctx.beginPath(); ctx.arc(cx, cy - ts * 0.12, ts * 0.16, 0, Math.PI * 2); ctx.fill();
  // ダメージを受けた直後は赤く光る
  if (hurt > 0) {
    ctx.fillStyle = `rgba(255,60,60,${hurt * 0.6})`;
    ctx.beginPath(); ctx.arc(cx, cy, ts * 0.42, 0, Math.PI * 2); ctx.fill();
  }
  // 向き
  const [dx, dy] = DIRS[dir];
  const len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len;
  const tipX = cx + ux * ts * 0.5, tipY = cy + uy * ts * 0.5;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(cx + ux * ts * 0.34 - uy * ts * 0.1, cy + uy * ts * 0.34 + ux * ts * 0.1);
  ctx.lineTo(cx + ux * ts * 0.34 + uy * ts * 0.1, cy + uy * ts * 0.34 - ux * ts * 0.1);
  ctx.closePath();
  ctx.fill();
}

// 地図の常時表示：歩いたことのある場所を、画面全体にうっすら重ねる
function drawMiniMap(w, h) {
  const C = DATA.colors;
  const W = DATA.map.width, H = DATA.map.height;
  const s = Math.min((w - 16) / W, (h - 16) / H);
  const ox = (w - W * s) / 2, oy = (h - H * s) / 2;
  ctx.save();
  ctx.globalAlpha = DATA.view.mapAlpha;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!state.explored[idx(x, y)]) continue;
      const t = state.map[y][x];
      if (t === T_WALL) continue;
      ctx.fillStyle = t === T_ROOM ? C.miniRoom : C.miniCorridor;
      ctx.fillRect(ox + x * s, oy + y * s, s, s);
    }
  }
  // 階段・敵・主人公は見失わないよう、濃いめに表示する
  ctx.globalAlpha = Math.min(1, DATA.view.mapAlpha + 0.5);
  if (state.explored[idx(state.stairs.x, state.stairs.y)]) {
    ctx.fillStyle = C.stairs;
    ctx.fillRect(ox + state.stairs.x * s, oy + state.stairs.y * s, s, s);
  }
  ctx.fillStyle = C.miniItem;
  for (const f of state.floorItems) {
    if (!state.explored[idx(f.x, f.y)]) continue;
    ctx.fillRect(ox + (f.x + 0.2) * s, oy + (f.y + 0.2) * s, s * 0.6, s * 0.6);
  }
  ctx.fillStyle = C.miniEnemy;
  for (const e of state.enemies) {
    if (!state.visible[idx(e.x, e.y)] && !state.sensed) continue;
    ctx.beginPath();
    ctx.arc(ox + (e.x + 0.5) * s, oy + (e.y + 0.5) * s, Math.max(2, s * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ff4d6d';
  ctx.beginPath();
  ctx.arc(ox + (state.player.x + 0.5) * s, oy + (state.player.y + 0.5) * s, Math.max(2.5, s * 0.7), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 毎フレームの処理（動きをなめらかにする）
let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  // 村・タイトル画面が全面を覆っている間は、裏の迷宮を描かない（電池の節約）
  const titleEl = $('title');
  if (state.inVillage || (!titleEl.classList.contains('hidden') && !titleEl.classList.contains('leaving'))) {
    requestAnimationFrame(frame);
    return;
  }
  const k = Math.min(1, dt * 22);
  const follow = (o) => {
    o.rx += (o.x - o.rx) * k;
    o.ry += (o.y - o.ry) * k;
    if (Math.abs(o.x - o.rx) < 0.01) o.rx = o.x;
    if (Math.abs(o.y - o.ry) < 0.01) o.ry = o.y;
  };
  const p = state.player;
  follow(p);
  const A = DATA.view.anim;
  const animate = (o) => {
    if (o.atkT) { o.atkT += dt / A.attack; if (o.atkT >= 1) o.atkT = 0; }
    o.kb = Math.max(0, (o.kb || 0) - dt * 6);
  };
  animate(p);
  p.hurt = Math.max(0, p.hurt - dt * 4);
  p.hop = Math.max(0, p.hop - dt * 5);
  for (const e of state.enemies) {
    follow(e);
    animate(e);
    e.hop = Math.max(0, (e.hop || 0) - dt * 5);
    e.flash = Math.max(0, e.flash - dt * 6);
  }
  // エフェクト：当たる瞬間に、相手をのけぞらせて光らせる
  for (const fx of state.effects) {
    fx.t += dt / (fx.t < 0 ? 1 : fx.dur);
    if (fx.t >= 0 && !fx.triggered) {
      fx.triggered = true;
      if (fx.target) {
        fx.target.kb = 1;
        fx.target.kbDir = fx.dir;
        if (fx.target === p) p.hurt = 1; else fx.target.flash = 1;
      }
      if (fx.big) state.shake = 1;
    }
  }
  state.effects = state.effects.filter((fx) => fx.t < 1);
  for (const c of state.corpses) { c.t += dt / A.death; animate(c.e); c.e.flash = Math.max(0, c.e.flash - dt * 6); }
  state.corpses = state.corpses.filter((c) => c.t < 1);
  state.shake = Math.max(0, state.shake - dt * 5);
  for (const pop of state.popups) pop.t += dt * 1.4;
  state.popups = state.popups.filter((pop) => pop.t < 1);
  render();
  requestAnimationFrame(frame);
}

// ============================================================
// 操作：8方向スティック
// 短く倒すと1歩、倒し続けると連続移動。斜めは判定を広めにしている
// ============================================================
const stick = { active: false, id: null, ox: 0, oy: 0, dir: null, halted: false, timer: null };
const zone = $('stick-zone');
const base = $('stick-base');
const knob = $('stick-knob');

// 角度と方向の中心とのずれ（度）
function angleDiff(a, b) {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

// 角度を8方向に吸着させる（上下左右は35度、斜めは55度の幅）
// すでに倒している方向があれば、その方向を少し広めに保つ（指のブレ対策）
function snapDir(angleDeg, current) {
  if (current !== null) {
    const half = (current % 2 === 0 ? 17.5 : 27.5) + DATA.control.hysteresis;
    if (angleDiff(angleDeg, current * 45) <= half) return current;
  }
  for (let i = 0; i < 8; i++) {
    const half = i % 2 === 0 ? 17.5 : 27.5;
    if (angleDiff(angleDeg, i * 45) <= half) return i;
  }
  return 0;
}

function setStickDir(d) {
  if (d === stick.dir) return;
  const prev = stick.dir;
  clearTimeout(stick.timer);
  stick.dir = d;
  stick.halted = false;
  if (d === null) return;

  // 向き変えモード：向きだけ変えて、移動はしない
  if (state.turnMode && !overlayOpen()) {
    turnPlayer(d);
    return;
  }

  if (prev === null) {
    // 中央から倒した瞬間は、すぐに1歩
    firstStep();
  } else {
    // 倒したまま方向を変えたときは、少し待ってから1歩（通り道の方向に誤って進まないように）
    stick.timer = setTimeout(firstStep, DATA.control.changeDelay);
  }
}

function firstStep() {
  if (!stick.active || stick.dir === null) return;
  // メッセージ画面が出ているときは、選ぶボタンを動かす（1回倒すごとに1つ）
  if (overlayOpen()) { moveOvSel(stick.dir); stick.halted = true; return; }
  // 攻撃の演出中は、終わるのを待ってから動く
  if (animBusy()) { stick.timer = setTimeout(firstStep, state.animUntil - performance.now() + 10); return; }
  if (!stepPlayer(stick.dir)) stick.halted = true;
  stick.timer = setTimeout(repeatStep, DATA.control.repeatDelay);
}

function repeatStep() {
  if (!stick.active || stick.dir === null || stick.halted) return;
  if (animBusy()) { stick.timer = setTimeout(repeatStep, state.animUntil - performance.now() + 10); return; }
  if (!stepPlayer(stick.dir)) stick.halted = true;
  stick.timer = setTimeout(repeatStep, DATA.control.repeatInterval);
}

function updateStick(e) {
  const rect = zone.getBoundingClientRect();
  const dx = e.clientX - rect.left - stick.ox;
  const dy = e.clientY - rect.top - stick.oy;
  const d2 = Math.hypot(dx, dy);
  const R = DATA.control.stickRadius;
  if (d2 < DATA.control.deadZone) {
    knob.style.transform = 'translate(0px, 0px)';
    setStickDir(null);
    return;
  }
  let angle = Math.atan2(dy, dx) * 180 / Math.PI;
  if (angle < 0) angle += 360;
  const d = snapDir(angle, stick.dir);
  const [sx, sy] = DIRS[d];
  const len = Math.hypot(sx, sy);
  const r = Math.min(d2, R);
  knob.style.transform = `translate(${(sx / len) * r}px, ${(sy / len) * r}px)`;
  setStickDir(d);
}

function releaseStick() {
  stick.active = false;
  stick.id = null;
  clearTimeout(stick.timer);
  stick.dir = null;
  stick.halted = false;
  // 向き変えモードは、指を離したら終わる
  if (state.turnMode) setTurnMode(false);
  base.classList.remove('active');
  base.style.left = '';
  base.style.top = '';
  knob.style.transform = 'translate(0px, 0px)';
}

zone.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (stick.active || (busy() && !overlayOpen())) return;
  zone.setPointerCapture(e.pointerId);
  const rect = zone.getBoundingClientRect();
  stick.active = true;
  stick.id = e.pointerId;
  stick.ox = e.clientX - rect.left;
  stick.oy = e.clientY - rect.top;
  // 触れた場所にスティックの土台を移動する
  base.style.left = `${stick.ox}px`;
  base.style.top = `${stick.oy}px`;
  base.classList.add('active');
  $('stick-hint').style.display = 'none';
});
zone.addEventListener('pointermove', (e) => {
  if (stick.active && e.pointerId === stick.id) updateStick(e);
});
zone.addEventListener('pointerup', (e) => { if (e.pointerId === stick.id) releaseStick(); });
zone.addEventListener('pointercancel', (e) => { if (e.pointerId === stick.id) releaseStick(); });

// ============================================================
// 操作：ボタン
// ============================================================
function onPress(id, fn) {
  $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); });
}
// 設定の保存・読み込み（保存できない環境でも動作には支障なし）
function saveSetting(key, value) {
  try { localStorage.setItem(key, value ? '1' : '0'); } catch (err) { /* 何もしない */ }
}
function loadSetting(key) {
  try { return localStorage.getItem(key) === '1'; } catch (err) { return false; }
}

// 向き変えモードの切り替え
function setTurnMode(on) {
  state.turnMode = on;
  $('btn-turn').classList.toggle('on', on);
}

// 地図の常時表示の切り替え
function setShowMap(on) {
  state.showMini = on;
  $('btn-mini').classList.toggle('on', on);
  saveSetting('showMap', on);
}

onPress('btn-action', doAction);
onPress('btn-turn', () => setTurnMode(!state.turnMode));
onPress('btn-item', openBag);
onPress('btn-throw', quickThrow);
onPress('threads', openThreadMenu);
// 持ち物画面の外側（暗い部分）を触ったら閉じる
$('bag').addEventListener('pointerdown', (e) => {
  if (e.target.id !== 'bag') return;
  if (state.bagMode !== 'normal') return; // 識別・神託の選択中は閉じない
  closeBag();
});
onPress('btn-mini', () => setShowMap(!state.showMini));
onPress('btn-swap', () => {
  const swapped = $('app').classList.toggle('swapped');
  saveSetting('swapControls', swapped);
});

// ============================================================
// 操作：キーボード（PCでの確認用）
// 矢印キー / テンキー / Q W E A D Z X C で8方向、スペースで決定、Mで地図、Iで持ち物、Tで投げる、Rで帰還の糸
// Shiftを押しながら方向キーで、向きだけ変える
// ============================================================
const KEY_DIRS = {
  ArrowRight: 0, ArrowDown: 2, ArrowLeft: 4, ArrowUp: 6,
  6: 0, 3: 1, 2: 2, 1: 3, 4: 4, 7: 5, 8: 6, 9: 7,
  d: 0, c: 1, x: 2, z: 3, a: 4, q: 5, w: 6, e: 7,
};
window.addEventListener('keydown', (e) => {
  // メッセージ画面：Enter/スペースで1つ目のボタン、Escで最後のボタン（やめる・そのまま）
  if (state.locked) {
    const btns = $('ov-buttons').querySelectorAll('button');
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pressOvSel(); }
    if (e.key === 'Escape' && btns.length > 1) btns[btns.length - 1].click();
    const kk = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (kk in KEY_DIRS) { e.preventDefault(); moveOvSel(KEY_DIRS[kk]); }
    return;
  }
  if (titleOpen()) { if (e.key === 'Enter' || e.key === ' ') closeTitle(); return; }
  if (state.inVillage) return; // 村ではマウス・タッチで操作
  // 持ち物画面：Escで閉じる
  if (state.bagOpen) {
    if (e.key === 'Escape' && state.bagMode === 'normal') closeBag();
    return;
  }
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'i') { openBag(); return; }
  if (k === 't') { quickThrow(); return; }
  if (k === 'r') { openThreadMenu(); return; }
  if (k in KEY_DIRS) {
    e.preventDefault();
    if (e.shiftKey) turnPlayer(KEY_DIRS[k]);
    else stepPlayer(KEY_DIRS[k]);
  } else if (k === ' ' || k === 's' || k === '5') {
    e.preventDefault();
    doAction();
  } else if (k === 'm') {
    setShowMap(!state.showMini);
  }
});

// ============================================================
// 起動
// ============================================================
if (loadSetting('swapControls')) $('app').classList.add('swapped');
setShowMap(loadSetting('showMap'));
if (typeof preloadItemIcons === 'function') preloadItemIcons();
$('version').textContent = `game ${GAME_VERSION} / data ${DATA.version || '-'}`;
loadSave();
// 敵の絵を先に読み込んでおく（初めて出てきたときに、一瞬だけ丸が出ないように）
for (const def of Object.values(DATA.enemies)) enemySheet(def);
if (restoreRunSave()) {
  // 途中再開データがある：タイトルをタップしたあと、続きから遊ぶか確認する
  state.pendingResume = true;
  state.inVillage = false;
  $('village').classList.add('hidden');
  renderLog();
  updateUI();
} else {
  startDungeon();   // 村の後ろに表示しておく迷宮（描画のため）
  openVillage();
}
openTitle();
requestAnimationFrame(frame);
// アプリを閉じる・切り替えるときにも保存する
window.addEventListener('pagehide', writeRunSave);
document.addEventListener('visibilitychange', () => { if (document.hidden) writeRunSave(); });
// ログをタップすると、過去のログを広げて見られる
$('log').addEventListener('pointerdown', () => {
  state.logExpanded = !state.logExpanded;
  renderLog();
});
