# shellcheck shell=bash
# ASDF installation, plugins, and runtime setup.
# Requires lib/utils/colors.sh, lib/utils/link_config.sh, and initialized install globals.

# asdf_plugin_add <plugin>
asdf_plugin_add() {
    local plugin="$1" url="" installed
    installed="$(asdf plugin list 2>/dev/null)"
    if grep -qx "$plugin" <<< "$installed"; then
        log_skip "asdf plugin ${plugin}"
        return 0
    fi
    # Other plugins resolve through the asdf plugin registry.
    case "$plugin" in
        nodejs) url="https://github.com/asdf-vm/asdf-nodejs.git" ;;
        pnpm)   url="https://github.com/jonathanmorley/asdf-pnpm.git" ;;
        java)   url="https://github.com/halcyon/asdf-java.git" ;;
    esac
    log_info "Adding ${plugin} plugin..."
    if ! run_logged asdf plugin add "$plugin" ${url:+"$url"}; then
        log_error "Could not add the asdf ${plugin} plugin."
        return 1
    fi
}

installAsdf() {
    ((step += 1))
    log_step "Install ASDF"
    if [[ "$DRY_RUN" == true ]]; then
        log_dry "brew install asdf + the plugins and versions pinned in config/asdf/tool-versions + python plugin"
        track_result "ASDF" "ok"; return
    fi
    if ! brew_install asdf; then
        log_error "ASDF installation failed"
        track_result "ASDF" "error"
        return 1
    fi

    local tool_versions="${DOTFILE_PATH}/config/asdf/tool-versions" plugin version errors=0
    link_config "$tool_versions" "${HOME}/.tool-versions" || errors=1

    # Only needed during `asdf install nodejs` — not a persistent shell variable
    export ASDF_NPM_DEFAULT_PACKAGES_FILE="${DOTFILE_PATH}/config/asdf/default-npm-packages"

    # Pins are read-only here; only `main.sh --update` changes them.
    # Descriptor 3 keeps the loop input away from the commands it runs.
    while read -r plugin version _ <&3 || [[ -n "$plugin" ]]; do
        [[ -z "$plugin" || "$plugin" == \#* ]] && continue
        # The yarn plugin verifies its download with gpg, which macOS does not ship.
        if [[ "$plugin" == yarn ]] && ! command -v gpg &>/dev/null; then
            brew_install gnupg || errors=1
        fi
        if ! asdf_plugin_add "$plugin"; then
            errors=1
            continue
        fi
        log_info "Installing ${plugin} ${version}..."
        if ! run_logged asdf install "$plugin" "$version"; then
            log_error "Could not install ${plugin} ${version}."
            errors=1
        fi
    done 3< "$tool_versions"

    # No Python version is pinned; set one per project in .tool-versions.
    asdf_plugin_add python || errors=1

    if [[ "$errors" -ne 0 ]]; then
        track_result "ASDF" "error"
        return 1
    fi
    log_success "ASDF, plugins, and pinned runtimes installed"
    track_result "ASDF" "ok"
}
