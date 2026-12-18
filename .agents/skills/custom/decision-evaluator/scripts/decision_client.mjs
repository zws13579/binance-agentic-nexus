#!/usr/bin/env node
/**
 * Universal Decision Model Client & Execution Kernel
 * Location: .agents/skills/custom/decision-evaluator/scripts/decision_client.mjs
 *
 * Pure Node.js (ESM) with zero external runtime dependencies.
 * Supports multiple calibrated decision model families and wire protocols:
 * - decisions_map: OpenRouter /v1/decisions, Magpie /v1/decisions, generic gateways
 * - gemini_native: Google Gemini /v1beta/decisions (gemini-decision-2, gemini-decision-1)
 * - openai_decisions: OpenAI /v1/decisions array schema (gpt-6-luna, gpt-5.6-luna, NIM /v1/decisions)
 * - cloudflare_native: Cloudflare Workers AI REST (@cf/cloudflare/clef, @cf/cloudflare/clef-flash)
 * - nvidia_nim: NVIDIA NIM /v1/systemone (nvidia/nemotron-3.5-decision-8b)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ENV_PATH = path.resolve(__dirname, '../../../../../.env');

export const DEFAULT_MODEL = 'models/gemini-decision-2';
export const SUPPORTED_PROTOCOLS = [
  'decisions_map',
  'gemini_native',
  'openai_decisions',
  'cloudflare_native',
  'nvidia_nim'
];

export const MODEL_CATALOG = [
  {
    id: 'models/gemini-decision-2',
    aliases: [
      'gemini-decision-2',
      'google/models/gemini-decision-2',
      'google/gemini-decision-2',
      'openrouter/google/gemini-decision-2'
    ],
    family: 'gemini',
    defaultProvider: 'gemini',
    inputCostPerM: 0.10,
    outputCostPerM: 0,
    maxScoreLevels: 255,
    multimodal: true,
    notes: 'Google frontier multimodal decision model (256K ctx, up to 1000 questions/call)'
  },
  {
    id: 'models/gemini-decision-1',
    aliases: [
      'gemini-decision-1',
      'google/models/gemini-decision-1',
      'google/gemini-decision-1',
      'openrouter/google/gemini-decision-1'
    ],
    family: 'gemini',
    defaultProvider: 'gemini',
    inputCostPerM: 0.10,
    outputCostPerM: 0,
    maxScoreLevels: 255,
    multimodal: true,
    notes: 'Google Gemini Decision v1 baseline'
  },
  {
    id: 'nvidia/nemotron-3.5-decision-8b',
    aliases: [
      'nvidia/nvidia/nemotron-3.5-decision-8b',
      'openrouter/nvidia/nemotron-3.5-decision-8b',
      'nemotron-3.5-decision-8b'
    ],
    family: 'nemotron',
    defaultProvider: 'nvidia',
    inputCostPerM: 0.042,
    outputCostPerM: 0,
    maxScoreLevels: 10,
    multimodal: false,
    notes: 'NVIDIA open-weights 8B decision model (NIM /v1/systemone, /v1/decisions, OpenRouter)'
  },
  {
    id: '@cf/cloudflare/clef',
    aliases: [
      'cloudflare/clef',
      'cloudflare-workers-ai/@cf/cloudflare/clef',
      'cloudflare-jev/@cf/cloudflare/clef',
      'openrouter/cloudflare/clef'
    ],
    family: 'clef',
    defaultProvider: 'cloudflare',
    inputCostPerM: 0.15,
    outputCostPerM: 0,
    maxScoreLevels: 255,
    multimodal: true,
    notes: 'Cloudflare Clef multimodal decision model (27B tier)'
  },
  {
    id: '@cf/cloudflare/clef-flash',
    aliases: [
      'cloudflare/clef-flash',
      'cloudflare-workers-ai/@cf/cloudflare/clef-flash',
      'cloudflare-jev/@cf/cloudflare/clef-flash',
      'openrouter/cloudflare/clef-flash'
    ],
    family: 'clef',
    defaultProvider: 'cloudflare',
    inputCostPerM: 0.05,
    outputCostPerM: 0,
    maxScoreLevels: 255,
    multimodal: true,
    notes: 'Cloudflare Clef-Flash ultra-low-latency multimodal decision model (9B tier)'
  },
  {
    id: 'openrouter/cloudflare/clef-2',
    aliases: ['cloudflare/clef-2', '@cf/cloudflare/clef-2'],
    family: 'clef',
    defaultProvider: 'openrouter',
    inputCostPerM: 0.24,
    outputCostPerM: 0,
    maxScoreLevels: 255,
    multimodal: true,
    notes: 'Cloudflare Clef 2 decision model via OpenRouter'
  },
  {
    id: 'openrouter/cloudflare/clef-omni',
    aliases: ['cloudflare/clef-omni', '@cf/cloudflare/clef-omni'],
    family: 'clef',
    defaultProvider: 'openrouter',
    inputCostPerM: 0.15,
    outputCostPerM: 0,
    maxScoreLevels: 255,
    multimodal: true,
    notes: 'Cloudflare Clef-Omni multimodal decision model'
  },
  {
    id: 'openrouter/liquid/d1.2',
    aliases: ['liquid/d1.2'],
    family: 'liquid',
    defaultProvider: 'openrouter',
    inputCostPerM: 0.02,
    outputCostPerM: 0,
    maxScoreLevels: 10,
    multimodal: false,
    notes: 'Liquid AI d1.2 lightweight decision model'
  },
  {
    id: 'openrouter/liquid/d1.3-ultra',
    aliases: ['liquid/d1.3-ultra'],
    family: 'liquid',
    defaultProvider: 'openrouter',
    inputCostPerM: 0.042,
    outputCostPerM: 0,
    maxScoreLevels: 10,
    multimodal: false,
    notes: 'Liquid AI d1.3-ultra high-accuracy decision & claim-check model'
  },
  {
    id: 'gpt-6-luna',
    aliases: ['openai/gpt-6-luna', 'openrouter/openai/gpt-6-luna', 'codex/gpt-6-luna'],
    family: 'openai',
    defaultProvider: 'openai',
    inputCostPerM: 0.10,
    outputCostPerM: 0,
    maxScoreLevels: 10,
    multimodal: true,
    notes: 'OpenAI Decisions API frontier model'
  },
  {
    id: 'gpt-5.6-luna',
    aliases: ['openai/gpt-5.6-luna', 'openrouter/openai/gpt-5.6-luna', 'codex/gpt-5.6-luna'],
    family: 'openai',
    defaultProvider: 'openai',
    inputCostPerM: 0.20,
    outputCostPerM: 0,
    maxScoreLevels: 10,
    multimodal: true,
    notes: 'OpenAI Decisions API gpt-5.6-luna'
  },
  {
    id: 'fastino/glide-v1.3',
    aliases: ['glide-v1.3', 'fastino/glide-1.3', 'openrouter/fastino/glide-v1.3'],
    family: 'fastino',
    defaultProvider: 'openrouter',
    inputCostPerM: 0.05,
    outputCostPerM: 0,
    maxScoreLevels: 10,
    multimodal: false,
    notes: 'Fastino GLiDE v1.3 distilled decision model'
  }
];

const clean = value => (typeof value === 'string' ? value.trim() : '');
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const setOwn = (obj, key, value) => Object.defineProperty(obj, key, {
  value,
  enumerable: true,
  writable: true,
  configurable: true
});

function hasNonEmptyMediaPayload(block) {
  if (typeof block.image_url === 'string' && clean(block.image_url)) return true;
  if (isPlainObject(block.image_url) && clean(block.image_url.url)) return true;
  if (isPlainObject(block.inline_data) && clean(block.inline_data.data)) return true;
  return ['uri', 'url', 'data', 'file_uri', 'file_id'].some(k => clean(block[k]).length > 0);
}

function isValidTypedContentBlock(block) {
  if (!isPlainObject(block)) return false;
  const type = clean(block.type).toLowerCase();
  if (!type) return false;
  if (type === 'text' || type === 'input_text') {
    return clean(block.text ?? block.content).length > 0;
  }
  if (['image', 'image_url', 'input_image', 'audio', 'input_audio', 'video', 'file', 'document', 'pdf'].includes(type)) {
    return hasNonEmptyMediaPayload(block);
  }
  return clean(block.text ?? block.content).length > 0 || hasNonEmptyMediaPayload(block);
}

function parsePositiveFloat(value) {
  const s = clean(String(value ?? ''));
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function loadEnvFile(envPath = DEFAULT_ENV_PATH) {
  const env = {};
  if (!fs.existsSync(envPath)) return env;
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.*)$/);
    if (!match) continue;
    let val = match[2].trim();
    if (val.startsWith('"') || val.startsWith("'")) {
      const end = val.indexOf(val[0], 1);
      val = end < 0 ? '' : val.slice(1, end);
    } else {
      val = val.split('#')[0].trim();
    }
    env[match[1]] = val;
  }
  return env;
}

export function isLoopbackUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function sanitizeEndpointForDisplay(rawUrl) {
  const raw = clean(rawUrl);
  if (!raw) return '(Unresolved)';
  try {
    const u = new URL(raw);
    u.username = '';
    u.password = '';
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return '(Invalid URL)';
  }
}

function assertSafeEndpointUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    const err = new Error('Invalid decision endpoint URL.');
    err.code = 'DECISION_CONFIG_INVALID_ENDPOINT';
    throw err;
  }
  if (parsed.username || parsed.password) {
    const err = new Error('Decision endpoint URL must not include embedded credentials.');
    err.code = 'DECISION_CONFIG_INVALID_ENDPOINT';
    throw err;
  }
  if (parsed.protocol === 'https:') return parsed;
  if (parsed.protocol === 'http:' && isLoopbackUrl(rawUrl)) return parsed;
  const err = new Error('Non-loopback decision endpoints must use HTTPS.');
  err.code = 'DECISION_CONFIG_INSECURE_ENDPOINT';
  throw err;
}

export function lookupExactCatalogModel(modelName) {
  const raw = clean(modelName);
  if (!raw) return null;
  const lower = raw.toLowerCase();
  for (const entry of MODEL_CATALOG) {
    if (entry.id.toLowerCase() === lower) return entry;
    for (const alias of entry.aliases) {
      if (alias.toLowerCase() === lower) return entry;
    }
  }
  return null;
}

export function lookupCatalogModel(modelName) {
  const raw = clean(modelName);
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const strippedDated = lower.replace(/-\d{8}$/, '');
  for (const entry of MODEL_CATALOG) {
    if (entry.id.toLowerCase() === lower || entry.id.toLowerCase() === strippedDated) return entry;
    for (const alias of entry.aliases) {
      if (alias.toLowerCase() === lower || alias.toLowerCase() === strippedDated) return entry;
    }
  }
  if (lower.includes('gemini-decision-2')) return MODEL_CATALOG[0];
  if (lower.includes('gemini-decision-1')) return MODEL_CATALOG[1];
  if (lower.includes('nemotron') && lower.includes('decision')) return MODEL_CATALOG[2];
  if (lower.includes('clef-flash')) return MODEL_CATALOG[4];
  if (lower.includes('clef-2')) return MODEL_CATALOG[5];
  if (lower.includes('clef-omni')) return MODEL_CATALOG[6];
  if (lower.includes('clef')) return MODEL_CATALOG[3];
  if (lower.includes('liquid/d1.3')) return MODEL_CATALOG[8];
  if (lower.includes('liquid/d1.2')) return MODEL_CATALOG[7];
  if (lower.includes('gpt-6-luna')) return MODEL_CATALOG[9];
  if (lower.includes('gpt-5.6-luna')) return MODEL_CATALOG[10];
  if (lower.includes('glide')) return MODEL_CATALOG[11];
  return null;
}

export function listKnownModels() {
  return MODEL_CATALOG.map(entry => ({
    id: entry.id,
    aliases: entry.aliases,
    family: entry.family,
    defaultProvider: entry.defaultProvider,
    inputCostPerM: entry.inputCostPerM,
    outputCostPerM: entry.outputCostPerM,
    maxScoreLevels: entry.maxScoreLevels,
    multimodal: entry.multimodal,
    notes: entry.notes
  }));
}

const OFFICIAL_PROVIDER_HOSTS = {
  'generativelanguage.googleapis.com': 'gemini',
  'api.openai.com': 'openai',
  'openrouter.ai': 'openrouter',
  'api.openrouter.ai': 'openrouter',
  'api.cloudflare.com': 'cloudflare',
  'integrate.api.nvidia.com': 'nvidia'
};

function getOfficialProviderForUrl(rawUrl) {
  const raw = clean(rawUrl);
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return '';
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    return OFFICIAL_PROVIDER_HOSTS[host] || '';
  } catch {
    return '';
  }
}

function inferProviderFromUrl(rawUrl) {
  const raw = clean(rawUrl);
  if (!raw) return '';
  if (isLoopbackUrl(raw)) return 'magpie';
  return getOfficialProviderForUrl(raw);
}

function inferProviderFromModel(model) {
  const m = clean(model).toLowerCase();
  if (!m) return 'gemini';
  if (m.startsWith('openrouter/') || m.startsWith('liquid/') || m.startsWith('fastino/') || m === 'cloudflare/clef-2' || m === 'cloudflare/clef-omni') {
    return 'openrouter';
  }
  if (/^(?:google\/)?(?:models\/)?gemini-decision-/i.test(m)) return 'gemini';
  if (/^(?:openai\/|codex\/)?gpt-(?:5\.6|6).*luna/i.test(m)) return 'openai';
  if (/^nvidia\/(?:nvidia\/)?nemotron-.*decision/i.test(m)) return 'nvidia';
  if (m.startsWith('@cf/cloudflare/clef') || m.startsWith('cloudflare-workers-ai/@cf/cloudflare/clef') || m.startsWith('cloudflare-jev/@cf/cloudflare/clef') || m === 'cloudflare/clef' || m === 'cloudflare/clef-flash') {
    return 'cloudflare';
  }
  const catalogEntry = lookupCatalogModel(m);
  if (catalogEntry?.defaultProvider) return catalogEntry.defaultProvider;
  return 'decisions';
}

function inferProtocolFromEndpoint(endpoint, providerHint, model) {
  const p = clean(providerHint).toLowerCase();
  if (p === 'gemini' || p === 'google') return 'gemini_native';
  if (p === 'openai') return 'openai_decisions';
  if (p === 'cloudflare') {
    if (isLoopbackUrl(endpoint) && /\/v1\/decisions(?:\/|$)/.test(endpoint)) return 'decisions_map';
    return 'cloudflare_native';
  }
  if (p === 'nvidia') {
    if (/\/v1\/decisions(?:\/|$)/.test(endpoint)) return 'openai_decisions';
    return 'nvidia_nim';
  }
  if (p === 'decisions' || p === 'openrouter' || p === 'systemone') return 'decisions_map';

  try {
    const u = new URL(endpoint);
    const pathname = u.pathname.toLowerCase();
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (pathname.includes('/v1beta/decisions')) return 'gemini_native';
    if (pathname.includes('/ai/run/')) return 'cloudflare_native';
    if (pathname.includes('/v1/magpie/native/nvidia/v1/systemone')) return 'nvidia_nim';
    if (pathname.includes('/v1/magpie/native/nvidia/v1/decisions')) return 'openai_decisions';
    if (host === 'api.openai.com' && pathname.includes('/decisions')) return 'openai_decisions';
    if (host === 'integrate.api.nvidia.com' && pathname.includes('/decisions')) return 'openai_decisions';
    if (host === 'integrate.api.nvidia.com' && pathname.includes('/systemone')) return 'nvidia_nim';
    if (pathname.includes('/decisions')) return 'decisions_map';
  } catch {
    // Fall through
  }
  if (clean(model).toLowerCase().startsWith('nvidia/') && !clean(model).toLowerCase().startsWith('openrouter/') && endpoint.includes('/systemone')) {
    return 'nvidia_nim';
  }
  return 'decisions_map';
}

function normalizeNvidiaModelId(model) {
  const m = clean(model).replace(/^openrouter\//i, '');
  if (/^nvidia\/nvidia\//i.test(m)) return m.slice('nvidia/'.length);
  if (/^nemotron-3\.5-decision-8b$/i.test(m)) return `nvidia/${m}`;
  return m;
}

function normalizeOpenRouterModelId(model) {
  const m = clean(model);
  const stripped = m.toLowerCase().startsWith('openrouter/') ? m.slice('openrouter/'.length) : m;
  const dateMatch = stripped.match(/(-\d{8})$/);
  const dateSuffix = dateMatch ? dateMatch[1] : '';
  const base = dateSuffix ? stripped.slice(0, -dateSuffix.length) : stripped;
  const entry = lookupExactCatalogModel(base);
  if (entry?.defaultProvider === 'openrouter') {
    return `${entry.id.replace(/^openrouter\//i, '')}${dateSuffix}`;
  }
  if (entry) {
    const orAlias = entry.aliases.find(a => a.toLowerCase().startsWith('openrouter/'));
    if (orAlias) return `${orAlias.slice('openrouter/'.length)}${dateSuffix}`;
  }
  return stripped;
}

function normalizeMagpieDecisionsModelId(model) {
  const rawModel = clean(model);
  const cfStripped = rawModel.replace(/^(?:cloudflare-workers-ai|cloudflare-jev)\//i, '');
  const lower = cfStripped.toLowerCase();
  if (lower === 'cloudflare/clef' || lower === 'cloudflare/clef-flash') {
    return `@cf/${cfStripped}`;
  }
  const exact = lookupExactCatalogModel(cfStripped)
    || (lower.startsWith('openrouter/') ? lookupExactCatalogModel(cfStripped.slice('openrouter/'.length)) : null);
  if (exact?.defaultProvider === 'openrouter') {
    return `openrouter/${exact.id.replace(/^openrouter\//i, '')}`;
  }
  if (!cfStripped.includes('/')) {
    const dateMatch = cfStripped.match(/(-\d{8})$/);
    if (dateMatch) {
      const dateSuffix = dateMatch[1];
      const base = cfStripped.slice(0, -dateSuffix.length);
      const datedExact = lookupExactCatalogModel(base);
      if (datedExact?.defaultProvider === 'openrouter') {
        return `openrouter/${datedExact.id.replace(/^openrouter\//i, '')}${dateSuffix}`;
      }
    }
  }
  return cfStripped;
}

function isCloudflareNativeModel(model) {
  const raw = clean(model);
  if (!raw) return false;
  const entry = lookupExactCatalogModel(raw) || lookupExactCatalogModel(raw.replace(/-\d{8}$/, ''));
  if (entry) return entry.defaultProvider === 'cloudflare';
  const stripped = raw.replace(/^(?:cloudflare-workers-ai|cloudflare-jev)\//i, '').toLowerCase();
  if (/^(?:@cf\/)?(?:models\/|google\/|openai\/|codex\/|nvidia\/|liquid\/|fastino\/)/.test(stripped)) {
    return false;
  }
  return stripped.startsWith('@cf/') || stripped.startsWith('cloudflare/');
}

function normalizeCloudflareModelId(model) {
  let m = clean(model).replace(/^(?:cloudflare-workers-ai|cloudflare-jev|openrouter)\//i, '');
  if (!m) return '@cf/cloudflare/clef';
  if (m.startsWith('@cf/')) return m;
  return `@cf/${m.replace(/^cloudflare\//i, 'cloudflare/')}`;
}

function extractCloudflareEndpointModel(endpoint) {
  const raw = clean(endpoint);
  if (!raw) return '';
  try {
    const u = new URL(raw);
    const match = u.pathname.match(/\/ai\/run\/(.+?)\/?$/i);
    if (match && clean(match[1])) {
      return normalizeCloudflareModelId(decodeURIComponent(match[1]));
    }
  } catch {
    // Ignore malformed endpoint URL here
  }
  return '';
}

function resolveMagpieRoute(baseUrl, model, explicitProvider) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return {
      endpoint: baseUrl,
      protocol: 'decisions_map',
      effectiveModel: clean(model)
    };
  }
  const origin = parsed.origin;
  const trimmedPath = parsed.pathname.replace(/\/+$/, '');
  const baseWithV1 = trimmedPath === '' ? `${origin}/v1` : trimmedPath === '/v1' ? `${origin}/v1` : `${origin}${trimmedPath}`;
  const rawModel = clean(model);
  const lower = rawModel.toLowerCase();

  // Bare NVIDIA decision model on Magpie needs native NVIDIA route unless OpenRouter route was requested.
  if (!lower.startsWith('openrouter/') && (lower.startsWith('nvidia/') || lower === 'nemotron-3.5-decision-8b')) {
    const normModel = normalizeNvidiaModelId(rawModel);
    if (clean(explicitProvider).toLowerCase() === 'openai') {
      return {
        endpoint: `${origin}/v1/magpie/native/nvidia/v1/decisions`,
        protocol: 'openai_decisions',
        effectiveModel: normModel
      };
    }
    return {
      endpoint: `${origin}/v1/magpie/native/nvidia/v1/systemone`,
      protocol: 'nvidia_nim',
      effectiveModel: normModel
    };
  }

  // Strip/canonicalize prefixes for Magpie /v1/decisions
  const effectiveModel = normalizeMagpieDecisionsModelId(rawModel);
  const decisionsEndpoint = trimmedPath.endsWith('/decisions')
    ? `${origin}${trimmedPath}`
    : `${baseWithV1}/decisions`;

  return {
    endpoint: decisionsEndpoint,
    protocol: 'decisions_map',
    effectiveModel
  };
}

function resolveApiKey(fileEnv, provider, explicitOverrideKey, { allowProviderSpecificKey = true } = {}) {
  if (clean(explicitOverrideKey)) return clean(explicitOverrideKey);
  const primary = clean(fileEnv.DECISION_API_KEY);
  if (primary) return primary;
  if (!allowProviderSpecificKey) return '';
  const p = clean(provider).toLowerCase();
  if (p === 'gemini' || p === 'google') return clean(fileEnv.GEMINI_API_KEY || fileEnv.GOOGLE_API_KEY);
  if (p === 'openai') return clean(fileEnv.OPENAI_API_KEY);
  if (p === 'openrouter') return clean(fileEnv.OPENROUTER_API_KEY);
  if (p === 'nvidia') return clean(fileEnv.NVIDIA_API_KEY);
  if (p === 'cloudflare') return clean(fileEnv.CLOUDFLARE_API_TOKEN || fileEnv.CF_API_TOKEN);
  return '';
}

/**
 * Pure configuration resolution.
 * Project .env controls enablement; process-level API keys never silently turn on remote calls.
 */
