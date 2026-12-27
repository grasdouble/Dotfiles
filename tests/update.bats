#!/usr/bin/env bats
# shellcheck disable=SC2034  # Globals are used by the sourced modules.
# update.bats — Tests for non-Homebrew update behavior.

load 'test_helper'

setup() {
    local root
    root="$(mktemp -d)"
    export update_test_root="$root"
    export HOME="${root}/home"
    export DOTFILE_PATH="${root}/repo"
    mkdir -p "$HOME" "${DOTFILE_PATH}/config/asdf"
    printf 'nodejs 20.0.0\npnpm 9.0.0\njava adoptopenjdk-11.0.27+6\n' > "${DOTFILE_PATH}/config/asdf/tool-versions"
    printf 'neovim\n' > "${DOTFILE_PATH}/config/asdf/default-npm-packages"
    DRY_RUN=false
    INSTALL_RESULTS=()
    step=0
    numberStep=1
    LOG_FILE=/dev/null

    asdf() {
        case "$1 $2" in
            'latest nodejs') printf '26.8.1\n' ;;
            'latest pnpm') printf '12.6.0\n' ;;
            'latest java') [[ "$3" == adoptopenjdk-11 ]] && printf 'adoptopenjdk-11.0.33+10\n' ;;
            install\ *) printf '%s\n' "$*" >> "${HOME}/asdf-installs" ;;
            *) return 1 ;;
        esac
    }
    npm() { printf '%s\n' "$*" >> "${HOME}/npm-installs"; }
    nvim() { printf '%s\n' "$*" > "${HOME}/nvim-update-args"; }
    uname() { printf 'Darwin\n'; }
    curl() { printf 'font-data' > "$2"; }
}

teardown() {
    rm -rf "$update_test_root"
}

@test "updateNonBrew updates tracked ASDF versions and declared npm packages" {
    updateNonBrew

    [ "${INSTALL_RESULTS[0]}" = "ok|Non-Homebrew updates" ]
    [[ "$(cat "${DOTFILE_PATH}/config/asdf/tool-versions")" == *$'nodejs 26.8.1'* ]] || return 1
    [[ "$(cat "${DOTFILE_PATH}/config/asdf/tool-versions")" == *$'pnpm 12.6.0'* ]] || return 1
    [[ "$(cat "${DOTFILE_PATH}/config/asdf/tool-versions")" == *$'java adoptopenjdk-11.0.33+10'* ]] || return 1
    grep -qx 'install java adoptopenjdk-11.0.33+10' "${HOME}/asdf-installs"
    grep -Eqx 'install --global --before [0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z neovim@latest' "${HOME}/npm-installs"
    [ -f "${HOME}/Library/Fonts/Droid Sans Mono for Powerline Nerd Font Complete.otf" ]
    [[ "$(cat "${HOME}/nvim-update-args")" == *"+Lazy! sync +MasonToolsUpdateSync +qa"* ]] || return 1
}

@test "updateNonBrew keeps the Java pin when no newer version can be resolved or installed" {
    eval "original_$(declare -f asdf)"
    asdf() { [[ "$1 $2" != 'latest java' ]] && original_asdf "$@"; }
    run updateNonBrew
    [ "$status" -eq 1 ]
    grep -qx 'java adoptopenjdk-11.0.27+6' "${DOTFILE_PATH}/config/asdf/tool-versions"

    asdf() { [[ "$1 $2" != 'install java' ]] && original_asdf "$@"; }
    run updateNonBrew
    [ "$status" -eq 1 ]
    grep -qx 'java adoptopenjdk-11.0.27+6' "${DOTFILE_PATH}/config/asdf/tool-versions"
}

@test "updateNonBrew moves installed checkouts to their pin, not to the newest commit" {
    local upstream="${BATS_TEST_TMPDIR}/upstream" pinned
    git init -q "$upstream"
    git -C "$upstream" config uploadpack.allowReachableSHA1InWant true
    commit() { git -C "$upstream" -c user.name=t -c user.email=t@example.invalid commit -q --allow-empty -m "$1"; }
    commit old
    git clone -q "$upstream" "${HOME}/.oh-my-zsh"
    git clone -q "$upstream" "${HOME}/.asdf/plugins/java"
    commit pinned
    pinned="$(git -C "$upstream" rev-parse HEAD)"
    commit newest
    unset ASDF_DATA_DIR
    PINS_FILE="${BATS_TEST_TMPDIR}/pins.txt"
    printf '%s '"$upstream"' '"$pinned"'\n' ohmyzsh asdf-java > "$PINS_FILE"

    updateNonBrew
    [ "$(git -C "${HOME}/.oh-my-zsh" rev-parse HEAD)" = "$pinned" ]
    [ "$(git -C "${HOME}/.asdf/plugins/java" rev-parse HEAD)" = "$pinned" ]
}
