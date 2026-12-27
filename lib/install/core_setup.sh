# shellcheck shell=bash
# Core prerequisite setup flow: component selection, install progress, and summary.
# Requires lib/utils/colors.sh, lib/ui/setup.sh, and the component installers from this directory.
# Uses CLI_SELECTED, DRY_RUN, step, numberStep, LOG_FILE, and globals from main.sh.
has_cli_args() {
    for v in "${CLI_SELECTED[@]}"; do [[ "$v" == true ]] && return 0; done
    return 1
}

# Runs every selected component (all of them when none is selected) and returns
# non-zero if any failed. App packages use the Ink manager.
run_core_setup() {
    local -a selected=("${CLI_SELECTED[@]}")
    local -a installers=(installBrew installGit installZsh installAsdf)  # Same order as CLI_SELECTED
    local i failed=0
    has_cli_args || selected=(true true true true)

    numberStep=0
    for i in "${!installers[@]}"; do
        [[ "${selected[i]}" == true ]] && ((numberStep += 1))
    done

    log_info "Core setup installs prerequisites only. Use the Ink manager to install applications."
    if [[ "$DRY_RUN" == true ]]; then
        log_info "DRY-RUN: Would install ${numberStep} component(s). No changes made.\n"
    else
        log_info "Starting installation of ${numberStep} component(s)..."
        echo -e "  ${DIM}Logging to ${LOG_FILE}${RESET}\n"
    fi

    for i in "${!installers[@]}"; do
        if [[ "${selected[i]}" == true ]]; then
            "${installers[i]}" || failed=1
        fi
    done

    print_summary
    if [[ "$failed" -ne 0 ]]; then
        log_error "Core setup finished with errors. Fix the failures above, then run it again."
        return 1
    fi
    print_post_install
}
