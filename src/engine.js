/* 单词塔防引擎：纯逻辑层。浏览器挂 window.WordTD，Node 走 module.exports。
 * 机制：单词怪沿蛇形路径进攻基地；炮塔射程内出题（英文词→四选一中文释义），
 * 答对 = 炮塔齐射（连击加成），答错/超时 = 连击清零 + 炮塔短路。
 * 波次无尽递增；金币升级炮塔；漏怪扣生命。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WordTD = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const CELL = 24, COLS = 33, ROWS = 21;
  const W = COLS * CELL, H = ROWS * CELL;
  const QUIT_TIME = 480;        // 答题限时：8 秒（480 拍）
  const TOWER_CD = 90;          // 炮塔自动开火间隔
  const STUN_TICKS = 90;        // 答错炮塔短路
  const WAVE_GAP = 90;          // 波次间歇
  const START_GOLD = 40, START_LIVES = 10;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 蛇形路径（像素折线）：左上入场，S 形扫过 5 行，右下基地
  function genPath() {
    const ys = [3, 7, 11, 15, 19].map(r => r * CELL + CELL / 2);
    const xL = CELL / 2, xR = W - CELL / 2 - CELL;
    const pts = [[-20, ys[0]], [xR, ys[0]], [xR, ys[1]], [xL, ys[1]], [xL, ys[2]],
      [xR, ys[2]], [xR, ys[3]], [xL, ys[3]], [xL, ys[4]], [W - 26, ys[4]]];
    const segs = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      segs.push({ a: pts[i - 1], b: pts[i], len, from: total });
      total += len;
    }
    return { pts, segs, total };
  }

  // 折线上取点：dist（像素）→ [x, y]
  function pointAt(path, dist) {
    if (dist <= 0) return path.segs[0].a.slice();
    for (const s of path.segs) {
      if (dist <= s.from + s.len) {
        const k = (dist - s.from) / s.len;
        return [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k];
      }
    }
    return path.segs[path.segs.length - 1].b.slice();
  }

  // 炮塔：3 座，各覆盖相邻两条路径带
  function genTowers() {
    const mk = (x, y, range) => ({ x, y, range, level: 1, cd: 0, stun: 0, shots: 0 });
    const mid = (r1, r2) => ((r1 + r2) / 2) * CELL + CELL / 2;
    return [
      mk(W * 0.25, mid(3, 7), 150),
      mk(W * 0.55, mid(11, 15), 150),
      mk(W * 0.80, mid(15, 19), 150)
    ];
  }

  function towerDamage(t) { return Math.round(6 * (1 + 0.4 * (t.level - 1))); }
  function towerRange(t) { return t.range + 12 * (t.level - 1); }
  function upgradeCost(t) { return 30 + 20 * t.level; }

  function newWorld(seed, words) {
    const rng = mulberry32(seed);
    const path = genPath();
    const world = {
      rng, seed, tick: 0,
      path, towers: genTowers(),
      enemies: [], fx: [],
      wave: 1, spawned: 0, toSpawn: 0, spawnTimer: 0, waveGap: 0,
      gold: START_GOLD, lives: START_LIVES,
      combo: 0, maxCombo: 0, kills: 0, score: 0, correct: 0, wrong: 0,
      question: null, questionCd: 0,
      over: false, words
    };
    startWave(world);
    return world;
  }

  function waveCount(n) { return 4 + n; }
  function enemyHp(n) { return 30 + 12 * (n - 1); }
  function enemySpeed(n) { return Math.min(1.1, 0.5 + 0.012 * (n - 1)); }

  function startWave(world) {
    world.toSpawn = waveCount(world.wave);
    world.spawned = 0;
    world.spawnTimer = 0;
  }

  function spawnEnemy(world) {
    const n = world.wave;
    const word = world.words[Math.floor(world.rng() * world.words.length)];
    world.enemies.push({
      id: world.enemies.length,
      en: word[0], zh: word[1],
      dist: 0, hp: enemyHp(n), maxHp: enemyHp(n),
      speed: enemySpeed(n), alive: true, flash: 0
    });
    world.spawned++;
  }

  // 敌人是否在任何炮塔射程内
  function inRange(world, e) {
    const [x, y] = pointAt(world.path, e.dist);
    for (const t of world.towers) {
      if (Math.hypot(t.x - x, t.y - y) <= towerRange(t)) return true;
    }
    return false;
  }

  function enemyPos(world, e) { return pointAt(world.path, e.dist); }

  // 出题：射程内最靠前的敌人（dist 最大）
  function makeQuestion(world) {
    const cands = world.enemies.filter(e => e.alive && inRange(world, e));
    if (!cands.length) return;
    cands.sort((a, b) => b.dist - a.dist);
    const target = cands[0];
    // 干扰项：同档词库随机取 3 个不同释义
    const pool = world.words.filter(w => w[1] !== target.zh);
    const distractors = [];
    let guard = 0;
    while (distractors.length < 3 && guard++ < 200) {
      const w = pool[Math.floor(world.rng() * pool.length)];
      if (!distractors.some(d => d[1] === w[1])) distractors.push(w);
    }
    const choices = [[target.zh, true], ...distractors.map(w => [w[1], false])];
    // 洗牌
    for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(world.rng() * (i + 1));
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }
    world.question = {
      enemyId: target.id, en: target.en,
      choices: choices.map(c => c[0]), correctIdx: choices.findIndex(c => c[1]),
      deadline: world.tick + QUIT_TIME
    };
  }

  // 最近的射程内炮塔（答对时齐射来源）
  function nearestTower(world, e) {
    const [x, y] = enemyPos(world, e);
    let best = null, bd = 1e9;
    for (const t of world.towers) {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d <= towerRange(t) && d < bd) { bd = d; best = t; }
    }
    return best;
  }

  // 答题：choiceIdx ∈ 0..3。返回 { ok, correct, killed, gold }
  function answer(world, choiceIdx) {
    const q = world.question;
    if (!q || world.over) return { ok: false };
    const correct = choiceIdx === q.correctIdx;
    const enemy = world.enemies.find(e => e.id === q.enemyId);
    world.question = null;
    world.questionCd = 30;
    if (!correct) {
      world.combo = 0;
      world.wrong++;
      const t = enemy ? nearestTower(world, enemy) : world.towers[0];
      if (t) t.stun = STUN_TICKS;
      return { ok: true, correct: false };
    }
    world.correct++;
    world.combo++;
    world.maxCombo = Math.max(world.maxCombo, world.combo);
    let killed = false, gold = 0;
    if (enemy && enemy.alive) {
      const t = nearestTower(world, enemy);
      const dmg = Math.round(25 * (1 + 0.15 * (world.combo - 1)) * (t ? 1 + 0.4 * (t.level - 1) : 1));
      enemy.hp -= dmg;
      enemy.flash = 8;
      world.fx.push({ t: 'burst', x: enemyPos(world, enemy)[0], y: enemyPos(world, enemy)[1], life: 20 });
      if (t) { t.shots++; t.cd = Math.min(t.cd, 20); }
      if (enemy.hp <= 0) {
        enemy.alive = false;
        killed = true;
        world.kills++;
        gold = 4 + Math.floor(world.wave / 2);
        world.gold += gold;
        world.score += 10 + world.wave;
        world.fx.push({ t: 'kill', x: enemyPos(world, enemy)[0], y: enemyPos(world, enemy)[1], life: 40 });
      }
    }
    return { ok: true, correct: true, killed, gold };
  }

  function upgrade(world, idx) {
    const t = world.towers[idx];
    if (!t || world.over) return false;
    const cost = upgradeCost(t);
    if (world.gold < cost) return false;
    world.gold -= cost;
    t.level++;
    return true;
  }

  // 推进一拍。返回 'ok' | 'wave_clear' | 'gameover'
  function stepWorld(world) {
    if (world.over) return 'gameover';
    world.tick++;

    // 出怪
    if (world.waveGap > 0) {
      world.waveGap--;
    } else if (world.spawned < world.toSpawn) {
      if (--world.spawnTimer <= 0) {
        spawnEnemy(world);
        world.spawnTimer = 45;
      }
    }

    // 敌人推进 / 漏怪
    for (const e of world.enemies) {
      if (!e.alive) continue;
      if (e.flash > 0) e.flash--;
      e.dist += e.speed;
      if (e.dist >= world.path.total) {
        e.alive = false;
        world.lives--;
        world.fx.push({ t: 'leak', x: world.path.pts[world.path.pts.length - 1][0], y: world.path.pts[world.path.pts.length - 1][1], life: 30 });
        if (world.question && world.question.enemyId === e.id) world.question = null;
        if (world.lives <= 0) {
          world.over = true;
          return 'gameover';
        }
      }
    }

    // 炮塔自动开火（射程内最前敌人）
    for (const t of world.towers) {
      if (t.stun > 0) { t.stun--; continue; }
      if (--t.cd <= 0) {
        let target = null;
        for (const e of world.enemies) {
          if (!e.alive) continue;
          const [x, y] = enemyPos(world, e);
          if (Math.hypot(t.x - x, t.y - y) <= towerRange(t) && (!target || e.dist > target.dist)) target = e;
        }
        if (target) {
          target.hp -= towerDamage(t);
          target.flash = 6;
          t.cd = TOWER_CD;
          const [x, y] = enemyPos(world, target);
          world.fx.push({ t: 'shot', x1: t.x, y1: t.y, x2: x, y2: y, life: 8 });
          if (target.hp <= 0) {
            target.alive = false;
            world.kills++;
            const gold = 2 + Math.floor(world.wave / 3);
            world.gold += gold;
            world.score += 5;
            world.fx.push({ t: 'kill', x, y, life: 40 });
            if (world.question && world.question.enemyId === target.id) world.question = null;
          }
        } else t.cd = 10;
      }
    }

    // 出题（无题 + 有目标 + 冷却完）
    if (!world.question && --world.questionCd <= 0) makeQuestion(world);
    // 题目失效（目标死亡/漏走/超时）
    if (world.question) {
      const e = world.enemies.find(x => x.id === world.question.enemyId);
      if (!e || !e.alive || world.tick > world.question.deadline) {
        if (e && e.alive && world.tick > world.question.deadline) {
          world.combo = 0; world.wrong++;
        }
        world.question = null;
        world.questionCd = 20;
      }
    }

    // 特效寿命
    world.fx = world.fx.filter(f => --f.life > 0);
    world.enemies = world.enemies.filter(e => e.alive);

    // 波次清空 → 下一波
    if (world.spawned >= world.toSpawn && world.enemies.length === 0 && world.waveGap === 0) {
      world.gold += 15 + 3 * world.wave;
      world.score += 30;
      world.wave++;
      startWave(world);
      world.waveGap = WAVE_GAP;
      return 'wave_clear';
    }
    return 'ok';
  }

  return {
    CELL, COLS, ROWS, W, H, QUIT_TIME, TOWER_CD, START_GOLD, START_LIVES,
    mulberry32, genPath, pointAt, newWorld, stepWorld, answer, upgrade,
    towerDamage, towerRange, upgradeCost, inRange, enemyPos, waveCount
  };
});