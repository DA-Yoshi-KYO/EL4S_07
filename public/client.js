// 表示と入力だけを担当する。勝敗や金額の判定はすべてサーバー側
const socket = io();
const $ = (id) => document.getElementById(id);
const yen = (n) => `${n.toLocaleString('ja-JP')}円`;

let state = null;
let myId = null;
let localEnd = 0;      // この端末の時計での締め切り
let cooldownUntil = 0;
let lastPhaseKey = '';

// 文字は必ず textContent で入れる（名前にHTMLを書かれても安全なように）
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const { replay } = FX;

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 1600);
}

// ---------- 効果音 ----------
let audio = null;
let muted = false;
function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!audio && Ctx) audio = new Ctx();
  if (audio && audio.state === 'suspended') audio.resume();
}
document.addEventListener('pointerdown', unlockAudio);

function beep(freqs, type = 'triangle', length = 0.09) {
  if (!audio || muted) return;
  freqs.forEach((freq, i) => {
    const at = audio.currentTime + i * length;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.15, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length * 1.6);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + length * 1.7);
  });
}

// ---------- 画面切り替え ----------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
}

// ---------- トップ ----------
try { $('name').value = localStorage.getItem('name') || ''; } catch { /* 保存できない環境では毎回入力 */ }

let joining = false;
function match() {
  if (joining) return;
  joining = true;
  myId = null;
  state = null;
  $('homeError').textContent = '部屋を探しています…';
  try { localStorage.setItem('name', $('name').value); } catch { /* 同上 */ }
  socket.timeout(8000).emit('match', { name: $('name').value }, (err, res) => {
    joining = false;
    $('homeError').textContent = err ? 'サーバーにつながりません。もう一度お試しください' : res.ok ? '' : res.message;
    if (err || !res.ok) return show('home');
    myId = res.playerId;
    render();
  });
}
function leave() {
  socket.emit('leave');
  myId = null;
  state = null;
  show('home');
}
$('match').onclick = match;
$('again').onclick = match;
$('leave').onclick = leave;
$('quit').onclick = leave;
$('ready').onclick = () => socket.emit('ready', { ready: !state.players.find((p) => p.id === myId).ready });

$('mute').onclick = () => {
  muted = !muted;
  $('mute').textContent = muted ? '🔇' : '🔊';
};

// ---------- 通信 ----------
socket.on('state', (next) => {
  state = next;
  localEnd = performance.now() + next.remainingMs;
  render();
});

socket.on('bid', ({ playerId, price, line, extended }) => {
  const bubble = document.querySelector(`.player[data-id="${playerId}"] .bubble`);
  if (bubble) {
    for (const b of document.querySelectorAll('.bubble.show')) b.classList.remove('show'); // 吹き出しは最新の1つだけ
    bubble.textContent = line;
    replay(bubble, 'show');
  }
  replay($('price'), 'pop');
  const card = bubble && bubble.parentElement;
  if (card) {
    replay(card, 'bidding');
    FX.coins(card, $('price'), Math.min(10, 3 + Math.floor((price - (state ? state.price : 0)) / 500)));
  }
  if (extended) {
    replay($('timer'), 'flash');
    replay($('extend'), 'show');
  }
  const pitch = 440 + Math.min(600, price / 25);
  beep(extended ? [pitch, pitch * 1.25, pitch * 1.5] : [pitch, pitch * 1.25]);
  beep([1976, 2637], 'sine', 0.06); // チャリン
});

socket.on('notice', toast);

socket.on('disconnect', () => {
  if (!myId) return;
  myId = null;
  state = null;
  show('home');
  $('homeError').textContent = '接続が切れたため、部屋から抜けました。';
});

const REJECT = { outbid: '先を越された！', closed: '競りは終了！', money: 'お金が足りない！' };
function bid(step) {
  cooldownUntil = performance.now() + state.rules.cooldownSec * 1000;
  setTimeout(renderButtons, state.rules.cooldownSec * 1000 + 10);
  socket.emit('bid', { step, seenPrice: state.price }, (res) => {
    if (res.ok || !REJECT[res.reason]) return;
    toast(REJECT[res.reason]);
    beep([220, 160], 'square');
  });
  renderButtons();
}

