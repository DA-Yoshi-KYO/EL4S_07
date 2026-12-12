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
$('code').value = (new URLSearchParams(location.search).get('room') || '').toUpperCase().slice(0, 4);
try { $('name').value = localStorage.getItem('name') || ''; } catch { /* 保存できない環境では毎回入力 */ }

function enter(event, data) {
  $('homeError').textContent = socket.connected ? '' : 'サーバーに接続中です…';
  try { localStorage.setItem('name', $('name').value); } catch { /* 同上 */ }
  socket.emit(event, { name: $('name').value, ...data }, (res) => {
    $('homeError').textContent = res.ok ? '' : res.message;
    if (!res.ok) return;
    myId = res.playerId;
    render();
  });
}
$('create').onclick = () => enter('create', {});
$('joinForm').onsubmit = (e) => {
  e.preventDefault();
  enter('join', { code: $('code').value });
};

$('start').onclick = () => socket.emit('start');
$('again').onclick = () => socket.emit('again');
$('copyLink').onclick = async () => {
  const link = `${location.origin}/?room=${state.code}`;
  try {
    await navigator.clipboard.writeText(link);
    toast('コピーしました');
  } catch {
    prompt('このリンクを送ってください', link);
  }
};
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
  $('lobbyCode').textContent = state.code;
  const rows = state.players.map((p) => el('li', '', `${p.emoji} ${p.name}${p.id === state.hostId ? '（ホスト）' : ''}${p.id === myId ? ' ← あなた' : ''}`));
  while (rows.length < state.rules.seats) rows.push(el('li', 'empty', '空席（CPUの親戚が座ります）'));
  $('lobbyPlayers').replaceChildren(...rows);
  const host = state.hostId === myId;
  $('start').hidden = !host;
  $('lobbyNote').textContent = host ? '' : 'ホストが開始するのを待っています…';
  $('ruleScold').textContent = `相場の${state.rules.scoldLine}倍`;
}

function renderGame() {
  show('game');
  const { child, phase, price, rules } = state;
  const ready = phase === 'ready';
  const key = `${phase}${state.round}`;
  const changed = key !== lastPhaseKey;
  lastPhaseKey = key;

  $('roundLabel').textContent = ready ? 'まもなく開始' : `第${state.round}回 / 全${state.rounds}回`;
  $('stage').style.visibility = ready ? 'hidden' : '';

  if (child) {
    const over = price > child.market;
    const danger = price > child.market * rules.scoldLine;
    $('kidFace').textContent = danger ? '😳' : over ? '🤩' : '😶';
    $('kid').classList.toggle('happy', over && !danger);
    $('parent').classList.toggle('show', danger);
    $('kidBody').style.background = child.color;
    $('kidName').textContent = `${child.name}（${child.age}）`;
    const tags = [child.personality, `${child.group}の相場 ${yen(child.market)}`];
    if (child.affection !== null) tags.push(`なつき度 ♥${child.affection}`);
    $('kidTags').replaceChildren(...tags.map((t) => el('span', '', t)));
    $('kidHint').textContent = `「${child.hint}」`;

    const scoldAt = child.market * rules.scoldLine;
    const max = Math.max(scoldAt * 1.5, price * 1.05);
    $('gaugeFill').style.width = `${(price / max) * 100}%`;
    $('gaugeFill').className = danger ? 'danger' : over ? 'over' : '';
    $('lineMarket').style.left = `${(child.market / max) * 100}%`;
    $('lineScold').style.left = `${(scoldAt / max) * 100}%`;
    $('lineMarket').firstChild.textContent = '相場';
    $('lineScold').firstChild.textContent = `相場×${rules.scoldLine}`;
  }

  const leader = state.players.find((p) => p.id === state.leaderId);
  $('price').textContent = yen(price);
  $('leader').textContent = ready ? '正月、実家の居間にて…' : leader ? `${leader.emoji} ${leader.name}${leader.id === myId ? '（あなた）' : ''}が最高額！` : 'まだ誰も出していません';
  $('risk').textContent = state.scoldChance > 0 ? `👀 親に怒られる確率 ${Math.round(state.scoldChance * 100)}%` : '';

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
  const host = state.hostId === myId;
  $('again').hidden = !host;
  $('finalNote').textContent = host ? '' : 'ホストが「もう一度」を押すと、ロビーに戻ります';
}

// 残り時間バー
function tick() {
  if (state && !$('game').hidden) {
    const left = Math.max(0, localEnd - performance.now()) / 1000;
    const bidding = state.phase === 'bidding';
    $('timerFill').style.transform = `scaleX(${bidding ? Math.min(1, left / state.rules.bidSec) : 0})`;
    $('timer').classList.toggle('warn', bidding && left <= state.rules.warnSec);
    $('timeLabel').textContent = bidding || state.phase === 'ready' ? `残り ${Math.ceil(left)}秒` : '';
  }
  requestAnimationFrame(tick);
}
tick();
