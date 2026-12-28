#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
repo_extension="${repo_root}/config/omp/extensions/dotfiles-info.ts"
repo_system_prompt="${repo_root}/config/omp/APPEND_SYSTEM.md"
# shellcheck source=profile.sh
source "${repo_root}/lib/programs/omp/scripts/profile.sh"

if [[ ! -r "$repo_extension" ]]; then
    printf '[ERROR] OMP extension is missing or unreadable: %s\n' "$repo_extension" >&2
    exit 1
fi
if [[ ! -r "$repo_system_prompt" ]]; then
    printf '[ERROR] OMP system prompt is missing or unreadable: %s\n' "$repo_system_prompt" >&2
    exit 1
fi
resolve_omp_profile || exit "$?"
repo_models="${repo_root}/config/omp/models${profile_suffix}.yml"
if [[ ! -r "$repo_models" ]]; then
    printf '[ERROR] OMP model providers file is missing or unreadable: %s\n' "$repo_models" >&2
    exit 1
fi

extension_dir="${agent_dir%/}/extensions"
target="${extension_dir}/dotfiles-info.ts"
mkdir -p "$extension_dir"

if [[ -L "$target" ]]; then
    if [[ "$target" -ef "$repo_extension" ]]; then
        printf 'OMP extension already linked to %s\n' "$repo_extension"
    else
        printf '[ERROR] Existing OMP extension symlink points elsewhere; leaving it untouched: %s\n' "$target" >&2
        exit 1
    fi
elif [[ -e "$target" ]]; then
    printf '[ERROR] OMP extension path already exists; leaving it untouched: %s\n' "$target" >&2
    exit 1
else
    ln -s "$repo_extension" "$target"
    printf 'Linked OMP extension to %s\n' "$repo_extension"
fi

system_prompt_target="${agent_dir%/}/APPEND_SYSTEM.md"
if [[ -L "$system_prompt_target" ]]; then
    if [[ "$system_prompt_target" -ef "$repo_system_prompt" ]]; then
        printf 'OMP system prompt already linked to %s\n' "$repo_system_prompt"
    else
        printf '[ERROR] Existing OMP system prompt symlink points elsewhere; leaving it untouched: %s\n' "$system_prompt_target" >&2
        exit 1
    fi
elif [[ -e "$system_prompt_target" ]]; then
    printf '[ERROR] OMP system prompt path already exists; leaving it untouched: %s\n' "$system_prompt_target" >&2
    exit 1
else
    ln -s "$repo_system_prompt" "$system_prompt_target"
    printf 'Linked OMP system prompt to %s\n' "$repo_system_prompt"
fi

models_target="${agent_dir%/}/models.yml"
if [[ -L "$models_target" ]]; then
    if [[ "$models_target" -ef "$repo_models" ]]; then
        printf 'OMP model providers already linked to %s\n' "$repo_models"
    elif [[ "$models_target" -ef "${repo_root}/config/omp/models.yml" \
        || "$models_target" -ef "${repo_root}/config/omp/models.professional.yml" ]]; then
        ln -sf "$repo_models" "$models_target"
        printf 'Switched OMP model providers to %s\n' "$repo_models"
    else
        printf '[ERROR] Existing OMP model providers symlink points elsewhere; leaving it untouched: %s\n' "$models_target" >&2
        exit 1
    fi
elif [[ -f "$models_target" ]] && cmp -s "$models_target" "$repo_models"; then
    # Same bytes as the repository file: nothing to preserve.
    ln -sf "$repo_models" "$models_target"
    printf 'Linked OMP model providers to %s\n' "$repo_models"
elif [[ -e "$models_target" ]]; then
    printf '[ERROR] OMP model providers path already exists; leaving it untouched: %s\n' "$models_target" >&2
    exit 1
else
    # A new models.yml would take precedence over these files and hide their providers.
    for legacy_models in "${agent_dir%/}/models.yaml" "${agent_dir%/}/models.json"; do
        if [[ -e "$legacy_models" || -L "$legacy_models" ]]; then
            printf '[ERROR] Existing OMP model providers file; leaving it untouched: %s\n' "$legacy_models" >&2
            exit 1
        fi
    done
    ln -s "$repo_models" "$models_target"
    printf 'Linked OMP model providers to %s\n' "$repo_models"
fi
