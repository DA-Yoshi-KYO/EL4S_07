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
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // 数字の1・0と紛らわしい I・O は使わない
const rooms = new Map();

function newCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

const cleanName = (name) => Array.from(String(name ?? '').trim()).slice(0, 8).join('') || '親戚';

io.on('connection', (socket) => {
  let game = null;
  let playerId = null;

  // クライアントの入力は信用せず、形をそろえてから処理する
  const on = (event, handler) => socket.on(event, (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    handler(data && typeof data === 'object' ? data : {}, reply);
  });

  function enter(target, name, reply) {
    game = target;
    socket.join(game.code);
    playerId = game.addHuman(cleanName(name)).id;
    reply({ ok: true, code: game.code, playerId });
  }

  on('create', (data, reply) => {
    if (game) return reply({ ok: false, message: 'すでに部屋に入っています' });
    if (rooms.size >= MAX_ROOMS) return reply({ ok: false, message: '部屋がいっぱいです。少し待ってください' });
    const code = newCode();
    const created = new Game(code, (event, payload) => io.to(code).emit(event, payload));
    rooms.set(code, created);
    enter(created, data.name, reply);
  });

  on('join', (data, reply) => {
    if (game) return reply({ ok: false, message: 'すでに部屋に入っています' });
    const target = rooms.get(String(data.code ?? '').trim().toUpperCase());
    if (!target) return reply({ ok: false, message: 'その部屋は見つかりません' });
    if (target.phase !== 'lobby') return reply({ ok: false, message: 'その部屋はゲーム中です' });
    if (target.players.length >= config.seats) return reply({ ok: false, message: 'その部屋は満員です' });
    enter(target, data.name, reply);
  });

  on('start', () => {
    if (game && game.hostId === playerId) game.start();
  });

  on('again', () => {
    if (game && game.hostId === playerId) game.backToLobby();
  });

  on('bid', (data, reply) => {
    if (game) reply(game.bid(playerId, data.step, data.seenPrice));
  });

  socket.on('disconnect', () => {
    if (!game) return;
    game.removeHuman(playerId);
    if (!game.humans.length) {
      game.destroy();
      rooms.delete(game.code);
    }
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`お年玉オークション起動: http://localhost:${port}`));