export function resolveDecisionConfig(fileEnv = {}, runtimeEnv = {}, overrides = {}) {
  const pick = key => clean(overrides[key]) || clean(runtimeEnv[key]) || clean(fileEnv[key]);

  const explicitModel = clean(overrides.model) || pick('DECISION_MODEL');
  let model = explicitModel || DEFAULT_MODEL;
  const explicitProvider = clean(overrides.provider) || clean(runtimeEnv.DECISION_PROVIDER) || clean(fileEnv.DECISION_PROVIDER);
  const explicitEndpoint = clean(overrides.endpoint) || clean(runtimeEnv.DECISION_ENDPOINT) || clean(fileEnv.DECISION_ENDPOINT);
  const explicitBaseUrl = clean(overrides.baseUrl) || clean(runtimeEnv.DECISION_BASE_URL) || clean(fileEnv.DECISION_BASE_URL);
  const accountId = clean(overrides.accountId) || clean(runtimeEnv.DECISION_ACCOUNT_ID) || clean(fileEnv.DECISION_ACCOUNT_ID);

  const normalizedExplicitProvider = (explicitProvider && explicitProvider.toLowerCase() !== 'auto')
    ? explicitProvider.toLowerCase()
    : '';
  const targetUrlForProvider = explicitEndpoint || explicitBaseUrl;
  const provider = normalizedExplicitProvider
    || inferProviderFromUrl(targetUrlForProvider)
    || inferProviderFromModel(model);

  const normalizedProvider = clean(provider).toLowerCase() === 'google' ? 'gemini' : clean(provider).toLowerCase();
  const allowProviderSpecificKey = !targetUrlForProvider
    || getOfficialProviderForUrl(targetUrlForProvider) === normalizedProvider;

  const fileEnabledFlag = clean(fileEnv.DECISION_ENABLED).toLowerCase();
  const explicitlyDisabledInFile = fileEnabledFlag === 'false' || fileEnabledFlag === '0';
  const fileApiKey = resolveApiKey(fileEnv, provider, overrides.apiKey, { allowProviderSpecificKey });
  const fileEndpointOrBase = clean(fileEnv.DECISION_ENDPOINT) || clean(fileEnv.DECISION_BASE_URL);
  const hasExplicitCallSiteTarget = Boolean(clean(overrides.endpoint) || clean(overrides.baseUrl) || clean(overrides.apiKey));

  let enabled = false;
  if (!explicitlyDisabledInFile) {
    if (hasExplicitCallSiteTarget) {
      enabled = true;
    } else if (fileApiKey) {
      enabled = true;
    } else if (fileEndpointOrBase && isLoopbackUrl(fileEndpointOrBase)) {
      enabled = true;
    } else if ((fileEnabledFlag === 'true' || fileEnabledFlag === '1') && (fileEndpointOrBase || clean(fileEnv.DECISION_PROVIDER))) {
      enabled = true;
    }
  }

  let endpoint = null;
  let protocol = 'decisions_map';
  let effectiveModel = model;

  if (explicitEndpoint) {
    endpoint = explicitEndpoint;
    protocol = inferProtocolFromEndpoint(endpoint, normalizedExplicitProvider, model);
    if (!explicitModel && protocol === 'cloudflare_native') {
      const pathModel = extractCloudflareEndpointModel(endpoint);
      if (pathModel) {
        model = pathModel;
        effectiveModel = pathModel;
      }
    }
    let endpointPathname = '';
    try {
      endpointPathname = new URL(endpoint).pathname.toLowerCase();
    } catch {
      // Ignore malformed endpoint URL here
    }
    if (protocol === 'nvidia_nim' || provider === 'nvidia' || endpointPathname.includes('/v1/magpie/native/nvidia/')) {
      effectiveModel = normalizeNvidiaModelId(model);
    } else if (provider === 'openrouter') {
      effectiveModel = normalizeOpenRouterModelId(model);
    } else if (provider === 'magpie' && protocol === 'decisions_map') {
      effectiveModel = normalizeMagpieDecisionsModelId(model);
    } else if (protocol === 'cloudflare_native' && isCloudflareNativeModel(model)) {
      effectiveModel = normalizeCloudflareModelId(model);
    }
  } else if (explicitBaseUrl) {
    if (provider === 'magpie' || isLoopbackUrl(explicitBaseUrl)) {
      const magpie = resolveMagpieRoute(explicitBaseUrl, model, explicitProvider);
      endpoint = magpie.endpoint;
      protocol = magpie.protocol;
      effectiveModel = magpie.effectiveModel;
    } else {
      const trimmed = explicitBaseUrl.replace(/\/+$/, '');
      let pathname = '';
      try {
        pathname = new URL(trimmed).pathname.replace(/\/+$/, '');
      } catch {
        // Keep raw behavior for malformed URLs so safety check throws clearly when used
      }
      const baseUrlOfficialProvider = getOfficialProviderForUrl(trimmed);
      if (provider === 'gemini' || baseUrlOfficialProvider === 'gemini') {
        endpoint = pathname.endsWith('/v1beta/decisions')
          ? trimmed
          : pathname.endsWith('/v1beta')
            ? `${trimmed}/decisions`
            : `${trimmed}/v1beta/decisions`;
        protocol = 'gemini_native';
      } else if (provider === 'cloudflare' || baseUrlOfficialProvider === 'cloudflare') {
        const cfModel = isCloudflareNativeModel(model) ? normalizeCloudflareModelId(model) : model;
        endpoint = pathname.includes('/ai/run/')
          ? trimmed
          : accountId
            ? `${trimmed}/accounts/${accountId}/ai/run/${cfModel}`
            : `${trimmed}/ai/run/${cfModel}`;
        protocol = 'cloudflare_native';
        effectiveModel = cfModel;
      } else if (provider === 'nvidia' || baseUrlOfficialProvider === 'nvidia') {
        if (pathname.endsWith('/decisions')) {
          endpoint = trimmed;
          protocol = 'openai_decisions';
        } else {
          endpoint = pathname.endsWith('/systemone')
            ? trimmed
            : pathname === ''
              ? `${trimmed}/v1/systemone`
              : `${trimmed}/systemone`;
          protocol = 'nvidia_nim';
        }
        effectiveModel = normalizeNvidiaModelId(model);
      } else if (provider === 'openai' || baseUrlOfficialProvider === 'openai') {
        endpoint = pathname.endsWith('/decisions')
          ? trimmed
          : pathname === ''
            ? `${trimmed}/v1/decisions`
            : `${trimmed}/decisions`;
        protocol = 'openai_decisions';
      } else if (baseUrlOfficialProvider === 'openrouter') {
        endpoint = pathname.endsWith('/decisions')
          ? trimmed
          : pathname === ''
            ? `${trimmed}/api/v1/decisions`
            : pathname === '/api'
              ? `${trimmed}/v1/decisions`
              : `${trimmed}/decisions`;
        protocol = 'decisions_map';
        effectiveModel = normalizeOpenRouterModelId(model);
      } else {
        endpoint = pathname.endsWith('/decisions')
          ? trimmed
          : pathname === ''
            ? `${trimmed}/v1/decisions`
            : `${trimmed}/decisions`;
        protocol = 'decisions_map';
        if (provider === 'openrouter') effectiveModel = normalizeOpenRouterModelId(model);
      }
    }
  } else {
    if (provider === 'gemini' || provider === 'google') {
      endpoint = 'https://generativelanguage.googleapis.com/v1beta/decisions';
      protocol = 'gemini_native';
    } else if (provider === 'openai') {
      endpoint = 'https://api.openai.com/v1/decisions';
      protocol = 'openai_decisions';
    } else if (provider === 'openrouter') {
      endpoint = 'https://openrouter.ai/api/v1/decisions';
      protocol = 'decisions_map';
      effectiveModel = normalizeOpenRouterModelId(model);
    } else if (provider === 'nvidia') {
      endpoint = 'https://integrate.api.nvidia.com/v1/systemone';
      protocol = 'nvidia_nim';
      effectiveModel = normalizeNvidiaModelId(model);
    } else if (provider === 'cloudflare') {
      const cfModel = isCloudflareNativeModel(model) ? normalizeCloudflareModelId(model) : model;
      endpoint = accountId ? `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${cfModel}` : null;
      protocol = 'cloudflare_native';
      effectiveModel = cfModel;
    }
  }

  const loopback = endpoint ? isLoopbackUrl(endpoint) : false;
  const requiresApiKey = endpoint ? !loopback : true;
  const apiKey = fileApiKey;

  const overrideIn = parsePositiveFloat(overrides.inputCostPerM ?? runtimeEnv.DECISION_INPUT_COST_PER_M ?? fileEnv.DECISION_INPUT_COST_PER_M);
  const overrideOut = parsePositiveFloat(overrides.outputCostPerM ?? runtimeEnv.DECISION_OUTPUT_COST_PER_M ?? fileEnv.DECISION_OUTPUT_COST_PER_M);
  const pricingOverride = (overrideIn !== null || overrideOut !== null)
    ? { inputCostPerM: overrideIn ?? 0, outputCostPerM: overrideOut ?? 0 }
    : null;

  return {
    enabled,
    provider,
    protocol,
    endpoint,
    baseUrl: explicitBaseUrl || null,
    model,
    effectiveModel,
    apiKey,
    accountId: accountId || null,
    isLoopback: loopback,
    requiresApiKey,
    pricingOverride
  };
}

