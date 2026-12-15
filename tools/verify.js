// Headless CDP smoke test + clipped screenshots for visual review.
// Run: node tools/verify.js
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'verify-out');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT);
const PROFILE = path.join(os.tmpdir(), 'gmtg-chrome-' + Date.now());
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader',
  '--use-gl=angle', '--use-angle=swiftshader', '--allow-file-access-from-files',
  '--hide-scrollbars', '--window-size=1600,900', '--remote-debugging-port=9333',
  '--user-data-dir=' + PROFILE, URL
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function endpoint() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch('http://127.0.0.1:9333/json/list');
      const list = await r.json();
      const page = list.find((x) => x.type === 'page' && x.url.includes('index.html'));
      if (page) return page.webSocketDebuggerUrl;
    } catch (e) { /* not ready */ }
    await sleep(200);
  }
  throw new Error('Chrome debug endpoint not ready');
}

(async () => {
  const wsUrl = await endpoint();
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  const problems = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION: ' + JSON.stringify(msg.params.exceptionDetails.text));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push('LOG: ' + msg.params.entry.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push('CONSOLE: ' + msg.params.args.map(a => a.value || a.description).join(' '));
  });
  function send(method, params) {
    return new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params: params || {} }));
    });
  }
  async function evaluate(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) problems.push('EVAL: ' + JSON.stringify(r.result.exceptionDetails.text));
    return r.result && r.result.result ? r.result.result.value : null;
  }
  async function shot(name, clip, scale) {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, clip: Object.assign({ scale: scale || 1 }, clip) });
    if (r.result && r.result.data) fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, 'base64'));
  }

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(1800);

  // 1) 中段传导状态
  await evaluate("(function(){const p=document.querySelector('#progress');p.value=620;p.dispatchEvent(new Event('input',{bubbles:true}));return p.value})()");
  await sleep(700);
  await shot('01-full-mid.png', { x: 0, y: 0, width: 1600, height: 900, scale: 1 });
  await shot('02-globe-mid.png', { x: 320, y: 80, width: 910, height: 600, scale: 1.25 });
  await shot('03-right-mid.png', { x: 1240, y: 75, width: 350, height: 610, scale: 1.6 });
  await shot('04-left.png', { x: 10, y: 75, width: 308, height: 610, scale: 1.6 });

  const mid = await evaluate("({phase:document.querySelector('#phaseLabel').textContent, pct:document.querySelector('#progressPct').textContent, first:document.querySelector('.mr-val').textContent, labels:[...document.querySelectorAll('.node-label')].filter(e=>e.style.display!=='none').length})");

  // 1b) 传播早期：事件源脉冲 + 移动光点尾迹
  await evaluate("(function(){const p=document.querySelector('#progress');p.value=180;p.dispatchEvent(new Event('input',{bubbles:true}));return p.value})()");
  await sleep(450);
  await shot('01b-early-globe.png', { x: 320, y: 80, width: 910, height: 600, scale: 1.25 });

  // 2) 下钻：市场 → 板块 → 个股
  await evaluate("(function(){const p=document.querySelector('#progress');p.value=620;p.dispatchEvent(new Event('input',{bubbles:true}));return p.value})()");
  await evaluate("document.querySelector('[data-market=\"nyc\"]').click()");
  await sleep(1100);
  await shot('01c-selected-globe.png', { x: 320, y: 80, width: 910, height: 600, scale: 1.25 });
  await shot('05-market-detail.png', { x: 1240, y: 75, width: 350, height: 610, scale: 1.6 });
  const lvl1 = await evaluate("document.querySelector('.eh-big').textContent");
  await evaluate("document.querySelector('[data-sector=\"0\"]').click()");
  await sleep(300);
  await evaluate("document.querySelector('[data-stock=\"1\"]').click()");
  await sleep(300);
  await shot('06-stock-detail.png', { x: 1240, y: 75, width: 350, height: 610, scale: 1.6 });
  const lvl3 = await evaluate("({title:document.querySelector('.eh-title').textContent, cells:[...document.querySelectorAll('.kv-cell strong')].map(e=>e.textContent), crumb:document.querySelector('.crumb').innerText})");

  // 3) 自然语言识别
  await evaluate("(function(){const i=document.querySelector('#scenarioInput');i.value='油价下跌 25%';document.querySelector('#parseBtn').click();return true})()");
  await sleep(300);
  await shot('07-recognition.png', { x: 300, y: 0, width: 790, height: 250, scale: 1.3 });
  const rec = await evaluate("document.querySelector('#recognition').innerText");
  await evaluate("document.querySelector('[data-run]').click()");
  await sleep(400);
  const afterRun = await evaluate("({hud:document.querySelector('#hudScenario').textContent, intensity:document.querySelector('#intensityVal').textContent, top:document.querySelector('.mr-name').textContent, topVal:document.querySelector('.mr-val').textContent})");

  // 4) 强度滑块
  await evaluate("(function(){const s=document.querySelector('#intensity');s.value=180;s.dispatchEvent(new Event('input',{bubbles:true}));const p=document.querySelector('#progress');p.value=1000;p.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
  await sleep(500);
  await shot('08-oil-down-strong.png', { x: 0, y: 0, width: 1600, height: 900, scale: 1 });
  const strong = await evaluate("({pct:document.querySelector('#progressPct').textContent, first:document.querySelector('.mr-val').textContent, intensity:document.querySelector('#intensityVal').textContent})");

  // 5) 播放 / 暂停 / 回放 / 模型说明
  const transport = await evaluate("(function(){const b=document.querySelector('#playBtn'),r=document.querySelector('#replayBtn');b.click();const paused=b.title;b.click();r.click();const t=document.querySelector('#timeNow').textContent;return {paused:t, playTitle:b.title}})()");
  await evaluate("document.querySelector('#modelBtn').click()");
  await sleep(250);
  await shot('09-modal.png', { x: 400, y: 90, width: 800, height: 720, scale: 1 });
  const modal = await evaluate("({open:!document.querySelector('#modelModal').hidden,lines:document.querySelectorAll('.formula > div').length})");
  await evaluate("document.querySelector('.modal-close').click()");

  const layout = await evaluate("(function(){const p=document.querySelector('.left-panel'),l=document.querySelector('#channelLegend'),r=document.querySelector('.right-panel'),b=document.querySelector('.bottombar');return {leftScroll:p.scrollHeight,leftClient:p.clientHeight,legendBottom:Math.round(l.getBoundingClientRect().bottom),leftBottom:Math.round(p.getBoundingClientRect().bottom),rightScroll:r.scrollHeight,rightClient:r.clientHeight,bottomTop:Math.round(b.getBoundingClientRect().top),viewport:window.innerHeight}})()");

  console.log(JSON.stringify({ mid, lvl1, lvl3, rec: rec.replace(/\n+/g, ' | '), afterRun, strong, transport, modal, layout, problems }, null, 2));
  ws.close();
  chrome.kill();
  process.exit(0);
})().catch((e) => { console.error('VERIFY FAILED', e); chrome.kill(); process.exit(1); });
