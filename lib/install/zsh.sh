# shellcheck shell=bash
# Zsh, Oh My Zsh, plugins, and shell configuration installation.
# Requires lib/utils/colors.sh, lib/utils/link_config.sh, and initialized install globals.

# Installs Oh My Zsh. An existing directory is replaced only on confirmation,
# after the installer is downloaded, and is restored if the installer fails.
install_oh_my_zsh() {
    local omz_dir="${HOME}/.oh-my-zsh" backup="" installer answer="" keep_zshrc=no
    if [[ -d "$omz_dir" ]]; then
        log_warning "An existing Oh My Zsh installation was found at ${omz_dir}."
        read -r -p "  Reinstall it? The current directory, including customizations, is moved to a backup. [y/N] " answer
        if [[ ! "$answer" =~ ^[Yy]$ ]]; then
            log_info "Keeping existing Oh My Zsh installation."
            return 0
        fi
    fi

    log_info "Installing Oh My Zsh..."
    if ! installer="$(curl -fsSL https://raw.githubusercontent.com/ohmyzsh/ohmyzsh/master/tools/install.sh)"; then
        log_error "Failed to download the Oh My Zsh installer."
        return 1
    fi
    if [[ -d "$omz_dir" ]]; then
        backup="$(backup_path_for "$omz_dir")"
        if ! mv "$omz_dir" "$backup"; then
            log_error "Could not back up ${omz_dir}; leaving it untouched."
            return 1
        fi
        log_info "Previous Oh My Zsh kept at ${backup}"
    fi
    [[ -e "${HOME}/.zshrc" || -L "${HOME}/.zshrc" ]] && keep_zshrc=yes
    if ! ZSH="$omz_dir" KEEP_ZSHRC="$keep_zshrc" sh -c "$installer" "" --unattended; then
        log_error "Oh My Zsh installation failed."
        if [[ -n "$backup" ]]; then
            rm -rf "$omz_dir"
            mv "$backup" "$omz_dir" && log_info "Restored the previous Oh My Zsh installation."
        fi
        return 1
    fi
}

