#!/usr/bin/env bats
# portainer.bats — Portainer helpers with stubbed docker and colima.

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

update() {
    aliases dockerUpdate <<< "${ANSWER}"$'\n'"${BACKUPS}"
}

assert_not_replaced() {
    ! grep -Eq '^docker (rm portainer|run -d)' "$CALLS"
}

assert_cancelled() {
    [ "$status" -eq 1 ] || return 1
    [[ "$output" == *"Update cancelled"* ]] || return 1
    assert_not_replaced || return 1
    [ -z "$(find "$BACKUPS" -name '*.tar.gz')" ] || return 1
    [ "$(tail -1 "$CALLS")" = "docker start portainer" ]
}

@test "a valid backup is kept and Portainer is updated" {
    run update
    [ "$status" -eq 0 ]
    tar tzf "$(find "$BACKUPS" -name '*.tar.gz')" | grep -q portainer.db
    [[ "$output" == *"sha256:old"*"sha256:new"* ]] || return 1
    [ "$(grep -E '^docker (pull|stop|start|rm portainer|cp|run -d)' "$CALLS" | cut -d' ' -f2 | tr '\n' ' ')" = "pull stop cp rm run " ]
    grep -q '^docker run -d --name portainer .*-p 127.0.0.1:9443:9443 -p 127.0.0.1:9000:9000 ' "$CALLS"
    grep -Eq 'alpine:[0-9.]+@sha256:[0-9a-f]{64} tar czf' "$CALLS"
}

@test "an update that is not confirmed changes nothing" {
    export ANSWER=""
    run update
    [ "$status" -eq 0 ]
    ! grep -Eq '^docker (pull|stop|rm|run)' "$CALLS" || return 1
}

@test "a container that runs the remote digest is up to date" {
    export RUNNING_DIGEST=sha256:new
    run update
    [ "$status" -eq 0 ]
    [[ "$output" == *"already up to date"* ]] || return 1
    ! grep -Eq '^docker (pull|stop|rm|run)' "$CALLS" || return 1
}

@test "a failed pull or an unexpected digest leaves the old container running" {
    export FAIL=pull
    run update
    [ "$status" -eq 1 ]
    ! grep -Eq '^docker (stop|rm|run)' "$CALLS" || return 1
    export FAIL="" PULLED=sha256:other
    run update
    [ "$status" -eq 1 ]
    ! grep -Eq '^docker (stop|rm|run)' "$CALLS" || return 1
}

@test "a container that cannot be stopped is not replaced" {
    export FAIL=stop
    run update
    [ "$status" -eq 1 ]
    assert_not_replaced
}

@test "dockerStart publishes on localhost and warns about public containers" {
    export FAIL=missing
    run aliases dockerStart
    grep -q -- '-p 127.0.0.1:9000:9000 ' "$CALLS"
    export FAIL="" BINDINGS='0.0.0.0 9000\n127.0.0.1 9443\n'
    : > "$CALLS"
    run aliases dockerStart
    [ "$status" -eq 0 ]
    [[ "$output" == *"port(s): 9000."*"docker stop portainer && docker rm portainer && dockerStart"* ]] || return 1
    ! grep -Eq '^docker (stop|rm|run)' "$CALLS" || return 1
}

@test "a failed backup container cancels the update even if it left an archive" {
    export FAIL=run
    run update
    assert_cancelled
}

@test "a failed copy cancels the update" {
    export FAIL=cp
    run update
    assert_cancelled
}

@test "an empty, truncated, or invalid archive cancels the update" {
    export ARCHIVE="${BATS_TEST_TMPDIR}/bad.tar.gz"
    local kind
    for kind in empty truncated invalid; do
        case "$kind" in
            empty) : > "$ARCHIVE" ;;
            truncated) head -c 60 "${BATS_TEST_TMPDIR}/good.tar.gz" > "$ARCHIVE" ;;
            invalid) echo 'not an archive' > "$ARCHIVE" ;;
        esac
        : > "$CALLS"
        run update
        assert_cancelled || { echo "accepted: ${kind}"; return 1; }
    done
}

@test "an unusable backup directory cancels the update" {
    echo file > "$BACKUPS"
    run update
    [ "$status" -eq 1 ]
    run grep -E '^docker (run|pull|rm)' "$CALLS"
    [ "$status" -eq 1 ]
}
