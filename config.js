// ============================================================
// ゲームバランス調整ファイル
// ここを書き換えてサーバーを再起動すれば、ルールが変わります。
// （npm run dev で起動していれば、保存するだけで自動で再起動します）
// 金額の単位はすべて「円」、時間の単位はすべて「秒」です。
// ============================================================

module.exports = {
  // ---------- 進行 ----------
  rounds: 6,            // ラウンド数（子どもデータの人数以下にする）
  seats: 4,             // 席数。足りない分はCPUで埋まる
  startDelaySec: 3,     // 「開始」を押してから最初の子が出るまで
  bidSec: 15,           // 競りの制限時間
  extendWithinSec: 3,   // 残りがこの秒数以内のときに入札が入ると延長（タイマーが赤くなるのも同じ秒数）
  extendSec: 3,         // 1回の延長で足される秒数
  maxBidSec: 30,        // 延長込みの上限
  resultSec: 5,         // 結果演出の長さ
  bidCooldownSec: 0.3,  // 同じ人の入札を受け付ける間隔

  // ---------- お金 ----------
  startMoney: 30000,
  bidSteps: [500, 1000, 3000], // 入札ボタンの刻み（小さい順）

  // ---------- 年齢区分と相場 ----------
  ageGroups: {
    preschool:  { label: '未就学', market: 1000 },
    elementary: { label: '小学生', market: 3000 },
    junior:     { label: '中学生', market: 5000 },
    high:       { label: '高校生', market: 10000 },
  },

  // ---------- 性格補正 ----------
  personalities: {
    '素直':       { multiplier: 1.2 },
    'ちゃっかり': { multiplier: 1.0 },
    'クール':     { multiplier: 0.8 },
  },

  // もらえるなつき度を競り中に見せるか（false にすると性格とヒントから読む遊びになる）
  showAffection: true,

  // ---------- 親に怒られるルール ----------
  scoldLine: 2,            // 相場の何倍を超えたら怒られる可能性が出るか
  scoldPenalty: 0.5,       // 怒られたときになつき度に掛かる倍率
  // 怒られる確率（0〜1）。over = 怒られラインを超えた金額。over が 0 以下なら必ず 0 になる
  scoldChance: ({ over, market }) => Math.min(0.9, 0.2 + 0.5 * (over / market)),

  // ---------- スコア計算 ----------
  // 落札でもらえるなつき度
  affection: ({ base, multiplier }) => base * multiplier,
  // 最終スコア
  finalScore: ({ affection, money }) => affection + money / 1000,

  // ---------- 子どもデータ（毎回ランダムに rounds 人選ばれる） ----------
  // group は ageGroups のキー、personality は personalities のキー
  // 目安：base が「相場÷1000」より大きいほど、お金を出す価値が高い
  children: [
    { name: 'ひなた',   age: '4歳', group: 'preschool',  personality: '素直',       base: 4,  color: '#ffb84d', hint: 'ガチャガチャ、いっかいだけ…！' },
    { name: 'こはる',   age: '5歳', group: 'preschool',  personality: 'ちゃっかり', base: 4,  color: '#ff8fab', hint: 'おさつは、まるいおかねよりつよいんだよね？' },
    { name: 'しょうた', age: '小3', group: 'elementary', personality: '素直',       base: 7,  color: '#5cb85c', hint: 'カードのパックを箱で買うのが夢！' },
    { name: 'りん',     age: '小5', group: 'elementary', personality: 'ちゃっかり', base: 8,  color: '#b07cd8', hint: '去年いくらくれたか、ぜんぶメモしてあるよ' },
    { name: 'そら',     age: '小6', group: 'elementary', personality: 'クール',     base: 9,  color: '#4aa3df', hint: '別に…。新しいゲーム機とか、興味ないし（チラッ）' },
    { name: 'めい',     age: '中1', group: 'junior',     personality: '素直',       base: 10, color: '#ff7f7f', hint: '部活のラケット、自分のがほしいんです！' },
    { name: 'はると',   age: '中2', group: 'junior',     personality: 'クール',     base: 13, color: '#4d5d8a', hint: '…ワイヤレスイヤホン。黒いやつ' },
    { name: 'あおい',   age: '中3', group: 'junior',     personality: 'ちゃっかり', base: 11, color: '#2fb5a5', hint: '受験生って、いろいろお金かかるんですよね〜' },
    { name: 'ゆうと',   age: '高1', group: 'high',       personality: '素直',       base: 16, color: '#e2703a', hint: 'ギターを始めたいっす！ バイト代じゃ足りなくて' },
    { name: 'さくら',   age: '高3', group: 'high',       personality: 'ちゃっかり', base: 20, color: '#e05c97', hint: '春から一人暮らしなんです。家電って高いですね…？' },
    { name: 'れん',     age: '高3', group: 'high',       personality: 'クール',     base: 24, color: '#555555', hint: '免許。…取ったら、乗せてもいいけど' },
  ],

  // ---------- プレイヤーのキャラ（参加順に割り当て） ----------
  // line の {price} が入札額に置き換わる
  characters: [
    { emoji: '👴', line: 'ワシは{price}円じゃ！' },
    { emoji: '👵', line: 'アタシは{price}円だよ！' },
    { emoji: '👨', line: 'オレは{price}円だ！' },
    { emoji: '👩', line: '私は{price}円出すわ！' },
  ],

  // ---------- CPU親戚 ----------
  cpuRelatives: [
    { name: 'ゴンゾウ伯父', emoji: '🧔',   type: 'generous', line: 'ガハハ、{price}円だ！' },
    { name: 'ヨシコ叔母',   emoji: '👩‍🦱', type: 'steady',   line: '{price}円が妥当かしらね' },
    { name: 'ケンジ叔父',   emoji: '👨‍🦲', type: 'stingy',   line: 'じゃ、{price}円で…へへ' },
  ],
  disconnectedCpuType: 'steady', // 切断した人の代わりをするタイプ

  cpuTickSec: 0.25, // CPUが入札するか考える間隔

  // limit        : いくらまで付いていくか（相場の何倍か。ラウンドごとに [最小, 最大] からランダム）
  // budgetFactor : 1ラウンドに使ってよい上限 = 財布 ÷ 残りラウンド数 × この値（最終ラウンドは財布の全額まで）
  // startSec     : 子どもが出てから最初に動くまでの秒数
  // activeWithinSec : 残りがこの秒数以内になるまで待つ（大きい値なら待たない）
  // ratePerSec   : 普段の1秒あたりの入札確率
  // lateRatePerSec : 終了間際（残り lateWithinSec 秒以内）の1秒あたりの入札確率
  // stepWeights  : bidSteps それぞれの選びやすさ
  cpuTypes: {
    generous: { label: '太っ腹', limit: [1.5, 2.3],  budgetFactor: 3.5, startSec: 1.5, activeWithinSec: 99, ratePerSec: 0.35, lateWithinSec: 3, lateRatePerSec: 0.7, stepWeights: [1, 3, 3] },
    steady:   { label: '堅実',   limit: [0.8, 1.3],  budgetFactor: 2.5, startSec: 2.5, activeWithinSec: 99, ratePerSec: 0.2,  lateWithinSec: 3, lateRatePerSec: 0.6, stepWeights: [4, 3, 0.5] },
    stingy:   { label: 'ケチ',   limit: [0.6, 1.6],  budgetFactor: 2,   startSec: 0,   activeWithinSec: 3,  ratePerSec: 0,    lateWithinSec: 3, lateRatePerSec: 0.9, stepWeights: [1, 0, 0] },
  },
};
