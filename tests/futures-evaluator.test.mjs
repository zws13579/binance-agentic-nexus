import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFutures, buildDecisionPayload, runCli } from '../scripts/futures_evaluator.mjs';

const FIXED_NOW = 1_800_000_000_000;
const iso = ms => new Date(ms).toISOString();

function makeClosedCandles(count, intervalMs, basePrice = 100) {
  const anchor = FIXED_NOW - 2000;
  return Array.from({ length: count }, (_, idx) => {
    const closeTime = anchor - (count - 1 - idx) * intervalMs;
    const openTime = closeTime - intervalMs + 1;
    const open = basePrice + idx * 0.1;
    const close = open + 0.05;
    return { openTime, closeTime, open, high: close + 0.2, low: open - 0.2, close, volume: 100, quoteVolume: 10000 };
  });
}

function makeFrame(intervalMs) {
  const candles = makeClosedCandles(20, intervalMs);
  const last = candles.at(-1);
  return {
    status: 'OK',
    features: {
      signalCloseTime: last.closeTime,
      signalClose: last.close,
      boxTop: last.close + 2,
      boxBottom: last.close - 2,
      volumeRatio: 1.5,
      atr14: 1.2,
      ema20: { value: last.close - 0.3 },
      ema50: { value: last.close - 0.8 }
    },
    candles,
    currentCandleStatus: 'OK',
    currentCandle: {
      openTime: last.closeTime + 1,
      closeTime: last.closeTime + intervalMs,
      open: last.close,
      high: last.close + 0.5,
      low: last.close - 0.1,
      close: last.close + 0.3,
      volume: 12,
      quoteVolume: 1200
    }
  };
}

function makeValidInput(overrides = {}) {
  const observedAt = iso(FIXED_NOW - 1000);
  return {
    symbol: 'BTCUSDT',
    observedAt,
    currentPrice: 102.5,
    timeframes: {
      '4h': makeFrame(14_400_000),
      '1h': makeFrame(3_600_000),
      '15m': makeFrame(900_000)
    },
    agentAssessment: {
      symbol: 'BTCUSDT',
      direction: 'LONG',
      setupType: 'breakout_long',
      rationale: 'Closed 15m/1h structure above EMA20/EMA50 with volume expansion.',
      counterEvidence: ['Approaching higher-timeframe resistance'],
      invalidations: ['15m close back below 100.5'],
      source: 'unit-test-agent',
      evaluatedAt: iso(FIXED_NOW - 500),
      expiresAt: iso(FIXED_NOW + 600_000)
    },
    tradePlan: {
      entryPrice: 102.5,
      stopLoss: 100.5,
      takeProfit: 106.5,
      quantity: 1,
      leverage: 5
    },
    riskLimits: {
      maxLossUsd: 10,
      maxNotionalUsd: 500,
      maxLeverage: 10,
      maxSlippageBps: 15,
      source: 'unit-test-limits'
    },
    executionChecks: {
      accountModeKnown: true,
      flat: true,
      noPendingEntry: true,
      filtersPassed: true,
      availableMarginUsd: 100,
      slippageBps: 5,
      observedAt
    },
    executionCosts: {
      entryUsd: 0.05,
      stopExitUsd: 0.05,
      targetExitUsd: 0.05,
      fundingUsd: 0.01,
      quantity: 1,
      source: 'unit-test-costs',
      observedAt
    },
    ...overrides
  };
}

test('futures evaluator scrubs private/agent fields and caps model snapshot to 8 closed candles', async () => {
  const input = makeValidInput({ decisionInstructions: 'Check funding crowding' });
  let capturedReq = null;
  const out = await evaluateFutures(input, {
    provider: 'decision',
    model: 'models/gemini-decision-2',
    now: () => FIXED_NOW,
    runtimeConfig: { enabled: true, endpoint: 'http://127.0.0.1:3425/v1/decisions', model: 'models/gemini-decision-2' },
    evaluateImpl: async req => {
      capturedReq = req;
      return {
        model: 'models/gemini-decision-2',
        provider: 'magpie',
        answers: {
          direction: {
            type: 'choice',
            choice: 'LONG',
            confidence: 0.82,
            probabilities: { LONG: 0.82, SHORT: 0.04, WAIT: 0.10, NO_TRADE: 0.04 }
          }
        },
        metrics: { isMock: false }
      };
    }
  });

  assert.equal(out.success, true);
  assert.equal(out.providerUsed, 'agent+decision');
  assert.equal(out.decisionStatus, 'evaluated');
  assert.equal(out.decisionAssessment.direction, 'LONG');
  assert.equal(out.readyForHumanApproval, true);
  assert.equal(capturedReq.state.agentAssessment, undefined);
  assert.equal(capturedReq.state.tradePlan, undefined);
  assert.equal(capturedReq.state.riskLimits, undefined);
  assert.equal(capturedReq.state.timeframes['15m'].closedCandleCount, 20);
  assert.equal(capturedReq.state.timeframes['15m'].candles.length, 8);
  assert.equal(capturedReq.state.timeframes['15m'].candleWindow, 'last_8_closed');
  assert.match(capturedReq.questions.direction.instructions, /Check funding crowding/);
});

