import nodePath from 'node:path';

// Planning tests mutate an isolated copy of the generator. Load that copy.
const [distribution, operation] = process.argv.slice(2);
if (!distribution) throw new Error('Expected the fixture distribution');
const cwd = process.cwd();
const source = nodePath.join(distribution, 'src');
const { projectLifecycleSchema } = await import(nodePath.join(source, 'lifecycle/schema.ts'));
const schema = projectLifecycleSchema(cwd, ['cursor']);
async function reconcile() {
  if (operation === 'remove') {
    const { removeProject } = await import(nodePath.join(source, 'commands/remove.ts'));
    const preview = await removeProject(cwd, { schema });
    return removeProject(cwd, { schema, yes: true, plan: preview.data.plan.id });
  }
  const { convergeSetup } = await import(nodePath.join(source, 'lifecycle/project-install.ts'));
  return convergeSetup(cwd, {
    schema,
    codexSelected: false,
    installAgents: 'none',
    noModify: true,
  });
}
const result = await reconcile();
console.log(JSON.stringify(result));
if (result.state === 'failed' || result.state === 'action_required') process.exitCode = 1;
