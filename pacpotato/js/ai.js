// Inteligencia de los 5 chanchos: a dónde quiere ir cada uno y qué dirección toma.
// Todo son funciones puras: leen el estado del juego y nunca lo modifican.
(function (root) {
  'use strict';
  if (typeof module !== 'undefined' && typeof require === 'function') require('./maze.js');
  const PP = (root.PP = root.PP || {});

  const PIGS = [
    { id: 'chicharron', name: 'Chicharrón', color: '#ff5a4f', corner: { x: 26, y: 1 }, releaseAt: 0,
      trait: 'Cazador: va directo hacia ti.' },
    { id: 'rosita', name: 'Rosita', color: '#ff9ecb', corner: { x: 1, y: 1 }, releaseAt: 3,
      trait: 'Emboscadora: te espera más adelante.' },
    { id: 'tocino', name: 'Tocino', color: '#4fd0e8', corner: { x: 26, y: 29 }, releaseAt: 6,
      trait: 'Pinza: te encierra junto a Chicharrón.' },
    { id: 'longaniza', name: 'Longaniza', color: '#ffa63d', corner: { x: 1, y: 29 }, releaseAt: 10,
      trait: 'Cobarde: te sigue, pero de cerca huye.' },
    { id: 'jamon', name: 'Jamón', color: '#a77bff', corner: { x: 13, y: 29 }, releaseAt: 14,
      trait: 'Guardián: vigila el agua que te falta.' },
  ];

  // El orden es también el de desempate.
  const DIRS = ['up', 'left', 'down', 'right'];
  const DELTA = {
    up: { x: 0, y: -1 }, left: { x: -1, y: 0 }, down: { x: 0, y: 1 }, right: { x: 1, y: 0 },
  };
  const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const EATEN_TARGET = { x: 13, y: 11 };
  const SHY_DISTANCE = 8;
  const GUARD_DISTANCE = 5;

  const tileOf = (p) => ({ x: Math.round(p.x), y: Math.round(p.y) });
  const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

  // Casilla situada n pasos por delante de la patata.
  function ahead(player, n) {
    const d = DELTA[player.dir || player.facing] || DELTA.left;
    const t = tileOf(player);
    return { x: t.x + d.x * n, y: t.y + d.y * n };
  }

  // Agua más cercana a la patata; mientras queden bidones, solo cuentan ellos.
  function waterToGuard(water, player) {
    let best = null;
    let bestIsJug = false;
    let bestD = Infinity;
    for (const [key, kind] of water) {
      const isJug = kind === 'jug';
      if (bestIsJug && !isJug) continue;
      const [x, y] = key.split(',').map(Number);
      const d = dist2({ x, y }, player);
      if ((isJug && !bestIsJug) || d < bestD) {
        best = { x, y };
        bestIsJug = isJug;
        bestD = d;
      }
    }
    return best;
  }

  const CHASE = {
    chicharron: (pig, state) => tileOf(state.player),
    rosita: (pig, state) => ahead(state.player, 4),
    tocino(pig, state) {
      const pivot = ahead(state.player, 2);
      const partner = state.pigs.find((p) => p.id === 'chicharron');
      if (!partner) return pivot;
      const c = tileOf(partner);
      return { x: 2 * pivot.x - c.x, y: 2 * pivot.y - c.y };
    },
    longaniza: (pig, state) =>
      dist2(pig, state.player) < SHY_DISTANCE ** 2 ? cornerOf(pig) : tileOf(state.player),
    jamon(pig, state) {
      const attack = dist2(pig, state.player) < GUARD_DISTANCE ** 2;
      // Sin agua que cuidar, también ataca.
      return (!attack && waterToGuard(state.water, state.player)) || tileOf(state.player);
    },
  };

  function cornerOf(pig) {
    const { x, y } = PIGS.find((p) => p.id === pig.id).corner;
    return { x, y };
  }

  function target(pig, state) {
    if (pig.state === 'eaten') return { x: EATEN_TARGET.x, y: EATEN_TARGET.y };
    if (state.mode === 'scatter') return cornerOf(pig);
    return CHASE[pig.id](pig, state);
  }

  // Casilla vecina; en los bordes del túnel (-1 y 28) se pasa al otro lado.
  function step(tile, dir) {
    let x = tile.x + DELTA[dir].x;
    if (x < -1) x = PP.maze.COLS;
    else if (x > PP.maze.COLS) x = -1;
    return { x, y: tile.y + DELTA[dir].y };
  }

  // Devuelve null solo si la casilla no tiene ninguna salida (p. ej. dentro del chiquero).
  function chooseDir(pig, state, rng = Math.random) {
    const here = tileOf(pig);
    const open = DIRS.filter((d) => {
      const n = step(here, d);
      return PP.maze.isOpen(n.x, n.y);
    });
    const forward = open.filter((d) => d !== OPPOSITE[pig.dir]);
    const options = forward.length ? forward : open;
    if (options.length <= 1) return options[0] || null;

    if (pig.state === 'frightened') {
      return options[Math.min(options.length - 1, Math.floor(rng() * options.length))];
    }

    const goal = target(pig, state);
    let best = null;
    let bestD = Infinity;
    for (const d of options) {
      const dist = dist2(step(here, d), goal);
      if (dist < bestD) {
        best = d;
        bestD = dist;
      }
    }
    return best;
  }

  PP.ai = { PIGS, target, chooseDir };
  if (typeof module !== 'undefined') module.exports = PP;
})(typeof window !== 'undefined' ? window : globalThis);
