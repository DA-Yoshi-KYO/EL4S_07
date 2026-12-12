// 1部屋ぶんのゲーム進行。タイマー・入札受付・勝敗判定はすべてここで行う
const config = require('./config');
const cpu = require('./cpu');

const round1 = (n) => Math.round(n * 10) / 10;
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
    this.phase = 'lobby'; // lobby → ready → bidding ⇄ result → finished
    this.players = [];
    this.hostId = null;
    this.nextId = 1;
    this.timer = null;
    this.cpuTimer = null;
    this.resetGame();
  }

  resetGame() {
    this.children = [];
    this.roundIndex = -1;
    this.price = 0;
    this.leaderId = null;
    this.startAt = 0;
    this.endAt = 0;
    this.result = null;
    this.history = [];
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

  get market() {
    return config.ageGroups[this.child.group].market;
  }

  player(id) {
    return this.players.find((p) => p.id === id);
  }

  // ---------- 入退室 ----------
  addPlayer(data) {
    let name = data.name;
    for (let n = 2; this.players.some((p) => p.name === name); n++) name = `${data.name}${n}`;
    const player = { id: this.nextId++, isCpu: false, cpuType: null, money: config.startMoney, affection: 0, lastBidAt: 0, limit: 0, ...data, name };
    this.players.push(player);
    return player;
  }

  addHuman(name) {
    const used = this.players.map((p) => p.emoji);
    const character = config.characters.find((c) => !used.includes(c.emoji)) || config.characters[0];
    const player = this.addPlayer({ name, emoji: character.emoji, line: character.line });
    if (!this.hostId) this.hostId = player.id;
    this.sync();
    return player;
  }

  removeHuman(id) {
    const player = this.player(id);
    if (!player) return;
    if (this.phase === 'lobby' || this.phase === 'finished') {
      this.players = this.players.filter((p) => p !== player);
    } else {
      // 対戦中はCPUが引き継ぐ
      player.isCpu = true;
      player.cpuType = config.disconnectedCpuType;
      if (this.phase === 'bidding') this.planCpu(player);
      this.log(`${player.name} が切断 → CPU（${config.cpuTypes[player.cpuType].label}）に交代`);
      this.emit('notice', `${player.name}さんが席を外したので、CPUが代わりに参加します`);
    }
    if (this.hostId === id) this.hostId = this.humans.length ? this.humans[0].id : null;
    this.sync();
  }

  destroy() {
    clearTimeout(this.timer);
    clearInterval(this.cpuTimer);
  }

  // ---------- 進行 ----------
  after(sec, fn) {
    clearTimeout(this.timer);
    this.endAt = Date.now() + sec * 1000;
    this.timer = setTimeout(fn, sec * 1000);
  }

  start() {
    if (this.phase !== 'lobby') return;
    this.resetGame();
    for (const p of this.players) Object.assign(p, { money: config.startMoney, affection: 0, lastBidAt: 0 });

    let relatives = [];
    while (this.players.length < config.seats) {
      if (!relatives.length) relatives = shuffle(config.cpuRelatives);
      const r = relatives.pop();
      this.addPlayer({ name: r.name, emoji: r.emoji, line: r.line, isCpu: true, cpuType: r.type });
    }
    this.children = shuffle(config.children).slice(0, config.rounds);
    this.log(`ゲーム開始: ${this.players.map((p) => this.describe(p)).join(' / ')}`);
    this.phase = 'ready';
    this.after(config.startDelaySec, () => this.startRound());
    this.sync();
  }

  backToLobby() {
    if (this.phase !== 'finished') return;
    this.players = this.humans;
    this.resetGame();
    this.phase = 'lobby';
    this.sync();
  }

  startRound() {
    this.roundIndex++;
    this.phase = 'bidding';
    this.price = 0;
    this.leaderId = null;
    this.result = null;
    this.startAt = Date.now();
    for (const p of this.players) if (p.isCpu) this.planCpu(p);
    this.after(config.bidSec, () => this.finishRound());
    clearInterval(this.cpuTimer);
    this.cpuTimer = setInterval(() => this.tickCpu(), config.cpuTickSec * 1000);
    this.sync();
  }

  planCpu(player) {
    player.limit = cpu.planLimit(player, this.market, this.children.length - this.roundIndex);
  }

  tickCpu() {
    for (const player of shuffle(this.players.filter((p) => p.isCpu && p.id !== this.leaderId))) {
      const now = Date.now();
      const step = cpu.decideStep({
        player,
        limit: player.limit,
        price: this.price,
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
    if (this.phase !== 'bidding' || now >= this.endAt) return { ok: false, reason: 'closed' };
    if (this.leaderId === playerId) return { ok: false, reason: 'leading' };
    if (now - player.lastBidAt < config.bidCooldownSec * 1000) return { ok: false, reason: 'cooldown' };
    player.lastBidAt = now;
    if (seenPrice !== this.price) return { ok: false, reason: 'outbid' };
    const price = this.price + step;
    if (price > player.money) return { ok: false, reason: 'money' };

    this.price = price;
    this.leaderId = playerId;

    let extended = false;
    if (this.endAt - now <= config.extendWithinSec * 1000) {
      const newEnd = Math.min(this.endAt + config.extendSec * 1000, this.startAt + config.maxBidSec * 1000);
      if (newEnd > this.endAt) {
        extended = true;
        this.after((newEnd - now) / 1000, () => this.finishRound());
      }
    }
    this.emit('bid', { playerId, price, extended, line: player.line.replace('{price}', price.toLocaleString('ja-JP')) });
    this.sync();
    return { ok: true };
  }

  scoldChance(price) {
    const over = price - this.market * config.scoldLine;
    if (over <= 0) return 0;
    return Math.min(1, Math.max(0, config.scoldChance({ over, price, market: this.market })));
  }

  fullAffection() {
    const { base, personality } = this.child;
    return round1(config.affection({ base, multiplier: config.personalities[personality].multiplier }));
  }

  finishRound() {
    clearInterval(this.cpuTimer);
    const child = this.child;
    const winner = this.player(this.leaderId) || null;
    const chance = this.scoldChance(this.price);
    const scolded = !!winner && Math.random() < chance;
    const gained = winner ? round1(this.fullAffection() * (scolded ? config.scoldPenalty : 1)) : 0;
    if (winner) {
      winner.money -= this.price;
      winner.affection = round1(winner.affection + gained);
    }
    this.result = { childName: child.name, winnerId: this.leaderId, winnerName: winner && winner.name, price: this.price, scolded, gained };
    this.history.push(this.result);

    const head = `R${this.roundIndex + 1}/${this.children.length} ${child.name}(${child.age}・${child.personality}) 相場${yen(this.market)}`;
    this.log(winner
      ? `${head} | 落札: ${this.describe(winner)} | ${yen(this.price)}（相場×${round1(this.price / this.market)}） | 怒られた: ${scolded ? 'はい' : 'いいえ'}（確率${Math.round(chance * 100)}%） | なつき度+${gained} | 残金${yen(winner.money)}`
      : `${head} | 落札: なし`);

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

    const sold = this.history.filter((h) => h.winnerId);
    const best = (key) => sold.reduce((top, h) => (!top || h[key] > top[key] ? h : top), null);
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
      hostId: this.hostId,
      round: this.roundIndex + 1,
      rounds: this.phase === 'lobby' ? config.rounds : this.children.length,
      remainingMs: Math.max(0, this.endAt - Date.now()),
      price: this.price,
      leaderId: this.leaderId,
      scoldChance: c ? this.scoldChance(this.price) : 0,
      child: c && {
        name: c.name, age: c.age, personality: c.personality, hint: c.hint, color: c.color,
        group: config.ageGroups[c.group].label,
        market: this.market,
        affection: config.showAffection ? this.fullAffection() : null,
      },
      players: this.players.map((p) => ({
        id: p.id, name: p.name, emoji: p.emoji, money: p.money, affection: p.affection,
        isCpu: p.isCpu, cpuLabel: p.isCpu ? config.cpuTypes[p.cpuType].label : null,
      })),
      result: this.result,
      final: this.final,
      rules: {
        seats: config.seats, bidSec: config.bidSec, bidSteps: config.bidSteps, startMoney: config.startMoney,
        warnSec: config.extendWithinSec, scoldLine: config.scoldLine, cooldownSec: config.bidCooldownSec,
      },
    };
  }
}

module.exports = Game;
