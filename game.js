(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const TILE = 40, COLS = 13, ROWS = 13;
  const SIZE = 32; // 坦克边长

  const hudLevel = document.getElementById('hud-level');
  const hudScore = document.getElementById('hud-score');
  const hudLives = document.getElementById('hud-lives');
  const hudEnemies = document.getElementById('hud-enemies');
  const overlay = document.getElementById('overlay');
  const ovTitle = document.getElementById('ov-title');
  const ovDesc = document.getElementById('ov-desc');
  const ovBtn = document.getElementById('ov-btn');

  const EMPTY = 0, BRICK = 1, STEEL = 2, WATER = 3, GRASS = 4, BASE = 5, CRACKED = 6;
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; // 上 右 下 左

  // 地图符号：# 砖墙  @ 钢墙  ~ 水域  * 草丛
  const LEVELS = [
    [
      '.............',
      '.##.#.#.#.##.',
      '.##.#.#.#.##.',
      '..#.#.#.#.#..',
      '##.#####.##..',
      '....#@#......',
      '.##.#.#.##...',
      '.##.#.#.##...',
      '..#.....#....',
      '##.#####.##..',
      '....#.#......',
      '.##.#.#.#.##.',
      '.............'
    ],
    [
      '.............',
      '.###...###...',
      '.###...###...',
      '.............',
      '..##.#.##....',
      '..##.#.##....',
      '....#.#......',
      '.##...#.##...',
      '.##...#.##...',
      '..##.#.##....',
      '....#.#......',
      '.###...###...',
      '.............'
    ],
    [
      '.............',
      '.@.#.#.#.#.@.',
      '.##.#.#.#.##.',
      '.............',
      '###.#####.###',
      '...#.....#...',
      '.#.#.###.#.#.',
      '.#.#.#.#.#.#.',
      '.#...#.#...#.',
      '###.#####.###',
      '....#.#......',
      '.@#.#.#.#.#@.',
      '.............'
    ]
  ];

  let grid, tanks, bullets, explosions, powerups;
  let player, levelIndex, score, lives, totalEnemies, spawnedEnemies;
  let state = 'menu'; // menu | playing | paused | levelclear | gameover | win
  let spawnTimer, frame = 0, shieldTimer = 0, freezeTimer = 0, starLevel = 0;
  let keys = Object.create(null);

  // ---------- 音效 ----------
  let audioCtx;
  function sfx(type) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination);
      const t = audioCtx.currentTime;
      if (type === 'shoot') {
        o.type = 'square';
        o.frequency.setValueAtTime(260, t);
        o.frequency.exponentialRampToValueAtTime(90, t + 0.09);
        g.gain.setValueAtTime(0.04, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        o.start(t); o.stop(t + 0.11);
      } else if (type === 'boom') {
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(140, t);
        o.frequency.exponentialRampToValueAtTime(40, t + 0.22);
        g.gain.setValueAtTime(0.1, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
        o.start(t); o.stop(t + 0.25);
      } else if (type === 'power') {
        o.type = 'sine';
        o.frequency.setValueAtTime(440, t);
        o.frequency.setValueAtTime(660, t + 0.08);
        o.frequency.setValueAtTime(880, t + 0.16);
        g.gain.setValueAtTime(0.08, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        o.start(t); o.stop(t + 0.31);
      }
    } catch (e) { /* 忽略音频不可用 */ }
  }

  // ---------- 工具 ----------
  function cellOf(x, y) { return { c: Math.floor(x / TILE), r: Math.floor(y / TILE) }; }
  function center(c, r) { return { x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 }; }
  function isSolid(v) { return v === BRICK || v === CRACKED || v === STEEL || v === WATER || v === BASE; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function rectHitsSolid(x, y, w, h) {
    const c0 = clamp(Math.floor((x - w / 2) / TILE), 0, COLS - 1);
    const c1 = clamp(Math.floor((x + w / 2 - 0.01) / TILE), 0, COLS - 1);
    const r0 = clamp(Math.floor((y - h / 2) / TILE), 0, ROWS - 1);
    const r1 = clamp(Math.floor((y + h / 2 - 0.01) / TILE), 0, ROWS - 1);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (isSolid(grid[r][c])) return true;
      }
    }
    return false;
  }

  function rectsOverlap(a, b) {
    return Math.abs(a.x - b.x) < (SIZE + SIZE) / 2 - 2 &&
           Math.abs(a.y - b.y) < (SIZE + SIZE) / 2 - 2;
  }

  // ---------- 关卡 ----------
  function parseLevel(idx) {
    const rows = LEVELS[idx];
    const g = [];
    for (let r = 0; r < ROWS; r++) {
      g[r] = [];
      for (let c = 0; c < COLS; c++) {
        const ch = rows[r][c];
        g[r][c] = ch === '#' ? BRICK : ch === '@' ? STEEL :
                  ch === '~' ? WATER : ch === '*' ? GRASS : EMPTY;
      }
    }
    // 统一的基地布局：基地在底排中间，三面砖墙保护，下方开口
    g[11][6] = BASE;
    g[10][5] = g[10][6] = g[10][7] = BRICK;
    g[11][5] = g[11][7] = BRICK;
    g[12][6] = EMPTY;
    [0, 6, 12].forEach(c => { g[0][c] = EMPTY; g[1][c] = EMPTY; });
    return g;
  }

  function updateHUD() {
    hudLevel.textContent = levelIndex + 1;
    hudScore.textContent = score;
    hudLives.textContent = lives;
    hudEnemies.textContent = Math.max(0, totalEnemies - spawnedEnemies + tanks.filter(t => t.enemy && t.alive).length);
  }

  function showOverlay(title, desc, btn) {
    ovTitle.textContent = title;
    ovDesc.textContent = desc;
    ovBtn.textContent = btn;
    overlay.classList.remove('hidden');
  }
  function hideOverlay() { overlay.classList.add('hidden'); }

  function startGame() {
    score = 0; lives = 3; levelIndex = 0;
    loadLevel();
  }

  function loadLevel() {
    grid = parseLevel(levelIndex);
    tanks = []; bullets = []; explosions = []; powerups = [];
    shieldTimer = 0; freezeTimer = 0; starLevel = 0;
    spawnedEnemies = 0;
    totalEnemies = 20 + levelIndex * 5;
    spawnTimer = 90;
    createPlayer();
    state = 'playing';
    hideOverlay();
    updateHUD();
  }

  function createPlayer() {
    const p = center(6, 12);
    player = {
      x: p.x, y: p.y, dir: 0, speed: 1.5, hp: 1, enemy: false,
      cooldown: 0, invincible: 120, alive: true, powerMark: false, kind: 'normal'
    };
    tanks.push(player);
  }

  // ---------- 实体 ----------
  function makeEnemy() {
    const spots = [0, 6, 12];
    const choices = spots.filter(c => !tanks.some(t => t.alive && Math.abs(t.x - (c * TILE + 20)) < TILE && t.y < TILE * 2));
    if (!choices.length) return false;
    const c = choices[Math.floor(Math.random() * choices.length)];
    const p = center(c, 0);
    const roll = Math.random();
    let kind = 'normal', speed = 0.85, hp = 1, color = '#8c9aa6';
    if (roll > 0.82) { kind = 'armored'; speed = 0.65; hp = 3; color = '#b9c4cc'; }
    else if (roll > 0.6) { kind = 'fast'; speed = 1.25; hp = 1; color = '#d8b24a'; }
    const tank = {
      x: p.x, y: p.y, dir: 2, speed, hp, enemy: true, color, kind,
      cooldown: 60 + Math.random() * 90, think: 0, alive: true,
      powerMark: Math.random() < 0.18, invincible: 0
    };
    tanks.push(tank);
    spawnedEnemies++;
    updateHUD();
    return true;
  }

  function fire(t) {
    if (t.cooldown > 0) return;
    const power = !t.enemy && starLevel > 0;
    const speed = t.enemy ? 3 : (power ? 6 : 4.5);
    bullets.push({
      x: t.x + DX[t.dir] * 22, y: t.y + DY[t.dir] * 22,
      dir: t.dir, speed, enemy: t.enemy, power, life: 200,
      pierce: t.enemy ? 0 : 2
    });
    t.cooldown = t.enemy ? 120 + Math.random() * 80 : (power ? 24 : 32);
    sfx('shoot');
  }

  function boom(x, y, big) {
    explosions.push({ x, y, t: 0, max: big ? 32 : 20, big });
    sfx('boom');
  }

  // ---------- 更新 ----------
  function update() {
    frame++;
    if (shieldTimer > 0) shieldTimer--;
    if (freezeTimer > 0) freezeTimer--;

    // 生成敌人
    if (spawnedEnemies < totalEnemies && --spawnTimer <= 0) {
      const aliveEnemies = tanks.filter(t => t.enemy && t.alive).length;
      if (aliveEnemies < 4) makeEnemy();
      spawnTimer = Math.max(80, 200 - levelIndex * 20);
    }

    // 玩家输入
    if (player.alive) {
      let mv = false;
      const dirKeys = [
        ['ArrowUp', 'w', 'W'], ['ArrowRight', 'd', 'D'],
        ['ArrowDown', 's', 'S'], ['ArrowLeft', 'a', 'A']
      ];
      for (let d = 0; d < 4; d++) {
        if (dirKeys[d].some(k => keys[k])) { player.dir = d; mv = true; break; }
      }
      if (mv) moveTank(player, player.dir);
      if (keys[' '] || keys['j'] || keys['J']) fire(player);
      if (player.invincible > 0) player.invincible--;
    }

    // 敌人 AI
    tanks.forEach(t => {
      if (!t.alive || !t.enemy) return;
      if (t.cooldown > 0) t.cooldown--;
      if (freezeTimer > 0) return;
      if (--t.think <= 0) {
        t.think = 30 + Math.random() * 60;
        if (Math.random() < 0.25) {
          t.dir = Math.floor(Math.random() * 4);
        } else if (Math.random() < 0.25 && player.alive) {
          const dx = player.x - t.x, dy = player.y - t.y;
          t.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
        }
      }
      if (!moveTank(t, t.dir)) t.dir = Math.floor(Math.random() * 4);
      if (Math.random() < 0.006) fire(t);
    });

    // 子弹
    bullets.forEach(b => {
      b.life--;
      const steps = b.power ? 2 : 1;
      for (let s = 0; s < steps; s++) {
        b.x += DX[b.dir] * b.speed / steps;
        b.y += DY[b.dir] * b.speed / steps;
        if (b.x < 0 || b.x > W || b.y < 0 || b.y > H) { b.life = 0; break; }
        const cell = cellOf(b.x, b.y);
        const v = grid[cell.r]?.[cell.c];
        if (v === BRICK || v === CRACKED) {
          grid[cell.r][cell.c] = v === BRICK ? CRACKED : EMPTY;
          boom(b.x, b.y, false);
          // 玩家子弹可穿透砖墙，钢墙仍会挡下它
          if (b.pierce > 0) b.pierce--;
          else { b.life = 0; break; }
        }
        if (v === STEEL) { boom(b.x, b.y, false); b.life = 0; break; }
        if (v === BASE) {
          boom(b.x, b.y, true); b.life = 0;
          gameOver(false); return;
        }
      }
      // 子弹对坦克
      tanks.forEach(t => {
        if (!t.alive || b.life <= 0) return;
        if (t.enemy === b.enemy) return;
        if (Math.abs(t.x - b.x) < 16 && Math.abs(t.y - b.y) < 16) {
          b.life = 0;
          if (!t.enemy && (t.invincible > 0 || shieldTimer > 0)) return;
          t.hp--;
          if (t.hp > 0) { t.invincible = 20; return; }
          t.alive = false;
          boom(t.x, t.y, true);
          if (t.enemy) {
            score += t.kind === 'armored' ? 400 : t.kind === 'fast' ? 200 : 100;
            if (t.powerMark) dropPower(t.x, t.y);
          } else {
            lives--;
            if (lives > 0) createPlayer();
            else { gameOver(false); return; }
          }
          updateHUD();
        }
      });
    });
    bullets = bullets.filter(b => b.life > 0);

    // 子弹互抵
    for (let i = 0; i < bullets.length; i++) {
      for (let j = i + 1; j < bullets.length; j++) {
        const a = bullets[i], b = bullets[j];
        if (a.enemy !== b.enemy && Math.abs(a.x - b.x) < 8 && Math.abs(a.y - b.y) < 8) {
          a.life = 0; b.life = 0;
        }
      }
    }
    bullets = bullets.filter(b => b.life > 0);

    explosions.forEach(e => e.t++);
    explosions = explosions.filter(e => e.t < e.max);

    // 道具
    powerups.forEach(p => {
      p.life--;
      if (player.alive && Math.abs(player.x - p.x) < 22 && Math.abs(player.y - p.y) < 22) {
        applyPower(p.type); p.life = 0;
      }
    });
    powerups = powerups.filter(p => p.life > 0);

    // 过关判定
    const aliveEnemies = tanks.some(t => t.enemy && t.alive);
    if (spawnedEnemies >= totalEnemies && !aliveEnemies) {
      if (levelIndex >= LEVELS.length - 1) gameOver(true);
      else {
        state = 'levelclear';
        showOverlay('第 ' + (levelIndex + 1) + ' 关完成！', '得分：' + score + '　准备进入下一关', '下一关');
      }
    }
  }

  function moveTank(t, dir) {
    const step = t.speed;
    const nx = t.x + DX[dir] * step, ny = t.y + DY[dir] * step;
    if (nx - SIZE / 2 < 0 || nx + SIZE / 2 > W || ny - SIZE / 2 < 0 || ny + SIZE / 2 > H) return false;
    if (rectHitsSolid(nx, ny, SIZE, SIZE)) return false;
    if (tanks.some(o => o !== t && o.alive && rectsOverlap({ x: nx, y: ny }, o))) return false;
    t.x = nx; t.y = ny;
    return true;
  }

  function dropPower(x, y) {
    const types = ['star', 'helmet', 'life', 'clock'];
    powerups.push({ x, y, type: types[Math.floor(Math.random() * types.length)], life: 600 });
  }

  function applyPower(type) {
    sfx('power');
    if (type === 'star') starLevel = Math.min(2, starLevel + 1);
    else if (type === 'helmet') shieldTimer = 360;
    else if (type === 'life') lives++;
    else if (type === 'clock') freezeTimer = 300;
    updateHUD();
  }

  function gameOver(win) {
    state = win ? 'win' : 'gameover';
    showOverlay(
      win ? '全部通关！' : '游戏结束',
      (win ? '基地安然无恙，你消灭了所有敌军。' : '基地被摧毁或生命耗尽。') + ' 最终得分：' + score,
      '重新开始'
    );
  }

  // ---------- 绘制 ----------
  function drawBrick(px, py, cracked) {
    ctx.fillStyle = cracked ? '#7d3120' : '#a9422c';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.strokeStyle = cracked ? '#521e12' : '#6d2415';
    ctx.lineWidth = 2;
    for (let r = 0; r < 4; r++) {
      const y = py + r * 10;
      ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px + TILE, y); ctx.stroke();
      const off = r % 2 ? 0 : 20;
      for (let x = px + off; x < px + TILE; x += 20) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 10); ctx.stroke();
      }
    }
    if (cracked) {
      ctx.strokeStyle = '#40160d'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(px + 10, py); ctx.lineTo(px + 18, py + 16);
      ctx.lineTo(px + 8, py + 28); ctx.lineTo(px + 16, py + 40); ctx.stroke();
    }
  }

  function drawSteel(px, py) {
    ctx.fillStyle = '#85939f'; ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = '#b6c4ce';
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + TILE, py); ctx.lineTo(px, py + TILE); ctx.fill();
    ctx.fillStyle = '#5d6a75';
    ctx.beginPath(); ctx.moveTo(px + TILE, py); ctx.lineTo(px + TILE, py + TILE); ctx.lineTo(px, py + TILE); ctx.fill();
    ctx.strokeStyle = '#3c464f'; ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  }

  function drawWater(px, py) {
    ctx.fillStyle = '#1b5689'; ctx.fillRect(px, py, TILE, TILE);
    ctx.strokeStyle = '#3f8fc9'; ctx.lineWidth = 2;
    const off = Math.floor(frame / 6) % 10;
    for (let r = 0; r < 3; r++) {
      const y = py + 8 + r * 12;
      ctx.beginPath();
      for (let x = px; x <= px + TILE; x += 4) {
        const yy = y + Math.sin((x + off) / 5) * 2;
        x === px ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
  }

  function drawGrass(px, py) {
    ctx.fillStyle = '#2e6629'; ctx.fillRect(px, py, TILE, TILE);
    ctx.strokeStyle = '#4b9a3d'; ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const x = px + 4 + i * 5, y = py + TILE - 4;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - 3, y - 10, x + 1, y - 16 - (i % 3) * 3);
      ctx.stroke();
    }
  }

  function drawBase(px, py) {
    ctx.fillStyle = '#b58320'; ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = '#e0b83e'; ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6);
    ctx.fillStyle = '#4a3208';
    ctx.beginPath(); ctx.moveTo(px + 8, py + 30); ctx.lineTo(px + 32, py + 30);
    ctx.lineTo(px + 28, py + 34); ctx.lineTo(px + 12, py + 34); ctx.fill();
    ctx.fillStyle = '#fff0b0';
    ctx.beginPath();
    const cx = px + 20, cy = py + 18, R = 11, r = 5;
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rad = i % 2 ? r : R;
      const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill();
  }

  function drawTerrain() {
    ctx.fillStyle = '#0f1419'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,.03)';
    for (let i = 0; i <= COLS; i++) {
      ctx.beginPath(); ctx.moveTo(i * TILE, 0); ctx.lineTo(i * TILE, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * TILE); ctx.lineTo(W, i * TILE); ctx.stroke();
    }
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const px = c * TILE, py = r * TILE, v = grid[r][c];
        if (v === BRICK) drawBrick(px, py, false);
        else if (v === CRACKED) drawBrick(px, py, true);
        else if (v === STEEL) drawSteel(px, py);
        else if (v === WATER) drawWater(px, py);
        else if (v === BASE) drawBase(px, py);
      }
    }
  }

  function drawTank(t) {
    if (!t.alive) return;
    if (!t.enemy && (t.invincible > 0 || shieldTimer > 0) && Math.floor(frame / 6) % 2 === 0) return;
    if (t.enemy && t.powerMark && Math.floor(frame / 8) % 2 === 0) {
      // 闪烁标记仍然绘制坦克，只改变色调
    }
    const color = t.enemy ? (t.powerMark && Math.floor(frame / 10) % 2 ? '#e8e0a0' : t.color) : '#4c8f4a';
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.dir * Math.PI / 2);
    // 履带
    ctx.fillStyle = '#161a1d';
    ctx.fillRect(-16, -16, 5, 32); ctx.fillRect(11, -16, 5, 32);
    ctx.fillStyle = '#3a4248';
    for (let i = -14; i < 15; i += 5) {
      ctx.fillRect(-16, i, 5, 2); ctx.fillRect(11, i, 5, 2);
    }
    // 车体
    ctx.fillStyle = color;
    ctx.fillRect(-12, -14, 24, 28);
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    ctx.fillRect(-12, -14, 24, 5);
    // 炮塔与炮管
    ctx.fillStyle = t.enemy ? '#5e6a73' : '#2f6b32';
    ctx.beginPath(); ctx.arc(0, 1, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = t.enemy ? '#c9d2d9' : '#9fd39a';
    ctx.fillRect(-3, -24, 6, 14);
    ctx.fillRect(-5, -22, 10, 3);
    ctx.restore();
  }

  function drawBullet(b) {
    ctx.fillStyle = b.power ? '#ffe36e' : '#ffd23f';
    ctx.shadowColor = '#ffb300'; ctx.shadowBlur = 6;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.power ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  }

  function drawExplosion(e) {
    const k = e.t / e.max;
    const R = (e.big ? 26 : 14) * (0.4 + k * 0.9);
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = '#ffdd55';
    ctx.beginPath(); ctx.arc(e.x, e.y, R * 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff7b2e';
    ctx.beginPath(); ctx.arc(e.x, e.y, R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d63a1e';
    const spikes = 8;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const a = i * Math.PI / spikes + frame * 0.05;
      const rr = i % 2 ? R * 0.5 : R * 1.2;
      const x = e.x + Math.cos(a) * rr, y = e.y + Math.sin(a) * rr;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawPower(p) {
    if (Math.floor(frame / 8) % 2 === 0) return;
    const labels = { star: '★', helmet: '◆', life: '♥', clock: '◷' };
    const colors = { star: '#ffd23f', helmet: '#7fd3ff', life: '#ff7a9c', clock: '#b6f07a' };
    ctx.fillStyle = '#1b2733';
    ctx.fillRect(p.x - 14, p.y - 14, 28, 28);
    ctx.strokeStyle = colors[p.type]; ctx.lineWidth = 2;
    ctx.strokeRect(p.x - 14, p.y - 14, 28, 28);
    ctx.fillStyle = colors[p.type];
    ctx.font = '20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(labels[p.type], p.x, p.y + 1);
  }

  function draw() {
    drawTerrain();
    powerups.forEach(drawPower);
    tanks.forEach(drawTank);
    bullets.forEach(drawBullet);
    explosions.forEach(drawExplosion);
    // 草丛覆盖在坦克之上，形成隐蔽效果
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r][c] === GRASS) drawGrass(c * TILE, r * TILE);
      }
    }
    if (state === 'paused') {
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, W, H);
    }
  }

  // ---------- 主循环 ----------
  function loop() {
    if (state === 'playing') update();
    draw();
    requestAnimationFrame(loop);
  }

  // ---------- 输入 ----------
  window.addEventListener('keydown', e => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    keys[e.key] = true;
    if (e.key === 'p' || e.key === 'P') {
      if (state === 'playing') { state = 'paused'; showOverlay('已暂停', '按下方按钮或 P 键继续', '继续游戏'); }
      else if (state === 'paused') { state = 'playing'; hideOverlay(); }
    }
  });
  window.addEventListener('keyup', e => { keys[e.key] = false; });

  ovBtn.addEventListener('click', () => {
    if (state === 'menu') startGame();
    else if (state === 'paused') { state = 'playing'; hideOverlay(); }
    else if (state === 'levelclear') { levelIndex++; loadLevel(); }
    else if (state === 'gameover' || state === 'win') startGame();
  });

  // 初始画面
  grid = parseLevel(0);
  levelIndex = 0; score = 0; lives = 3; totalEnemies = 20; spawnedEnemies = 0;
  tanks = []; bullets = []; explosions = []; powerups = [];
  updateHUD();
  showOverlay('坦克大战', '保护基地，消灭所有敌方坦克。', '开始游戏');
  loop();
})();
