#!/usr/bin/env bats
# pins.bats — Pinned Git checkouts, against a local upstream repository.

load 'test_helper'

setup() {
    UPSTREAM="${BATS_TEST_TMPDIR}/upstream"
    CHECKOUT="${BATS_TEST_TMPDIR}/checkouts/tool"
    PINS_FILE="${BATS_TEST_TMPDIR}/pins.txt"
    export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
    git init -q "$UPSTREAM"
    git -C "$UPSTREAM" config uploadpack.allowReachableSHA1InWant true
    commit_to "$UPSTREAM" one; FIRST="$(head_of "$UPSTREAM")"
    commit_to "$UPSTREAM" two; SECOND="$(head_of "$UPSTREAM")"
    commit_to "$UPSTREAM" three; NEWEST="$(head_of "$UPSTREAM")"
}

commit_to() {
    echo "$2" > "$1/file"
    git -C "$1" add file
    git -C "$1" commit -q -m "$2"
}
head_of() { git -C "$1" rev-parse HEAD; }
pin() { printf '# comment\n\ntool file://%s %s\n' "$UPSTREAM" "$1" > "$PINS_FILE"; }

@test "a missing checkout is cloned at its pin, then follows the pin both ways" {
    pin "$FIRST"
    checkout_pin tool "$CHECKOUT"
    [ "$(head_of "$CHECKOUT")" = "$FIRST" ]

    pin "$SECOND"
    checkout_pin tool "$CHECKOUT"
    [ "$(cat "${CHECKOUT}/file")" = two ]

    pin "$FIRST"
    checkout_pin tool "$CHECKOUT"
    [ "$(cat "${CHECKOUT}/file")" = one ]
}

@test "an interrupted clone does not look like an installed checkout" {
    pin "$FIRST"
    run /bin/bash -c '
        source "$1/lib/utils/colors.sh"; source "$1/lib/install/pins.sh"; PINS_FILE="$2"
        fetch_pin() { kill -KILL $$; exit 1; }  # Ctrl-C stops the subshell too.
        checkout_pin tool "$3"' _ "$REPO_ROOT" "$PINS_FILE" "$CHECKOUT"
    [ "$status" -ne 0 ]
    [ ! -e "$CHECKOUT" ]

    checkout_pin tool "$CHECKOUT"
    [ "$(head_of "$CHECKOUT")" = "$FIRST" ]
}

@test "existing full and shallow clones on a branch move to the pin" {
    local option
    pin "$SECOND"
    for option in --no-tags --depth=1; do
        rm -rf "$CHECKOUT"
        git clone -q "$option" "file://${UPSTREAM}" "$CHECKOUT"
        checkout_pin tool "$CHECKOUT"
        [ "$(head_of "$CHECKOUT")" = "$SECOND" ] || return 1
    done
}

@test "a full clone is not made shallow" {
    pin "$SECOND"
    git clone -q "file://${UPSTREAM}" "$CHECKOUT"
    checkout_pin tool "$CHECKOUT"
    [ "$(git -C "$CHECKOUT" rev-parse --is-shallow-repository)" = false ]
}

@test "a checkout already at its pin needs no network and keeps local changes" {
    pin "$FIRST"
    checkout_pin tool "$CHECKOUT"
    echo mine > "${CHECKOUT}/file"
    mv "$UPSTREAM" "${UPSTREAM}.gone"
    checkout_pin tool "$CHECKOUT"
    [ "$(cat "${CHECKOUT}/file")" = mine ]
}

@test "local changes, staged changes, and local commits are refused and left untouched" {
    local kind before
    pin "$SECOND"
    for kind in modified staged committed; do
        rm -rf "$CHECKOUT"
        git clone -q "file://${UPSTREAM}" "$CHECKOUT"
        echo mine > "${CHECKOUT}/file"
        [[ "$kind" == modified ]] || git -C "$CHECKOUT" add file
        [[ "$kind" != committed ]] || git -C "$CHECKOUT" commit -q -m mine
        before="$(head_of "$CHECKOUT")"

        run checkout_pin tool "$CHECKOUT"
        [ "$status" -eq 1 ] || { echo "accepted: ${kind}"; return 1; }
        [[ "$output" == *"Local changes or commits detected"* ]] || return 1
        [ "$(head_of "$CHECKOUT")" = "$before" ] || return 1
        [ "$(cat "${CHECKOUT}/file")" = mine ] || return 1
    done
}

@test "a failed move over a shallow checkout keeps its HEAD reachable for the next run" {
    pin "$NEWEST"
    checkout_pin tool "$CHECKOUT" || return 1
    [ "$(git -C "$CHECKOUT" rev-parse --is-shallow-repository)" = true ] || return 1

    echo added > "${UPSTREAM}/added"
    git -C "$UPSTREAM" add added
    git -C "$UPSTREAM" commit -q -m added
    local moved
    moved="$(head_of "$UPSTREAM")"
    pin "$moved"

    echo mine > "${CHECKOUT}/added"
    run checkout_pin tool "$CHECKOUT"
    [ "$status" -eq 1 ] || return 1
    [ "$(head_of "$CHECKOUT")" = "$NEWEST" ] || return 1

    rm "${CHECKOUT}/added"
    checkout_pin tool "$CHECKOUT" || return 1
    [ "$(head_of "$CHECKOUT")" = "$moved" ] || return 1
}

@test "a failed clone leaves nothing behind and a failed move keeps the checkout" {
    pin 0000000000000000000000000000000000000001
    run checkout_pin tool "$CHECKOUT"
    [ "$status" -eq 1 ]
    [ ! -e "$CHECKOUT" ]
    [ -z "$(find "$HOME" -name '.dotfiles-download.*')" ]

    git clone -q "file://${UPSTREAM}" "$CHECKOUT"
    run checkout_pin tool "$CHECKOUT"
    [ "$status" -eq 1 ]
    [ "$(head_of "$CHECKOUT")" = "$NEWEST" ]
    [ "$(git -C "$CHECKOUT" symbolic-ref --short HEAD)" = "$(git -C "$UPSTREAM" symbolic-ref --short HEAD)" ]
}

@test "move_pins rewrites commits only, and nothing when a repository is unreachable" {
    pin "$FIRST"
    run move_pins
    [ "$status" -eq 0 ]
    [[ "$output" == *"${FIRST}...${NEWEST}"* ]] || return 1
    [ "$(cat "$PINS_FILE")" = "$(printf '# comment\n\ntool file://%s %s' "$UPSTREAM" "$NEWEST")" ]

    pin "$FIRST"
    echo "gone file://${UPSTREAM}.gone ${FIRST}" >> "$PINS_FILE"
    cp "$PINS_FILE" "${BATS_TEST_TMPDIR}/before"
    run move_pins
    [ "$status" -eq 1 ]
    cmp "$PINS_FILE" "${BATS_TEST_TMPDIR}/before"
}
