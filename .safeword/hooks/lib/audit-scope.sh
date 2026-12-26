#!/usr/bin/env bash
# Shared scope contract for /audit's separate Bash blocks.
# Source this file, then call audit_scope_initialize "$PROJECT_DIR".

audit_scope_initialize() {
  local project_dir="$1"
  local requested_base_ref="${SAFEWORD_AUDIT_BASE_REF:-}"

  AUDIT_SCOPE_REQUEST="${AUDIT_SCOPE_REQUEST:-diff}"
  AUDIT_SCOPE_MODE="repository"
  AUDIT_BASE_REF=""
  AUDIT_BASE_SHA=""
  AUDIT_CHANGED_FILES=""
  AUDIT_REFERENCE_ONLY_FILES=""
  AUDIT_STRUCTURAL_UNIT_CHANGES=""

  if [ "$AUDIT_SCOPE_REQUEST" != "repository" ]; then
    if [ -n "$requested_base_ref" ]; then
      if ! git -C "$project_dir" rev-parse --verify --quiet --end-of-options "$requested_base_ref^{commit}" > /dev/null; then
        echo "SAFEWORD_AUDIT_BASE_REF does not resolve to a Git commit: $requested_base_ref" >&2
        return 2
      fi
      AUDIT_BASE_REF="$requested_base_ref"
    elif git -C "$project_dir" rev-parse --verify --quiet "origin/HEAD^{commit}" > /dev/null; then
      AUDIT_BASE_REF="origin/HEAD"
    else
      local branch ref tip selected=""
      for branch in main master; do
        for ref in "origin/$branch" "$branch"; do
          tip="$(git -C "$project_dir" rev-parse --verify --quiet "$ref^{commit}")" || continue
          if [ -n "$selected" ] && [ "$selected" != "$tip" ]; then
            echo "Both main and master exist. Set SAFEWORD_AUDIT_BASE_REF to the branch this change started from." >&2
            return 2
          fi
          AUDIT_BASE_REF="${AUDIT_BASE_REF:-$ref}"
          selected="$tip"
          break
        done
      done
    fi
  fi

  if [ -n "$AUDIT_BASE_REF" ]; then
    AUDIT_SCOPE_MODE="diff"
    AUDIT_BASE_SHA="$(git -C "$project_dir" merge-base "$AUDIT_BASE_REF" HEAD)" || return 2
    # These are safe analyzer inputs: current paths that Git or the working tree
    # can still read. Deleted and type-changed paths are kept separately for
    # reference review because analyzers cannot safely consume them.
    AUDIT_CHANGED_FILES="$({
      git -C "$project_dir" diff --relative --name-only --diff-filter=ACMR --find-renames "$AUDIT_BASE_SHA"
      git -C "$project_dir" ls-files --others --exclude-standard
    } | LC_ALL=C sort -u)"
    AUDIT_REFERENCE_ONLY_FILES="$(git -C "$project_dir" diff --relative --name-only --diff-filter=DT "$AUDIT_BASE_SHA" | LC_ALL=C sort -u)"
    AUDIT_STRUCTURAL_UNIT_CHANGES="$(audit_compute_structural_unit_changes "$project_dir" "$AUDIT_BASE_SHA")"
  fi
}

audit_extract_structural_units() {
  awk -F'/' '
    NF >= 3 && ($1 == "packages" || $1 == "apps" || $1 == "services" || $1 == "crates") {
      if ($3 == "package.json" || $3 == "Cargo.toml" || $3 == "pyproject.toml" || $3 == "go.mod" || $3 == "src" || $3 == "cmd" || $3 == "internal" || $3 == "pkg") {
        print $1 "/" $2
      }
      if (NF >= 4 && ($3 == "src" || $3 == "cmd" || $3 == "internal" || $3 == "pkg")) {
        seg = $4; sub(/\..*$/, "", seg)
        if (seg != "") print $1 "/" $2 "/" $3 "/" seg
      }
      next
    }
    NF >= 2 && ($1 == "src" || $1 == "cmd" || $1 == "internal" || $1 == "pkg") {
      seg = $2; sub(/\..*$/, "", seg)
      if (seg != "") print $1 "/" seg
    }
  ' | LC_ALL=C sort -u
}

