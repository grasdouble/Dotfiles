#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
# shellcheck source=profile.sh
source "${repo_root}/lib/programs/omp/scripts/profile.sh"
dry_run=false

usage() {
    printf 'Usage: %s [--dry-run]\n' "$0"
}

if [[ "$#" -gt 1 ]]; then
    usage >&2
    exit 2
fi
case "${1:-}" in
    "") ;;
    --dry-run) dry_run=true ;;
    -h|--help)
        usage
        exit 0
        ;;
    *)
        usage >&2
        exit 2
        ;;
esac

resolve_omp_profile || exit "$?"
manifest="${repo_root}/config/omp/plugins${profile_suffix}.txt"

if [[ ! -r "$manifest" ]]; then
    printf '[ERROR] OMP plugin manifest is missing or unreadable: %s\n' "$manifest" >&2
    exit 1
fi

found_plugin=false
while IFS= read -r spec || [[ -n "$spec" ]]; do
    spec="${spec%$'\r'}"
    spec="${spec#"${spec%%[![:space:]]*}"}"
    spec="${spec%"${spec##*[![:space:]]}"}"
    [[ -z "$spec" || "$spec" == \#* ]] && continue
    found_plugin=true

    if [[ "$dry_run" == true ]]; then
        printf '[DRY-RUN] omp plugin install %s\n' "$spec"
        continue
    fi
    if ! omp plugin install "$spec"; then
        printf '[ERROR] Could not install OMP plugin spec: %s\n' "$spec" >&2
        exit 1
    fi
done < "$manifest"

if [[ "$found_plugin" == false ]]; then
    printf 'No OMP plugins listed in %s\n' "$manifest"
fi