// ---------- 描画 ----------
function render() {
  if (!state || !myId) return;
  if (state.phase === 'lobby') renderLobby();
  else if (state.phase === 'finished') renderFinal();
  else renderGame();
}

function renderLobby() {
  show('lobby');
  lastPhaseKey = 'lobby';
  const me = state.players.find((p) => p.id === myId);
  const waiting = state.players.filter((p) => !p.ready).length;
  $('lobbyTitle').textContent = state.counting ? 'まもなくスタート！' : `準備OK待ち（あと${waiting}人）`;
  $('countdown').hidden = !state.counting;
  const rows = state.players.map((p) => {
    const li = el('li', p.ready ? 'ready' : '');
    li.append(el('span', '', `${p.emoji} ${p.name}${p.id === myId ? '（あなた）' : ''}`), el('b', '', p.ready ? '準備OK！' : '準備中…'));
    return li;
  });
  while (rows.length < state.rules.seats) rows.push(el('li', 'empty', '募集中（いなければCPUが入ります）'));
  $('lobbyPlayers').replaceChildren(...rows);
  $('ready').textContent = me.ready ? '準備OKを取り消す' : '準備OK！';
  $('ready').classList.toggle('on', me.ready);
}

function renderGame() {
  show('game');
  const { child, phase, price } = state;
  const key = `${phase}${state.round}`;
  const changed = key !== lastPhaseKey;
  lastPhaseKey = key;

  $('roundLabel').textContent = `第${state.round}回 / 全${state.rounds}回`;

  const family = $('family');
  if (family.dataset.child !== child.name) {
    family.dataset.child = child.name;
    drawFamily(family, child);
  }
  if (family.dataset.mood !== String(child.mood)) {
    family.dataset.mood = child.mood;
    if (child.mood > 0) replay(family, 'react');
    if (phase === 'bidding') onMoodUp(child.mood);
  }
  family.dataset.mother = child.mother;
  $('game').dataset.mother = child.mother;
  $('motherSay').hidden = !child.motherLine;
  $('motherSay').textContent = child.motherLine;
  if (child.mother !== lastMother) {
    if (child.mother === 'glare') beep([392, 370], 'sine', 0.12);
    if (child.mother === 'shadow') rumble();
  }
  lastMother = child.mother;
  const MOODS = ['いまいちな顔', '少し笑顔', '笑顔', 'おびえた顔'];
  family.setAttribute('aria-label', `${child.name}：${MOODS[child.mood]}、母親：${{ smile: '笑顔', glare: '真顔で睨んでいる', shadow: '顔に影が差している', angry: '激怒' }[child.mother]}`);
  $('kidName').textContent = `${child.name}（${child.age}）`;
  const [low, high] = child.marketRange;
  const tags = [child.personality, `相場 ${low.toLocaleString('ja-JP')}〜${yen(high)}`];
  if (child.affection !== null) tags.push(`なつき度 ♥${child.affection}`);
  $('kidTags').replaceChildren(...tags.map((t) => el('span', '', t)));
  $('kidHint').textContent = `「${child.hint}」`;

  const leader = state.players.find((p) => p.id === state.leaderId);
  showPrice(price);
  $('leader').textContent = leader ? `${leader.emoji} ${leader.name}${leader.id === myId ? '（あなた）' : ''}が${child.mother === 'angry' ? '怒らせた！' : '最高額！'}` : 'まだ誰も出していません';

  renderPlayers();
  renderButtons();

  $('resultCard').hidden = phase !== 'result';
  if (phase === 'result' && changed) renderResult();
  if (phase === 'bidding' && changed) startRoundFx();
}

// ---------- 演出 ----------
let lastMother = 'smile';
let shownPrice = 0;
let priceTimer;
function showPrice(price) {
  clearInterval(priceTimer);
  const from = shownPrice;
  shownPrice = price;
  if (price <= from || state.phase !== 'bidding') {
    $('price').textContent = yen(price);
    return;
  }
  let step = 0;
  priceTimer = setInterval(() => { // 数字が駆け上がる
    step++;
    $('price').textContent = yen(step >= 6 ? price : Math.round((from + ((price - from) * step) / 6) / 100) * 100);
    if (step >= 6) clearInterval(priceTimer);
  }, 30);
}

