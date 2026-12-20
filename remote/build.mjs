import { readFileSync } from 'node:fs';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import config from '../config.mjs';
import { icon, hasIcon } from '../src/icons.mjs';

const { lanHost, wanHost } = config.prefs;
if (!config.remoteKeys.length) throw new Error('No remote services selected. See docs/HTTPS.md for remoteKeys.');
const dns = value => value.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(part));
if (!dns(wanHost) || !wanHost.includes('.') || isIP(wanHost)) throw new Error('HTTPS requires a DNS name');
if (!dns(lanHost) && !(lanHost.startsWith('[') && isIP(lanHost.slice(1, -1)) === 6)) throw new Error('Invalid upstream host');
const zone = `nav.${wanHost}`;
const host = key => `${key}.${zone}`;
const url = key => `https://${host(key)}:8880/`;
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const apps = config.remoteKeys.map(id => {
  if (host(id).length > 253 || host('login').length > 253) throw new Error('Remote hostname too long');
  const service = config.services.find(entry => entry.key === id);
  return { id, title: escapeHtml(service.name), service };
});

await import('../build.mjs');

const guest = read('../src/guest.html').replace(/    <p class="help">.*<\/p>/,
  `    <p class="help">登录后可使用家庭服务。</p>\n    <a href="${url('home')}">登录个人导航 →</a>`)
  .replace('</style>', `  a { display: inline-block; margin-top: 1.4rem; background: #85dfce; color: #102633; padding: .9rem 1.2rem; border-radius: .65rem; font-weight: 600; text-decoration: none; }
    a:hover, a:focus-visible { background: #b5f7ea; }
  </style>`);
