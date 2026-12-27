#!/usr/bin/env bats
# forgejo.bats — Forgejo helpers run in Zsh with a stubbed curl.

load 'test_helper'

@test "Forgejo and GitHub API helpers call curl with the full URL" {
    mkdir -p "${BATS_TEST_TMPDIR}/bin"
    printf '#!/bin/sh\necho "$@"\n' > "${BATS_TEST_TMPDIR}/bin/curl"
    chmod +x "${BATS_TEST_TMPDIR}/bin/curl"

    run env PATH="${BATS_TEST_TMPDIR}/bin:/usr/bin:/bin" REPO_ROOT="$REPO_ROOT" FORGEJO_URL=http://forgejo.invalid \
        /bin/zsh -fc 'source "$REPO_ROOT/config/zsh/zsh_forgejo.zsh"
            _forgejo_curl GET /api/v1/user && _forgejo_gh_curl /user'
    [ "$status" -eq 0 ]
    [[ "$output" == *"http://forgejo.invalid/api/v1/user"* ]] || return 1
    [[ "$output" == *"https://api.github.com/user"* ]] || return 1
}
