import test from 'node:test';
import assert from 'node:assert/strict';
import { safeUrl, safeHost, normalizeData, readState, defaultCards, effectiveUrl, effectiveNetwork, resolveLink, filterCards, classifyHttp, escapeHtml, monitorKey, moveCard, planImport, probeMilliseconds, STORAGE_KEY, PREVIOUS_STORAGE_KEY, LEGACY_KEY } from '../src/core.mjs';

test('legacy migration preserves links and cards while discarding unobserved running labels', () => {
  const source = { version: 2, cards: [{ id: 'notes', name: '示例笔记', status: 'running', links: [{ label: 'Notes', url: 'http://192.0.2.10:8081/MyPath?Q=ABC#XYZ' }] }, { id: 'custom', name: '自定义', links: [{ url: 'https://custom.example/Path' }] }] };
  const before = JSON.stringify(source);
  const state = normalizeData(source);
  assert.equal(state.cards[0].links[0].url, source.cards[0].links[0].url);
  assert.equal(state.cards[1].links[0].url, source.cards[1].links[0].url);
  assert.equal('status' in state.cards[0], false);
  assert.equal(JSON.stringify(source), before);
});

test('deliberately empty lists and unreadable old browser data remain untouched', () => {
  const old = JSON.stringify({ version: 2, cards: [] });
  const storage = { getItem: key => key === LEGACY_KEY ? old : null, setItem: () => assert.fail('readState must not write') };
  const result = readState(storage);
  assert.equal(result.migrated, true); assert.deepEqual(result.data.cards, []);
  assert.equal(storage.getItem(LEGACY_KEY), old); assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.equal(readState({ getItem: () => '{broken' }).storageError, true);
  assert.equal(readState({ getItem: () => { throw new Error('blocked'); } }).storageError, true);
});

test('unsafe links and HTML in custom text cannot execute', () => {
  for (const value of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', '//evil.example', 'https://user:password@example.com/', 'https://example.com/\nnext']) assert.equal(safeUrl(value), null);
  assert.equal(safeUrl('https://example.com/MyPath?Q=A%26B#MixedCase'), 'https://example.com/MyPath?Q=A%26B#MixedCase');
  assert.equal(escapeHtml('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.throws(() => normalizeData({ cards: [{ name: 'bad', links: [{ url: 'javascript:alert(1)' }] }] }));
  assert.throws(() => normalizeData({ cards: Array(501).fill({ name: 'x', links: [] }) }));
});

test('network modes preserve custom domains, paths and IPv6', () => {
  const prefs = { network: 'lan', lanHost: '[fd00::1]', wanHost: 'nas.example' };
  assert.equal(effectiveUrl('http://192.0.2.10:8081/MyPath?Q=ABC#ABC', prefs, 'localhost'), 'http://[fd00::1]:8081/MyPath?Q=ABC#ABC');
  assert.equal(effectiveUrl('https://custom.example/Player', prefs, 'localhost'), 'https://custom.example/Player');
  assert.equal(effectiveNetwork({ ...prefs, network: 'auto' }, 'localhost'), 'lan');
  assert.equal(effectiveNetwork({ ...prefs, network: 'auto' }, 'nas.example'), 'wan');
  assert.equal(safeHost('fd00::1', ''), '[fd00::1]');
  assert.equal(safeHost('nas.example:1234', ''), '');
  assert.equal(safeHost('https://nas.example', ''), '');
});

test('search treats regex characters literally and ranks names first', () => {
  const cards = defaultCards(); cards.push({ ...cards[0], id: 'other', name: 'Test [NAS]', description: '示例笔记 article', tags: [] });
  assert.equal(filterCards(cards, '[')[0].id, 'other');
  assert.equal(filterCards(cards, '示例笔记')[0].key, 'notes');
  assert.equal(filterCards(cards, 'no match').length, 0);
});

test('v3 preferences and links migrate to v4 without mutating the source data', () => {
  const old = JSON.stringify({ version: 3, prefs: { theme: 'light' }, cards: defaultCards().slice(0, 1) });
  const storage = { getItem: key => key === PREVIOUS_STORAGE_KEY ? old : null };
  const result = readState(storage);
  assert.equal(result.migrated, true);
  assert.equal(result.data.version, 4);
  assert.equal(result.data.prefs.theme, 'light');
  assert.deepEqual(result.data.cards[0].links, JSON.parse(old).cards[0].links);
  assert.equal(storage.getItem(PREVIOUS_STORAGE_KEY), old);
});

test('explicit network URLs preserve protocol, port and path', () => {
  const link = { lanUrl: 'http://192.0.2.10:8081/local', wanUrl: 'https://notes.example.com:9443/remote' };
  assert.equal(resolveLink(link, { network: 'lan' }, 'localhost'), link.lanUrl);
  assert.equal(resolveLink(link, { network: 'wan' }, 'localhost'), link.wanUrl);
  assert.equal(resolveLink({ wanUrl: link.wanUrl }, { network: 'lan' }, 'localhost'), link.wanUrl);
});

test('group moves and previewed imports keep existing cards on conflict unless updated', () => {
  const current = normalizeData({ cards: defaultCards() });
  const [notes, search] = current.cards;
  const group = notes.group;
  const moved = moveCard(current.cards, search.id, group, notes.id);
  assert.deepEqual(moved.slice(0, 2).map(card => [card.id, card.group]), [[search.id, group], [notes.id, group]]);
  const incoming = normalizeData({ cards: [
    { ...notes, name: 'Updated note' },
    { id: 'extra', group, name: 'Extra', links: [{ url: 'https://extra.example.com/' }] },
    { id: 'skipped', group: search.group, name: 'Skipped', links: [{ url: 'https://skipped.example.com/' }] }
  ] });
  const kept = planImport(current, incoming, { group });
  assert.equal(kept.conflicts.length, 1);
  assert.equal(kept.data.cards[0].name, notes.name);
  assert.deepEqual(kept.added.map(card => card.id), ['extra']);
  assert.equal(planImport(current, incoming, { group, mode: 'update' }).data.cards[0].name, 'Updated note');
});

test('monitoring never assigns a known root status to a different URL', () => {
  const card = defaultCards().find(c => c.key === 'notes');
  assert.equal(monitorKey(card), 'notes');
  for (const url of ['https://custom.example/', 'http://192.0.2.10:9090/', 'http://192.0.2.10:8081/other', 'http://192.0.2.10:8081/?token=example']) assert.equal(monitorKey({ ...card, links: [{ url }] }), null);
  assert.deepEqual(classifyHttp(401), { label: '需要登录', tone: 'good' });
  assert.equal(classifyHttp(403).label, '访问受限');
  assert.equal(classifyHttp(0).label, '检测失败');
  assert.equal(classifyHttp(504).label, '响应异常');
  for (const time of [null, '', '-']) assert.equal(probeMilliseconds(time), null);
  assert.equal(probeMilliseconds('0.023'), 23);
});
