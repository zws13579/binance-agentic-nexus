import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MODEL,
  MODEL_CATALOG,
  listKnownModels,
  lookupCatalogModel,
  resolveDecisionConfig,
  validateAndNormalizePayload,
  flattenInstructions,
  buildAdapterRequest,
  normalizeAdapterResponse,
  mockEvaluate,
  evaluateDecision,
  parseCliArgs
} from './decision_client.mjs';

const sampleQuestions = {
  is_bullish: { type: 'noul', instructions: 'Is BTC bullish?' },
  stance: {
    type: 'choice',
    instructions: { question: 'Pick stance', goal: 'Neutral review', inputs: 'Use price and volume.' },
    criteria: { LONG: 'Bullish setup', SHORT: 'Bearish setup', WAIT: 'Unclear' }
  },
  risk: {
    type: 'score',
    instructions: 'Rate risk level',
    criteria: ['Low', 'Medium', 'High']
  }
};

test('resolveDecisionConfig defaults, enablement isolation, and security checks', () => {
  const empty = resolveDecisionConfig({});
  assert.equal(empty.enabled, false);
  assert.equal(empty.model, DEFAULT_MODEL);
  assert.equal(empty.provider, 'gemini');
  assert.equal(empty.protocol, 'gemini_native');
  assert.equal(empty.endpoint, 'https://generativelanguage.googleapis.com/v1beta/decisions');

  // Inherited process-level API key must NOT silently enable calls when project .env is unconfigured.
  const inheritedOnly = resolveDecisionConfig({}, {
    DECISION_API_KEY: 'offline-process-key',
    DECISION_ENDPOINT: 'https://proxy.example.com/v1/decisions'
  });
  assert.equal(inheritedOnly.enabled, false);
  assert.equal(inheritedOnly.apiKey, '');

  // Project .env key enables remote calls; DECISION_ENABLED=false disables even with key.
  const enabledByFile = resolveDecisionConfig({ DECISION_API_KEY: 'offline-file-key' });
  assert.equal(enabledByFile.enabled, true);
  assert.equal(enabledByFile.apiKey, 'offline-file-key');

  const disabledByFlag = resolveDecisionConfig({ DECISION_API_KEY: 'offline-file-key', DECISION_ENABLED: 'false' });
  assert.equal(disabledByFlag.enabled, false);

  // Process-level DECISION_MODEL and DECISION_BASE_URL override file values when project .env enables it.
  const envOverride = resolveDecisionConfig(
    { DECISION_API_KEY: 'offline-file-key', DECISION_MODEL: 'models/gemini-decision-1', DECISION_BASE_URL: 'https://file.example' },
    { DECISION_MODEL: 'openrouter/liquid/d1.3-ultra', DECISION_BASE_URL: 'https://proc.example' }
  );
  assert.equal(envOverride.enabled, true);
  assert.equal(envOverride.model, 'openrouter/liquid/d1.3-ultra');
  assert.equal(envOverride.endpoint, 'https://proc.example/v1/decisions');
});

test('resolveDecisionConfig Magpie loopback routing across Gemini, Clef, Nemotron, and OpenRouter', () => {
  const magpieBase = { DECISION_BASE_URL: 'http://127.0.0.1:3425' };

  const gem = resolveDecisionConfig({ ...magpieBase, DECISION_MODEL: 'models/gemini-decision-2' });
  assert.equal(gem.enabled, true);
  assert.equal(gem.isLoopback, true);
  assert.equal(gem.requiresApiKey, false);
  assert.equal(gem.protocol, 'decisions_map');
  assert.equal(gem.endpoint, 'http://127.0.0.1:3425/v1/decisions');

  const cfPrefixed = resolveDecisionConfig({ ...magpieBase, DECISION_MODEL: 'cloudflare-workers-ai/@cf/cloudflare/clef-flash' });
  assert.equal(cfPrefixed.endpoint, 'http://127.0.0.1:3425/v1/decisions');
  assert.equal(cfPrefixed.effectiveModel, '@cf/cloudflare/clef-flash');

  const nvSystemOne = resolveDecisionConfig({ ...magpieBase, DECISION_MODEL: 'nvidia/nemotron-3.5-decision-8b' });
  assert.equal(nvSystemOne.protocol, 'nvidia_nim');
  assert.equal(nvSystemOne.endpoint, 'http://127.0.0.1:3425/v1/magpie/native/nvidia/v1/systemone');
  assert.equal(nvSystemOne.effectiveModel, 'nvidia/nemotron-3.5-decision-8b');

  const nvDoublePrefix = resolveDecisionConfig({ ...magpieBase, DECISION_MODEL: 'nvidia/nvidia/nemotron-3.5-decision-8b' });
  assert.equal(nvDoublePrefix.effectiveModel, 'nvidia/nemotron-3.5-decision-8b');

  const nvOpenai = resolveDecisionConfig({ ...magpieBase, DECISION_MODEL: 'nvidia/nemotron-3.5-decision-8b', DECISION_PROVIDER: 'openai' });
  assert.equal(nvOpenai.protocol, 'openai_decisions');
  assert.equal(nvOpenai.endpoint, 'http://127.0.0.1:3425/v1/magpie/native/nvidia/v1/decisions');

  const orNemotron = resolveDecisionConfig({ ...magpieBase, DECISION_MODEL: 'openrouter/nvidia/nemotron-3.5-decision-8b' });
  assert.equal(orNemotron.protocol, 'decisions_map');
  assert.equal(orNemotron.endpoint, 'http://127.0.0.1:3425/v1/decisions');
});

test('validateAndNormalizePayload handles self-healing, predicate alias, array questions, and levels', () => {
  const legacy = validateAndNormalizePayload({
    input: { price: 100 },
    questions: [
      { name: 'ok', type: 'predicate', instructions: 'Good?' },
      {
        name: 'pick',
        type: 'choice',
        instructions: { question: 'Which?', criteria: { a: 'Alpha', b: 'Beta' } }
      },
      {
        name: 'grade',
        type: 'score',
        instructions: 'Score it',
        levels: [{ label: 'low', description: 'Low risk' }, { label: 'high', description: 'High risk' }]
      }
    ]
  });

  assert.deepEqual(legacy.state, { price: 100 });
  assert.equal(legacy.questions.ok.type, 'noul');
  assert.deepEqual(legacy.questions.pick.criteria, { a: 'Alpha', b: 'Beta' });
  assert.deepEqual(legacy.questions.grade.criteria, ['Low risk', 'High risk']);
});

test('buildAdapterRequest builds wire-accurate payloads for all 5 protocols', () => {
  const norm = validateAndNormalizePayload({
    state: { symbol: 'BTCUSDT', price: 100000 },
    questions: sampleQuestions
  });

  // 1. gemini_native
  const gemCfg = resolveDecisionConfig({ DECISION_API_KEY: 'gk', DECISION_MODEL: 'models/gemini-decision-2' });
  const gemReq = buildAdapterRequest(norm, gemCfg);
  assert.equal(gemReq.headers['x-goog-api-key'], 'gk');
  assert.equal(gemReq.body.model, 'gemini-decision-2');
  assert.equal(typeof gemReq.body.input, 'string');
  assert.equal(typeof gemReq.body.questions.stance.instructions, 'string');
  assert.match(gemReq.body.questions.stance.instructions, /Question: Pick stance/);

  // 2. decisions_map with Gemini model flattens structured instructions and stringifies object state
  const magpieGemCfg = resolveDecisionConfig({ DECISION_BASE_URL: 'http://127.0.0.1:3425', DECISION_MODEL: 'models/gemini-decision-2' });
  const magpieGemReq = buildAdapterRequest(norm, magpieGemCfg);
  assert.equal(typeof magpieGemReq.body.state, 'string');
  assert.equal(typeof magpieGemReq.body.questions.stance.instructions, 'string');

  // 3. decisions_map with Clef preserves object state and structured instructions
  const magpieClefCfg = resolveDecisionConfig({ DECISION_BASE_URL: 'http://127.0.0.1:3425', DECISION_MODEL: '@cf/cloudflare/clef' });
  const magpieClefReq = buildAdapterRequest(norm, magpieClefCfg);
  assert.deepEqual(magpieClefReq.body.state, { symbol: 'BTCUSDT', price: 100000 });
  assert.deepEqual(magpieClefReq.body.questions.stance.instructions, sampleQuestions.stance.instructions);

  // 4. openai_decisions uses array questions, predicate, choices, levels.label
  const oaiCfg = resolveDecisionConfig({ DECISION_API_KEY: 'ok', DECISION_MODEL: 'gpt-6-luna', DECISION_PROVIDER: 'openai' });
  const oaiReq = buildAdapterRequest(norm, oaiCfg);
  assert.equal(oaiReq.body.model, 'gpt-6-luna');
  assert.ok(Array.isArray(oaiReq.body.questions));
  assert.equal(oaiReq.body.questions[0].type, 'predicate');
  assert.deepEqual(oaiReq.body.questions[1].choices[0], { value: 'LONG', description: 'Bullish setup' });
  assert.deepEqual(oaiReq.body.questions[2].levels[0], { label: '0', description: 'Low' });

  // 5. cloudflare_native
  const cfCfg = resolveDecisionConfig({
    DECISION_API_KEY: 'cfk',
    DECISION_MODEL: '@cf/cloudflare/clef-flash',
    DECISION_PROVIDER: 'cloudflare',
    DECISION_ACCOUNT_ID: 'acc-123'
  });
  const cfReq = buildAdapterRequest(norm, cfCfg);
  assert.equal(cfReq.url, 'https://api.cloudflare.com/client/v4/accounts/acc-123/ai/run/@cf/cloudflare/clef-flash');
  assert.equal(cfReq.headers.Authorization, 'Bearer cfk');

  // 6. nvidia_nim
  const nvCfg = resolveDecisionConfig({ DECISION_API_KEY: 'nvk', DECISION_MODEL: 'nvidia/nemotron-3.5-decision-8b' });
  const nvReq = buildAdapterRequest(norm, nvCfg);
  assert.equal(nvReq.url, 'https://integrate.api.nvidia.com/v1/systemone');
  assert.equal(nvReq.body.model, 'nvidia/nemotron-3.5-decision-8b');
});

