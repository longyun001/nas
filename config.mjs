import { access } from 'node:fs/promises';
import { isIP } from 'node:net';
import example from './config.example.mjs';

function networkList(values) {
  if (!Array.isArray(values) || values.length > 100) throw new Error('Invalid personal access network list');
  return [...new Set(values.map(value => {
    const match = typeof value === 'string' && /^([\da-f:.]+)(?:\/(\d{1,3}))?$/iu.exec(value);
    const family = match && isIP(match[1]);
    if (!family || match[0] !== value) throw new Error('Personal access entries must be IP addresses or CIDRs');
    if (match[2] === undefined) return match[1];
    const prefix = Number(match[2]);
    if (prefix > (family === 4 ? 32 : 128)) throw new Error('Invalid personal access CIDR prefix');
    return `${match[1]}/${prefix}`;
  }))];
}

function serviceAddress(value) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u001f\u007f]/u.test(value)) throw new Error('Invalid service address');
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Service addresses must be HTTP(S) without credentials');
  return url.href;
}

export function validateConfig(input) {
  if (!input || typeof input !== 'object') throw new Error('Config must be an object');
  if (!Array.isArray(input.groups) || !input.groups.length || input.groups.length > 30 || input.groups.some(group => typeof group !== 'string' || !group.trim() || group.length > 40)) throw new Error('Invalid groups');
  const prefs = input.prefs;
  if (!prefs || !['dark', 'light', 'system'].includes(prefs.theme) || !['auto', 'lan', 'wan'].includes(prefs.network) || typeof prefs.autoCheck !== 'boolean') throw new Error('Invalid preferences');
  const mobileLayout = prefs.mobileLayout ?? 'compact';
  if (!['compact', 'detail'].includes(mobileLayout)) throw new Error('Invalid mobile layout');
  const personalNetworks = networkList(input.personalNetworks ?? example.personalNetworks);
  const excludedNetworks = networkList(input.excludedNetworks ?? []);
  function host(value) {
    if (typeof value !== 'string' || !value || value.length > 253 || /[\s/?#@\\;{}'"$]/u.test(value)) throw new Error('Host must contain only an IP or hostname, without a port');
    const normalized = value.includes(':') && !value.startsWith('[') ? `[${value}]` : value;
    const parsed = new URL(`http://${normalized}`);
    if (parsed.port || parsed.username || parsed.password || parsed.pathname !== '/') throw new Error('Invalid host');
    return parsed.hostname;
  }
  const keys = new Set();
  if (!Array.isArray(input.services) || input.services.length > 100) throw new Error('Invalid services');
  const services = input.services.map(service => {
    if (!service || !/^[a-z][a-z0-9-]{0,39}$/u.test(service.key) || keys.has(service.key)) throw new Error('Service keys must be unique safe identifiers');
    keys.add(service.key);
    if (typeof service.name !== 'string' || !service.name.trim() || service.name.length > 80) throw new Error('Invalid service name');
    if (!Number.isInteger(service.port) || service.port < 1 || service.port > 65535) throw new Error('Invalid service port');
    if (!input.groups.includes(service.group)) throw new Error('Unknown service group');
    if (service.tags !== undefined && (!Array.isArray(service.tags) || service.tags.some(tag => typeof tag !== 'string' || tag.length > 24))) throw new Error('Invalid tags');
    const path = service.path ?? '/';
    if (typeof path !== 'string' || path.length > 512 || !/^\/(?:[\w.~-]+\/)*[\w.~-]*$/u.test(path) || path.split('/').some(part => part === '.' || part === '..') || /\s/u.test(path)) throw new Error('Invalid fixed service path');
    const access = service.access ?? 'auto';
    if (!['auto', 'lan'].includes(access)) throw new Error('Invalid service access mode');
    if (service.addedIn !== undefined && (!Number.isSafeInteger(service.addedIn) || service.addedIn < 1)) throw new Error('Invalid preset catalog revision');
    return {
      key: service.key, name: service.name.trim(), port: service.port, group: service.group, path, access,
      lanUrl: serviceAddress(service.lanUrl), wanUrl: serviceAddress(service.wanUrl), addedIn: service.addedIn,
      linkLabel: typeof service.linkLabel === 'string' ? service.linkLabel.slice(0, 40) : undefined,
      icon: typeof service.icon === 'string' ? service.icon.slice(0, 24) : 'grid',
      description: typeof service.description === 'string' ? service.description.slice(0, 240) : '',
      containerName: typeof service.containerName === 'string' ? service.containerName.slice(0, 120) : '',
      tags: (service.tags || []).slice(0, 12), favorite: service.favorite === true
    };
  });
  if (typeof input.enableHealth !== 'boolean') throw new Error('enableHealth must be a boolean');
  const remoteKeys = input.remoteKeys ?? [];
  if (!Array.isArray(remoteKeys) || new Set(remoteKeys).size !== remoteKeys.length) throw new Error('Expected a list of unique remote keys');
  for (const key of remoteKeys) {
    const app = services.find(entry => entry.key === key);
    if (typeof key !== 'string' || !app || ['login', 'home'].includes(key) || key.endsWith('-')) throw new Error('Invalid or reserved remote key');
    if (app.access === 'lan' || app.port === 8880 || app.path !== '/' || app.lanUrl || app.wanUrl) {
      throw new Error('Remote services require a dedicated HTTP port, root path and no URL overrides');
    }
  }
  return {
    remoteKeys: [...remoteKeys],
    enableHealth: input.enableHealth, personalNetworks, excludedNetworks, groups: [...input.groups], services,
    prefs: { theme: prefs.theme, network: prefs.network, lanHost: host(prefs.lanHost), wanHost: host(prefs.wanHost), autoCheck: prefs.autoCheck, mobileLayout }
  };
}

const localFile = new URL('./config.local.mjs', import.meta.url);
let selected = example;
try { await access(localFile); selected = (await import(localFile.href)).default; }
catch (error) { if (error.code !== 'ENOENT') throw error; }
export default validateConfig(selected);
