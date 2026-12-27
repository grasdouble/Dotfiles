#!/usr/bin/env bats
# shellcheck disable=SC2034  # Globals are used by the sourced modules.
# install_dryrun.bats — Tests for brew_install() and installXxx() in dry-run mode
# Groups E and F

load 'test_helper'

setup() {
    DRY_RUN=true
    INSTALL_RESULTS=()
    numberStep=12
    step=0
    LOG_FILE=/dev/null
}

# ── Group E: brew_install dry-run ──────────────────────────────────────────

@test "E1: brew_install in dry-run prints [DRY-RUN] and does NOT call brew" {
    # stub 'brew' to fail loudly if called
    brew() { echo "BREW_CALLED"; return 1; }
    export -f brew

    run brew_install git
    [ "$status" -eq 0 ]
    [[ "$output" == *"[DRY-RUN]"* ]] || return 1
    [[ "$output" != *"BREW_CALLED"* ]] || return 1
}

@test "E2: brew_install in dry-run includes the package name in output" {
    brew() { return 0; }
    export -f brew

    run brew_install visual-studio-code
    [[ "$output" == *"visual-studio-code"* ]] || return 1
}

# ── Group F: installXxx dry-run — representative functions ────────────────

@test "F1: installBrew dry-run tracks 'ok' and never calls Homebrew installer" {
    curl() { echo "CURL_CALLED"; return 1; }
    export -f curl

    # Call directly (not via `run`) so INSTALL_RESULTS is visible in this shell
    installBrew
    [[ "${INSTALL_RESULTS[0]}" == "ok|Brew" ]] || return 1
}

@test "F2: installGit dry-run tracks 'ok' without prompting for user input" {
    installGit
    [[ "${INSTALL_RESULTS[0]}" == "ok|Git" ]] || return 1
}

@test "F3: installZsh dry-run tracks 'ok' without touching the filesystem" {
    installZsh
    [[ "${INSTALL_RESULTS[0]}" == "ok|Zsh" ]] || return 1
}

@test "F4: installAsdf dry-run tracks 'ok'" {
    installAsdf
    [[ "${INSTALL_RESULTS[0]}" == "ok|ASDF" ]] || return 1
}

@test "F6: installer and update counters succeed from zero under errexit" {
    run bash -ec '
        source "$1"
        DRY_RUN=true
        step=0
        numberStep=12
        LOG_FILE=/dev/null
        INSTALL_RESULTS=()
        for installer in installBrew installGit installZsh installAsdf updateNonBrew; do
            "$installer"
            ((step > 0)) || exit 1
            step=0
        done
    ' _ "${REPO_ROOT}/main.sh"
    [ "$status" -eq 0 ]
}

@test "F5: core command dry-run installs only base prerequisites" {
    local args
    for args in "core --dry-run" "--dry-run"; do
        # shellcheck disable=SC2086  # Split into separate arguments.
        run env TERM=dumb bash "${REPO_ROOT}/main.sh" $args < /dev/null
        [ "$status" -eq 0 ]
        [[ "$output" == *"Would install 4 component(s)"* ]] || return 1
        [[ "$output" == *"4 installed"* ]] || return 1
    done
    [ -z "$(ls -A "$HOME")" ]
}


@test "U1: updateNonBrew dry-run does not invoke update commands" {
    git() { echo "GIT_CALLED"; return 1; }
    asdf() { echo "ASDF_CALLED"; return 1; }
    nvim() { echo "NVIM_CALLED"; return 1; }
    curl() { echo "CURL_CALLED"; return 1; }
    DRY_RUN=true

    run updateNonBrew
    [ "$status" -eq 0 ]
    [[ "$output" == *"[DRY-RUN]"* ]] || return 1
    [[ "$output" != *"_CALLED"* ]] || return 1
}