export function getConfig(overrides = {}, envPath = DEFAULT_ENV_PATH) {
  return resolveDecisionConfig(loadEnvFile(envPath), process.env, overrides);
}

/** Flatten structured `{ question, goal, inputs }` instructions into clean plain text when a provider expects string/multimodal content. */
export function flattenInstructions(instructions) {
  if (typeof instructions === 'string') return instructions;
  if (Array.isArray(instructions)) {
    if (instructions.length > 0 && instructions.every(item => isValidTypedContentBlock(item))) return instructions;
    return instructions.map(item => (typeof item === 'string' ? item : JSON.stringify(item))).join('\n');
  }
  if (isPlainObject(instructions)) {
    if (isValidTypedContentBlock(instructions)) return instructions;
    const parts = [];
    if (clean(instructions.question)) parts.push(`Question: ${clean(instructions.question)}`);
    if (clean(instructions.goal)) parts.push(`Goal: ${clean(instructions.goal)}`);
    if (clean(instructions.inputs)) parts.push(`Inputs: ${clean(instructions.inputs)}`);
    for (const [k, v] of Object.entries(instructions)) {
      if (['question', 'goal', 'inputs', 'criteria'].includes(k)) continue;
      if (v !== undefined && v !== null && String(v).trim()) {
        parts.push(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
      }
    }
    return parts.join('\n');
  }
  return String(instructions ?? '');
}

function normalizeCriteriaForChoice(qId, q) {
  let criteria = q.criteria;
  if (!criteria && Array.isArray(q.choices)) {
    criteria = {};
    for (const item of q.choices) {
      if (typeof item === 'string') {
        const key = clean(item);
        if (!key) throw new Error(`Choice question [${qId}] contains an empty choice option.`);
        if (Object.hasOwn(criteria, key)) throw new Error(`Choice question [${qId}] contains duplicate option "${key}".`);
        setOwn(criteria, key, key);
      } else if (isPlainObject(item) && clean(item.value)) {
        const key = clean(item.value);
        if (Object.hasOwn(criteria, key)) throw new Error(`Choice question [${qId}] contains duplicate option "${key}".`);
        setOwn(criteria, key, clean(item.description) || key);
      } else {
        throw new Error(`Choice question [${qId}] contains an invalid choice item.`);
      }
    }
  } else if (!criteria && Array.isArray(q.options)) {
    criteria = {};
    for (const opt of q.options) {
      if (typeof opt !== 'string' || !clean(opt)) {
        throw new Error(`Choice question [${qId}] contains an invalid choice option.`);
      }
      const key = clean(opt);
      if (Object.hasOwn(criteria, key)) throw new Error(`Choice question [${qId}] contains duplicate option "${key}".`);
      setOwn(criteria, key, key);
    }
  } else if (isPlainObject(criteria) && Array.isArray(criteria.options)) {
    const map = {};
    for (const opt of criteria.options) {
      if (typeof opt !== 'string' || !clean(opt)) {
        throw new Error(`Choice question [${qId}] contains an invalid choice option.`);
      }
      const key = clean(opt);
      if (Object.hasOwn(map, key)) throw new Error(`Choice question [${qId}] contains duplicate option "${key}".`);
      setOwn(map, key, key);
    }
    criteria = map;
  }
  if (!isPlainObject(criteria)) {
    throw new Error(`Choice question [${qId}] requires a criteria map (e.g. {"optA": "..."}).`);
  }
  const normalizedMap = {};
  for (const [rawKey, val] of Object.entries(criteria)) {
    const key = clean(rawKey);
    if (!key) throw new Error(`Choice question [${qId}] contains an empty option key.`);
    if (Object.hasOwn(normalizedMap, key)) {
      throw new Error(`Choice question [${qId}] contains duplicate option key "${key}".`);
    }
    setOwn(normalizedMap, key, typeof val === 'string' ? (clean(val) || key) : String(val ?? key));
  }
  const optCount = Object.keys(normalizedMap).length;
  if (optCount < 2 || optCount > 255) {
    throw new Error(`Choice question [${qId}] requires 2 to 255 options.`);
  }
  return normalizedMap;
}

function normalizeCriteriaForScore(qId, q) {
  let criteria = q.criteria;
  if (!criteria && q.levels) criteria = q.levels;
  else if (isPlainObject(criteria) && Array.isArray(criteria.levels)) criteria = criteria.levels;
  if (isPlainObject(criteria)) criteria = Object.values(criteria);
  if (Array.isArray(criteria)) {
    criteria = criteria.map(item => {
      if (typeof item === 'string') {
        const desc = clean(item);
        if (!desc) throw new Error(`Score question [${qId}] contains an empty level description.`);
        return desc;
      }
      if (isPlainObject(item)) {
        const desc = clean(item.description) || clean(item.label);
        if (!desc) throw new Error(`Score question [${qId}] contains an empty level object.`);
        return desc;
      }
      const desc = clean(String(item ?? ''));
      if (!desc) throw new Error(`Score question [${qId}] contains an empty level.`);
      return desc;
    });
  }
  if (!Array.isArray(criteria) || criteria.length < 2 || criteria.length > 255) {
    throw new Error(`Score question [${qId}] requires a criteria array of 2 to 255 levels.`);
  }
  return criteria;
}

function hasValidInstructions(instructions) {
  if (typeof instructions === 'string') return clean(instructions).length > 0;
  if (Array.isArray(instructions)) {
    if (instructions.length === 0) return false;
    const hasTypedItem = instructions.some(item => isPlainObject(item) && Object.hasOwn(item, 'type'));
    if (hasTypedItem) {
      return instructions.every(item => (typeof item === 'string' ? clean(item).length > 0 : isValidTypedContentBlock(item)));
    }
    return clean(String(flattenInstructions(instructions))).length > 0;
  }
  if (isPlainObject(instructions)) {
    if (Object.hasOwn(instructions, 'type')) return isValidTypedContentBlock(instructions);
    return clean(flattenInstructions(instructions)).length > 0;
  }
  return false;
}

/**
 * Normalize and self-heal decision payload across map/array question layouts and legacy schemas.
 */
export function validateAndNormalizePayload(payload) {
  if (!isPlainObject(payload)) {
    throw new Error('Payload must be a JSON object.');
  }
  const rawState = payload.state !== undefined ? payload.state : payload.input;
  if (rawState === undefined || rawState === null) {
    throw new Error('Missing evaluation state (state or input).');
  }

  let questionsMap = payload.questions;
  if (Array.isArray(questionsMap)) {
    const converted = {};
    for (const item of questionsMap) {
      if (!isPlainObject(item) || !clean(item.name)) {
        throw new Error('Array-style questions require a non-empty name field.');
      }
      const qName = clean(item.name);
      if (Object.hasOwn(converted, qName)) {
        throw new Error(`Duplicate question name "${qName}" in questions array.`);
      }
      setOwn(converted, qName, item);
    }
    questionsMap = converted;
  }

  if (!isPlainObject(questionsMap) || Object.keys(questionsMap).length === 0) {
    throw new Error('Missing evaluation questions.');
  }

  const normalizedQuestions = {};
  for (const [qId, qDef] of Object.entries(questionsMap)) {
    if (!isPlainObject(qDef)) {
      throw new Error(`Question [${qId}] must be an object.`);
    }
    const q = { ...qDef };
    const rawType = clean(q.type).toLowerCase();
    const canonicalType = rawType === 'predicate' ? 'noul' : rawType;
    if (!['choice', 'noul', 'score'].includes(canonicalType)) {
      throw new Error(`Question [${qId}] has unsupported type "${q.type}" (expected noul, choice, or score).`);
    }
    q.type = canonicalType;

    if (isPlainObject(q.instructions) && q.instructions.criteria && !q.criteria) {
      q.criteria = q.instructions.criteria;
      const cloned = { ...q.instructions };
      delete cloned.criteria;
      q.instructions = cloned;
    }

    if (!hasValidInstructions(q.instructions)) {
      throw new Error(`Question [${qId}] is missing instructions.`);
    }

    if (q.type === 'choice') {
      q.criteria = normalizeCriteriaForChoice(qId, q);
    } else if (q.type === 'score') {
      q.criteria = normalizeCriteriaForScore(qId, q);
    } else if (q.type === 'noul' && isPlainObject(q.criteria) && Object.keys(q.criteria).length === 0) {
      delete q.criteria;
    }

    delete q.levels;
    delete q.choices;
    delete q.options;
    delete q.name;
    setOwn(normalizedQuestions, qId, q);
  }

  return {
    state: rawState,
    model: clean(payload.model) || undefined,
    questions: normalizedQuestions
  };
}

function serializeStateForTextInput(state) {
  if (typeof state === 'string') return state;
  if (Array.isArray(state) && state.length > 0 && state.every(item => isValidTypedContentBlock(item))) return state;
  if (isPlainObject(state) && isValidTypedContentBlock(state)) return state;
  return JSON.stringify(state);
}

function inferModelFamily(model) {
  const m = clean(model);
  if (!m) return null;
  const entry = lookupExactCatalogModel(m) || lookupExactCatalogModel(m.replace(/-\d{8}$/, ''));
  if (entry?.family) return entry.family;
  const lower = m.toLowerCase().replace(/^openrouter\//, '');
  const withoutCf = lower.replace(/^@cf\//, '');
  if (/^(?:google\/)?(?:models\/)?gemini-/.test(withoutCf)) return 'gemini';
  if (/^(?:openai\/|codex\/)?gpt-/.test(withoutCf)) return 'openai';
  if (withoutCf.startsWith('nvidia/')) return 'nemotron';
  if (withoutCf.startsWith('liquid/')) return 'liquid';
  if (withoutCf.startsWith('fastino/')) return 'fastino';
  if (/^(?:@cf\/|cloudflare-workers-ai\/|cloudflare-jev\/|cloudflare\/)/.test(lower)) return 'clef';
  return null;
}

const KNOWN_PROVIDERS = new Set([
  'auto',
  'magpie',
  'gemini',
  'google',
  'openai',
  'openrouter',
  'cloudflare',
  'nvidia',
  'decisions',
  'systemone'
]);

const OFFICIAL_PROVIDER_PROTOCOLS = {
  gemini: ['gemini_native'],
  openai: ['openai_decisions'],
  openrouter: ['decisions_map'],
  cloudflare: ['cloudflare_native'],
  nvidia: ['nvidia_nim', 'openai_decisions']
};

function assertProviderEndpointCompatibility(resolvedConfig) {
  const rawProvider = clean(resolvedConfig.provider).toLowerCase();
  if (rawProvider && !KNOWN_PROVIDERS.has(rawProvider)) {
    const err = new Error(`Unsupported decision provider "${rawProvider}".`);
    err.code = 'DECISION_CONFIG_INVALID_PROVIDER';
    throw err;
  }

  const endpoint = clean(resolvedConfig.endpoint);
  if (!endpoint) return;
  const officialEndpointProvider = getOfficialProviderForUrl(endpoint);
  if (!officialEndpointProvider) return;

  if (rawProvider && rawProvider !== 'auto') {
    const normalizedProvider = rawProvider === 'google' ? 'gemini' : rawProvider;
    if (normalizedProvider !== officialEndpointProvider) {
      const err = new Error(
        `Provider "${rawProvider}" conflicts with official endpoint host for "${officialEndpointProvider}".`
      );
      err.code = 'DECISION_INCOMPATIBLE_PROVIDER_ENDPOINT';
      throw err;
    }
  }

  const protocol = clean(resolvedConfig.protocol).toLowerCase() || 'decisions_map';
  const allowedProtocols = OFFICIAL_PROVIDER_PROTOCOLS[officialEndpointProvider];
  if (allowedProtocols && !allowedProtocols.includes(protocol)) {
    const err = new Error(
      `Protocol "${protocol}" conflicts with official endpoint host for "${officialEndpointProvider}".`
    );
    err.code = 'DECISION_INCOMPATIBLE_PROVIDER_ENDPOINT';
    throw err;
  }
}

function assertProviderModelCompatibility(effectiveModel, resolvedConfig, rawCandidateModel = effectiveModel) {
  const provider = clean(resolvedConfig.provider).toLowerCase();
  const protocol = clean(resolvedConfig.protocol).toLowerCase() || 'decisions_map';
  const endpoint = clean(resolvedConfig.endpoint);

  let pathname = '';
  try {
    if (endpoint) pathname = new URL(endpoint).pathname.toLowerCase();
  } catch {
    // Let URL safety check report malformed endpoints downstream
  }

  let strictTargetVendor = null;
  if (pathname.includes('/v1/magpie/native/nvidia/')) {
    strictTargetVendor = 'nvidia';
  } else if (protocol === 'gemini_native') {
    strictTargetVendor = 'gemini';
  } else if (protocol === 'nvidia_nim') {
    strictTargetVendor = 'nvidia';
  } else if (protocol === 'cloudflare_native') {
    strictTargetVendor = 'cloudflare';
  } else if (protocol === 'openai_decisions') {
    strictTargetVendor = (provider === 'nvidia' || getOfficialProviderForUrl(endpoint) === 'nvidia') ? 'nvidia' : 'openai';
  } else if (['magpie', 'openrouter', 'decisions'].includes(provider) || (endpoint && isLoopbackUrl(endpoint))) {
    strictTargetVendor = null;
  } else if (provider === 'gemini' || provider === 'google') {
    strictTargetVendor = 'gemini';
  } else if (provider === 'openai') {
    strictTargetVendor = 'openai';
  } else if (provider === 'nvidia') {
    strictTargetVendor = 'nvidia';
  } else if (provider === 'cloudflare') {
    strictTargetVendor = 'cloudflare';
  }

  if (!strictTargetVendor) return;

  const rawModel = clean(rawCandidateModel) || effectiveModel;
  const rawEntry = lookupExactCatalogModel(rawModel) || lookupExactCatalogModel(rawModel.replace(/-\d{8}$/, ''));
  const effEntry = lookupExactCatalogModel(effectiveModel) || lookupExactCatalogModel(clean(effectiveModel).replace(/-\d{8}$/, ''));
  const matchedEntry = rawEntry || effEntry;
  if (matchedEntry?.defaultProvider && matchedEntry.defaultProvider !== strictTargetVendor) {
    const err = new Error(
      `Model "${rawModel}" defaults to provider "${matchedEntry.defaultProvider}" and is not supported by native provider "${strictTargetVendor}" (${protocol}).`
    );
    err.code = 'DECISION_INCOMPATIBLE_PROVIDER_MODEL';
    throw err;
  }

  const expectedFamilyMap = {
    gemini: 'gemini',
    openai: 'openai',
    nvidia: 'nemotron',
    cloudflare: 'clef'
  };
  const expectedFamily = expectedFamilyMap[strictTargetVendor];
  const modelFamily = inferModelFamily(rawModel) || inferModelFamily(effectiveModel);
  if (modelFamily && modelFamily !== expectedFamily) {
    const err = new Error(
      `Model "${effectiveModel}" (family "${modelFamily}") is incompatible with provider "${strictTargetVendor}" (${protocol}); set a compatible DECISION_MODEL.`
    );
    err.code = 'DECISION_INCOMPATIBLE_PROVIDER_MODEL';
    throw err;
  }

  if (protocol === 'cloudflare_native' && endpoint) {
    const endpointModel = extractCloudflareEndpointModel(endpoint);
    if (endpointModel) {
      const endpointEntry = lookupExactCatalogModel(endpointModel) || lookupExactCatalogModel(endpointModel.replace(/-\d{8}$/, ''));
      if (endpointEntry?.defaultProvider && endpointEntry.defaultProvider !== 'cloudflare') {
        const err = new Error(
          `Cloudflare endpoint model "${endpointModel}" defaults to provider "${endpointEntry.defaultProvider}" and is not a Cloudflare Workers AI model.`
        );
        err.code = 'DECISION_INCOMPATIBLE_PROVIDER_MODEL';
        throw err;
      }
      if (!isCloudflareNativeModel(effectiveModel)) {
        const err = new Error(
          `Model "${effectiveModel}" is incompatible with Cloudflare Workers AI endpoint "${endpointModel}".`
        );
        err.code = 'DECISION_INCOMPATIBLE_PROVIDER_MODEL';
        throw err;
      }
      const requestedCfModel = normalizeCloudflareModelId(effectiveModel);
      if (endpointModel.toLowerCase() !== requestedCfModel.toLowerCase()) {
        const err = new Error(
          `Cloudflare endpoint targets model "${endpointModel}", conflicting with requested model "${effectiveModel}".`
        );
        err.code = 'DECISION_INCOMPATIBLE_PROVIDER_MODEL';
        throw err;
      }
    }
  }
}

function formatEffectiveModelForProtocol(model, protocol, endpoint, provider = '') {
  const m = clean(model);
  const p = clean(provider).toLowerCase();
  const officialProvider = endpoint ? getOfficialProviderForUrl(endpoint) : '';
  let pathname = '';
  try {
    if (endpoint) pathname = new URL(endpoint).pathname.toLowerCase();
  } catch {
    // Ignore malformed endpoint here
  }
  if (protocol === 'gemini_native') {
    return m.replace(/^(?:openrouter\/)?(?:google\/)?(?:models\/)?/i, '');
  }
  if (protocol === 'openai_decisions') {
    if (p === 'nvidia' || officialProvider === 'nvidia' || pathname.includes('/v1/magpie/native/nvidia/')) {
      return normalizeNvidiaModelId(m);
    }
    if (p === 'openai' || officialProvider === 'openai') {
      return m.replace(/^(?:openrouter\/)?(?:openai\/|codex\/)/i, '');
    }
    return m;
  }
  if (protocol === 'nvidia_nim') {
    return normalizeNvidiaModelId(m);
  }
  if (protocol === 'cloudflare_native') {
    return isCloudflareNativeModel(m) ? normalizeCloudflareModelId(m) : m;
  }
  if (protocol === 'decisions_map') {
    if (p === 'openrouter' || officialProvider === 'openrouter') {
      return normalizeOpenRouterModelId(m);
    }
    if (p === 'magpie' || (endpoint && isLoopbackUrl(endpoint))) {
      return normalizeMagpieDecisionsModelId(m);
    }
    return m;
  }
  return m;
}

/**
 * Pure request builder translating canonical payload into the target wire protocol.
 */
export function buildAdapterRequest(normalized, resolvedConfig) {
  const protocol = resolvedConfig.protocol || 'decisions_map';
  const endpoint = resolvedConfig.endpoint;
  const candidateModel = (normalized.model && normalized.model !== resolvedConfig.model)
    ? normalized.model
    : (resolvedConfig.effectiveModel || resolvedConfig.model);
  const effectiveModel = formatEffectiveModelForProtocol(
    candidateModel,
    protocol,
    endpoint,
    resolvedConfig.provider
  );

  assertProviderEndpointCompatibility(resolvedConfig);
  assertProviderModelCompatibility(effectiveModel, resolvedConfig, candidateModel);

  const catalogEntry = lookupCatalogModel(effectiveModel) || lookupCatalogModel(resolvedConfig.model);
  const maxScoreLevels = catalogEntry?.maxScoreLevels ?? (protocol === 'openai_decisions' ? 10 : 255);
  for (const [qId, q] of Object.entries(normalized.questions)) {
    if (q.type === 'score' && q.criteria.length > maxScoreLevels) {
      const err = new Error(
        `Score question [${qId}] has ${q.criteria.length} levels, exceeding limit ${maxScoreLevels} for model ${effectiveModel}.`
      );
      err.code = 'DECISION_UNSUPPORTED_SCORE_LEVELS';
      throw err;
    }
  }

  const headers = { 'Content-Type': 'application/json' };
  if (resolvedConfig.apiKey) {
    if (protocol === 'gemini_native') headers['x-goog-api-key'] = resolvedConfig.apiKey;
    else headers['Authorization'] = `Bearer ${resolvedConfig.apiKey}`;
  }

  if (protocol === 'gemini_native') {
    const questions = {};
    for (const [qId, q] of Object.entries(normalized.questions)) {
      questions[qId] = {
        type: q.type,
        instructions: flattenInstructions(q.instructions),
        ...(q.criteria ? { criteria: q.criteria } : {})
      };
    }
    return {
      url: endpoint,
      headers,
      protocol,
      effectiveModel,
      body: {
        model: effectiveModel,
        input: serializeStateForTextInput(normalized.state),
        questions
      }
    };
  }

  if (protocol === 'openai_decisions') {
    const questions = Object.entries(normalized.questions).map(([qId, q]) => {
      const instructions = flattenInstructions(q.instructions);
      if (q.type === 'noul') {
        return { name: qId, type: 'predicate', instructions };
      }
      if (q.type === 'choice') {
        return {
          name: qId,
          type: 'choice',
          instructions,
          choices: Object.entries(q.criteria).map(([value, description]) => ({
            value,
            description: String(description)
          }))
        };
      }
      return {
        name: qId,
        type: 'score',
        instructions,
        levels: q.criteria.map((description, idx) => ({
          label: String(idx),
          description: String(description)
        }))
      };
    });
    return {
      url: endpoint,
      headers,
      protocol,
      effectiveModel,
      body: {
        model: effectiveModel,
        input: serializeStateForTextInput(normalized.state),
        questions
      }
    };
  }

  if (protocol === 'cloudflare_native') {
    const questions = {};
    for (const [qId, q] of Object.entries(normalized.questions)) {
      questions[qId] = {
        type: q.type,
        instructions: flattenInstructions(q.instructions),
        ...(q.criteria ? { criteria: q.criteria } : {})
      };
    }
    return {
      url: endpoint,
      headers,
      protocol,
      effectiveModel,
      body: {
        state: typeof normalized.state === 'string' ? normalized.state : JSON.stringify(normalized.state),
        questions
      }
    };
  }

  if (protocol === 'nvidia_nim') {
    return {
      url: endpoint,
      headers,
      protocol,
      effectiveModel,
      body: {
        model: effectiveModel,
        state: normalized.state,
        questions: normalized.questions
      }
    };
  }

  // Default: decisions_map (OpenRouter / Magpie /v1/decisions / generic)
  const isGeminiModel = /(?:^|\/)gemini-decision-/i.test(effectiveModel);
  const questions = {};
  for (const [qId, q] of Object.entries(normalized.questions)) {
    questions[qId] = {
      type: q.type,
      instructions: isGeminiModel ? flattenInstructions(q.instructions) : q.instructions,
      ...(q.criteria ? { criteria: q.criteria } : {})
    };
  }
  const wireState = isGeminiModel
    ? serializeStateForTextInput(normalized.state)
    : normalized.state;

  return {
    url: endpoint,
    headers,
    protocol,
    effectiveModel,
    body: {
      model: effectiveModel,
      state: wireState,
      questions
    }
  };
}

function optionalUnitFloat(val) {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1) return NaN;
  return val;
}

function normalizeProbabilityMap(rawProbs, expectedKeys, { allowPositionalScore = false } = {}) {
  const probs = {};
  if (Array.isArray(rawProbs)) {
    if (
      allowPositionalScore
      && rawProbs.length === expectedKeys.length
      && rawProbs.every(item => typeof item === 'number')
    ) {
      for (let i = 0; i < expectedKeys.length; i++) {
        setOwn(probs, expectedKeys[i], rawProbs[i]);
      }
      return probs;
    }

    if (
      allowPositionalScore
      && rawProbs.length === expectedKeys.length
      && rawProbs.every(item => isPlainObject(item) && (item.value === undefined || item.value === null) && (item.label === undefined || item.label === null))
    ) {
      for (let i = 0; i < expectedKeys.length; i++) {
        setOwn(probs, expectedKeys[i], rawProbs[i].probability);
      }
      return probs;
    }

    for (const item of rawProbs) {
      if (!isPlainObject(item)) {
        const err = new Error('Invalid probability entry in array: expected object.');
        err.code = 'DECISION_API_RESPONSE_INVALID';
        throw err;
      }
      const hasValue = item.value !== undefined && item.value !== null;
      const hasLabel = item.label !== undefined && item.label !== null;
      if (!hasValue && !hasLabel) {
        const err = new Error('Probability entry in array must include value or label.');
        err.code = 'DECISION_API_RESPONSE_INVALID';
        throw err;
      }
      const valueKey = hasValue && expectedKeys.includes(String(item.value)) ? String(item.value) : null;
      const labelKey = hasLabel && expectedKeys.includes(String(item.label)) ? String(item.label) : null;
      if (valueKey && labelKey && valueKey !== labelKey) {
        const err = new Error('Conflicting probability value and label in response array.');
        err.code = 'DECISION_API_RESPONSE_INVALID';
        throw err;
      }
      const key = valueKey || labelKey;
      if (!key) {
        const err = new Error('Unrecognized probability key or label in response array.');
        err.code = 'DECISION_API_RESPONSE_INVALID';
        throw err;
      }
      if (Object.hasOwn(probs, key)) {
        const err = new Error(`Duplicate probability key [${key}] in response array.`);
        err.code = 'DECISION_API_RESPONSE_INVALID';
        throw err;
      }
      setOwn(probs, key, item.probability);
    }
    return probs;
  }
  if (isPlainObject(rawProbs)) {
    for (const [k, v] of Object.entries(rawProbs)) {
      const key = String(k);
      if (!expectedKeys.includes(key)) {
        const err = new Error(`Unexpected probability key [${key}] in response.`);
        err.code = 'DECISION_API_RESPONSE_INVALID';
        throw err;
      }
      setOwn(probs, key, v);
    }
    return probs;
  }
  const err = new Error('Missing or invalid probabilities container in response.');
  err.code = 'DECISION_API_RESPONSE_INVALID';
  throw err;
}

function validateAndNormalizeAnswer(qId, reqQ, rawAns) {
  if (!isPlainObject(rawAns)) {
    const err = new Error(`Invalid answer for [${qId}]: expected object.`);
    err.code = 'DECISION_API_RESPONSE_INVALID';
    throw err;
  }

  const rawConf = optionalUnitFloat(rawAns.confidence);
  if (Number.isNaN(rawConf)) {
    const err = new Error(`Invalid confidence for [${qId}].`);
    err.code = 'DECISION_API_RESPONSE_INVALID';
    throw err;
  }

  if (reqQ.type === 'noul') {
    const p = rawAns.noul ?? rawAns.probability ?? rawAns.p ?? (typeof rawAns.value === 'number' ? rawAns.value : undefined);
    if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
      const err = new Error(`Invalid noul probability for [${qId}].`);
      err.code = 'DECISION_API_RESPONSE_INVALID';
      throw err;
    }
    return {
      type: 'noul',
      noul: p,
      confidence: rawConf,
      probabilities: { true: p, false: parseFloat((1 - p).toFixed(12)) }
    };
  }

  if (reqQ.type === 'choice') {
    const expectedKeys = Object.keys(reqQ.criteria);
    const chosen = rawAns.choice ?? rawAns.selected;
    if (typeof chosen !== 'string' || !Object.hasOwn(reqQ.criteria, chosen)) {
      const err = new Error(`Invalid choice option for [${qId}].`);
      err.code = 'DECISION_API_RESPONSE_INVALID';
      throw err;
    }
    const probs = normalizeProbabilityMap(rawAns.probabilities, expectedKeys);
    if (Object.keys(probs).length !== expectedKeys.length) {
      const err = new Error(`Incomplete choice probabilities for [${qId}].`);
      err.code = 'DECISION_API_RESPONSE_INVALID';
      throw err;
    }
    let sum = 0;
    let maxP = -1;
    for (const k of expectedKeys) {
      const v = probs[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
        const err = new Error(`Invalid probability value for [${qId}.${k}].`);
        err.code = 'DECISION_API_RESPONSE_INVALID';
        throw err;
      }
      sum += v;
      if (v > maxP) maxP = v;
    }
    if (Math.abs(sum - 1) > 0.02 || probs[chosen] + 1e-6 < maxP) {
      const err = new Error(`Inconsistent choice distribution for [${qId}].`);
      err.code = 'DECISION_API_RESPONSE_INVALID';
      throw err;
    }
    return {
      type: 'choice',
      choice: chosen,
      confidence: rawConf,
      probabilities: probs
    };
  }

  // score
  const levels = reqQ.criteria;
  const expectedKeys = levels.map((_, i) => String(i));
  const rawScore = rawAns.score ?? rawAns.probability_weighted_score;
  if (typeof rawScore !== 'number' || !Number.isFinite(rawScore) || rawScore < -1e-6 || rawScore > levels.length - 1 + 1e-6) {
    const err = new Error(`Invalid score value for [${qId}].`);
    err.code = 'DECISION_API_RESPONSE_INVALID';
    throw err;
  }
  const probs = normalizeProbabilityMap(rawAns.probabilities, expectedKeys, { allowPositionalScore: true });
  if (Object.keys(probs).length !== expectedKeys.length) {
    const err = new Error(`Incomplete score probabilities for [${qId}].`);
    err.code = 'DECISION_API_RESPONSE_INVALID';
    throw err;
  }
  let sum = 0;
  let expectedScore = 0;
  for (let i = 0; i < expectedKeys.length; i++) {
    const k = expectedKeys[i];
    const v = probs[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
      const err = new Error(`Invalid score level probability for [${qId}.${k}].`);
      err.code = 'DECISION_API_RESPONSE_INVALID';
      throw err;
    }
    sum += v;
    expectedScore += i * v;
  }
  if (Math.abs(sum - 1) > 0.02) {
    const err = new Error(`Score probabilities do not sum to 1 for [${qId}].`);
    err.code = 'DECISION_API_RESPONSE_INVALID';
    throw err;
  }
  const scoreTolerance = Math.max(0.05, 0.02 * (levels.length - 1));
  if (Math.abs(rawScore - expectedScore) > scoreTolerance) {
    const err = new Error(`Inconsistent score and probability distribution for [${qId}].`);
    err.code = 'DECISION_API_RESPONSE_INVALID';
    throw err;
  }
  const legend = {};
  levels.forEach((desc, idx) => { legend[String(idx)] = desc; });
  return {
    type: 'score',
    score: rawScore,
    confidence: rawConf,
    legend,
    probabilities: probs
  };
}

function parseOptionalUsageToken(val) {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : null;
}

function computeCost(inputTokens, outputTokens, rawUsage, resolvedConfig, modelName, { outputInvalid = false } = {}) {
  if (typeof rawUsage?.cost === 'number' && Number.isFinite(rawUsage.cost) && rawUsage.cost >= 0) {
    return { costUsd: parseFloat(rawUsage.cost.toFixed(8)), costSource: 'provider' };
  }
  if (inputTokens === null || outputInvalid) {
    return { costUsd: null, costSource: 'unknown' };
  }
  if (resolvedConfig?.pricingOverride) {
    const { inputCostPerM, outputCostPerM } = resolvedConfig.pricingOverride;
    if (outputTokens === null && outputCostPerM > 0) {
      return { costUsd: null, costSource: 'unknown' };
    }
    const usd = (inputTokens / 1e6) * inputCostPerM + ((outputTokens ?? 0) / 1e6) * outputCostPerM;
    return { costUsd: parseFloat(usd.toFixed(8)), costSource: 'env_override' };
  }
  const entry = lookupCatalogModel(modelName);
  if (entry && typeof entry.inputCostPerM === 'number') {
    const outCostPerM = entry.outputCostPerM || 0;
    if (outputTokens === null && outCostPerM > 0) {
      return { costUsd: null, costSource: 'unknown' };
    }
    const usd = (inputTokens / 1e6) * entry.inputCostPerM + ((outputTokens ?? 0) / 1e6) * outCostPerM;
    return { costUsd: parseFloat(usd.toFixed(8)), costSource: 'catalog_estimate' };
  }
  return { costUsd: null, costSource: 'unknown' };
}

function answersArrayToMap(arr) {
  const map = {};
  for (const item of arr) {
    if (!isPlainObject(item) || !clean(item.name)) {
      const err = new Error('Response answers array contains an invalid or unnamed entry.');
      err.code = 'DECISION_API_RESPONSE_INVALID';
      throw err;
    }
    const name = clean(item.name);
    if (Object.hasOwn(map, name)) {
      const err = new Error(`Duplicate answer entry [${name}] in response array.`);
      err.code = 'DECISION_API_RESPONSE_INVALID';
      throw err;
    }
    setOwn(map, name, item);
  }
  return map;
}

/**
 * Normalize and validate provider response into canonical output contract.
 */
export function normalizeAdapterResponse(rawJson, normalized, resolvedConfig, meta = {}) {
  if (!isPlainObject(rawJson)) {
    const err = new Error('Decision API returned non-object JSON.');
    err.code = 'DECISION_API_RESPONSE_INVALID';
    throw err;
  }

  if (rawJson.prompt_feedback?.block_reason) {
    const err = new Error(`Decision API blocked input: ${rawJson.prompt_feedback.block_reason}`);
    err.code = 'DECISION_API_BLOCKED';
    throw err;
  }

  if (resolvedConfig.protocol === 'cloudflare_native' && rawJson.success === false) {
    const err = new Error('Cloudflare Workers AI decision call returned success=false.');
    err.code = 'DECISION_API_HTTP_ERROR';
    throw err;
  }

  let rawAnswersMap = rawJson.answers;
  if (Array.isArray(rawAnswersMap)) {
    rawAnswersMap = answersArrayToMap(rawAnswersMap);
  } else if (!rawAnswersMap && isPlainObject(rawJson.result)) {
    if (Array.isArray(rawJson.result.answers)) {
      rawAnswersMap = answersArrayToMap(rawJson.result.answers);
    } else if (isPlainObject(rawJson.result.answers)) {
      rawAnswersMap = rawJson.result.answers;
    } else {
      rawAnswersMap = rawJson.result;
    }
  }

  if (!isPlainObject(rawAnswersMap)) {
    const err = new Error('Decision API response is missing answers.');
    err.code = 'DECISION_API_RESPONSE_INVALID';
    throw err;
  }

  const answers = {};
  for (const [qId, reqQ] of Object.entries(normalized.questions)) {
    setOwn(answers, qId, validateAndNormalizeAnswer(qId, reqQ, rawAnswersMap[qId]));
  }

  const rawUsage = isPlainObject(rawJson.usage) ? rawJson.usage : {};
  const rawInput = rawUsage.input_tokens ?? rawUsage.prompt_tokens ?? rawUsage.total_input_tokens;
  const rawOutput = rawUsage.output_tokens ?? rawUsage.completion_tokens ?? rawUsage.total_output_tokens;
  const inputTokens = parseOptionalUsageToken(rawInput);
  const outputTokens = parseOptionalUsageToken(rawOutput);
  const outputInvalid = rawOutput !== undefined && rawOutput !== null && outputTokens === null;
  const reportedModel = clean(rawJson.model) || meta.effectiveModel || resolvedConfig.model;
  const { costUsd, costSource } = computeCost(inputTokens, outputTokens, rawUsage, resolvedConfig, reportedModel, { outputInvalid });

  return {
    model: reportedModel,
    provider: resolvedConfig.provider,
    protocol: resolvedConfig.protocol,
    answers,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens
    },
    metrics: {
      latencyMs: meta.latencyMs ?? 0,
      costUsd,
      costSource,
      isMock: false
    }
  };
}