# Injects two blocks into ~/.zshrc, skipping those already present:
#   1. before Oh My Zsh loads: export DOTFILE_PATH + source preload (theme, plugins)
#   2. at the end of the file: source postload (PATH, aliases, tools)
# When ~/.zshrc does not load Oh My Zsh, block 1 also loads it.
configure_zshrc() {
    local zshrc="${HOME}/.zshrc" rule="# ============================================================"
    local omz_load="^([^#]*[[:space:];&])?(source|\\.)[[:space:]]+[\"']?[^[:space:]\"']*oh-my-zsh\\.sh"
    local pre_block post_block anchor="" has_pre=false has_post=false updated backup=""

    if [[ -e "$zshrc" ]]; then
        grep -q 'zsh_preload\.zsh' "$zshrc" && has_pre=true
        grep -q 'zsh_postload\.zsh' "$zshrc" && has_post=true
        if [[ "$has_pre" == true && "$has_post" == true ]]; then
            log_info "Dotfiles blocks already present in ${zshrc} — skipping"
            return 0
        fi
        backup="$(backup_path_for "$zshrc")"
        if ! cp -p "$zshrc" "$backup"; then
            log_error "Could not back up ${zshrc}; leaving it untouched."
            return 1
        fi
    elif ! : > "$zshrc"; then
        log_error "Could not create ${zshrc}."
        return 1
    fi

    pre_block="
${rule}
# dotfiles — pre-omz config
${rule}
export DOTFILE_PATH=\"${DOTFILE_PATH}\"
[[ -r \"\${DOTFILE_PATH}/config/zsh/zsh_preload.zsh\" ]] && source \"\${DOTFILE_PATH}/config/zsh/zsh_preload.zsh\"
${rule}"
    post_block="
${rule}
# dotfiles — post-omz config
${rule}
[[ -r \"\${DOTFILE_PATH}/config/zsh/zsh_postload.zsh\" ]] && source \"\${DOTFILE_PATH}/config/zsh/zsh_postload.zsh\"
${rule}"
    if grep -Eq "$omz_load" "$zshrc"; then
        anchor="$omz_load"
    else
        pre_block+="
export ZSH=\"\$HOME/.oh-my-zsh\"
source \"\$ZSH/oh-my-zsh.sh\""
        [[ "$has_post" == true ]] && anchor='zsh_postload\.zsh'
    fi

    # Write through the original path so that a symlinked ~/.zshrc stays a symlink.
    if updated="$(mktemp)" \
        && HAS_PRE="$has_pre" HAS_POST="$has_post" ANCHOR="$anchor" \
            PRE_BLOCK="$pre_block" POST_BLOCK="$post_block" awk '
            BEGIN { pending = ENVIRON["HAS_PRE"] != "true"; anchor = ENVIRON["ANCHOR"] }
            pending && anchor != "" && $0 ~ anchor { print ENVIRON["PRE_BLOCK"]; pending = 0 }
            { print }
            END {
                if (pending) print ENVIRON["PRE_BLOCK"]
                if (ENVIRON["HAS_POST"] != "true") print ENVIRON["POST_BLOCK"]
            }' "$zshrc" > "$updated" \
        && cat "$updated" > "$zshrc"; then
        rm -f "$updated"
        log_info "Added dotfiles blocks to ${zshrc}${backup:+ (previous version kept at ${backup})}"
        return 0
    fi
    rm -f "$updated"
    log_error "Could not update ${zshrc}.${backup:+ The previous version is at ${backup}.}"
    return 1
}

install_zsh_plugins() {
    local custom_dir="${ZSH_CUSTOM:-${HOME}/.oh-my-zsh/custom}" entry repo destination errors=0
    local -a plugin_repos=(
        "https://github.com/zsh-users/zsh-syntax-highlighting.git|${custom_dir}/plugins/zsh-syntax-highlighting"
        "https://github.com/zsh-users/zsh-autosuggestions|${custom_dir}/plugins/zsh-autosuggestions"
        "https://github.com/supercrabtree/k|${custom_dir}/plugins/k"
        "https://github.com/romkatv/powerlevel10k.git|${custom_dir}/themes/powerlevel10k"
    )
    for entry in "${plugin_repos[@]}"; do
        repo="${entry%%|*}"
        destination="${entry#*|}"
        if [[ -d "$destination" ]]; then
            log_info "Already present — skipping ${destination}"
        elif ! git clone --depth=1 "$repo" "$destination"; then
            log_error "Failed to clone ${repo}"
            errors=1
        fi
    done
    return "$errors"
}

# Downloads the latest Nerd Font; a failed download leaves the current one in place.
install_nerd_font() {
    local font_dir="${HOME}/Library/Fonts" font_path
    local font_url="https://raw.githubusercontent.com/ryanoasis/nerd-fonts/master/patched-fonts/DroidSansMono/DroidSansMNerdFontMono-Regular.otf"
    font_path="${font_dir}/Droid Sans Mono for Powerline Nerd Font Complete.otf"
    if mkdir -p "$font_dir" && curl -fsSLo "${font_path}.tmp" "$font_url" && mv "${font_path}.tmp" "$font_path"; then
        log_success "Nerd Font installed"
    else
        rm -f "${font_path}.tmp"
        log_error "Could not install the Nerd Font."
        return 1
    fi
}

installZsh() {
    ((step += 1))
    log_step "Install ZSH + Oh My Zsh"
    if [[ "$DRY_RUN" == true ]]; then
        log_dry "Install Zsh, Oh My Zsh, p10k, plugins, Nerd Font, symlinks + inject dotfiles into ~/.zshrc"
        track_result "Zsh" "ok"; return
    fi
    local errors=0

    rm -f "$HOME"/.cache/p10k-instant-prompt-*

    log_info "Installing Zsh..."
    brew_install zsh || errors=1

    # Without Oh My Zsh, the remaining steps would leave a broken shell config.
    if ! install_oh_my_zsh; then
        track_result "Zsh" "error"
        return 1
    fi

    link_config "${DOTFILE_PATH}/config/zsh/p10k.zsh" "${HOME}/.p10k.zsh" || errors=1
    configure_zshrc || errors=1

    # Copy custom config template once — never overwritten on reinstall
    if [[ -f "${HOME}/.zsh_custom.zsh" ]]; then
        log_info "${HOME}/.zsh_custom.zsh already exists — skipping copy"
    elif cp "${DOTFILE_PATH}/config/zsh/zsh_custom.zsh" "${HOME}/.zsh_custom.zsh"; then
        log_info "Created ${HOME}/.zsh_custom.zsh (personal overrides — edit freely)"
    else
        log_error "Could not create ${HOME}/.zsh_custom.zsh."
        errors=1
    fi

    log_info "Installing Zsh plugins..."
    install_zsh_plugins || errors=1
    if [[ "$(uname -s)" == Darwin ]]; then
        brew_install coreutils || errors=1
    fi

    log_info "Installing Nerd Font..."
    install_nerd_font || errors=1

    if [[ "$errors" -ne 0 ]]; then
        log_error "Zsh setup finished with errors"
        track_result "Zsh" "error"
        return 1
    fi
    log_success "Zsh + Oh My Zsh + PowerLevel10k installed"
    track_result "Zsh" "ok"
}
