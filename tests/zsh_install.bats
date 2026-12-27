#!/usr/bin/env bats
# zsh_install.bats — Oh My Zsh replacement, ~/.zshrc injection, and Zsh failures.

export BATS_TEST_TIMEOUT=60

load 'test_helper'

setup() {
    setup_core_sandbox
    ZSHRC="${HOME}/.zshrc"
}

# Sources ~/.zshrc with traceable stand-ins for the files it loads.
load_zshrc() {
    mkdir -p "${HOME}/.oh-my-zsh"
    echo 'echo OMZ_LOADED' > "${HOME}/.oh-my-zsh/oh-my-zsh.sh"
    echo 'echo PRELOAD' > "${DOTFILE_PATH}/config/zsh/zsh_preload.zsh"
    echo 'echo POSTLOAD' > "${DOTFILE_PATH}/config/zsh/zsh_postload.zsh"
    env -u DOTFILE_PATH /bin/zsh -fc 'source "$HOME/.zshrc"' | tr '\n' ' '
}

# ── Oh My Zsh ──────────────────────────────────────────────────────────────

@test "a failed download leaves the existing Oh My Zsh in place" {
    mkdir -p "${HOME}/.oh-my-zsh/custom/mine"
    export FAIL="fetch:ohmyzsh"
    run installZsh <<< y
    [ "$status" -eq 1 ]
    [ -d "${HOME}/.oh-my-zsh/custom/mine" ]
    [ "$(echo "${HOME}"/.oh-my-zsh*)" = "${HOME}/.oh-my-zsh" ]
}

@test "reinstalling Oh My Zsh backs up the old directory and keeps ~/.zshrc" {
    mkdir -p "${HOME}/.oh-my-zsh/custom/mine"
    printf 'source $ZSH/oh-my-zsh.sh\nalias mine=true\n' > "$ZSHRC"
    run installZsh <<< y
    [ "$status" -eq 0 ]
    [ -d "$(echo "${HOME}"/.oh-my-zsh.pre-dotfiles.*)/custom/mine" ]
    [ -f "${HOME}/.oh-my-zsh/oh-my-zsh.sh" ]
    grep -qx 'alias mine=true' "$ZSHRC"
}

@test "Oh My Zsh is kept when the answer is no or input has ended" {
    mkdir -p "${HOME}/.oh-my-zsh/custom/mine"
    run installZsh <<< n
    [ "$status" -eq 0 ]
    run installZsh < /dev/null
    [ "$status" -eq 0 ]
    [ -d "${HOME}/.oh-my-zsh/custom/mine" ]
    run grep '^git fetch ohmyzsh' "$CALLS"
    [ "$status" -eq 1 ]
}

@test "installZsh fails when a formula, plugin, or font cannot be installed" {
    local failure
    for failure in brew:zsh fetch:k curl:font; do
        export FAIL="$failure"
        rm -rf "${HOME:?}/.oh-my-zsh"
        run installZsh < /dev/null
        [ "$status" -eq 1 ] || { echo "not reported: ${failure}"; return 1; }
    done
}

# ── ~/.zsh_custom.zsh ──────────────────────────────────────────────────────

@test "~/.zsh_custom.zsh is private, whether new or already there" {
    local custom="${HOME}/.zsh_custom.zsh"
    installZsh < /dev/null
    [ "$(stat -f %Lp "$custom")" = 600 ]

    echo 'export TOKEN=mine' > "$custom"
    chmod 644 "$custom"
    installZsh < /dev/null
    [ "$(stat -f %Lp "$custom")" = 600 ]
    [ "$(cat "$custom")" = 'export TOKEN=mine' ]
}

# ── ~/.zshrc injection ─────────────────────────────────────────────────────

@test "a new ~/.zshrc loads preload, Oh My Zsh, then postload" {
    installZsh < /dev/null
    [ "$(load_zshrc)" = "PRELOAD OMZ_LOADED POSTLOAD " ]
}

@test "every common way of loading Oh My Zsh is recognized" {
    local line
    for line in 'source $ZSH/oh-my-zsh.sh' 'source "$ZSH/oh-my-zsh.sh"' 'source "${ZSH}/oh-my-zsh.sh"' \
        '. ~/.oh-my-zsh/oh-my-zsh.sh' '[[ -r $ZSH/oh-my-zsh.sh ]] && source $ZSH/oh-my-zsh.sh'; do
        printf '# source $ZSH/oh-my-zsh.sh\nexport ZSH="$HOME/.oh-my-zsh"\n%s\n' "$line" > "$ZSHRC"
        configure_zshrc
        [ "$(load_zshrc)" = "PRELOAD OMZ_LOADED POSTLOAD " ] || { echo "not recognized: ${line}"; return 1; }
    done
}

@test "a ~/.zshrc that never loads Oh My Zsh gets the load line" {
    echo 'echo MINE' > "$ZSHRC"
    configure_zshrc
    [ "$(load_zshrc)" = "MINE PRELOAD OMZ_LOADED POSTLOAD " ]
}

@test "a ~/.zshrc left with only the postload block is repaired" {
    printf '[[ -r "${DOTFILE_PATH}/config/zsh/zsh_postload.zsh" ]] && source "${DOTFILE_PATH}/config/zsh/zsh_postload.zsh"\n' > "$ZSHRC"
    configure_zshrc
    [ "$(load_zshrc)" = "PRELOAD OMZ_LOADED POSTLOAD " ]
}

@test "injection keeps a symlinked ~/.zshrc, its previous content, and ~/.zshrc.bak" {
    mkdir "${HOME}/mine"
    echo 'source $ZSH/oh-my-zsh.sh' > "${HOME}/mine/zshrc"
    ln -s "${HOME}/mine/zshrc" "$ZSHRC"
    echo 'my backup' > "${ZSHRC}.bak"
    configure_zshrc
    [ -L "$ZSHRC" ]
    grep -q zsh_preload "${HOME}/mine/zshrc"
    [ "$(cat "$ZSHRC".pre-dotfiles.*)" = 'source $ZSH/oh-my-zsh.sh' ]
    [ "$(cat "${ZSHRC}.bak")" = 'my backup' ]
}

@test "an unwritable ~/.zshrc is reported as a failure" {
    echo 'source $ZSH/oh-my-zsh.sh' > "$ZSHRC"
    chmod 400 "$ZSHRC"
    run configure_zshrc
    [ "$status" -eq 1 ]
    [ "$(cat "$ZSHRC")" = 'source $ZSH/oh-my-zsh.sh' ]
}
