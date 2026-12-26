#!/usr/bin/env bash
# Executed from the selected project by the packaged "project audit" command.
PROJECT_DIR="$PWD"
hooks="$(dirname "$0")/../hooks"
# The helper travels with the package and is resolved relative to this file.
# shellcheck source=/dev/null
source "$hooks/lib/audit-scope.sh" || exit 1
audit_scope_initialize "$PROJECT_DIR" || exit $?

# An analyzer can return nonzero for findings as well as for runtime errors.
report_tool_status() {
  echo "Manual evidence required: analyzer exited $1. Check the preceding output for findings or a tool failure."
}

if [ "$1" = "quality" ]; then
  audit_scope_print

  AUDIT_HAS_JS_CHANGE=false
  AUDIT_HAS_PYTHON_CHANGE=false
  AUDIT_HAS_GO_CHANGE=false
  AUDIT_HAS_RUST_CHANGE=false
  if [ "$AUDIT_SCOPE_MODE" = "diff" ]; then
    audit_scope_has_path_matching '(^|/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|knip(\.config)?\.(json|jsonc|js|ts)|\.knip\.jsonc?|\.dependency-cruiser\.(cjs|js|mjs|json))$|\.(cjs|cts|js|jsx|mjs|mts|ts|tsx|vue|svelte)$' && AUDIT_HAS_JS_CHANGE=true
    audit_scope_has_path_matching '(^|/)(pyproject\.toml|requirements\.txt|setup\.py|setup\.cfg|Pipfile|uv\.lock|poetry\.lock)$|\.py$' && AUDIT_HAS_PYTHON_CHANGE=true
    audit_scope_has_path_matching '(^|/)(go\.mod|go\.sum)$|\.go$' && AUDIT_HAS_GO_CHANGE=true
    audit_scope_has_path_matching '(^|/)(Cargo\.toml|Cargo\.lock)$|\.rs$' && AUDIT_HAS_RUST_CHANGE=true
  fi
  AUDIT_HAS_CODE_OR_MANIFEST_CHANGE=false
  if [ "$AUDIT_SCOPE_MODE" = "repository" ] || [ "$AUDIT_HAS_JS_CHANGE" = true ] || [ "$AUDIT_HAS_PYTHON_CHANGE" = true ] || [ "$AUDIT_HAS_GO_CHANGE" = true ] || [ "$AUDIT_HAS_RUST_CHANGE" = true ]; then
    AUDIT_HAS_CODE_OR_MANIFEST_CHANGE=true
  fi

  # Stack-specific checks are gated by project manifests. A package.json may be a
  # safeword lane host in Python, Rust, or Go installs, so JavaScript checks run
  # from package.json evidence while native stack checks run independently.
  # JavaScript-specific checks still run only when package.json exists; skip
  # JavaScript checks for projects without package.json evidence.

  # Detect package manager from lockfiles/packageManager for JavaScript package commands.
  detect_package_manager() {
    if [ -f bun.lock ] || [ -f bun.lockb ]; then
      echo bun
      return
    fi
    if [ -f pnpm-lock.yaml ]; then
      echo pnpm
      return
    fi
    if [ -f yarn.lock ]; then
      echo yarn
      return
    fi
    if [ -f package-lock.json ]; then
      echo npm
      return
    fi
    node -e 'try { const pm = JSON.parse(require("fs").readFileSync("package.json", "utf8")).packageManager || ""; console.log(pm.split("@")[0] || "npm"); } catch { console.log("npm"); }'
  }

  # Native manifests and Knip configs may belong to leaf applications rather than
  # the repository root. Exclude dependency and virtual-environment trees: their
  # files are not applications the audit owns and would make results noisy and slow.
  find_audit_files() {
    find . \
      -type d \( -name .git -o -name node_modules -o -name .venv -o -name venv -o -name vendor -o -name target \) -prune -o \
      "$@"
  }

  find_manifest_dirs() {
    find_audit_files \
      -type f \( "$@" \) -print 2> /dev/null \
      | while IFS= read -r manifest; do dirname "$manifest"; done \
      | LC_ALL=C sort -u
  }

  PYTHON_PROJECT_DIRS="$(find_manifest_dirs -name pyproject.toml -o -name requirements.txt -o -name setup.py -o -name setup.cfg -o -name Pipfile)"
  GO_MODULE_DIRS="$(find_manifest_dirs -name go.mod)"
  RUST_CRATE_DIRS="$(find_manifest_dirs -name Cargo.toml)"

  # Keep native tools inside the changed application(s). A language change at the
  # repository root correctly selects the root project; a docs-only diff selects
  # none. Repository-mode audits retain the complete discovered set.
  if [ "$AUDIT_SCOPE_MODE" = "diff" ]; then
    if [ "$AUDIT_HAS_PYTHON_CHANGE" = true ]; then
      PYTHON_PROJECT_DIRS="$(printf '%s\n' "$PYTHON_PROJECT_DIRS" | filter_audit_dirs_to_diff)"
    else
      PYTHON_PROJECT_DIRS=""
    fi
    if [ "$AUDIT_HAS_GO_CHANGE" = true ]; then
      GO_MODULE_DIRS="$(printf '%s\n' "$GO_MODULE_DIRS" | filter_audit_dirs_to_diff)"
    else
      GO_MODULE_DIRS=""
    fi
    if [ "$AUDIT_HAS_RUST_CHANGE" = true ]; then
      RUST_CRATE_DIRS="$(printf '%s\n' "$RUST_CRATE_DIRS" | filter_audit_dirs_to_diff)"
    else
      RUST_CRATE_DIRS=""
    fi
  fi

  # Run Python dead-code checks once per application, not once per toolkit/package.
  # Conventional apps/<app>/... manifests collapse to apps/<app>; jobs are one lane.
  python_audit_roots() {
    while IFS= read -r project_dir; do
      [ -n "$project_dir" ] || continue
      case "$project_dir" in
        ./apps/*/*) printf '%s\n' "$(printf '%s' "$project_dir" | cut -d/ -f1-3)" ;;
        ./jobs/*) printf '%s\n' './jobs' ;;
        *) printf '%s\n' "$project_dir" ;;
      esac
    done | LC_ALL=C sort -u
  }

  PYTHON_AUDIT_DIRS="$(printf '%s\n' "$PYTHON_PROJECT_DIRS" | python_audit_roots)"

  # Knip resolves a config relative to its current directory. In a monorepo a
  # root invocation therefore does not automatically apply apps/*/knip.config.*.
  # A root config owns the whole repository; without one, run each leaf config
  # from its own directory so its entry/project patterns have their intended scope.
  find_knip_configs() {
    find_audit_files \
      -type f \( -name knip.json -o -name knip.jsonc -o -name .knip.json -o -name .knip.jsonc -o -name knip.ts -o -name knip.js -o -name knip.config.ts -o -name knip.config.js \) -print 2> /dev/null \
      | LC_ALL=C sort
  }

  root_knip_config() {
    for config in knip.json knip.jsonc .knip.json .knip.jsonc knip.ts knip.js knip.config.ts knip.config.js; do
      [ -f "$config" ] && {
        printf '%s\n' "$config"
        return
      }
    done
  }

  KNIP_CONFIG_FILES="$(find_knip_configs)"

  run_knip_check() {
    root_config="$(root_knip_config)"
    if [ -n "$root_config" ]; then
      echo "Knip — repository root ($root_config)"
      bunx knip --config "$root_config" 2>&1 || report_tool_status "$?"
    elif [ -n "$KNIP_CONFIG_FILES" ]; then
      while IFS= read -r config_path; do
        [ -n "$config_path" ] || continue
        config_dir="$(dirname "$config_path")"
        config_name="$(basename "$config_path")"
        echo "Knip — $config_dir ($config_name)"
        (cd "$config_dir" && bunx knip --config "$config_name" 2>&1) || report_tool_status "$?"
      done << EOF
$KNIP_CONFIG_FILES
EOF
    else
      echo "Knip — repository root (no workspace config found)"
      bunx knip 2>&1 || report_tool_status "$?"
    fi
  }

  run_yarn_outdated_check() {
    YARN_VERSION="$(yarn --version 2> /dev/null || true)"
    case "$YARN_VERSION" in
      0.* | 1.*)
        echo "Yarn Classic outdated check: running yarn outdated"
        yarn outdated 2>&1 || report_tool_status "$?"
        ;;
      "")
        echo "Manual evidence required: yarn.lock found but yarn is unavailable; cannot check outdated JavaScript dependencies."
        ;;
      *)
        echo "Yarn modern detected. Manual evidence required: modern Yarn does not provide the Yarn Classic noninteractive 'yarn outdated' command; review dependency freshness with 'yarn upgrade-interactive' or project CI evidence."
        ;;
    esac
  }

  run_python_outdated_check() {
    project_dir="$1"
    (
      cd "$project_dir" || exit 0
      if [ -f uv.lock ]; then
        uv pip list --outdated 2>&1 || report_tool_status "$?"
      elif [ -f poetry.lock ] || grep -q '^\[tool\.poetry\]' pyproject.toml 2> /dev/null; then
        poetry show --outdated 2>&1 || report_tool_status "$?"
      elif [ -f Pipfile ]; then
        pipenv update --outdated 2>&1 || report_tool_status "$?"
      else
        python -m pip list --outdated 2>&1 || pip list --outdated 2>&1 || report_tool_status "$?"
      fi
    )
  }

  if [ "$AUDIT_HAS_CODE_OR_MANIFEST_CHANGE" != true ]; then
    echo "Code quality scope: no changed source or manifest files"
  else
    [ -n "$PYTHON_PROJECT_DIRS" ] || echo "No Python projects found — Python architecture, dead-code, and outdated checks not applicable"
    [ -n "$GO_MODULE_DIRS" ] || echo "No Go modules found — Go architecture, dead-code, and outdated checks not applicable"
    [ -n "$RUST_CRATE_DIRS" ] || echo "No Rust crates found — Rust architecture, dead-code, and outdated checks not applicable"

    # =========================================================================
    # DETECT CONFIG DRIFT (read-only — no writes)
    # =========================================================================

    # Distinguish confirmed config drift from an unavailable inspection.
    #    /audit must never mutate the working tree; surface stale config as W007.
    if [ "$AUDIT_SCOPE_MODE" = "repository" ] || [ "$AUDIT_HAS_JS_CHANGE" = true ]; then
      "$SAFEWORD_RUNTIME" "$SAFEWORD_PLUGIN_CLI" project sync-config --check --json | bun -e '
        const sync = (await Bun.stdin.json()).data?.in_sync;
        if (sync === false) console.log("[W007] Stale .safeword/depcruise-config.cjs — run safeword project sync-config to refresh and commit");
        if (typeof sync !== "boolean") process.exit(1);
      ' || echo "Manual evidence required: unable to check dependency-cruiser configuration."

      # Config-drift coverage is JS/TS-only (W005 knip hints, W007 depcruise config).
      # Native stacks have no comparable drift check yet — say so instead of letting
      # silence read as "no drift" (#831).
      { [ -n "$PYTHON_PROJECT_DIRS" ] || [ -n "$GO_MODULE_DIRS" ] || [ -n "$RUST_CRATE_DIRS" ]; } && echo "Coverage limitation: config-drift checks (W005/W007) cover JS/TS tooling only — native lint configs (ruff.toml, .golangci.yml, Cargo [lints]) are not drift-checked; review them manually."
    fi

    # =========================================================================
    # ARCHITECTURE CHECKS (circular deps, layer violations)
    # =========================================================================

    # 1a. Architecture - TypeScript/JS (depcruise)
    DEPCRUISE_CONFIG=""
    [ -f .dependency-cruiser.cjs ] && DEPCRUISE_CONFIG=".dependency-cruiser.cjs"
    [ -f .dependency-cruiser.js ] && DEPCRUISE_CONFIG=".dependency-cruiser.js"
    # Run only the project-local binary. A bare `bunx depcruise` with no local install
    # fetches npm's `depcruise` package — a dependency-confusion placeholder — and the
    # check silently reports nothing. A local install also resolves the project's own
    # `typescript`, without which dependency-cruiser skips every .ts file.
    if [ -n "$DEPCRUISE_CONFIG" ] && { [ "$AUDIT_SCOPE_MODE" = "repository" ] || [ "$AUDIT_HAS_JS_CHANGE" = true ]; }; then
      if [ ! -x node_modules/.bin/depcruise ]; then
        echo "Manual evidence required: $DEPCRUISE_CONFIG exists but dependency-cruiser is not installed (no node_modules/.bin/depcruise) — architecture check NOT run. Re-run \`safeword install\` or add dependency-cruiser as a dev dependency."
      else
        if [ "$AUDIT_SCOPE_MODE" = "diff" ]; then
          DEPCRUISE_OUTPUT=$(node_modules/.bin/depcruise --output-type err --config "$DEPCRUISE_CONFIG" --affected "$AUDIT_BASE_SHA" . 2>&1)
        else
          DEPCRUISE_OUTPUT=$(node_modules/.bin/depcruise --output-type err --config "$DEPCRUISE_CONFIG" . 2>&1)
        fi
        DEPCRUISE_STATUS=$?
        printf '%s\n' "$DEPCRUISE_OUTPUT"
        # Non-zero exit with violations listed = findings. Non-zero without = the tool broke.
        if [ "$DEPCRUISE_STATUS" -ne 0 ] && ! printf '%s' "$DEPCRUISE_OUTPUT" | grep -q 'dependency violations'; then
          echo "Architecture check failed to run: dependency-cruiser exited $DEPCRUISE_STATUS — treat the architecture check as NOT run."
        elif printf '%s' "$DEPCRUISE_OUTPUT" | grep -q '(0 modules'; then
          echo "Manual evidence required: dependency-cruiser cruised 0 modules — check that typescript is a dev dependency and $DEPCRUISE_CONFIG covers the source tree; this is not a pass."
        fi
      fi
    fi

    # 1b. Architecture - Python (import-linter). Python does NOT reliably catch cycles
    # at runtime — an ImportError fires only when the import order happens to touch a
    # not-yet-defined name, so a passing test run is NOT proof of an acyclic import
    # graph. import-linter is the static gate, but it is config-driven (it enforces only
    # declared contracts, nothing by default), so gate on its config and never force it.
    if [ -n "$PYTHON_PROJECT_DIRS" ]; then
      while IFS= read -r project_dir; do
        [ -n "$project_dir" ] || continue
        (
          cd "$project_dir" || exit 0
          if [ -f .importlinter ] || grep -q '^\[importlinter\]' setup.cfg 2> /dev/null || grep -q '^\[tool\.importlinter\]' pyproject.toml 2> /dev/null; then
            if command -v lint-imports > /dev/null 2>&1; then
              lint-imports 2>&1 || report_tool_status "$?"
            else
              echo "Manual evidence required: import-linter contracts found in $project_dir but 'lint-imports' not installed — Python architecture check skipped"
            fi
          else
            echo "Manual evidence required: no import-linter contracts for $project_dir (.importlinter / [tool.importlinter] / setup.cfg [importlinter]) — Python import cycles are NOT statically checked (runtime does not reliably catch them). Add import-linter, or run 'pylint --disable=all --enable=cyclic-import <pkg>' for a config-free heuristic."
          fi
        )
      done << EOF
