# shellcheck shell=bash
# Requires repo_root. Sets agent_dir and profile_suffix ("" or ".professional")
# from the repository config that the active OMP config.yml links to.
resolve_omp_profile() {
    if ! command -v omp >/dev/null 2>&1; then
        printf '[ERROR] omp is required to locate its active config directory.\n' >&2
        return 127
    fi
    if ! agent_dir="$(omp config path)" || [[ -z "$agent_dir" ]]; then
        printf '[ERROR] Could not resolve the active OMP config directory.\n' >&2
        return 1
    fi

    local config_path="${agent_dir%/}/config.yml"
    if [[ "$config_path" -ef "${repo_root}/config/omp/config.yml" ]]; then
        profile_suffix=""
    elif [[ "$config_path" -ef "${repo_root}/config/omp/config.professional.yml" ]]; then
        profile_suffix=".professional"
    else
        printf '[ERROR] No repository OMP config is linked. Run lib/programs/omp/scripts/link_config.sh first.\n' >&2
        return 1
    fi
}
