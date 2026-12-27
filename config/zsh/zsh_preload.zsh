# zsh_preload.zsh — Oh My Zsh pre-load overrides
# Sourced directly from ~/.zshrc (injected by the dotfiles installer).
# DOTFILE_PATH is exported in ~/.zshrc before this file is sourced.
#
# Overrides the OMZ defaults (theme, plugins, options) set earlier
# in the OMZ-generated ~/.zshrc.

# Enable Powerlevel10k instant prompt. Must stay at the top.
if [[ -r "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh" ]]; then
  source "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh"
fi

# Homebrew: Apple Silicon prefix first, then Intel. These are the static values of
# `brew shellenv`, which costs a subprocess; zsh_postload.zsh sets the PATH part.
if [[ -x /opt/homebrew/bin/brew ]]; then
  export HOMEBREW_PREFIX="/opt/homebrew" HOMEBREW_REPOSITORY="/opt/homebrew"
elif [[ -x /usr/local/bin/brew ]]; then
  export HOMEBREW_PREFIX="/usr/local" HOMEBREW_REPOSITORY="/usr/local/Homebrew"
fi
if [[ -n "${HOMEBREW_PREFIX:-}" ]]; then
  export HOMEBREW_CELLAR="$HOMEBREW_PREFIX/Cellar"
  # Completions of Homebrew formulae (asdf, ...): only seen if set before OMZ runs compinit.
  fpath=("$HOMEBREW_PREFIX/share/zsh/site-functions" "${fpath[@]:#$HOMEBREW_PREFIX/share/zsh/site-functions}")
fi

# Oh My Zsh is pinned in lib/install/pins.txt; `main.sh --update` moves it.
zstyle ':omz:update' mode disabled
ZSH_THEME="powerlevel10k/powerlevel10k"
ENABLE_CORRECTION="true"
HIST_STAMPS="dd/mm/yyyy"
plugins=(git vscode k zsh-autosuggestions zsh-syntax-highlighting)