/**
 * Deterministic test-only mock engine. Never usable as real market probability.
 */
export function mockEvaluate(normalizedPayload, overrideModel) {
  const normalized = validateAndNormalizePayload(normalizedPayload);
  const modelName = clean(overrideModel) || normalized.model || DEFAULT_MODEL;
  const answers = {};
  const t0 = performance.now();

  for (const [qId, q] of Object.entries(normalized.questions)) {
    if (q.type === 'noul') {
      answers[qId] = {
        type: 'noul',
        noul: 0.5,
        confidence: null,
        probabilities: { true: 0.5, false: 0.5 }
      };
    } else if (q.type === 'choice') {
      const keys = Object.keys(q.criteria);
      const probs = {};
      keys.forEach(k => { probs[k] = 1 / keys.length; });
      answers[qId] = {
        type: 'choice',
        choice: null,
        confidence: null,
        probabilities: probs
      };
    } else if (q.type === 'score') {
      const levels = q.criteria;
      const midIdx = Math.floor((levels.length - 1) / 2);
      const legend = {};
      const probs = {};
      levels.forEach((desc, idx) => {
        legend[String(idx)] = desc;
        probs[String(idx)] = 1 / levels.length;
      });
      answers[qId] = {
        type: 'score',
        score: parseFloat(midIdx.toFixed(2)),
        confidence: null,
        legend,
        probabilities: probs
      };
    }
  }

  const latencyMs = Math.round(performance.now() - t0);
  const inputTokens = Math.round(JSON.stringify(normalized).length / 4);

  return {
    model: `${modelName} (deterministic-mock)`,
    provider: 'mock',
    protocol: 'mock',
    answers,
    usage: {
      input_tokens: inputTokens,
      output_tokens: 0
    },
    metrics: {
      latencyMs,
      costUsd: 0,
      costSource: 'mock',
      isMock: true
    }
  };
}

