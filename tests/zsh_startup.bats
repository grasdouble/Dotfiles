#!/usr/bin/env bats
# zsh_startup.bats — Homebrew environment and completions set by the Zsh preload
# and postload files, run in Zsh against fake Homebrew prefixes.

load 'test_helper'

setup() {
    ROOT="${BATS_TEST_TMPDIR}/root"
    ARM="${ROOT}/opt/homebrew"
    INTEL="${ROOT}/usr/local"
    export ARM INTEL CALLS="${BATS_TEST_TMPDIR}/calls"
    export DOTFILE_PATH="${BATS_TEST_TMPDIR}/repo"
    export ASDF_DATA_DIR="${HOME}/.asdf"
    : > "$CALLS"
    mkdir -p "${DOTFILE_PATH}/config/zsh"
    local file
    for file in zsh_preload.zsh zsh_postload.zsh; do
        sed -e "s#/opt/homebrew#${ARM}#g" -e "s#/usr/local#${INTEL}#g" \
            "${REPO_ROOT}/config/zsh/${file}" > "${DOTFILE_PATH}/config/zsh/${file}"
    done
}

# install_homebrew <prefix> — Homebrew with asdf and its completion; brew calls are recorded.
install_homebrew() {
    mkdir -p "$1/bin" "$1/share/zsh/site-functions"
    printf '#!/bin/sh\necho "brew $*" >> "$CALLS"\n' > "$1/bin/brew"
    printf '#!/bin/sh\nexit 0\n' > "$1/bin/asdf"
    printf '#compdef asdf\n' > "$1/share/zsh/site-functions/_asdf"
    chmod +x "$1/bin/brew" "$1/bin/asdf"
}

# run_startup <command> [VAR=value...] — loads preload, compinit (as Oh My Zsh does), postload.
run_startup() {
    local command="$1"; shift
    run env -u HOMEBREW_PREFIX -u HOMEBREW_CELLAR -u HOMEBREW_REPOSITORY -u MANPATH -u INFOPATH -u FPATH \
        PATH=/usr/bin:/bin "$@" /bin/zsh -fc '
        load_config() {
            source "$DOTFILE_PATH/config/zsh/zsh_preload.zsh"
            autoload -Uz compinit && compinit -u -d "$HOME/.zcompdump"
            source "$DOTFILE_PATH/config/zsh/zsh_postload.zsh"
        }
        load_config
        '"$command"
}

@test "startup sets the Homebrew environment for either prefix without calling brew" {
    local prefix repository
    for prefix in "$INTEL" "$ARM"; do  # ARM is added second and must win.
        install_homebrew "$prefix"
        repository="$prefix"
        [ "$prefix" = "$ARM" ] || repository="${prefix}/Homebrew"
        run_startup 'echo "$HOMEBREW_PREFIX $HOMEBREW_CELLAR $HOMEBREW_REPOSITORY $INFOPATH"; whence -p brew'
        [ "$status" -eq 0 ]
        [ "${lines[0]}" = "${prefix} ${prefix}/Cellar ${repository} ${prefix}/share/info:" ]
        [ "${lines[1]}" = "${prefix}/bin/brew" ]
    done
    [ ! -s "$CALLS" ]
}

@test "startup registers completions of Homebrew formulae for either prefix" {
    local prefix
    for prefix in "$INTEL" "$ARM"; do
        rm -rf "$ROOT" "${HOME}/.zcompdump"
        install_homebrew "$prefix"
        run_startup 'echo "asdf completion: ${_comps[asdf]}"'
        [ "$output" = "asdf completion: _asdf" ]
    done
}

@test "PATH puts asdf shims, then pnpm, then Homebrew first" {
    install_homebrew "$ARM"
    run_startup 'print -l "${path[@]}"' PATH="/usr/bin:${ARM}/bin:/bin"
    [ "${lines[0]}" = "${HOME}/.asdf/shims" ]
    [ "${lines[1]}" = "${HOME}/Library/pnpm/bin" ]
    [ "${lines[2]}" = "${HOME}/Library/pnpm" ]
    [ "${lines[3]}" = "${ARM}/bin" ]
    [ "${lines[4]}" = "${ARM}/sbin" ]
    [[ "$output" == *$'\n/usr/bin\n/bin' ]] || return 1
}

@test "loading the config twice keeps asdf shims first and does not repeat Homebrew entries" {
    install_homebrew "$ARM"
    run_startup 'load_config; echo "$path[1]"
        brew_path=("${(@M)path:#$ARM/bin}") brew_fpath=("${(@M)fpath:#$ARM/*}")
        echo "${#brew_path} ${#brew_fpath} $INFOPATH $MANPATH"' MANPATH=/x/man:
    [ "${lines[0]}" = "${HOME}/.asdf/shims" ]
    [ "${lines[1]}" = "1 1 ${ARM}/share/info: :/x/man" ]
}

@test "startup keeps existing MANPATH and INFOPATH entries and the default man pages" {
    install_homebrew "$ARM"
    run_startup 'echo "$MANPATH $INFOPATH"' MANPATH=/x/man:/y/man INFOPATH=/x/info
    [ "$output" = ":/x/man:/y/man ${ARM}/share/info:/x/info" ]
}

@test "startup works without Homebrew" {
    run_startup 'echo "[${HOMEBREW_PREFIX-unset}] [${INFOPATH-unset}]"'
    [ "$status" -eq 0 ]
    [ "$output" = "[unset] [unset]" ]
}
