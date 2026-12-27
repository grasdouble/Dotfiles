#!/usr/bin/env bats
# bootstrap.bats — Tests for bootstrap.sh logic that does NOT require network
# Group I
#
# bootstrap.sh is NOT sourced (it uses set -e and calls git/bash directly).
# We test it by running it as a subprocess with stubbed external commands.

bats_require_minimum_version 1.5.0

REPO_ROOT="$(cd "$(dirname "${BATS_TEST_FILENAME}")/.." && pwd)"
BOOTSTRAP="${REPO_ROOT}/bootstrap.sh"

# ── Group I: bootstrap.sh non-network logic ────────────────────────────────

@test "I1: bootstrap.sh exits 1 and prints [ERROR] when git is not available" {
    # Create a temp empty dir to use as PATH, ensuring git is not found
    local empty_path
    empty_path=$(mktemp -d)

    # Run bootstrap with an empty PATH so git is not on PATH
    run /bin/bash -c "PATH='${empty_path}' /bin/bash '${BOOTSTRAP}'" < /dev/null 2>&1 || true

    rm -rf "$empty_path"

    # The script should mention git is required and exit non-zero
    [[ "$output" == *"git is required"* ]] || return 1
    [[ "$status" -ne 0 ]] || return 1
}

@test "I2: bootstrap.sh detects existing repo and runs git pull (no clone)" {
    local tmpdir
    tmpdir=$(mktemp -d)

    # Create a fake .git directory to simulate existing repo
    mkdir -p "${tmpdir}/.git"


    # Pipe empty stdin so the non-interactive path is taken (skips read prompt)
    run bash -c "
        git() {
            echo \"GIT:\$*\"
            # simulate successful pull
            return 0
        }
        bash() {
            echo \"BASH:\$*\"
            return 0
        }
        export -f git bash
        DEST='${tmpdir}'
        source '${BOOTSTRAP}'
    " < /dev/null 2>&1 || true

    # Should have called git pull, not git clone
    [[ "$output" == *"pulling latest"* || "$output" == *"GIT:-C"* || "$output" == *"pull"* ]] || return 1
    [[ "$output" != *"Cloning"* ]] || return 1

    rm -rf "$tmpdir"
}

@test "bootstrap installs dependencies when React is missing but Ink is present" {
    local tmpdir
    tmpdir=$(mktemp -d)
    mkdir -p "${tmpdir}/.git" "${tmpdir}/node_modules/ink"
    touch "${tmpdir}/package-lock.json"

    run bash -c "
        git() { return 0; }
        bash() { return 0; }
        node() { return 0; }
        npm() { echo \"NPM: \$*\"; }
        export -f git bash node npm
        DEST='${tmpdir}'
        source '${BOOTSTRAP}'
    " < /dev/null 2>&1

    [[ "$output" == *"NPM: ci"* ]] || return 1
    rm -rf "$tmpdir"
}

@test "I3: bootstrap rejects a non-empty destination without a git repository" {
    local tmpdir
    tmpdir=$(mktemp -d)
    mkdir -p "${tmpdir}/Dotfiles"
    touch "${tmpdir}/Dotfiles/keep.txt"

    run bash -c "cd '${tmpdir}' && printf '\\n' | bash '${BOOTSTRAP}'" 2>&1

    [[ "$output" == *"Destination already exists"* ]] || return 1
    [ "$status" -ne 0 ]
    [ -f "${tmpdir}/Dotfiles/keep.txt" ]
    rm -rf "$tmpdir"
}

@test "a new destination is cloned from the public repository" {
    run bash -c "
        git() { echo \"GIT:\$*\"; }
        bash() { echo \"BASH:\$*\"; }
        export -f git bash
        DEST='${BATS_TEST_TMPDIR}/new'
        source '${BOOTSTRAP}'
    " < /dev/null
    [ "$status" -eq 0 ]
    [[ "$output" == *"GIT:clone https://github.com/grasdouble/Dotfiles.git ${BATS_TEST_TMPDIR}/new"* ]] || return 1
    [[ "$output" == *"BASH:${BATS_TEST_TMPDIR}/new/main.sh core"* ]] || return 1
}

@test "a failed pull stops and never suggests discarding local changes" {
    mkdir -p "${BATS_TEST_TMPDIR}/repo/.git"
    run bash -c "
        git() { return 1; }
        bash() { echo BASH_CALLED; }
        export -f git bash
        DEST='${BATS_TEST_TMPDIR}/repo'
        source '${BOOTSTRAP}'
    " < /dev/null
    [ "$status" -eq 1 ]
    [[ "$output" == *"git stash"* ]] || return 1
    [[ "$output" != *"reset --hard"* ]] || return 1
    [[ "$output" != *"BASH_CALLED"* ]] || return 1
}