/**
 * Core execution function for structured decision model evaluation.
 */
export async function evaluateDecision({
  state,
  questions,
  model: overrideModel,
  provider: overrideProvider,
  endpoint: overrideEndpoint,
  baseUrl: overrideBaseUrl,
  accountId: overrideAccountId,
  forceMock = false,
  runtimeConfig,
  timeoutMs = 15000,
  fetchImpl = globalThis.fetch
} = {}) {
  const normalized = validateAndNormalizePayload({ state, model: overrideModel, questions });

  if (forceMock) {
    return mockEvaluate(normalized, overrideModel);
  }

  const overrides = {};
  if (clean(overrideModel)) overrides.model = clean(overrideModel);
  if (clean(overrideProvider)) overrides.provider = clean(overrideProvider);
  if (clean(overrideEndpoint)) overrides.endpoint = clean(overrideEndpoint);
  if (clean(overrideBaseUrl)) overrides.baseUrl = clean(overrideBaseUrl);
  if (clean(overrideAccountId)) overrides.accountId = clean(overrideAccountId);

  const config = runtimeConfig
    ? {
        ...resolveDecisionConfig(
          {
            DECISION_API_KEY: runtimeConfig.apiKey || '',
            DECISION_ENDPOINT: runtimeConfig.endpoint || '',
            DECISION_BASE_URL: runtimeConfig.baseUrl || '',
            DECISION_PROVIDER: runtimeConfig.provider || '',
            DECISION_MODEL: runtimeConfig.model || '',
            DECISION_ACCOUNT_ID: runtimeConfig.accountId || '',
            DECISION_ENABLED: runtimeConfig.enabled === false ? 'false' : 'true'
          },
          {},
          overrides
        ),
        ...(runtimeConfig.protocol ? { protocol: runtimeConfig.protocol } : {}),
        ...(runtimeConfig.pricingOverride ? { pricingOverride: runtimeConfig.pricingOverride } : {}),
        ...(runtimeConfig.enabled !== undefined ? { enabled: Boolean(runtimeConfig.enabled) } : {})
      }
    : getConfig(overrides);

  if (!config.enabled) {
    const err = new Error('Decision model evaluation is not enabled in project .env (configure DECISION_API_KEY or a local loopback gateway).');
    err.code = 'DECISION_NOT_CONFIGURED';
    throw err;
  }
  if (!config.endpoint) {
    const err = new Error('Decision model endpoint could not be resolved (set DECISION_ENDPOINT, DECISION_BASE_URL, or provider account ID).');
    err.code = 'DECISION_NOT_CONFIGURED';
    throw err;
  }

  assertSafeEndpointUrl(config.endpoint);

  if (config.requiresApiKey && !clean(config.apiKey)) {
    const err = new Error('Missing DECISION_API_KEY for remote decision endpoint; use --mock for offline schema tests.');
    err.code = 'DECISION_API_KEY_MISSING';
    throw err;
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
    throw new Error('timeoutMs must be an integer between 1 and 120000.');
  }

  const req = buildAdapterRequest(normalized, config);
  const signal = AbortSignal.timeout(timeoutMs);
  const t0 = performance.now();

  let res;
  try {
    res = await fetchImpl(req.url, {
      method: 'POST',
      signal,
      headers: req.headers,
      body: JSON.stringify(req.body)
    });
  } catch (cause) {
    const err = new Error(signal.aborted ? 'Decision API request timed out.' : 'Decision API network request failed.');
    err.code = signal.aborted ? 'DECISION_API_TIMEOUT' : 'DECISION_API_REQUEST_FAILED';
    err.cause = cause;
    throw err;
  }

  if (!res.ok) {
    const err = new Error(`Decision API request failed [HTTP ${res.status}].`);
    err.code = 'DECISION_API_HTTP_ERROR';
    err.httpStatus = res.status;
    throw err;
  }

  let rawJson;
  try {
    rawJson = await res.json();
  } catch (cause) {
    const err = new Error(signal.aborted ? 'Decision API response timed out.' : 'Decision API returned invalid JSON.');
    err.code = signal.aborted ? 'DECISION_API_TIMEOUT' : 'DECISION_API_RESPONSE_INVALID';
    err.cause = cause;
    throw err;
  }

  const latencyMs = Math.round(performance.now() - t0);
  return normalizeAdapterResponse(rawJson, normalized, config, { latencyMs, effectiveModel: req.effectiveModel });
}