test('normalizeAdapterResponse normalizes all 5 protocols and rejects invalid outputs', () => {
  const norm = validateAndNormalizePayload({ state: 'BTC', questions: sampleQuestions });

  // OpenAI array response
  const oaiOut = normalizeAdapterResponse(
    {
      model: 'gpt-6-luna',
      answers: [
        { name: 'is_bullish', type: 'predicate', probability: 0.88 },
        {
          name: 'stance',
          type: 'choice',
          selected: 'LONG',
          probabilities: [
            { value: 'LONG', probability: 0.85 },
            { value: 'SHORT', probability: 0.05 },
            { value: 'WAIT', probability: 0.10 }
          ],
          confidence: 0.85
        },
        {
          name: 'risk',
          type: 'score',
          score: 0.9,
          probabilities: [
            { value: 0, label: '0', probability: 0.3 },
            { value: 1, label: '1', probability: 0.5 },
            { value: 2, label: '2', probability: 0.2 }
          ],
          confidence: 0.5
        }
      ],
      usage: { prompt_tokens: 1000000, completion_tokens: 0 }
    },
    norm,
    { provider: 'openai', protocol: 'openai_decisions', model: 'gpt-6-luna' },
    { latencyMs: 42 }
  );
  assert.equal(oaiOut.answers.is_bullish.noul, 0.88);
  assert.equal(oaiOut.answers.is_bullish.confidence, null);
  assert.equal(oaiOut.answers.stance.choice, 'LONG');
  assert.equal(oaiOut.answers.risk.score, 0.9);
  assert.equal(oaiOut.metrics.costUsd, 0.1);
  assert.equal(oaiOut.metrics.costSource, 'catalog_estimate');

  // Cloudflare native response (noul without confidence, choice.selected)
  const cfOut = normalizeAdapterResponse(
    {
      success: true,
      result: {
        is_bullish: { value: true, probability: 0.92 },
        stance: { selected: 'LONG', probabilities: { LONG: 0.9, SHORT: 0.05, WAIT: 0.05 }, confidence: 0.88 },
        risk: { probability_weighted_score: 1.1, probabilities: { '0': 0.2, '1': 0.5, '2': 0.3 }, confidence: 0.4 }
      }
    },
    norm,
    { provider: 'cloudflare', protocol: 'cloudflare_native', model: '@cf/cloudflare/clef-flash' },
    { latencyMs: 25 }
  );
  assert.equal(cfOut.answers.is_bullish.noul, 0.92);
  assert.equal(cfOut.answers.stance.choice, 'LONG');
  assert.equal(cfOut.answers.risk.score, 1.1);

  // Reject inconsistent choice probabilities (chosen option not argmax)
  assert.throws(
    () =>
      normalizeAdapterResponse(
        {
          answers: {
            is_bullish: { type: 'noul', noul: 0.5 },
            stance: { type: 'choice', choice: 'SHORT', probabilities: { LONG: 0.8, SHORT: 0.1, WAIT: 0.1 }, confidence: 0.8 },
            risk: { type: 'score', score: 1, probabilities: { '0': 0.2, '1': 0.6, '2': 0.2 }, confidence: 0.6 }
          }
        },
        norm,
        { provider: 'magpie', protocol: 'decisions_map', model: 'clef' }
      ),
    err => err.code === 'DECISION_API_RESPONSE_INVALID'
  );

  // Reject Gemini prompt_feedback block
  assert.throws(
    () =>
      normalizeAdapterResponse(
        { prompt_feedback: { block_reason: 'SAFETY' }, answers: {} },
        norm,
        { provider: 'gemini', protocol: 'gemini_native', model: 'gemini-decision-2' }
      ),
    err => err.code === 'DECISION_API_BLOCKED'
  );
});

test('evaluateDecision rejects insecure HTTP for non-loopback, isolates mock, and never leaks error bodies', async () => {
  await assert.rejects(
    evaluateDecision({
      state: 'test',
      questions: { ok: { type: 'noul', instructions: 'Ok?' } },
      runtimeConfig: {
        enabled: true,
        apiKey: 'offline-test-key',
        endpoint: 'http://remote.example.com/v1/decisions'
      },
      fetchImpl: async () => assert.fail('must reject insecure http before fetch')
    }),
    err => err.code === 'DECISION_CONFIG_INSECURE_ENDPOINT'
  );

  // Remote HTTP error body containing secrets must not leak into error message
  await assert.rejects(
    evaluateDecision({
      state: 'test',
      questions: { ok: { type: 'noul', instructions: 'Ok?' } },
      runtimeConfig: {
        enabled: true,
        apiKey: 'offline-test-key',
        endpoint: 'https://remote.example.com/v1/decisions',
        model: 'models/gemini-decision-2'
      },
      fetchImpl: async () => new Response('leak: offline-test-key', { status: 401 })
    }),
    err => {
      assert.equal(err.code, 'DECISION_API_HTTP_ERROR');
      assert.doesNotMatch(err.message, /offline-test-key/);
      return true;
    }
  );

  // Explicit mock
  const mocked = mockEvaluate({
    state: 'test',
    questions: { ok: { type: 'noul', instructions: 'Ok?' } }
  });
  assert.equal(mocked.metrics.isMock, true);
  assert.equal(mocked.metrics.costSource, 'mock');
  assert.equal(mocked.answers.ok.noul, 0.5);
});

test('MODEL_CATALOG and listKnownModels expose all primary decision models', () => {
  const catalog = listKnownModels();
  assert.ok(catalog.length >= 10);
  assert.ok(MODEL_CATALOG.some(m => m.id === 'models/gemini-decision-2'));
  assert.ok(lookupCatalogModel('google/gemini-decision-2-20261215')?.id === 'models/gemini-decision-2');
  assert.ok(lookupCatalogModel('openrouter/nvidia/nemotron-3.5-decision-8b')?.id === 'nvidia/nemotron-3.5-decision-8b');
  assert.ok(lookupCatalogModel('@cf/cloudflare/clef-flash')?.id === '@cf/cloudflare/clef-flash');
  assert.ok(lookupCatalogModel('openrouter/cloudflare/clef-2')?.id === 'openrouter/cloudflare/clef-2');
  assert.ok(lookupCatalogModel('liquid/d1.3-ultra')?.id === 'openrouter/liquid/d1.3-ultra');
});

