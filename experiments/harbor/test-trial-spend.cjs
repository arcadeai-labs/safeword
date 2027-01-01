const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { test } = require('node:test');
const pricing = require('./provider-rates.json');
const { priceUsage, readJson, saveJson, settleClaude, trialSpend } = require('./trial-spend.cjs');

const model = 'claude-opus-5-5';

test('Claude settles cumulative usage, including the cache write TTL', () => {
  assert.equal(
    settleClaude(pricing, model, {
      inputTokens: 28,
      outputTokens: 8958,
      cacheReadInputTokens: 606647,
      cacheCreationInputTokens: 45977,
      cacheCreationEphemeral1hInputTokens: 45977,
    }),
    0.6684174,
  );
  assert.equal(
    priceUsage(pricing, 'codex', 'gpt-6.2-sol', {
      inputTokens: 1000,
      cachedInputTokens: 400,
      outputTokens: 100,
    }),
    0.00224,
  );
});

test('Claude uses the default five-minute price for unclassified cache writes', () => {
  const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1000000 };
  assert.equal(priceUsage(pricing, 'claude', model, usage), 5);
  assert.equal(
    settleClaude(pricing, model, {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 1000000,
    }),
    5,
  );
  assert.equal(
    priceUsage(pricing, 'claude', model, {
      ...usage,
      cache_creation: { ephemeral_5m_input_tokens: 750000, ephemeral_1h_input_tokens: 250000 },
    }),
    5.75,
  );
});

test('the combined cap includes each review attempt and survives an author resume', t => {
  const logs = mkdtempSync(join(tmpdir(), 'harbor-spend-'));
  t.after(() => rmSync(logs, { recursive: true, force: true }));
  const comparison = join(logs, 'comparison.json');
  const author = join(logs, 'author-spend.json');
  const budgetStop = join(logs, 'budget-stop.json');
  saveJson(comparison, { pricing, models: { author: model } });
  saveJson(author, { cost_usd: 0.6, messages: { previous: 0.5 }, settled_delta_usd: 0.1 });
  const reviews = [
    { id: 'review', thread: 'thread', cost_usd: 0.07 },
    { id: 'review', thread: 'thread', cost_usd: 0.13 },
    { id: 'retry', cost_usd: 0.1 },
  ];
  writeFileSync(
    join(logs, 'review-usage.jsonl'),
    reviews.map(event => JSON.stringify(event)).join('\n'),
  );
  assert.equal(trialSpend(logs), 0.83);

  const script = join(logs, 'resume.cjs');
  writeFileSync(
    script,
    `
    const trace = (id, output) => console.log(JSON.stringify({
      type: 'assistant',
      message: { id, model: '${model}', usage: { input_tokens: 0, output_tokens: output } },
    }));
    trace('previous', 25000);
    trace('new', 5000);
    console.log(JSON.stringify({
      type: 'result',
      is_error: false,
      modelUsage: { '${model}': { inputTokens: 0, outputTokens: 40000 } },
    }));
    setInterval(() => {}, 1000);
  `,
  );
  const result = spawnSync(
    process.execPath,
    [
      join(__dirname, 'supervise-claude.mjs'),
      'node ' + JSON.stringify(script),
      '30',
      comparison,
      '1.00',
    ],
    { encoding: 'utf8', timeout: 8000 },
  );
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.equal(readJson(budgetStop).reason, 'combined_cap');
  assert.ok(Math.abs(trialSpend(logs) - 1.03) < 1e-12);
});

