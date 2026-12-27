#!/bin/bash
# shellcheck disable=SC2034  # Globals are used by the sourced modules.

# ============================================================================
# Dotfiles CLI
# Usage: bash main.sh [--tui | core | <command>] (no arguments shows help)
# Base setup installs only Brew, Git, Zsh, and ASDF; apps use the Ink manager.
# ============================================================================
DRY_RUN=false
DOCTOR_MODE=false
DOCTOR_REPAIR=false
UPDATE_MODE=false
declare -a CLI_SELECTED=("" "" "" "")  # Brew, Git, Zsh, ASDF

parse_args() {
    for arg in "$@"; do
        case "$arg" in
            --dry-run)    DRY_RUN=true ;;
            --doctor)     DOCTOR_MODE=true ;;
            --repair)     DOCTOR_REPAIR=true ;;
            --update)     UPDATE_MODE=true ;;
            --brew)       CLI_SELECTED[0]=true ;;
            --git)        CLI_SELECTED[1]=true ;;
            --zsh)        CLI_SELECTED[2]=true ;;
            --asdf)       CLI_SELECTED[3]=true ;;
            --profile=core)
                CLI_SELECTED[0]=true; CLI_SELECTED[1]=true
                CLI_SELECTED[2]=true; CLI_SELECTED[3]=true ;;
        esac
    done
}


# ============================================================================
# STEP COUNTER & GLOBALS
# ============================================================================
numberStep=0
step=0
export DOTFILE_PATH
DOTFILE_PATH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOTFILES_VERSION="$(git -C "$DOTFILE_PATH" describe --tags --always --abbrev=7 2>/dev/null || echo "dev")"

# ============================================================================
# LOAD MODULES
# ============================================================================
_lib="${DOTFILE_PATH}/lib"
source "${_lib}/utils/colors.sh"
source "${_lib}/utils/link_config.sh"
source "${_lib}/ui/setup.sh"
source "${_lib}/doctor.sh"
source "${_lib}/install/brew.sh"
source "${_lib}/install/git.sh"
source "${_lib}/install/zsh.sh"
source "${_lib}/install/asdf.sh"
source "${_lib}/update.sh"
source "${_lib}/install/core_setup.sh"

# ============================================================================
# MAIN
# ============================================================================
main() {
    set -uo pipefail  # -e omis intentionnellement : brew list / command -v retournent 1 légitimement
    parse_args "$@"
    if [[ "$DOCTOR_REPAIR" == true && "$DOCTOR_MODE" != true ]]; then
        printf '%s\n' 'Error: --repair requires dotfiles doctor.' >&2
        return 2
    fi
    if [[ "$DOCTOR_MODE" == true ]]; then
        if [[ "$DOCTOR_REPAIR" == true && "$DRY_RUN" == true ]]; then
            printf '%s\n' 'Error: --repair cannot be combined with --dry-run.' >&2
            return 2
        fi
        run_doctor "$DOCTOR_REPAIR"
        return $?
    fi

    # Previews are not logged.
    if [[ "$DRY_RUN" != true ]]; then
        (umask 077; mkdir -p "$LOG_DIR")
        chmod 700 "$LOG_DIR"
        LOG_FILE="${LOG_DIR}/install-$(date '+%Y-%m-%d_%H-%M-%S').log"
        (umask 077; : >> "$LOG_FILE")
        chmod 600 "$LOG_FILE"
    fi

    clear
    print_banner
    activate_homebrew
    check_prerequisites

    # Update non-Homebrew tools without showing the installer menu.
    if [[ "$UPDATE_MODE" == true ]]; then
        numberStep=1
        local update_status=0
        updateNonBrew || update_status=$?
        print_summary
        if [[ "$update_status" -eq 0 ]]; then
            log_success "Non-Homebrew update finished."
        else
            log_error "Some non-Homebrew updates failed; see the log for details."
        fi
        return "$update_status"
    fi

    run_core_setup
}

# Guard: only execute main when run directly (not when sourced for testing).
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    # Keep bootstrap and diagnostics usable without Node. Everything else goes to the CLI.
    case "${1:-}" in
        core|--core)
            main --profile=core "${@:2}"
            ;;
        doctor|--doctor)
            main --doctor "${@:2}"
            ;;
        --profile=core|--dry-run|--brew|--git|--zsh|--asdf|--update)
            main "$@"
            ;;
        *)
            if ! command -v node &>/dev/null; then
                echo "The Dotfiles program manager requires Node.js 20+. Install or activate Node.js, then run dotfiles again." >&2
                exit 1
            fi
            if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then
                echo "The Dotfiles program manager requires Node.js 20 or newer." >&2
                exit 1
            fi
            if [[ ! -d "${DOTFILE_PATH}/node_modules/ink" || ! -d "${DOTFILE_PATH}/node_modules/react" ]]; then
                if ! command -v npm &>/dev/null; then
                    echo "npm is required to install the Dotfiles program manager dependencies." >&2
                    exit 1
                fi
                echo "Installing Dotfiles program manager dependencies..."
                if ! (cd "$DOTFILE_PATH" && npm ci); then
                    echo "Dependency installation failed; see the npm output above." >&2
                    exit 1
                fi
            fi
            exec node "${DOTFILE_PATH}/bin/dotfiles.mjs" "$@"
            ;;
    esac
fi