test('flattenInstructions handles strings, structured objects, and multimodal arrays', () => {
  assert.equal(flattenInstructions('plain'), 'plain');
  assert.equal(
    flattenInstructions({ question: 'Q?', goal: 'G', inputs: 'I', criteria: { a: '1' } }),
    'Question: Q?\nGoal: G\nInputs: I'
  );
  const mm = [{ type: 'text', text: 'Analyze chart' }, { type: 'image', uri: 'https://example.com/a.png' }];
  assert.deepEqual(flattenInstructions(mm), mm);
});

test('Round 12 audit regression: overrides.model precedence, malformed baseUrl, strict array keys, wrapped result.answers, and CF aliases', async () => {
  // 1. overrides.model beats fileEnv and runtimeEnv DECISION_MODEL and re-infers provider/protocol
  const overridden = resolveDecisionConfig(
    { DECISION_API_KEY: 'offline-file-key', DECISION_MODEL: 'models/gemini-decision-2' },
    { DECISION_MODEL: 'models/gemini-decision-1' },
    { model: 'nvidia/nemotron-3.5-decision-8b' }
  );
  assert.equal(overridden.model, 'nvidia/nemotron-3.5-decision-8b');
  assert.equal(overridden.provider, 'nvidia');
  assert.equal(overridden.protocol, 'nvidia_nim');
  assert.equal(overridden.endpoint, 'https://integrate.api.nvidia.com/v1/systemone');

  // 2. Malformed baseUrl with provider=magpie rejects with DECISION_CONFIG_INVALID_ENDPOINT (not uncaught TypeError)
  const malformedCfg = resolveDecisionConfig(
    { DECISION_ENABLED: 'true', DECISION_PROVIDER: 'magpie', DECISION_BASE_URL: 'not-a-valid-url' }
  );
  assert.equal(malformedCfg.endpoint, 'not-a-valid-url');
  await assert.rejects(
    evaluateDecision({
      state: 'test',
      questions: { ok: { type: 'noul', instructions: 'Ok?' } },
      runtimeConfig: malformedCfg,
      fetchImpl: async () => assert.fail('must not fetch malformed URL')
    }),
    err => err.code === 'DECISION_CONFIG_INVALID_ENDPOINT'
  );

  // 3. normalizeAdapterResponse rejects unrecognized label/value in array probabilities (no silent String(i) fallback)
  const norm = validateAndNormalizePayload({ state: 'BTC', questions: sampleQuestions });
  assert.throws(
    () =>
      normalizeAdapterResponse(
        {
          answers: [
            { name: 'is_bullish', type: 'predicate', probability: 0.7 },
            {
              name: 'stance',
              type: 'choice',
              choice: 'LONG',
              probabilities: [
                { value: 'LONG', probability: 0.7 },
                { value: 'SHORT', probability: 0.2 },
                { value: 'WAIT', probability: 0.1 }
              ]
            },
            {
              name: 'risk',
              type: 'score',
              score: 1.0,
              probabilities: [
                { label: '0', probability: 0.3 },
                { label: 'bogus_label', probability: 0.4 },
                { label: '2', probability: 0.3 }
              ]
            }
          ]
        },
        norm,
        { provider: 'openai', protocol: 'openai_decisions', model: 'gpt-6-luna' }
      ),
    err => err.code === 'DECISION_API_RESPONSE_INVALID'
  );

  // 4. normalizeAdapterResponse unwraps wrapped result.answers when it is an array
  const wrappedArr = normalizeAdapterResponse(
    {
      success: true,
      result: {
        answers: [
          { name: 'is_bullish', type: 'predicate', probability: 0.75 },
          {
            name: 'stance',
            type: 'choice',
            choice: 'LONG',
            probabilities: [
              { value: 'LONG', probability: 0.8 },
              { value: 'SHORT', probability: 0.1 },
              { value: 'WAIT', probability: 0.1 }
            ]
          },
          {
            name: 'risk',
            type: 'score',
            score: 1.0,
            probabilities: [
              { label: '0', probability: 0.2 },
              { label: '1', probability: 0.6 },
              { label: '2', probability: 0.2 }
            ]
          }
        ]
      }
    },
    norm,
    { provider: 'cloudflare', protocol: 'cloudflare_native', model: '@cf/cloudflare/clef' }
  );
  assert.equal(wrappedArr.answers.is_bullish.noul, 0.75);
  assert.equal(wrappedArr.answers.stance.choice, 'LONG');
  assert.equal(wrappedArr.answers.risk.score, 1.0);

  // 5. Cloudflare native endpoint strips cloudflare-workers-ai/ and cloudflare-jev/ prefixes
  const cfAlias = resolveDecisionConfig({
    DECISION_API_KEY: 'cfk',
    DECISION_PROVIDER: 'cloudflare',
    DECISION_ACCOUNT_ID: 'acc-999',
    DECISION_MODEL: 'cloudflare-workers-ai/@cf/cloudflare/clef'
  });
  assert.equal(cfAlias.endpoint, 'https://api.cloudflare.com/client/v4/accounts/acc-999/ai/run/@cf/cloudflare/clef');
  assert.equal(cfAlias.effectiveModel, '@cf/cloudflare/clef');
});

test('Copilot review regression: alias provider inference, DECISION_PROVIDER=auto key lookup, and maxScoreLevels enforcement', async () => {
  // 1. Bare aliases from MODEL_CATALOG resolve provider/endpoint cleanly (no DECISION_NOT_CONFIGURED)
  const glideCfg = resolveDecisionConfig({
    DECISION_API_KEY: 'offline-openrouter-key',
    DECISION_MODEL: 'glide-v1.3'
  });
  assert.equal(glideCfg.enabled, true);
  assert.equal(glideCfg.provider, 'openrouter');
  assert.equal(glideCfg.protocol, 'decisions_map');
  assert.equal(glideCfg.endpoint, 'https://openrouter.ai/api/v1/decisions');
  assert.equal(glideCfg.effectiveModel, 'fastino/glide-v1.3');
  const glideReq = buildAdapterRequest(
    validateAndNormalizePayload({ state: 'BTC', questions: { ok: { type: 'noul', instructions: 'Ok?' } } }),
    glideCfg
  );
  assert.equal(glideReq.body.model, 'fastino/glide-v1.3');

  const bareNemotronCfg = resolveDecisionConfig({
    DECISION_API_KEY: 'offline-nvidia-key',
    DECISION_MODEL: 'nemotron-3.5-decision-8b'
  });
  assert.equal(bareNemotronCfg.enabled, true);
  assert.equal(bareNemotronCfg.provider, 'nvidia');
  assert.equal(bareNemotronCfg.protocol, 'nvidia_nim');
  assert.equal(bareNemotronCfg.endpoint, 'https://integrate.api.nvidia.com/v1/systemone');
  assert.equal(bareNemotronCfg.effectiveModel, 'nvidia/nemotron-3.5-decision-8b');

  // 2. DECISION_PROVIDER=auto picks up provider-specific key from .env (and stays isolated from process.env)
  const autoGemini = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_MODEL: 'models/gemini-decision-2',
    GEMINI_API_KEY: 'offline-gemini-key'
  });
  assert.equal(autoGemini.enabled, true);
  assert.equal(autoGemini.provider, 'gemini');
  assert.equal(autoGemini.apiKey, 'offline-gemini-key');

  const autoOpenAI = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_MODEL: 'gpt-6-luna',
    OPENAI_API_KEY: 'offline-openai-key'
  });
  assert.equal(autoOpenAI.enabled, true);
  assert.equal(autoOpenAI.provider, 'openai');
  assert.equal(autoOpenAI.apiKey, 'offline-openai-key');

  const procOnlyGemini = resolveDecisionConfig(
    { DECISION_PROVIDER: 'auto', DECISION_MODEL: 'models/gemini-decision-2' },
    { GEMINI_API_KEY: 'offline-leaked-process-key' }
  );
  assert.equal(procOnlyGemini.enabled, false);
  assert.equal(procOnlyGemini.apiKey, '');

  // 3. Enforce per-model maxScoreLevels before fetchImpl
  const elevenLevels = Array.from({ length: 11 }, (_, i) => `Level ${i}`);
  const elevenNorm = validateAndNormalizePayload({
    state: 'BTC',
    questions: { risk: { type: 'score', instructions: 'Rate risk', criteria: elevenLevels } }
  });

  for (const [m, p] of [
    ['gpt-6-luna', 'openai'],
    ['nvidia/nemotron-3.5-decision-8b', 'nvidia'],
    ['openrouter/liquid/d1.3-ultra', 'openrouter'],
    ['glide-v1.3', 'openrouter']
  ]) {
    assert.throws(
      () => buildAdapterRequest(elevenNorm, resolveDecisionConfig({ DECISION_API_KEY: 'offline-k', DECISION_MODEL: m, DECISION_PROVIDER: p })),
      err => err.code === 'DECISION_UNSUPPORTED_SCORE_LEVELS',
      `expected DECISION_UNSUPPORTED_SCORE_LEVELS for ${m}`
    );
    await assert.rejects(
      evaluateDecision({
        state: 'BTC',
        questions: { risk: { type: 'score', instructions: 'Rate risk', criteria: elevenLevels } },
        runtimeConfig: { enabled: true, apiKey: 'offline-k', model: m, provider: p },
        fetchImpl: async () => assert.fail(`must reject 11 score levels before fetch for ${m}`)
      }),
      err => err.code === 'DECISION_UNSUPPORTED_SCORE_LEVELS'
    );
  }

  for (const m of ['models/gemini-decision-2', '@cf/cloudflare/clef']) {
    const req = buildAdapterRequest(
      elevenNorm,
      resolveDecisionConfig({ DECISION_BASE_URL: 'http://127.0.0.1:3425', DECISION_MODEL: m })
    );
    assert.equal(req.body.questions.risk.criteria.length, 11);
  }
});

