# shellcheck shell=bash
# Git installation and global identity setup.
# Requires lib/utils/colors.sh and initialized install globals.

# show_noreply_email_hint
# Advice only: points to GitHub's noreply address so a personal or work email
# does not end up in public commit history.
show_noreply_email_hint() {
    log_info "Recommended: use your GitHub noreply address so your personal or work email stays out of public commit history."
    log_info "  Format: <ID>+<username>@users.noreply.github.com"
    log_info "  Find it at https://github.com/settings/emails (enable \"Keep my email addresses private\")."
}

# ensure_git_identity <config key> <prompt label> [before-prompt function]
# Keeps an existing global value and prompts only when it is missing. The
# optional function runs right before the first prompt.
ensure_git_identity() {
    local key="$1" label="$2" before_prompt="${3:-}" value
    value="$(git config --global --includes --get "$key")"
    if [[ -n "$value" ]]; then
        log_info "Keeping existing Git ${key}: ${value}"
        return 0
    fi
    [[ -z "$before_prompt" ]] || "$before_prompt"
    while [[ -z "$value" ]]; do
        if ! read -r -p "  ${label}: " value && [[ -z "$value" ]]; then
            echo ""
            log_error "No input for Git ${key}. Set it with: git config --global ${key} <value>"
            return 1
        fi
        [[ -n "$value" ]] || echo -e "  ${YELLOW}[WARN]${RESET}  ${label} cannot be empty."
    done
    if ! git config --global "$key" "$value"; then
        log_error "Could not save Git ${key}."
        return 1
    fi
    log_success "Git ${key} set to ${value}"
}

installGit() {
    ((step += 1))
    log_step "Install Git"
    if [[ "$DRY_RUN" == true ]]; then
        log_dry "brew install git && set missing git config --global user.name/email"
        track_result "Git" "ok"; return
    fi
    if brew_install git \
        && ensure_git_identity user.name "Git username" \
        && ensure_git_identity user.email "Git email" show_noreply_email_hint; then
        track_result "Git" "ok"
    else
        log_error "Git setup failed"
        track_result "Git" "error"
        return 1
    fi
}
