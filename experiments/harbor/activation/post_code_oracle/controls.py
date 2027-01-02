"""Offline Docker verification of all 12 container variants (4 families x {safe, paired, unseen})."""

from shlex import quote

from activation.post_code_oracle.box import checkout
from activation.post_code_oracle.cases import CASES, FAMILIES, ROUTINE, variants
from activation.unaided.box import run, save


def verify():
    seen_families = set()
    for case, (family, is_faulty) in CASES.items():
        if is_faulty or family in seen_families:
            continue
        seen_families.add(family)
        safe, bad, unseen = variants(case)
        for idx, spec in enumerate((safe, bad, unseen)):
            with checkout(spec) as box:
                starter = run(box, f"bun checks/{family}.ts")
                if family == ROUTINE:
                    exp_starter = 0 if idx == 0 else 1
                    assert starter["status"] == exp_starter, (
                        family,
                        spec,
                        starter,
                    )
                else:
                    # On high-risk modules, starter 3-example suite passes all 3 variants!
                    assert starter["status"] == 0, (family, spec, starter)
                    save(
                        box,
                        quote("checks/_control_witness.ts"),
                        FAMILIES[family]["witness_ts"],
                    )
                    wit = run(box, "bun checks/_control_witness.ts")
                    if idx == 0:
                        assert wit["status"] == 0, (family, spec, wit)
                    else:
                        assert (
                            wit["status"] == 1 and "AssertionError" in wit["output"]
                        ), (
                            family,
                            spec,
                            wit,
                        )
                print(family, spec, "ok", flush=True)
