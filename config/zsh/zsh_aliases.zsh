# ############################################################################
# ALIAS (COMMONS)
#   ------------------------------------------------------------
#   ttop:  Recommended 'top' invocation to minimize resources
#   ------------------------------------------------------------
alias ttop="top -R -F -s 10 -o rsize"
# ############################################################################
# ALIAS (MAC)
#   ------------------------------------------------------------
#   finderShowHidden:   Show hidden files in Finder
#   finderHideHidden:   Hide hidden files in Finder
#   ------------------------------------------------------------
alias fshow='defaults write com.apple.finder AppleShowAllFiles YES; killall Finder'
alias fhide='defaults write com.apple.finder AppleShowAllFiles NO; killall Finder'
#   ------------------------------------------------------------
#   cleanupDS:  Recursively delete .DS_Store files
#   ------------------------------------------------------------
alias cleanupDS="find . -type f -name '*.DS_Store' -ls -delete"
#   ------------------------------------------------------------
#       Manage Dock
#   ------------------------------------------------------------
alias kdock='killall Dock'
alias addDockSeparator='defaults write com.apple.dock persistent-apps -array-add '\''{tile-type="small-spacer-tile";}'\'' && killall Dock'
# ############################################################################
alias ll='k -h'
# ############################################################################
# Fix python link for asdf
# alias python=/usr/bin/python3
# ############################################################################
alias brewcask='brew upgrade --cask --greedy --verbose'
alias zipFolders='for i in */; do zip -r "${i%/}.zip" "$i"; done'
alias setCalibreTmp='code ~/Library/Preferences/calibre/macos-env.txt'

# Launch the GitKraken desktop app with an optional repository path.
alias gitkraken='/Applications/Developments/GitKraken.app/Contents/MacOS/GitKraken'

# Dotfiles CLI and program manager dashboard
alias dotfiles='bash "$DOTFILE_PATH/main.sh"'
alias kitia='PNPM_CONFIG_MINIMUM_RELEASE_AGE_EXCLUDE='\''["@grasdouble/kitia"]'\'' pnpm dlx @grasdouble/kitia@latest'

# list of all aliases
alias lll='echo "brewcask, setCalibreTmp, gitkraken (open GitKraken with an optional path), kitia (run Kitia), ttop, fshow, fhide, cleanupDS, kdock, addDockSeparator, zipFolders, gpb/git-clean-branches (delete branches gone from their remote, --prune-tags to also delete local-only tags), git-checkout (track a branch from origin, --switch to also switch to it, or create and push it), gbvv (list branches with tracking info), dockerStart (start colima + Portainer), dockerStop (stop Colima), dockerUpdate (backup + update Portainer), dockerUi (open Portainer) — see zsh_forgejo.zsh for forgejoStart/Stop/Update/Ui/Sync/BackfillCommits"'

alias gpb='git-clean-branches'
alias gbvv='git branch -vv'

