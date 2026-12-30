// Mapa de PacPotato: 28x31 casillas, estilo Pac-Man.
// # muro | . gota de agua | o bidón de agua | - puerta del chiquero | espacio = pasillo
(function (root) {
  'use strict';
  const PP = (root.PP = root.PP || {});

  const LAYOUT = [
    '############################',
    '#............##............#',
    '#.####.#####.##.#####.####.#',
    '#o####.#####.##.#####.####o#',
    '#.####.#####.##.#####.####.#',
    '#..........................#',
    '#.####.##.########.##.####.#',
    '#.####.##.########.##.####.#',
    '#......##....##....##......#',
    '######.##### ## #####.######',
    '######.##### ## #####.######',
    '######.##          ##.######',
    '######.## ###--### ##.######',
    '######.## #      # ##.######',
    '      .   #      #   .      ',
    '######.## #      # ##.######',
    '######.## ######## ##.######',
    '######.##          ##.######',
    '######.## ######## ##.######',
    '######.## ######## ##.######',
    '#............##............#',
    '#.####.#####.##.#####.####.#',
    '#.####.#####.##.#####.####.#',
    '#o..##.......  .......##..o#',
    '###.##.##.########.##.##.###',
    '###.##.##.########.##.##.###',
    '#......##....##....##......#',
    '#.##########.##.##########.#',
    '#.##########.##.##########.#',
    '#..........................#',
    '############################',
  ];
  const COLS = 28;
  const ROWS = 31;
  const TUNNEL_ROW = 14;

  // Carácter estático del mapa. Fuera del mapa todo es muro, salvo el túnel.
  function charAt(x, y) {
    if (y < 0 || y >= ROWS) return '#';
    if (x < 0 || x >= COLS) return y === TUNNEL_ROW ? ' ' : '#';
    return LAYOUT[y][x];
  }

  // ¿Se puede caminar? La puerta y el interior del chiquero cuentan como cerrados.
  function isOpen(x, y) {
    const c = charAt(x, y);
    if (c === '#' || c === '-') return false;
    return !(x >= 11 && x <= 16 && y >= 13 && y <= 15);
  }

  // Mapa mutable de agua: Map "x,y" -> 'drop' | 'jug'
  function createWater() {
    const water = new Map();
    LAYOUT.forEach((row, y) => {
      for (let x = 0; x < COLS; x++) {
        if (row[x] === '.') water.set(x + ',' + y, 'drop');
        if (row[x] === 'o') water.set(x + ',' + y, 'jug');
      }
    });
    return water;
  }

  PP.maze = {
    LAYOUT, COLS, ROWS, TUNNEL_ROW,
    PLAYER_START: { x: 13.5, y: 23 },
    HOUSE_EXIT: { x: 13.5, y: 11 },
    HOUSE_CENTER: { x: 13.5, y: 14 },
    charAt, isOpen, createWater,
  };
  if (typeof module !== 'undefined') module.exports = PP;
})(typeof window !== 'undefined' ? window : globalThis);