// -------------------------------------------------------------
// CLI entry point
// -------------------------------------------------------------
const CLI_VALUE_FLAGS = new Set([
  '--model',
  '--provider',
  '--endpoint',
  '--base-url',
  '--account-id',
  '--timeout-ms',
  '--json',
  '--file',
  '--state',
  '--instructions',
  '--question',
  '--choice',
  '--score'
]);
const CLI_BOOL_FLAGS = new Set(['--help', '-h', '--mock', '--stdin', '--noul']);
const CLI_COMMANDS = new Set(['models', 'test']);

export function parseCliArgs(args) {
  const values = {};
  const flags = new Set();
  const seen = new Set();
  const commands = [];

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token.startsWith('--') || token === '-h') {
      const normalizedFlag = token === '--question' ? '--instructions' : token;
      if (seen.has(normalizedFlag) || (token === '--help' && seen.has('-h')) || (token === '-h' && seen.has('--help'))) {
        throw new Error(`Duplicate flag: ${token}.`);
      }
      if (CLI_VALUE_FLAGS.has(token)) {
        if (i + 1 >= args.length || args[i + 1].startsWith('--') || args[i + 1] === '-h') {
          throw new Error(`Missing value for ${token}.`);
        }
        seen.add(normalizedFlag);
        values[normalizedFlag] = args[++i];
      } else if (CLI_BOOL_FLAGS.has(token)) {
        seen.add(normalizedFlag);
        flags.add(token);
      } else {
        throw new Error(`Unsupported flag: ${token}.`);
      }
    } else if (CLI_COMMANDS.has(token)) {
      if (commands.length > 0) {
        throw new Error(`Unexpected extra command: ${token}.`);
      }
      commands.push(token);
    } else {
      throw new Error(`Unexpected argument: ${token}.`);
    }
  }

  return { values, flags, command: commands[0] || null };
}