function startRoundFx() {
  const last = state.round === state.rounds;
  FX.banner(`${state.child.name} 登場！`, last ? '最後のひとり！' : `第${state.round}回（${state.child.age}・${state.child.personality}）`, last ? 'last' : '');
  replay($('family'), 'enter');
  beep([523, 659, 784]);
}

function onMoodUp(mood) {
  if (mood === 1) FX.sparkle($('family'), 8);
  if (mood === 2) {
    FX.sparkle($('family'), 22);
    beep([1047, 1319, 1568], 'sine', 0.07);
  }
}

function rumble() {
  FX.shake();
  beep([90, 70, 80, 60], 'sawtooth', 0.12);
}

function renderPlayers() {
  const box = $('players');
  // 吹き出しのアニメーションが途切れないよう、カードは顔ぶれが変わったときだけ作り直す
  const ids = state.players.map((p) => p.id).join();
  if (box.dataset.ids !== ids) {
    box.dataset.ids = ids;
    box.style.gridTemplateColumns = `repeat(${state.players.length}, minmax(0, 1fr))`;
    box.replaceChildren(...state.players.map((p) => {
      const card = el('div', 'player');
      card.dataset.id = p.id;
      card.append(el('div', 'bubble'), el('div', 'face', p.emoji), el('div', 'pname', p.name), el('div', 'tag'), el('div', 'money'), el('div', 'love'));
      return card;
    }));
  }
  state.players.forEach((p, i) => {
    const card = box.children[i];
    card.className = `player${p.id === state.leaderId ? ' lead' : ''}${p.id === myId ? ' me' : ''}`;
    card.querySelector('.tag').textContent = p.id === myId ? 'あなた' : p.isCpu ? `CPU・${p.cpuLabel}` : 'プレイヤー';
    card.querySelector('.money').textContent = yen(p.money);
    card.querySelector('.love').textContent = `♥ ${p.affection}`;
  });
}

function renderButtons() {
  if (!state || !myId) return;
  const me = state.players.find((p) => p.id === myId);
  const steps = state.rules.bidSteps;
  const box = $('bidButtons');
  if (box.children.length !== steps.length) {
    box.replaceChildren(...steps.map((step) => {
      const b = el('button');
      b.append(el('span', '', `+${yen(step)}`), el('small'));
      b.onclick = () => bid(step);
      return b;
    }));
  }
  const leading = state.leaderId === myId;
  const blocked = state.phase !== 'bidding' || leading || performance.now() < cooldownUntil;
  steps.forEach((step, i) => {
    const total = state.price + step;
    const b = box.children[i];
    b.disabled = blocked || total > me.money;
    b.lastChild.textContent = state.phase !== 'bidding' ? '—' : total > me.money ? 'お金不足' : leading ? '最高額！' : yen(total);
  });
}

