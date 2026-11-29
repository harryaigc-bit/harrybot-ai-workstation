// Spike overlay: ball position is kept in U3-relative coordinates; the view frame is either the ball
// rect (BALL) or the whole U3 (EXPANDED). Local coordinates = U3 coordinates - frame origin.
const ballEl = document.getElementById('ball');
const menuEl = document.getElementById('menu');
const state = { ball: null, frame: null, u3: null, drag: null, menuOpen: false, log: [] };
window.__spike = state;
const SIZE = 48;
function log(entry) {
  state.log.push(entry);
}
function render() {
  if (!state.frame || !state.ball) return;
  ballEl.style.left = state.ball.x - state.frame.x + 'px';
  ballEl.style.top = state.ball.y - state.frame.y + 'px';
  ballEl.classList.toggle('dragging', Boolean(state.drag && state.drag.moved));
}
async function setFrame(request) {
  const applied = await window.spikeOverlay.frame(request);
  state.frame = applied.frame;
  state.u3 = applied.u3;
  if (request.mode === 'BALL')
    state.ball = { x: applied.frame.x, y: applied.frame.y, width: SIZE, height: SIZE };
  render();
  log({ frame: request.mode, applied: applied.frame });
}
function clampBall(x, y) {
  const m = 16;
  return {
    x: Math.min(Math.max(x, m), state.u3.width - m - SIZE),
    y: Math.min(Math.max(y, m), state.u3.height - m - SIZE),
  };
}
function closeMenu() {
  state.menuOpen = false;
  menuEl.style.display = 'none';
  void setFrame({ mode: 'BALL', ball: state.ball });
}
function openMenu() {
  state.menuOpen = true;
  const width = 200,
    height = 96,
    gap = 8,
    m = 16;
  const above = state.ball.y - gap - height >= m;
  const right = state.ball.x + SIZE / 2 > state.u3.width / 2;
  let x = right ? state.ball.x + SIZE - width : state.ball.x;
  let y = above ? state.ball.y - gap - height : state.ball.y + SIZE + gap;
  x = Math.min(Math.max(x, m), state.u3.width - m - width);
  y = Math.min(Math.max(y, m), state.u3.height - m - height);
  menuEl.style.left = x - state.frame.x + 'px';
  menuEl.style.top = y - state.frame.y + 'px';
  menuEl.style.display = 'block';
  log({
    menu: 'open',
    x,
    y,
    placement: above ? 'ABOVE' : 'BELOW',
    align: right ? 'RIGHT' : 'LEFT',
  });
}
ballEl.addEventListener('pointerdown', async (event) => {
  if (state.menuOpen) return;
  const start = { x: event.clientX + state.frame.x, y: event.clientY + state.frame.y };
  state.drag = { start, origin: { ...state.ball }, moved: false };
  await setFrame({ mode: 'EXPANDED' });
  log({ pointer: 'down', start });
});
window.addEventListener('pointermove', (event) => {
  if (!state.drag) return;
  const point = { x: event.clientX + state.frame.x, y: event.clientY + state.frame.y };
  const dx = point.x - state.drag.start.x,
    dy = point.y - state.drag.start.y;
  if (!state.drag.moved && Math.hypot(dx, dy) > 5) state.drag.moved = true;
  if (state.drag.moved) {
    const next = clampBall(state.drag.origin.x + dx, state.drag.origin.y + dy);
    state.ball = { ...state.ball, ...next };
    render();
  }
});
window.addEventListener('pointerup', (event) => {
  if (!state.drag) return;
  const moved = state.drag.moved;
  state.drag = null;
  log({
    pointer: 'up',
    moved,
    at: { x: event.clientX + state.frame.x, y: event.clientY + state.frame.y },
  });
  if (moved) void setFrame({ mode: 'BALL', ball: state.ball });
  else openMenu();
});
document.addEventListener('pointerdown', (event) => {
  if (state.menuOpen && !menuEl.contains(event.target) && event.target !== ballEl) {
    log({ menu: 'outside-close' });
    closeMenu();
  }
});
menuEl.addEventListener('click', (event) => {
  const item = event.target.closest('button');
  if (!item) return;
  log({ menu: 'select', item: item.dataset.item });
  closeMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.menuOpen) {
    log({ menu: 'escape-close' });
    closeMenu();
  }
});
window.spikeOverlay.onContext(async (u3) => {
  state.u3 = u3;
  const ball = state.ball ?? {
    x: u3.width - 24 - SIZE,
    y: u3.height - 24 - SIZE,
    width: SIZE,
    height: SIZE,
  };
  state.ball = { ...ball, ...clampBall(ball.x, ball.y) };
  if (!state.menuOpen && !state.drag) await setFrame({ mode: 'BALL', ball: state.ball });
});
