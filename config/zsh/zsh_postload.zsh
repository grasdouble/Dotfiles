# zsh_postload.zsh — post-OMZ dotfiles config
# Sourced directly from ~/.zshrc (injected by the dotfiles installer).
# DOTFILE_PATH is exported in ~/.zshrc before this file is sourced.
#
# Third-party tools (nvm, conda, etc.) append their config after this block
# in ~/.zshrc — they never touch this file.

# Default Herdr to the repository-managed config; preserve an explicit override.
if [[ -z "${HERDR_CONFIG_PATH:-}" && -n "${DOTFILE_PATH:-}" && -r "${DOTFILE_PATH}/config/herdr/config.toml" ]]; then
  export HERDR_CONFIG_PATH="${DOTFILE_PATH}/config/herdr/config.toml"
fi

# PATH: prioritize Homebrew ARM, fallback to Intel if needed
# Guarded to avoid re-prepending on repeated sourcing (nested shells), which would
# otherwise push asdf shims (added below) behind Homebrew and break version pinning.
case ":$PATH:" in
  *":/opt/homebrew/bin:"*) ;;
  *) export PATH="/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/local/sbin:$PATH" ;;
esac


# LM Studio CLI
export PATH="$HOME/.cache/lm-studio/bin:$PATH"

# ---- Homebrew (prefix detected in zsh_preload.zsh) ----
# Same result as `brew shellenv`, without its subprocess.
if [[ -n "${HOMEBREW_PREFIX:-}" ]]; then
  path=("$HOMEBREW_PREFIX/bin" "$HOMEBREW_PREFIX/sbin" "${path[@]:#$HOMEBREW_PREFIX/(bin|sbin)}")
  # When MANPATH is set, a single leading colon keeps the default man pages.
  [[ -z "${MANPATH:-}" ]] || export MANPATH=":${(j.:.)${(s.:.)MANPATH}}"
  case ":${INFOPATH:-}:" in
    *":$HOMEBREW_PREFIX/share/info:"*) ;;
    *) export INFOPATH="$HOMEBREW_PREFIX/share/info:${INFOPATH:-}" ;;
  esac
fi

# Optional: ensures we are always calling ARM brew (only if present)
if [[ -x /opt/homebrew/bin/brew ]]; then
  alias brew="/opt/homebrew/bin/brew"
  alias upbrew="/opt/homebrew/bin/brew upgrade && /opt/homebrew/bin/brew upgrade --cask --greedy --verbose"
fi


# Point tools that ignore Docker contexts (Testcontainers, some IDEs) at Colima.
# Preserves an explicit DOCKER_HOST. Not gated on the socket, which only exists
# once Colima runs, possibly after this shell started.
if [[ -z "${DOCKER_HOST:-}" ]] && (( $+commands[colima] )); then
  export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
fi

# pnpm setup for global install
export PNPM_HOME="$HOME/Library/pnpm"
[[ -d "$PNPM_HOME" ]] || mkdir -p "$PNPM_HOME"
case ":$PATH:" in
  *":$PNPM_HOME:"*) ;;
  *) export PATH="$PNPM_HOME:$PATH" ;;
esac
# pnpm 12 places global executables in the bin subdirectory.
case ":$PATH:" in
  *":$PNPM_HOME/bin:"*) ;;
  *) export PATH="$PNPM_HOME/bin:$PATH" ;;
esac
# pnpm end

# Initialize asdf (if installed via Homebrew, v0.14+ Go rewrite — no asdf.sh)
# Must win over Homebrew so pinned tool-versions take priority over `brew`-installed
# runtimes (e.g. node). The Homebrew block above moves its directories to the front on
# every sourcing, so we can't just skip-if-present here — that would leave the shims stranded behind Homebrew once re-sourced (e.g. nested/VS Code shells).
# Instead, strip any existing occurrence of the shims dir and re-prepend it fresh,
# guaranteeing it is always first regardless of how many times this file is sourced.
if command -v asdf >/dev/null 2>&1; then
  ASDF_SHIMS_DIR="${ASDF_DATA_DIR:-$HOME/.asdf}/shims"
  path=("$ASDF_SHIMS_DIR" "${path[@]:#$ASDF_SHIMS_DIR}")
  unset ASDF_SHIMS_DIR
  [[ -r ~/.asdf/plugins/java/set-java-home.zsh ]] && . ~/.asdf/plugins/java/set-java-home.zsh
fi

# Shared aliases
[[ -r $DOTFILE_PATH/config/zsh/zsh_aliases.zsh ]] && source $DOTFILE_PATH/config/zsh/zsh_aliases.zsh

# Personal overrides — edit ~/.zsh_custom.zsh freely, it is never overwritten
[[ -r $HOME/.zsh_custom.zsh ]] && source $HOME/.zsh_custom.zsh

# Powerlevel10k config — must be sourced after OMZ
[[ -r $HOME/.p10k.zsh ]] && source $HOME/.p10k.zsh

# Disable automatic correction (suggestions still work, but no more "zsh: correct 'gti' to 'git' [nyae]?")
unsetopt correct
unsetopt correct_all