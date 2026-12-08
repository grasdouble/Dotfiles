#!/bin/bash

# ============================================================================
# DOCTOR MODE — environment health check
# ============================================================================
run_doctor() {
    local repair="$1" repair_status=0
    echo -e "\n${BOLD}${CYAN}━━━ dotfiles doctor ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}\n"

    check_tool() {
        local label="$1"; local cmd="$2"
        if command -v "$cmd" &>/dev/null; then
            echo -e "  ${GREEN}✓${RESET}  $label $(command -v "$cmd" | head -1)"
        else
            echo -e "  ${RED}✗${RESET}  $label ${DIM}(not found)${RESET}"
        fi
    }

    check_node() {
        local executable version
        if ! executable=$(command -v node); then
            printf '  %b✗%b  Node.js (not found)\n' "$RED" "$RESET"
        elif ! version=$(node --version 2>&1); then
            printf '  %b✗%b  Node.js failed to start (%s)\n' "$RED" "$RESET" "$executable"
            if [[ -n "$version" ]]; then
                printf '    %s\n' "${version//$'\n'/$'\n    '}"
            fi
        elif [[ "$version" =~ ^v([0-9]+)\. ]] && (( BASH_REMATCH[1] < 20 )); then
            printf '  %b~%b  Node.js %s (%s; Dotfiles requires Node.js 20 or newer)\n' "$YELLOW" "$RESET" "$version" "$executable"
        else
            printf '  %b✓%b  Node.js %s (%s)\n' "$GREEN" "$RESET" "$version" "$executable"
        fi
    }

    check_dir() {
        local label="$1"; local path="$2"
        if [[ -e "$path" ]]; then
            echo -e "  ${GREEN}✓${RESET}  $label"
        else
            echo -e "  ${RED}✗${RESET}  $label ${DIM}($path missing)${RESET}"
        fi
    }

    check_symlink() {
        local label="$1" path="$2" relative_target="$3" current
        local target="${DOTFILE_PATH}/${relative_target}"
        if [[ -L "$path" && ! -e "$path" ]]; then
            current=$(readlink "$path")
            printf '  %b✗%b  %s (broken symlink) → %s\n' "$RED" "$RESET" "$label" "$current"
            if [[ "$current" != */"$relative_target" && "$current" != "$relative_target" ]]; then
                if [[ "$repair" == true ]]; then
                    printf '    Left unchanged: target does not match a Dotfiles config path.\n'
                fi
                return 0
            fi
        elif [[ -L "$path" && "$(readlink "$path")" == "$target" ]]; then
            printf '  %b✓%b  %s → %s\n' "$GREEN" "$RESET" "$label" "$target"
            return 0
        elif [[ -e "$path" ]]; then
            printf '  %b~%b  %s exists but is not symlinked to %s\n' "$YELLOW" "$RESET" "$label" "$target"
            return 0
        else
            printf '  %b✗%b  %s (missing)\n' "$RED" "$RESET" "$label"
        fi

        [[ "$repair" == true ]] || return 0
        if [[ ! -f "$target" ]]; then
            printf '    Cannot repair %s: target file not found: %s\n' "$label" "$target" >&2
            return 1
        fi
        if ! ln -sfn "$target" "$path"; then
            printf '    Cannot repair %s\n' "$label" >&2
            return 1
        fi
        printf '  %b✓%b  %s (repaired) → %s\n' "$GREEN" "$RESET" "$label" "$target"
    }

    echo -e "  ${BOLD}Core tools${RESET}"
    check_tool    "Homebrew"          "brew"
    check_tool    "Git"               "git"
    check_tool    "Zsh"               "zsh"
    check_tool    "ASDF"              "asdf"
    check_symlink "~/.tool-versions"  "${HOME}/.tool-versions" "config/asdf/tool-versions" || repair_status=1
    check_node
    check_tool    "pnpm"              "pnpm"
    check_tool    "Python"            "python3"

    echo ""
    echo -e "  ${BOLD}Shell config${RESET}"
    check_dir     "Oh My Zsh"                  "${HOME}/.oh-my-zsh"
    check_dir     "config/zsh/zsh_preload.zsh"  "${DOTFILE_PATH}/config/zsh/zsh_preload.zsh"
    check_dir     "config/zsh/zsh_postload.zsh" "${DOTFILE_PATH}/config/zsh/zsh_postload.zsh"
    check_symlink "~/.p10k.zsh"                 "${HOME}/.p10k.zsh" "config/zsh/p10k.zsh" || repair_status=1
    check_dir     "~/.zshrc"                    "${HOME}/.zshrc"

    if [[ -f "${HOME}/.zshrc" ]] && grep -q 'DOTFILE_PATH' "${HOME}/.zshrc"; then
        echo -e "  ${GREEN}✓${RESET}  ~/.zshrc has DOTFILE_PATH export"
    else
        echo -e "  ${RED}✗${RESET}  ~/.zshrc missing DOTFILE_PATH export"
    fi
    if [[ -f "${HOME}/.zshrc" ]] && grep -q 'zsh_preload\.zsh' "${HOME}/.zshrc"; then
        echo -e "  ${GREEN}✓${RESET}  ~/.zshrc has pre-omz dotfiles injection"
    else
        echo -e "  ${RED}✗${RESET}  ~/.zshrc missing pre-omz dotfiles injection"
    fi
    if [[ -f "${HOME}/.zshrc" ]] && grep -q 'zsh_postload\.zsh' "${HOME}/.zshrc"; then
        echo -e "  ${GREEN}✓${RESET}  ~/.zshrc has post-omz dotfiles injection"
    else
        echo -e "  ${RED}✗${RESET}  ~/.zshrc missing post-omz dotfiles injection"
    fi
    if [[ -f "${HOME}/.zsh_custom.zsh" ]]; then
        echo -e "  ${GREEN}✓${RESET}  ~/.zsh_custom.zsh exists"
    else
        echo -e "  ${YELLOW}!${RESET}  ~/.zsh_custom.zsh missing (run install to create)"
    fi

    check_dir "p10k theme"              "${HOME}/.oh-my-zsh/custom/themes/powerlevel10k"
    check_dir "zsh-autosuggestions"     "${HOME}/.oh-my-zsh/custom/plugins/zsh-autosuggestions"
    check_dir "zsh-syntax-highlighting" "${HOME}/.oh-my-zsh/custom/plugins/zsh-syntax-highlighting"

    echo ""
    echo -e "  ${BOLD}Logs${RESET}"
    local log_count=0
    if [[ -d "$LOG_DIR" ]]; then
        log_count=$(find "$LOG_DIR" -maxdepth 1 -name "*.log" 2>/dev/null | wc -l | tr -d ' ')
    fi
    echo -e "  ${DIM}${log_count} install log(s) in ${LOG_DIR}${RESET}"

    echo ""
    echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}\n"
    return "$repair_status"
}
