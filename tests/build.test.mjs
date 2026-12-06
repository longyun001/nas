import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, copyFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import example from '../config.example.mjs';
import { validateConfig } from '../config.mjs';

test('configuration rejects Nginx injection, duplicate keys and invalid ports', () => {
  for (const lanHost of ['bad.example;return 200', 'user@example.com', 'https://nas.example/', 'nas.example:1234']) assert.throws(() => validateConfig({ ...example, prefs: { ...example.prefs, lanHost } }));
  assert.throws(() => validateConfig({ ...example, services: [...example.services, example.services[0]] }));
  assert.throws(() => validateConfig({ ...example, services: [{ ...example.services[0], port: 0 }] }));
  assert.equal(validateConfig({ ...example, prefs: { ...example.prefs, lanHost: 'fd00::1' } }).prefs.lanHost, '[fd00::1]');
  for (const personalNetworks of [['192.0.2.0/33'], ['::1/129'], ['127.0.0.1;']]) {
    assert.throws(() => validateConfig({ ...example, personalNetworks }));
  }
  for (const service of [{ path: '/api?query=1' }, { path: '/a/../b' }, { wanUrl: 'https://user:password@example.com/' }]) {
    assert.throws(() => validateConfig({ ...example, services: [{ ...example.services[0], ...service }] }));
  }
});

test('clean build is self contained, syntactically valid and has a matching CSP hash', async () => {
  const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/u)?.[1];
  assert.ok(script);
  assert.ok(html.includes(`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`));
  assert.doesNotMatch(html, /__SCRIPT__|__STYLES__|__CSP__|<script[^>]+src=|<link[^>]+href=/u);
  execFileSync(process.execPath, ['--input-type=module', '--check'], { input: script });
  const nginx = await readFile(new URL('../deploy/default.conf', import.meta.url), 'utf8');
  assert.match(nginx, /return 501/u);
  assert.doesNotMatch(nginx, /proxy_pass http:/u);
});

test('the guest build is a separate static page and personal routes require the original peer and LAN host', async () => {
  const guest = await readFile(new URL('../dist/guest.html', import.meta.url), 'utf8');
  const personal = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const nginx = await readFile(new URL('../deploy/default.conf', import.meta.url), 'utf8');
  assert.match(guest, /data-navigation-view="guest"/u);
  assert.doesNotMatch(guest, /localStorage|api\/health|192\.0\.2\.10|<script\b|<a\b/u);
  assert.match(personal, /data-navigation-view="personal"/u);
  assert.match(nginx, /geo \$realip_remote_addr \$nav_lan_peer/u);
  assert.match(nginx, /map "\$nav_lan_peer:\$host" \$nav_personal_allowed/u);
  assert.match(nginx, /location = \/_nav-personal\.html \{\s+internal;\s+if \(\$nav_personal_allowed = 0\) \{ return 404; \}\s+alias \/etc\/nginx\/nav-personal\.html;/u);
  assert.match(nginx, /location = \/api\/health \{\s+if \(\$nav_personal_allowed = 0\) \{ return 404; \}/u);
});

test('explicit local configuration builds only fixed, bodyless, credential-free probes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nas-navigation-test-'));
  try {
    await mkdir(join(dir, 'src'));
    for (const name of ['build.mjs', 'config.mjs', 'config.example.mjs', 'src/core.mjs', 'src/app.mjs', 'src/index.html', 'src/guest.html', 'src/styles.css', 'src/icons.mjs']) await copyFile(new URL('../' + name, import.meta.url), join(dir, name));
    const config = {
      ...example, enableHealth: true, personalNetworks: ['192.0.2.0/24'], excludedNetworks: ['192.0.2.1'],
      services: [{ ...example.services[0], name: 'Example </script><script> text', path: '/status' }]
    };
    await writeFile(join(dir, 'config.local.mjs'), `export default ${JSON.stringify(config)};`);
    execFileSync(process.execPath, ['build.mjs'], { cwd: dir });
    const nginx = await readFile(join(dir, 'deploy/default.conf'), 'utf8');
    const common = await readFile(join(dir, 'deploy/nav-health-common.conf'), 'utf8');
    const html = await readFile(join(dir, 'dist/index.html'), 'utf8');
    assert.match(nginx, /192\.0\.2\.0\/24 1;/u);
    assert.match(nginx, /192\.0\.2\.1 0;/u);
    assert.match(nginx, /location = \/api\/health\/notes \{\s+if \(\$nav_personal_allowed = 0\) \{ return 404; \}/u);
    assert.match(nginx, /proxy_pass http:\/\/192\.0\.2\.10:8081\/status;/u);
    assert.doesNotMatch(nginx, /proxy_pass\s+\$/u);
    assert.match(common, /limit_except HEAD/u);
    assert.match(common, /proxy_pass_request_headers off/u);
    assert.match(common, /proxy_pass_request_body off/u);
    assert.match(common, /set \$args ""/u);
    assert.doesNotMatch(html, /Example <\/script>/u);
    const script = html.match(/<script type="module">([\s\S]*?)<\/script>/u)[1];
    execFileSync(process.execPath, ['--input-type=module', '--check'], { input: script });
  } finally {
    const cleanupTarget = resolve(dir);
    if (dirname(cleanupTarget) !== resolve(tmpdir()) || !basename(cleanupTarget).startsWith('nas-navigation-test-')) throw new Error('Unexpected cleanup path');
    await rm(cleanupTarget, { recursive: true, force: true });
  }
});
