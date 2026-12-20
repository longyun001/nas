import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import example from '../config.example.mjs';
import { validateConfig } from '../config.mjs';

test('remote access is opt-in and rejects unsafe targets', () => {
  assert.deepEqual(validateConfig(example).remoteKeys, []);
  for (const remoteKeys of ['notes', ['missing'], ['notes', 'notes'], ['dashboard']]) {
    assert.throws(() => validateConfig({ ...example, remoteKeys }));
  }
  for (const change of [
    { access: 'lan' }, { key: 'home' }, { key: 'login' }, { key: 'bad-' }, { key: 'bad;host' },
    { path: '/nested' }, { lanUrl: 'http://portal.example.com/' }, { wanUrl: 'https://portal.example.com/' }
  ]) {
    const service = { ...example.services[0], ...change };
    assert.throws(() => validateConfig({ ...example, services: [service], remoteKeys: [service.key] }));
  }
});

test('HTTPS build separates guests, checks every selected service and keeps keys local', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'nas-navigation-https-'));
  t.after(async () => {
    const dest = resolve(cwd);
    if (dirname(dest) !== resolve(tmpdir()) || !basename(dest).startsWith('nas-navigation-https-')) throw new Error('Unexpected cleanup path');
    await rm(dest, { recursive: true, force: true });
  });
  for (const dir of ['src', 'remote']) await mkdir(join(cwd, dir));
  for (const name of ['build.mjs', 'remote/build.mjs', 'config.mjs', 'config.example.mjs', 'src/core.mjs',
    'src/app.mjs', 'src/index.html', 'src/guest.html', 'src/styles.css', 'src/icons.mjs']) {
    await copyFile(new URL('../' + name, import.meta.url), join(cwd, name));
  }
  const run = () => spawnSync(process.execPath, ['remote/build.mjs'], { cwd, encoding: 'utf8' });
  const read = name => readFile(join(cwd, 'runtime', name), 'utf8');
  assert.match(run().stderr, /No remote services selected/u);
  assert.ok(!(await readdir(cwd)).includes('runtime'));
  const local = {
    ...example, remoteKeys: ['notes', 'searxng'],
    services: [{ ...example.services[0], name: 'Notes <demo>', description: '<script>invalid</script>' }, ...example.services.slice(1)]
  };
  await writeFile(join(cwd, 'config.local.mjs'), 'export default ' + JSON.stringify(local));
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const guest = await read('nav/guest.html');
  assert.match(guest, /https:\/\/home\.nav\.nas\.example\.com:8880\//u);
  assert.doesNotMatch(guest, /notes|searxng|dashboard|192\.0\.2|api\/health|<script/iu);
  const home = await read('nav/home.html');
  assert.match(home, /Notes &lt;demo&gt;/u);
  assert.match(home, /&lt;script&gt;invalid/u);
  assert.doesNotMatch(home, /dashboard|192\.0\.2|<script/u);
  const gateway = await read('nav/gateway.conf');
  const auth = await read('auth/configuration.yml');
  assert.equal(gateway.match(/auth_request \/_nav-check;/gu)?.length, 3);
  for (const id of ['home', ...local.remoteKeys]) {
    const host = id + '.nav.nas.example.com';
    const block = gateway.split('server_name ' + host + ';')[1].split('\n}')[0];
    assert.ok(block.includes('auth_request /_nav-check;'));
    assert.ok(block.includes('error_page 401 =302 https://login.nav.nas.example.com:8880/;'));
    assert.ok(auth.includes("'" + host + "'"));
    if (id !== 'home') {
      assert.ok(home.includes('https://' + host + ':8880/'));
      assert.ok(block.includes('proxy_set_header Cookie $nav_clean_cookie;'));
      assert.ok(block.includes('proxy_pass http://192.0.2.10:' + local.services.find(s => s.key === id).port + ';'));
    }
  }
  assert.doesNotMatch(gateway + auth, /dashboard|__SESSION_SECRET__|__STORAGE_SECRET__/u);
  assert.match(auth, /default_policy: 'deny'/u);
  assert.match(await read('nav/nginx.conf'), /ssl_preread on;/u);
  assert.match(await read('nav/lan.conf'), /geo \$realip_remote_addr/u);
  const keys = JSON.parse(await read('auth/secrets.json'));
  assert.ok(keys.session !== keys.storage && auth.includes(keys.session) && auth.includes(keys.storage));
  assert.ok(!(await readdir(join(cwd, 'runtime', 'auth'))).includes('users.yml'));
  assert.equal(run().status, 0);
  assert.ok(await read('auth/configuration.yml') === auth);
  await unlink(join(cwd, 'runtime', 'auth', 'secrets.json'));
  assert.match(run().stderr, /Restore runtime/u);
});