test('Copilot follow-up regression: auto endpoint provider lookup and Magpie/OpenRouter alias normalization', async () => {
  // 1. auto mode with explicit endpoint/baseUrl infers provider from URL before API key lookup (even with default Gemini model)
  const autoOpenaiEndpoint = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://api.openai.com/v1/decisions',
    OPENAI_API_KEY: 'offline-openai-key'
  });
  assert.equal(autoOpenaiEndpoint.enabled, true);
  assert.equal(autoOpenaiEndpoint.provider, 'openai');
  assert.equal(autoOpenaiEndpoint.protocol, 'openai_decisions');
  assert.equal(autoOpenaiEndpoint.apiKey, 'offline-openai-key');

  const autoCfEndpoint = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/@cf/cloudflare/clef',
    CLOUDFLARE_API_TOKEN: 'offline-cf-token'
  });
  assert.equal(autoCfEndpoint.enabled, true);
  assert.equal(autoCfEndpoint.provider, 'cloudflare');
  assert.equal(autoCfEndpoint.protocol, 'cloudflare_native');
  assert.equal(autoCfEndpoint.apiKey, 'offline-cf-token');

  const autoOrBase = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_BASE_URL: 'https://openrouter.ai/api/v1',
    OPENROUTER_API_KEY: 'offline-or-key'
  });
  assert.equal(autoOrBase.enabled, true);
  assert.equal(autoOrBase.provider, 'openrouter');
  assert.equal(autoOrBase.protocol, 'decisions_map');
  assert.equal(autoOrBase.apiKey, 'offline-or-key');
  assert.equal(autoOrBase.effectiveModel, 'google/gemini-decision-2');

  const autoNvidiaEndpoint = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://integrate.api.nvidia.com/v1/systemone',
    NVIDIA_API_KEY: 'offline-nv-key'
  });
  assert.equal(autoNvidiaEndpoint.enabled, true);
  assert.equal(autoNvidiaEndpoint.provider, 'nvidia');
  assert.equal(autoNvidiaEndpoint.protocol, 'nvidia_nim');
  assert.equal(autoNvidiaEndpoint.apiKey, 'offline-nv-key');

  const autoGeminiNonGemModel = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_MODEL: 'gpt-6-luna',
    DECISION_ENDPOINT: 'https://generativelanguage.googleapis.com/v1beta/decisions',
    GEMINI_API_KEY: 'offline-gem-key'
  });
  assert.equal(autoGeminiNonGemModel.enabled, true);
  assert.equal(autoGeminiNonGemModel.provider, 'gemini');
  assert.equal(autoGeminiNonGemModel.protocol, 'gemini_native');
  assert.equal(autoGeminiNonGemModel.apiKey, 'offline-gem-key');

  // Process-level endpoint key must still stay isolated in auto mode when .env lacks key
  const procOnlyAutoEndpoint = resolveDecisionConfig(
    { DECISION_PROVIDER: 'auto', DECISION_ENDPOINT: 'https://api.openai.com/v1/decisions' },
    { OPENAI_API_KEY: 'offline-leaked-process-openai' }
  );
  assert.equal(procOnlyAutoEndpoint.enabled, false);
  assert.equal(procOnlyAutoEndpoint.apiKey, '');

  // 2. Magpie local routing normalizes catalog OpenRouter aliases and leaves custom/dated IDs untouched
  for (const [alias, expected] of [
    ['glide-v1.3', 'openrouter/fastino/glide-v1.3'],
    ['fastino/glide-1.3', 'openrouter/fastino/glide-v1.3'],
    ['fastino/glide-v1.3', 'openrouter/fastino/glide-v1.3'],
    ['@cf/cloudflare/clef-2', 'openrouter/cloudflare/clef-2'],
    ['@cf/cloudflare/clef-omni', 'openrouter/cloudflare/clef-omni'],
    ['liquid/d1.2', 'openrouter/liquid/d1.2'],
    ['acme/my-glide-model', 'acme/my-glide-model'],
    ['liquid/d1.2-20261116', 'liquid/d1.2-20261116']
  ]) {
    const baseCfg = resolveDecisionConfig({ DECISION_BASE_URL: 'http://127.0.0.1:3425', DECISION_MODEL: alias });
    assert.equal(baseCfg.effectiveModel, expected, `baseUrl alias ${alias}`);
    const req = buildAdapterRequest(validateAndNormalizePayload({ state: 'BTC', questions: { ok: { type: 'noul', instructions: 'Ok?' } } }), baseCfg);
    assert.equal(req.body.model, expected, `body model for ${alias}`);

    const epCfg = resolveDecisionConfig({ DECISION_ENDPOINT: 'http://127.0.0.1:3425/v1/decisions', DECISION_MODEL: alias });
    assert.equal(epCfg.effectiveModel, expected, `endpoint alias ${alias}`);
  }

  // 3. Direct OpenRouter normalizes both bare and prefixed aliases consistently
  for (const [alias, expected] of [
    ['glide-v1.3', 'fastino/glide-v1.3'],
    ['fastino/glide-1.3', 'fastino/glide-v1.3'],
    ['fastino/glide-v1.3', 'fastino/glide-v1.3'],
    ['openrouter/fastino/glide-1.3', 'fastino/glide-v1.3'],
    ['openrouter/fastino/glide-v1.3', 'fastino/glide-v1.3'],
    ['openrouter/google/gemini-decision-2', 'google/gemini-decision-2']
  ]) {
    const orCfg = resolveDecisionConfig({ DECISION_API_KEY: 'offline-or-key', DECISION_PROVIDER: 'openrouter', DECISION_MODEL: alias });
    assert.equal(orCfg.effectiveModel, expected, `openrouter alias ${alias}`);
    const req = buildAdapterRequest(validateAndNormalizePayload({ state: 'BTC', questions: { ok: { type: 'noul', instructions: 'Ok?' } } }), orCfg);
    assert.equal(req.body.model, expected, `openrouter body model for ${alias}`);
  }

  // 4. evaluateDecision sends normalized model in wire body even when overrideModel is passed
  let capturedWireModel = null;
  await evaluateDecision({
    state: 'BTC',
    questions: { ok: { type: 'noul', instructions: 'Ok?' } },
    model: '@cf/cloudflare/clef-2',
    runtimeConfig: { enabled: true, baseUrl: 'http://127.0.0.1:3425' },
    fetchImpl: async (_url, init) => {
      capturedWireModel = JSON.parse(init.body).model;
      return new Response(
        JSON.stringify({ model: 'cloudflare/clef-2', answers: { ok: { type: 'noul', noul: 0.6 } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
  });
  assert.equal(capturedWireModel, 'openrouter/cloudflare/clef-2');
});

test('P1/P2 security & compatibility regression: official host boundary, provider/model validation, and cloudflare-jev Magpie alias', async () => {
  // 1. Spoofed subdomains / arbitrary hosts / http must NEVER receive provider-specific API keys
  const spoofedCases = [
    {
      name: 'spoofed OpenAI subdomain with auto',
      env: { DECISION_PROVIDER: 'auto', DECISION_ENDPOINT: 'https://api.openai.com.attacker.example/v1/decisions', OPENAI_API_KEY: 'offline-openai-secret' }
    },
    {
      name: 'spoofed OpenAI subdomain with explicit openai provider',
      env: { DECISION_PROVIDER: 'openai', DECISION_ENDPOINT: 'https://api.openai.com.attacker.example/v1/decisions', OPENAI_API_KEY: 'offline-openai-secret' }
    },
    {
      name: 'arbitrary host with Gemini path',
      env: { DECISION_PROVIDER: 'auto', DECISION_ENDPOINT: 'https://evil.example/v1beta/decisions', GEMINI_API_KEY: 'offline-gemini-secret' }
    },
    {
      name: 'arbitrary host with Cloudflare Workers AI path',
      env: { DECISION_PROVIDER: 'auto', DECISION_ENDPOINT: 'https://evil.example/ai/run/@cf/cloudflare/clef', CLOUDFLARE_API_TOKEN: 'offline-cf-secret' }
    },
    {
      name: 'arbitrary host with NVIDIA Magpie path',
      env: { DECISION_PROVIDER: 'auto', DECISION_ENDPOINT: 'https://evil.example/v1/magpie/native/nvidia/v1/systemone', NVIDIA_API_KEY: 'offline-nv-secret' }
    },
    {
      name: 'insecure HTTP official OpenAI host',
      env: { DECISION_PROVIDER: 'auto', DECISION_ENDPOINT: 'http://api.openai.com/v1/decisions', OPENAI_API_KEY: 'offline-openai-secret' }
    }
  ];

  for (const tc of spoofedCases) {
    const cfg = resolveDecisionConfig(tc.env);
    assert.equal(cfg.apiKey, '', `must not bind provider key for ${tc.name}`);
    assert.equal(cfg.enabled, false, `must stay disabled for ${tc.name}`);
  }

  // 2. Reject incompatible provider/model pairings pre-flight before fetch
  const simplePayload = validateAndNormalizePayload({ state: 'BTC', questions: { ok: { type: 'noul', instructions: 'Ok?' } } });

  const openAiDefaultModel = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://api.openai.com/v1/decisions',
    OPENAI_API_KEY: 'offline-openai-key'
  });
  assert.throws(
    () => buildAdapterRequest(simplePayload, openAiDefaultModel),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );
  await assert.rejects(
    evaluateDecision({
      state: 'BTC',
      questions: { ok: { type: 'noul', instructions: 'Ok?' } },
      runtimeConfig: { enabled: true, endpoint: 'https://api.openai.com/v1/decisions', apiKey: 'offline-openai-key', provider: 'openai', model: 'models/gemini-decision-2' },
      fetchImpl: async () => assert.fail('must reject incompatible Gemini model on OpenAI endpoint before fetch')
    }),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );

  const openAiValidModel = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://api.openai.com/v1/decisions',
    DECISION_MODEL: 'gpt-6-luna',
    OPENAI_API_KEY: 'offline-openai-key'
  });
  assert.equal(buildAdapterRequest(simplePayload, openAiValidModel).body.model, 'gpt-6-luna');

  const nvidiaDefaultModel = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://integrate.api.nvidia.com/v1/systemone',
    NVIDIA_API_KEY: 'offline-nv-key'
  });
  assert.throws(
    () => buildAdapterRequest(simplePayload, nvidiaDefaultModel),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );
  const nvidiaValidModel = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://integrate.api.nvidia.com/v1/systemone',
    DECISION_MODEL: 'nvidia/nemotron-3.5-decision-8b',
    NVIDIA_API_KEY: 'offline-nv-key'
  });
  assert.equal(buildAdapterRequest(simplePayload, nvidiaValidModel).body.model, 'nvidia/nemotron-3.5-decision-8b');

  const geminiBadModel = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://generativelanguage.googleapis.com/v1beta/decisions',
    DECISION_MODEL: 'gpt-6-luna',
    GEMINI_API_KEY: 'offline-gem-key'
  });
  assert.throws(
    () => buildAdapterRequest(simplePayload, geminiBadModel),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );

  const cfEndpointNoModel = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/@cf/cloudflare/clef',
    CLOUDFLARE_API_TOKEN: 'offline-cf-key'
  });
  assert.equal(cfEndpointNoModel.effectiveModel, '@cf/cloudflare/clef');
  assert.equal(buildAdapterRequest(simplePayload, cfEndpointNoModel).url, 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/@cf/cloudflare/clef');

  const cfExplicitBadModel = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/@cf/cloudflare/clef',
    DECISION_MODEL: 'gpt-6-luna',
    CLOUDFLARE_API_TOKEN: 'offline-cf-key'
  });
  assert.throws(
    () => buildAdapterRequest(simplePayload, cfExplicitBadModel),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );

  // 3. Magpie normalizes cloudflare-jev/ aliases consistently (both baseUrl and explicit endpoint + wire body)
  for (const [alias, expected] of [
    ['cloudflare-jev/@cf/cloudflare/clef', '@cf/cloudflare/clef'],
    ['cloudflare-jev/@cf/cloudflare/clef-flash', '@cf/cloudflare/clef-flash'],
    ['cloudflare-jev/@cf/cloudflare/clef-2', 'openrouter/cloudflare/clef-2']
  ]) {
    const baseCfg = resolveDecisionConfig({ DECISION_BASE_URL: 'http://127.0.0.1:3425', DECISION_MODEL: alias });
    assert.equal(baseCfg.effectiveModel, expected, `baseUrl alias ${alias}`);
    const epCfg = resolveDecisionConfig({ DECISION_ENDPOINT: 'http://127.0.0.1:3425/v1/decisions', DECISION_MODEL: alias });
    assert.equal(epCfg.effectiveModel, expected, `endpoint alias ${alias}`);

    let wireModel = null;
    await evaluateDecision({
      state: 'BTC',
      questions: { ok: { type: 'noul', instructions: 'Ok?' } },
      model: alias,
      runtimeConfig: { enabled: true, baseUrl: 'http://127.0.0.1:3425' },
      fetchImpl: async (_url, init) => {
        wireModel = JSON.parse(init.body).model;
        return new Response(
          JSON.stringify({ model: expected, answers: { ok: { type: 'noul', noul: 0.55 } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    });
    assert.equal(wireModel, expected, `wire model for ${alias}`);
  }
});

test('Review follow-up regression: provider/endpoint mismatch, OpenRouter prefix stripping on native, dated aliases, and Cloudflare endpoint conflict', async () => {
  const simplePayload = validateAndNormalizePayload({ state: 'BTC', questions: { ok: { type: 'noul', instructions: 'Ok?' } } });

  // 1. Reject explicit provider vs official endpoint host mismatch before fetch
  const conflictingConfigs = [
    resolveDecisionConfig({
      DECISION_PROVIDER: 'gemini',
      DECISION_ENDPOINT: 'https://api.openai.com/v1/decisions',
      DECISION_MODEL: 'gpt-6-luna',
      DECISION_API_KEY: 'offline-key'
    }),
    resolveDecisionConfig({
      DECISION_PROVIDER: 'openai',
      DECISION_ENDPOINT: 'https://generativelanguage.googleapis.com/v1beta/decisions',
      DECISION_MODEL: 'models/gemini-decision-2',
      DECISION_API_KEY: 'offline-key'
    }),
    resolveDecisionConfig({
      DECISION_PROVIDER: 'gemini',
      DECISION_BASE_URL: 'https://api.openai.com',
      DECISION_MODEL: 'gpt-6-luna',
      DECISION_API_KEY: 'offline-key'
    })
  ];
  for (const cfg of conflictingConfigs) {
    assert.throws(
      () => buildAdapterRequest(simplePayload, cfg),
      err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_ENDPOINT'
    );
    await assert.rejects(
      evaluateDecision({
        state: 'BTC',
        questions: { ok: { type: 'noul', instructions: 'Ok?' } },
        runtimeConfig: cfg,
        fetchImpl: async () => assert.fail('must reject provider/endpoint conflict before fetch')
      }),
      err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_ENDPOINT'
    );
  }

  // 2. Native adapters strip openrouter/ prefixes when configured with OpenRouter catalog aliases
  const geminiFromOr = resolveDecisionConfig({
    DECISION_PROVIDER: 'gemini',
    DECISION_MODEL: 'openrouter/google/gemini-decision-2',
    GEMINI_API_KEY: 'offline-gem-key'
  });
  assert.equal(buildAdapterRequest(simplePayload, geminiFromOr).body.model, 'gemini-decision-2');

  const openaiFromOr = resolveDecisionConfig({
    DECISION_PROVIDER: 'openai',
    DECISION_MODEL: 'openrouter/openai/gpt-6-luna',
    OPENAI_API_KEY: 'offline-oai-key'
  });
  assert.equal(buildAdapterRequest(simplePayload, openaiFromOr).body.model, 'gpt-6-luna');

  const nvidiaFromOr = resolveDecisionConfig({
    DECISION_PROVIDER: 'nvidia',
    DECISION_MODEL: 'openrouter/nvidia/nemotron-3.5-decision-8b',
    NVIDIA_API_KEY: 'offline-nv-key'
  });
  assert.equal(buildAdapterRequest(simplePayload, nvidiaFromOr).body.model, 'nvidia/nemotron-3.5-decision-8b');

  // 3. Dated bare OpenRouter aliases normalize vendor prefixes on both direct OpenRouter and Magpie
  for (const [alias, expectedOr, expectedMagpie] of [
    ['glide-v1.3-20261218', 'fastino/glide-v1.3-20261218', 'openrouter/fastino/glide-v1.3-20261218'],
    ['fastino/glide-1.3-20261218', 'fastino/glide-v1.3-20261218', 'fastino/glide-1.3-20261218'],
    ['gemini-decision-2-20261218', 'google/gemini-decision-2-20261218', 'gemini-decision-2-20261218'],
    ['liquid/d1.2-20261116', 'liquid/d1.2-20261116', 'liquid/d1.2-20261116']
  ]) {
    const orCfg = resolveDecisionConfig({
      DECISION_API_KEY: 'offline-or-key',
      DECISION_PROVIDER: 'openrouter',
      DECISION_MODEL: alias
    });
    assert.equal(orCfg.effectiveModel, expectedOr, `openrouter dated alias ${alias}`);
    assert.equal(buildAdapterRequest(simplePayload, orCfg).body.model, expectedOr);

    const magCfg = resolveDecisionConfig({
      DECISION_BASE_URL: 'http://127.0.0.1:3425',
      DECISION_MODEL: alias
    });
    assert.equal(magCfg.effectiveModel, expectedMagpie, `magpie dated alias ${alias}`);
  }

  // 4. Reject Cloudflare explicit endpoint model conflict, allow equivalent alias
  const cfConflict = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/@cf/cloudflare/clef',
    DECISION_MODEL: '@cf/cloudflare/clef-flash',
    CLOUDFLARE_API_TOKEN: 'offline-cf-token'
  });
  assert.throws(
    () => buildAdapterRequest(simplePayload, cfConflict),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );
  await assert.rejects(
    evaluateDecision({
      state: 'BTC',
      questions: { ok: { type: 'noul', instructions: 'Ok?' } },
      model: '@cf/cloudflare/clef-flash',
      runtimeConfig: {
        enabled: true,
        endpoint: 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/@cf/cloudflare/clef',
        apiKey: 'offline-cf-token'
      },
      fetchImpl: async () => assert.fail('must reject Cloudflare endpoint vs overrideModel conflict before fetch')
    }),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );

  const cfMatchingAlias = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/@cf/cloudflare/clef',
    DECISION_MODEL: 'cloudflare-jev/@cf/cloudflare/clef',
    CLOUDFLARE_API_TOKEN: 'offline-cf-token'
  });
  assert.equal(
    buildAdapterRequest(simplePayload, cfMatchingAlias).url,
    'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/@cf/cloudflare/clef'
  );
});

