#!/usr/bin/env bats
# core_setup.bats — Non-dry-run core setup against stubbed commands: Homebrew
# activation, Git identity, pinned ASDF runtimes, and failure reporting.

export BATS_TEST_TIMEOUT=60

load 'test_helper'

setup() {
    setup_core_sandbox
    check_prerequisites() { :; }
}

set_git_identity() {
    git config --global user.name 'Existing User'
    git config --global user.email 'existing@example.invalid'
}

# ── Whole flow ─────────────────────────────────────────────────────────────

@test "core setup works when Homebrew is installed outside PATH during the run" {
    set_git_identity
    mv "${STUBS}/brew" "${STUBS}/hidden-brew"

    run main --profile=core < /dev/null
    [ "$status" -eq 0 ]
    [[ "$output" == *"Core setup complete"* ]] || return 1
    [[ "$output" == *"0 failed"* ]] || return 1
    grep -qx 'brew install asdf' "$CALLS"
    grep -qx 'asdf install nodejs .*' "$CALLS"
}

@test "main uses a Homebrew that is installed but not on PATH" {
    set_git_identity
    mkdir -p "${HOME}/homebrew/bin"
    mv "${STUBS}/brew" "${HOME}/homebrew/bin/brew"

    run main --git < /dev/null
    [ "$status" -eq 0 ]
    grep -qx 'brew install git' "$CALLS"
}

@test "a failed Homebrew download fails core setup" {
    set_git_identity
    rm "${STUBS}/brew"
    export FAIL="curl:homebrew"

    run main --profile=core < /dev/null
    [ "$status" -eq 1 ]
    [[ "$output" == *"Brew"*"(failed)"* ]] || return 1
    [[ "$output" == *"4 failed"* ]] || return 1
    [[ "$output" != *"Core setup complete"* ]] || return 1
}

@test "one failed component is reported while the others still run" {
    set_git_identity
    export FAIL="asdf:java"

    run main --profile=core < /dev/null
    [ "$status" -eq 1 ]
    [[ "$output" == *"ASDF"*"(failed)"* ]] || return 1
    [[ "$output" == *"1 failed"* ]] || return 1
    grep -q '^asdf install pnpm ' "$CALLS"
}

@test "running core setup twice neither reinstalls formulae nor edits ~/.zshrc again" {
    set_git_identity
    run main --profile=core < /dev/null
    [ "$status" -eq 0 ]
    cp "${HOME}/.zshrc" "${BATS_TEST_TMPDIR}/zshrc"
    : > "$CALLS"

    run main --profile=core < /dev/null
    [ "$status" -eq 0 ]
    run grep -E '^brew (re)?install|^git fetch ohmyzsh' "$CALLS"
    [ "$status" -eq 1 ]
    cmp "${HOME}/.zshrc" "${BATS_TEST_TMPDIR}/zshrc"
    run find "$HOME" -name '*.pre-dotfiles.*' -newer "${BATS_TEST_TMPDIR}/zshrc"
    [ -z "$output" ]
}

@test "a run is logged under LOG_DIR and a dry run is not" {
    set_git_identity
    run main --git --dry-run
    [ "$status" -eq 0 ]
    [ ! -e "$LOG_DIR" ]

    run main --git < /dev/null
    [ "$status" -eq 0 ]
    [ "$(find "$LOG_DIR" -name 'install-*.log' | wc -l)" -eq 1 ]
}

@test "main.sh writes logs to the LOG_DIR given by the caller" {
    set_git_identity
    touch "${STATE}/git"

    run env LOG_DIR="${BATS_TEST_TMPDIR}/custom-logs" /bin/bash "${REPO_ROOT}/main.sh" --git < /dev/null
    [ "$status" -eq 0 ]
    [ "$(find "${BATS_TEST_TMPDIR}/custom-logs" -name 'install-*.log' | wc -l)" -eq 1 ]
    [ ! -e "${HOME}/.dotfiles-logs" ]
}

# ── Git ────────────────────────────────────────────────────────────────────

@test "installGit keeps an existing global identity without prompting" {
    set_git_identity

    run installGit < /dev/null
    [ "$status" -eq 0 ]
    [ "$(git config --global user.name)" = 'Existing User' ]
    [ "$(git config --global user.email)" = 'existing@example.invalid' ]
}

@test "installGit prompts only for the missing value and rejects an empty answer" {
    git config --global user.name 'Existing User'

    run installGit <<< $'\nnew@example.invalid'
    [ "$status" -eq 0 ]
    [[ "$output" == *"cannot be empty"* ]] || return 1
    [ "$(git config --global user.name)" = 'Existing User' ]
    [ "$(git config --global user.email)" = 'new@example.invalid' ]
}

@test "installGit recommends the GitHub noreply address when it prompts for the email" {
    git config --global user.name 'Existing User'

    run installGit <<< 'new@example.invalid'
    [ "$status" -eq 0 ]
    [[ "$output" == *"users.noreply.github.com"* ]] || return 1
    [[ "$output" == *"https://github.com/settings/emails"* ]] || return 1
}

@test "installGit does not show the noreply recommendation when the email exists" {
    set_git_identity

    run installGit < /dev/null
    [ "$status" -eq 0 ]
    [[ "$output" != *"noreply"* ]] || return 1
}

@test "installGit fails instead of looping when input ends" {
    run installGit < /dev/null
    [ "$status" -eq 1 ]
    [[ "$output" == *"git config --global user.name"* ]] || return 1
}

@test "installGit fails when Homebrew cannot install git, even with a system git" {
    set_git_identity
    export FAIL="brew:git"
    run installGit < /dev/null
    [ "$status" -eq 1 ]
}

# ── ASDF ───────────────────────────────────────────────────────────────────

@test "installAsdf installs exactly the pinned versions and leaves the pins untouched" {
    local pins="${DOTFILE_PATH}/config/asdf/tool-versions"
    printf 'nodejs 20.1.0\n# comment\n\nyarn 1.22.22\npnpm 9.0.0' > "$pins"
    cp "$pins" "${BATS_TEST_TMPDIR}/pins"

    installAsdf
    [ "${INSTALL_RESULTS[0]}" = "ok|ASDF" ]
    [ "$(grep '^asdf install' "$CALLS")" = $'asdf install nodejs 20.1.0\nasdf install yarn 1.22.22\nasdf install pnpm 9.0.0' ]
    cmp "$pins" "${BATS_TEST_TMPDIR}/pins"
    [ "${HOME}/.tool-versions" -ef "$pins" ]
}

@test "installAsdf adds only missing plugins" {
    export ASDF_PLUGINS="nodejs java"
    installAsdf
    run grep '^git fetch asdf-' "$CALLS"
    [[ "$output" != *nodejs* && "$output" != *java* ]] || return 1
    [[ "$output" == *pnpm* && "$output" == *python* ]] || return 1
    [ -d "${HOME}/.asdf/plugins/pnpm" ]
}

@test "installAsdf reports a plugin without a pinned commit" {
    echo 'ruby 3.4.1' >> "${DOTFILE_PATH}/config/asdf/tool-versions"
    run installAsdf
    [ "$status" -eq 1 ]
    [[ "$output" == *"No commit is pinned for asdf-ruby"* ]] || return 1
}

@test "installAsdf installs gnupg for the yarn plugin when gpg is missing" {
    rm "${STUBS}/gpg"
    installAsdf
    grep -qx 'brew install gnupg' "$CALLS"
}