$PYTHON_PROJECT_DIRS
EOF
    fi

    # 1c. Architecture - Go. The compiler REJECTS import cycles at build, so a green
    # `go build ./...` / `go test ./...` already guarantees an acyclic package graph —
    # no separate cycle check exists or is needed. Layer/boundary rules are enforced by
    # depguard, which runs INSIDE the golangci-lint pass below when `.golangci.yml`
    # configures it — do NOT force-enable it (an unconfigured depguard flags every
    # non-stdlib import as a false positive).
    if [ -n "$GO_MODULE_DIRS" ]; then
      while IFS= read -r module_dir; do
        [ -n "$module_dir" ] && echo "Go architecture — $module_dir: import cycles are compiler-guaranteed absent (a passing build proves it); boundary contracts run via depguard in the golangci-lint pass when .golangci.yml configures them."
      done << EOF
$GO_MODULE_DIRS
EOF
    fi

    # 1d. Architecture - Rust. Cargo rejects circular CRATE dependencies, so a green
    # build proves the crate graph is acyclic. It does NOT cover modules: sibling
    # modules inside one crate may `use` each other, so module cycles compile and no
    # standard tool reports them (cargo-modules only visualizes). No mature tool
    # enforces directional layer boundaries either; teams enforce them structurally
    # via separate crates + visibility. (cargo-deny covers dependency supply-chain —
    # advisories/licenses/bans — a different axis, not architecture.)
    if [ -n "$RUST_CRATE_DIRS" ]; then
      while IFS= read -r crate_dir; do
        [ -n "$crate_dir" ] && echo "Rust architecture — $crate_dir: crate dependency cycles are compiler-guaranteed absent (a passing build proves it). Manual evidence required: module cycles inside a crate are NOT checked (modules may reference each other and still compile); review module structure by hand or inspect it with 'cargo modules dependencies'. No standard layer-boundary tool exists — enforce structurally via crates."
      done << EOF
