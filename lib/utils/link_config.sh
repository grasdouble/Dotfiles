# shellcheck shell=bash
# Backup and symlink helpers for files owned by the user.
# Requires lib/utils/colors.sh.

# Prints an unused, timestamped backup name next to the given path.
backup_path_for() {
    printf '%s.pre-dotfiles.%s.%s\n' "$1" "$(date +%Y%m%d%H%M%S)" "$$"
}

# link_config <source> <target>
# Links target to source. A correct link is left alone; anything else at target
# is moved to a backup first, and moved back if the link cannot be created.
link_config() {
    local link_source="$1" target="$2" backup=""
    if [[ ! -e "$link_source" ]]; then
        log_error "Cannot link ${target}: ${link_source} does not exist."
        return 1
    fi
    if [[ -L "$target" && "$target" -ef "$link_source" ]]; then
        log_info "${target} is already linked"
        return 0
    fi
    if [[ -e "$target" || -L "$target" ]]; then
        backup="$(backup_path_for "$target")"
        if ! mv "$target" "$backup"; then
            log_error "Could not back up ${target}; leaving it untouched."
            return 1
        fi
    fi
    if ! ln -s "$link_source" "$target"; then
        [[ -z "$backup" ]] || mv "$backup" "$target"
        log_error "Could not link ${target} to ${link_source}."
        return 1
    fi
    log_info "Linked ${target} to ${link_source}${backup:+ (previous version kept at ${backup})}"
}
