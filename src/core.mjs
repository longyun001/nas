// Design references and implementation scope are documented in ../UPSTREAM.md.
import config from '../config.mjs';
export const STORAGE_KEY = 'nas-docker-dashboard-v4';
export const PREVIOUS_STORAGE_KEY = 'nas-docker-dashboard-v3';
export const LEGACY_KEY = 'nas-docker-dashboard';
export const THEME_KEY = 'nas-docker-dashboard-theme';
export const CATALOG_VERSION = 20261205;
export const GROUPS = config.groups;
export const DEFAULT_PREFS = config.prefs;
export const SERVICE_DEFS = config.services;
const text = (value, limit = 200) => typeof value === 'string' ? value.slice(0, limit).trim() : '';
const enumValue = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
export function safeUrl(value) {
  if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u001f\u007f]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
export function safeHost(value, fallback) {
  const candidate = text(value, 253);
  if (!candidate || /[\s/?#@\\]/u.test(candidate)) return fallback;
  try {
    const formatted = candidate.includes(':') && !candidate.startsWith('[') ? `[${candidate}]` : candidate;
    const url = new URL(`http://${formatted}`);
    if (url.port || url.username || url.password) return fallback;
    return url.hostname;
  } catch { return fallback; }
}
export function normalizePrefs(value = {}) {
  return {
    theme: enumValue(value.theme, ['light', 'dark', 'system'], DEFAULT_PREFS.theme),
    network: enumValue(value.network, ['auto', 'lan', 'wan'], DEFAULT_PREFS.network),
    lanHost: safeHost(value.lanHost, DEFAULT_PREFS.lanHost),
    wanHost: safeHost(value.wanHost, DEFAULT_PREFS.wanHost),
    autoCheck: typeof value.autoCheck === 'boolean' ? value.autoCheck : DEFAULT_PREFS.autoCheck,
    mobileLayout: enumValue(value.mobileLayout, ['compact', 'detail'], DEFAULT_PREFS.mobileLayout)
  };
}
export function identifyService(card) {
  const byContainer = SERVICE_DEFS.find(s => s.containerName && s.containerName === card.containerName);
  if (byContainer) return byContainer;
  const lower = text(card.name).toLowerCase();
  return SERVICE_DEFS.find(s => s.key === card.key || s.name.toLowerCase() === lower) ?? null;
}
export function defaultCards(now = new Date().toISOString()) {
  return SERVICE_DEFS.map(def => {
    const link = { label: def.linkLabel || '打开服务', url: `http://${DEFAULT_PREFS.lanHost}:${def.port}${def.path || '/'}` };
    if (def.lanUrl) link.lanUrl = def.lanUrl;
    if (def.wanUrl) link.wanUrl = def.wanUrl;
    return { ...def, access: def.access || 'auto', id: def.key, links: [link], createdAt: now, updatedAt: now };
  });
}
function normalizeLink(link, name) {
  const result = { label: text(link?.label, 40) || '打开服务' };
  for (const field of ['url', 'lanUrl', 'wanUrl']) {
    const value = link?.[field];
    if (value == null || typeof value === 'string' && !value.trim()) continue;
    const url = safeUrl(value);
    if (!url) throw new Error(`“${name}”含有无效链接，仅支持不含账号密码的 HTTP / HTTPS 地址`);
    result[field] = url;
  }
  if (!result.url && !result.lanUrl && !result.wanUrl) throw new Error(`“${name}”的入口缺少地址`);
  return result;
}
export function normalizeCard(input, index = 0) {
  const name = text(input?.name, 80);
  if (!input || typeof input !== 'object' || Array.isArray(input) || !name) throw new Error(`第 ${index + 1} 张卡片缺少有效名称`);
  const known = identifyService(input);
  const links = (Array.isArray(input.links) ? input.links : []).slice(0, 10)
    .map(link => normalizeLink(link, name));
  const tags = [...new Set((Array.isArray(input.tags) ? input.tags : []).map(t => text(t, 24)).filter(Boolean))].slice(0, 12);
  const safeId = text(input.id, 100).replace(/[^A-Za-z0-9_-]/gu, '') || `card-${index}`;
  const firstUrl = links[0] && new URL(links[0].lanUrl || links[0].url || links[0].wanUrl);
  return {
    id: safeId, key: known?.key ?? '', name,
    icon: text(input.icon, 24) || known?.icon || 'grid',
    description: text(input.description, 240), containerName: text(input.containerName, 120),
    port: firstUrl ? Number(firstUrl.port || (firstUrl.protocol === 'https:' ? 443 : 80)) : 0,
    internalPort: Math.max(0, Math.min(65535, Number(input.internalPort) || 0)),
    group: text(input.group, 40) || known?.group || (tags.includes('AI') ? GROUPS[0] : '我的服务'),
    access: enumValue(input.access, ['auto', 'lan'], known?.access || 'auto'),
    tags, links, favorite: input.favorite === true,
    createdAt: text(input.createdAt, 40), updatedAt: text(input.updatedAt, 40), lastOpenedAt: text(input.lastOpenedAt, 40)
    // Deliberately discard legacy static running/stopped values: they were not observations.
  };
}
export function normalizeData(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.cards) || input.cards.length > 500) throw new Error('请选择包含 cards 数组的导航备份，最多支持 500 张卡片');
  if (input.version > 4) throw new Error('此配置由更新版本导出，请先更新导航页');
  const used = new Set();
  const cards = input.cards.map((card, i) => {
    const normalized = normalizeCard(card, i);
    const originalId = normalized.id;
    for (let suffix = 1; used.has(normalized.id); suffix++) normalized.id = `${originalId.slice(0, 90)}-${suffix}`;
    used.add(normalized.id);
    return normalized;
  });
  const catalogVersion = Number.isSafeInteger(input.catalogVersion) && input.catalogVersion >= 0 ? input.catalogVersion : 0;
  return {
    version: 4,
    catalogVersion,
    prefs: normalizePrefs(input.prefs ?? { theme: input.theme }),
    groupOrder: orderedGroups(cards, input.groupOrder),
    collapsedGroups: groupList(input.collapsedGroups),
    cards,
    updatedAt: new Date().toISOString()
  };
}
export function newData() {
  return normalizeData({ catalogVersion: CATALOG_VERSION, prefs: DEFAULT_PREFS, cards: defaultCards() });
}
export function updateCatalog(data) {
  if (data.catalogVersion >= CATALOG_VERSION) return { data, catalogUpdated: false, catalogAdded: [] };
  const { cards } = data;
  // Only add newly introduced presets once. Preserve empty lists, edits, custom
  // links and cards deliberately removed after this catalog revision.
  const present = new Set(cards.map(card => identifyService(card)?.key).filter(Boolean));
  const occupiedIds = new Set(cards.map(card => card.id));
  const additions = cards.length ? defaultCards().filter(card => card.addedIn > (data.catalogVersion || 0) && !present.has(card.key))
    .slice(0, 500 - cards.length).map(card => {
    let id = card.id;
    for (let n = 1; occupiedIds.has(id); n++) id = `${card.id}-preset-${n}`;
    occupiedIds.add(id);
    return { ...card, id };
  }) : [];
  return { data: { ...data, catalogVersion: CATALOG_VERSION, cards: [...cards, ...additions] }, catalogUpdated: true, catalogAdded: additions.map(card => card.name) };
}
export function readState(storage) {
  try {
    const current = storage.getItem(STORAGE_KEY);
    if (current !== null) return { ...updateCatalog(normalizeData(JSON.parse(current))), migrated: false };
    const previous = storage.getItem(PREVIOUS_STORAGE_KEY);
    if (previous !== null) return { ...updateCatalog(normalizeData(JSON.parse(previous))), migrated: true };
    const legacy = storage.getItem(LEGACY_KEY);
    if (legacy !== null) {
      const data = normalizeData(JSON.parse(legacy));
      data.prefs.theme = enumValue(storage.getItem(THEME_KEY), ['dark', 'light', 'system'], data.prefs.theme);
      return { ...updateCatalog(data), migrated: true };
    }
    const data = newData();
    data.prefs.theme = enumValue(storage.getItem(THEME_KEY), ['dark', 'light', 'system'], data.prefs.theme);
    return { data, migrated: false };
  } catch {
    return { data: newData(), migrated: false, storageError: true };
  }
}
export function effectiveNetwork(prefs, pageHostname) {
  if (prefs.network !== 'auto') return prefs.network;
  const host = String(pageHostname).toLowerCase();
  return ['localhost', '127.0.0.1', '[::1]', prefs.lanHost].includes(host) ? 'lan' : 'wan';
}
export function effectiveUrl(value, prefs, pageHostname, card = null) {
  const safe = safeUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  const hosts = new Set([DEFAULT_PREFS.lanHost, DEFAULT_PREFS.wanHost, prefs.lanHost, prefs.wanHost]);
  const access = card ? card.access || identifyService(card)?.access : SERVICE_DEFS.find(service => String(service.port) === url.port)?.access;
  if (hosts.has(url.hostname)) url.hostname = access === 'lan' || effectiveNetwork(prefs, pageHostname) === 'lan' ? prefs.lanHost : prefs.wanHost;
  return url.href;
}
export function resolveLink(link, prefs, pageHostname, card = null) {
  if (!link) return null;
  const network = effectiveNetwork(prefs, pageHostname);
  const address = network === 'lan' ? link.lanUrl : link.wanUrl;
  if (address) return safeUrl(address);
  if (link.url) return effectiveUrl(link.url, prefs, pageHostname, card);
  return safeUrl(network === 'lan' ? link.wanUrl : link.lanUrl);
}
export function monitorKey(card, prefs = DEFAULT_PREFS) {
  const known = identifyService(card);
  const link = card.links[0];
  if (!known || !link) return null;
  const lanUrl = link.lanUrl || effectiveUrl(link.url, { ...prefs, network: 'lan' }, prefs.lanHost, card);
  if (!lanUrl) return null;
  const url = new URL(lanUrl);
  return url.hostname === DEFAULT_PREFS.lanHost && url.protocol === 'http:' && Number(url.port || 80) === known.port && url.pathname === (known.path || '/') && !url.search && !url.hash ? known.key : null;
}
export function probeMilliseconds(value) {
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/u.test(value)) return null;
  const milliseconds = Number(value) * 1000;
  return Number.isFinite(milliseconds) ? milliseconds : null;
}
function groupList(value) {
  return Array.isArray(value) ? [...new Set(value.slice(0, 500).map(group => text(group, 40)).filter(Boolean))] : [];
}
export function orderedGroups(cards, order = []) {
  const present = new Set(cards.map(card => card.group));
  return [...new Set([...groupList(order), ...GROUPS, ...present])].filter(group => present.has(group));
}
export function moveCard(cards, id, group, beforeId = null) {
  const card = cards.find(item => item.id === id);
  if (!card || id === beforeId || !group) return cards;
  const next = cards.filter(item => item.id !== id);
  const before = next.findIndex(item => item.group === group && item.id === beforeId);
  const last = next.findLastIndex(item => item.group === group);
  const index = before >= 0 ? before : last >= 0 ? last + 1 : next.length;
  next.splice(index, 0, { ...card, group });
  return next;
}
export function planImport(current, incoming, { group = '', mode = 'keep' } = {}) {
  const { cards: active } = incoming;
  if (mode === 'replace') {
    const data = { ...incoming, cards: active, catalogVersion: Math.max(incoming.catalogVersion, CATALOG_VERSION) };
    return { data, added: active, conflicts: [], replaced: current.cards.length };
  }
  const cards = [...current.cards];
  const added = [];
  const conflicts = [];
  const selected = active.filter(card => !group || card.group === group);
  for (const card of selected) {
    let index = cards.findIndex(existing => existing.id === card.id);
    // Treat a preset as the same shortcut only if each backup contains one
    // occurrence of that preset. Several cards may deliberately share a service.
    if (index < 0 && card.key && active.filter(item => item.key === card.key).length === 1) {
      const matches = current.cards.filter(item => item.key === card.key);
      if (matches.length === 1) index = cards.findIndex(item => item.id === matches[0].id);
    }
    if (index < 0) {
      cards.push(card);
      added.push(card);
      continue;
    }
    const existing = cards[index];
    conflicts.push({ existing, incoming: card });
    if (mode === 'update') cards[index] = { ...card, id: existing.id };
  }
  if (cards.length > 500) throw new Error('合并后超过 500 张卡片，请分组导入或减少当前卡片');
  return { data: { ...current, cards }, added, conflicts, replaced: mode === 'update' ? conflicts.length : 0 };
}
export function filterCards(cards, query = '', group = 'all') {
  const q = query.toLocaleLowerCase().trim();
  return cards.filter(card => (group === 'all' || group === 'favorites' && card.favorite || card.group === group) && (!q || [card.name, card.description, card.containerName, card.group, ...card.tags].join(' ').toLocaleLowerCase().includes(q))).sort((a, b) => {
    if (!q) return 0;
    return Number(b.name.toLocaleLowerCase().includes(q)) - Number(a.name.toLocaleLowerCase().includes(q));
  });
}
export function classifyHttp(value) {
  const code = Number(value);
  if (!Number.isInteger(code) || code < 100 || code > 599) return { label: '检测失败', tone: 'muted' };
  if (code === 401) return { label: '需要登录', tone: 'good' };
  if (code === 403) return { label: '访问受限', tone: 'warning' };
  if (code >= 200 && code < 400) return { label: '入口响应', tone: 'good' };
  if (code === 404) return { label: '未找到入口', tone: 'warning' };
  if (code >= 500) return { label: '响应异常', tone: 'warning' };
  return { label: `HTTP ${code}`, tone: 'muted' };
}
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/gu, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
