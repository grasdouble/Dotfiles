#!/bin/bash

# Neovim maintenance lives with its other program-specific setup.
source "${DOTFILE_PATH}/lib/programs/neovim/update.sh"
# Update third-party tools and checkouts installed outside Homebrew.
# Requires lib/utils/colors.sh, lib/install/zsh.sh, lib/install/asdf.sh, DOTFILE_PATH, DRY_RUN,
# and INSTALL_RESULTS. Git checkouts only move to the commits in lib/install/pins.txt.
updateNonBrew() {
    ((step += 1))
    log_step "Update non-Homebrew tools"
    if [[ "$DRY_RUN" == true ]]; then
        log_dry "Move Oh My Zsh, its Git plugins, and ASDF plugins to their pinned commits; update ASDF runtimes, npm globals, Neovim plugins/LSPs/formatters, Treesitter parsers, and Nerd Font"
        track_result "Non-Homebrew updates" "ok"
        return
    fi
    local errors=0 entry path latest plugin version query tool_versions
    local custom_dir="${ZSH_CUSTOM:-${HOME}/.oh-my-zsh/custom}" asdf_plugins="${ASDF_DATA_DIR:-${HOME}/.asdf}/plugins"
    local -a checkouts=(
        "ohmyzsh|${HOME}/.oh-my-zsh"
        "zsh-syntax-highlighting|${custom_dir}/plugins/zsh-syntax-highlighting"
        "zsh-autosuggestions|${custom_dir}/plugins/zsh-autosuggestions"
        "k|${custom_dir}/plugins/k"
        "powerlevel10k|${custom_dir}/themes/powerlevel10k"
        "asdf-nodejs|${asdf_plugins}/nodejs"
        "asdf-pnpm|${asdf_plugins}/pnpm"
        "asdf-java|${asdf_plugins}/java"
        "asdf-yarn|${asdf_plugins}/yarn"
        "asdf-python|${asdf_plugins}/python"
    )

    for entry in "${checkouts[@]}"; do
        path="${entry#*|}"
        if [[ ! -e "$path/.git" ]]; then
            log_info "Not installed as a Git checkout — skipping ${path}"
        else
            checkout_pin "${entry%%|*}" "$path" || errors=1
        fi
    done

    if command -v asdf >/dev/null 2>&1; then
        tool_versions="${DOTFILE_PATH}/config/asdf/tool-versions"
        for plugin in nodejs pnpm java; do
            query=""
            if [[ "$plugin" == java ]]; then
                version=$(awk '$1 == "java" { print $2; exit }' "$tool_versions")
                [[ -n "$version" ]] || continue
                # Stay on the pinned vendor and major line, such as "adoptopenjdk-11".
                if [[ ! "$version" =~ ^([a-z][a-z0-9]*-)+[0-9]+ ]]; then
                    log_error "Could not read the vendor and major version of Java ${version}."
                    errors=1
                    continue
                fi
                query="${BASH_REMATCH[0]}"
            fi
            latest=$(asdf latest "$plugin" ${query:+"$query"}) || latest=""
            if [[ -z "$latest" ]]; then
                log_error "Could not resolve latest ${plugin} version."
                errors=1
                continue
            fi
            if ! npm_config_before="$(npm_release_cutoff)" asdf install "$plugin" "$latest"; then
                log_error "Could not install ${plugin} ${latest}."
                errors=1
                continue
            fi
            if grep -q "^${plugin} " "$tool_versions"; then
                if ! sed -i.bak "s|^${plugin} .*|${plugin} ${latest}|" "$tool_versions"; then
                    log_error "Could not update ${plugin} in ${tool_versions}."
                    errors=1
                    continue
                fi
                rm -f "${tool_versions}.bak"
            elif ! printf '%s %s\n' "$plugin" "$latest" >> "$tool_versions"; then
                log_error "Could not add ${plugin} to ${tool_versions}."
                errors=1
                continue
            fi
            log_success "Updated ${plugin} to ${latest} in ${tool_versions}"
        done
    else
        log_info "ASDF is not installed — skipping ASDF updates."
    fi

    if ! updateNeovim; then
        errors=1
    fi

    local npm_package
    if command -v npm >/dev/null 2>&1; then
        while IFS= read -r npm_package || [[ -n "$npm_package" ]]; do
            [[ -z "$npm_package" || "$npm_package" == \#* ]] && continue
            if npm install --global --before "$(npm_release_cutoff)" "${npm_package}@latest"; then
                log_success "Updated global npm package ${npm_package}"
            else
                log_error "Could not update global npm package ${npm_package}."
                errors=1
            fi
        done < "${DOTFILE_PATH}/config/asdf/default-npm-packages"
    else
        log_info "npm is not installed — skipping global npm package updates."
    fi
    install_nerd_font || errors=1

    if [[ "$errors" -eq 0 ]]; then
        log_success "Non-Homebrew updates completed"
        track_result "Non-Homebrew updates" "ok"
    else
        track_result "Non-Homebrew updates" "error"
        return 1
    fi
}