const portal = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>家庭服务 · NAS 导航</title>
<style>
* { box-sizing: border-box }
body { margin: 0; min-height: 100svh; background: #0c1420; color: #eff7fa; font: 1rem/1.55 system-ui, 'Microsoft YaHei', sans-serif; display: grid; place-items: center }
main { width: min(42rem, calc(100% - 2.5rem)); padding: 2rem 0 }
header { display: flex; align-items: center; justify-content: space-between; color: #85dfce }
a { color: inherit; text-underline-offset: .22rem }
h1 { margin: .6rem 0 1.5rem; font-size: clamp(1.85rem, 6vw, 2.4rem) }
nav { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem }
nav a { background: #172432; border: 1px solid #304455; border-radius: 1rem; padding: 1.35rem; text-decoration: none; display: grid; grid-template-columns: 1fr auto; align-items: center; gap: .5rem }
nav a:hover, nav a:focus-visible { border-color: #85dfce; background: #1d3040 }
svg { width: 1.85rem; color: #85dfce; grid-column: 1 / -1; margin-bottom: .6rem }
b { font-size: 1.2rem } small { color: #bdcbd5; font-size: .9rem; grid-column: 1 / -1 }
@media(max-width: 35rem) { nav { grid-template-columns: 1fr; gap: .75rem } nav a { grid-template-columns: auto 1fr auto; padding: 1rem; gap: .15rem 1rem } svg { grid-area: 1 / 1 / 3 / 2; margin: 0 } small { grid-column: 2 / -1 } }
</style></head><body data-navigation-view="remote"><main>
<header><span>NAS 导航</span><a href="${url('login')}logout">退出登录</a></header>
<h1>家庭服务</h1><nav aria-label="家庭服务">
${apps.map(({ id, title, service }) => `<a href="${url(id)}">${icon(hasIcon(service.icon) ? service.icon : "grid")}<b>${title}</b><span aria-hidden="true">→</span><small>${escapeHtml(service.description)}</small></a>`).join('\n')}
</nav></main></body></html>`;

const lan = read('../deploy/default.conf');
const listen = '    listen 80;\n    listen [::]:80;';
if (!lan.includes(listen) || !guest.includes(url('home'))) throw new Error('Review updated v4 templates');
const http = lan.replace(listen, '    listen 127.0.0.1:8080 default_server;');
const tls = id => `    listen 127.0.0.1:8443 ssl;
    server_name ${id ? host(id) : wanHost};
    ssl_certificate /etc/nav/tls/fullchain.pem;
    ssl_certificate_key /etc/nav/tls/key.pem;
    if ($ssl_server_name != $host) { return 421; }
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy same-origin always;
    add_header X-Frame-Options SAMEORIGIN always;
    add_header Cache-Control "private, no-store" always;`;
const forwarded = `        proxy_set_header Host $host:8880;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Host $host:8880;
        proxy_set_header X-Forwarded-Port 8880;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Uri $request_uri;
        proxy_set_header X-Forwarded-User "";
        proxy_set_header X-Forwarded-Prefix "";
        proxy_set_header Forwarded "";
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Email "";
        proxy_set_header Remote-Name "";`;
const gated = (id, service) => `server {
${tls(id)}
    location = /_nav-check {
        internal;
        proxy_pass_request_headers off;
        proxy_pass_request_body off;
        proxy_set_header Content-Length "";
        proxy_set_header Cookie "nav_session=$cookie_nav_session";
        proxy_set_header X-Original-URL https://$host:8880$request_uri;
        proxy_set_header X-Original-Method $request_method;
${forwarded}
        proxy_pass http://127.0.0.1:9091/api/authz/auth-request;
    }
    ${service ? 'location / {' : 'location = / { rewrite ^ /_nav-home.html last; }\n    location = /_nav-home.html {\n        internal;'}
        auth_request /_nav-check;
        error_page 401 =302 ${url('login')};
${service ? `        client_max_body_size 64m;
        proxy_http_version 1.1;
${forwarded}
        proxy_set_header X-Original-URL "";
        proxy_set_header X-Original-Method "";
        proxy_set_header Connection $nav_connection;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Cookie $nav_clean_cookie;
        proxy_cookie_flags ~ secure;
        proxy_intercept_errors off;
        proxy_buffering off;
        proxy_read_timeout 3600s;
        proxy_redirect http://${lanHost}:${service.port}/ ${url(id)};
        proxy_pass http://${lanHost}:${service.port};` : `        default_type text/html;
        alias /etc/nav/home.html;`}
    }
    ${service ? '' : 'location / { return 404; }'}
}`;
const gateway = `map $http_upgrade $nav_connection { default upgrade; '' close; }
map $http_cookie $nav_app_cookie {
    default $http_cookie;
    "~*^(?<nav_before>.*?;\\s*)?nav_session=[^;]*(?:;\\s*)?(?<nav_after>.*)$" "$nav_before$nav_after";
}
map $nav_app_cookie $nav_clean_cookie {
    default $nav_app_cookie;
    ~*nav_session= "";
}
server {
    listen 127.0.0.1:8080;
    server_name ${wanHost} ${['login','home',...apps.map(a => a.id)].map(host).join(' ')};
    location = / { return 302 https://$host:8880/; }
    location = /index.html { return 302 https://${wanHost}:8880/; }
    location = /guest { return 302 https://${wanHost}:8880/; }
    location / { return 404; }
}
server {
    listen 127.0.0.1:8443 ssl default_server;
    ssl_reject_handshake on;
    return 421;
}
server {
${tls('')}
    location = / { rewrite ^ /guest last; }
    location = /guest { default_type text/html; alias /etc/nav/guest.html; }
    location = /index.html { return 302 https://${wanHost}:8880/; }
    location / { return 404; }
}
server {
${tls('login')}
    location ^~ /api/authz/ { return 404; }
    location / {
${forwarded}
        proxy_set_header Authorization "";
        proxy_set_header X-Original-URL "";
        proxy_set_header X-Original-Method "";
        proxy_pass http://127.0.0.1:9091;
    }
}
${gated('home')}
${apps.map(({id, service}) => gated(id, service)).join('\n')}`;
const nginx = `user nginx;
worker_processes auto;
error_log /dev/stderr error;
events { worker_connections 1024; }
stream {
    map $ssl_preread_protocol $nav_backend { "" 127.0.0.1:8080; default 127.0.0.1:8443; }
    server {
        listen 80;
        listen [::]:80;
        ssl_preread on;
        pass $nav_backend;
    }
}
http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    access_log off;
    server_tokens off;
    ssl_protocols TLSv1.2 TLSv1.3;
    include /etc/nav/lan.conf;
    include /etc/nav/gateway.conf;
}`;

const auth = `server:
  address: 'tcp://127.0.0.1:9091/'
  endpoints:
    authz:
      auth-request:
        implementation: 'AuthRequest'
        authn_strategies:
          - name: 'CookieSession'
log:
  level: 'warn'
theme: 'dark'
authentication_backend:
  password_reset:
    disable: true
  file:
    path: '/config/users.yml'
    watch: false
access_control:
  default_policy: 'deny'
  rules:
    - domain: [${['home',...apps.map(a => a.id)].map(id => `'${host(id)}'`).join(', ')}]
      policy: 'one_factor'
session:
  name: 'nav_session'
  secret: '__SESSION_SECRET__'
  inactivity: '30m'
  expiration: '8h'
  remember_me: -1
  cookies:
    - domain: '${zone}'
      authelia_url: '${url('login')}'
      default_redirection_url: '${url('home')}'
regulation:
  max_retries: 5
  find_time: '5m'
  ban_time: '15m'
storage:
  encryption_key: '__STORAGE_SECRET__'
  local:
    path: '/config/db.sqlite3'
notifier:
  filesystem:
    filename: '/config/notification.txt'
`;

const runtime = new URL('../runtime/', import.meta.url);
const file = name => new URL(name, runtime);
await mkdir(runtime, { mode: 0o700, recursive: true });
for (const area of ['auth', 'tls', 'nav']) {
  await mkdir(file(area), { mode: area === 'nav' ? 0o755 : 0o700, recursive: true });
}

// Keep storage readable across builds. Missing or corrupt keys require recovery if data exists.
const secretsFile = file('auth/secrets.json');
let keys;
try {
  keys = JSON.parse(await readFile(secretsFile, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  for (const name of ['auth/db.sqlite3', 'auth/configuration.yml']) {
    try {
      await access(file(name));
      throw new Error('Restore runtime/auth/secrets.json from your private backup before rebuilding');
    } catch (existing) { if (existing.code !== 'ENOENT') throw existing; }
  }
  keys = { session: randomBytes(32).toString('hex'), storage: randomBytes(32).toString('hex') };
  await writeFile(secretsFile, JSON.stringify(keys), { mode: 0o600, flag: 'wx' });
}
if (!keys || ![keys.session, keys.storage].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)) || keys.session === keys.storage) {
  throw new Error('Invalid local authentication keys');
}
await writeFile(file('auth/configuration.yml'), auth
  .replace('__SESSION_SECRET__', keys.session)
  .replace('__STORAGE_SECRET__', keys.storage), { mode: 0o600 });
for (const [name, content] of Object.entries({
  'nginx.conf': nginx, 'lan.conf': http, 'gateway.conf': gateway, 'home.html': portal, 'guest.html': guest
})) await writeFile(file('nav/' + name), content);
console.log('Built local HTTPS templates. Provide your own users and certificate before starting Compose.');
