/* 单词塔防表现层：Canvas 渲染 + 出题面板 + 波次控制。引擎见 engine.js（window.WordTD）。 */
(function () {
  'use strict';
  const DATA = __STRATS__;
  const W = window.WordTD;
  const TIER_ORDER = ['primary', 'junior', 'senior', 'cet', 'ielts', 'gre'];
  const TIERS = {};
  TIER_ORDER.forEach(k => { TIERS[k] = DATA.tiers[k].label; });

  let tier = 'junior';
  let world = null;
  let running = false, speedIdx = 0;
  const SPEEDS = [1, 2, 4];
  let gameOver = false;

  const cv = document.getElementById('board');
  const ctx = cv.getContext('2d');
  const $ = id => document.getElementById(id);

  // ---------- 存档 ----------
  function loadBest() {
    try { return JSON.parse(localStorage.getItem('wordtd_best') || '{}'); } catch (e) { return {}; }
  }
  function saveBest(w) {
    try {
      const all = loadBest();
      const cur = all[tier] || { wave: 0, score: 0, combo: 0 };
      all[tier] = {
        wave: Math.max(cur.wave, w.wave),
        score: Math.max(cur.score, w.score),
        combo: Math.max(cur.combo, w.maxCombo)
      };
      localStorage.setItem('wordtd_best', JSON.stringify(all));
    } catch (e) {}
  }

  // ---------- 开局 ----------
  function startGame() {
    const words = DATA.tiers[tier].words;
    world = W.newWorld(Date.now() % 1000000, words);
    buildBg();
    floats.length = 0;
    banner = null;
    fb = null;
    lastQKey = '';
    gameOver = false;
    running = true;
    $('startOverlay').hidden = true;
    $('overOverlay').hidden = true;
    try { localStorage.setItem('wordtd_tier', tier); } catch (e) {}
    renderPanel();
  }

  // ---------- 侧栏面板 ----------
  function renderPanel() {
    if (!world) return;
    $('statWave').textContent = world.wave;
    $('statGold').textContent = world.gold;
    $('statLives').textContent = world.lives;
    $('statCombo').textContent = world.combo;
    $('statCombo').style.color = world.combo >= 5 ? '#ff9d5c' : '';
    $('statScore').textContent = world.score;
    // 炮塔升级按钮
    world.towers.forEach((t, i) => {
      const btn = $('tw' + i);
      const cost = W.upgradeCost(t);
      btn.textContent = `炮塔${i + 1} Lv${t.level}${t.stun > 0 ? ' ·短路' : ''} 升级¥${cost}`;
      btn.disabled = world.gold < cost;
    });
    renderQuestion();
  }

  function renderQuestion() {
    const box = $('quiz');
    // 答题反馈：800ms 内定格旧题并高亮对错
    if (fb) {
      if (Date.now() < fb.until) {
        const key = 'fb:' + fb.q.en + ':' + fb.chosen;
        if (key !== lastQKey) {
          lastQKey = key;
          box.innerHTML = `<div class="qhead"><span class="qword">${fb.q.en}</span>` +
            `<button class="qread" title="朗读">${icon}</button></div>` +
            fb.q.choices.map((c, i) => {
              let cls = 'qopt';
              if (i === fb.q.correctIdx) cls += ' fbgood';
              else if (i === fb.chosen) cls += ' fbbad';
              return `<button class="${cls}" disabled><b>${i + 1}</b> ${c}</button>`;
            }).join('');
          box.querySelector('.qread').onclick = () => speak(fb.q.en);
        }
        return;
      }
      fb = null;
      lastQKey = '__reset';
    }
    const q = world && world.question;
    const key = q ? q.enemyId + ':' + q.en : '';
    if (key === lastQKey) return; // 同一题不重建 DOM（每帧调用）
    lastQKey = key;
    if (!q) {
      box.innerHTML = '<div class="qwait">等待单词怪进入射程…</div>';
      $('qbar').style.width = '0%';
      return;
    }
    box.innerHTML = `<div class="qhead"><span class="qword">${q.en}</span>` +
      `<button class="qread" title="朗读">${icon}</button></div>` +
      q.choices.map((c, i) =>
        `<button class="qopt" data-i="${i}"><b>${i + 1}</b> ${c}</button>`).join('');
    box.querySelectorAll('.qopt').forEach(b => {
      b.onclick = () => doAnswer(+b.dataset.i);
    });
    box.querySelector('.qread').onclick = () => speak(q.en);
    speak(q.en); // 出题即朗读
  }

  // ---------- 朗读（Web Speech API，浏览器内置零外链） ----------
  const icon = '🔊';
  let voiceEn = null;
  function pickVoice() {
    try {
      const vs = speechSynthesis.getVoices();
      voiceEn = vs.find(v => /^en(-|_)US/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
    } catch (e) {}
  }
  try {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  } catch (e) {}

  function speak(text) {
    try {
      if (!window.speechSynthesis) return;
      speechSynthesis.cancel(); // 打断上一读
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 0.95;
      if (voiceEn) u.voice = voiceEn;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  let lastQKey = '';

  let fb = null; // 答题瞬时反馈 { q, chosen, correct, until }
  function doAnswer(i) {
    if (!world || !world.question || gameOver || !running) return;
    const q = world.question;
    const en = world.enemies.find(e => e.id === q.enemyId);
    const pos = en ? W.enemyPos(world, en) : [W.W / 2, W.H / 2];
    const r = W.answer(world, i);
    if (r.ok && r.correct) {
      if (r.killed) pushFloat(pos[0], pos[1] - 24, `+${r.gold} 金币`, '#ffd76a');
      if (world.combo >= 3) pushFloat(pos[0], pos[1] - 42, `连击 ×${world.combo}`, '#ff9d5c');
      flash('qgood', r.killed ? `击杀 +${r.gold}金币 · 连击${world.combo}` : `命中 · 连击${world.combo}`);
    } else if (r.ok) {
      pushFloat(pos[0], pos[1] - 24, '答错', '#e05545');
      flash('qbad', `答错 · 正确答案：${q.choices[q.correctIdx]}`);
    }
    fb = { q, chosen: i, correct: r.correct, until: Date.now() + 800 };
    renderPanel();
  }

  let flashTimer = null;
  function flash(cls, text) {
    const el = $('flash');
    el.textContent = text;
    el.className = 'show ' + cls;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { el.className = ''; }, 1400);
  }

  // ---------- 渲染 ----------
  const EN_COLORS = ['#e05545', '#e0b83a', '#4aa055', '#5b8ee0', '#a05de0'];

  // 静态背景（离屏一次绘制：渐变星空 + 路面）
  let bgCanvas = null;
  function buildBg() {
    bgCanvas = document.createElement('canvas');
    bgCanvas.width = W.W; bgCanvas.height = W.H;
    const c = bgCanvas.getContext('2d');
    const g = c.createLinearGradient(0, 0, 0, W.H);
    g.addColorStop(0, '#161b26'); g.addColorStop(1, '#10131a');
    c.fillStyle = g; c.fillRect(0, 0, W.W, W.H);
    // 星点装饰（固定伪随机）
    for (let i = 0; i < 90; i++) {
      const x = (Math.sin(i * 127.1) * 0.5 + 0.5) * W.W;
      const y = (Math.sin(i * 311.7) * 0.5 + 0.5) * W.H;
      c.fillStyle = `rgba(150,170,210,${0.05 + (i % 5) * 0.02})`;
      c.fillRect(x, y, 2, 2);
    }
    // 路面
    c.strokeStyle = '#2c313c'; c.lineWidth = 30;
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(world.path.pts[0][0], world.path.pts[0][1]);
    for (const p of world.path.pts.slice(1)) c.lineTo(p[0], p[1]);
    c.stroke();
    c.strokeStyle = '#3a4354'; c.lineWidth = 24;
    c.stroke();
  }

  const floats = [];
  let banner = null;
  function pushFloat(x, y, text, color) { floats.push({ x, y, text, color, life: 60 }); }

  function draw() {
    ctx.clearRect(0, 0, W.W, W.H);
    if (!world) return;
    if (bgCanvas) ctx.drawImage(bgCanvas, 0, 0);

    // 路径流向（动画虚线指示行进方向）
    ctx.save();
    ctx.setLineDash([10, 14]);
    ctx.lineDashOffset = -(world.tick * 0.6) % 24;
    ctx.strokeStyle = 'rgba(91,142,224,0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(world.path.pts[0][0], world.path.pts[0][1]);
    for (const p of world.path.pts.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.stroke();
    ctx.restore();

    // 出怪传送门（脉动环）
    const sp = world.path.pts[0];
    const pulse = 10 + Math.sin(world.tick * 0.1) * 3;
    ctx.strokeStyle = 'rgba(160,93,224,0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(Math.max(sp[0], 4), sp[1], pulse + 8, 0, Math.PI * 2);
    ctx.stroke();

    // 基地城堡（颜色随生命变化 + 城垛）
    const end = world.path.pts[world.path.pts.length - 1];
    const hpRatio = world.lives / W.START_LIVES;
    ctx.fillStyle = hpRatio > 0.5 ? '#4aa055' : hpRatio > 0.25 ? '#e0b83a' : '#e05545';
    ctx.fillRect(end[0] - 13, end[1] - 16, 24, 30);
    for (let k = 0; k < 3; k++) ctx.fillRect(end[0] - 13 + k * 9, end[1] - 22, 6, 6);
    ctx.fillStyle = '#0d1117';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('base', end[0] - 1, end[1] + 2);

    // 炮塔：射程圈 + 底座 + 炮管瞄准 + 炮口火光 + 等级刻度 + 短路烟
    world.towers.forEach(t => {
      let tgt = null;
      for (const e of world.enemies) {
        if (!e.alive) continue;
        const [x, y] = W.enemyPos(world, e);
        if (Math.hypot(t.x - x, t.y - y) <= W.towerRange(t) && (!tgt || e.dist > tgt.dist)) tgt = e;
      }
      ctx.fillStyle = t.stun > 0 ? 'rgba(224,85,69,0.06)' : 'rgba(91,142,224,0.08)';
      ctx.beginPath(); ctx.arc(t.x, t.y, W.towerRange(t), 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#39445c';
      ctx.beginPath(); ctx.arc(t.x, t.y, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = t.stun > 0 ? '#8a5a50' : '#5b8ee0';
      ctx.beginPath(); ctx.arc(t.x, t.y, 10, 0, Math.PI * 2); ctx.fill();
      if (tgt) {
        const [x, y] = W.enemyPos(world, tgt);
        const ang = Math.atan2(y - t.y, x - t.x);
        ctx.strokeStyle = '#c7d4ea';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(t.x + Math.cos(ang) * 16, t.y + Math.sin(ang) * 16);
        ctx.stroke();
        if (t.cd > W.TOWER_CD - 8) { // 刚开火的炮口闪光
          ctx.fillStyle = 'rgba(255,220,120,0.9)';
          ctx.beginPath();
          ctx.arc(t.x + Math.cos(ang) * 19, t.y + Math.sin(ang) * 19, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.fillStyle = '#ffd76a'; // 等级刻度
      for (let k = 0; k < t.level; k++) ctx.fillRect(t.x - 4 * t.level + k * 8, t.y + 17, 5, 3);
      if (t.stun > 0) { // 短路烟
        ctx.fillStyle = `rgba(200,200,210,${0.25 + 0.2 * Math.sin(world.tick * 0.3)})`;
        ctx.beginPath(); ctx.arc(t.x + 9, t.y - 11, 5, 0, Math.PI * 2); ctx.fill();
      }
    });

    // 特效：弹道线 / 齐射金环 / 击毁灰烬+冲击环 / 漏怪红闪
    for (const f of world.fx) {
      if (f.t === 'shot') {
        ctx.strokeStyle = `rgba(120,180,255,${f.life / 8})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x2, f.y2); ctx.stroke();
      } else if (f.t === 'burst') {
        ctx.strokeStyle = `rgba(255,220,120,${f.life / 20})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(f.x, f.y, (20 - f.life) * 1.6, 0, Math.PI * 2); ctx.stroke();
      } else if (f.t === 'kill') {
        ctx.strokeStyle = `rgba(255,255,255,${f.life / 40 * 0.5})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(f.x, f.y, (40 - f.life) * 0.9, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = `rgba(160,160,170,${f.life / 40 * 0.7})`;
        for (let k = 0; k < 6; k++) {
          const a = k * 1.047 + f.life * 0.02;
          ctx.beginPath();
          ctx.arc(f.x + Math.cos(a) * (40 - f.life) * 0.8, f.y + Math.sin(a) * (40 - f.life) * 0.8, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (f.t === 'leak') {
        ctx.fillStyle = `rgba(224,85,69,${f.life / 30 * 0.5})`;
        ctx.fillRect(f.x - 24, f.y - 24, 48, 48);
      }
    }

    // 敌人：渐变身体 + 朝向眼睛 + 受击闪白 + 血条 + 单词底衬
    const q = world.question;
    for (const e of world.enemies) {
      if (!e.alive) continue;
      const [x, y] = W.enemyPos(world, e);
      const [nx, ny] = W.enemyPos(world, { dist: e.dist + 4 });
      const ang = Math.atan2(ny - y, nx - x);
      const col = EN_COLORS[e.id % EN_COLORS.length];
      if (q && q.enemyId === e.id) {
        ctx.strokeStyle = '#ffd76a';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; // 高光
      ctx.beginPath(); ctx.arc(x - 3, y - 3, 5, 0, Math.PI * 2); ctx.fill();
      if (e.flash > 0) { // 受击闪白
        ctx.fillStyle = `rgba(255,255,255,${e.flash / 10})`;
        ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
      }
      // 眼睛（朝移动方向）
      const perp = ang + Math.PI / 2;
      ctx.fillStyle = '#0d1117';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(x + Math.cos(ang) * 4 + Math.cos(perp) * 4 * s,
                y + Math.sin(ang) * 4 + Math.sin(perp) * 4 * s, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      // 血条
      ctx.fillStyle = '#0d1117';
      ctx.fillRect(x - 14, y - 20, 28, 4);
      ctx.fillStyle = e.hp / e.maxHp > 0.35 ? '#4aa055' : '#e05545';
      ctx.fillRect(x - 14, y - 20, 28 * Math.max(0, e.hp) / e.maxHp, 4);
      // 单词底衬（奇偶错位两行，聚堆时不互相遮字）
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      const tw = ctx.measureText(e.en).width;
      const yb = y + (e.id % 2 ? 15 : 30);
      ctx.fillStyle = 'rgba(13,17,23,0.75)';
      ctx.fillRect(x - tw / 2 - 3, yb, tw + 6, 14);
      ctx.fillStyle = '#e8ecf4';
      ctx.fillText(e.en, x, yb + 11);
    }

    // 飘字（金币/连击/答错/漏怪）
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i];
      f.life--; f.y -= 0.6;
      if (f.life <= 0) { floats.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, f.life / 30);
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#0d1117';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.globalAlpha = 1;
    }

    // 波次横幅
    if (banner) {
      banner.life--;
      if (banner.life <= 0) banner = null;
      else {
        ctx.globalAlpha = Math.min(1, banner.life / 40);
        ctx.font = 'bold 28px sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#0d1117';
        ctx.strokeText(banner.text, W.W / 2, 60);
        ctx.fillStyle = '#ffd76a';
        ctx.fillText(banner.text, W.W / 2, 60);
        ctx.globalAlpha = 1;
      }
    }

    // 暂停遮罩
    if (!running && !gameOver) {
      ctx.fillStyle = 'rgba(13,17,23,0.55)';
      ctx.fillRect(0, 0, W.W, W.H);
      ctx.font = 'bold 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e8ecf4';
      ctx.fillText('已暂停', W.W / 2, W.H / 2);
    }
  }

  // ---------- 主循环 ----------
  function loop() {
    if (running && world && !gameOver) {
      const prevLives = world.lives;
      for (let s = 0; s < SPEEDS[speedIdx]; s++) {
        const r = W.stepWorld(world);
        if (r === 'wave_clear') banner = { text: `第 ${world.wave} 波来袭！`, life: 110 };
        if (r === 'gameover') {
          gameOver = true;
          running = false;
          saveBest(world);
          showOver();
          break;
        }
      }
      if (world.lives < prevLives) {
        const end = world.path.pts[world.path.pts.length - 1];
        pushFloat(end[0] - 20, end[1] - 30, '-1 生命', '#e05545');
      }
      renderPanel();
      // 答题倒计时条（余量变色：绿 → 黄 → 红）
      if (world.question) {
        const left = world.question.deadline - world.tick;
        const pct = Math.max(0, left / W.QUIT_TIME * 100);
        const bar = $('qbar');
        bar.style.width = pct + '%';
        bar.style.background = pct > 50 ? '#4aa055' : pct > 25 ? '#e0b83a' : '#e05545';
      }
    }
    draw();
    requestAnimationFrame(loop);
  }

  function showOver() {
    const best = loadBest()[tier] || {};
    $('overInfo').innerHTML =
      `抵达波次 <b>${world.wave}</b> · 击杀 <b>${world.kills}</b> · 最高连击 <b>${world.maxCombo}</b> · 得分 <b>${world.score}</b><br>` +
      `本档历史最佳：波次 ${best.wave || 0} · 得分 ${best.score || 0} · 连击 ${best.combo || 0}`;
    $('overOverlay').hidden = false;
  }

  // ---------- 交互绑定 ----------
  $('tierIn').innerHTML = TIER_ORDER.map(k =>
    `<option value="${k}"${k === tier ? ' selected' : ''}>${TIERS[k]}</option>`).join('');
  $('tierIn').onchange = () => { tier = $('tierIn').value; };
  $('btnStart').onclick = startGame;
  $('btnRestart').onclick = startGame;
  $('btn-speed').onclick = () => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    $('btn-speed').textContent = `速度 ×${SPEEDS[speedIdx]}`;
  };
  $('btn-pause').onclick = () => {
    running = !running;
    $('btn-pause').textContent = running ? '暂停' : '继续';
  };
  [0, 1, 2].forEach(i => { $('tw' + i).onclick = () => { W.upgrade(world, i); renderPanel(); }; });

  // 键盘 1-4 答题
  document.addEventListener('keydown', ev => {
    const i = ['1', '2', '3', '4'].indexOf(ev.key);
    if (i >= 0 && world && world.question && running && !gameOver) doAnswer(i);
  });

  // 初始面板
  try {
    const saved = localStorage.getItem('wordtd_tier');
    if (saved && TIERS[saved]) { tier = saved; $('tierIn').value = saved; }
  } catch (e) {}

  // 测试钩子
  window.__game = {
    state: () => ({
      wave: world ? world.wave : 0, tick: world ? world.tick : 0,
      gold: world ? world.gold : 0, lives: world ? world.lives : 0,
      combo: world ? world.combo : 0, maxCombo: world ? world.maxCombo : 0,
      kills: world ? world.kills : 0, score: world ? world.score : 0,
      enemies: world ? world.enemies.length : 0,
      question: world && world.question ? {
        en: world.question.en, choices: world.question.choices,
        correctIdx: world.question.correctIdx
      } : null,
      towers: world ? world.towers.map(t => ({ level: t.level, stun: t.stun })) : [],
      running, gameOver, tier
    }),
    start: (t) => { if (t && TIERS[t]) tier = t; $('tierIn').value = tier; startGame(); return true; },
    step: (n) => { for (let i = 0; i < (n || 1); i++) { if (W.stepWorld(world) === 'gameover') { gameOver = true; running = false; saveBest(world); showOver(); break; } } renderPanel(); },
    answer: (i) => doAnswer(i),
    upgrade: (i) => W.upgrade(world, i),
    drainLives: () => { world.lives = 1; world.enemies.forEach(e => { e.dist = world.path.total - 20; e.speed = 3; }); },
    killAll: () => { world.enemies.forEach(e => { e.alive = false; }); }
  };

  loop();
})();