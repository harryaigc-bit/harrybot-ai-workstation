// M12 PRELIMINARY embed spike. The mirror loads an authored local stub page, NOT ComfyUI.
// It can prove view stacking, overlay frame mechanics and mirror sandbox hooks only; it never
// certifies A02 (real ComfyUI) and never uses OS-level input.
const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const OUT = path.resolve(__dirname, '../../../.tmp/m12/artifacts/a02-prelim');
fs.mkdirSync(OUT, { recursive: true });
const U1_WIDTH = 200;
const result = {
  kind: 'PRELIMINARY_STUB_NOT_COMFYUI',
  electron: process.versions.electron,
  steps: [],
  blocked: [],
};
const step = (name, pass, detail) => {
  result.steps.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${detail ? JSON.stringify(detail) : ''}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const STUB = `<!doctype html><html><head><meta charset="utf-8"><title>stub</title>
<style>html,body{margin:0;height:100%;background:repeating-linear-gradient(45deg,#2b2f3a 0 20px,#323746 20px 40px);color:#ddd;font:14px sans-serif}
#info{position:absolute;left:12px;top:12px}</style></head><body><div id="info">AUTHORED STUB PAGE (not ComfyUI)</div>
<a id="away" href="http://127.0.0.1:1/">away</a><a id="dl" href="/file.bin" download>dl</a>
<script>window.__events=[];for(const t of ['pointerdown','pointerup','wheel','keydown','dragover','drop'])
addEventListener(t,e=>{__events.push({t,x:e.clientX,y:e.clientY,key:e.key});if(t==='dragover'||t==='drop')e.preventDefault();});</script></body></html>`;

function startStub() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: 'http://127.0.0.1:1/' });
        return res.end();
      }
      if (req.url === '/file.bin') {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        return res.end('x');
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(STUB);
    });
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }),
    );
  });
}

async function capture(_win, name) {
  // desktopCapturer does not list this window and CopyFromScreen has no desktop handle from the
  // agent shell, so no composited image is claimed here. A02 uses an approved real screenshot tool.
  return `NOT_CAPTURED:${name}`;
}