async function runCli(args) {
  const parsedArgs = parseCliArgs(args);
  const { values, flags, command } = parsedArgs;
  const isMock = flags.has('--mock');
  const cliOverrides = {
    model: values['--model'] ?? null,
    provider: values['--provider'] ?? null,
    endpoint: values['--endpoint'] ?? null,
    baseUrl: values['--base-url'] ?? null,
    accountId: values['--account-id'] ?? null
  };
  const timeoutArg = values['--timeout-ms'] ?? null;
  const timeoutMs = timeoutArg === null ? 15000 : Number(timeoutArg);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
    throw new Error('timeoutMs must be an integer between 1 and 120000.');
  }

  if (args.length === 0 || flags.has('--help') || flags.has('-h')) {
    const cfg = getConfig(cliOverrides);
    const authStatus = cfg.isLoopback ? '(Loopback/Local Gateway)' : cfg.apiKey ? '(Configured)' : '(Unset)';
    console.log(`
Universal Decision Model Client
===============================
Location: .agents/skills/custom/decision-evaluator/scripts/decision_client.mjs

Current Config:
  Provider:  ${cfg.provider}
  Protocol:  ${cfg.protocol}
  Endpoint:  ${sanitizeEndpointForDisplay(cfg.endpoint)}
  Model:     ${cfg.model}
  Auth:      ${authStatus}
  Enabled:   ${cfg.enabled}

Commands:
  models                                  List built-in catalog of decision models
  test [--mock]                           Connectivity & schema self-check
  --json '<JSON>'                         Evaluate inline JSON payload
  --file <path>                           Evaluate JSON payload from file
  --stdin                                 Evaluate JSON payload from stdin
  --state <text> --instructions <text>    Quick CLI evaluation ([--noul | --choice k:v,... | --score l0,l1,...])

Options:
  --model <id>             Override model (e.g. models/gemini-decision-2, nvidia/nemotron-3.5-decision-8b, @cf/cloudflare/clef)
  --provider <name>        auto | magpie | gemini | openai | openrouter | cloudflare | nvidia | decisions
  --base-url <url>         Override gateway base URL (e.g. http://127.0.0.1:3425)
  --endpoint <url>         Override full endpoint URL
  --account-id <id>        Override Cloudflare account ID
  --timeout-ms <ms>        Request timeout (1..120000, default 15000)
  --mock                   Deterministic offline test mode (never for real decisions)
`);
    process.exit(0);
  }

  if (command === 'models') {
    console.log(JSON.stringify(listKnownModels(), null, 2));
    process.exit(0);
  }

  if (command === 'test') {
    const cfg = getConfig(cliOverrides);
    console.log(`[Decision Client Self-Check] provider=${cfg.provider} protocol=${cfg.protocol} endpoint=${sanitizeEndpointForDisplay(cfg.endpoint)} model=${cfg.model}`);
    const pingState = 'Binance Agentic Nexus connectivity check';
    const pingQuestions = {
      ping_check: { type: 'noul', instructions: 'Is this a valid connectivity test ping?' }
    };
    if (isMock) {
      const res = mockEvaluate({ state: pingState, questions: pingQuestions }, cliOverrides.model || cfg.model);
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    }
    try {
      const res = await evaluateDecision({
        state: pingState,
        questions: pingQuestions,
        ...cliOverrides,
        timeoutMs
      });
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    } catch (err) {
      console.error(`Error [${err.code || 'FAILED'}]: ${err.message}`);
      process.exit(1);
    }
  }

  let payload = null;
  if (values['--file'] !== undefined) {
    const filePath = values['--file'];
    if (!filePath || !fs.existsSync(filePath)) {
      console.error(`Error: file not found: ${filePath}`);
      process.exit(1);
    }
    payload = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } else if (values['--json'] !== undefined) {
    payload = JSON.parse(values['--json']);
  } else if (flags.has('--stdin')) {
    let input = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) input += chunk;
    payload = JSON.parse(input);
  } else {
    const state = values['--state'] ?? null;
    const instructions = values['--instructions'] ?? null;
    const choiceCriteria = values['--choice'] ?? null;
    const scoreCriteria = values['--score'] ?? null;

    if (!state || !instructions) {
      console.error('Error: pass --json, --file, --stdin, or --state with --instructions.');
      process.exit(1);
    }

    const questions = {};
    if (choiceCriteria) {
      const criteria = {};
      for (const item of choiceCriteria.split(',')) {
        const idx = item.indexOf(':');
        if (idx === -1) {
          const k = item.trim();
          if (k) criteria[k] = k;
        } else {
          const k = item.slice(0, idx).trim();
          const v = item.slice(idx + 1).trim();
          if (k) criteria[k] = v || k;
        }
      }
      questions.judgment = { type: 'choice', instructions, criteria };
    } else if (scoreCriteria) {
      questions.judgment = {
        type: 'score',
        instructions,
        criteria: scoreCriteria.split(',').map(s => s.trim()).filter(Boolean)
      };
    } else {
      questions.judgment = { type: 'noul', instructions };
    }
    payload = { state, questions };
  }

  try {
    const res = await evaluateDecision({
      ...payload,
      ...(cliOverrides.model ? { model: cliOverrides.model } : {}),
      ...(cliOverrides.provider ? { provider: cliOverrides.provider } : {}),
      ...(cliOverrides.endpoint ? { endpoint: cliOverrides.endpoint } : {}),
      ...(cliOverrides.baseUrl ? { baseUrl: cliOverrides.baseUrl } : {}),
      ...(cliOverrides.accountId ? { accountId: cliOverrides.accountId } : {}),
      forceMock: isMock,
      timeoutMs
    });
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(`Error [${err.code || 'FAILED'}]: ${err.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2)).catch(err => {
    console.error(`Error [${err.code || 'FAILED'}]: ${err.message}`);
    process.exit(1);
  });
}