$RUST_CRATE_DIRS
EOF
    fi

    # =========================================================================
    # DEAD CODE DETECTION
    # =========================================================================

    # 2a. Dead code - TypeScript/JS (knip — read-only, reports unused exports/deps/config hints)
    # Leaf Knip configs are executed from their workspace so monorepo audits do not
    # silently ignore their entry/project rules. Knip's CLI scopes by workspace, not
    # by changed source path, so a default diff audit must not emit its unrelated
    # whole-workspace baseline. Run the repository audit when that discovery is wanted.
    if [ "$AUDIT_SCOPE_MODE" = "repository" ]; then
      { [ -f package.json ] || [ -n "$KNIP_CONFIG_FILES" ]; } && run_knip_check
    elif [ "$AUDIT_HAS_JS_CHANGE" = true ]; then
      echo "Knip: skipped in diff scope — run a repository audit for whole-workspace unused-code discovery"
    fi

    # 2b. Dead code - Python (deadcode)
    # A missing tool must be loud — `|| true` alone would make "not installed"
    # read as "no findings".
    if [ -n "$PYTHON_AUDIT_DIRS" ]; then
      if command -v deadcode > /dev/null 2>&1; then
        while IFS= read -r project_dir; do
          [ -n "$project_dir" ] || continue
          echo "Python dead-code — $project_dir"
          (cd "$project_dir" && deadcode . --exclude .git '*/.git' node_modules '*/node_modules' .venv '*/.venv' venv '*/venv' vendor '*/vendor' target '*/target' 2>&1) || report_tool_status "$?"
        done << EOF
