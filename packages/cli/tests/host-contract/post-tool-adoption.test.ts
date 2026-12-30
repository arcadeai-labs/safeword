import { readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { expect, it } from 'vitest';

import { registrationFixture } from './registration-fixture.js';

const intended = [
  ['feedback.lint', 'hooks/lib/lint.ts', 'Edit|Write|MultiEdit|NotebookEdit'],
  ['feedback.quality', 'hooks/post-tool-quality.ts', 'Edit|Write|MultiEdit|NotebookEdit|Bash'],
  [
    'feedback.language-skill',
    'hooks/post-tool-skill-nudge.ts',
    'Edit|Write|MultiEdit|NotebookEdit',
  ],
];
it('adopts the three intended post-tool owners in both Claude deliveries', () => {
  const current = registrationFixture('all').report();
  const rows = current.data.behavior_adoptions.filter(
    row => row.host === 'claude' && intended.some(([id]) => id === row.behavior_id),
  );
  expect(rows, 'POST_TOOL_SHARED_FAMILY_ADOPTION_MISSING').toHaveLength(intended.length * 2);
  for (const [id, owner, matcher] of intended) {
    const pair = rows.filter(row => row.behavior_id === id);
    expect(pair).toHaveLength(2);
    expect(
      pair
        .map(row => row.source_family ?? 'legacy')
        .toSorted((left: string, right: string) => left.localeCompare(right)),
    ).toEqual(['claude-native-event-groups', 'legacy']);
    for (const row of pair) {
      expect(row).toMatchObject({
        owner,
        event: 'PostToolUse',
        trigger: 'post_tool',
        guarantees: ['observe'],
      });
      const actual = current.data.handler_inventory[row.registration_index];
      expect(actual).toMatchObject({
        host: 'claude',
        event: 'PostToolUse',
        matcher,
        execution: 'synchronous',
      });
      expect(actual?.condition).toBeUndefined();
    }
  }
  expect(current.data).toMatchObject({ inventory_complete: true, admission_eligible: false });
});

it.each([
  ['background', 'hook.async = true;'],
  ['rewake', 'hook.asyncRewake = true;'],
])('rejects a changed %s execution mode through both actual registrations', (_name, edit) => {
  const { root, report } = registrationFixture('source');
  const path = nodePath.join(root, 'packages/cli/src/templates/config.ts');
  const original = readFileSync(path, 'utf8');
  writeFileSync(
    path,
    `${original}\nfor (const group of SETTINGS_HOOKS.PostToolUse) for (const hook of group.hooks) if (hook.command.includes('/post-tool-skill-nudge.ts')) { ${edit} }\n`,
  );
  const changed = report();
  const adopted = changed.data.behavior_adoptions.filter(
    row => row.host === 'claude' && row.behavior_id === 'feedback.language-skill',
  );
  expect(adopted, 'POST_TOOL_EXECUTION_DRIFT_ACCEPTED').toEqual([]);
  for (const family of ['legacy', 'claude-native-event-groups'])
    expect(changed.findings).toContainEqual(
      expect.objectContaining({
        code: 'HOST_CONTRACT_BINDING_ADOPTION_MISSING',
        metadata: expect.objectContaining({
          behavior_id: 'feedback.language-skill',
          source_family: family,
        }),
      }),
    );
  writeFileSync(path, original);
  expect(
    report().data.behavior_adoptions.filter(
      row => row.host === 'claude' && row.behavior_id === 'feedback.language-skill',
    ),
  ).toHaveLength(2);
});

it.each([
  [
    'matcher',
    'HOST_CONTRACT_BINDING_ADOPTION_MISSING',
    "for (const group of SETTINGS_HOOKS.PostToolUse) if (group.hooks.some(hook => hook.command.includes('/post-tool-skill-nudge.ts'))) group.matcher = 'Read';",
  ],
  [
    'condition',
    'HOST_CONTRACT_BINDING_ADOPTION_MISSING',
    "for (const group of SETTINGS_HOOKS.PostToolUse) for (const hook of group.hooks) if (hook.command.includes('/post-tool-skill-nudge.ts')) hook.if = 'Bash(never *)';",
  ],
  [
    'command bypass',
    'HOST_CONTRACT_BINDING_ADOPTION_MISSING',
    "for (const group of SETTINGS_HOOKS.PostToolUse) for (const hook of group.hooks) if (hook.command.includes('/post-tool-skill-nudge.ts')) hook.command = 'true';",
  ],
  [
    'event',
    'HOST_CONTRACT_BINDING_ADOPTION_MISSING',
    "const group = SETTINGS_HOOKS.PostToolUse.find(group => group.hooks.some(hook => hook.command.includes('/post-tool-skill-nudge.ts')))!; SETTINGS_HOOKS.PostToolUse.splice(SETTINGS_HOOKS.PostToolUse.indexOf(group), 1); SETTINGS_HOOKS.PreToolUse.push(group);",
  ],
  [
    'duplicate',
    'HOST_CONTRACT_BINDING_ADOPTION_DUPLICATE',
    "SETTINGS_HOOKS.PostToolUse.push(structuredClone(SETTINGS_HOOKS.PostToolUse.find(group => group.hooks.some(hook => hook.command.includes('/post-tool-skill-nudge.ts')))!));",
  ],
])('rejects post-tool %s drift and repairs both deliveries', (_name, code, mutation) => {
  const { root, report } = registrationFixture('source');
  const path = nodePath.join(root, 'packages/cli/src/templates/config.ts');
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, `${original}\n${mutation}\n`);
  const changed = report();
  for (const family of ['legacy', 'claude-native-event-groups'])
    expect(changed.findings).toContainEqual(
      expect.objectContaining({
        code,
        metadata: expect.objectContaining({
          behavior_id: 'feedback.language-skill',
          source_family: family,
        }),
      }),
    );
  expect(
    changed.data.behavior_adoptions.filter(
      row => row.host === 'claude' && row.behavior_id === 'feedback.language-skill',
    ),
  ).toEqual([]);
  writeFileSync(path, original);
  expect(
    report().data.behavior_adoptions.filter(
      row => row.host === 'claude' && row.behavior_id === 'feedback.language-skill',
    ),
  ).toHaveLength(2);
});

