// Motor de PacPotato: reglas puras, sin DOM. Ver docs/ARCHITECTURE.md.
(function (root) {
  'use strict';
  if (typeof module !== 'undefined' && typeof require !== 'undefined') {
    require('./maze.js');
    require('./ai.js');
  }
  const PP = (root.PP = root.PP || {});
  const maze = PP.maze;

  const JUMP_TIME = 0.45;
  const JUMP_COOLDOWN = 1;
  const READY_TIME = 2;
  const DYING_TIME = 1.6;
  const CLEAR_TIME = 2;
  const HIT_DISTANCE = 0.7;
  const START_LIVES = 3;
  const EXTRA_LIFE_AT = 10000;
  const DROP_POINTS = 10;
  const JUG_POINTS = 50;
  const DODGE_POINTS = 100;

  // Velocidades en casillas por segundo
  const PLAYER_SPEED = 7.6;
  const JUMP_BOOST = 1.3;
  const EATEN_SPEED = 16;
  const HOUSE_SPEED = 4;

  const VEC = {
    up: { x: 0, y: -1 },
    left: { x: -1, y: 0 },
    down: { x: 0, y: 1 },
    right: { x: 1, y: 0 },
  };
  const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

  // Alternancia patrulla/persecución: [modo, segundos]
  const MODE_PLAN = [
    ['scatter', 6], ['chase', 20], ['scatter', 6], ['chase', 20],
    ['scatter', 4], ['chase', Infinity],
  ];

  const pigSpeed = (level) => Math.min(6.2 + (level - 1) * 0.3, 8);
  const frightTime = (level) => Math.max(7 - (level - 1) * 0.7, 2.5);

  function create(options) {
    const state = {
      phase: 'title', paused: false, phaseT: 0, time: 0,
      score: 0, best: (options && options.best) || 0, lives: START_LIVES, level: 1,
      mode: 'scatter', frightT: 0,
      water: maze.createWater(), waterTotal: 0,
      player: null, pigs: [], popups: [], events: [],
      // Internos del motor
      roundT: 0, modeIndex: 0, modeT: 0, pigCombo: 0, extraLifeGiven: false, dodged: new Set(),
    };
    state.waterTotal = state.water.size;
    placeActors(state);
    return state;
  }

  function placeActors(state) {
    const start = maze.PLAYER_START;
    state.player = {
      x: start.x, y: start.y, dir: null, nextDir: null, facing: 'left', moving: false,
      jumping: false, z: 0, jumpT: 0, cooldown: 0,
    };
    let slot = 0;
    state.pigs = PP.ai.PIGS.map((def, i) => {
      if (i === 0) {
        return { id: def.id, x: maze.HOUSE_EXIT.x, y: maze.HOUSE_EXIT.y, dir: 'left', state: 'normal' };
      }
      const x = [12, 13, 14, 15][slot++ % 4];
      return { id: def.id, x, y: maze.HOUSE_CENTER.y, dir: 'up', state: 'house' };
    });
    state.mode = MODE_PLAN[0][0];
    state.modeIndex = 0;
    state.modeT = 0;
    state.roundT = 0;
    state.frightT = 0;
    state.pigCombo = 0;
    state.popups = [];
    state.dodged.clear();
  }

  function setPhase(state, phase) {
    state.phase = phase;
    state.phaseT = 0;
  }

  function start(state) {
    state.score = 0;
    state.lives = START_LIVES;
    state.level = 1;
    state.extraLifeGiven = false;
    state.paused = false;
    state.water = maze.createWater();
    placeActors(state);
    setPhase(state, 'ready');
    state.events.push('start');
  }

  function setDir(state, dir) {
    if (!VEC[dir] || state.paused) return;
    if (state.phase === 'playing' || state.phase === 'ready') state.player.nextDir = dir;
  }

  function jump(state) {
    const p = state.player;
    if (state.phase !== 'playing' || state.paused || p.jumping || p.cooldown > 0) return false;
    p.jumping = true;
    p.jumpT = 0;
    p.cooldown = JUMP_COOLDOWN;
    state.dodged.clear();
    state.events.push('jump');
    return true;
  }

  function togglePause(state) {
    if (state.phase === 'playing' || state.phase === 'ready') state.paused = !state.paused;
    return state.paused;
  }

  function addScore(state, points) {
    state.score += points;
    if (state.score > state.best) state.best = state.score;
    if (!state.extraLifeGiven && state.score >= EXTRA_LIFE_AT) {
      state.extraLifeGiven = true;
      state.lives++;
      state.events.push('extralife');
    }
  }

  function popup(state, x, y, text) {
    state.popups.push({ x, y, text: String(text), t: 0 });
  }

  const canGo = (x, y, dir) => maze.isOpen(x + VEC[dir].x, y + VEC[dir].y);
  const atCenter = (a) => Number.isInteger(a.x) && Number.isInteger(a.y);

  // Avanza `dist` casillas, parando en cada centro para que `decide` elija la dirección.
  function advance(actor, dist, decide, onTile) {
    if (atCenter(actor)) actor.dir = decide(actor);
    while (dist > 0 && actor.dir) {
      const v = VEC[actor.dir];
      const axis = v.x ? 'x' : 'y';
      const sign = v.x || v.y;
      const next = sign > 0 ? Math.floor(actor[axis]) + 1 : Math.ceil(actor[axis]) - 1;
      const gap = Math.abs(next - actor[axis]);
      if (dist < gap - 1e-9) {
        actor[axis] += sign * dist;
        return;
      }
      dist -= gap;
      actor[axis] = next;
      if (actor.x < 0 && actor.dir === 'left') actor.x = maze.COLS;
      else if (actor.x >= maze.COLS && actor.dir === 'right') actor.x = -1;
      if (onTile) onTile(actor);
      actor.dir = decide(actor);
    }
  }

  function updatePlayer(state, dt) {
    const p = state.player;
    p.cooldown = Math.max(0, p.cooldown - dt);
    if (p.jumping) {
      p.jumpT = Math.min(1, p.jumpT + dt / JUMP_TIME);
      p.z = 4 * p.jumpT * (1 - p.jumpT);
      if (p.jumpT >= 1) {
        p.jumping = false;
        p.jumpT = 0;
        p.z = 0;
        state.events.push('land');
      }
    }

    // Entre dos casillas solo se puede seguir o dar media vuelta
    if (!atCenter(p) && p.nextDir) {
      const horizontal = VEC[p.nextDir].x !== 0;
      const canStart = !p.dir && horizontal && Number.isInteger(p.y);
      if (canStart || p.nextDir === OPPOSITE[p.dir]) p.dir = p.nextDir;
    }

    const speed = PLAYER_SPEED * (p.jumping ? JUMP_BOOST : 1);
    advance(p, speed * dt, (a) => {
      if (a.nextDir && canGo(a.x, a.y, a.nextDir)) return a.nextDir;
      return a.dir && canGo(a.x, a.y, a.dir) ? a.dir : null;
    }, () => drink(state));

    p.moving = !!p.dir;
    if (p.dir) p.facing = p.dir;
  }

  function drink(state) {
    const p = state.player;
    const key = p.x + ',' + p.y;
    const kind = state.water.get(key);
    if (!kind) return;
    state.water.delete(key);
    if (kind === 'drop') {
      addScore(state, DROP_POINTS);
      state.events.push('drop');
      return;
    }
    addScore(state, JUG_POINTS);
    state.events.push('jug');
    state.frightT = frightTime(state.level);
    state.pigCombo = 0;
    for (const pig of state.pigs) {
      if (pig.state !== 'normal') continue;
      pig.state = 'frightened';
      turnAround(pig);
    }
  }

  function turnAround(pig) {
    if (pig.dir && !atCenter(pig)) pig.dir = OPPOSITE[pig.dir];
  }

  function updateMode(state, dt) {
    if (state.frightT > 0) {
      state.frightT = Math.max(0, state.frightT - dt);
      if (state.frightT === 0) {
        for (const pig of state.pigs) if (pig.state === 'frightened') pig.state = 'normal';
      }
      return; // el susto congela el plan de persecución
    }
    state.modeT += dt;
    if (state.modeT < MODE_PLAN[state.modeIndex][1]) return;
    state.modeT = 0;
    state.modeIndex++;
    state.mode = MODE_PLAN[state.modeIndex][0];
    for (const pig of state.pigs) if (pig.state === 'normal') turnAround(pig);
  }

  function approach(actor, axis, goal, dist) {
    const gap = goal - actor[axis];
    if (Math.abs(gap) <= dist) actor[axis] = goal;
    else actor[axis] += Math.sign(gap) * dist;
    return actor[axis] === goal;
  }

  // El chiquero no usa la cuadrícula: se entra y sale por la puerta en línea recta.
  function leaveHouse(pig, dist) {
    const exit = maze.HOUSE_EXIT;
    if (pig.x !== exit.x) {
      pig.dir = pig.x < exit.x ? 'right' : 'left';
      approach(pig, 'x', exit.x, dist);
      return;
    }
    pig.dir = 'up';
    if (approach(pig, 'y', exit.y, dist)) {
      pig.state = 'normal';
      pig.dir = Math.random() < 0.5 ? 'left' : 'right';
    }
  }

  function returnHome(state, pig, dist) {
    const exit = maze.HOUSE_EXIT;
    if (pig.entering) {
      pig.dir = 'down';
      if (approach(pig, 'y', maze.HOUSE_CENTER.y, dist)) {
        pig.entering = false;
        pig.state = 'leaving';
      }
      return;
    }
    const nearDoor = pig.y === exit.y && Math.abs(pig.x - exit.x) <= 0.5 + 1e-9;
    if (nearDoor) {
      if (approach(pig, 'x', exit.x, dist)) pig.entering = true;
      return;
    }
    // Se detiene junto a la puerta aunque el paso sea largo
    let stop = false;
    advance(pig, dist, (a) => {
      if (a.y === exit.y && Math.abs(a.x - exit.x) <= 0.5) stop = true;
      return stop ? null : PP.ai.chooseDir(a, state);
    });
  }

  function updatePig(state, pig, index, dt) {
    if (pig.state === 'house') {
      pig.y = maze.HOUSE_CENTER.y + Math.sin(state.roundT * 5 + index) * 0.35;
      pig.dir = Math.cos(state.roundT * 5 + index) > 0 ? 'down' : 'up';
      if (state.roundT >= PP.ai.PIGS[index].releaseAt) pig.state = 'leaving';
      return;
    }
    if (pig.state === 'leaving') return leaveHouse(pig, HOUSE_SPEED * dt);
    if (pig.state === 'eaten') return returnHome(state, pig, EATEN_SPEED * dt);

    let speed = pigSpeed(state.level);
    const inTunnel = pig.y === maze.TUNNEL_ROW && (pig.x < 5 || pig.x > 22);
    if (pig.state === 'frightened') speed *= 0.6;
    else if (inTunnel) speed *= 0.6;
    advance(pig, speed * dt, (a) => PP.ai.chooseDir(a, state));
  }

  function checkHits(state) {
    const p = state.player;
    for (const pig of state.pigs) {
      if (pig.state !== 'normal' && pig.state !== 'frightened') continue;
      if (Math.hypot(pig.x - p.x, pig.y - p.y) > HIT_DISTANCE) continue;
      if (p.jumping) {
        // Saltar por encima de un chancho peligroso da puntos, una vez por salto
        if (pig.state === 'normal' && !state.dodged.has(pig.id)) {
          state.dodged.add(pig.id);
          addScore(state, DODGE_POINTS);
          popup(state, pig.x, pig.y, DODGE_POINTS);
          state.events.push('dodge');
        }
        continue;
      }
      if (pig.state === 'frightened') {
        const points = 200 * 2 ** state.pigCombo++;
        addScore(state, points);
        popup(state, pig.x, pig.y, points);
        pig.state = 'eaten';
        // Si iba entre casillas mantiene el rumbo hasta el próximo centro
        state.events.push('eatpig');
        continue;
      }
      state.lives--;
      setPhase(state, 'dying');
      p.moving = false;
      state.events.push('die');
      return;
    }
  }

  function updatePlaying(state, dt) {
    state.roundT += dt;
    updateMode(state, dt);
    updatePlayer(state, dt);
    state.pigs.forEach((pig, i) => updatePig(state, pig, i, dt));
    checkHits(state);
    if (state.phase === 'playing' && state.water.size === 0) {
      setPhase(state, 'levelclear');
      state.player.moving = false;
      state.events.push('levelclear');
    }
  }

  function update(state, dt) {
    if (state.paused) return;
    state.time += dt;
    state.phaseT += dt;
    for (const item of state.popups) item.t += dt;
    state.popups = state.popups.filter((item) => item.t < 1);

    if (state.phase === 'playing') {
      // Pasos cortos: dos actores que se cruzan nunca se atraviesan
      let left = dt;
      while (left > 1e-9 && state.phase === 'playing') {
        const step = Math.min(left, 1 / 60);
        updatePlaying(state, step);
        left -= step;
      }
    } else if (state.phase === 'ready' && state.phaseT >= READY_TIME) {
      setPhase(state, 'playing');
    } else if (state.phase === 'dying' && state.phaseT >= DYING_TIME) {
      if (state.lives > 0) {
        placeActors(state);
        setPhase(state, 'ready');
      } else {
        setPhase(state, 'gameover');
        state.events.push('gameover');
      }
    } else if (state.phase === 'levelclear' && state.phaseT >= CLEAR_TIME) {
      state.level++;
      state.water = maze.createWater();
      placeActors(state);
      setPhase(state, 'ready');
    }
  }

  PP.game = { JUMP_TIME, JUMP_COOLDOWN, create, start, setDir, jump, togglePause, update };
  if (typeof module !== 'undefined') module.exports = PP;
})(typeof window !== 'undefined' ? window : globalThis);