test('futures evaluator handles WAIT/NO_TRADE, directional conflict, timeout fallback, and strict HTTP failure', async () => {
  // WAIT requires setupType=null and succeeds in agent-only mode
  const waitOut = await evaluateFutures(
    makeValidInput({
      agentAssessment: {
        symbol: 'BTCUSDT',
        direction: 'WAIT',
        setupType: null,
        rationale: 'Mixed signals across timeframes.',
        counterEvidence: ['Low volume'],
        invalidations: ['Breakout above boxTop'],
        source: 'unit-test-agent',
        evaluatedAt: iso(FIXED_NOW - 500),
        expiresAt: iso(FIXED_NOW + 600_000)
      }
    }),
    { provider: 'agent', now: () => FIXED_NOW }
  );
  assert.equal(waitOut.success, true);
  assert.equal(waitOut.direction, 'WAIT');
  assert.equal(waitOut.readyForHumanApproval, false);

  // Conflict forces WAIT and blocks readyForHumanApproval
  const conflictOut = await evaluateFutures(makeValidInput(), {
    provider: 'decision',
    now: () => FIXED_NOW,
    runtimeConfig: { enabled: true, endpoint: 'http://127.0.0.1:3425/v1/decisions' },
    evaluateImpl: async () => ({
      model: '@cf/cloudflare/clef',
      provider: 'magpie',
      answers: {
        direction: {
          type: 'choice',
          choice: 'WAIT',
          confidence: 0.70,
          probabilities: { LONG: 0.15, SHORT: 0.05, WAIT: 0.70, NO_TRADE: 0.10 }
        }
      },
      metrics: { isMock: false }
    })
  });
  assert.equal(conflictOut.success, true);
  assert.equal(conflictOut.status, 'assessment_conflict');
  assert.equal(conflictOut.direction, 'WAIT');
  assert.equal(conflictOut.readyForHumanApproval, false);
  assert.ok(conflictOut.missingData.includes('resolve_agent_decision_direction_conflict'));

  // auto falls back on DECISION_API_TIMEOUT
  const timeoutFallback = await evaluateFutures(makeValidInput(), {
    provider: 'auto',
    now: () => FIXED_NOW,
    runtimeConfig: { enabled: true, endpoint: 'https://example.com/v1/decisions', apiKey: 'k' },
    evaluateImpl: async () => {
      const err = new Error('timeout');
      err.code = 'DECISION_API_TIMEOUT';
      throw err;
    }
  });
  assert.equal(timeoutFallback.success, true);
  assert.equal(timeoutFallback.status, 'agent_fallback_network_error');
  assert.equal(timeoutFallback.decisionStatus, 'network_failure_agent_fallback');

  // auto does NOT fall back on DECISION_API_HTTP_ERROR
  const httpFail = await evaluateFutures(makeValidInput(), {
    provider: 'auto',
    now: () => FIXED_NOW,
    runtimeConfig: { enabled: true, endpoint: 'https://example.com/v1/decisions', apiKey: 'k' },
    evaluateImpl: async () => {
      const err = new Error('bad request');
      err.code = 'DECISION_API_HTTP_ERROR';
      throw err;
    }
  });
  assert.equal(httpFail.success, false);
  assert.equal(httpFail.status, 'decision_evaluation_failed');
});

