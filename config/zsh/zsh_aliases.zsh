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
alias lll='echo "brewcask, setCalibreTmp, gitkraken (open GitKraken with an optional path), kitia (run Kitia), ttop, fshow, fhide, cleanupDS, kdock, addDockSeparator, zipFolders, gpb/git-clean-branches (delete branches gone from their remote, --prune-tags to also delete local-only tags), git-checkout (track a branch from origin, --switch to also switch to it, or create and push it), gbvv (list branches with tracking info), dockerStart (start colima + Portainer), dockerStop (stop Colima), dockerUpdate (backup + update Portainer), dockerUi (open Portainer), ompUntrusted (review an untrusted repository with OMP)"'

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

# ompUntrusted [repo-dir] [omp arguments...]
# Review an untrusted repository with OMP and a restricted config. OMP loads .env, .omp/,
# .mcp.json and more from its launch directory, so it starts in an empty one instead.
ompUntrusted() {
  local config="${DOTFILE_PATH:a}/config/omp/untrusted.yml" repo="${1:-.}" launch_dir
  (( $# )) && shift
  if [[ ! -d "$repo" ]]; then
    echo "ERROR: repository directory not found: $repo" >&2
    echo "Usage: ompUntrusted [repo-dir] [omp arguments...]" >&2
    return 1
  fi
  repo="${repo:A}"
  # OMP does not always report a missing overlay: never start without the restrictions.
  if [[ ! -r "$config" ]]; then
    echo "ERROR: $config is missing. OMP not started." >&2
    return 1
  fi
  if ! launch_dir=$(mktemp -d) || [[ ! -d "$launch_dir" ]]; then
    echo "ERROR: could not create an empty launch directory. OMP not started." >&2
    return 1
  fi
  print -r -- "Repository to review (give this path to the agent): $repo"
  {
    # -q: no directory-change hooks (direnv, asdf...).
    ( cd -q -- "$launch_dir" \
      && PI_BROWSER_RELAY=0 command omp --config "$config" --approval-mode write --no-extensions --no-lsp "$@" )
  } always {
    rmdir -- "$launch_dir" 2>/dev/null || print -r -- "Files were left in $launch_dir"
  }
}

# Docker helpers used by Portainer (below)

# Helper image for one-off containers. Update the version and the digest together.
typeset -g _DOCKER_ALPINE_IMAGE='alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e'

# _docker_warn_public_ports <container> <start function>
# Existing containers keep the port bindings they were created with.
_docker_warn_public_ports() {
  local container="$1" start_fn="$2" binding
  local -a public_ports
  for binding in ${(f)"$(docker inspect --type=container \
      --format='{{range .HostConfig.PortBindings}}{{range .}}{{println .HostIp .HostPort}}{{end}}{{end}}' \
      "$container" 2>/dev/null)"}; do
    [[ "$binding" == (127.*|::1)\ * ]] || public_ports+=("${binding##* }")
  done
  (( ${#public_ports} )) || return 0
  echo "WARNING: '$container' is reachable from the network on port(s): ${public_ports[*]}."
  echo "         Recreate it to listen on 127.0.0.1 only (its data is kept):"
  echo "           docker stop $container && docker rm $container && $start_fn"
}

# _docker_repo_digests <image> — registry digests of a local image, one per line
_docker_repo_digests() {
  docker image inspect --format='{{range .RepoDigests}}{{println .}}{{end}}' "$1" 2>/dev/null \
    | sed -n 's/^.*@//p'
}

# _docker_check_update <container> <image>
# Compares the image that the container runs, not the local tag: a cancelled update
# may already have pulled the tag. Sets reply=(container_image_id remote_digest),
# or an empty reply when the container is up to date.
_docker_check_update() {
  local container="$1" image="$2" image_id remote_digest
  local -a local_digests
  reply=()
  echo "Checking for a new version..."
  image_id=$(docker inspect --type=container --format='{{.Image}}' "$container" 2>/dev/null)
  [[ -n "$image_id" ]] && local_digests=(${(f)"$(_docker_repo_digests "$image_id")"})
  remote_digest=$(docker buildx imagetools inspect "$image" --format '{{json .Manifest}}' \
    2>/dev/null | grep -m1 '"digest"' | awk -F'"' '{print $4}')
  if [[ -z "$remote_digest" ]]; then
    echo "ERROR: Could not fetch remote digest (network issue or buildx not available). Aborting."
    return 1
  fi
  (( ${local_digests[(Ie)$remote_digest]} )) && return 0
  echo "New version available for $image"
  echo "  current: ${local_digests[1]:-unknown}"
  echo "  new:     $remote_digest"
  reply=("$image_id" "$remote_digest")
}

# _docker_confirm_replace <container>
_docker_confirm_replace() {
  local answer=""
  echo -n "Replace container '$1' with this image? [y/N]: "
  read -r answer
  [[ "$answer" == [Yy] ]] && return 0
  echo "Update cancelled."
  return 1
}

# _docker_replace_container <container> <image> <digest> <backup_dir> <backup function> <run function>
# Pulls and checks the image first, then stops the container for a consistent backup.
# The old container is started again unless its backup is valid and it was removed.
_docker_replace_container() {
  setopt localoptions localtraps
  local container="$1" image="$2" digest="$3" backup_dir="$4" backup_fn="$5" run_fn="$6"
  local state restart_old=false

  mkdir -p "$backup_dir" || return 1
  echo "Pulling new image..."
  if ! docker pull "$image"; then
    echo "ERROR: pull failed. Update cancelled, the current container is unchanged."
    return 1
  fi
  if ! _docker_repo_digests "$image" | grep -Fxq -- "$digest"; then
    echo "ERROR: the pulled image is not $digest. Update cancelled, the current container is unchanged."
    return 1
  fi

  TRAPINT() { return 130 }
  TRAPTERM() { return 143 }
  {
    state=$(docker inspect --type=container --format='{{.State.Running}}' "$container" 2>/dev/null)
    if [[ "$state" == true ]]; then
      echo "Stopping '$container'..."
      restart_old=true
      if ! docker stop "$container"; then
        echo "ERROR: could not stop '$container'. Update cancelled."
        return 1
      fi
    fi
    if ! "$backup_fn" "$backup_dir"; then
      echo "ERROR: backup failed. Update cancelled."
      return 1
    fi
    if [[ -n "$state" ]]; then
      echo "Removing old container..."
      if ! docker rm "$container"; then
        echo "ERROR: could not remove '$container'. Update cancelled."
        return 1
      fi
    fi
    restart_old=false
  } always {
    if [[ "$restart_old" == true ]]; then
      echo "Starting the previous '$container' container again..."
      docker start "$container"
    fi
  }

  echo "Starting '$container' with the new image..."
  if ! "$run_fn"; then
    echo "ERROR: '$container' did not start. Backup available at: $backup_dir"
    return 1
  fi
  echo "Update complete. Backup available at: $backup_dir"
}

# docker ui with colima and portainer

# Ports are published on localhost only.
_portainer_run() {
  docker run -d \
    --name portainer \
    --restart=always \
    -p 127.0.0.1:9443:9443 \
    -p 127.0.0.1:9000:9000 \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -v portainer_data:/data \
    portainer/portainer-ce:lts
}

# Archives the portainer_data volume; fails unless the archive is complete and readable.
_portainer_backup() {
  local archive="$1/portainer_data.tar.gz" backup_ok=false
  echo "Backing up portainer_data volume -> $1"
  docker rm -f portainer_backup_tmp &>/dev/null
  if docker run --name portainer_backup_tmp \
      -v portainer_data:/data \
      "$_DOCKER_ALPINE_IMAGE" tar czf /portainer_data.tar.gz -C /data . \
    && docker cp portainer_backup_tmp:/portainer_data.tar.gz "$archive" \
    && [[ -s "$archive" ]] && tar tzf "$archive" >/dev/null; then
    backup_ok=true
  fi
  docker rm -f portainer_backup_tmp &>/dev/null
  [[ "$backup_ok" == true ]] && return 0
  rm -f "$archive"
  return 1
}

dockerStart() {
  colima start

  # If container already exists, just start it instead of creating a new one
  if docker inspect --type=container portainer &>/dev/null; then
    echo "Container 'portainer' already exists. Starting it..."
    _docker_warn_public_ports portainer dockerStart
    docker start portainer
    return
  fi
  _portainer_run
}

dockerUpdate() {
  if ! colima status &>/dev/null; then
    echo "ERROR: Colima is not running. Run 'dockerStart' first."
    return 1
  fi

  local image=portainer/portainer-ce:lts user_backup_path
  local -a reply
  _docker_check_update portainer "$image" || return 1
  if (( ! ${#reply} )); then
    echo "Portainer is already up to date. No update needed."
    return 0
  fi
  _docker_confirm_replace portainer || return 0

  local default_backup="/Volumes/Luffy/Dockers/Backups/Portainer"
  echo -n "Backup path [$default_backup]: "
  read -r user_backup_path
  _docker_replace_container portainer "$image" "${reply[2]}" \
    "${user_backup_path:-$default_backup}/$(date +%Y%m%d_%H%M%S)" _portainer_backup _portainer_run
}

alias dockerStop='colima stop'
alias dockerUi='open http://localhost:9000'

