#!/usr/bin/env bats
# git_clean_branches.bats — Branch and tag cleanup in temporary repositories.

export BATS_TEST_TIMEOUT=60

load 'test_helper'

setup() {
    export REPO_ROOT WORK="${BATS_TEST_TMPDIR}/work"
    git config --global user.name 'Dotfiles Test'
    git config --global user.email 'dotfiles-test@example.invalid'
    git config --global init.defaultBranch main
    git init -q --bare "${BATS_TEST_TMPDIR}/origin.git"
    git init -q "$WORK"
    cd "$WORK" || return 1
    git commit -q --allow-empty -m initial
    git remote add origin "${BATS_TEST_TMPDIR}/origin.git"
    git push -q -u origin main
}

# gone_branch <name> [commit message] — pushes a branch, deletes it on origin, and
# optionally leaves an unpushed commit on it.
gone_branch() {
    git switch -q -c "$1" main
    git push -q -u origin "$1"
    [ -z "${2:-}" ] || git commit -q --allow-empty -m "$2"
    git switch -q main
    git --git-dir="${BATS_TEST_TMPDIR}/origin.git" update-ref -d "refs/heads/$1"
}

CLEAN='source "$REPO_ROOT/config/zsh/zsh_aliases.zsh"; git_clean_branches'

clean() { /bin/zsh -fc "$CLEAN \"\$@\"" zsh "$@" < /dev/null; }

# clean_in_terminal <input> — runs the cleanup on a pseudo-terminal.
clean_in_terminal() {
    { sleep 2; printf "$1"; sleep 1; } | /usr/bin/script -q /dev/null /bin/zsh -fc "$CLEAN"
}

branches() { git for-each-ref --format='%(refname:lstrip=2)' refs/heads | tr '\n' ' '; }

@test "merged gone branches are deleted; live, local-only and unmerged ones are kept without a terminal" {
    gone_branch merged
    gone_branch unmerged 'unpushed work'
    git branch local-only
    git push -q -u origin main:live && git branch -q --track live origin/live

    run clean
    [ "$status" -eq 0 ]
    [[ "$output" == *"unmerged"*"unpushed work"* ]] || return 1
    [[ "$output" == *"Not deleted"* ]] || return 1
    [ "$(branches)" = "live local-only main unmerged " ]
}

@test "piped input cannot confirm the deletion of unmerged branches" {
    gone_branch unmerged 'unpushed work'
    run /bin/zsh -fc "$CLEAN" <<< y
    [ "$(branches)" = "main unmerged " ]
}

@test "unmerged gone branches are deleted when confirmed in a terminal" {
    gone_branch one 'work 1'
    gone_branch two 'work 2'
    run clean_in_terminal 'y\n'
    [[ "$output" == *"git branch -D? [y/N]"* ]] || return 1
    [ "$(branches)" = "main " ]
}

@test "unmerged gone branches are kept on an empty answer or end of input" {
    local input
    gone_branch unmerged 'unpushed work'
    for input in '\n' '\004' 'n\n'; do
        run clean_in_terminal "$input"
        [[ "$output" == *"git branch -D? [y/N]"*"Not deleted."* ]] || return 1
        [ "$(branches)" = "main unmerged " ]
    done
}

@test "a gone branch checked out in a worktree is kept" {
    gone_branch current
    gone_branch elsewhere
    git worktree add -q "${BATS_TEST_TMPDIR}/other: tree" elsewhere
    git switch -q current
    run clean
    [ "$status" -eq 0 ]
    [[ "$output" == *"Keeping elsewhere: checked out in "*"/other: tree"* ]] || return 1
    [ "$(branches)" = "current elsewhere main " ]
}

@test "local-only tags are kept by default, even with fetch.pruneTags, and pruned on request" {
    git tag local-only
    git config fetch.pruneTags true
    run clean
    [ "$status" -eq 0 ]
    [ "$(git tag)" = "local-only" ]

    run clean --prune-tags
    [ "$status" -eq 0 ]
    [ -z "$(git tag)" ]
}

