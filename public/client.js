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

function replay(node, className) {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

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
    bubble.textContent = line;
    replay(bubble, 'show');
  }
  replay($('price'), 'pop');
  if (extended) replay($('timer'), 'flash');
  const pitch = 440 + Math.min(600, price / 25);
  beep(extended ? [pitch, pitch * 1.25, pitch * 1.5] : [pitch, pitch * 1.25]);
});

socket.on('notice', toast);

socket.on('disconnect', () => {
  if (!myId) return;
  myId = null;
  state = null;
  show('home');
  $('homeError').textContent = '接続が切れたため、部屋から抜けました。';
});

const REJECT = { outbid: '先を越された！', closed: '時間切れ！', money: 'お金が足りない！' };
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
  }
  const MOODS = ['いまいちな顔', '少し笑顔', '笑顔', '困り顔。母親が怒っている'];
  family.setAttribute('aria-label', `${child.name}：${MOODS[child.mood]}`);
  $('kidName').textContent = `${child.name}（${child.age}）`;
  const [low, high] = child.marketRange;
  const tags = [child.personality, `相場 ${low.toLocaleString('ja-JP')}〜${yen(high)}`];
  if (child.affection !== null) tags.push(`なつき度 ♥${child.affection}`);
  $('kidTags').replaceChildren(...tags.map((t) => el('span', '', t)));
  $('kidHint').textContent = `「${child.hint}」`;

  const leader = state.players.find((p) => p.id === state.leaderId);
  $('price').textContent = yen(price);
  $('leader').textContent = leader ? `${leader.emoji} ${leader.name}${leader.id === myId ? '（あなた）' : ''}が最高額！` : 'まだ誰も出していません';

  renderPlayers();
  renderButtons();

  $('resultCard').hidden = phase !== 'result';
  if (phase === 'result' && changed) renderResult();
  if (phase === 'bidding' && changed) beep([523, 659, 784]);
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
    b.lastChild.textContent = state.phase !== 'bidding' ? '受付前' : total > me.money ? '財布が足りない' : leading ? 'あなたが最高額' : `${yen(total)}にする`;
  });
}

function renderResult() {
  const r = state.result;
  const mine = r.winnerId === myId;
  const card = $('resultCard');
  card.className = r.scolded ? 'scolded' : '';
  if (!r.winnerId) {
    card.replaceChildren(el('div', 'big', '🍃'), el('div', 'title', '誰もあげなかった…'), el('div', '', `${r.childName}はしょんぼり帰っていった`));
    beep([330, 260, 200]);
    return;
  }
  const winner = state.players.find((p) => p.id === r.winnerId);
  card.replaceChildren(
    el('div', 'big', r.scolded ? '😠💢' : '🧧🥰'),
    el('div', 'title', r.scolded ? '「多すぎます！」' : `${r.childName}がなついた！`),
    el('div', '', `${winner.emoji} ${r.winnerName}${mine ? '（あなた）' : ''}が ${yen(r.price)} で落札`),
    el('div', 'title', `♥ +${r.gained}${r.scolded ? '（減らされた…）' : ''}`),
    el('div', '', `本当の相場は ${yen(r.market)} でした`),
  );
  beep(r.scolded ? [300, 220, 150] : [523, 659, 784, 1047], r.scolded ? 'sawtooth' : 'triangle', 0.13);
}

function renderFinal() {
  if (lastPhaseKey !== 'finished') beep([523, 523, 784, 1047], 'triangle', 0.16);
  lastPhaseKey = 'finished';
  show('final');
  const { ranking, mostAttached, mostExpensive } = state.final;
  $('ranking').replaceChildren(...ranking.map((r) => {
    const li = el('li', r.rank === 1 ? 'first' : '');
    const who = el('div', 'who', `${r.emoji} ${r.name}${r.id === myId ? '（あなた）' : ''}`);
    who.append(el('small', '', `なつき度 ${r.affection} ＋ 残金 ${yen(r.money)}`));
    li.append(el('b', '', `${r.rank}位`), who, el('span', 'score', `${r.score}点`));
    return li;
  }));
  const award = (title, text) => {
    const d = el('div');
    d.append(el('b', '', title), el('span', '', text));
    return d;
  };
  $('awards').replaceChildren(
    award('🥰 一番なついた子', mostAttached ? `${mostAttached.childName} → ${mostAttached.winnerName}（♥${mostAttached.gained}）` : 'なし'),
    award('💸 一番高くついた子', mostExpensive ? `${mostExpensive.childName}（${mostExpensive.winnerName}が${yen(mostExpensive.price)}）` : 'なし'),
  );
}

// 残り時間バー
function tick() {
  if (state && !$('game').hidden) {
    const left = Math.max(0, localEnd - performance.now()) / 1000;
    const bidding = state.phase === 'bidding';
    $('timerFill').style.transform = `scaleX(${bidding ? Math.min(1, left / state.rules.bidSec) : 0})`;
    $('timer').classList.toggle('warn', bidding && left <= state.rules.warnSec);
    $('timeLabel').textContent = bidding ? `残り ${Math.ceil(left)}秒` : '';
  }
  if (state && state.counting) $('countdown').textContent = Math.ceil(Math.max(0, localEnd - performance.now()) / 1000);
  requestAnimationFrame(tick);
}
tick();