$PYTHON_AUDIT_DIRS
EOF
      else
        echo "Manual evidence required: deadcode not installed — Python dead-code checks skipped for discovered Python projects"
      fi
    fi

    # 2c. Dead code - Go (golangci-lint unused)
    if [ -n "$GO_MODULE_DIRS" ]; then
      if command -v golangci-lint > /dev/null 2>&1; then
        while IFS= read -r module_dir; do
          [ -n "$module_dir" ] || continue
          echo "Go dead-code — $module_dir"
          (cd "$module_dir" && golangci-lint run --enable unused 2>&1) || report_tool_status "$?"
        done << EOF
$GO_MODULE_DIRS
EOF
      else
        echo "Manual evidence required: golangci-lint not installed — Go dead-code checks skipped for discovered Go modules"
      fi
    fi

    # 2d. Rust-specific checks (Clippy catches unused code and quality issues)
    # Gate on `cargo-clippy` (the binary `cargo clippy` runs), not `cargo`: clippy
    # is a rustup component that can be absent while cargo is on PATH, and `|| true`
    # would otherwise swallow its failure into a false "clean" result.
    if [ -n "$RUST_CRATE_DIRS" ]; then
      if command -v cargo-clippy > /dev/null 2>&1; then
        while IFS= read -r crate_dir; do
          [ -n "$crate_dir" ] || continue
          echo "Rust clippy — $crate_dir"
          (cd "$crate_dir" && cargo clippy --all-targets --all-features -- -D warnings 2>&1) || report_tool_status "$?"
        done << EOF