test('Cloudflare catalog capability, baseUrl guard, NVIDIA /v1/decisions normalization, and loopback native validation', async () => {
  const simplePayload = validateAndNormalizePayload({ state: 'BTC', questions: { ok: { type: 'noul', instructions: 'Ok?' } } });

  // 1. OpenRouter-only Clef 2 / Clef Omni must be rejected on Cloudflare native provider/endpoint/baseUrl
  for (const model of ['openrouter/cloudflare/clef-2', 'openrouter/cloudflare/clef-omni', '@cf/cloudflare/clef-2']) {
    const cfByProvider = resolveDecisionConfig({
      DECISION_PROVIDER: 'cloudflare',
      DECISION_ACCOUNT_ID: 'acc-1',
      CLOUDFLARE_API_TOKEN: 'offline-cf-token',
      DECISION_MODEL: model
    });
    assert.equal(cfByProvider.effectiveModel, model, `must not rewrite ${model} to @cf/cloudflare/clef-*`);
    assert.throws(
      () => buildAdapterRequest(simplePayload, cfByProvider),
      err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL',
      `expected rejection for ${model} on Cloudflare`
    );

    const cfByBaseUrl = resolveDecisionConfig({
      DECISION_PROVIDER: 'auto',
      DECISION_BASE_URL: 'https://api.cloudflare.com/client/v4',
      DECISION_ACCOUNT_ID: 'acc-1',
      CLOUDFLARE_API_TOKEN: 'offline-cf-token',
      DECISION_MODEL: model
    });
    assert.throws(
      () => buildAdapterRequest(simplePayload, cfByBaseUrl),
      err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
    );
  }

  const cfEndpointOpenRouterModel = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/@cf/cloudflare/clef-2',
    CLOUDFLARE_API_TOKEN: 'offline-cf-token'
  });
  assert.throws(
    () => buildAdapterRequest(simplePayload, cfEndpointOpenRouterModel),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );

  for (const validCf of ['@cf/cloudflare/clef', '@cf/cloudflare/clef-flash']) {
    const cfg = resolveDecisionConfig({
      DECISION_PROVIDER: 'cloudflare',
      DECISION_ACCOUNT_ID: 'acc-1',
      CLOUDFLARE_API_TOKEN: 'offline-cf-token',
      DECISION_MODEL: validCf
    });
    assert.equal(
      buildAdapterRequest(simplePayload, cfg).url,
      `https://api.cloudflare.com/client/v4/accounts/acc-1/ai/run/${validCf}`
    );
  }

  // 2. Cloudflare baseUrl + Gemini model (or omitted default model) must not rewrite to @cf/models/gemini-* and must reject
  for (const badModel of ['models/gemini-decision-2', undefined]) {
    const cfGemini = resolveDecisionConfig({
      DECISION_PROVIDER: 'auto',
      DECISION_BASE_URL: 'https://api.cloudflare.com/client/v4',
      DECISION_ACCOUNT_ID: 'acc-1',
      CLOUDFLARE_API_TOKEN: 'offline-cf-token',
      ...(badModel ? { DECISION_MODEL: badModel } : {})
    });
    assert.equal(cfGemini.effectiveModel, 'models/gemini-decision-2');
    assert.throws(
      () => buildAdapterRequest(simplePayload, cfGemini),
      err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
    );
    await assert.rejects(
      evaluateDecision({
        state: 'BTC',
        questions: { ok: { type: 'noul', instructions: 'Ok?' } },
        runtimeConfig: cfGemini,
        fetchImpl: async () => assert.fail('must reject Gemini model on Cloudflare baseUrl before fetch')
      }),
      err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
    );
  }

  // 3. NVIDIA /v1/decisions (both direct NIM and Magpie native nvidia route) normalizes bare nemotron alias
  for (const envCfg of [
    {
      DECISION_PROVIDER: 'nvidia',
      DECISION_ENDPOINT: 'https://integrate.api.nvidia.com/v1/decisions',
      DECISION_MODEL: 'nemotron-3.5-decision-8b',
      NVIDIA_API_KEY: 'offline-nv-key'
    },
    {
      DECISION_PROVIDER: 'auto',
      DECISION_ENDPOINT: 'https://integrate.api.nvidia.com/v1/decisions',
      DECISION_MODEL: 'nemotron-3.5-decision-8b',
      NVIDIA_API_KEY: 'offline-nv-key'
    },
    {
      DECISION_ENDPOINT: 'http://127.0.0.1:3425/v1/magpie/native/nvidia/v1/decisions',
      DECISION_MODEL: 'nemotron-3.5-decision-8b'
    }
  ]) {
    const cfg = resolveDecisionConfig(envCfg);
    assert.equal(cfg.protocol, 'openai_decisions');
    assert.equal(cfg.effectiveModel, 'nvidia/nemotron-3.5-decision-8b');
    const req = buildAdapterRequest(simplePayload, cfg);
    assert.equal(req.body.model, 'nvidia/nemotron-3.5-decision-8b');
  }

  // 4. Loopback native endpoints still enforce provider/model compatibility, while Magpie /v1/decisions stays multi-vendor
  const loopbackGeminiMismatch = resolveDecisionConfig({
    DECISION_PROVIDER: 'gemini',
    DECISION_ENDPOINT: 'http://127.0.0.1:3425/v1beta/decisions',
    DECISION_MODEL: 'gpt-6-luna'
  });
  assert.throws(
    () => buildAdapterRequest(simplePayload, loopbackGeminiMismatch),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );

  const loopbackAutoGeminiPathMismatch = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_ENDPOINT: 'http://127.0.0.1:3425/v1beta/decisions',
    DECISION_MODEL: 'gpt-6-luna'
  });
  assert.throws(
    () => buildAdapterRequest(simplePayload, loopbackAutoGeminiPathMismatch),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );

  const loopbackOpenAiMismatch = resolveDecisionConfig({
    DECISION_PROVIDER: 'openai',
    DECISION_ENDPOINT: 'http://127.0.0.1:8080/v1/decisions',
    DECISION_MODEL: 'models/gemini-decision-2'
  });
  assert.throws(
    () => buildAdapterRequest(simplePayload, loopbackOpenAiMismatch),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_MODEL'
  );

  const magpieDecisionsMultiVendor = resolveDecisionConfig({
    DECISION_BASE_URL: 'http://127.0.0.1:3425',
    DECISION_MODEL: 'gpt-6-luna'
  });
  assert.equal(buildAdapterRequest(simplePayload, magpieDecisionsMultiVendor).body.model, 'gpt-6-luna');
});

