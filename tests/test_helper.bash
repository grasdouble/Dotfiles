# shellcheck shell=bash
# shellcheck disable=SC2034  # Globals are used by the sourced modules.
# test_helper.bash — shared setup for bats test files
#
# Points HOME and LOG_DIR at a temporary directory, then sources main.sh
# (its BASH_SOURCE guard keeps main() from running).
#
# Usage in .bats files:
#   load 'test_helper'
#
# macOS runs bats with Bash 3.2, where a false `[[ … ]]` or `(( … ))` does not
# fail a test unless it is the last command. Always append `|| return 1`.

# Resolve the repo root relative to this file
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Keep asdf shims (node) working once HOME moves.
export ASDF_DATA_DIR="${ASDF_DATA_DIR:-${HOME}/.asdf}"
export HOME="${BATS_TEST_TMPDIR:-${BATS_RUN_TMPDIR}}/home"
export XDG_CONFIG_HOME="${HOME}/.config"
export LOG_DIR="${HOME}/.dotfiles-logs"
unset ZSH ZSH_CUSTOM GIT_CONFIG_GLOBAL
mkdir -p "$HOME"

# shellcheck source=../main.sh
source "${REPO_ROOT}/main.sh"

# Never fall back to the Homebrew installed on this machine.
HOMEBREW_PREFIXES=("${HOME}/homebrew")

# setup_core_sandbox
# Prepares a non-dry-run core setup: a throwaway repo copy as DOTFILE_PATH and a
# PATH that holds only stubs and system tools. Control the stubs with:
#   FAIL        space-separated commands to fail: "brew:zsh", "asdf:java", "clone:k",
#               "curl:omz", "curl:homebrew", "curl:font", "omz" (installer run)
#   $CALLS      file that records brew, asdf and Oh My Zsh installer calls
#   $STATE      directory with one file per installed formula
setup_core_sandbox() {
    export DOTFILE_PATH="${BATS_TEST_TMPDIR}/dot files"
    export STUBS="${BATS_TEST_TMPDIR}/bin" CALLS="${BATS_TEST_TMPDIR}/calls" STATE="${BATS_TEST_TMPDIR}/formulae"
    export FAIL="" TERM=dumb
    unset ASDF_DATA_DIR
    mkdir -p "$DOTFILE_PATH" "$STUBS" "$STATE"
    cp -R "${REPO_ROOT}/config" "$DOTFILE_PATH/"
    : > "$CALLS"
    export PATH="${STUBS}:/usr/bin:/bin:/usr/sbin:/sbin"

    cat > "${STUBS}/brew" <<'STUB'
#!/bin/bash
echo "brew $*" >> "$CALLS"
case "$1" in
    list) [[ -e "$STATE/$3" ]] ;;
    install) [[ " $FAIL " != *" brew:$2 "* ]] && touch "$STATE/$2" ;;
    shellenv) printf 'export PATH="%s:$PATH"\n' "$(cd "$(dirname "$0")" && pwd)" ;;
esac
STUB
    cat > "${STUBS}/asdf" <<'STUB'
#!/bin/bash
cat > /dev/null
echo "asdf $*" >> "$CALLS"
if [[ "$1 $2" == "plugin list" ]]; then printf '%s\n' ${ASDF_PLUGINS:-}; exit 0; fi
[[ "$1" != install || " $FAIL " != *" asdf:$2 "* ]]
STUB
    cat > "${STUBS}/git" <<'STUB'
#!/bin/bash
[[ "$1" == clone ]] || exec /usr/bin/git "$@"
destination="${!#}"
[[ " $FAIL " != *" clone:$(basename "$destination") "* ]] && mkdir -p "$destination"
STUB
    cat > "${STUBS}/curl" <<'STUB'
#!/bin/bash
for url in "$@"; do :; done
case "$url" in
    *Homebrew*) name=homebrew ;;
    *ohmyzsh*) name=omz ;;
    *nerd-fonts*) name=font ;;
    *) exit 0 ;;
esac
[[ " $FAIL " != *" curl:$name "* ]] || exit 22
case "$name" in
    homebrew) echo 'mkdir -p "$HOME/homebrew/bin" && mv "$STUBS/hidden-brew" "$HOME/homebrew/bin/brew"' ;;
    omz) cat <<'INSTALLER'
echo "omz KEEP_ZSHRC=$KEEP_ZSHRC" >> "$CALLS"
mkdir -p "$ZSH"
echo 'echo OMZ_LOADED' > "$ZSH/oh-my-zsh.sh"
case " $FAIL " in *" omz "*) exit 1 ;; esac
[ "$KEEP_ZSHRC" = yes ] || printf 'export ZSH="$HOME/.oh-my-zsh"\nsource $ZSH/oh-my-zsh.sh\n' > "$HOME/.zshrc"
INSTALLER
        ;;
    font) printf 'font' > "$2" ;;
esac
STUB
    printf '#!/bin/bash\nexit 0\n' | tee "${STUBS}/gpg" "${STUBS}/osascript" > /dev/null
    chmod +x "$STUBS"/*

    DRY_RUN=false
    INSTALL_RESULTS=()
    CLI_SELECTED=("" "" "" "")
    step=0
    numberStep=4
}