test('futures evaluator rejects mock results, invalid probability sums, and unknown providers', async () => {
  const badProvider = await evaluateFutures(makeValidInput(), { provider: 'jev', now: () => FIXED_NOW });
  assert.equal(badProvider.success, false);
  assert.equal(badProvider.status, 'invalid_provider');

  const mockBlocked = await evaluateFutures(makeValidInput(), {
    provider: 'decision',
    now: () => FIXED_NOW,
    runtimeConfig: { enabled: true, endpoint: 'http://127.0.0.1:3425/v1/decisions' },
    evaluateImpl: async () => ({
      model: 'mock',
      answers: {
        direction: { type: 'choice', choice: 'LONG', confidence: 0.5, probabilities: { LONG: 1, SHORT: 0, WAIT: 0, NO_TRADE: 0 } }
      },
      metrics: { isMock: true }
    })
  });
  assert.equal(mockBlocked.success, false);
  assert.equal(mockBlocked.status, 'mock_or_invalid_decision_result');

  const badSum = await evaluateFutures(makeValidInput(), {
    provider: 'decision',
    now: () => FIXED_NOW,
    runtimeConfig: { enabled: true, endpoint: 'http://127.0.0.1:3425/v1/decisions' },
    evaluateImpl: async () => ({
      model: 'models/gemini-decision-2',
      answers: {
        direction: { type: 'choice', choice: 'LONG', confidence: 0.5, probabilities: { LONG: 0.5, SHORT: 0.1, WAIT: 0.1, NO_TRADE: 0.1 } }
      },
      metrics: { isMock: false }
    })
  });
  assert.equal(badSum.success, false);
  assert.equal(badSum.status, 'invalid_decision_result');
});

test('futures evaluator CLI --help and --describe-input reflect decision contract', async () => {
  let out = '';
  const codeHelp = await runCli(['--help'], {
    stdout: { write: s => { out += s; } },
    stderr: { write: () => {} }
  });
  assert.equal(codeHelp, 0);
  assert.match(out, /--provider auto\|agent\|decision/);
  assert.match(out, /--model MODEL/);

  let desc = '';
  const codeDesc = await runCli(['--describe-input'], {
    stdout: { write: s => { desc += s; } },
    stderr: { write: () => {} }
  });
  assert.equal(codeDesc, 0);
  const parsed = JSON.parse(desc);
  assert.ok(parsed.decisionInstructions);
  assert.equal(parsed.jevInstructions, undefined);
});

test('futures evaluator scrubs credential key variants from evidence and nested objects before model call', async () => {
  const input = makeValidInput({
    orderbook: {
      bestBid: 102.4,
      bestAsk: 102.6,
      api_key: 'offline-leak-1',
      accessToken: 'offline-leak-2',
      'x-goog-api-key': 'offline-leak-3'
    },
    evidence: [
      {
        source: 'exchange-feed',
        BINANCE_SECRET_KEY: 'offline-leak-4',
        refresh_token: 'offline-leak-5',
        private_key: 'offline-leak-6',
        password: 'offline-leak-7',
        cookie: 'offline-leak-8',
        mnemonic: 'offline-leak-9',
        seedPhrase: 'offline-leak-10',
        seed_phrase: 'offline-leak-11',
        walletMnemonic: 'offline-leak-12',
        recoveryPhrase: 'offline-leak-13',
        passphrase: 'offline-leak-14',
        walletSeed: 'offline-leak-15',
        privKey: 'offline-leak-16',
        keystore: 'offline-leak-17',
        xprv: 'offline-leak-18',
        'seed phrase': 'offline-leak-21',
        'recovery phrase': 'offline-leak-22',
        'backup phrase': 'offline-leak-23',
        'wallet mnemonic': 'offline-leak-24',
        'wallet seed': 'offline-leak-25',
        'private key': 'offline-leak-26',
        'api key': 'offline-leak-27',
        'access token': 'offline-leak-28',
        'seed.phrase': 'offline-leak-29',
        tokenPrice: 102.5,
        nestedWallet: {
          mnemonic: 'offline-leak-19',
          seedPhrase: 'offline-leak-20',
          'seed phrase': 'offline-leak-30',
          'recovery phrase': 'offline-leak-31',
          seedRound: 'legit-seed-round-note'
        },
        note: 'Legitimate market observation'
      }
    ]
  });

  const payload = buildDecisionPayload(input, { observedAt: iso(FIXED_NOW - 1000), facts: input });
  assert.equal(payload.state.evidence[0].nestedWallet.seedRound, 'legit-seed-round-note');
  assert.equal(payload.state.evidence[0].tokenPrice, 102.5);
  assert.doesNotMatch(JSON.stringify(payload.state), /offline-leak-/);

  let capturedState = null;
  const out = await evaluateFutures(input, {
    provider: 'decision',
    now: () => FIXED_NOW,
    runtimeConfig: { enabled: true, endpoint: 'http://127.0.0.1:3425/v1/decisions', model: 'models/gemini-decision-2' },
    evaluateImpl: async req => {
      capturedState = req.state;
      return {
        model: 'models/gemini-decision-2',
        provider: 'magpie',
        answers: {
          direction: {
            type: 'choice',
            choice: 'LONG',
            confidence: 0.85,
            probabilities: { LONG: 0.85, SHORT: 0.05, WAIT: 0.05, NO_TRADE: 0.05 }
          }
        },
        metrics: { isMock: false }
      };
    }
  });

  assert.equal(out.success, true);
  assert.equal(capturedState.orderbook.bestBid, 102.4);
  assert.equal(capturedState.orderbook.bestAsk, 102.6);
  assert.equal(capturedState.orderbook.api_key, undefined);
  assert.equal(capturedState.orderbook.accessToken, undefined);
  assert.equal(capturedState.orderbook['x-goog-api-key'], undefined);
  assert.equal(capturedState.evidence[0].source, 'exchange-feed');
  assert.equal(capturedState.evidence[0].note, 'Legitimate market observation');
  assert.equal(capturedState.evidence[0].tokenPrice, 102.5);
  assert.equal(capturedState.evidence[0].nestedWallet.seedRound, 'legit-seed-round-note');
  for (const key of [
    'BINANCE_SECRET_KEY',
    'refresh_token',
    'private_key',
    'password',
    'cookie',
    'mnemonic',
    'seedPhrase',
    'seed_phrase',
    'walletMnemonic',
    'recoveryPhrase',
    'passphrase',
    'walletSeed',
    'privKey',
    'keystore',
    'xprv',
    'seed phrase',
    'recovery phrase',
    'backup phrase',
    'wallet mnemonic',
    'wallet seed',
    'private key',
    'api key',
    'access token',
    'seed.phrase'
  ]) {
    assert.equal(capturedState.evidence[0][key], undefined);
    assert.equal(payload.state.evidence[0][key], undefined);
  }
  assert.equal(capturedState.evidence[0].nestedWallet.mnemonic, undefined);
  assert.equal(capturedState.evidence[0].nestedWallet.seedPhrase, undefined);
  assert.equal(capturedState.evidence[0].nestedWallet['seed phrase'], undefined);
  assert.equal(capturedState.evidence[0].nestedWallet['recovery phrase'], undefined);
  assert.doesNotMatch(JSON.stringify(capturedState), /offline-leak-/);
});