test('Claude intake uses its selected host model for messages and terminal usage', t => {
  const logs = mkdtempSync(join(tmpdir(), 'harbor-intake-model-'));
  t.after(() => rmSync(logs, { recursive: true, force: true }));
  const comparison = join(logs, 'comparison.json');
  const otherPricedModel = 'claude-haiku-5-5';
  saveJson(comparison, { pricing, models: { author: otherPricedModel, claude: model } });
  const script = join(logs, 'trace.jsonl');
  const run = actual => {
    const events = [
      {
        type: 'assistant',
        message: { id: 'msg', model: actual, usage: { input_tokens: 0, output_tokens: 10 } },
      },
      {
        type: 'result',
        is_error: false,
        modelUsage: { [actual]: { inputTokens: 0, outputTokens: 10 } },
      },
    ];
    writeFileSync(script, events.map(event => JSON.stringify(event)).join('\n') + '\n');
    const result = spawnSync(
      process.execPath,
      [
        join(__dirname, 'supervise-claude.mjs'),
        'cat ' + JSON.stringify(script) + (actual === model ? '' : ' && sleep 5'),
        '5',
        comparison,
        '2',
        model,
      ],
      { encoding: 'utf8', timeout: 8000 },
    );
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    return readJson(join(logs, 'budget-stop.json'), null);
  };
  assert.equal(run(model), null);
  assert.ok(trialSpend(logs) > 0);
  assert.equal(run(otherPricedModel).reason, 'author_model_mismatch');
});

