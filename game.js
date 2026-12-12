// 1部屋ぶんのゲーム進行。タイマー・入札受付・勝敗判定はすべてここで行う
const config = require('./config');
const cpu = require('./cpu');

const round1 = (n) => Math.round(n * 10) / 10;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const yen = (n) => `${n.toLocaleString('ja-JP')}円`;

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  // emit(event, data) は部屋の全員に送る関数
  constructor(code, emit) {
    this.code = code;
    this.emit = emit;
    this.phase = 'lobby'; // lobby → bidding ⇄ result → finished
    this.players = [];
    this.nextId = 1;
    this.timer = null;
    this.cpuTimer = null;
    this.resetGame();
  }

  resetGame() {
    this.children = [];
    this.roundIndex = -1;
    this.market = 0;       // このラウンドの本当の相場（画面には送らない）
    this.counting = false; // 全員準備OKのカウントダウン中か
    this.price = 0;
    this.leaderId = null;
    this.runnerUp = null;  // 次点 { id, price }
    this.startAt = 0;
    this.endAt = 0;
    this.result = null;
    this.deals = []; // 支払いの記録（最後の発表に使う）
    this.final = null;
  }

  log(message) {
    console.log(`[${this.code}] ${message}`);
  }

  get humans() {
    return this.players.filter((p) => !p.isCpu);
  }

  get child() {
    return this.children[this.roundIndex] || null;
  }

  get marketRange() {
    return config.ageGroups[this.child.group].market;
  }

  get canJoin() {
    return this.phase === 'lobby' && this.players.length < config.seats;
  }

  player(id) {
    return this.players.find((p) => p.id === id);
  }

  // ---------- 入退室 ----------
  addPlayer(data) {
    let name = data.name;
    for (let n = 2; this.players.some((p) => p.name === name); n++) name = `${data.name}${n}`;
    const player = { id: this.nextId++, isCpu: false, cpuType: null, ready: false, money: config.startMoney, affection: 0, lastBidAt: 0, plan: null, ...data, name };
    this.players.push(player);
    return player;
  }

  addHuman(name) {
    const used = this.players.map((p) => p.emoji);
    const character = config.characters.find((c) => !used.includes(c.emoji)) || config.characters[0];
    const player = this.addPlayer({ name, emoji: character.emoji, line: character.line });
    this.updateCountdown();
    this.sync();
    return player;
  }

  removeHuman(id) {
    const player = this.player(id);
    if (!player) return;
    if (this.phase === 'lobby' || this.phase === 'finished') {
      this.players = this.players.filter((p) => p !== player);
      if (this.phase === 'lobby') this.updateCountdown();
    } else {
      // 対戦中はCPUが引き継ぐ
      player.isCpu = true;
      player.cpuType = config.disconnectedCpuType;
      if (this.phase === 'bidding') this.planCpu(player);
      this.log(`${player.name} が切断 → CPU（${config.cpuTypes[player.cpuType].label}）に交代`);
      this.emit('notice', `${player.name}さんが席を外したので、CPUが代わりに参加します`);
    }
    this.sync();
  }

  setReady(id, ready) {
    const player = this.player(id);
    if (!player || this.phase !== 'lobby') return;
    player.ready = ready;
    this.updateCountdown();
    this.sync();
  }

  // 全員が準備OKならカウントダウン開始。誰かが取り消すか、新しい人が来たら中止
  updateCountdown() {
    const allReady = this.players.length > 0 && this.players.every((p) => p.ready);
    if (allReady === this.counting) return;
    this.counting = allReady;
    if (allReady) this.after(config.readyCountdownSec, () => this.start());
    else clearTimeout(this.timer);
  }

  destroy() {
    clearTimeout(this.timer);
    clearInterval(this.cpuTimer);
  }

  // ---------- 進行 ----------
  after(sec, fn, graceSec = 0) {
    clearTimeout(this.timer);
    this.endAt = Date.now() + sec * 1000;
    this.timer = setTimeout(fn, (sec + graceSec) * 1000);
  }

  // 競りの締め切り。ぎりぎりの入札が通信の遅れで無効にならないよう、少しだけ待ってから締める
  closeAfter(sec) {
    this.after(sec, () => this.finishRound(), config.lateGraceSec);
  }

  start() {
    if (this.phase !== 'lobby') return;
    this.resetGame();

    let relatives = [];
    while (this.players.length < config.seats) {
      if (!relatives.length) relatives = shuffle(config.cpuRelatives);
      const r = relatives.pop();
      this.addPlayer({ name: r.name, emoji: r.emoji, line: r.line, isCpu: true, cpuType: r.type });
    }
    this.children = shuffle(config.children).slice(0, config.rounds);
    this.log(`ゲーム開始: ${this.players.map((p) => this.describe(p)).join(' / ')}`);
    this.startRound();
  }

  startRound() {
    this.roundIndex++;
    this.phase = 'bidding';
    this.price = 0;
    this.leaderId = null;
    this.runnerUp = null;
    this.result = null;
    const [low, high] = this.marketRange;
    this.market = low + Math.floor(Math.random() * ((high - low) / config.marketStep + 1)) * config.marketStep;
    this.startAt = Date.now();
    for (const p of this.players) if (p.isCpu) this.planCpu(p);
    this.closeAfter(config.bidSec);
    clearInterval(this.cpuTimer);
    this.cpuTimer = setInterval(() => this.tickCpu(), config.cpuTickSec * 1000);
    this.sync();
  }

  planCpu(player) {
    player.plan = cpu.planLimit(player, this.marketRange, this.children.length - this.roundIndex);
  }

  tickCpu() {
    if (Date.now() >= this.endAt) return; // 締め切り後の猶予は人間の入札のためのもの
    for (const player of shuffle(this.players.filter((p) => p.isCpu && p.id !== this.leaderId))) {
      const now = Date.now();
      const step = cpu.decideStep({
        player,
        price: this.price,
        mother: this.mother(),
        elapsedSec: (now - this.startAt) / 1000,
        remainingSec: (this.endAt - now) / 1000,
      });
      if (step && this.bid(player.id, step, this.price).ok) return; // 1回の思考で動くのは1人まで
    }
  }

  // 入札。届いた順に呼ばれる。seenPrice は押した人の画面に出ていた最高額
  bid(playerId, step, seenPrice) {
    const now = Date.now();
    const player = this.player(playerId);
    if (!player || !config.bidSteps.includes(step)) return { ok: false, reason: 'invalid' };
    if (this.phase !== 'bidding') return { ok: false, reason: 'closed' };
    if (this.leaderId === playerId) return { ok: false, reason: 'leading' };
    if (now - player.lastBidAt < config.bidCooldownSec * 1000) return { ok: false, reason: 'cooldown' };
    player.lastBidAt = now;
    if (seenPrice !== this.price) return { ok: false, reason: 'outbid' };
    const price = this.price + step;
    if (price > player.money) return { ok: false, reason: 'money' };

    const warned = this.mother() === 'shadow'; // この入札の前から、母親の顔に影が差していたか
    this.runnerUp = this.leaderId ? { id: this.leaderId, price: this.price } : null;
    this.price = price;
    this.leaderId = playerId;

    // 予兆なしにいきなり怒ることはない。影が差しているのにさらに入札したときだけ抽選する
    const scolded = warned && Math.random() < this.scoldChance(price);
    let extended = false;
    if (!scolded && this.endAt - now <= config.extendWithinSec * 1000) {
      const newEnd = Math.min(Math.max(this.endAt, now) + config.extendSec * 1000, this.startAt + config.maxBidSec * 1000);
      if (newEnd > this.endAt) {
        extended = true;
        this.closeAfter((newEnd - now) / 1000);
      }
    }
    const mother = this.mother();
    const line = mother === 'shadow' ? pick(config.shadowLines) : mother === 'glare' ? pick(config.glareLines) : player.line;
    this.emit('bid', { playerId, price, extended, line: line.replace('{price}', price.toLocaleString('ja-JP')) });
    if (scolded) this.finishRound(true); // 母親が怒ったら、残り時間に関係なくその場で終了
    else this.sync();
    return { ok: true };
  }

  scoldChance(price) {
    const over = price - this.market * config.shadowLine;
    if (over <= 0) return 0;
    return Math.min(1, Math.max(0, config.scoldChance({ over, price, market: this.market })));
  }

  // 母親の表情。smile → glare → shadow → angry
  mother() {
    if (this.result) return this.result.scolded ? 'angry' : 'smile';
    const ratio = this.price / this.market;
    return ratio > config.shadowLine ? 'shadow' : ratio > config.glareLine ? 'glare' : 'smile';
  }

  motherLine() {
    const lines = { glare: config.motherGlareLines, shadow: config.motherShadowLines }[this.mother()];
    return lines ? lines[Math.floor(this.price / 100) % lines.length] : '';
  }

  // 子どもの表情。0:いまいち 1:少し笑顔 2:笑顔 3:おびえる
  mood() {
    if (['shadow', 'angry'].includes(this.mother())) return 3;
    const [smile, happy] = config.personalities[this.child.personality].smileAt;
    const ratio = this.price / this.market;
    return ratio >= happy ? 2 : ratio >= smile ? 1 : 0;
  }

  fullAffection() {
    const { base, personality } = this.child;
    return round1(config.affection({ base, multiplier: config.personalities[personality].multiplier }));
  }

  finishRound(scolded = false) {
    clearInterval(this.cpuTimer);
    const child = this.child;
    const full = this.fullAffection();
    const pay = (id, price, gained) => {
      const p = this.player(id);
      p.money -= price;
      p.affection = round1(p.affection + gained);
      const deal = { childName: child.name, id, name: p.name, price, gained };
      this.deals.push(deal);
      this.log(`${head} | ${this.describe(p)} | ${yen(price)}（相場×${round1(price / this.market)}） | なつき度+${gained} | 残金${yen(p.money)}`);
      return deal;
    };
    const head = `R${this.roundIndex + 1}/${this.children.length} ${child.name}(${child.age}・${child.personality}) 相場${yen(this.market)} | 怒られた: ${scolded ? 'はい' : 'いいえ'}`;

    let winner = null; // 子どもを獲得した人
    let loser = null;  // 母親を怒らせた人
    if (scolded) {
      loser = pay(this.leaderId, this.price, round1(full * config.scoldPenalty));
      if (config.runnerUpWins && this.runnerUp) winner = pay(this.runnerUp.id, this.runnerUp.price, full);
    } else if (this.leaderId) {
      winner = pay(this.leaderId, this.price, full);
    } else {
      this.log(`${head} | 落札: なし`);
    }
    this.result = { childName: child.name, scolded, winner, loser };

    this.phase = 'result';
    const last = this.roundIndex >= this.children.length - 1;
    this.after(config.resultSec, () => (last ? this.finishGame() : this.startRound()));
    this.sync();
  }

  finishGame() {
    const ranking = this.players
      .map((p) => ({ id: p.id, name: p.name, emoji: p.emoji, affection: p.affection, money: p.money, score: round1(config.finalScore({ affection: p.affection, money: p.money })) }))
      .sort((a, b) => b.score - a.score);
    for (const r of ranking) r.rank = ranking.findIndex((x) => x.score === r.score) + 1; // 同点は同順位

    const best = (key) => this.deals.reduce((top, d) => (d[key] > (top ? top[key] : 0) ? d : top), null);
    this.final = { ranking, mostAttached: best('gained'), mostExpensive: best('price') };
    this.phase = 'finished';
    this.log(`最終結果: ${ranking.map((r) => `${r.rank}位 ${r.name} ${r.score}点（なつき${r.affection}/残金${yen(r.money)}）`).join(' / ')}`);
    this.sync();
  }

  describe(p) {
    return `${p.name}[${p.isCpu ? `CPU:${config.cpuTypes[p.cpuType].label}` : '人間'}]`;
  }

  // ---------- 画面に送る情報 ----------
  sync() {
    this.emit('state', this.publicState());
  }

  publicState() {
    const c = this.child;
    return {
      code: this.code,
      phase: this.phase,
      counting: this.counting,
      round: this.roundIndex + 1,
      rounds: this.phase === 'lobby' ? config.rounds : this.children.length,
      remainingMs: Math.max(0, this.endAt - Date.now()),
      price: this.price,
      leaderId: this.leaderId,
      child: c && {
        name: c.name, age: c.age, personality: c.personality, hint: c.hint, color: c.color, hair: c.hair,
        group: c.group, groupLabel: config.ageGroups[c.group].label,
        marketRange: this.marketRange, // 本当の相場は送らない
        mood: this.mood(),
        mother: this.mother(),
        motherLine: this.motherLine(),
        affection: config.showAffection ? this.fullAffection() : null,
      },
      players: this.players.map((p) => ({
        id: p.id, name: p.name, emoji: p.emoji, money: p.money, affection: p.affection, ready: p.ready,
        isCpu: p.isCpu, cpuLabel: p.isCpu ? config.cpuTypes[p.cpuType].label : null,
      })),
      result: this.result,
      final: this.final,
      rules: {
        seats: config.seats, bidSec: config.bidSec, bidSteps: config.bidSteps, startMoney: config.startMoney,
        warnSec: config.extendWithinSec, cooldownSec: config.bidCooldownSec,
      },
    };
  }
}

module.exports = Game;