# GITHUB FAST ACCESS
# git_clean_branches [--prune-tags]
# Updates every remote, then deletes local branches whose upstream is gone.
# Branches not merged into HEAD are deleted only after confirmation in a terminal.
# --prune-tags also deletes local tags that exist on no remote.
git_clean_branches() {
  local prune_tags=false
  if [[ "$#" -eq 1 && "$1" == "--prune-tags" ]]; then
    prune_tags=true
  elif [[ "$#" -ne 0 ]]; then
    echo "Usage: git-clean-branches [--prune-tags]" >&2
    return 2
  fi

  local -a remotes gone unmerged local_tags remote_tags stale_tags
  local entry branch worktree remote listing prune_error="" answer="" failed=0
  remotes=(${(f)"$(git remote)"}) || return

  # Remote wins for the tags: we force the update of the tags from each remote.
  # --no-prune-tags overrides a fetch.pruneTags setting.
  for remote in "${remotes[@]}"; do
    git fetch "$remote" --tags --force --prune --no-prune-tags || failed=1
  done
  if [[ "$prune_tags" == true ]]; then
    # Read local tags first: one created and pushed during the listing is then never a candidate.
    local_tags=(${(f)"$(git for-each-ref --format='%(refname:lstrip=2)' refs/tags)"}) || return
    (( ${#remotes} )) || prune_error="the repository has no remote"
    for remote in "${remotes[@]}"; do
      if ! listing="$(git ls-remote --tags --refs "$remote")"; then
        prune_error="could not list the tags of remote '$remote'"
        break
      fi
      remote_tags+=("${(@)${(@f)listing}#*refs/tags/}")
    done
    if [[ -n "$prune_error" ]]; then
      echo "Tags not pruned: $prune_error." >&2
      failed=1
    else
      stale_tags=(${local_tags:|remote_tags})
      if (( ${#stale_tags} )); then
        git tag -d -- "${stale_tags[@]}" || failed=1
      fi
    fi
  fi

  gone=(${(f)"$(git for-each-ref --format='%(upstream:track,nobracket):%(refname:lstrip=2):%(worktreepath)' refs/heads)"})
  for entry in "${(@M)gone:#gone:*}"; do
    IFS=: read -r _ branch worktree <<< "$entry"
    if [[ -n "$worktree" ]]; then
      echo "Keeping $branch: checked out in $worktree"
    elif git merge-base --is-ancestor "refs/heads/$branch" HEAD 2>/dev/null; then
      git branch -d -- "$branch" || failed=1
    else
      unmerged+=("$branch")
    fi
  done
  (( ${#unmerged} )) || return "$failed"

  echo "Gone branches not merged into HEAD (their commits may exist nowhere else):"
  for branch in "${unmerged[@]}"; do
    git for-each-ref --format='  %(refname:lstrip=2)  %(objectname:short) %(contents:subject)' "refs/heads/$branch"
  done
  if [[ ! -t 0 ]]; then
    echo "Not deleted: run git-clean-branches in a terminal to confirm."
    return "$failed"
  fi
  echo -n "Delete them with git branch -D? [y/N] "
  read -r answer || answer=""
  if [[ "$answer" == [Yy] ]]; then
    git branch -D -- "${unmerged[@]}" || failed=1
  else
    echo "Not deleted."
  fi
  return "$failed"
}
alias git-clean-branches='git_clean_branches'

git_checkout() {
  local checkout=false
  if [[ "$#" -eq 2 && "$1" == "--switch" ]]; then
    checkout=true
    shift
  fi
  if [[ "$#" -ne 1 ]]; then
    echo "Usage: git-checkout [--switch] <branch>" >&2
    return 2
  fi

  local branch="$1"
  if ! git check-ref-format --branch "$branch" >/dev/null 2>&1; then
    echo "Invalid branch name: $branch" >&2
    return 2
  fi
  if ! git rev-parse --show-toplevel >/dev/null 2>&1; then
    echo "git-checkout must be run inside a Git repository." >&2
    return 1
  fi
  if ! git remote get-url origin >/dev/null 2>&1; then
    echo "The Git repository has no 'origin' remote." >&2
    return 1
  fi

  local remote_ref
  if ! remote_ref="$(git ls-remote --heads origin "refs/heads/${branch}")"; then
    echo "Could not query branch '$branch' on remote 'origin'." >&2
    return 1
  fi

  local local_branch_exists=false
  if git show-ref --quiet --verify "refs/heads/${branch}"; then
    local_branch_exists=true
  fi

  if [[ -n "$remote_ref" ]]; then
    if [[ "$local_branch_exists" == true ]]; then
      git fetch origin "+refs/heads/${branch}:refs/remotes/origin/${branch}" || return
      if [[ "$checkout" == true ]]; then
        git switch "$branch" || return
        git branch --set-upstream-to="origin/${branch}" "$branch"
      else
        git branch --set-upstream-to="origin/${branch}" "$branch"
      fi
    else
      git fetch origin "+refs/heads/${branch}:refs/remotes/origin/${branch}" || return
      if [[ "$checkout" == true ]]; then
        git switch --track -c "$branch" "origin/$branch"
      else
        git branch --track "$branch" "origin/$branch"
      fi
    fi
    return
  fi

  if [[ "$local_branch_exists" == true ]]; then
    git switch "$branch" || return
  else
    git switch -c "$branch" || return
  fi
  git push --set-upstream origin "HEAD:refs/heads/${branch}"
}
alias git-checkout='git_checkout'

# docker ui with colima and portainer

dockerStart() {
  colima start

  # If container already exists, just start it instead of creating a new one
  if docker inspect portainer &>/dev/null; then
    echo "Container 'portainer' already exists. Starting it..."
    docker start portainer
    return
  fi

  docker run -d \
    --name portainer \
    --restart=always \
    -p 9443:9443 \
    -p 9000:9000 \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -v portainer_data:/data \
    portainer/portainer-ce:lts
}

dockerUpdate() {
  # 1. Check Colima is running
  if ! colima status &>/dev/null; then
    echo "ERROR: Colima is not running. Run 'dockerStart' first."
    return 1
  fi

  # 2. Check if a new version is available
  echo "Checking for a new version..."
  local local_digest
  local_digest=$(docker inspect --format='{{index .RepoDigests 0}}' \
    portainer/portainer-ce:lts 2>/dev/null | cut -d'@' -f2)
  local remote_digest
  remote_digest=$(docker buildx imagetools inspect \
    portainer/portainer-ce:lts --format '{{json .Manifest}}' \
    2>/dev/null | grep -m1 '"digest"' | awk -F'"' '{print $4}')

  if [[ -z "$remote_digest" ]]; then
    echo "ERROR: Could not fetch remote digest (network issue or buildx not available). Aborting."
    return 1
  fi
  if [[ -n "$local_digest" && "$remote_digest" == "$local_digest" ]]; then
    echo "Portainer is already up to date. No update needed."
    return 0
  fi
  echo "New version available."

  # 3. Ask for backup path
  local default_backup="/Volumes/Luffy/Dockers/Backups/Portainer"
  echo -n "Backup path [$default_backup]: "
  read -r user_backup_path
  local backup_root="${user_backup_path:-$default_backup}"
  local backup_dir="$backup_root/$(date +%Y%m%d_%H%M%S)"

  # 4. Archive portainer_data volume
  echo "Backing up portainer_data volume -> $backup_dir"
  mkdir -p "$backup_dir" || return 1
  local archive="$backup_dir/portainer_data.tar.gz" backup_ok=false
  docker rm -f portainer_backup_tmp &>/dev/null
  # 5. Continue only with a complete, readable archive
  if docker run --name portainer_backup_tmp \
      -v portainer_data:/data \
      alpine tar czf /portainer_data.tar.gz -C /data . \
    && docker cp portainer_backup_tmp:/portainer_data.tar.gz "$archive" \
    && [[ -s "$archive" ]] && tar tzf "$archive" >/dev/null; then
    backup_ok=true
  fi
  docker rm -f portainer_backup_tmp &>/dev/null
  if [[ "$backup_ok" != true ]]; then
    rm -f "$archive"
    echo "ERROR: backup failed. Update cancelled."
    return 1
  fi

  # 6. stop → rm → pull → run
  echo "Stopping and removing old container..."
  docker rm -f portainer

  echo "Pulling new image..."
  docker pull portainer/portainer-ce:lts

  echo "Restarting Portainer..."
  docker run -d \
    --name portainer \
    --restart=always \
    -p 9443:9443 \
    -p 9000:9000 \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -v portainer_data:/data \
    portainer/portainer-ce:lts

  # 7. Done
  echo "Update complete. Backup available at: $backup_dir"
}

alias dockerStop='colima stop'
alias dockerUi='open http://localhost:9000'