test('Codex reviewer prices each request across the long-context threshold once', t => {
  const dir = mkdtempSync(join(tmpdir(), 'harbor-review-meter-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wrapper = join(dir, 'codex');
  const executable = join(dir, 'fake-cli.cjs');
  const usageFile = join(dir, 'review-usage.jsonl');
  const comparisonFile = join(dir, 'comparison.json');
  const model = 'gpt-6.2-sol';
  copyFileSync(join(__dirname, 'review-meter.cjs'), wrapper);
  saveJson(comparisonFile, { pricing });
  saveJson(wrapper + '.json', {
    provider: 'codex',
    executable,
    comparisonFile,
    usageFile,
    defaultModel: model,
    spendModule: join(__dirname, 'trial-spend.cjs'),
  });
  const update = (threadId, totalInput, lastInput) => ({
    method: 'thread/tokenUsage/updated',
    params: {
      threadId,
      tokenUsage: {
        total: { inputTokens: totalInput, outputTokens: 0 },
        last: { inputTokens: lastInput, outputTokens: 0 },
      },
    },
  });
  const events = [
    { result: { thread: { id: 'a' }, model } },
    update('a', 150000, 150000),
    update('a', 300000, 150000),
    update('a', 300000, 150000),
    { result: { thread: { id: 'b' }, model } },
    update('b', 400000, 100000),
  ];
  writeFileSync(
    executable,
    '#!/usr/bin/env node\nconsole.log(' +
      JSON.stringify(events.map(e => JSON.stringify(e)).join('\n')) +
      ');\n',
    { mode: 0o755 },
  );
  const child = spawnSync(process.execPath, [wrapper, 'app-server', '--stdio'], {
    encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.stderr);
  const ledger = readFileSync(usageFile, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line));
  assert.deepEqual(
    ledger.filter(row => row.thread === 'a').map(row => row.cost_usd),
    [0.3, 0.6],
  );
  assert.equal(ledger.at(-1).unpriced, true);
  assert.ok(ledger.every(row => Number.isSafeInteger(row.observed_at_epoch_ms)));
});

test('Codex author uses reconciled request usage and preserves unpriceable evidence', t => {
  const logs = mkdtempSync(join(tmpdir(), 'harbor-codex-author-'));
  t.after(() => rmSync(logs, { recursive: true, force: true }));
  const { mkdirSync } = require('node:fs');
  mkdirSync(join(logs, 'sessions'));
  const authorModel = 'gpt-6.2-sol';
  const snapshot = join(logs, 'comparison.json');
  saveJson(snapshot, { pricing, models: { codex: authorModel } });
  copyFileSync(join(__dirname, 'intake/supervise-codex.mjs'), join(logs, 'meter.mjs'));
  copyFileSync(join(__dirname, 'trial-spend.cjs'), join(logs, 'trial-spend.cjs'));
  const usage = (input_tokens, cached_input_tokens) => ({
    input_tokens,
    cached_input_tokens,
    output_tokens: 0,
    total_tokens: input_tokens,
  });
  const sample = (total, last) =>
    JSON.stringify({
      payload: {
        info: { total_token_usage: total, last_token_usage: last },
      },
    });
  const run = last => {
    writeFileSync(
      join(logs, 'sessions', 'one.jsonl'),
      [sample(usage(100, 0), usage(100, 0)), sample(usage(110, 90), last)].join('\n'),
    );
    const result = spawnSync(process.execPath, [
      join(logs, 'meter.mjs'),
      'true',
      snapshot,
      '3',
      logs,
    ]);
    assert.equal(result.status, 0);
  };
  run(usage(10, 9));
  const timeline = readJson(join(logs, 'author-usage-timeline.json'));
  assert.equal(timeline.length, 2);
  assert.equal(timeline[1].source, 'last_token_usage');
  assert.equal(
    timeline[1].cost_usd,
    priceUsage(pricing, 'codex', authorModel, usage(100, 0)) +
      priceUsage(pricing, 'codex', authorModel, usage(10, 9)),
  );
  run(usage(2, 1));
  assert.equal(readJson(join(logs, 'budget-stop.json')).reason, 'author_usage_unpriced');
  assert.deepEqual(readJson(join(logs, 'author-usage-error.json')).last, usage(2, 1));
});

test('Codex retrospective usage from both interrupted trials is billed once outside the author sessions', t => {
  const dir = mkdtempSync(join(tmpdir(), 'harbor-retro-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wrapper = join(dir, 'codex');
  const executable = join(dir, 'native.cjs');
  const usageFile = join(dir, 'review-usage.jsonl');
  const comparisonFile = join(dir, 'comparison.json');
  const rates = structuredClone(pricing);
  delete rates.models['gpt-6-luna'];
  saveJson(comparisonFile, { pricing: rates });
  copyFileSync(join(__dirname, 'review-meter.cjs'), wrapper);
  saveJson(wrapper + '.json', {
    provider: 'codex',
    executable,
    usageFile,
    comparisonFile,
    defaultModel: 'gpt-6.2-sol',
    retroRate: pricing.models['gpt-6-luna'],
    spendModule: join(__dirname, 'trial-spend.cjs'),
    budgetUsd: 3,
  });
  writeFileSync(
    executable,
    `#!/usr/bin/env node
const retro=process.env.SAFEWORD_RETRO_CHILD === '1';
if (process.argv.includes('--ephemeral') !== retro) process.exit(3);
console.log(JSON.stringify({type:'turn.completed',usage:JSON.parse(process.env.SAMPLE)}));
`,
    { mode: 0o755 },
  );
  const run = (input_tokens, output_tokens, retro) =>
    spawnSync(process.execPath, [wrapper, 'exec', '--json', '-m', 'gpt-6-luna'], {
      env: {
        ...process.env,
        SAFEWORD_RETRO_CHILD: retro ? '1' : '',
        SAMPLE: JSON.stringify({ input_tokens, output_tokens, cached_input_tokens: 0 }),
      },
    });
  assert.equal(run(40757, 301, true).status, 0);
  assert.equal(run(38653, 15, true).status, 0);
  const receipts = () => readFileSync(usageFile, 'utf8').trim().split('\n').map(JSON.parse);
  const entries = receipts();
  assert.deepEqual(
    entries.filter(r => r.started).map(r => r.role),
    ['retrospective', 'retrospective'],
  );
  const settled = entries.filter(r => !r.started);
  assert.deepEqual(
    settled.map(r => r.role),
    ['retrospective', 'retrospective'],
  );
  assert.deepEqual(
    settled.map(r => Number(r.cost_usd.toFixed(7))),
    [0.0042262, 0.0038728],
  );
  assert.equal(Number(trialSpend(dir).toFixed(7)), 0.008099);
  assert.equal(run(40757, 301, false).status, 0);
  assert.equal(receipts().at(-1).unpriced, true);
});

test('Grok prices uncached input and cache reads, including the long-context tier', t => {
  const grokModel = 'grok-4.6';
  assert.equal(
    priceUsage(pricing, 'grok', grokModel, {
      input_tokens: 1000,
      output_tokens: 100,
      cache_read_input_tokens: 400,
    }),
    (1000 * 2 + 400 * 0.5 + 100 * 6) / 1_000_000,
  );
  assert.equal(
    priceUsage(pricing, 'grok', grokModel, {
      input_tokens: 200_000,
      output_tokens: 10,
      cache_read_input_tokens: 1,
    }),
    (200_000 * 2 * 2 + 1 * 0.5 * 2 + 10 * 6 * 2) / 1_000_000,
  );

  const logs = mkdtempSync(join(tmpdir(), 'harbor-grok-author-'));
  t.after(() => rmSync(logs, { recursive: true, force: true }));
  const comparison = join(logs, 'comparison.json');
  saveJson(comparison, { pricing, models: { grok: grokModel } });
  const trace = join(logs, 'trace.jsonl');
  const supervisor = join(__dirname, 'supervise-grok.mjs');
  writeFileSync(
    trace,
    [
      {
        type: 'system',
        subtype: 'init',
        session_id: 's1',
        model: grokModel,
      },
      {
        type: 'assistant',
        message: {
          id: 'msg_0',
          model: grokModel,
          usage: {
            input_tokens: 100_000,
            output_tokens: 10_000,
            cache_read_input_tokens: 0,
          },
        },
      },
      {
        type: 'result',
        subtype: 'success',
        is_error: false,
        session_id: 's1',
        result: 'Turn 1',
        usage: {
          input_tokens: 100_000,
          output_tokens: 10_000,
          cache_read_input_tokens: 0,
        },
      },
    ]
      .map(event => JSON.stringify(event))
      .join('\n') + '\n',
  );
  // Each Grok run restarts message IDs at msg_0 and reports only its own usage.
  for (const expected of [0.26, 0.52]) {
    const turn = spawnSync(
      process.execPath,
      [supervisor, 'cat ' + JSON.stringify(trace), '5', comparison, '3', grokModel],
      { encoding: 'utf8', timeout: 8000 },
    );
    assert.equal(turn.status, 0, turn.stderr);
    assert.ok(Math.abs(trialSpend(logs) - expected) < 1e-12, `spent ${trialSpend(logs)}`);
  }
});

test('Grok charges unseen long-context usage at the higher tier and keeps smaller remainders exact', t => {
  const grokModel = 'grok-4.6';
  const supervisor = join(__dirname, 'supervise-grok.mjs');
  // Subagents and contentless replies reach the run total without an assistant event.
  for (const [total, expected] of [
    [300_000, 0.2 + (200_000 * 2) / 1_000_000],
    [300_001, 0.2 + (200_001 * 2 * 2) / 1_000_000],
  ]) {
    const logs = mkdtempSync(join(tmpdir(), 'harbor-grok-unseen-'));
    t.after(() => rmSync(logs, { recursive: true, force: true }));
    const comparison = join(logs, 'comparison.json');
    saveJson(comparison, { pricing, models: { grok: grokModel } });
    const trace = join(logs, 'trace.jsonl');
    const seen = { input_tokens: 100_000, output_tokens: 0, cache_read_input_tokens: 0 };
    writeFileSync(
      trace,
      [
        { type: 'assistant', message: { id: 'msg_0', model: grokModel, usage: seen } },
        { type: 'result', subtype: 'success', usage: { ...seen, input_tokens: total } },
      ]
        .map(event => JSON.stringify(event))
        .join('\n') + '\n',
    );
    const turn = spawnSync(
      process.execPath,
      [supervisor, 'cat ' + JSON.stringify(trace), '5', comparison, '3', grokModel],
      { encoding: 'utf8', timeout: 8000 },
    );
    assert.equal(turn.status, 0, turn.stderr);
    assert.ok(Math.abs(trialSpend(logs) - expected) < 1e-12, `spent ${trialSpend(logs)}`);
  }
});

test('Antigravity prices uncached input and cache_read_tokens and reconciles cumulative sessions across resumes', t => {
  const agyModel = 'gemini-4-carbon-medium';
  assert.equal(
    priceUsage(pricing, 'antigravity', agyModel, {
      input_tokens: 2419,
      output_tokens: 19,
      thinking_tokens: 17,
      cache_read_tokens: 14813,
      total_tokens: 2438,
    }),
    (2419 * 4 + 14813 * 0.2 + 19 * 20) / 1_000_000,
  );

  const logs = mkdtempSync(join(tmpdir(), 'harbor-agy-author-'));
  t.after(() => rmSync(logs, { recursive: true, force: true }));
  const comparison = join(logs, 'comparison.json');
  saveJson(comparison, { pricing, models: { antigravity: agyModel } });
  const trace = join(logs, 'trace.jsonl');
  const supervisor = join(__dirname, 'supervise-antigravity.mjs');

  const runTurn = (events, cap = '3') => {
    writeFileSync(trace, events.map(e => JSON.stringify(e)).join('\n') + '\n');
    return spawnSync(
      process.execPath,
      [supervisor, 'cat ' + JSON.stringify(trace), '5', comparison, cap, agyModel],
      { encoding: 'utf8', timeout: 8000 },
    );
  };

  // Turn 1: 100k uncached input ($0.40) + 10k output ($0.20) = $0.60
  const turn1 = runTurn([
    { event: 'init', conversation_id: 'c1', init: { model: agyModel, cwd: '/app' } },
    {
      event: 'step_update',
      step_update: {
        conversation_id: 'c1',
        step_index: 1,
        state: 'DONE',
        step_type: 'agent_response',
        usage: { input_tokens: 100_000, output_tokens: 10_000, cache_read_tokens: 0 },
      },
    },
    {
      event: 'result',
      result: {
        conversation_id: 'c1',
        status: 'SUCCESS',
        response: 'Turn 1',
        num_turns: 1,
        usage: { input_tokens: 100_000, output_tokens: 10_000, cache_read_tokens: 0 },
      },
    },
  ]);
  assert.equal(turn1.status, 0, turn1.stderr);
  assert.ok(Math.abs(trialSpend(logs) - 0.6) < 1e-12);

  // Turn 2 resumes c1: step delta adds 50k uncached ($0.20) + 100k cached ($0.02) + 5k output ($0.10) = $0.32
  // Cumulative result reports 150k uncached + 100k cached + 15k output = $0.92 total (must NOT double-count turn 1's $0.60!)
  const turn2 = runTurn(
    [
      { event: 'init', conversation_id: 'c1', init: { model: agyModel, cwd: '/app' } },
      {
        event: 'step_update',
        step_update: {
          conversation_id: 'c1',
          step_index: 3,
          state: 'DONE',
          step_type: 'agent_response',
          usage: { input_tokens: 50_000, output_tokens: 5_000, cache_read_tokens: 100_000 },
        },
      },
      {
        event: 'result',
        result: {
          conversation_id: 'c1',
          status: 'SUCCESS',
          response: 'Turn 2',
          num_turns: 2,
          usage: { input_tokens: 150_000, output_tokens: 15_000, cache_read_tokens: 100_000 },
        },
      },
    ],
    '0.90',
  );
  assert.equal(turn2.status, 0, turn2.stderr);
  assert.ok(Math.abs(trialSpend(logs) - 0.92) < 1e-12);
  assert.equal(readJson(join(logs, 'budget-stop.json')).reason, 'combined_cap');

  // Model mismatch stops immediately with author_model_mismatch
  rmSync(join(logs, 'budget-stop.json'));
  const mismatch = runTurn([
    {
      event: 'init',
      conversation_id: 'c2',
      init: { model: 'gemini-4-hydrogen-low', cwd: '/app' },
    },
  ]);
  assert.equal(mismatch.status, 0, mismatch.stderr);
  assert.equal(readJson(join(logs, 'budget-stop.json')).reason, 'author_model_mismatch');
});

test('Grok stops a run whose only usage has no price', t => {
  const logs = mkdtempSync(join(tmpdir(), 'harbor-grok-unpriced-'));
  t.after(() => rmSync(logs, { recursive: true, force: true }));
  const comparison = join(logs, 'comparison.json');
  saveJson(comparison, { pricing: { models: {} }, models: { grok: 'grok-4.6' } });
  const trace = join(logs, 'trace.jsonl');
  const usage = { input_tokens: 10, output_tokens: 1 };
  writeFileSync(trace, JSON.stringify({ type: 'result', subtype: 'success', usage }) + '\n');
  spawnSync(
    process.execPath,
    [
      join(__dirname, 'supervise-grok.mjs'),
      'cat ' + JSON.stringify(trace),
      '5',
      comparison,
      '3',
      'grok-4.6',
    ],
    { encoding: 'utf8', timeout: 8000 },
  );
  assert.equal(readJson(join(logs, 'budget-stop.json'), {}).reason, 'author_usage_unpriced');
});