$RUST_CRATE_DIRS
EOF
      else
        echo "Manual evidence required: cargo clippy not available — Rust clippy checks skipped for discovered Rust crates"
      fi
    fi

    # =========================================================================
    # CODE DUPLICATION
    # =========================================================================

    # 3. Copy/paste detection (all languages). Generated/vendored trees are
    # guaranteed clones, so exclude them — findings should be hand-written dupes.
    # The ignore list IS the recorded scope (issue #825): `.safeword/**` is a
    # parity-enforced byte-mirror of templates (clones by design) and the
    # namespace root (`.project/**` / legacy `.safeword-project/**`) is the ticket
    # archive — both drown real findings. Keep this list stable so clone counts
    # stay comparable across audits. A changed-only input would miss a new clone
    # against an unchanged file, so keep this as explicit repository discovery.
    if [ "$AUDIT_SCOPE_MODE" = "repository" ]; then
      if [ -f .jscpd.json ]; then
        bunx jscpd . 2>&1 || report_tool_status "$?"
      else
        bunx jscpd . --min-lines 10 --reporters console --ignore "**/node_modules/**,**/dist/**,**/build/**,**/coverage/**,**/.claude/**,**/.cursor/**,**/.safeword/**,**/.project/**,**/.safeword-project/**,**/*.stories.*,**/*.story.*" 2>&1 || report_tool_status "$?"
      fi
    elif [ "$AUDIT_HAS_CODE_OR_MANIFEST_CHANGE" = true ]; then
      echo "Duplication: skipped in diff scope — run a repository audit for cross-file clone discovery"
    fi

    # =========================================================================
    # OUTDATED DEPENDENCIES
    # =========================================================================

    # Dependency freshness is inherently repository-wide: every installed version
    # can be outdated regardless of this diff. Keep it in repository mode instead
    # of flooding a feature audit with unrelated upgrade work.
    if [ "$AUDIT_SCOPE_MODE" = "repository" ]; then
      # 4a. Outdated - TypeScript/JS
      [ -f package.json ] && {
        case "$(detect_package_manager)" in
          bun) bun outdated 2>&1 || report_tool_status "$?" ;;
          npm) npm outdated 2>&1 || report_tool_status "$?" ;;
          pnpm) pnpm outdated 2>&1 || report_tool_status "$?" ;;
          yarn) run_yarn_outdated_check ;;
          *) echo "Skipping outdated JavaScript dependencies: unsupported package manager" ;;
        esac
      } || echo "Skipping outdated JavaScript dependencies: no package.json; skip JavaScript package checks"

      # 4b. Outdated - Python-specific checks (uv > poetry > pipenv > pip)
      if [ -n "$PYTHON_AUDIT_DIRS" ]; then
        while IFS= read -r project_dir; do
          [ -n "$project_dir" ] || continue
          echo "Python outdated dependencies — $project_dir"
          run_python_outdated_check "$project_dir"
        done << EOF
