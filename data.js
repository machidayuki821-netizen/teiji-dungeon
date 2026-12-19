// 『迷宮サラリーマン』データ定義（すべてオリジナル）
'use strict';
const DATA = {
  version: 'v2.0',
  village: 'よるまち村',
  treasure: '暁の宝玉',
  // kind: weapon/shield/scroll/pot/staff/herb/food
  items: {
    // 武器
    w_wood:{kind:'weapon',name:'木の剣',atk:3,price:200,mark:null,desc:'木を削って作った剣。軽くて扱いやすい。'},
    w_iron:{kind:'weapon',name:'鉄の剣',atk:6,price:600,mark:null,desc:'丈夫な鉄の剣。冒険の基本装備。'},
    w_knight:{kind:'weapon',name:'騎士の剣',atk:10,price:1500,mark:null,desc:'騎士が愛用するバランスの良い剣。'},
    w_flame:{kind:'weapon',name:'炎の剣',atk:12,price:2800,mark:'炎',desc:'刃に炎の印。攻撃時に追加の炎ダメージ。'},
    w_ice:{kind:'weapon',name:'氷の剣',atk:12,price:2800,mark:'氷',desc:'刃に氷の印。敵を鈍らせることがある。'},
    w_thunder:{kind:'weapon',name:'雷の剣',atk:14,price:3600,mark:'雷',desc:'刃に雷の印。たまに稲妻が走る。'},
    w_holy:{kind:'weapon',name:'聖なる剣',atk:16,price:5200,mark:'聖',desc:'聖なる光を宿す剣。亡霊に強い。'},
    w_dragon:{kind:'weapon',name:'竜殺しの剣',atk:20,price:9000,mark:'竜',desc:'竜を倒すために鍛えられた大剣。'},
    // 盾
    s_wood:{kind:'shield',name:'木の盾',def:2,price:200,mark:null,desc:'木の板の盾。ないよりはまし。'},
    s_iron:{kind:'shield',name:'鉄の盾',def:5,price:600,mark:null,desc:'鉄の盾。しっかり守ってくれる。'},
    s_knight:{kind:'shield',name:'騎士の盾',def:8,price:1500,mark:null,desc:'紋章の入った騎士の盾。'},
    s_flame:{kind:'shield',name:'炎よけの盾',def:9,price:2600,mark:'炎よけ',desc:'炎のダメージを半減する。'},
    s_ice:{kind:'shield',name:'氷よけの盾',def:9,price:2600,mark:'氷よけ',desc:'氷と鈍化を防ぐ。'},
    s_dodge:{kind:'shield',name:'みかわしの盾',def:7,price:3200,mark:'みかわし',desc:'敵の攻撃をかわしやすくなる。'},
    s_heavy:{kind:'shield',name:'重い盾',def:13,price:4200,mark:'重',desc:'とても重いが守りは堅い。満腹度が減りやすい。'},
    // 巻物（未識別）
    sc_identify:{kind:'scroll',name:'識別の巻物',price:300,desc:'持ち物1つを識別する。'},
    sc_escape:{kind:'scroll',name:'脱出の巻物',price:800,desc:'迷宮から村へ戻る。持ち物はそのまま。'},
    sc_confuse:{kind:'scroll',name:'混乱の巻物',price:500,desc:'部屋の敵全員を混乱させる。'},
    sc_sleep:{kind:'scroll',name:'眠りの巻物',price:500,desc:'部屋の敵全員を眠らせる。'},
    sc_blast:{kind:'scroll',name:'爆発の巻物',price:700,desc:'部屋の敵全員にダメージ。'},
    sc_enhance:{kind:'scroll',name:'強化の巻物',price:1000,desc:'装備中の武器か盾を+1する。'},
    sc_purify:{kind:'scroll',name:'浄化の巻物',price:600,desc:'呪いを解き、状態異常を治す。'},
    // 壺（未識別）
    pot_storage:{kind:'pot',name:'保存の壺',price:1200,cap:4,desc:'アイテムを入れて持ち運べる。'},
    pot_synth:{kind:'pot',name:'合成の壺',price:2000,cap:2,desc:'同じ種類の装備2つを入れると合成される。'},
    pot_identify:{kind:'pot',name:'識別の壺',price:1500,cap:3,desc:'入れたアイテムを識別する。'},
    pot_sturdy:{kind:'pot',name:'頑丈な壺',price:1800,cap:5,desc:'容量の大きい保存の壺。'},
    // 杖（未識別）
    st_knock:{kind:'staff',name:'吹き飛ばしの杖',price:900,charges:5,desc:'正面の敵を吹き飛ばす。'},
    st_swap:{kind:'staff',name:'場所替えの杖',price:900,charges:5,desc:'正面の敵と場所を入れ替える。'},
    st_sleep:{kind:'staff',name:'眠りの杖',price:800,charges:5,desc:'正面の敵を眠らせる。'},
    st_confuse:{kind:'staff',name:'混乱の杖',price:800,charges:5,desc:'正面の敵を混乱させる。'},
    st_freeze:{kind:'staff',name:'金縛りの杖',price:1000,charges:4,desc:'正面の敵をしばらく動けなくする。'},
    // 薬草・食料
    herb:{kind:'herb',name:'薬草',price:100,heal:25,desc:'HPを25回復する。'},
    herb_big:{kind:'herb',name:'上薬草',price:300,heal:60,desc:'HPを60回復する。'},
    herb_antidote:{kind:'herb',name:'毒消し草',price:150,heal:5,cure:'poison',desc:'毒を治す。'},
    herb_power:{kind:'herb',name:'力の草',price:400,heal:0,power:1,desc:'ちからが1上がる。'},
    bento:{kind:'food',name:'お弁当',price:200,food:50,desc:'満腹度が50回復する。ほっとする味。'},
    bento_deluxe:{kind:'food',name:'特上弁当',price:500,food:100,desc:'満腹度が全回復する。豪華な二段重ね。'},
    treasure:{kind:'food',name:'暁の宝玉',price:0,food:0,desc:'最深部に眠る宝玉。村へ持ち帰ろう。'},
  },
  fakeNames: {
    scroll:['赤い巻物','青い巻物','緑の巻物','黄色い巻物','紫の巻物','白い巻物','黒い巻物','金色の巻物'],
    pot:['丸い壺','四角い壺','細長い壺','ずんぐりした壺'],
    staff:['樫の杖','松の杖','竹の杖','黒檀の杖','白木の杖'],
  },
  // shape: slime/beast/humanoid/skeleton/bird/plant/dragon/ghost/knight/mage
  monsters: {
    slime:{name:'スライム',shape:'slime',color:'#4fc3f7',hp:8,atk:3,def:0,exp:2,from:1,to:8,ability:null,desc:'ぷるぷるした魔物。弱い。'},
    rat:{name:'オオネズミ',shape:'beast',color:'#a1887f',hp:10,atk:4,def:0,exp:3,from:1,to:9,ability:null,desc:'大きなネズミ。すばしっこい。'},
    bat:{name:'洞窟コウモリ',shape:'bird',color:'#7e57c2',hp:7,atk:4,def:0,exp:3,from:1,to:12,ability:'erratic',desc:'不規則に飛び回る。'},
    goblin:{name:'ゴブリン',shape:'humanoid',color:'#66bb6a',hp:14,atk:6,def:1,exp:5,from:2,to:14,ability:null,desc:'棍棒を持った小鬼。'},
    mushroom:{name:'毒キノコ',shape:'plant',color:'#ef5350',hp:12,atk:5,def:1,exp:6,from:3,to:15,ability:'poison',desc:'毒の胞子をまく。'},
    thief:{name:'盗賊ゴブリン',shape:'humanoid',color:'#ffb300',hp:16,atk:6,def:1,exp:10,from:6,to:22,ability:'steal',desc:'金やアイテムを盗んで逃げる。'},
    skeleton:{name:'スケルトン',shape:'skeleton',color:'#eceff1',hp:22,atk:9,def:2,exp:12,from:8,to:24,ability:null,desc:'骨だけの亡霊。'},
    orc:{name:'オーク',shape:'humanoid',color:'#558b2f',hp:30,atk:12,def:3,exp:16,from:10,to:26,ability:null,desc:'力の強い獣人。'},
    mimic:{name:'ミミック',shape:'slime',color:'#8d6e63',hp:26,atk:13,def:4,exp:25,from:8,to:99,ability:'mimic',desc:'アイテムに化けて待ち伏せる。'},
    mage:{name:'闇の魔法使い',shape:'mage',color:'#5e35b1',hp:20,atk:11,def:2,exp:22,from:11,to:30,ability:'ranged',desc:'離れた場所から魔法を放つ。'},
    sleeper:{name:'眠り妖精',shape:'bird',color:'#f48fb1',hp:18,atk:8,def:2,exp:20,from:12,to:30,ability:'sleep',desc:'眠りの粉をまく。'},
    splitter:{name:'分裂スライム',shape:'slime',color:'#26a69a',hp:24,atk:10,def:2,exp:18,from:13,to:32,ability:'split',desc:'攻撃を受けると分裂することがある。'},
    ogre:{name:'オーガ',shape:'humanoid',color:'#795548',hp:48,atk:17,def:4,exp:35,from:16,to:40,ability:'knockback',desc:'棍棒で吹き飛ばしてくる。'},
    gargoyle:{name:'ガーゴイル',shape:'beast',color:'#90a4ae',hp:44,atk:18,def:7,exp:45,from:19,to:50,ability:null,desc:'石の翼を持つ魔物。硬い。'},
    dullahan:{name:'デュラハン',shape:'knight',color:'#37474f',hp:52,atk:20,def:6,exp:60,from:21,to:60,ability:'drain',desc:'首なし騎士。レベルを下げる呪いを使う。'},
    ghost:{name:'さまよう亡霊',shape:'ghost',color:'#b39ddb',hp:36,atk:19,def:3,exp:55,from:21,to:70,ability:'phase',desc:'壁をすり抜けて近づく。'},
    wyvern:{name:'ワイバーン',shape:'dragon',color:'#43a047',hp:60,atk:23,def:6,exp:80,from:23,to:80,ability:'ranged',desc:'炎の息を吐く飛竜。'},
    reaper:{name:'死神',shape:'ghost',color:'#263238',hp:55,atk:26,def:5,exp:110,from:25,to:99,ability:'sleep',desc:'鎌を持つ死の使い。'},
    dragon:{name:'古龍グランドル',shape:'dragon',color:'#c62828',hp:220,atk:26,def:9,exp:500,from:30,to:30,ability:'boss',desc:'最深部を守る古龍。'},
  },
  themes: [
    {until:10,name:'洞窟',floor:'#5d4a36',floor2:'#6b5741',wall:'#3e2f22',wallTop:'#54402e'},
    {until:20,name:'古代遺跡',floor:'#8a7f63',floor2:'#968a6c',wall:'#5c5340',wallTop:'#756a52'},
    {until:25,name:'溶岩地帯',floor:'#4e342e',floor2:'#5d4037',wall:'#2d1b16',wallTop:'#452a20'},
    {until:99,name:'最深部の神殿',floor:'#37474f',floor2:'#455a64',wall:'#1c262b',wallTop:'#2c3a41'},
  ],
};
if (typeof module !== 'undefined') module.exports = DATA;
