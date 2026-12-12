// 配信と通信、部屋の管理。ゲームの中身は game.js
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const config = require('./config');
const Game = require('./game');

if (config.children.length < config.rounds) {
  throw new Error(`config.js: 子どもデータ（${config.children.length}人）がラウンド数（${config.rounds}）より少ないです`);
}

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
// 切断に早めに気づけるよう、生存確認の間隔を短くしている
const io = new Server(server, { pingInterval: 8000, pingTimeout: 8000, maxHttpBufferSize: 10000 });

const MAX_ROOMS = 300;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // 部屋の識別用（ログに出る）
const rooms = new Map();

function newCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

// 名前を整える。改行などの制御文字や、表示を崩す見えない文字を取り除き、8文字に切る
function cleanName(name) {
  const text = (typeof name === 'string' ? name : '')
    .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();
  return Array.from(text).slice(0, 8).join('').trim() || '親戚';
}

io.on('connection', (socket) => {
  let game = null;
  let playerId = null;

  // クライアントの入力は信用せず、形をそろえてから処理する
  const on = (event, handler) => socket.on(event, (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    handler(data && typeof data === 'object' ? data : {}, reply);
  });

  // いまの部屋から抜ける。対戦中ならCPUが引き継ぐ
  function leave() {
    if (!game) return;
    const left = game;
    game = null;
    socket.leave(left.code);
    left.removeHuman(playerId);
    if (!left.humans.length) {
      left.destroy();
      rooms.delete(left.code);
    }
  }

  // 空きのある部屋からランダムに選んで入る。なければ新しい部屋を作る
  on('match', (data, reply) => {
    if (game && game.phase !== 'finished') return reply({ ok: false, message: 'すでに部屋に入っています' });
    leave();
    const open = [...rooms.values()].filter((room) => room.canJoin);
    let target = open[Math.floor(Math.random() * open.length)];
    if (!target) {
      if (rooms.size >= MAX_ROOMS) return reply({ ok: false, message: '混み合っています。少し待ってください' });
      const code = newCode();
      target = new Game(code, (event, payload) => io.to(code).emit(event, payload));
      rooms.set(code, target);
    }
    game = target;
    socket.join(game.code);
    playerId = game.addHuman(cleanName(data.name)).id;
    reply({ ok: true, playerId });
  });

  on('ready', (data) => {
    if (game) game.setReady(playerId, data.ready === true);
  });

  on('leave', leave);

  on('bid', (data, reply) => {
    if (game) reply(game.bid(playerId, data.step, data.seenPrice));
  });

  socket.on('disconnect', leave);
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`お年玉オークション起動: http://localhost:${port}`));