$PYTHON_AUDIT_DIRS
EOF
      fi

      # 4c. Outdated - Go-specific checks
      if [ -n "$GO_MODULE_DIRS" ]; then
        while IFS= read -r module_dir; do
          [ -n "$module_dir" ] || continue
          echo "Go outdated dependencies — $module_dir"
          (cd "$module_dir" && (go list -m -u all 2>&1 | grep '\[' || echo "All Go modules up to date"))
        done << EOF
$GO_MODULE_DIRS
EOF
      fi

      # 4d. Outdated - Rust-specific checks
      if [ -n "$RUST_CRATE_DIRS" ]; then
        while IFS= read -r crate_dir; do
          [ -n "$crate_dir" ] || continue
          echo "Rust outdated dependencies — $crate_dir"
          (cd "$crate_dir" && cargo update --dry-run 2>&1) || report_tool_status "$?"
        done << EOF
$RUST_CRATE_DIRS
EOF
      fi
    elif [ "$AUDIT_HAS_CODE_OR_MANIFEST_CHANGE" = true ]; then
      echo "Dependency freshness: skipped in diff scope — run a repository audit for upgrade discovery"
    fi
  fi

  # 5. Deterministic ARCHITECTURE.md / paths.architecture broken-link verification
  ARCH_TARGET="$(bun "$hooks/resolve-namespace-root.ts" "$PROJECT_DIR" architecture ARCHITECTURE.md 2> /dev/null)"
  [ -n "$ARCH_TARGET" ] && [ -e "$ARCH_TARGET" ] || ARCH_TARGET="$PROJECT_DIR/ARCHITECTURE.md"
  if [ -e "$ARCH_TARGET" ]; then
    ARCH_FILES=""
    if [ -d "$ARCH_TARGET" ]; then
      ARCH_FILES="$(find "$ARCH_TARGET" -maxdepth 1 -type f -name '*.md' ! -name 'README.md' -print 2> /dev/null)"
    elif [ -f "$ARCH_TARGET" ]; then
      ARCH_FILES="$ARCH_TARGET"
    fi
    while IFS= read -r arch_doc; do
      [ -n "$arch_doc" ] && [ -f "$arch_doc" ] || continue
      arch_dir="$(dirname "$arch_doc")"
      arch_rel="${arch_doc#"$PROJECT_DIR"/}"
      sed 's/<!--.*-->//g; /<!--/,/-->/d' "$arch_doc" \
        | grep -oE '\]\([^)#[:space:]]+' \
        | sed 's/^](//' \
        | grep -vE '^(https?:|mailto:|file:)' \
        | sort -u \
        | while IFS= read -r link_target; do
          [ -n "$link_target" ] || continue
          if [ ! -e "$arch_dir/$link_target" ] && [ ! -e "$PROJECT_DIR/$link_target" ]; then
            echo "Architecture broken path: $arch_rel -> $link_target"
          fi
        done
    done << EOF
$ARCH_FILES
EOF
  fi
  exit 0
fi

