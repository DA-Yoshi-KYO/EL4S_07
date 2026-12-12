// CPU親戚の思考。数値はすべて config.js の cpuTypes にある
const config = require('./config');

// ラウンド開始時に「今回はいくらまで付いていくか」を決める
// CPUも本当の相場は知らないので、公開されている範囲から予想する
function planLimit(player, [low, high], roundsLeft) {
  const type = config.cpuTypes[player.cpuType];
  const guess = low + Math.random() * (high - low);
  const [min, max] = type.limit;
  const appetite = guess * (min + Math.random() * (max - min));
  const budget = roundsLeft <= 1 ? player.money : (player.money / roundsLeft) * type.budgetFactor;
  return { appetite, budget: Math.min(budget, player.money) };
}

// いま入札するなら上乗せ額、しないなら 0 を返す
function decideStep({ player, price, mother, elapsedSec, remainingSec }) {
  const type = config.cpuTypes[player.cpuType];
  if (elapsedSec < type.startSec || remainingSec > type.activeWithinSec) return 0;

  const rate = mother === 'shadow' ? type.shadowRatePerSec : mother === 'glare' ? type.glareRatePerSec : remainingSec <= type.lateWithinSec ? type.lateRatePerSec : type.ratePerSec;
  if (Math.random() >= 1 - Math.pow(1 - rate, config.cpuTickSec)) return 0;

  if (mother !== 'smile') return price + config.bidSteps[0] <= player.plan.budget ? config.bidSteps[0] : 0;

  const limit = Math.min(player.plan.appetite, player.plan.budget);
  const options = config.bidSteps
    .map((step, i) => ({ step, weight: type.stepWeights[i] || 0 }))
    .filter((o) => o.weight > 0 && price + o.step <= limit);
  let r = Math.random() * options.reduce((sum, o) => sum + o.weight, 0);
  for (const o of options) {
    r -= o.weight;
    if (r < 0) return o.step;
  }
  return 0;
}

module.exports = { planLimit, decideStep };
