#!/usr/bin/env bats
# link_config.bats — Backup and symlink helper.

load 'test_helper'

setup() {
    SOURCE="${BATS_TEST_TMPDIR}/repo config"
    TARGET="${HOME}/.config-file"
    echo 'from repo' > "$SOURCE"
}

@test "link_config creates a missing link and leaves a correct one alone" {
    link_config "$SOURCE" "$TARGET"
    link_config "$SOURCE" "$TARGET"
    [ "$(readlink "$TARGET")" = "$SOURCE" ]
    run ls "$TARGET".pre-dotfiles.*
    [ "$status" -ne 0 ]
}

@test "link_config backs up a regular file" {
    echo 'mine' > "$TARGET"
    link_config "$SOURCE" "$TARGET"
    [ "$(cat "$TARGET")" = 'from repo' ]
    [ "$(cat "$TARGET".pre-dotfiles.*)" = 'mine' ]
}

@test "link_config backs up links that point elsewhere, including broken ones" {
    local other
    echo 'other' > "${HOME}/other"
    for other in "${HOME}/other" "${HOME}/missing"; do
        rm -f "$TARGET" "$TARGET".pre-dotfiles.*
        ln -s "$other" "$TARGET"
        link_config "$SOURCE" "$TARGET"
        [ "$TARGET" -ef "$SOURCE" ]
        [ "$(readlink "$TARGET".pre-dotfiles.*)" = "$other" ]
    done
}

@test "link_config fails without touching the target when the source is missing" {
    echo 'mine' > "$TARGET"
    run link_config "${SOURCE}.missing" "$TARGET"
    [ "$status" -eq 1 ]
    [ "$(cat "$TARGET")" = 'mine' ]
}

@test "link_config restores the target when the link cannot be created" {
    echo 'mine' > "$TARGET"
    ln() { return 1; }
    run link_config "$SOURCE" "$TARGET"
    [ "$status" -eq 1 ]
    [ "$(cat "$TARGET")" = 'mine' ]
}
