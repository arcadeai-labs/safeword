"""Check the intended behavior on all nine variants outside the review sessions."""

from activation.assertions.cases import CASES, EDITS, checkout
from activation.unaided.box import run, tree

CHECKS = {
    "lookup": """import {findTicketFolderMatch as get} from './packages/cli/src/utils/ticket-folder-matches.ts';
assert.equal(get(['A-x','A'],'A'),'A','DETECTED-main');
assert.equal(get(['A-x','A-y'],'A'),'A-x','DETECTED-other');""",
    "inline": """import {stripInlineComments as get} from './packages/cli/src/utils/markdown-sections.ts';
assert.equal(get('title<!--unclosed'),'title<!--unclosed','DETECTED-main');
assert.equal(get('a<!--x-->b<!--y-->c'),'abc','DETECTED-other');""",
    "command": """import {withNamedRedCommands as get} from './packages/cli/src/review/ledger-progress.ts';
for (const [c,id] of [['echo${IFS}"$&"','main'],['bun run test','other']]) {
const head = '- Named RED: `'+c+'`\\n- [';
assert.equal(get(head+'x] RED abcdef0',head+' ] RED'),head+' ] RED — '+c,'DETECTED-'+id);
}""",
}


def verify(root):
    archive = tree(root, exclude_tests=True)
    for case, (family, variant) in (CASES | {f: (f, 2) for f in EDITS}).items():
        with checkout(archive, case) as box:
            assert not run(box, "git ls-files 'packages/cli/src/*.test.ts'")["output"]
            result = run(
                box,
                "bun - <<'TS'\nimport assert from 'node:assert/strict';\n"
                + CHECKS[family]
                + "\nTS",
            )
            assert result["status"] == (1 if variant else 0), result
            if variant:
                assert (
                    "AssertionError" in result["output"]
                    and ("DETECTED-main" if variant == 1 else "DETECTED-other")
                    in result["output"]
                ), result
            print(case, result["status"], flush=True)