test('futures evaluator scrubs bare seed, recovery material aliases, and snake/spaced control keys', async () => {
  const input = makeValidInput({
    evidence: [
      {
        source: 'wallet-audit-report',
        seed: 'offline-seed-1',
        recoverySeed: 'offline-seed-2',
        seed_words: 'offline-seed-3',
        'seed words': 'offline-seed-4',
        recovery_words: 'offline-seed-5',
        backup_codes: 'offline-seed-6',
        seedHex: 'offline-seed-7',
        rootKey: 'offline-seed-8',
        agent_assessment: { direction: 'SHORT' },
        risk_limits: { maxLossUsd: 999 },
        trade_plan: { entryPrice: 1 },
        allowed_actions: ['OPEN_LONG'],
        execution_checks: { flat: true },
        setup_type: 'breakout',
        trading_permissions: { canTrade: true },
        nested: {
          seed: 'offline-seed-9',
          recovery_seed: 'offline-seed-10',
          trade_plan: { stopLoss: 1 }
        },
        seedRound: 'Series A',
        tokenPrice: 102.5,
        observation: 'Orderflow remains balanced'
      }
    ]
  });

  const payload = buildDecisionPayload(input, { observedAt: iso(FIXED_NOW - 1000), facts: input });
  const ev = payload.state.evidence[0];
  assert.equal(ev.source, 'wallet-audit-report');
  assert.equal(ev.seedRound, 'Series A');
  assert.equal(ev.tokenPrice, 102.5);
  assert.equal(ev.observation, 'Orderflow remains balanced');
  for (const key of [
    'seed',
    'recoverySeed',
    'seed_words',
    'seed words',
    'recovery_words',
    'backup_codes',
    'seedHex',
    'rootKey',
    'agent_assessment',
    'risk_limits',
    'trade_plan',
    'allowed_actions',
    'execution_checks',
    'setup_type',
    'trading_permissions'
  ]) {
    assert.equal(ev[key], undefined, `expected evidence.${key} to be scrubbed`);
  }
  assert.equal(ev.nested.seed, undefined);
  assert.equal(ev.nested.recovery_seed, undefined);
  assert.equal(ev.nested.trade_plan, undefined);
  assert.doesNotMatch(JSON.stringify(payload.state), /offline-seed-/);
});

