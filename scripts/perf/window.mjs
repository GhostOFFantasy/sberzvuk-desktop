// Windows, Node 22+. Работает с файлами внутри EXE и отдельным пустым профилем.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';

async function findWindow(app, port, prefix = 'http://tauri.localhost/') {
  for (let n = 0; n < 120 && app.exitCode === null; n++) {
    try {
      const pages = await fetch('http://127.0.0.1:' + port + '/json/list', {
        signal: AbortSignal.timeout(1500)
      }).then(r => r.json());
      const page = pages.find(p => p.type === 'page' && p.url.startsWith(prefix));
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* WebView ещё запускается */ }
    await wait(250);
  }
  throw Error('Не найдено тестовое окно WebView2');
}

function connect(ws, errors) {
  const requests = new Map();
  let seq = 0;
  ws.addEventListener('message', event => {
    const { method, params, id, result, error } = JSON.parse(event.data);
    if (method === 'Runtime.exceptionThrown') errors.push((params.exceptionDetails.exception?.description || params.exceptionDetails.text).slice(0,480));
    if (!requests.has(id)) return;
    const task = requests.get(id);
    requests.delete(id);
    clearTimeout(task.timer);
    if (error) task.reject(Error(error.message));
    else task.resolve(result);
  });
  return (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      requests.delete(id);
      reject(Error('Истекло время ожидания ' + method));
    }, 30000);
    requests.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

export async function withPlayer(exe, test) {
  if (exe === '--headless') {
    const { runHeadless } = await import('./headless.mjs');
    return runHeadless(test, findWindow, connect);
  }
  const file = resolve(exe);
  if (!(await stat(file)).isFile()) throw Error('Нужен путь к EXE');
  const fixture = await readFile(new URL('./fixture.js', import.meta.url), 'utf8');
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  const profile = await mkdtemp(join(tmpdir(), 'nova-perf-'));
  console.log('Тестовый профиль', profile);
  const app = spawn(file, ['--account-test=' + profile, '--portable'], {
    stdio: 'ignore',
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--mute-audio --remote-debugging-port=' + port }
  });
  let ws;
  try {
    await once(app, 'spawn');
    ws = new WebSocket(await findWindow(app, port));
    await once(ws, 'open');
    const errors = [];
    const send = connect(ws, errors);
    const evaluate = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    await send('Runtime.enable');
    await send('Page.enable');
    await wait(1750);
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
    });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: fixture });
    await send('Page.navigate', { url: 'http://tauri.localhost/index.html?ui-audit=1' });
    await wait(900);
    for (let i = 0; i < 50 && !await evaluate('!!window.FX && !!window.App?.route'); i++) await wait(200);
    if (!await evaluate('!!window.FX && !!window.App?.route')) throw Error('Нет тестовой медиатеки');
    await send('Performance.enable');
    await test({ send, evaluate, errors });
    if (errors.length) throw Error(errors.join('\n'));
  } finally {
    ws?.close();
    if (app.pid && app.exitCode === null) app.kill();
  }
}

// Для измерений игр не подключаем сеть или пользовательский профиль.
export function withResonance(exe, test) {
  return withPlayer(exe, async ctx => {
    const packs = await ctx.evaluate('window.__TAURI__.core.invoke("games_config")');
    if (!packs.find(p => p.id === 'resonance')?.local)
      throw Error('Для теста рядом с EXE нужен game-resonance своей версии из dist/packs');
    await ctx.evaluate('window.__TAURI__.core.invoke("games_download",{id:"resonance"})');
    await test(ctx);
  });
}