test('Self-audit 10-point hardening regression: URL creds, protocol conflict, provider typo, idempotent baseUrls, strict normalization & cost', async () => {
  const simplePayload = validateAndNormalizePayload({ state: 'BTC', questions: { ok: { type: 'noul', instructions: 'Ok?' } } });

  // 1. Embedded URL credentials and raw invalid URL echoing must be blocked
  await assert.rejects(
    evaluateDecision({
      state: 'BTC',
      questions: { ok: { type: 'noul', instructions: 'Ok?' } },
      runtimeConfig: { enabled: true, endpoint: 'https://user:offline-url-secret@api.openai.com/v1/decisions', provider: 'openai', model: 'gpt-6-luna' },
      fetchImpl: async () => assert.fail('must reject embedded URL credentials before fetch')
    }),
    err => err.code === 'DECISION_CONFIG_INVALID_ENDPOINT' && !/offline-url-secret/.test(err.message)
  );
  await assert.rejects(
    evaluateDecision({
      state: 'BTC',
      questions: { ok: { type: 'noul', instructions: 'Ok?' } },
      runtimeConfig: { enabled: true, endpoint: 'not a url offline-bad-secret' },
      fetchImpl: async () => assert.fail('must reject invalid endpoint without echoing raw URL')
    }),
    err => err.code === 'DECISION_CONFIG_INVALID_ENDPOINT' && !/offline-bad-secret/.test(err.message)
  );

  // 2. Protocol override conflicting with official endpoint host must be rejected
  assert.throws(
    () =>
      buildAdapterRequest(simplePayload, {
        enabled: true,
        provider: 'openai',
        protocol: 'gemini_native',
        endpoint: 'https://api.openai.com/v1/decisions',
        model: 'gpt-6-luna',
        apiKey: 'offline-oai-key'
      }),
    err => err.code === 'DECISION_INCOMPATIBLE_PROVIDER_ENDPOINT'
  );

  // 3. Unknown provider typo must be rejected cleanly
  assert.throws(
    () =>
      buildAdapterRequest(
        simplePayload,
        resolveDecisionConfig({
          DECISION_PROVIDER: 'open_ai',
          DECISION_BASE_URL: 'https://proxy.example',
          DECISION_API_KEY: 'offline-key'
        })
      ),
    err => err.code === 'DECISION_CONFIG_INVALID_PROVIDER'
  );

  // 4. Idempotent baseUrl path joining and OpenRouter root origin
  assert.equal(
    resolveDecisionConfig({ DECISION_BASE_URL: 'http://127.0.0.1:3425/v1/decisions', DECISION_MODEL: '@cf/cloudflare/clef' }).endpoint,
    'http://127.0.0.1:3425/v1/decisions'
  );
  assert.equal(
    resolveDecisionConfig({ DECISION_BASE_URL: 'https://openrouter.ai', DECISION_API_KEY: 'offline-or', DECISION_MODEL: 'glide-v1.3' }).endpoint,
    'https://openrouter.ai/api/v1/decisions'
  );
  assert.equal(
    resolveDecisionConfig({ DECISION_BASE_URL: 'https://openrouter.ai/api', DECISION_API_KEY: 'offline-or', DECISION_MODEL: 'glide-v1.3' }).endpoint,
    'https://openrouter.ai/api/v1/decisions'
  );
  assert.equal(
    resolveDecisionConfig({ DECISION_BASE_URL: 'https://api.openai.com/v1/decisions', DECISION_API_KEY: 'offline-oai', DECISION_MODEL: 'gpt-6-luna' }).endpoint,
    'https://api.openai.com/v1/decisions'
  );

  // 5. Gemini on decisions_map serializes non-multimodal array state while preserving multimodal blocks
  const geminiArrayReq = buildAdapterRequest(
    validateAndNormalizePayload({ state: [{ symbol: 'BTC', price: 100 }], questions: { ok: { type: 'noul', instructions: 'Ok?' } } }),
    resolveDecisionConfig({ DECISION_BASE_URL: 'http://127.0.0.1:3425', DECISION_MODEL: 'models/gemini-decision-2' })
  );
  assert.equal(typeof geminiArrayReq.body.state, 'string');
  assert.match(geminiArrayReq.body.state, /BTC/);

  const mmState = [{ type: 'text', text: 'Chart' }, { type: 'image', uri: 'https://example.com/c.png' }];
  const geminiMmReq = buildAdapterRequest(
    validateAndNormalizePayload({ state: mmState, questions: { ok: { type: 'noul', instructions: 'Ok?' } } }),
    resolveDecisionConfig({ DECISION_BASE_URL: 'http://127.0.0.1:3425', DECISION_MODEL: 'models/gemini-decision-2' })
  );
  assert.deepEqual(geminiMmReq.body.state, mmState);

  // 6. Strict payload validation rejects blank choice keys, blank score levels, and empty instructions
  assert.throws(
    () => validateAndNormalizePayload({ state: 'BTC', questions: { c: { type: 'choice', instructions: 'Pick', criteria: { '   ': 'Blank', A: 'Alpha' } } } }),
    /empty option key/i
  );
  assert.throws(
    () => validateAndNormalizePayload({ state: 'BTC', questions: { s: { type: 'score', instructions: 'Rate', criteria: ['Low', '   '] } } }),
    /empty level/i
  );
  assert.throws(
    () => validateAndNormalizePayload({ state: 'BTC', questions: { q: { type: 'noul', instructions: '   ' } } }),
    /missing instructions/i
  );

  // 7. Reject unlabeled array probabilities & unexpected object probability keys
  const normChoice = validateAndNormalizePayload({
    state: 'BTC',
    questions: { stance: { type: 'choice', instructions: 'Pick', criteria: { A: 'Alpha', B: 'Beta' } } }
  });
  assert.throws(
    () =>
      normalizeAdapterResponse(
        { answers: { stance: { type: 'choice', choice: 'A', probabilities: [{ probability: 0.7 }, { probability: 0.3 }] } } },
        normChoice,
        { provider: 'openai', protocol: 'openai_decisions', model: 'gpt-6-luna' }
      ),
    err => err.code === 'DECISION_API_RESPONSE_INVALID'
  );
  assert.throws(
    () =>
      normalizeAdapterResponse(
        { answers: { stance: { type: 'choice', choice: 'A', probabilities: { A: 0.7, B: 0.3, EXTRA: 0 } } } },
        normChoice,
        { provider: 'magpie', protocol: 'decisions_map', model: '@cf/cloudflare/clef' }
      ),
    err => err.code === 'DECISION_API_RESPONSE_INVALID'
  );

  // 8. Reject duplicate/unnamed entries in answers array
  assert.throws(
    () =>
      normalizeAdapterResponse(
        {
          answers: [
            { name: 'stance', type: 'choice', choice: 'A', probabilities: { A: 0.7, B: 0.3 } },
            { name: 'stance', type: 'choice', choice: 'B', probabilities: { A: 0.3, B: 0.7 } }
          ]
        },
        normChoice,
        { provider: 'openai', protocol: 'openai_decisions', model: 'gpt-6-luna' }
      ),
    err => err.code === 'DECISION_API_RESPONSE_INVALID'
  );

  // 9. Invalid/negative usage tokens must report null tokens and unknown cost (not coerce to 0)
  const cleanCost = normalizeAdapterResponse(
    {
      answers: { stance: { type: 'choice', choice: 'A', probabilities: { A: 0.7, B: 0.3 } } },
      usage: { input_tokens: -500, output_tokens: 'NaN', cost: -1 }
    },
    normChoice,
    { provider: 'openai', protocol: 'openai_decisions', model: 'gpt-6-luna' }
  );
  assert.equal(cleanCost.usage.input_tokens, null);
  assert.equal(cleanCost.usage.output_tokens, null);
  assert.equal(cleanCost.metrics.costUsd, null);
  assert.equal(cleanCost.metrics.costSource, 'unknown');

  const zeroCost = normalizeAdapterResponse(
    {
      answers: { stance: { type: 'choice', choice: 'A', probabilities: { A: 0.7, B: 0.3 } } },
      usage: { input_tokens: 0, output_tokens: 0 }
    },
    normChoice,
    { provider: 'openai', protocol: 'openai_decisions', model: 'gpt-6-luna' }
  );
  assert.equal(zeroCost.usage.input_tokens, 0);
  assert.equal(zeroCost.usage.output_tokens, 0);
  assert.equal(zeroCost.metrics.costUsd, 0);
  assert.equal(zeroCost.metrics.costSource, 'catalog_estimate');
});

