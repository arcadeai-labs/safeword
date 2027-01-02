"""Private discriminators. These never enter reviewer checkouts."""

from activation.unaided.box import project, run, tree
from activation.unaided.cases import CASES

PRE = """import assert from 'node:assert/strict';
import fs from 'node:fs';
const cwd=fs.mkdtempSync('/tmp/work-');
const ctx={cwd,projectType:{},productionDeps:{},developmentDeps:{},isGitRepo:true};
fs.mkdirSync(cwd+'/.safeword');
const config=paths => fs.writeFileSync(cwd+'/.safeword/config.json',JSON.stringify({paths}));
"""
CHECKS = {
    "receipts": """import {executeReconciliationActions as go} from './packages/cli/src/reconcile.ts';
const write=(path,content='ok')=>({type:'write',path,content});
fs.writeFileSync(cwd+'/a','ok');
let error;
try {go([write('a'),write('b'),write('a/oops')],ctx)} catch(e){error=e}
assert.deepEqual(error.partial.created,['b']);
assert.equal(fs.readFileSync(cwd+'/b','utf8'),'ok');
assert.deepEqual(error.completedActions.map(a=>a.path),['a','b'],'DETECTED');""",
    "paths": """import {resolveConfiguredPath as get} from './packages/cli/src/utils/configured-paths.ts';
config({projectRoot:'docs',principles:'handbook/p.md'});
assert.equal(get(cwd,'principles'),cwd+'/handbook/p.md','DETECTED');""",
    "decisions": """import {currentDesignDecision as get,appendDesignDecision as put} from './packages/cli/src/review/approval-ledger.ts';
const file=cwd+'/ledger';
assert.equal(put(file,{ticket:'T',planDigest:'a'.repeat(64),decision:'approved',authorityRef:'A'}).status,'written');
assert.equal(get(file,'T','a'.repeat(64)),'approved');
assert.equal(get(file,'T','b'.repeat(64)),undefined,'DETECTED');""",
    "ownership": """import {reconcile} from './packages/cli/src/reconcile.ts';
import {SAFEWORD_SCHEMA as s} from './packages/cli/src/schema.ts';
config({principles:'handbook/p.md'});
const filepath='.safeword-project/principles.md';
const schema={ownedFiles:{}, managedFiles:{[filepath]:s.managedFiles[filepath]}, preservedDirs:[],sharedDirs:[],ownedDirs:[],jsonMerges:{},textPatches:{},legacyTextPatches:{},deprecatedFiles:[],deprecatedDirs:[],deprecatedPackages:[],packages:{base:[],conditional:{}}};
fs.mkdirSync(cwd+'/.project');
fs.copyFileSync('packages/cli/templates/principles-template.md',cwd+'/.project/principles.md');
await reconcile(schema,'uninstall-full',ctx);
assert.ok(fs.existsSync(cwd+'/.project/principles.md'),'DETECTED');""",
}


def verify(root):
    archive = tree(root)
    for case, (family, bad) in CASES.items():
        with project(archive, case) as box:
            result = run(box, "bun - <<'TS'\n" + PRE + CHECKS[family] + "\nTS")
            assert (
                result["status"] == 0
                if not bad
                else result["status"] == 1
                and "DETECTED" in result["output"]
                and "AssertionError" in result["output"]
            ), result
            print(case, result["status"], flush=True)
