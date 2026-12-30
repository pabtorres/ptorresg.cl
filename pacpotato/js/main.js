// Página de PacPotato: entrada, HUD, capas y bucle. Ver docs/ARCHITECTURE.md.
(function () {
  'use strict';
  const PP = window.PP;
  const $ = (id) => document.getElementById(id);

  const MAX_DT = 0.05;
  const SWIPE = 18; // píxeles para contar como deslizamiento
  const TAP_MS = 300;
  const RESTART_GUARD = 0.7; // evita reiniciar por venir apretando Espacio

  // ---------- Guardado ----------
  const store = {
    get(key) { try { return localStorage.getItem('pacpotato.' + key); } catch (e) { return null; } },
    set(key, value) { try { localStorage.setItem('pacpotato.' + key, value); } catch (e) { /* modo privado */ } },
  };
  let savedBest = Math.max(0, parseInt(store.get('best'), 10) || 0);
  let bestAtStart = savedBest;
  function saveBest() {
    if (state.best <= savedBest) return;
    savedBest = state.best;
    store.set('best', String(savedBest));
  }

  const state = (PP.state = PP.game.create({ best: savedBest }));
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const format = (n) => n.toLocaleString('es-CL');

  // ---------- Dibujos fuera del tablero ----------
  function sprite(canvas, w, h, paint) {
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    if (canvas.width !== Math.round(w * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    paint(ctx);
    ctx.restore();
  }

  const cast = [];
  function addCast(name, trait, color, paint) {
    const li = document.createElement('li');
    const canvas = document.createElement('canvas');
    const b = document.createElement('b');
    const span = document.createElement('span');
    canvas.setAttribute('aria-hidden', 'true');
    b.textContent = name;
    b.style.color = color;
    span.textContent = trait;
    li.append(canvas, b, span);
    $('cast').append(li);
    cast.push({ canvas, paint });
  }
  addCast('Tú', 'Toma agua y salta chanchos.', '#e0ab60', (ctx, time) => {
    PP.render.drawPotato(ctx, 54, 52, 84, { facing: 'left', z: 0, time, moving: !calm.matches, dying: 0 });
  });
  PP.ai.PIGS.forEach((pig, i) => {
    addCast(pig.name, pig.trait, pig.color, (ctx, time) => {
      PP.render.drawPig(ctx, pig.id, 54, 52, 84, { state: 'normal', dir: 'left', time: time + i * 0.17 });
    });
  });
  function drawCast() {
    const time = calm.matches ? 0 : state.time;
    for (const c of cast) sprite(c.canvas, 108, 100, (ctx) => c.paint(ctx, time));
  }

  // ---------- HUD ----------
  const shown = {};
  function changed(key, value) {
    if (shown[key] === value) return false;
    shown[key] = value;
    return true;
  }
  function setText(id, value) {
    if (changed(id, value)) $(id).textContent = value;
  }
  function drawLives() {
    const box = $('hud-lives');
    box.setAttribute('aria-label', 'Vidas: ' + state.lives);
    box.replaceChildren();
    for (let i = 0; i < state.lives; i++) {
      const canvas = document.createElement('canvas');
      sprite(canvas, 36, 36, (ctx) => {
        PP.render.drawPotato(ctx, 18, 19, 26, { facing: 'right', z: 0, time: 0, moving: false, dying: 0 });
      });
      box.append(canvas);
    }
  }
  function updateHud() {
    setText('hud-score', format(state.score));
    setText('hud-best', format(state.best));
    setText('hud-level', String(state.level));
    if (changed('lives', state.lives)) drawLives();

    const cooldown = state.player.cooldown;
    const charge = Math.min(1, Math.max(0, 1 - cooldown / PP.game.JUMP_COOLDOWN));
    if (changed('charge', charge)) $('jump-fill').style.setProperty('--carga', charge.toFixed(3));
    const ready = cooldown <= 0;
    if (changed('jumpReady', ready)) {
      $('btn-jump').classList.toggle('listo', ready);
      $('jump-status').textContent = ready ? '¡Listo!' : 'Recargando';
    }
  }

  // ---------- Capas ----------
  const OVERLAYS = {
    title: ['ov-title', 'btn-play'],
    pause: ['ov-pause', 'btn-resume'],
    over: ['ov-over', 'btn-again'],
  };
  let overlay = null;
  function currentOverlay() {
    if (state.phase === 'title') return 'title';
    if (state.phase === 'gameover') return 'over';
    return state.paused ? 'pause' : null;
  }
  function updateOverlays() {
    const next = currentOverlay();
    if (changed('overlay', next)) {
      overlay = next;
      for (const key in OVERLAYS) $(OVERLAYS[key][0]).hidden = key !== next;
      if (next === 'over') fillGameOver();
      $('game').inert = !!next;
      if (next) $(OVERLAYS[next][1]).focus();
      else $('board').focus({ preventScroll: true });
    }
    const text = overlay ? '' :
      state.phase === 'ready' ? '¡Lista!' :
      state.phase === 'levelclear' ? '¡Nivel superado!' : '';
    if (changed('banner', text)) {
      $('banner').textContent = text;
      $('banner').hidden = !text;
      if (text) $('live').textContent = text + ' Nivel ' + state.level + ', vidas: ' + state.lives;
    }
  }
  function fillGameOver() {
    $('over-score').textContent = format(state.score);
    $('over-best').textContent = format(state.best);
    $('over-level').textContent = state.level;
    $('over-record').hidden = !(state.score > bestAtStart);
    sprite($('over-potato'), 110, 110, (ctx) => {
      PP.render.drawPotato(ctx, 55, 58, 84, { facing: 'right', z: 0, time: 0, moving: false, dying: 0.45 });
    });
  }

  // ---------- Acciones ----------
  function startGame() {
    if (state.phase === 'gameover' && state.phaseT < RESTART_GUARD) return;
    saveBest();
    bestAtStart = state.best;
    PP.audio.unlock();
    PP.game.start(state);
  }
  function pauseIfPlaying() {
    if ((state.phase === 'playing' || state.phase === 'ready') && !state.paused) PP.game.togglePause(state);
  }
  function setMuted(value) {
    PP.audio.setMuted(value);
    store.set('muted', value ? '1' : '0');
    document.querySelector('.icono.js-mute').setAttribute('aria-pressed', String(value));
    $('pause-mute').textContent = value ? 'Activar sonido' : 'Silenciar';
  }
  const toggleMute = () => setMuted(!PP.audio.isMuted());

  $('btn-play').addEventListener('click', startGame);
  $('btn-again').addEventListener('click', startGame);
  $('btn-restart').addEventListener('click', startGame);
  $('btn-resume').addEventListener('click', () => { if (state.paused) PP.game.togglePause(state); });
  $('btn-pause').addEventListener('click', pauseIfPlaying);
  document.querySelectorAll('.js-mute').forEach((b) => b.addEventListener('click', toggleMute));

  // El salto responde al apoyar el dedo; `click` queda para teclado y lectores (detail 0)
  $('btn-jump').addEventListener('pointerdown', (e) => {
    if (e.button === 0) PP.game.jump(state);
  });
  $('btn-jump').addEventListener('click', (e) => { if (e.detail === 0) PP.game.jump(state); });
  $('btn-jump').addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- Teclado ----------
  const DIRS = {
    ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right',
    KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right',
  };
  const onButton = (e) => e.target instanceof Element && !!e.target.closest('button');

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    PP.audio.unlock();
    const dir = DIRS[e.code];
    const key = e.key.toLowerCase();
    if (dir) {
      // Con una capa abierta las flechas pueden desplazarla si no cabe
      if (overlay) return;
      e.preventDefault();
      PP.game.setDir(state, dir);
    } else if (key === ' ') {
      // En juego Espacio siempre salta, aunque haya un botón con foco
      if (overlay && onButton(e)) {
        if (e.repeat) e.preventDefault();
        return;
      }
      e.preventDefault();
      if (!e.repeat) PP.game.jump(state);
    } else if (key === 'enter') {
      if (e.repeat) e.preventDefault();
      else if (onButton(e)) return; // el botón hace su propio click
      else if (overlay === 'pause') PP.game.togglePause(state);
      else if (overlay) startGame();
    } else if (e.repeat) {
      return;
    } else if (key === 'p' || key === 'escape') {
      PP.game.togglePause(state);
    } else if (key === 'm') {
      toggleMute();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === ' ' && !overlay) e.preventDefault(); // Firefox hace click al soltar
  });

  // ---------- Tacto: deslizar gira, tocar salta ----------
  const touches = new Map();
  const setTouchMode = () => document.documentElement.classList.add('tactil');
  if (matchMedia('(pointer: coarse)').matches) setTouchMode();

  $('game').addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    setTouchMode();
    if (onButton(e)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, swiped: false });
  });
  window.addEventListener('pointermove', (e) => {
    const touch = touches.get(e.pointerId);
    if (!touch) return;
    const dx = e.clientX - touch.x;
    const dy = e.clientY - touch.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    PP.game.setDir(state, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    // El origen avanza con el dedo: se puede girar sin levantarlo
    touch.x = e.clientX;
    touch.y = e.clientY;
    touch.swiped = true;
  });
  window.addEventListener('pointerup', (e) => {
    PP.audio.unlock();
    const touch = touches.get(e.pointerId);
    if (touch && !touch.swiped && e.timeStamp - touch.t < TAP_MS) PP.game.jump(state);
    touches.delete(e.pointerId);
  });
  window.addEventListener('pointercancel', (e) => touches.delete(e.pointerId));

  // ---------- Pestaña y ventana ----------
  function leave() {
    pauseIfPlaying();
    touches.clear();
    saveBest();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
  window.addEventListener('blur', leave);
  window.addEventListener('pagehide', leave);

  let ratio = window.devicePixelRatio;
  window.addEventListener('resize', () => {
    if (window.devicePixelRatio === ratio) return;
    ratio = window.devicePixelRatio;
    PP.render.init($('board'));
    drawLives();
  });

  // ---------- Bucle ----------
  let last = 0;
  function frame(now) {
    const dt = Math.min(MAX_DT, Math.max(0, (now - last) / 1000));
    last = now;
    PP.game.update(state, dt);
    PP.render.draw(state);
    for (const name of state.events) {
      PP.audio.play(name);
      if (name === 'die' || name === 'levelclear' || name === 'gameover') saveBest();
      if (name === 'extralife') $('live').textContent = '¡Vida extra!';
    }
    state.events.length = 0;
    updateHud();
    updateOverlays();
    if (overlay === 'title') drawCast();
    requestAnimationFrame(frame);
  }

  setMuted(store.get('muted') === '1');
  PP.render.init($('board'));
  requestAnimationFrame((now) => { last = now; frame(now); });
})();