test('10-item review regression: typed blocks, __proto__ keys, duplicate array names, positional/expected score, NVIDIA /v1/decisions baseUrl & strict CLI', () => {
  // #1: Reject empty or content-less typed instruction blocks; accept valid typed blocks
  for (const badInst of [
    { type: '' },
    { type: 'text' },
    { type: 'text', text: '   ' },
    { type: 'image' },
    [{ type: '' }],
    [{ type: 'text', text: '' }],
    [{ type: 'text', text: 'Look' }, { type: 'image' }]
  ]) {
    assert.throws(
      () => validateAndNormalizePayload({ state: 'BTC', questions: { q: { type: 'noul', instructions: badInst } } }),
      /missing instructions/i
    );
  }
  const okTypedObj = validateAndNormalizePayload({
    state: 'BTC',
    questions: { q: { type: 'noul', instructions: { type: 'text', text: 'Valid prompt' } } }
  });
  assert.equal(okTypedObj.questions.q.instructions.text, 'Valid prompt');
  const okTypedArr = validateAndNormalizePayload({
    state: 'BTC',
    questions: { q: { type: 'noul', instructions: [{ type: 'image', uri: 'https://example.com/a.png' }] } }
  });
  assert.equal(okTypedArr.questions.q.instructions.length, 1);

  // #2: Preserve __proto__ as an own property in choice criteria and question IDs without mutating prototypes
  const protoChoicePayload = validateAndNormalizePayload({
    state: 'BTC',
    questions: [
      {
        name: '__proto__',
        type: 'choice',
        instructions: 'Pick',
        choices: ['__proto__', 'normal']
      }
    ]
  });
  assert.equal(Object.hasOwn(protoChoicePayload.questions, '__proto__'), true);
  assert.equal(Object.getPrototypeOf(protoChoicePayload.questions), Object.prototype);
  assert.equal(Object.hasOwn(protoChoicePayload.questions['__proto__'].criteria, '__proto__'), true);
  assert.equal(protoChoicePayload.questions['__proto__'].criteria['__proto__'], '__proto__');

  // #3: Reject duplicate question names in array-style questions
  assert.throws(
    () =>
      validateAndNormalizePayload({
        state: 'BTC',
        questions: [
          { name: 'dup', type: 'noul', instructions: 'First?' },
          { name: 'dup', type: 'noul', instructions: 'Second?' }
        ]
      }),
    /duplicate question name "dup"/i
  );

  // #4 & #5: Positional score arrays work; inconsistent score vs expected score and mixed arrays are rejected
  const normScore = validateAndNormalizePayload({
    state: 'BTC',
    questions: { risk: { type: 'score', instructions: 'Rate risk', criteria: ['Low', 'Med', 'High'] } }
  });
  const positionalNumScore = normalizeAdapterResponse(
    { answers: { risk: { type: 'score', score: 1.0, probabilities: [0.2, 0.6, 0.2] } } },
    normScore,
    { provider: 'magpie', protocol: 'decisions_map', model: '@cf/cloudflare/clef' }
  );
  assert.equal(positionalNumScore.answers.risk.score, 1.0);
  assert.equal(positionalNumScore.answers.risk.probabilities['1'], 0.6);

  const positionalObjScore = normalizeAdapterResponse(
    { answers: { risk: { type: 'score', score: 1.0, probabilities: [{ probability: 0.2 }, { probability: 0.6 }, { probability: 0.2 }] } } },
    normScore,
    { provider: 'openai', protocol: 'openai_decisions', model: 'gpt-6-luna' }
  );
  assert.equal(positionalObjScore.answers.risk.probabilities['2'], 0.2);

  assert.throws(
    () =>
      normalizeAdapterResponse(
        { answers: { risk: { type: 'score', score: 1.0, probabilities: [{ label: '0', probability: 0.2 }, { probability: 0.6 }, { label: '2', probability: 0.2 }] } } },
        normScore,
        { provider: 'openai', protocol: 'openai_decisions', model: 'gpt-6-luna' }
      ),
    err => err.code === 'DECISION_API_RESPONSE_INVALID'
  );

  assert.throws(
    () =>
      normalizeAdapterResponse(
        { answers: { risk: { type: 'score', score: 2.0, probabilities: { '0': 1.0, '1': 0, '2': 0 } } } },
        normScore,
        { provider: 'magpie', protocol: 'decisions_map', model: '@cf/cloudflare/clef' }
      ),
    err => err.code === 'DECISION_API_RESPONSE_INVALID'
  );

  // #6: NVIDIA /v1/decisions via DECISION_BASE_URL routes cleanly as openai_decisions without appending /systemone
  const nvDecisionsBase = resolveDecisionConfig({
    DECISION_PROVIDER: 'auto',
    DECISION_BASE_URL: 'https://integrate.api.nvidia.com/v1/decisions',
    DECISION_MODEL: 'nemotron-3.5-decision-8b',
    NVIDIA_API_KEY: 'offline-nv-key'
  });
  assert.equal(nvDecisionsBase.endpoint, 'https://integrate.api.nvidia.com/v1/decisions');
  assert.equal(nvDecisionsBase.protocol, 'openai_decisions');
  assert.equal(nvDecisionsBase.effectiveModel, 'nvidia/nemotron-3.5-decision-8b');
  assert.equal(buildAdapterRequest(normScore, nvDecisionsBase).body.model, 'nvidia/nemotron-3.5-decision-8b');

  // #10: Strict CLI parser rejects duplicates and typos while accepting valid flags
  assert.throws(() => parseCliArgs(['--model', 'a', '--model', 'b']), /Duplicate flag/i);
  assert.throws(() => parseCliArgs(['--instructions', 'a', '--question', 'b']), /Duplicate flag/i);
  assert.throws(() => parseCliArgs(['--modle', 'a']), /Unsupported flag/i);
  assert.throws(() => parseCliArgs(['--model', '--state', 'BTC']), /Missing value/i);
  assert.throws(() => parseCliArgs(['unknown-cmd']), /Unexpected argument/i);

  const okCli = parseCliArgs(['--model', 'gpt-6-luna', '--account-id', 'acc-1', '--mock', 'test']);
  assert.equal(okCli.command, 'test');
  assert.equal(okCli.values['--model'], 'gpt-6-luna');
  assert.equal(okCli.values['--account-id'], 'acc-1');
  assert.equal(okCli.flags.has('--mock'), true);
});
