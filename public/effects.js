// 演出だけを担当する（粒子・カットイン・揺れ・フラッシュ）。ゲームの判定には関わらない
const FX = (() => {
  const canvas = document.getElementById('fx');
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const rand = (a, b) => a + Math.random() * (b - a);
  const MAX = 350;
  let parts = [];
  let running = false;
  let last = 0;

  // 毎コマ、全体を消してから拡大率を設定し直す。
  // 拡大率の設定はブラウザの都合で途中で失われることがあり、頼りきると消し残しが出る
  function clear() {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(innerWidth * ratio);
    const height = Math.round(innerHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function add(list) {
    if (calm.matches || document.hidden) return;
    parts = parts.concat(list).slice(-MAX);
    if (!running) {
      running = true;
      last = performance.now();
      requestAnimationFrame(frame);
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clear();
    parts = parts.filter((p) => (p.age += dt) < p.life);
    for (const p of parts) {
      if (p.age < 0) continue; // 時間差で出す粒
      let { x, y } = p;
      if (p.to) { // 目的地まで弧を描いて飛ぶ
        const t = p.age / p.life;
        x = p.x + (p.to.x - p.x) * t;
        y = p.y + (p.to.y - p.y) * t - Math.sin(t * Math.PI) * p.arc;
      } else {
        p.vy += (p.g || 0) * dt;
        p.x += (p.vx + Math.sin(p.age * 3 + p.spin) * (p.sway || 0)) * dt;
        p.y += p.vy * dt;
      }
      ctx.save();
      ctx.globalAlpha = p.to ? 1 : Math.min(1, (p.life - p.age) * 2.5);
      ctx.translate(x, y);
      draw[p.kind](p);
      ctx.restore();
    }
    if (parts.length) return requestAnimationFrame(frame);
    running = false;
  }

  const draw = {
    coin(p) {
      ctx.scale(Math.cos(p.age * 9 + p.spin) || 0.1, 1);
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, 7);
      ctx.fillStyle = '#f4c430';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#b07a10';
      ctx.stroke();
    },
    paper(p) {
      ctx.rotate(p.age * 3 + p.spin);
      ctx.scale(1, Math.cos(p.age * 6 + p.spin));
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
    },
    star(p) {
      ctx.rotate(p.age * 2 + p.spin);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 ? p.size * 0.3 : p.size;
        ctx.lineTo(Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r);
      }
      ctx.fill();
    },
    text(p) {
      ctx.font = `bold ${p.size}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, 0, 0);
    },
  };

  const many = (n, make) => Array.from({ length: n }, (_, i) => ({ age: 0, spin: rand(0, 6), ...make(i) }));
  const center = (node) => {
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const PAPER = ['#d8343b', '#f4c430', '#ffffff', '#f29bb0', '#3f9b5f'];

  function replay(node, className) {
    node.classList.remove(className);
    void node.offsetWidth;
    node.classList.add(className);
  }

  return {
    // 入札：小銭が入札者から金額へ飛ぶ
    coins(from, to, n) {
      const a = center(from);
      const b = center(to);
      add(many(n, (i) => ({ kind: 'coin', ...a, to: { x: b.x + rand(-50, 50), y: b.y + rand(-8, 8) }, arc: rand(30, 90), size: rand(6, 9), life: 0.45, age: -i * 0.04 })));
    },
    sparkle(node, n = 14) {
      const c = center(node);
      add(many(n, () => ({ kind: 'star', x: c.x + rand(-70, 70), y: c.y + rand(-70, 50), vx: 0, vy: rand(-50, -15), size: rand(5, 13), color: '#ffd447', life: rand(0.5, 1) })));
    },
    // ハートや💢など、文字の粒が湧き上がる
    rise(node, text, color, n = 16) {
      const c = center(node);
      add(many(n, (i) => ({ kind: 'text', text, color, x: c.x + rand(-80, 80), y: c.y + rand(-20, 70), vx: 0, vy: rand(-170, -80), sway: 30, size: rand(18, 36), life: rand(1, 1.8), age: -i * 0.05 })));
    },
    confetti(n = 120) {
      add(many(n, () => ({ kind: 'paper', x: rand(0, innerWidth), y: rand(-160, -10), vx: rand(-20, 20), vy: rand(90, 220), sway: 50, size: rand(7, 13), color: PAPER[Math.floor(rand(0, PAPER.length))], life: rand(3, 5) })));
    },
    // 画面を横切る帯のカットイン
    banner(text, sub, className = '') {
      const b = document.getElementById('banner');
      b.className = className;
      b.firstElementChild.textContent = text;
      b.lastElementChild.textContent = sub;
      replay(b, 'show');
    },
    flash(color) {
      const f = document.getElementById('flash');
      f.style.background = color;
      replay(f, 'show');
    },
    shake: () => replay(document.getElementById('game'), 'quake'),
    replay,
  };
})();
