// Source-only publishing guard. Local builds and browser exports are not releases.
import { readFile, lstat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
const allowed = JSON.parse(await readFile(new URL('release-files.json', root), 'utf8'));
if (new Set(allowed).size !== allowed.length || allowed.some(name => name.includes('..') || name.startsWith('/') || name.includes('\\'))) throw new Error('Invalid release manifest');
const violations = [];
let stagedFiles = new Set();
if (existsSync(new URL('.git', root))) {
  const tracked = execFileSync('git', ['ls-files', '--cached', '-z'], { cwd: fileURLToPath(root), encoding: 'utf8' }).split('\0').filter(Boolean);
  stagedFiles = new Set(tracked);
  for (const name of tracked) if (!allowed.includes(name)) violations.push(`${name}: outside release allowlist`);
}
for (const name of allowed) {
  const path = new URL(name, root);
  if (!(await lstat(path)).isFile()) { violations.push(`${name}: not a regular file`); continue; }
  const content = stagedFiles.has(name) ? execFileSync('git', ['show', ':' + name], { cwd: fileURLToPath(root), encoding: 'utf8' }) : await readFile(path, 'utf8');
  for (const match of content.matchAll(/\b(?:\d{1,3}\.){3}\d{1,3}\b/gu)) {
    const value = match[0];
    const docRange = /^(?:192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$/u.test(value);
    if (!docRange && !['127.0.0.1', '0.0.0.0'].includes(value)) violations.push(`${name}: non-example IPv4 address`);
  }
  if (/-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/u.test(content) || /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{25,}\b/u.test(content) || /github_pat_[A-Za-z0-9_]{30,}/u.test(content)) violations.push(`${name}: credential-like content`);
  if (/(?:[A-Z]:[\\/]Users[\\/]|\/home\/)[A-Za-z0-9_-]+/u.test(content)) violations.push(`${name}: personal absolute path`);
}
if (violations.length) { console.error(violations.join('\n')); process.exitCode = 1; }
else console.log(`Public release guard passed: ${allowed.length} allowlisted text files; no personal IPv4, paths or recognized credential patterns.`);