audit_compute_structural_unit_changes() {
  local project_dir="$1"
  local base_sha="$2"
  [ -n "$base_sha" ] || return 0
  local base_units current_units deleted_files
  base_units="$(git -C "$project_dir" ls-tree -r --name-only "$base_sha" 2> /dev/null | audit_extract_structural_units)"
  deleted_files="$(git -C "$project_dir" ls-files --deleted 2> /dev/null | LC_ALL=C sort -u)"
  current_units="$(
    git -C "$project_dir" ls-files --cached --others --exclude-standard 2> /dev/null \
      | LC_ALL=C sort -u \
      | (if [ -n "$deleted_files" ]; then grep -vxF "$deleted_files" || true; else cat; fi) \
      | audit_extract_structural_units
  )"
  {
    comm -13 <(printf '%s\n' "$base_units" | sed '/^$/d') <(printf '%s\n' "$current_units" | sed '/^$/d') | sed 's/^/+ /'
    comm -23 <(printf '%s\n' "$base_units" | sed '/^$/d') <(printf '%s\n' "$current_units" | sed '/^$/d') | sed 's/^/- /'
  }
}

audit_scope_print() {
  if [ "$AUDIT_SCOPE_MODE" = "repository" ]; then
    if [ "$AUDIT_SCOPE_REQUEST" = "repository" ]; then
      echo "Audit scope: repository (explicit user request; full audit retained)"
    else
      echo "Audit scope: repository (no default branch found)"
    fi
    return
  fi

  echo "Audit scope: $AUDIT_BASE_REF (merge base: $AUDIT_BASE_SHA)"
  if [ -n "$AUDIT_CHANGED_FILES" ]; then
    printf '%s\n' "$AUDIT_CHANGED_FILES" | sed 's/^/  - /'
  else
    echo "  - No added, copied, modified, renamed, or untracked files"
  fi
  if [ -n "$AUDIT_REFERENCE_ONLY_FILES" ]; then
    echo "Reference review scope:"
    printf '%s\n' "$AUDIT_REFERENCE_ONLY_FILES" | sed 's/^/  - /'
  fi
  if [ -n "$AUDIT_STRUCTURAL_UNIT_CHANGES" ]; then
    echo "Structural unit changes:"
    printf '%s\n' "$AUDIT_STRUCTURAL_UNIT_CHANGES" | sed 's/^/  /'
  fi
}

audit_scope_has_path_matching() {
  [ -n "$AUDIT_CHANGED_FILES" ] && printf '%s\n' "$AUDIT_CHANGED_FILES" | grep -Eq "$1"
}

audit_scope_files_matching() {
  [ -n "$AUDIT_CHANGED_FILES" ] && printf '%s\n' "$AUDIT_CHANGED_FILES" | grep -E "$1"
}

audit_scope_has_review_path_matching() {
  {
    printf '%s\n' "$AUDIT_CHANGED_FILES"
    printf '%s\n' "$AUDIT_REFERENCE_ONLY_FILES"
  } | grep -Eq "$1"
}

audit_scope_path_changed() {
  [ -n "$AUDIT_CHANGED_FILES" ] && printf '%s\n' "$AUDIT_CHANGED_FILES" | grep -qxF -- "$1"
}

audit_scope_dir_changed() {
  local scope_directory="${1#./}"
  [ "$scope_directory" = "." ] && [ -n "$AUDIT_CHANGED_FILES" ] && return 0
  while IFS= read -r scope_file; do
    case "$scope_file" in
      "$scope_directory"/*) return 0 ;;
    esac
  done << EOF
$AUDIT_CHANGED_FILES
EOF
  return 1
}

filter_audit_dirs_to_diff() {
  while IFS= read -r scope_dir; do
    [ -n "$scope_dir" ] || continue
    audit_scope_dir_changed "$scope_dir" && printf '%s\n' "$scope_dir"
  done
}
