#!/bin/bash
# Third-party Git checkouts pinned to a commit in pins.txt.
# Sourced: provides checkout_pin; requires lib/utils/colors.sh.
# Run directly (`bash lib/install/pins.sh`): moves every pin to its newest upstream commit.
PINS_FILE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/pins.txt"

# fetch_pin <directory> <commit> [fetch option]
# Each pinned commit keeps its own remote-tracking ref, so a former pin stays reachable
# from a remote ref and checkout_pin does not mistake it for a local commit.
fetch_pin() {
    git -C "$1" fetch --quiet --no-tags ${3:+"$3"} origin "+$2:refs/remotes/origin/pin-$2" \
        && git -C "$1" checkout --quiet --detach "$2"
}

# checkout_pin <name> <directory>
# Clones the pinned commit, or moves an existing checkout to it. A checkout with
# local changes or commits is reported as an error and left untouched.
checkout_pin() {
    local name="$1" dir="$2" pin url commit changes local_commits download depth=""
    pin="$(awk -v name="$name" '$1 == name { print $2, $3; exit }' "$PINS_FILE")"
    url="${pin% *}" commit="${pin#* }"
    if [[ ! "$commit" =~ ^[0-9a-f]{40}$ ]]; then
        log_error "No commit is pinned for ${name} in ${PINS_FILE}."
        return 1
    fi

    if [[ ! -e "$dir" ]]; then
        # Download elsewhere: an interrupted clone must not look like an installed one.
        download="$(mktemp -d "${HOME}/.dotfiles-download.XXXXXX")" || return 1
        # compinit rejects completion directories that others can write to.
        if ! (umask g-w,o-w && git init --quiet "${download}/repo" \
            && git -C "${download}/repo" remote add origin "$url" \
            && fetch_pin "${download}/repo" "$commit" --depth=1 \
            && mkdir -p "$(dirname "$dir")" && mv "${download}/repo" "$dir"); then
            rm -rf "$download"
            log_error "Could not clone ${name} from ${url}."
            return 1
        fi
        rm -rf "$download"
        log_success "Installed ${name} at ${commit:0:7}"
        return 0
    fi

    if [[ "$(git -C "$dir" rev-parse HEAD)" == "$commit" ]]; then
        log_info "${name} is already at ${commit:0:7}"
        return 0
    fi
    if ! changes="$(git -C "$dir" status --porcelain --untracked-files=no)" \
        || ! local_commits="$(git -C "$dir" rev-list -1 HEAD --not --remotes)"; then
        log_error "Could not read the Git state of ${dir}."
        return 1
    fi
    if [[ -n "$changes" || -n "$local_commits" ]]; then
        log_error "Local changes or commits detected in ${dir}; refusing to update it."
        return 1
    fi
    [[ "$(git -C "$dir" rev-parse --is-shallow-repository)" == true ]] && depth=--depth=1
    if ! fetch_pin "$dir" "$commit" "$depth"; then
        log_error "Could not move ${dir} to ${commit}."
        return 1
    fi
    log_success "Moved ${name} to ${commit:0:7}"
}

# Rewrites pins.txt only when every repository answered.
move_pins() {
    local line name url commit latest updated
    updated="$(mktemp)" || return 1
    while IFS= read -r line <&3 || [[ -n "$line" ]]; do
        read -r name url commit <<< "$line"
        if [[ -n "$name" && "$name" != \#* ]]; then
            latest="$(GIT_TERMINAL_PROMPT=0 git ls-remote "$url" HEAD)"
            latest="${latest%%[[:space:]]*}"
            if [[ ! "$latest" =~ ^[0-9a-f]{40}$ ]]; then
                echo "Could not read the newest commit of ${url}; no pin was moved." >&2
                rm -f "$updated"
                return 1
            fi
            [[ "$latest" == "$commit" ]] || echo "${name}: ${url%.git}/compare/${commit}...${latest}"
            line="${name} ${url} ${latest}"
        fi
        printf '%s\n' "$line" >> "$updated"
    done 3< "$PINS_FILE"
    if ! cat "$updated" > "$PINS_FILE"; then
        rm -f "$updated"
        return 1
    fi
    rm -f "$updated"
    echo "Review the changes listed above and \`git diff\`, then apply them with \`bash main.sh --update\`."
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    move_pins
fi