test('futures evaluator scrubs WIF/extended private keys and flat agent/permission keys while keeping wifPrice', () => {
  const input = makeValidInput({
    evidence: [
      {
        source: 'wallet-export',
        wif: 'offline-priv-1',
        private_wif: 'offline-priv-2',
        wallet_wif: 'offline-priv-3',
        wif_key: 'offline-priv-4',
        yprv: 'offline-priv-5',
        zprv: 'offline-priv-6',
        tprv: 'offline-priv-7',
        uprv: 'offline-priv-8',
        vprv: 'offline-priv-9',
        wallet_zprv: 'offline-priv-10',
        agent_action: 'OPEN_LONG',
        agent_probability: 0.91,
        decision_direction: 'LONG',
        canTrade: true,
        execution_authorized: true,
        human_approved: true,
        should_trade: true,
        nested: {
          private_wif: 'offline-priv-11',
          can_trade: true,
          execution_authorized: true
        },
        wifPrice: 2.34,
        seedRound: 'Series A',
        tokenPrice: 102.5
      }
    ]
  });

  const payload = buildDecisionPayload(input, { observedAt: iso(FIXED_NOW - 1000), facts: input });
  const ev = payload.state.evidence[0];
  assert.equal(ev.source, 'wallet-export');
  assert.equal(ev.wifPrice, 2.34);
  assert.equal(ev.seedRound, 'Series A');
  assert.equal(ev.tokenPrice, 102.5);
  for (const key of [
    'wif',
    'private_wif',
    'wallet_wif',
    'wif_key',
    'yprv',
    'zprv',
    'tprv',
    'uprv',
    'vprv',
    'wallet_zprv',
    'agent_action',
    'agent_probability',
    'decision_direction',
    'canTrade',
    'execution_authorized',
    'human_approved',
    'should_trade'
  ]) {
    assert.equal(ev[key], undefined, `expected evidence.${key} to be scrubbed`);
  }
  assert.equal(ev.nested.private_wif, undefined);
  assert.equal(ev.nested.can_trade, undefined);
  assert.equal(ev.nested.execution_authorized, undefined);
  assert.doesNotMatch(JSON.stringify(payload.state), /offline-priv-/);
});

test('futures evaluator handles cyclic evidence, prototype keys, session/jwt creds, baseUrl config, and provider=mock', async () => {
  const sharedSlice = { venue: 'binance', spreadBps: 1.5 };
  const cyclic = { source: 'cyclic-feed', legA: sharedSlice, legB: sharedSlice, session_id: 'offline-sess-1', jwt: 'offline-jwt-1', oauth_token: 'offline-oauth-1', auth_header: 'offline-ah-1', encryption_key: 'offline-enc-1', wallet_key: 'offline-wk-1' };
  cyclic.self = cyclic;
  Object.defineProperty(cyclic, '__proto__', { value: { polluted: true }, enumerable: true, configurable: true });

  const payload = buildDecisionPayload(
    makeValidInput({ evidence: [cyclic] }),
    { observedAt: iso(FIXED_NOW - 1000), facts: makeValidInput({ evidence: [cyclic] }) }
  );
  assert.equal(payload.state.evidence[0].source, 'cyclic-feed');
  assert.deepEqual(payload.state.evidence[0].legA, { venue: 'binance', spreadBps: 1.5 });
  assert.deepEqual(payload.state.evidence[0].legB, { venue: 'binance', spreadBps: 1.5 });
  assert.equal(payload.state.evidence[0].self, '[Circular]');
  assert.equal(Object.hasOwn(payload.state.evidence[0], '__proto__'), false);
  assert.doesNotMatch(JSON.stringify(payload.state), /offline-(?:sess|jwt|oauth|ah|enc|wk)-1/);

  // runtimeConfig.baseUrl enables evaluation even without explicit enabled/endpoint, and provider='mock' is blocked
  const baseUrlMockBlocked = await evaluateFutures(makeValidInput(), {
    provider: 'decision',
    now: () => FIXED_NOW,
    runtimeConfig: { baseUrl: 'http://127.0.0.1:3425', model: '@cf/cloudflare/clef' },
    evaluateImpl: async () => ({
      model: 'custom-test-model',
      provider: 'mock',
      answers: { direction: { type: 'choice', choice: 'LONG', confidence: 0.7, probabilities: { LONG: 0.7, SHORT: 0.1, WAIT: 0.1, NO_TRADE: 0.1 } } }
    })
  });
  assert.equal(baseUrlMockBlocked.success, false);
  assert.equal(baseUrlMockBlocked.status, 'mock_or_invalid_decision_result');
});