@test "remote tags overwrite local ones, and tags of every remote survive --prune-tags" {
    git init -q --bare "${BATS_TEST_TMPDIR}/fork.git"
    git remote add fork "${BATS_TEST_TMPDIR}/fork.git"
    git tag shared && git push -q origin shared
    git tag on-fork && git push -q fork on-fork
    git commit -q --allow-empty -m next
    git tag -f shared > /dev/null

    run clean --prune-tags
    [ "$status" -eq 0 ]
    [ "$(git tag | tr '\n' ' ')" = "on-fork shared " ]
    [ "$(git rev-parse shared)" = "$(git rev-parse HEAD~1)" ]
}

@test "--prune-tags deletes only tags absent from every remote, including names with slashes" {
    git init -q --bare "${BATS_TEST_TMPDIR}/fork.git"
    git remote add fork "${BATS_TEST_TMPDIR}/fork.git"
    git tag release/v1 && git push -q origin release/v1
    git tag -a -m annotated team/a/v1 && git push -q fork team/a/v1
    git tag v1
    git tag release/v2

    run clean --prune-tags
    [ "$status" -eq 0 ]
    [ "$(git tag | tr '\n' ' ')" = "release/v1 team/a/v1 " ]
}

@test "--prune-tags accepts a remote without tags" {
    git init -q --bare "${BATS_TEST_TMPDIR}/fork.git"
    git remote add fork "${BATS_TEST_TMPDIR}/fork.git"
    git tag on-origin && git push -q origin on-origin
    git tag local-only

    run clean --prune-tags
    [ "$status" -eq 0 ]
    [ "$(git tag)" = "on-origin" ]
}

@test "--prune-tags deletes no tag when a remote is unreachable, but still cleans branches" {
    git init -q --bare "${BATS_TEST_TMPDIR}/fork.git"
    git remote add fork "${BATS_TEST_TMPDIR}/fork.git"
    git tag on-fork && git push -q fork on-fork
    git tag local-only
    gone_branch merged
    git remote set-url fork "${BATS_TEST_TMPDIR}/missing.git"

    run clean --prune-tags
    [ "$status" -eq 1 ]
    [[ "$output" == *"Tags not pruned: could not list the tags of remote 'fork'"* ]] || return 1
    [ "$(git tag | tr '\n' ' ')" = "local-only on-fork " ]
    [ "$(branches)" = "main " ]
}

@test "--prune-tags deletes no tag when a remote becomes unreachable after it was fetched" {
    git init -q --bare "${BATS_TEST_TMPDIR}/fork.git"
    git remote add fork "${BATS_TEST_TMPDIR}/fork.git"
    git tag on-fork && git push -q fork on-fork
    git tag local-only
    mkdir "${BATS_TEST_TMPDIR}/bin"
    cat > "${BATS_TEST_TMPDIR}/bin/git" <<'STUB'
#!/bin/bash
/usr/bin/git "$@"
status=$?
if [[ "$1 $2" == "fetch fork" ]]; then
    echo "first fetch: $status"
    mv "$BATS_TEST_TMPDIR/fork.git" "$BATS_TEST_TMPDIR/gone.git"
fi
exit "$status"
STUB
    chmod +x "${BATS_TEST_TMPDIR}/bin/git"
    export BATS_TEST_TMPDIR

    PATH="${BATS_TEST_TMPDIR}/bin:${PATH}" run clean --prune-tags
    [ "$status" -eq 1 ]
    [[ "$output" == *"first fetch: 0"*"Tags not pruned"* ]] || return 1
    [ "$(git tag | tr '\n' ' ')" = "local-only on-fork " ]
}

@test "--prune-tags deletes no tag in a repository without a remote" {
    git tag local-only
    git remote remove origin
    run clean --prune-tags
    [ "$status" -eq 1 ]
    [[ "$output" == *"Tags not pruned: the repository has no remote"* ]] || return 1
    [ "$(git tag)" = "local-only" ]
}

@test "an unreachable remote, an unknown option, or a missing repository is an error" {
    run clean --nope
    [ "$status" -eq 2 ]
    git remote set-url origin "${BATS_TEST_TMPDIR}/missing.git"
    run clean
    [ "$status" -eq 1 ]
    cd "$HOME" || return 1
    run clean
    [ "$status" -ne 0 ]
}