if [ "$1" = "learnings" ]; then
  NS_ROOT="$(bun "$hooks/resolve-namespace-root.ts" "$PROJECT_DIR")" || exit $?

  learning_is_in_audit_scope() {
    [ "$AUDIT_SCOPE_MODE" = "repository" ] && return 0
    learning_path="${1#"$PROJECT_DIR"/}"
    audit_scope_path_changed "$learning_path"
  }

  if [ -d "$NS_ROOT/learnings" ]; then
    for f in "$NS_ROOT"/learnings/*.md; do
      [ -e "$f" ] || continue
      [ "$(basename "$f")" = "INDEX.md" ] && continue
      learning_is_in_audit_scope "$f" || continue
      line3=$(sed -n '3p' "$f")
      case "$line3" in
        Covers:*) ;;
        *) echo "[W006] Missing Covers: line on line 3 — $f" ;;
      esac
    done
  fi
  exit 0
fi

if [ "$1" = "principles" ]; then
  # principle-trace-check — E010 objective trace integrity only.
  TICKET_PATH="$(bun "$hooks/resolve-verify-ticket.ts" "$PROJECT_DIR")"
  ticket_status=$?
  if [ "$ticket_status" -ne 0 ]; then
    exit "$ticket_status"
  fi
  if [ -n "$TICKET_PATH" ]; then
    PLAN_PATH="$(dirname "$TICKET_PATH")/impl-plan.md"
    [ ! -f "$PLAN_PATH" ] || bun "$hooks/audit-principle-trace.ts" "$PROJECT_DIR" "$PLAN_PATH" || exit $?
  fi
  exit 0
fi

if [ "$1" = "domains" ]; then
  # domain-docs-check — read-only reconciliation of the namespace domain docs.
  # Report empty documents and unresolved references without changing them.
  # Resolve the namespace root (honors config paths.projectRoot in real runs).
  # Fall back on directory existence — robust when the resolver hook is absent.
  NS_ROOT="$(bun "$hooks/resolve-namespace-root.ts" "$PROJECT_DIR" 2> /dev/null)"
  [ -d "$NS_ROOT" ] || {
    if [ -d "$PROJECT_DIR/.project" ]; then NS_ROOT="$PROJECT_DIR/.project"; else NS_ROOT="$PROJECT_DIR/.safeword-project"; fi
  }
  PERSONAS_FILE="$(bun "$hooks/resolve-namespace-root.ts" "$PROJECT_DIR" personas personas.md 2> /dev/null)"
  SURFACES_FILE="$(bun "$hooks/resolve-namespace-root.ts" "$PROJECT_DIR" surfaces surfaces.md 2> /dev/null)"
  GLOSSARY_FILE="$(bun "$hooks/resolve-namespace-root.ts" "$PROJECT_DIR" glossary glossary.md 2> /dev/null)"
  [ -n "$PERSONAS_FILE" ] || PERSONAS_FILE="$NS_ROOT/personas.md"
  [ -n "$SURFACES_FILE" ] || SURFACES_FILE="$NS_ROOT/surfaces.md"
  [ -n "$GLOSSARY_FILE" ] || GLOSSARY_FILE="$NS_ROOT/glossary.md"

  # A branch audit skips unrelated domain-doc corpus drift. Include configured
  # domain paths, whose basenames need not be personas.md/surfaces.md/glossary.md.
  if [ "$AUDIT_SCOPE_MODE" = "diff" ] && ! audit_scope_has_review_path_matching '(^|/)(personas|surfaces|glossary)\.md$|\.feature$|(^|/)spec\.md$'; then
    domain_path_changed=false
    for configured_domain_file in "$PERSONAS_FILE" "$SURFACES_FILE" "$GLOSSARY_FILE"; do
      configured_domain_path="${configured_domain_file#"$PROJECT_DIR"/}"
      audit_scope_path_changed "$configured_domain_path" && domain_path_changed=true
    done
    [ "$domain_path_changed" = true ] || exit 0
  fi

  # Single-source the HTML-comment strip used by every check below. Strips
  # same-line comments FIRST (`s/<!--.*-->//g`) then deletes multi-line comment
  # blocks (`/<!--/,/-->/d`): a POSIX range alone would treat a lone `<!-- x -->`
  # as an unclosed range and wipe every following line to EOF.
  # Line-based limitation (accepted): a `## ` heading that shares its line with a
  # multi-line comment OPENER (`## Foo <!-- note` … `-->`) is deleted with the
  # comment — well-formed markdown keeps headings on their own line, so this never
  # bites the real docs; pinned by a test so any change to it stays conscious.
  strip_html_comments='s/<!--.*-->//g; /<!--/,/-->/d'

  # Count `## ` entries OUTSIDE HTML comments — the scaffold's example headings
  # live inside its comment, so a verbatim scaffold counts as zero.
  domain_docs_entry_count() {
    sed "$strip_html_comments" "$dd_file" | grep -cE '^## '
  }

  # --- Emptiness (W008): a domain doc with no uncommented entries ---
  # In a diff audit, report only a changed domain doc. An unchanged empty scaffold
  # is existing debt, not a finding caused by an unrelated feature or spec change.
  for doc in personas surfaces glossary; do
    case "$doc" in
      personas) dd_file="$PERSONAS_FILE" ;;
      surfaces) dd_file="$SURFACES_FILE" ;;
      glossary) dd_file="$GLOSSARY_FILE" ;;
    esac
    [ -f "$dd_file" ] || continue
    domain_doc_path="${dd_file#"$PROJECT_DIR"/}"
    [ "$AUDIT_SCOPE_MODE" = "repository" ] || audit_scope_path_changed "$domain_doc_path" || continue
    if [ "$(domain_docs_entry_count)" -eq 0 ]; then
      echo "[W008] Empty domain doc: $doc.md — fill from packages/cli/templates/$doc-template.md (BDD intake references degrade until filled)"
    fi
  done

  # --- Surface drift (E008): @surface.<slug> tag referenced but undefined ---
  # Suppressed when surfaces.md is empty/absent — W008 already says "fill it".
  # Use the CLI's shared resolver: root, workspace, and configured feature lanes
  # Use the same package as the calling command.
  feature_directories() {
    "$SAFEWORD_RUNTIME" "$SAFEWORD_PLUGIN_CLI" feature-directories
  }
  surfaces_file="$SURFACES_FILE"
  dd_file="$surfaces_file"
  surfaces_path="${surfaces_file#"$PROJECT_DIR"/}"
  if [ "$AUDIT_SCOPE_MODE" = "repository" ] || audit_scope_path_changed "$surfaces_path"; then
    if ! FEATURE_DIRECTORIES="$(feature_directories 2> /dev/null)"; then
      echo "[W009] Feature-directory resolver unavailable; E008 scanned root features/ only"
      FEATURE_DIRECTORIES="$PROJECT_DIR/features"
    fi
    SURFACE_FEATURE_FILES="$(printf '%s\n' "$FEATURE_DIRECTORIES" | while IFS= read -r features_directory; do
      [ -d "$features_directory" ] && find "$features_directory" -type f -name '*.feature' -print
    done)"
  else
    SURFACE_FEATURE_FILES="$(audit_scope_files_matching '\.feature$' | while IFS= read -r feature_path; do
      printf '%s/%s\n' "$PROJECT_DIR" "$feature_path"
    done)"
  fi
  if [ -f "$surfaces_file" ] && [ "$(domain_docs_entry_count)" -gt 0 ] && [ -n "$SURFACE_FEATURE_FILES" ]; then
    # Defined slugs: slugify each uncommented `## ` heading. Portable casing via
    # `tr` — BSD/macOS sed lacks `\L`.
    defined_slugs="$(sed "$strip_html_comments" "$surfaces_file" | grep -E '^## ' | sed 's/^## //' \
      | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9][^a-z0-9]*/-/g; s/^-//; s/-$//')"
    # Referenced slugs: @surface.<slug> on Gherkin tag lines only (line starts
    # with @), so a slug mentioned in step prose is not a reference.
    referenced_slugs="$(printf '%s\n' "$SURFACE_FEATURE_FILES" | while IFS= read -r feature_file; do
      [ -f "$feature_file" ] && grep -hE '^[[:space:]]*@' "$feature_file" 2> /dev/null
    done | grep -oE '@surface\.[a-z0-9-]+' | sed 's/^@surface\.//' | sort -u)"
    for slug in $referenced_slugs; do
      if ! printf '%s\n' "$defined_slugs" | grep -qxF "$slug"; then
        echo "[E008] Surface drift: @surface.$slug referenced in features/ but no matching entry in surfaces.md"
      fi
    done
  fi

  # --- Persona drift (E009): spec **Persona:** code referenced but undefined ---
  # Spec lines only, comment-stripped (feature lineage tags carry ticket-ids, not
  # personas). Suppressed when personas.md is empty/absent.
  personas_file="$PERSONAS_FILE"
  tickets_dir="$NS_ROOT/tickets"
  dd_file="$personas_file"
  personas_path="${personas_file#"$PROJECT_DIR"/}"
  if [ "$AUDIT_SCOPE_MODE" = "repository" ] || audit_scope_path_changed "$personas_path"; then
    PERSONA_SPEC_FILES="$(find "$tickets_dir" -type f -name spec.md -print 2> /dev/null)"
  else
    PERSONA_SPEC_FILES="$(audit_scope_files_matching '(^|/)spec\.md$' | while IFS= read -r spec_path; do
      printf '%s/%s\n' "$PROJECT_DIR" "$spec_path"
    done)"
  fi
  if [ -f "$personas_file" ] && [ "$(domain_docs_entry_count)" -gt 0 ] && [ -n "$PERSONA_SPEC_FILES" ]; then
    # Referenced codes: (CODE) from spec **Persona:** lines, comments stripped.
    referenced_codes="$(printf '%s\n' "$PERSONA_SPEC_FILES" | while IFS= read -r spec_file; do
      [ -f "$spec_file" ] && sed "$strip_html_comments" "$spec_file"
    done 2> /dev/null | grep -E '^\*\*Persona:\*\*' | grep -oE '\([A-Z][A-Z0-9]{1,5}\)' | tr -d '()' | sort -u)"
    for code in $referenced_codes; do
      echo "Persona reference: $code"
    done
  fi
  exit 0
fi

exit 2