app.whenReady().then(async () => {
  const { server, origin } = await startStub();
  const mirrorSession = session.fromPartition('spike-comfy-mirror');
  const security = {
    blockedNavigations: [],
    deniedWindows: [],
    deniedPermissions: [],
    blockedDownloads: [],
    blockedRedirects: [],
  };
  mirrorSession.setPermissionRequestHandler((_wc, permission, callback) => {
    security.deniedPermissions.push(permission);
    callback(false);
  });
  mirrorSession.setPermissionCheckHandler(() => false);
  mirrorSession.on('will-download', (event, item) => {
    security.blockedDownloads.push(item.getURL());
    event.preventDefault();
  });

  const win = new BrowserWindow({
    width: 1366,
    height: 768,
    useContentSize: true,
    show: true,
    title: 'M12 预检（存根页面）',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  await win.loadURL(
    'data:text/html;charset=utf-8,' +
      encodeURIComponent(
        `<body style="margin:0;font:14px 'Microsoft YaHei'"><nav style="width:${U1_WIDTH}px;height:100vh;background:#f3f4f6;border-right:1px solid #ddd;padding:12px;box-sizing:border-box">U1<br>工作流<br><b>ComfyUI</b></nav></body>`,
      ),
  );

  const mirror = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'spike-comfy-mirror',
    },
  });
  const allowed = (url) => {
    try {
      return new URL(url).origin === origin;
    } catch {
      return false;
    }
  };
  mirror.webContents.on('will-navigate', (event, url) => {
    if (!allowed(url)) {
      security.blockedNavigations.push(url);
      event.preventDefault();
    }
  });
  mirror.webContents.on('will-redirect', (event, url) => {
    if (!allowed(url)) {
      security.blockedRedirects.push(url);
      event.preventDefault();
    }
  });
  mirror.webContents.setWindowOpenHandler(({ url }) => {
    security.deniedWindows.push(url);
    return { action: 'deny' };
  });

  const overlay = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'spike-overlay',
      preload: path.join(__dirname, 'overlay-preload.cjs'),
    },
  });
  overlay.setBackgroundColor('#00000000');
  win.contentView.addChildView(mirror);
  win.contentView.addChildView(overlay);

  let u3 = { x: 0, y: 0, width: 0, height: 0 };
  let overlayFrame = { x: 0, y: 0, width: 48, height: 48 };
  const applyOverlay = () =>
    overlay.setBounds({
      x: u3.x + overlayFrame.x,
      y: u3.y + overlayFrame.y,
      width: overlayFrame.width,
      height: overlayFrame.height,
    });
  const layout = () => {
    const [width, height] = win.getContentSize();
    u3 = { x: U1_WIDTH, y: 0, width: width - U1_WIDTH, height };
    mirror.setBounds(u3);
    applyOverlay();
    overlay.webContents.send('spike:overlay-context', { width: u3.width, height: u3.height });
  };
  ipcMain.handle('spike:overlay-frame', (event, request) => {
    if (event.sender !== overlay.webContents) throw new Error('sender rejected');
    if (request.mode === 'EXPANDED')
      overlayFrame = { x: 0, y: 0, width: u3.width, height: u3.height };
    else {
      const m = 16;
      const x = Math.min(Math.max(Math.round(request.ball.x), m), u3.width - m - 48);
      const y = Math.min(Math.max(Math.round(request.ball.y), m), u3.height - m - 48);
      overlayFrame = { x, y, width: 48, height: 48 };
    }
    applyOverlay();
    return { frame: overlayFrame, u3: { width: u3.width, height: u3.height } };
  });
  win.on('resize', layout);

  await mirror.webContents.loadURL(origin + '/');
  await overlay.webContents.loadFile(path.join(__dirname, 'overlay.html'));
  layout();
  await sleep(800);

  const ov = (code) => overlay.webContents.executeJavaScript(code);
  const mv = (code) => mirror.webContents.executeJavaScript(code);
  const overlayLog = () => ov('JSON.parse(JSON.stringify(window.__spike.log))');
  const send = (wc, events) => {
    for (const event of events) wc.sendInputEvent(event);
  };
  const click = (wc, x, y) =>
    send(wc, [
      { type: 'mouseMove', x, y },
      { type: 'mouseDown', x, y, button: 'left', clickCount: 1 },
      { type: 'mouseUp', x, y, button: 'left', clickCount: 1 },
    ]);

  // 1. Default placement and stacking order
  const defaultBall = { x: u3.width - 24 - 48, y: u3.height - 24 - 48 };
  step(
    'overlay view stacked after mirror',
    win.contentView.children.indexOf(overlay) > win.contentView.children.indexOf(mirror),
    {
      order: win.contentView.children.map((child) =>
        child === mirror ? 'mirror' : child === overlay ? 'overlay' : 'other',
      ),
    },
  );
  step(
    'default ball lower-right 24px inset, overlay covers only the ball',
    JSON.stringify(overlay.getBounds()) ===
      JSON.stringify({ x: u3.x + defaultBall.x, y: defaultBall.y, width: 48, height: 48 }),
    { overlay: overlay.getBounds(), mirror: mirror.getBounds() },
  );
  result.screens = { default1366: await capture(win, '1366x768-default') };

  // 2. Click opens menu (EXPANDED), Escape closes (BALL)
  send(overlay.webContents, [
    { type: 'mouseMove', x: 24, y: 24 },
    { type: 'mouseDown', x: 24, y: 24, button: 'left', clickCount: 1 },
  ]);
  await sleep(250);
  // after expansion the same physical point is at U3-relative coordinates
  send(overlay.webContents, [
    {
      type: 'mouseUp',
      x: defaultBall.x + 24,
      y: defaultBall.y + 24,
      button: 'left',
      clickCount: 1,
    },
  ]);
  await sleep(250);
  let log = await overlayLog();
  const menuOpen = log.find((entry) => entry.menu === 'open');
  step(
    'click (no movement) opens menu above/right inside U3',
    Boolean(menuOpen) &&
      menuOpen.placement === 'ABOVE' &&
      menuOpen.align === 'RIGHT' &&
      overlay.getBounds().width === u3.width,
    { menuOpen, overlay: overlay.getBounds() },
  );
  result.screens.menu1366 = await capture(win, '1366x768-menu');
  send(overlay.webContents, [
    { type: 'keyDown', keyCode: 'Escape' },
    { type: 'keyUp', keyCode: 'Escape' },
  ]);
  await sleep(250);
  log = await overlayLog();
  step(
    'Escape closes menu and overlay shrinks back to ball',
    log.some((entry) => entry.menu === 'escape-close') && overlay.getBounds().width === 48,
    {
      overlay: overlay.getBounds(),
    },
  );

  // 3. Drag moves the ball, does not open the menu, and is clamped inside U3
  const before = (await overlayLog()).length;
  send(overlay.webContents, [
    { type: 'mouseMove', x: 24, y: 24 },
    { type: 'mouseDown', x: 24, y: 24, button: 'left', clickCount: 1 },
  ]);
  await sleep(250);
  const sx = defaultBall.x + 24,
    sy = defaultBall.y + 24;
  for (let i = 1; i <= 10; i++)
    send(overlay.webContents, [
      { type: 'mouseMove', x: sx - i * 60, y: sy - i * 40, button: 'left' },
    ]);
  send(overlay.webContents, [{ type: 'mouseMove', x: -500, y: -500, button: 'left' }]);
  send(overlay.webContents, [{ type: 'mouseUp', x: -500, y: -500, button: 'left', clickCount: 1 }]);
  await sleep(300);
  log = (await overlayLog()).slice(before);
  const up = log.find((entry) => entry.pointer === 'up');
  step(
    'drag beyond U3 clamps to 16px margin and never opens menu',
    up?.moved === true &&
      !log.some((entry) => entry.menu === 'open') &&
      JSON.stringify(overlay.getBounds()) ===
        JSON.stringify({ x: u3.x + 16, y: 16, width: 48, height: 48 }),
    { overlay: overlay.getBounds(), up },
  );
  result.screens.dragged1366 = await capture(win, '1366x768-dragged-top-left');

  // 4. Menu near the top-left flips below/left; click outside closes it
  send(overlay.webContents, [
    { type: 'mouseMove', x: 24, y: 24 },
    { type: 'mouseDown', x: 24, y: 24, button: 'left', clickCount: 1 },
  ]);
  await sleep(250);
  send(overlay.webContents, [
    { type: 'mouseUp', x: 16 + 24, y: 16 + 24, button: 'left', clickCount: 1 },
  ]);
  await sleep(250);
  log = await overlayLog();
  const flipped = [...log].reverse().find((entry) => entry.menu === 'open');
  step(
    'menu flips below and left-aligned near top-left',
    flipped?.placement === 'BELOW' && flipped?.align === 'LEFT',
    { flipped },
  );
  click(overlay.webContents, 600, 500);
  await sleep(250);
  log = await overlayLog();
  step(
    'click outside closes menu',
    log.some((entry) => entry.menu === 'outside-close') && overlay.getBounds().width === 48,
    { overlay: overlay.getBounds() },
  );

  // 5. Mirror still receives pointer/wheel/key input outside the ball (direct injection, not OS hit-testing)
  click(mirror.webContents, 400, 300);
  mirror.webContents.sendInputEvent({ type: 'mouseWheel', x: 400, y: 300, deltaY: -120 });
  send(mirror.webContents, [
    { type: 'keyDown', keyCode: 'A' },
    { type: 'char', keyCode: 'a' },
    { type: 'keyUp', keyCode: 'A' },
  ]);
  await sleep(250);
  const mirrorEvents = await mv('window.__events.map(e=>e.t)');
  step(
    'mirror page receives pointer, wheel and keyboard input',
    ['pointerdown', 'pointerup', 'wheel', 'keydown'].every((t) => mirrorEvents.includes(t)),
    { mirrorEvents },
  );
  result.blocked.push(
    'OS-level hit-testing between overlay and mirror (real mouse) is NOT proven by sendInputEvent; required in A02 on the real instance.',
  );
  result.blocked.push(
    'Native ComfyUI JSON drag/drop is NOT tested (requires real OS drag and real ComfyUI).',
  );

  // 6. Mirror sandbox and navigation/permission restrictions
  const surface = await mv(
    '({ require: typeof require, process: typeof process, overlayBridge: typeof window.spikeOverlay, hairuiboAPI: typeof window.hairuiboAPI })',
  );
  step(
    'mirror has no Node or bridge surface',
    Object.values(surface).every((value) => value === 'undefined'),
    surface,
  );
  await mv("document.getElementById('away').click()");
  await sleep(400);
  step(
    'cross-origin navigation blocked',
    mirror.webContents.getURL() === origin + '/' && security.blockedNavigations.length === 1,
    {
      url: mirror.webContents.getURL(),
      blocked: security.blockedNavigations,
    },
  );
  await mv("window.open('http://127.0.0.1:1/x','_blank'); 0");
  await sleep(300);
  step(
    'window.open denied',
    security.deniedWindows.length === 1 && BrowserWindow.getAllWindows().length === 1,
    { denied: security.deniedWindows },
  );
  const permission = await mv(
    "navigator.permissions.query({name:'notifications'}).then(r=>r.state).catch(e=>'error')",
  );
  await mv(
    'navigator.mediaDevices.getUserMedia({audio:true}).then(()=>"granted").catch(()=>"denied")',
  );
  await sleep(200);
  step(
    'permission requests denied',
    security.deniedPermissions.length >= 1 && permission !== 'granted',
    { permission, denied: security.deniedPermissions },
  );
  await mv("document.getElementById('dl').click()");
  await sleep(500);
  step('downloads blocked', security.blockedDownloads.length === 1, {
    blocked: security.blockedDownloads,
  });
  await mirror.webContents.loadURL(origin + '/redirect').catch(() => null);
  await sleep(300);
  step(
    'cross-origin redirect blocked',
    security.blockedRedirects.length >= 1 && allowed(mirror.webContents.getURL()),
    {
      url: mirror.webContents.getURL(),
      blocked: security.blockedRedirects,
    },
  );
  await mirror.webContents.loadURL(origin + '/');

  // 7. Resize keeps bounds and the ball visible at the three acceptance sizes
  for (const [w, h] of [
    [1024, 768],
    [1920, 1080],
    [1366, 768],
  ]) {
    win.setContentSize(w, h);
    await sleep(600);
    const ob = overlay.getBounds();
    const mb = mirror.getBounds();
    const inside =
      ob.x >= u3.x + 16 &&
      ob.y >= 16 &&
      ob.x + ob.width <= u3.x + u3.width - 16 &&
      ob.y + ob.height <= u3.height - 16;
    step(
      `resize ${w}x${h}: mirror fills U3 and ball stays inside`,
      mb.x === U1_WIDTH && mb.width === w - U1_WIDTH && mb.height === h && inside,
      { mirror: mb, overlay: ob },
    );
    result.screens[`resize${w}x${h}`] = await capture(win, `${w}x${h}-resized`);
  }

  result.security = security;
  result.pass = result.steps.every((item) => item.pass);
  fs.writeFileSync(path.join(OUT, 'a02-prelim-spike.json'), JSON.stringify(result, null, 2) + '\n');
  console.log('RESULT', result.pass ? 'PASS' : 'FAIL');
  server.close();
  app.exit(result.pass ? 0 : 1);
});
