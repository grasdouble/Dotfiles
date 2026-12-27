#!/usr/bin/env bats
# portainer.bats — dockerUpdate backup checks with stubbed docker and colima.

export BATS_TEST_TIMEOUT=60

load 'test_helper'

setup() {
    export REPO_ROOT CALLS="${BATS_TEST_TMPDIR}/calls" FAIL="" BACKUPS="${BATS_TEST_TMPDIR}/back ups"
    export STUBS="${BATS_TEST_TMPDIR}/bin"
    mkdir -p "$STUBS" "${BATS_TEST_TMPDIR}/data"
    echo data > "${BATS_TEST_TMPDIR}/data/portainer.db"
    tar czf "${BATS_TEST_TMPDIR}/good.tar.gz" -C "${BATS_TEST_TMPDIR}/data" .
    export ARCHIVE="${BATS_TEST_TMPDIR}/good.tar.gz"
    printf '#!/bin/sh\nexit 0\n' > "${STUBS}/colima"
    cat > "${STUBS}/docker" <<'STUB'
#!/bin/bash
echo "docker $*" >> "$CALLS"
case "$1" in
    inspect) echo 'portainer@sha256:old' ;;
    buildx) echo '  "digest": "sha256:new"' ;;
    run) [[ "$FAIL" != run || "$*" != *"tar czf"* ]] ;;
    cp) cp "$ARCHIVE" "$3"; [[ "$FAIL" != cp ]] ;;
esac
STUB
    chmod +x "$STUBS"/*
}

update() {
    PATH="${STUBS}:/usr/bin:/bin" /bin/zsh -fc \
        'source "$REPO_ROOT/config/zsh/zsh_aliases.zsh"; dockerUpdate' <<< "$BACKUPS"
}

assert_cancelled() {
    [ "$status" -eq 1 ] || return 1
    [[ "$output" == *"Update cancelled"* ]] || return 1
    ! grep -Eq '^docker (pull|rm -f portainer$)' "$CALLS" || return 1
    [ -z "$(find "$BACKUPS" -name '*.tar.gz')" ] || return 1
    [ "$(tail -1 "$CALLS")" = "docker rm -f portainer_backup_tmp" ]
}

@test "a valid backup is kept and Portainer is updated" {
    run update
    [ "$status" -eq 0 ]
    tar tzf "$(find "$BACKUPS" -name '*.tar.gz')" | grep -q portainer.db
    grep -qx 'docker rm -f portainer' "$CALLS"
    grep -q '^docker pull' "$CALLS"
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
