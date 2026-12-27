#!/usr/bin/env bats
# omp_untrusted.bats — ompUntrusted launcher with stubbed omp and mktemp.

export BATS_TEST_TIMEOUT=60

load 'test_helper'

setup() {
    export REPO_ROOT CALLS="${BATS_TEST_TMPDIR}/calls" FAIL="" BACKUPS="${BATS_TEST_TMPDIR}/back ups"
    export STUBS="${BATS_TEST_TMPDIR}/bin"
    mkdir -p "$STUBS" "${BATS_TEST_TMPDIR}/data"
    echo data > "${BATS_TEST_TMPDIR}/data/portainer.db"
    tar czf "${BATS_TEST_TMPDIR}/good.tar.gz" -C "${BATS_TEST_TMPDIR}/data" .
    export ARCHIVE="${BATS_TEST_TMPDIR}/good.tar.gz" ANSWER=y PULLED=sha256:new RUNNING_DIGEST=sha256:old BINDINGS=""
    : > "$CALLS"
    printf '#!/bin/sh\nexit 0\n' > "${STUBS}/colima"
    cat > "${STUBS}/docker" <<'STUB'
#!/bin/bash
echo "docker $*" >> "$CALLS"
case "$*" in
    "image inspect"*image-old) echo "portainer@$RUNNING_DIGEST" ;;
    "image inspect"*) echo "portainer@$PULLED" ;;
    *State.Running*) echo true ;;
    *PortBindings*) printf '%b' "$BINDINGS" ;;
    *'{{.Image}}'*) echo image-old ;;
    inspect*) [[ "$FAIL" != missing ]] ;;
    buildx*) echo '  "digest": "sha256:new"' ;;
    pull*) [[ "$FAIL" != pull ]] ;;
    stop*) [[ "$FAIL" != stop ]] ;;
    run*) [[ "$FAIL" != run || "$*" != *"tar czf"* ]] ;;
    cp*) cp "$ARCHIVE" "$3"; [[ "$FAIL" != cp ]] ;;
esac
STUB
    chmod +x "$STUBS"/*
}

aliases() {
    PATH="${STUBS}:/usr/bin:/bin" /bin/zsh -fc \
        'source "$REPO_ROOT/config/zsh/zsh_aliases.zsh"; "$@"' zsh "$@"
}

setup_omp() {
    cat > "${STUBS}/omp" <<'STUB'
#!/bin/bash
{ pwd -P; ls -A | wc -l | tr -d ' '; echo "relay=$PI_BROWSER_RELAY"; printf '%s\n' "$@"; } > "$CALLS"
[[ -z "$LEAVE_FILE" ]] || echo notes > notes.md
exit "${OMP_STATUS:-0}"
STUB
    # macOS mktemp ignores TMPDIR without a template.
    printf '#!/bin/sh\nexec /usr/bin/mktemp -d "$TMPDIR/launch.XXXXXX"\n' > "${STUBS}/mktemp"
    chmod +x "${STUBS}/omp" "${STUBS}/mktemp"
    export DOTFILE_PATH="${BATS_TEST_TMPDIR}/dot files" TMPDIR="${BATS_TEST_TMPDIR}/tmp"
    export REPO="${BATS_TEST_TMPDIR}/hostile repo"
    mkdir -p "$DOTFILE_PATH/config/omp" "$TMPDIR" "$REPO"
    : > "$DOTFILE_PATH/config/omp/untrusted.yml"
    echo 'PI_BROWSER_RELAY=1' > "$REPO/.env"
    REPO="$(cd "$REPO" && pwd -P)"
}

@test "ompUntrusted starts OMP in an empty directory, never in the repository" {
    setup_omp
    cd "$REPO"
    local expected
    expected=$'0\nrelay=0\n--config\n'"${DOTFILE_PATH}"$'/config/omp/untrusted.yml\n--approval-mode\nwrite\n--no-extensions\n--no-lsp'
    # Default repository: the current directory, which the caller keeps.
    run aliases eval 'ompUntrusted; echo "caller=${PWD:A}"'
    [ "$status" -eq 0 ]
    [[ "$output" == *": ${REPO}"$'\n'"caller=${REPO}" ]] || return 1
    [[ "$(head -1 "$CALLS")" == "$(cd "$TMPDIR" && pwd -P)"/* ]] || return 1
    [ "$(tail -n +2 "$CALLS")" = "$expected" ]
    [ -z "$(ls -A "$TMPDIR")" ]

    # Explicit relative path, extra arguments, and OMP's exit status.
    cd ..
    OMP_STATUS=7 run aliases ompUntrusted "hostile repo" "review this"
    [ "$status" -eq 7 ]
    [[ "$output" == *": ${REPO}" ]] || return 1
    [ "$(tail -n +2 "$CALLS")" = "$expected"$'\nreview this' ]
    [ -z "$(ls -A "$TMPDIR")" ]
}

@test "ompUntrusted keeps files left in its launch directory" {
    setup_omp
    LEAVE_FILE=1 run aliases ompUntrusted "$REPO"
    [ "$status" -eq 0 ]
    [[ "$output" == *"Files were left in ${TMPDIR}/"* ]] || return 1
    [ "$(cat "$TMPDIR"/*/notes.md)" = notes ]
}

@test "ompUntrusted does not start OMP without a repository, a launch directory, or its config" {
    setup_omp
    cd "$REPO"
    run aliases ompUntrusted "$REPO/missing"
    [ "$status" -eq 1 ]
    printf '#!/bin/sh\nexit 1\n' > "${STUBS}/mktemp"
    run aliases ompUntrusted "$REPO"
    [ "$status" -eq 1 ]
    rm "${STUBS}/mktemp" "$DOTFILE_PATH/config/omp/untrusted.yml"
    run aliases ompUntrusted "$REPO"
    [ "$status" -eq 1 ]
    [ ! -s "$CALLS" ]
}
