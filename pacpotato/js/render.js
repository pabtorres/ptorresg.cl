// Dibujo de PacPotato: todo el arte es procedural, en canvas 2D.
// El fondo (tierra, setos, chiquero) y el agua se pintan una vez y se guardan en canvas auxiliares.
(function (root) {
  'use strict';
  const PP = (root.PP = root.PP || {});

  const TILE = 24;
  const COLS = 28;
  const ROWS = 31;
  const W = COLS * TILE;
  const H = ROWS * TILE;
  const TAU = Math.PI * 2;

  const PIG_SIZE = TILE * 1.6;
  const POTATO_SIZE = TILE * 1.55;
  const DYING_TIME = 1.6;
  const FLASH_TIME = 2; // segundos finales del susto en que parpadean

  // Colores del contrato, por si ai.js todavía no está cargado
  const PIG_COLORS = {
    chicharron: '#ff5a4f',
    rosita: '#ff9ecb',
    tocino: '#4fd0e8',
    longaniza: '#ffa63d',
    jamon: '#a77bff',
  };
  const LOOK = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

  let canvas = null;
  let ctx = null;
  let scale = 1;
  let cache = null; // { normal, flash, drops, drop, jug, glow, tunnel, pigs }

  // ---------- Utilidades ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ramp = (v, a, b) => clamp((v - a) / (b - a), 0, 1);

  const shadeMemo = new Map();
  // Aclara (k > 0) u oscurece (k < 0) un color #rrggbb
  function shade(hex, k) {
    const key = hex + k;
    let out = shadeMemo.get(key);
    if (!out) {
      const n = parseInt(hex.slice(1), 16);
      const goal = k > 0 ? 255 : 0;
      const f = (c) => Math.round(c + (goal - c) * Math.abs(k));
      out = 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
      shadeMemo.set(key, out);
    }
    return out;
  }

  function pigColor(id) {
    const list = PP.ai && PP.ai.PIGS;
    const def = list && list.find((p) => p.id === id);
    return (def && def.color) || PIG_COLORS[id] || PIG_COLORS.rosita;
  }

  // Azar con semilla: el decorado es idéntico en cada carga
  function seeded(seed) {
    let s = seed;
    return () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
  }

  function ellipse(c, x, y, rx, ry, rot) {
    c.beginPath();
    c.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), rot || 0, 0, TAU);
  }

  function makeLayer(w, h, k, paint) {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w * k);
    cv.height = Math.ceil(h * k);
    const c = cv.getContext('2d');
    c.scale(k, k);
    paint(c);
    return cv;
  }

  // ---------- Laberinto ----------
  const isWall = (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS && PP.maze.charAt(x, y) === '#';
  const inPen = (x, y) => x >= 10 && x <= 17 && y >= 12 && y <= 16;

  // Sigue el borde de las casillas sólidas y devuelve un contorno único por bloque,
  // metido `inset` casillas hacia dentro y con las esquinas redondeadas.
  function tracePath(solid, inset, radius) {
    const edges = new Map(); // "x,y" de inicio -> aristas, con el muro siempre a la derecha
    const add = (x, y, dx, dy) => {
      const k = x + ',' + y;
      if (!edges.has(k)) edges.set(k, []);
      edges.get(k).push({ x, y, dx, dy });
    };
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (!solid(x, y)) continue;
        if (!solid(x, y - 1)) add(x, y, 1, 0);
        if (!solid(x + 1, y)) add(x + 1, y, 0, 1);
        if (!solid(x, y + 1)) add(x + 1, y + 1, -1, 0);
        if (!solid(x - 1, y)) add(x, y + 1, 0, -1);
      }
    }
    const path = new Path2D();
    while (edges.size) {
      // Recorre un lazo completo quedándose solo con los vértices donde se gira
      const first = edges.values().next().value[0];
      const loop = [];
      let e = first;
      do {
        const k = e.x + ',' + e.y;
        const rest = edges.get(k).filter((o) => o !== e);
        if (rest.length) edges.set(k, rest);
        else edges.delete(k);
        loop.push(e);
        const nx = e.x + e.dx;
        const ny = e.y + e.dy;
        if (nx === first.x && ny === first.y) break;
        const options = edges.get(nx + ',' + ny);
        const prev = e;
        // Si dos bloques se tocan en diagonal, gira a la derecha para no unirlos
        e = options.find((o) => o.dx === -prev.dy && o.dy === prev.dx) || options[0];
      } while (e);

      const pts = [];
      loop.forEach((cur, i) => {
        const prev = loop[(i + loop.length - 1) % loop.length];
        if (prev.dx === cur.dx && prev.dy === cur.dy) return;
        pts.push({
          x: (cur.x + (-prev.dy - cur.dy) * inset) * TILE,
          y: (cur.y + (prev.dx + cur.dx) * inset) * TILE,
        });
      });
      const n = pts.length;
      const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const start = { x: (pts[n - 1].x + pts[0].x) / 2, y: (pts[n - 1].y + pts[0].y) / 2 };
      path.moveTo(start.x, start.y);
      for (let i = 0; i < n; i++) {
        const a = pts[(i + n - 1) % n];
        const b = pts[i];
        const c = pts[(i + 1) % n];
        path.arcTo(b.x, b.y, c.x, c.y, Math.min(radius * TILE, dist(a, b) / 2, dist(b, c) / 2));
      }
      path.closePath();
    }
    return path;
  }

  function paintSoil(c) {
    const rnd = seeded(77);
    c.fillStyle = '#1a120d';
    c.fillRect(0, 0, W, H);
    // Luz de luna muy tenue en el centro
    const moon = c.createRadialGradient(W / 2, H * 0.45, 40, W / 2, H * 0.45, H * 0.65);
    moon.addColorStop(0, 'rgba(120,86,56,0.16)');
    moon.addColorStop(1, 'rgba(0,0,0,0.25)');
    c.fillStyle = moon;
    c.fillRect(0, 0, W, H);
    // Terrones y piedrecitas, siempre más apagados que el agua
    for (let i = 0; i < 1500; i++) {
      c.fillStyle = rnd() < 0.5 ? 'rgba(96,64,40,0.28)' : 'rgba(0,0,0,0.3)';
      ellipse(c, rnd() * W, rnd() * H, 0.5 + rnd() * 1.3, 0.4 + rnd() * 0.7, rnd() * 3);
      c.fill();
    }
  }

  function paintHedge(c, path, flash) {
    const rnd = seeded(2024);
    c.save();
    c.translate(0, 3);
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.fill(path, 'evenodd');
    c.restore();

    c.fillStyle = flash ? '#4d6b45' : '#14301a';
    c.fill(path, 'evenodd');
    // Follaje recortado dentro del seto
    c.save();
    c.clip(path, 'evenodd');
    const greens = flash ? ['#6f9763', '#5d8453', '#86ad78'] : ['#1c4523', '#23552a', '#183a1d', '#2c6431'];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (!isWall(x, y) || inPen(x, y)) continue;
        for (let i = 0; i < 11; i++) {
          c.fillStyle = greens[Math.floor(rnd() * greens.length)];
          ellipse(c, (x + rnd()) * TILE, (y + rnd()) * TILE, 2 + rnd() * 2.2, 1.1 + rnd(), rnd() * 3);
          c.fill();
        }
      }
    }
    c.restore();

    c.lineJoin = 'round';
    c.save();
    c.shadowColor = flash ? 'rgba(255,255,220,0.9)' : 'rgba(110,210,80,0.45)';
    c.shadowBlur = (flash ? 12 : 7) * scale;
    c.strokeStyle = flash ? '#fffbe0' : '#3f9a3c';
    c.lineWidth = 3.4;
    c.stroke(path);
    c.restore();
    c.strokeStyle = flash ? '#ffffff' : '#93dc62';
    c.lineWidth = 1.3;
    c.stroke(path);
  }

  function paintPen(c, path, flash) {
    const rnd = seeded(9);
    // Barro y paja
    c.fillStyle = '#2b1b10';
    c.fillRect(10.6 * TILE, 12.6 * TILE, 6.8 * TILE, 3.8 * TILE);
    c.lineCap = 'round';
    c.lineWidth = 1;
    for (let i = 0; i < 70; i++) {
      const x = (11.1 + rnd() * 5.8) * TILE;
      const y = (13.1 + rnd() * 2.8) * TILE;
      const a = rnd() * 3;
      c.strokeStyle = rnd() < 0.5 ? 'rgba(214,170,84,0.35)' : 'rgba(150,108,50,0.4)';
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
      c.stroke();
    }
    // Cerca de madera
    c.fillStyle = flash ? '#a88a62' : '#5a3719';
    c.fill(path, 'evenodd');
    c.strokeStyle = flash ? '#fffbe0' : '#c98d4a';
    c.lineWidth = 2.2;
    c.stroke(path);
    c.fillStyle = flash ? '#fff' : '#e9bd7c';
    for (let y = 12; y <= 16; y++) {
      for (let x = 10; x <= 17; x++) {
        if (!isWall(x, y)) continue;
        ellipse(c, (x + 0.5) * TILE, (y + 0.5) * TILE, 1.3, 1.3);
        c.fill();
      }
    }
    // Puerta: dos tablones y una tranca, algo más clara que la cerca
    const x0 = 12.78 * TILE;
    const w = 2.44 * TILE;
    const y0 = 12.5 * TILE;
    c.fillStyle = '#e0a55c';
    c.strokeStyle = '#6b411c';
    c.lineWidth = 1;
    for (const dy of [-5, 1]) {
      c.beginPath();
      c.rect(x0, y0 + dy, w, 4);
      c.fill();
      c.stroke();
    }
    c.fillStyle = '#a8703a';
    for (const f of [0.12, 0.5, 0.88]) {
      c.beginPath();
      c.rect(x0 + w * f - 2, y0 - 6.5, 4, 13);
      c.fill();
      c.stroke();
    }
  }

  // ---------- Agua ----------
  // Gota centrada en 0,0; r es el radio de la panza
  function paintDrop(c, r) {
    c.beginPath();
    c.moveTo(0, -r * 1.9);
    c.bezierCurveTo(r * 0.35, -r * 1.05, r, -r * 0.5, r, r * 0.2);
    c.arc(0, r * 0.2, r, 0, Math.PI);
    c.bezierCurveTo(-r, -r * 0.5, -r * 0.35, -r * 1.05, 0, -r * 1.9);
    c.closePath();
    const g = c.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, '#c4f1ff');
    g.addColorStop(0.45, '#58bdf7');
    g.addColorStop(1, '#2380dd');
    c.fillStyle = g;
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.95)';
    ellipse(c, -r * 0.36, -r * 0.08, r * 0.2, r * 0.36, 0.35);
    c.fill();
  }

  // Bidón de agua de unos 24 px de alto, centrado en 0,0
  function paintJug(c) {
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(-3, -9);
    c.lineTo(-3, -7);
    c.quadraticCurveTo(-8, -5.5, -8, -1.5);
    c.lineTo(-8, 8.5);
    c.quadraticCurveTo(-8, 11.5, -5, 11.5);
    c.lineTo(5, 11.5);
    c.quadraticCurveTo(8, 11.5, 8, 8.5);
    c.lineTo(8, -1.5);
    c.quadraticCurveTo(8, -5.5, 3, -7);
    c.lineTo(3, -9);
    c.closePath();
    c.fillStyle = '#d3f4ff';
    c.fill();
    c.save();
    c.clip();
    const g = c.createLinearGradient(-8, 0, 8, 0);
    g.addColorStop(0, '#59c2fa');
    g.addColorStop(1, '#1f78d8');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(-9, -2.5);
    c.quadraticCurveTo(-4, -5, 0, -2.8);
    c.quadraticCurveTo(4, -0.8, 9, -2.8);
    c.lineTo(9, 13);
    c.lineTo(-9, 13);
    c.fill();
    // Anillos moldeados y brillo
    c.strokeStyle = 'rgba(255,255,255,0.4)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-8, 3);
    c.lineTo(8, 3);
    c.moveTo(-8, 7.2);
    c.lineTo(8, 7.2);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.75)';
    ellipse(c, -4.6, 2.5, 1.2, 5);
    c.fill();
    c.restore();
    c.strokeStyle = '#eafaff';
    c.lineWidth = 1.3;
    c.stroke();
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#2b6fb5';
    c.lineWidth = 0.8;
    c.beginPath();
    c.rect(-4, -12, 8, 3.6);
    c.fill();
    c.stroke();
  }

  // Las gotas van en una sola capa: solo se borran las bebidas, y se rehace al cambiar de mapa
  function syncDrops(water) {
    if (cache.water === water && cache.waterSize === water.size) return;
    const c = cache.drops.getContext('2d');
    const d = TILE * 1.2;
    const reuse = cache.water === water && water.size < cache.waterSize;
    if (!reuse) {
      c.clearRect(0, 0, W, H);
      cache.shown = new Set();
      water.forEach((kind, key) => {
        if (kind !== 'drop') return;
        const at = key.split(',');
        c.drawImage(cache.drop, (+at[0] + 0.5) * TILE - d / 2, (+at[1] + 0.5) * TILE - d / 2, d, d);
        cache.shown.add(key);
      });
    } else {
      cache.shown.forEach((key) => {
        if (water.has(key)) return;
        const at = key.split(',');
        c.clearRect(+at[0] * TILE, +at[1] * TILE, TILE, TILE);
        cache.shown.delete(key);
      });
    }
    cache.water = water;
    cache.waterSize = water.size;
  }

  function drawWater(c, state) {
    const t = state.time || 0;
    syncDrops(state.water);
    c.drawImage(cache.drops, 0, 0, W, H);
    const pulse = 0.5 + 0.5 * Math.sin(t * 5);
    state.water.forEach((kind, key) => {
      if (kind !== 'jug') return;
      const comma = key.indexOf(',');
      const x = (+key.slice(0, comma) + 0.5) * TILE;
      const y = (+key.slice(comma + 1) + 0.5) * TILE;
      const g = TILE * (2 + 0.6 * pulse);
      c.globalAlpha = 0.5 + 0.4 * pulse;
      c.drawImage(cache.glow, x - g / 2, y - g / 2, g, g);
      c.globalAlpha = 1;
      const s = TILE * 1.5 * (0.92 + 0.16 * pulse);
      c.drawImage(cache.jug, x - s / 2, y - s / 2, s, s);
    });
  }

  // ---------- Chanchos ----------
  function pigEyes(c, lx, ly, r) {
    for (const s of [-1, 1]) {
      const ex = s * 0.3 + lx * 0.14;
      const ey = -0.24 + ly * 0.1;
      ellipse(c, ex, ey, r, r * 1.18);
      c.fillStyle = '#fff';
      c.fill();
      c.lineWidth = 0.045;
      c.strokeStyle = 'rgba(30,12,20,0.75)';
      c.stroke();
      ellipse(c, ex + lx * r * 0.42, ey + ly * r * 0.5, r * 0.52, r * 0.6);
      c.fillStyle = '#1b1020';
      c.fill();
      ellipse(c, ex + lx * r * 0.42 - r * 0.16, ey + ly * r * 0.5 - r * 0.22, r * 0.17, r * 0.17);
      c.fillStyle = '#fff';
      c.fill();
    }
  }

  function pigSnout(c, lx, ly, fill, line) {
    const x = lx * 0.24;
    const y = 0.2 + ly * 0.12;
    ellipse(c, x, y, 0.36, 0.25);
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = 0.055;
    c.strokeStyle = line;
    c.stroke();
    c.fillStyle = line;
    for (const s of [-1, 1]) {
      ellipse(c, x + s * 0.13 + lx * 0.04, y, 0.06, 0.105);
      c.fill();
    }
  }

  // Rasgos propios de cada chancho, para distinguirlos sin depender del color
  const PIG_EXTRAS = {
    // Cazador: cejas furiosas y colmillos
    chicharron(c, lx, ly) {
      c.strokeStyle = '#4a0d10';
      c.lineWidth = 0.15;
      const x = lx * 0.14;
      const y = ly * 0.1;
      c.beginPath();
      c.moveTo(x - 0.58, y - 0.62);
      c.lineTo(x - 0.1, y - 0.4);
      c.moveTo(x + 0.58, y - 0.62);
      c.lineTo(x + 0.1, y - 0.4);
      c.stroke();
      c.fillStyle = '#fffbe8';
      for (const s of [-1, 1]) {
        const tx = lx * 0.24 + s * 0.27;
        const ty = 0.4 + ly * 0.12;
        c.beginPath();
        c.moveTo(tx - 0.08, ty + 0.03);
        c.lineTo(tx + s * 0.05, ty - 0.2);
        c.lineTo(tx + 0.08, ty + 0.03);
        c.fill();
      }
    },
    // Emboscadora: moño y pestañas
    rosita(c, lx, ly) {
      c.strokeStyle = '#4d1733';
      c.lineWidth = 0.06;
      c.beginPath();
      for (const s of [-1, 1]) {
        const x = s * 0.3 + lx * 0.14;
        const y = -0.24 + ly * 0.1;
        c.moveTo(x + s * 0.17, y - 0.13);
        c.lineTo(x + s * 0.33, y - 0.23);
        c.moveTo(x + s * 0.1, y - 0.2);
        c.lineTo(x + s * 0.2, y - 0.35);
      }
      c.stroke();
      c.save();
      c.translate(0.36, -0.74);
      c.rotate(0.3);
      c.fillStyle = '#e8246f';
      c.strokeStyle = '#7d0f3b';
      c.lineWidth = 0.05;
      for (const s of [-1, 1]) {
        c.beginPath();
        c.moveTo(0, 0);
        c.quadraticCurveTo(s * 0.2, -0.32, s * 0.42, -0.2);
        c.quadraticCurveTo(s * 0.48, 0.05, s * 0.4, 0.22);
        c.quadraticCurveTo(s * 0.2, 0.24, 0, 0);
        c.fill();
        c.stroke();
      }
      ellipse(c, 0, 0, 0.11, 0.12);
      c.fillStyle = '#ff77a8';
      c.fill();
      c.stroke();
      c.restore();
    },
    // Pinza: gorra con visera hacia donde mira
    tocino(c, lx) {
      const s = lx < 0 ? -1 : 1;
      c.fillStyle = '#1f4f9c';
      c.strokeStyle = '#0c2350';
      c.lineWidth = 0.05;
      c.beginPath();
      c.moveTo(-0.5, -0.52);
      c.bezierCurveTo(-0.48, -1.08, 0.48, -1.08, 0.5, -0.52);
      c.quadraticCurveTo(0, -0.66, -0.5, -0.52);
      c.fill();
      c.stroke();
      c.fillStyle = '#ffd34d';
      c.beginPath();
      c.moveTo(s * -0.1, -0.6);
      c.quadraticCurveTo(s * 0.4, -0.72, s * 0.86, -0.5);
      c.quadraticCurveTo(s * 0.5, -0.46, s * -0.1, -0.5);
      c.closePath();
      c.fill();
      c.stroke();
    },
    // Cobarde: cejas de angustia y bufanda
    longaniza(c, lx, ly) {
      const x = lx * 0.14;
      const y = ly * 0.1;
      c.strokeStyle = '#5c2b05';
      c.lineWidth = 0.1;
      c.beginPath();
      c.moveTo(x - 0.52, y - 0.48);
      c.lineTo(x - 0.16, y - 0.66);
      c.moveTo(x + 0.52, y - 0.48);
      c.lineTo(x + 0.16, y - 0.66);
      c.stroke();
      c.fillStyle = '#2f9c62';
      c.strokeStyle = '#114a2b';
      c.lineWidth = 0.05;
      const s = lx > 0 ? -1 : 1;
      c.beginPath();
      c.moveTo(s * 0.28, 0.55);
      c.lineTo(s * 0.62, 0.5);
      c.lineTo(s * 0.68, 0.9);
      c.lineTo(s * 0.38, 0.94);
      c.closePath();
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(-0.72, 0.38);
      c.quadraticCurveTo(0, 0.74, 0.72, 0.38);
      c.lineTo(0.64, 0.6);
      c.quadraticCurveTo(0, 0.96, -0.64, 0.6);
      c.closePath();
      c.fill();
      c.stroke();
    },
    // Guardián del agua: un balde por casco
    jamon(c) {
      c.lineWidth = 0.05;
      c.strokeStyle = '#2d3440';
      c.fillStyle = '#aab6c6';
      c.beginPath();
      c.moveTo(-0.5, -0.5);
      c.lineTo(-0.36, -1);
      c.lineTo(0.36, -1);
      c.lineTo(0.5, -0.5);
      c.quadraticCurveTo(0, -0.4, -0.5, -0.5);
      c.fill();
      c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.55)';
      c.beginPath();
      c.moveTo(-0.32, -0.55);
      c.lineTo(-0.23, -0.95);
      c.lineTo(-0.1, -0.95);
      c.lineTo(-0.15, -0.52);
      c.fill();
      c.lineWidth = 0.11;
      c.strokeStyle = '#6c7a8e';
      c.beginPath();
      c.moveTo(-0.56, -0.5);
      c.quadraticCurveTo(0, -0.39, 0.56, -0.5);
      c.stroke();
      c.save();
      c.translate(0.12, -0.7);
      paintDrop(c, 0.09);
      c.restore();
    },
  };

  // opts.flash (opcional) pinta de blanco al asustado: el susto está por acabarse
  function drawPig(c, id, cx, cy, size, opts) {
    const o = opts || {};
    const t = o.time || 0;
    const mode = o.state || 'normal';
    const look = LOOK[o.dir] || [0, 0];
    const lx = look[0];
    const ly = look[1];
    const scared = mode === 'frightened';
    const flash = scared && !!o.flash;
    const base = scared ? (flash ? '#f1f4ff' : '#3f5fe0') : pigColor(id);
    const line = scared ? (flash ? '#5a6bb0' : '#152461') : shade(base, -0.62);

    c.save();
    c.translate(cx, cy);
    c.scale(size / 2, size / 2);
    c.lineCap = 'round';
    c.lineJoin = 'round';

    if (mode === 'eaten') {
      pigEyes(c, lx, ly, 0.23);
      pigSnout(c, lx, ly, '#ffc4d6', '#7a3350');
      c.restore();
      return;
    }
    if (scared) c.translate(Math.sin(t * 38) * 0.025, 0);

    c.fillStyle = 'rgba(0,0,0,0.35)';
    ellipse(c, 0, 0.9, 0.66, 0.12);
    c.fill();

    // Cola de resorte, del lado contrario a la mirada
    const back = lx > 0 ? -1 : 1;
    c.beginPath();
    for (let i = 0; i <= 18; i++) {
      const a = (i / 18) * TAU * 1.35;
      const px = back * (0.72 + 0.016 * i - Math.sin(a) * 0.09);
      const py = 0.12 - 0.1 * (1 - Math.cos(a)) + Math.sin(t * 9) * 0.0016 * i;
      if (i) c.lineTo(px, py);
      else c.moveTo(px, py);
    }
    c.strokeStyle = line;
    c.lineWidth = 0.16;
    c.stroke();
    c.strokeStyle = shade(base, 0.15);
    c.lineWidth = 0.08;
    c.stroke();

    // Patitas con pezuña
    const step = o.dir ? Math.sin(t * 16) : 0;
    for (const s of [-1, 1]) {
      const lift = Math.max(0, s * step) * 0.13;
      const fx = s * 0.36 + lx * s * step * 0.06;
      c.beginPath();
      c.rect(fx - 0.15, 0.55 - lift, 0.3, 0.24);
      c.fillStyle = shade(base, -0.18);
      c.fill();
      c.lineWidth = 0.05;
      c.strokeStyle = line;
      c.stroke();
      c.beginPath();
      c.moveTo(fx - 0.16, 0.76 - lift);
      c.lineTo(fx + 0.16, 0.76 - lift);
      c.lineTo(fx + 0.18, 0.92 - lift);
      c.lineTo(fx, 0.88 - lift);
      c.lineTo(fx - 0.18, 0.92 - lift);
      c.closePath();
      c.fillStyle = line;
      c.fill();
    }

    // Orejas: caídas si tiene miedo
    for (const s of [-1, 1]) {
      c.save();
      c.translate(s * 0.5, -0.46);
      c.scale(s, 1);
      c.rotate(scared ? 0.95 : Math.sin(t * 8 + s) * 0.05);
      c.beginPath();
      c.moveTo(-0.24, 0.02);
      c.quadraticCurveTo(-0.1, -0.44, 0.24, -0.5);
      c.quadraticCurveTo(0.4, -0.2, 0.2, 0.18);
      c.closePath();
      c.fillStyle = shade(base, -0.12);
      c.fill();
      c.lineWidth = 0.06;
      c.strokeStyle = line;
      c.stroke();
      c.beginPath();
      c.moveTo(-0.06, -0.04);
      c.quadraticCurveTo(0.02, -0.3, 0.2, -0.36);
      c.quadraticCurveTo(0.27, -0.16, 0.14, 0.04);
      c.closePath();
      c.fillStyle = shade(base, -0.38);
      c.fill();
      c.restore();
    }

    // Cuerpo redondo
    ellipse(c, 0, 0.08, 0.8, 0.7);
    const g = c.createRadialGradient(-0.28, -0.3, 0.05, 0, 0.1, 0.92);
    g.addColorStop(0, shade(base, 0.38));
    g.addColorStop(0.45, base);
    g.addColorStop(1, shade(base, -0.28));
    c.fillStyle = g;
    c.fill();
    c.lineWidth = 0.065;
    c.strokeStyle = line;
    c.stroke();

    if (scared) {
      const ink = flash ? '#d8344c' : '#ffe3c2';
      // Ojos chiquitos y muy abiertos
      for (const s of [-1, 1]) {
        ellipse(c, s * 0.28, -0.22, 0.13, 0.15);
        c.fillStyle = flash ? '#5a6bb0' : '#fff';
        c.fill();
        ellipse(c, s * 0.28 + lx * 0.04, -0.21 + ly * 0.04, 0.05, 0.06);
        c.fillStyle = flash ? '#fff' : '#152461';
        c.fill();
      }
      ellipse(c, 0, 0.08, 0.24, 0.16);
      c.fillStyle = flash ? '#ffffff' : '#7d97ff';
      c.fill();
      c.strokeStyle = line;
      c.lineWidth = 0.05;
      c.stroke();
      c.fillStyle = line;
      ellipse(c, -0.09, 0.08, 0.04, 0.07);
      c.fill();
      ellipse(c, 0.09, 0.08, 0.04, 0.07);
      c.fill();
      // Boca temblorosa
      c.beginPath();
      for (let i = 0; i <= 16; i++) {
        const mx = -0.42 + (0.84 * i) / 16;
        const my = 0.44 + Math.sin(i * 1.55 + t * 14) * 0.06;
        if (i) c.lineTo(mx, my);
        else c.moveTo(mx, my);
      }
      c.strokeStyle = ink;
      c.lineWidth = 0.085;
      c.stroke();
      // Sudor que resbala
      for (const s of [-1, 1]) {
        const k = (t * 1.4 + (s > 0 ? 0.5 : 0)) % 1;
        c.save();
        c.globalAlpha *= 1 - k * k;
        c.translate(s * (0.66 + k * 0.2), -0.42 + k * 0.5);
        paintDrop(c, 0.1);
        c.restore();
      }
    } else {
      // Boca, hocico, ojos y rasgos
      c.beginPath();
      c.arc(lx * 0.24, 0.3 + ly * 0.1, 0.27, 0.25 * Math.PI, 0.75 * Math.PI);
      c.strokeStyle = line;
      c.lineWidth = 0.07;
      c.stroke();
      pigEyes(c, lx, ly, 0.21);
      pigSnout(c, lx, ly, shade(base, 0.45), line);
      if (PIG_EXTRAS[id]) PIG_EXTRAS[id](c, lx, ly);
    }
    c.restore();
  }

  // ---------- Patata ----------
  // Silueta con bultos, en unidades de medio tamaño
  function potatoPath(c) {
    c.beginPath();
    c.moveTo(-0.1, -0.76);
    c.bezierCurveTo(0.24, -0.86, 0.56, -0.66, 0.6, -0.34);
    c.bezierCurveTo(0.62, -0.14, 0.76, 0.02, 0.73, 0.3);
    c.bezierCurveTo(0.7, 0.62, 0.38, 0.77, 0.06, 0.74);
    c.bezierCurveTo(-0.22, 0.8, -0.62, 0.7, -0.72, 0.36);
    c.bezierCurveTo(-0.8, 0.1, -0.62, -0.06, -0.62, -0.28);
    c.bezierCurveTo(-0.62, -0.56, -0.38, -0.7, -0.1, -0.76);
    c.closePath();
  }

  function potatoSprout(c, sway) {
    c.save();
    c.translate(-0.02, -0.74);
    c.rotate(sway);
    c.strokeStyle = '#3c7a2a';
    c.lineWidth = 0.09;
    c.beginPath();
    c.moveTo(0, 0.04);
    c.quadraticCurveTo(-0.03, -0.1, 0.02, -0.2);
    c.stroke();
    c.lineWidth = 0.035;
    c.strokeStyle = '#2c6420';
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(0.02, -0.17);
      c.quadraticCurveTo(s * 0.1, -0.4, s * 0.34, -0.34);
      c.quadraticCurveTo(s * 0.28, -0.12, 0.02, -0.17);
      c.fillStyle = s < 0 ? '#6cc244' : '#8ddc5b';
      c.fill();
      c.stroke();
    }
    c.restore();
  }

  // cx, cy es el punto del suelo donde está la patata; la altura z la levanta desde ahí
  function drawPotato(c, cx, cy, size, opts) {
    const o = opts || {};
    const t = o.time || 0;
    const z = clamp(o.z || 0, 0, 1);
    const dead = clamp(o.dying || 0, 0, 1);
    const dying = dead > 0;
    const look = LOOK[o.facing] || LOOK.right;
    const lx = look[0];
    const ly = look[1];
    const moving = !!o.moving && !dying;
    const cycle = moving ? t * 15 : 0;

    c.save();
    c.translate(cx, cy);
    c.scale(size / 2, size / 2);
    c.lineCap = 'round';
    c.lineJoin = 'round';

    const flat = ramp(dead, 0.45, 0.85); // cuánto se aplastó
    c.fillStyle = 'rgba(0,0,0,' + (0.42 - 0.17 * z) + ')';
    ellipse(c, 0, 0.88, 0.64 * (1 - 0.45 * z) * (1 + flat * 0.3), 0.13 * (1 - 0.4 * z));
    c.fill();

    // 0,9 casillas de altura (el tamaño del juego equivale a 1,55 casillas)
    c.translate(0, -z * ((0.9 * TILE * 2) / POTATO_SIZE));
    const grow = 1 + 0.16 * z;
    c.scale(grow, grow);

    if (dying) {
      if (dead < 0.45) c.translate(Math.sin(dead * 130) * 0.05, 0);
      c.translate(0, 0.86);
      c.scale(1 + flat * 0.35, 1 - flat * 0.8);
      c.translate(0, -0.86);
    } else if (moving) {
      // Bamboleo al trotar
      c.translate(0, -Math.abs(Math.sin(cycle)) * 0.05);
      c.rotate(Math.sin(cycle) * 0.05);
    }

    // Piececitos
    const swing = Math.sin(cycle);
    for (const s of [-1, 1]) {
      const lift = moving && !z ? Math.max(0, s * swing) * 0.16 : 0;
      const fx = s * 0.29 + lx * (z ? -0.08 : s * swing * 0.14);
      const fy = 0.82 - lift + (z ? 0.05 : 0);
      c.strokeStyle = '#7a4a1c';
      c.lineWidth = 0.13;
      c.beginPath();
      c.moveTo(s * 0.27, 0.62);
      c.lineTo(fx, fy - 0.02);
      c.stroke();
      ellipse(c, fx + lx * 0.07, fy, 0.18, 0.1, z ? s * 0.4 : 0);
      c.fillStyle = '#a5642a';
      c.fill();
      c.lineWidth = 0.045;
      c.strokeStyle = '#4c2a0d';
      c.stroke();
    }
    // Bracitos, en alto durante el salto
    c.strokeStyle = '#8a5520';
    c.lineWidth = 0.12;
    for (const s of [-1, 1]) {
      const up = dying ? 0.3 : z;
      c.beginPath();
      c.moveTo(s * 0.62, 0.16);
      c.lineTo(s * (0.86 + 0.04 * up), 0.3 - 0.52 * up + (moving ? s * swing * 0.09 : 0));
      c.stroke();
    }

    potatoSprout(c, dying ? flat * 0.6 : Math.sin(t * 5) * 0.08 - lx * (moving ? 0.16 : 0));

    // Piel
    potatoPath(c);
    const g = c.createRadialGradient(-0.24, -0.36, 0.06, 0, 0.05, 0.98);
    g.addColorStop(0, '#f8d488');
    g.addColorStop(0.45, '#dca04a');
    g.addColorStop(1, '#a5672a');
    c.fillStyle = g;
    c.fill();
    // Manchas de papa
    c.save();
    c.clip();
    c.fillStyle = 'rgba(122,72,26,0.6)';
    const spots = [[-0.46, 0.3, 0.07], [0.48, 0.48, 0.07], [-0.1, 0.62, 0.055], [-0.38, -0.44, 0.05], [0.34, -0.6, 0.05], [-0.58, 0.02, 0.04], [0.6, 0.12, 0.04]];
    for (const s of spots) {
      ellipse(c, s[0], s[1], s[2] * 1.4, s[2] * 0.8, 0.4);
      c.fill();
    }
    // Al morir se pela de arriba abajo y queda la pulpa
    const peel = ramp(dead, 0.15, 0.6);
    if (peel > 0) {
      const edge = -0.9 + 1.8 * peel;
      c.beginPath();
      c.moveTo(-1, -1);
      c.lineTo(1, -1);
      for (let i = 0; i <= 12; i++) c.lineTo(1 - i / 6, edge + Math.sin(i * 1.7) * 0.08);
      c.closePath();
      c.fillStyle = '#fbeeb0';
      c.fill();
      c.lineWidth = 0.05;
      c.strokeStyle = '#e3c873';
      c.stroke();
    }
    c.restore();
    potatoPath(c);
    c.lineWidth = 0.065;
    c.strokeStyle = peel > 0.6 ? '#b08a3c' : '#5b3412';
    c.stroke();

    // Cara, desplazada hacia donde mira pero siempre derecha
    const fx = lx * 0.2;
    const fy = ly * 0.13;
    if (dead > 0.3) {
      c.strokeStyle = '#4a2a10';
      c.lineWidth = 0.09;
      c.beginPath();
      for (const s of [-1, 1]) {
        const ex = fx + s * 0.23;
        c.moveTo(ex - 0.11, -0.32);
        c.lineTo(ex + 0.11, -0.1);
        c.moveTo(ex + 0.11, -0.32);
        c.lineTo(ex - 0.11, -0.1);
      }
      c.stroke();
      ellipse(c, fx, 0.22, 0.13, 0.15);
      c.fillStyle = '#5c1a1a';
      c.fill();
    } else {
      const wide = dying ? 1.25 : 1 + 0.12 * z;
      for (const s of [-1, 1]) {
        const ex = fx + s * 0.22;
        const ey = -0.22 + fy;
        // El ojo más lejano se ve un poco más angosto
        const rx = 0.175 * wide * (lx && s !== lx ? 1 : lx ? 0.86 : 1);
        ellipse(c, ex, ey, rx, 0.215 * wide);
        c.fillStyle = '#fff';
        c.fill();
        c.lineWidth = 0.045;
        c.strokeStyle = '#4a2a10';
        c.stroke();
        const p = dying ? 0.055 : 0.1;
        const px = ex + lx * 0.065;
        const py = ey + ly * 0.09;
        ellipse(c, px, py, p, p * 1.2);
        c.fillStyle = '#24130a';
        c.fill();
        ellipse(c, px - 0.03, py - 0.045, p * 0.34, p * 0.34);
        c.fillStyle = '#fff';
        c.fill();
      }
      // Boca: se abre y se cierra al andar
      const chew = moving ? 0.5 + 0.5 * Math.sin(t * 18) : 0;
      const open = dying ? 1 : Math.max(z * 0.8, chew);
      const mx = fx + lx * 0.1;
      const my = 0.24 + fy * 0.9;
      if (open < 0.12) {
        c.beginPath();
        c.arc(mx, my - 0.1, 0.2, 0.18 * Math.PI, 0.82 * Math.PI);
        c.lineWidth = 0.075;
        c.strokeStyle = '#4a2010';
        c.stroke();
      } else {
        const mh = 0.05 + 0.19 * open;
        ellipse(c, mx, my + 0.02, 0.23, mh);
        c.fillStyle = '#5c1414';
        c.fill();
        c.save();
        c.clip();
        ellipse(c, mx, my + 0.05 + mh * 0.75, 0.16, mh * 0.6);
        c.fillStyle = '#f0776f';
        c.fill();
        c.restore();
        ellipse(c, mx, my + 0.02, 0.23, mh);
        c.lineWidth = 0.05;
        c.strokeStyle = '#4a2010';
        c.stroke();
      }
      // Mejillas
      c.fillStyle = 'rgba(240,110,70,0.38)';
      for (const s of [-1, 1]) {
        if (s === lx) continue;
        ellipse(c, fx + s * 0.42, 0.08 + fy, 0.1, 0.065);
        c.fill();
      }
    }
    c.restore();

    // Tiras de cáscara que saltan
    if (dead > 0.15 && dead < 1) {
      c.save();
      c.translate(cx, cy);
      c.scale(size / 2, size / 2);
      c.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const k = ramp(dead, 0.15 + i * 0.06, 0.62 + i * 0.06);
        if (k <= 0 || k >= 1) continue;
        const s = i % 2 ? 1 : -1;
        c.save();
        c.globalAlpha *= 1 - k * k * k;
        c.translate(s * (0.45 + k * (0.55 + i * 0.09)), -0.5 + i * 0.12 - k * 1.5 + k * k * 2.1);
        c.rotate(s * k * 5 + i);
        c.beginPath();
        c.arc(0, 0, 0.21, 0, Math.PI * 1.25);
        c.strokeStyle = '#5b3412';
        c.lineWidth = 0.17;
        c.stroke();
        c.strokeStyle = i % 3 ? '#c98a3c' : '#f3dc92';
        c.lineWidth = 0.1;
        c.stroke();
        c.restore();
      }
      c.restore();
    }
  }

  // ---------- Cuadro completo ----------
  function init(cv) {
    canvas = cv;
    ctx = cv.getContext('2d');
    // Tamaño lógico por defecto; si el CSS de la página impone otro, se pinta a esa resolución
    cv.style.width = W + 'px';
    cv.style.height = H + 'px';
    const shown = cv.getBoundingClientRect().width || W;
    scale = clamp(((root.devicePixelRatio || 1) * shown) / W, 1, 3);
    cv.width = Math.round(W * scale);
    cv.height = Math.round(H * scale);

    const hedge = tracePath((x, y) => isWall(x, y) && !inPen(x, y), 0.29, 0.42);
    const pen = tracePath((x, y) => isWall(x, y) && inPen(x, y), 0.29, 0.25);
    const background = (flash) =>
      makeLayer(W, H, scale, (c) => {
        paintSoil(c);
        paintHedge(c, hedge, flash);
        paintPen(c, pen, flash);
      });
    const s = scale;
    cache = {
      pigs: [],
      normal: background(false),
      flash: background(true),
      drops: makeLayer(W, H, scale, () => {}),
      drop: makeLayer(TILE * 1.2, TILE * 1.2, s, (c) => {
        c.translate(TILE * 0.6, TILE * 0.6 + 1.2);
        paintDrop(c, 3.5);
      }),
      jug: makeLayer(TILE * 1.5, TILE * 1.5, s * 1.5, (c) => {
        c.translate(TILE * 0.75, TILE * 0.75);
        paintJug(c);
      }),
      glow: makeLayer(TILE * 2, TILE * 2, s, (c) => {
        const g = c.createRadialGradient(TILE, TILE, 0, TILE, TILE, TILE);
        g.addColorStop(0, 'rgba(110,205,255,0.6)');
        g.addColorStop(1, 'rgba(110,205,255,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, TILE * 2, TILE * 2);
      }),
      // Sombra en las bocas del túnel, para que nadie aparezca de golpe
      tunnel: makeLayer(W, TILE * 1.6, s, (c) => {
        for (const side of [0, 1]) {
          const x0 = side ? W : 0;
          const x1 = side ? W - TILE * 1.4 : TILE * 1.4;
          const g = c.createLinearGradient(x0, 0, x1, 0);
          g.addColorStop(0, 'rgba(18,12,8,1)');
          g.addColorStop(0.3, 'rgba(18,12,8,0.9)');
          g.addColorStop(1, 'rgba(18,12,8,0)');
          c.fillStyle = g;
          c.fillRect(Math.min(x0, x1), 0, TILE * 1.4, TILE * 1.6);
        }
      }),
    };
  }

  // Cada chancho tiene su propio sprite, que se repinta 20 veces por segundo (o si cambia de
  // aspecto) y no en cada cuadro: el movimiento sigue fluido y cuesta un tercio.
  const SPRITE = PIG_SIZE * 1.4;
  function drawPigSprite(c, pig, i, time, flash) {
    const mode = pig.state;
    const key = pig.id + mode + pig.dir + (flash && mode === 'frightened') + Math.floor(time * 20 + i * 0.2);
    const s = cache.pigs[i] || (cache.pigs[i] = { key: '', cv: makeLayer(SPRITE, SPRITE, scale, () => {}) });
    if (s.key !== key) {
      const sc = s.cv.getContext('2d');
      sc.clearRect(0, 0, SPRITE + 1, SPRITE + 1);
      drawPig(sc, pig.id, SPRITE / 2, SPRITE / 2, PIG_SIZE, { state: mode, dir: pig.dir, time, flash });
      s.key = key;
    }
    const w = s.cv.width / scale;
    c.drawImage(s.cv, (pig.x + 0.5) * TILE - SPRITE / 2, (pig.y + 0.5) * TILE - SPRITE / 2, w, w);
  }

  function drawPopups(c, popups) {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    for (const p of popups) {
      const k = clamp(p.t || 0, 0, 1);
      const x = clamp((p.x + 0.5) * TILE, TILE, W - TILE);
      const y = (p.y + 0.5) * TILE - k * TILE * 1.3;
      const pop = 1 + 0.35 * (1 - ramp(k, 0, 0.18));
      c.globalAlpha = 1 - ramp(k, 0.55, 1);
      c.font = '800 ' + Math.round(16 * pop) + 'px "Trebuchet MS", system-ui, sans-serif';
      c.lineWidth = 4;
      c.strokeStyle = '#1a0d06';
      c.strokeText(p.text, x, y);
      c.fillStyle = '#ffe066';
      c.fillText(p.text, x, y);
    }
    c.globalAlpha = 1;
  }

  function draw(state) {
    if (!ctx) return;
    const c = ctx;
    const time = state.time || 0;
    const phase = state.phase;
    const phaseT = state.phaseT || 0;
    const over = phase === 'gameover';
    const dying = phase === 'dying';
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.globalAlpha = 1;

    const flashWalls = phase === 'levelclear' && Math.floor(phaseT * 5) % 2 === 1;
    c.drawImage(flashWalls ? cache.flash : cache.normal, 0, 0, W, H);
    if (state.water) drawWater(c, state);

    const p = state.player;
    const potato = () => {
      if (!p) return;
      drawPotato(c, (p.x + 0.5) * TILE, (p.y + 0.5) * TILE, POTATO_SIZE, {
        facing: p.facing,
        z: p.z,
        time,
        moving: p.moving && !state.paused && (phase === 'playing' || phase === 'title'),
        // En 'gameover' queda el puré en el suelo
        dying: over ? 1 : dying ? clamp(phaseT / DYING_TIME, 0.001, 1) : 0,
      });
    };

    const airborne = !!p && (p.jumping || p.z > 0);
    if (!airborne) potato();
    if (!dying && !over && phase !== 'levelclear') {
      const frightT = state.frightT || 0;
      const flash = frightT < FLASH_TIME && Math.floor(frightT * 6) % 2 === 1;
      (state.pigs || []).forEach((pig, i) => drawPigSprite(c, pig, i, time, flash));
    }
    if (airborne) potato();

    c.drawImage(cache.tunnel, 0, (PP.maze.TUNNEL_ROW - 0.3) * TILE, W, TILE * 1.6);
    if (state.popups && state.popups.length) drawPopups(c, state.popups);
  }

  PP.render = { TILE, init, draw, drawPig, drawPotato };
  if (typeof module !== 'undefined') module.exports = PP;
})(typeof window !== 'undefined' ? window : globalThis);
