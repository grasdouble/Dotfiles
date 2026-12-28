#!/usr/bin/env bats

load 'test_helper'

setup() {
    TEST_ROOT="$(mktemp -d)"
    export FAKE_OMP_AGENT_DIR="${TEST_ROOT}/agent"
    mkdir -p "${TEST_ROOT}/bin" "$FAKE_OMP_AGENT_DIR"
    cat > "${TEST_ROOT}/bin/omp" <<'EOF'
#!/usr/bin/env bash
[[ "$1" == config && "$2" == path ]] || exit 2
printf '%s\n' "$FAKE_OMP_AGENT_DIR"
EOF
    chmod +x "${TEST_ROOT}/bin/omp"
    PATH="${TEST_ROOT}/bin:${PATH}"
    ln -s "$REPO_ROOT/config/omp/config.yml" "${FAKE_OMP_AGENT_DIR}/config.yml"
}

use_professional_config() {
    ln -sf "$REPO_ROOT/config/omp/config.professional.yml" "${FAKE_OMP_AGENT_DIR}/config.yml"
}

teardown() {
    rm -rf "$TEST_ROOT"
}

@test "links the OMP extension idempotently to the active agent directory" {
    run "$REPO_ROOT/lib/programs/omp/scripts/link_extension.sh"
    [ "$status" -eq 0 ]
    local target="${FAKE_OMP_AGENT_DIR}/extensions/dotfiles-info.ts"
    [ -L "$target" ]
    [ "$target" -ef "$REPO_ROOT/config/omp/extensions/dotfiles-info.ts" ]
    local system_prompt="${FAKE_OMP_AGENT_DIR}/APPEND_SYSTEM.md"
    [ -L "$system_prompt" ]
    [ "$system_prompt" -ef "$REPO_ROOT/config/omp/APPEND_SYSTEM.md" ]
    local models="${FAKE_OMP_AGENT_DIR}/models.yml"
    [ -L "$models" ]
    [ "$models" -ef "$REPO_ROOT/config/omp/models.yml" ]

    run "$REPO_ROOT/lib/programs/omp/scripts/link_extension.sh"
    [ "$status" -eq 0 ]
    [[ "$output" == *"already linked"* ]] || return 1
    [ "$system_prompt" -ef "$REPO_ROOT/config/omp/APPEND_SYSTEM.md" ]
    [ "$models" -ef "$REPO_ROOT/config/omp/models.yml" ]
}

@test "replaces a model providers file identical to the repository one" {
    local target="${FAKE_OMP_AGENT_DIR}/models.yml"
    cp "$REPO_ROOT/config/omp/models.yml" "$target"

    run "$REPO_ROOT/lib/programs/omp/scripts/link_extension.sh"
    [ "$status" -eq 0 ]
    [ -L "$target" ]
    [ "$target" -ef "$REPO_ROOT/config/omp/models.yml" ]
}

@test "does not replace a different model providers file" {
    local target="${FAKE_OMP_AGENT_DIR}/models.yml"
    printf 'local providers\n' > "$target"

    run "$REPO_ROOT/lib/programs/omp/scripts/link_extension.sh"
    [ "$status" -ne 0 ]
    [[ "$output" == *"leaving it untouched"* ]] || return 1
    [ ! -L "$target" ]
    [ "$(<"$target")" = "local providers" ]
}

@test "does not shadow a legacy model providers file" {
    local legacy
    for legacy in models.yaml models.json; do
        printf 'local providers\n' > "${FAKE_OMP_AGENT_DIR}/${legacy}"

        run "$REPO_ROOT/lib/programs/omp/scripts/link_extension.sh"
        [ "$status" -ne 0 ] || return 1
        [[ "$output" == *"leaving it untouched"* ]] || return 1
        [ ! -e "${FAKE_OMP_AGENT_DIR}/models.yml" ] || return 1
        rm "${FAKE_OMP_AGENT_DIR}/${legacy}"
    done
}

@test "switches the model providers file with the linked config" {
    run "$REPO_ROOT/lib/programs/omp/scripts/link_extension.sh"
    [ "$status" -eq 0 ]
    use_professional_config

    run "$REPO_ROOT/lib/programs/omp/scripts/link_extension.sh"
    [ "$status" -eq 0 ]
    [ "${FAKE_OMP_AGENT_DIR}/models.yml" -ef "$REPO_ROOT/config/omp/models.professional.yml" ]
}

@test "lists the plugins of the linked profile" {
    local repo="${TEST_ROOT}/repo"
    mkdir -p "${repo}/lib/programs/omp" "${repo}/config/omp"
    cp -R "$REPO_ROOT/lib/programs/omp/scripts" "${repo}/lib/programs/omp/"
    touch "${repo}/config/omp/config.yml" "${repo}/config/omp/config.professional.yml"
    printf 'personal-plugin@1.0.0\n' > "${repo}/config/omp/plugins.txt"
    printf 'professional-plugin@1.0.0\n' > "${repo}/config/omp/plugins.professional.txt"

    ln -sf "${repo}/config/omp/config.yml" "${FAKE_OMP_AGENT_DIR}/config.yml"
    run "${repo}/lib/programs/omp/scripts/sync_plugins.sh" --dry-run
    [ "$status" -eq 0 ]
    [ "$output" = "[DRY-RUN] omp plugin install personal-plugin@1.0.0" ]

    ln -sf "${repo}/config/omp/config.professional.yml" "${FAKE_OMP_AGENT_DIR}/config.yml"
    run "${repo}/lib/programs/omp/scripts/sync_plugins.sh" --dry-run
    [ "$status" -eq 0 ]
    [ "$output" = "[DRY-RUN] omp plugin install professional-plugin@1.0.0" ]
}

@test "requires a linked repository config" {
    rm "${FAKE_OMP_AGENT_DIR}/config.yml"

    local script
    for script in link_extension.sh sync_plugins.sh; do
        run "$REPO_ROOT/lib/programs/omp/scripts/$script"
        [ "$status" -ne 0 ] || return 1
        [[ "$output" == *"link_config.sh"* ]] || return 1
    done
    [ ! -e "${FAKE_OMP_AGENT_DIR}/models.yml" ]
}

@test "does not replace an existing OMP extension" {
    local target="${FAKE_OMP_AGENT_DIR}/extensions/dotfiles-info.ts"
    mkdir -p "$(dirname "$target")"
    printf 'local extension\n' > "$target"

    run "$REPO_ROOT/lib/programs/omp/scripts/link_extension.sh"
    [ "$status" -ne 0 ]
    [[ "$output" == *"leaving it untouched"* ]] || return 1
    [ "$(<"$target")" = "local extension" ]
}
@test "does not replace an existing OMP system prompt" {
    local target="${FAKE_OMP_AGENT_DIR}/APPEND_SYSTEM.md"
    printf 'local system prompt\n' > "$target"

    run "$REPO_ROOT/lib/programs/omp/scripts/link_extension.sh"
    [ "$status" -ne 0 ]
    [[ "$output" == *"leaving it untouched"* ]] || return 1
    [ "$(<"$target")" = "local system prompt" ]
}