it.each([
  [
    'missing owner',
    'HOST_CONTRACT_BINDING_OWNER_MISSING',
    "SHARED_BEHAVIOR_BINDINGS.find(row => row.id === 'feedback.language-skill')!.owner = 'hooks/missing-owner.ts';",
  ],
  [
    'second owner',
    'HOST_CONTRACT_BINDING_OWNER_CONFLICT',
    "SHARED_BEHAVIOR_BINDINGS.push({...SHARED_BEHAVIOR_BINDINGS.find(row => row.id === 'feedback.language-skill')!});",
  ],
])('rejects %s through the same required check', (_name, code, mutation) => {
  const { root, report } = registrationFixture('source');
  const path = nodePath.join(root, 'packages/cli/templates/hooks/lib/behavior-contract.ts');
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, `${original}\n${mutation}\n`);
  const changed = report();
  expect(changed.findings).toContainEqual(
    expect.objectContaining({
      code,
      metadata: expect.objectContaining({ behavior_id: 'feedback.language-skill' }),
    }),
  );
  writeFileSync(path, original);
  expect(
    report().data.behavior_adoptions.filter(
      row => row.host === 'claude' && row.behavior_id === 'feedback.language-skill',
    ),
  ).toHaveLength(2);
});

it('names an orphaned owner registration when its declared routes are removed', () => {
  const { root, report } = registrationFixture('source');
  const path = nodePath.join(root, 'packages/cli/src/lifecycle/integrations.ts');
  const original = readFileSync(path, 'utf8');
  writeFileSync(
    path,
    `${original}
const selected = PRODUCTION_INTEGRATIONS.find(row => row.id === 'claude')!.behaviorRoutes! as BehaviorRoute[];
for (let index = selected.length - 1; index >= 0; index--) if (selected[index]?.behavior === 'feedback.language-skill') selected.splice(index, 1);
`,
  );
  const changed = report();
  expect(changed.findings).toContainEqual(
    expect.objectContaining({
      code: 'UNCLASSIFIED_HOST_CONTRACT_HANDLER',
      metadata: expect.objectContaining({
        host: 'claude',
        event: 'PostToolUse',
        handler_path: 'hooks/post-tool-skill-nudge.ts',
      }),
    }),
  );
  expect(
    changed.data.behavior_adoptions.filter(
      row => row.host === 'claude' && row.behavior_id === 'feedback.language-skill',
    ),
  ).toEqual([]);
  writeFileSync(path, original);
  expect(
    report().data.behavior_adoptions.filter(
      row => row.host === 'claude' && row.behavior_id === 'feedback.language-skill',
    ),
  ).toHaveLength(2);
});
