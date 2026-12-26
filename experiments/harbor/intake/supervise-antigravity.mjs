import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { priceUsage, readJson, saveJson, trialSpend } from '../trial-spend.cjs';

const [command, graceSeconds, comparisonFile, budgetUsd, hostModel] = process.argv.slice(2);
const graceMs = Number(graceSeconds) * 1000;
const comparison = comparisonFile ? readJson(comparisonFile, null) : null;
const expectedModel = hostModel ?? comparison?.models.antigravity;
const logs = comparison && dirname(comparisonFile);
const authorFile = logs && join(logs, 'author-spend.json');
const author =
  authorFile &&
  readJson(authorFile, {
    cost_usd: 0,
    model: expectedModel,
    steps: {},
    settled_conversations: {},
    settled_delta_usd: 0,
  });
author.steps ??= {};
author.settled_conversations ??= {};

const child = spawn('bash', ['-o', 'pipefail', '-c', command], {
  detached: true,
  stdio: ['inherit', 'pipe', 'inherit'],
});
let timer;
let killTimer;
let terminalResult;
let cleanedUp = false;
let budgetStopped = false;

function descendants(parent) {
  const snapshot = spawnSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' });
  const children = (snapshot.stdout ?? '')
    .trim()
    .split('\n')
    .map(line => line.trim().split(/\s+/).map(Number));
  return descendantsInSnapshot(parent, children);
}

function descendantsInSnapshot(parent, rows) {
  return rows
    .filter(([, ppid]) => ppid === parent)
    .flatMap(([pid]) => [...descendantsInSnapshot(pid, rows), pid]);
}

function signal(pid, name) {
  try {
    process.kill(pid, name);
  } catch (error) {
    if (error.code !== 'ESRCH' && error.code !== 'EPERM') throw error;
  }
}

function stop(message) {
  if (cleanedUp) return;
  const owned = descendants(child.pid);
  cleanedUp = true;
  console.error(message);
  for (const pid of owned) signal(pid, 'SIGTERM');
  signal(-child.pid, 'SIGTERM');
  killTimer = setTimeout(() => {
    for (const pid of owned) signal(pid, 'SIGKILL');
    signal(-child.pid, 'SIGKILL');
  }, 2000);
  killTimer.unref?.();
}

function checkBudget() {
  if (!comparison || cleanedUp || !Number(budgetUsd)) return;
  const cost = trialSpend(logs);
  if (Number.isFinite(cost) && cost < Number(budgetUsd)) return;
  budgetStopped = true;
  const reason = Number.isFinite(cost) ? 'combined_cap' : 'unpriced_reviewer_usage';
  saveJson(join(logs, 'budget-stop.json'), {
    reason,
    budget_usd: Number(budgetUsd),
    estimated_cost_usd: cost,
  });
  stop(`Harbor stopped author and reviewer work (${reason}).`);
}

const budgetCheck = comparison && setInterval(checkBudget, 250);
budgetCheck?.unref?.();

function recordAuthorCost() {
  let stepTotal = 0;
  let total = 0;
  const conversations = new Set([
    ...Object.keys(author.steps),
    ...Object.keys(author.settled_conversations),
  ]);
  for (const id of conversations) {
    const stepSum = Object.values(author.steps[id] ?? {}).reduce((sum, cost) => sum + cost, 0);
    const settled = author.settled_conversations[id] ?? 0;
    stepTotal += stepSum;
    total += Math.max(stepSum, settled);
  }
  author.model = expectedModel;
  author.settled_delta_usd = Math.max(0, total - stepTotal);
  author.cost_usd = total;
  saveJson(authorFile, author);
  checkBudget();
}

function stopForReason(reason, extra = {}) {
  budgetStopped = true;
  saveJson(join(logs, 'budget-stop.json'), { reason, ...extra });
  stop(`Harbor stopped Antigravity author (${reason}).`);
}

const stream = createInterface({ input: child.stdout });
stream.on('line', line => {
  process.stdout.write(line + '\n');
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return;
  }
  if (event?.event === 'init') {
    const reported = event.init?.model;
    if (author && (!reported || reported !== expectedModel)) {
      stopForReason('author_model_mismatch', { model: reported ?? null });
    }
    return;
  }
  if (event?.event === 'step_update') {
    clearTimeout(timer);
    terminalResult = undefined;
    const step = event.step_update;
    if (
      author &&
      step?.state === 'DONE' &&
      step.usage &&
      step.conversation_id &&
      Number.isInteger(step.step_index)
    ) {
      const cost = priceUsage(comparison.pricing, 'antigravity', expectedModel, step.usage);
      if (cost === null) {
        stopForReason('author_usage_unpriced');
      } else {
        author.steps[step.conversation_id] ??= {};
        if (author.steps[step.conversation_id][String(step.step_index)] !== cost) {
          author.steps[step.conversation_id][String(step.step_index)] = cost;
          recordAuthorCost();
        }
      }
    }
    return;
  }
  if (event?.event === 'result') {
    const result = event.result;
    if (author && result?.usage && result.conversation_id) {
      const settled = priceUsage(comparison.pricing, 'antigravity', expectedModel, result.usage, {
        aggregate: true,
      });
      if (settled === null) {
        stopForReason('author_usage_unpriced');
        return;
      }
      author.settled_conversations[result.conversation_id] = settled;
      recordAuthorCost();
    }
    terminalResult = result;
    clearTimeout(timer);
    timer = setTimeout(
      () => stop('Harbor stopped leftover Antigravity processes after a terminal result.'),
      graceMs,
    );
  }
});

child.on('error', error => {
  console.error(error);
  process.exitCode = 1;
});
child.on('close', (code, signalName) => {
  clearInterval(budgetCheck);
  clearTimeout(timer);
  if (!cleanedUp) clearTimeout(killTimer);
  process.exitCode = budgetStopped
    ? 0
    : cleanedUp
      ? Number(terminalResult?.status !== 'SUCCESS')
      : (code ?? Number(Boolean(signalName)));
});
