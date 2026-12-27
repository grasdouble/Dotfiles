# shellcheck shell=bash
# Homebrew installation.
# Requires lib/utils/colors.sh and initialized install globals.

HOMEBREW_PREFIXES=(/opt/homebrew /usr/local)

# Puts an installed Homebrew on PATH for this process and its children.
# The Homebrew installer does not do it, so a fresh install is otherwise unusable.
activate_homebrew() {
    command -v brew &>/dev/null && return 0
    local prefix
    for prefix in "${HOMEBREW_PREFIXES[@]}"; do
        if [[ -x "${prefix}/bin/brew" ]]; then
            eval "$("${prefix}/bin/brew" shellenv bash)"
            return
        fi
    done
    return 1
}

installBrew() {
    ((step += 1))
    log_step "Install Brew"
    if [[ "$DRY_RUN" == true ]]; then
        log_dry "/bin/bash Homebrew install script"
        track_result "Brew" "ok"; return
    fi
    if activate_homebrew; then
        log_skip "Homebrew"
        track_result "Brew" "skip"
        return
    fi
    log_info "Installing Homebrew..."
    local installer
    if installer="$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" \
        && /bin/bash -c "$installer" && activate_homebrew; then
        log_success "Homebrew installed successfully"
        track_result "Brew" "ok"
    else
        log_error "Homebrew installation failed"
        track_result "Brew" "error"
        return 1
    fi
}