function renderResult() {
  const r = state.result;
  const card = $('resultCard');
  card.className = r.scolded ? 'scolded' : '';
  if (!r.winner && !r.loser) {
    card.replaceChildren(el('div', 'big', '🍃'), el('div', 'title', '誰もあげなかった…'), el('div', '', `${r.childName}はしょんぼり帰っていった`));
    beep([330, 260, 200]);
    return;
  }
  const who = (d) => `${state.players.find((p) => p.id === d.id).emoji} ${d.name}${d.id === myId ? '（あなた）' : ''}`;
  const mine = !!r.winner && r.winner.id === myId;
  if (r.scolded) {
    const deal = (title, text) => {
      const box = el('div', 'deal', title);
      box.append(el('b', '', text));
      return box;
    };
    card.replaceChildren(
      el('div', 'title', '😠💢「多すぎます！」'),
      deal(`怒らせた ${who(r.loser)}`, `−${yen(r.loser.price)}、なつき度 ♥+${r.loser.gained}`),
      ...(r.winner ? [deal(`次点の ${who(r.winner)} が獲得！`, `−${yen(r.winner.price)}、なつき度 ♥+${r.winner.gained}`)] : []),
    );
  } else {
    card.replaceChildren(
      el('div', 'stamp', '落札'),
      el('div', 'big', '🧧🥰'),
      el('div', 'title', `${r.childName}がなついた！`),
      el('div', '', `${who(r.winner)}が ${yen(r.winner.price)} で落札`),
      el('div', 'title', `なつき度 ♥+${r.winner.gained}`),
    );
  }
  if (r.scolded) {
    FX.flash('#e02020');
    FX.shake();
    FX.banner('多すぎます！！', '母親の雷が落ちた', 'angry');
    FX.rise($('family'), '💢', '#e02020', 14);
    beep([70, 55, 45, 40], 'sawtooth', 0.22);
  } else {
    FX.flash('#fff6cf');
    FX.rise($('family'), '♥', '#f0517a', 20);
    if (mine) FX.confetti(70);
  }
  beep(r.scolded ? [300, 220, 150] : [523, 659, 784, 1047], r.scolded ? 'sawtooth' : 'triangle', 0.13);
}

function renderFinal() {
  if (lastPhaseKey === 'finished') return; // 誰かが抜けても発表演出をやり直さない
  lastPhaseKey = 'finished';
  show('final');
  const { ranking, mostAttached, mostExpensive } = state.final;
  $('ranking').replaceChildren(...ranking.map((r, i) => {
    const li = el('li', r.rank === 1 ? 'first' : '');
    li.style.animationDelay = `${(ranking.length - 1 - i) * 0.6}s`; // 下の順位から発表
    const who = el('div', 'who', `${r.emoji} ${r.name}${r.id === myId ? '（あなた）' : ''}`);
    who.append(el('small', '', `なつき度 ${r.affection} ＋ 残金 ${yen(r.money)}`));
    li.append(el('b', '', r.rank === 1 ? '👑 1位' : `${r.rank}位`), who, el('span', 'score', `${r.score}点`));
    return li;
  }));
  beep([196, 196, 220, 220, 247, 262], 'triangle', 0.3);
  setTimeout(() => {
    if (lastPhaseKey !== 'finished') return;
    FX.confetti(160);
    beep([523, 659, 784, 1047, 1319], 'triangle', 0.14);
  }, (ranking.length - 1) * 600 + 200);
  const award = (title, text) => {
    const d = el('div');
    d.append(el('b', '', title), el('span', '', text));
    return d;
  };
  $('awards').replaceChildren(
    award('🥰 一番なついた子', mostAttached ? `${mostAttached.childName} → ${mostAttached.name}（♥${mostAttached.gained}）` : 'なし'),
    award('💸 一番高くついた子', mostExpensive ? `${mostExpensive.childName}（${mostExpensive.name}が${yen(mostExpensive.price)}）` : 'なし'),
  );
}

// 残り時間バー
let lastCount = 0;
function tick() {
  if (state && !$('game').hidden) {
    const left = Math.max(0, localEnd - performance.now()) / 1000;
    const bidding = state.phase === 'bidding';
    $('timerFill').style.transform = `scaleX(${bidding ? Math.min(1, left / state.rules.bidSec) : 0})`;
    $('timer').classList.toggle('warn', bidding && left <= state.rules.warnSec);
    const count = bidding && left <= state.rules.warnSec ? Math.ceil(left) : 0;
    if (count !== lastCount) {
      lastCount = count;
      $('bigCount').textContent = count || '';
      if (count) {
        replay($('bigCount'), 'show');
        beep([130, 98], 'sine', 0.12); // 鼓動
      }
    }
    $('timeLabel').textContent = bidding ? `残り ${Math.ceil(left)}秒` : '';
  }
  if (state && state.counting) {
    const n = String(Math.ceil(Math.max(0, localEnd - performance.now()) / 1000));
    if ($('countdown').textContent !== n) {
      $('countdown').textContent = n;
      replay($('countdown'), 'pop');
      beep([n <= 3 ? 880 : 440], 'triangle', 0.1);
    }
  }
  requestAnimationFrame(tick);
}
tick();
