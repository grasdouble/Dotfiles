```
  ██████╗  ██████╗ ████████╗███████╗██╗██╗     ███████╗███████╗
  ██╔══██╗██╔═══██╗╚══██╔══╝██╔════╝██║██║     ██╔════╝██╔════╝
  ██║  ██║██║   ██║   ██║   █████╗  ██║██║     █████╗  ███████╗
  ██║  ██║██║   ██║   ██║   ██╔══╝  ██║██║     ██╔══╝  ╚════██║
  ██████╔╝╚██████╔╝   ██║   ██║     ██║███████╗███████╗███████║
  ╚═════╝  ╚═════╝    ╚═╝   ╚═╝     ╚═╝╚══════╝╚══════╝╚══════╝
```

Personal macOS developer environment setup — by Noofreuuuh

## What gets installed

| Component | Description |
|-----------|-------------|
| [Homebrew](https://brew.sh/) | Package manager |
| [Git](https://git-scm.com/) | Version control — prompts for a missing global username or email (recommends your GitHub noreply address for the email) |
| [Zsh + Oh My Zsh](https://ohmyz.sh/) | Shell + PowerLevel10k theme, plugins, aliases |
| [ASDF](https://asdf-vm.com/) | Runtime version manager — installs the Node.js, pnpm, Yarn, and Java versions pinned in `config/asdf/tool-versions`, plus the Python plugin without a version |

The first-run shell setup installs only core prerequisites (Homebrew, Git, Zsh, ASDF, and runtimes). Individual applications, categories, and profiles are managed separately through the Ink program manager. Each category has a file in `config/programs/catalog/` with separate `cask` and `formula` arrays; the category is supplied by the index and need not be repeated on each entry. Curated profiles live in `config/programs/profiles.json`, recipe display labels in `config/programs/recipes.json`, and `config/programs.json` defines category file order.

Each program entry has an `active` boolean. Set it to `false` to keep the data while excluding the program from listings, selection, and profiles. This does not uninstall it; `remove <id>` remains available. Set it back to `true` to reactivate it.

## Usage

### One-liner (new machine)

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/grasdouble/Dotfiles/main/bootstrap.sh)"
```

The bootstrap installs core prerequisites only. The first time you run `dotfiles` after Node.js 20+ is available, the program manager installs its npm dependencies automatically.

### Manual setup and program manager

```bash
git clone https://github.com/grasdouble/Dotfiles.git ~/Dotfiles
cd ~/Dotfiles
bash main.sh core             # Base setup: Brew, Git, Zsh, ASDF
bash main.sh                  # Show CLI help
bash main.sh --tui             # Open the interactive program manager
```

The launcher installs its npm dependencies automatically when needed, regardless of the current directory. `bash main.sh core` works without Node.js and installs only core prerequisites, never application bundles. Preview it with `bash main.sh core --dry-run`.

Core setup is safe to run again: installed formulae are skipped, an existing global Git identity is kept, and pinned versions are never changed. Files it replaces or edits (`~/.zshrc`, `~/.p10k.zsh`, `~/.tool-versions`, and `~/.oh-my-zsh` if you confirm its reinstallation) are first kept next to the original as `<name>.pre-dotfiles.<timestamp>.<pid>`. If any component fails, the summary marks it as failed and the command exits with a non-zero status. Logs go to `~/.dotfiles-logs`, or to `LOG_DIR` when it is set; dry runs are not logged.

The CLI requires Node.js 20 or newer. ASDF provides the configured Node.js version after core setup.

### Program manager commands

```bash
bash main.sh list
bash main.sh list --category Games
bash main.sh list --category Languages
bash main.sh install --category Games --dry-run
bash main.sh drift
bash main.sh drift --json
bash main.sh install steam visual-studio-code --dry-run
bash main.sh reinstall steam --dry-run
bash main.sh install --category Languages --dry-run
bash main.sh install --category Development --dry-run
bash main.sh install --profile pro --dry-run
bash main.sh remove steam --dry-run
bash main.sh remove steam --yes
bash main.sh profiles
bash main.sh doctor
bash main.sh doctor --repair
bash main.sh update --dry-run
```

IDs and categories are listed by `list`; `list --json` emits the catalogue, Homebrew-detected install state, and installed package versions (`null` when unavailable). Run `install --category Games` to install all applications in a category, or use `install <id...>` / `install --profile <name>` for individual programs and curated profiles. Installed packages are skipped unless Homebrew's installed Cask metadata shows that an app's recorded destination differs from the catalog's `appdir`; then `install` reinstalls that Cask into the new directory and, after a successful reinstall, removes the previous `.app` bundle reported by Homebrew. `list` marks these entries as needing reinstallation. In the Ink manager, use `←/→` to choose a category, `A` to select all its programs, then `Enter` to review the installation; `Space` still selects individual programs. The highlighted program's details and `list` output show installed versions. Press `I`/`i` while an installed program is highlighted to reinstall it; with multiple programs selected, the same shortcut reinstalls the installed selections. Press `R`/`r` to remove the selection; removal uses Homebrew uninstall and does not request `--zap`.

Every install, reinstall, and removal in the Ink manager first opens a confirmation screen listing the exact Homebrew commands, bundled packages, configuration changes, and old `.app` bundles to delete. Scroll long lists with `↑/↓` or `PgUp/PgDn`, press `Y` to confirm, or `N`/`Esc` to cancel. A bundle's remaining packages are listed and removed even when its main program is not installed. Removals keep dependencies that become unused; run `brew autoremove` to remove them. On the command line, `remove` without `--yes` prints this plan and changes nothing. If one program fails, the others still run. Letter shortcuts work in either case, and text can be pasted into the filter.

The manager needs a terminal of at least 60x16. From 100x24 the details appear beside the list; in smaller terminals `D` opens them over it. Move with the arrows, `J`/`K`, `PgUp`/`PgDn`, `Home`/`End`, or `g`/`G`. The line above the list always shows how many programs are selected and how many of those the current view hides; `S` shows the whole selection and `C` clears it. `Tab` switches between the catalog, available, installed, attention (unknown, `APPDIR OLD`, or outdated), and selected views. `Esc` clears the filter first, then the selection, and never quits; use `Q` or `Ctrl-C`. `P` opens the profiles with their installed and missing counts, and selects the missing programs of the chosen one. `D` shows the description Homebrew has for the highlighted program, and `H` opens its homepage.

The manager asks `brew outdated` for newer versions in the background and marks those programs `OUTDATED`. `O` upgrades the outdated programs of the selection, or the highlighted one, after the usual confirmation. Pinned packages are left out, and so are the apps Homebrew skips by default because they update themselves. An outdated app in the wrong folder is reinstalled in its configured one.

`M` opens the maintenance menu: the drift report (read-only, `A` selects the missing programs), the doctor, the doctor repair, an update preview, and the update. The repair and the update ask for confirmation; the update modifies the tracked file `config/asdf/tool-versions`. These tasks run in the normal terminal, `Ctrl-C` stops them, and their output is shown afterwards and saved to `maintenance-<date>.log`.

The footer lists the actions available now, and `?` shows all of them. Set `NO_COLOR` to disable colors and text styles.

A confirmed operation leaves the full-screen interface and runs in the normal terminal, so Homebrew's output stays in the scrollback and password or `y/n` prompts work as usual. A header such as `3/8 · Installing Slack` precedes each program. Keys typed before a command starts are discarded. `Ctrl-C` interrupts the current program and leaves the remaining ones not run. Answering `n` (or pressing `Esc` or `Ctrl-C`) at Homebrew's own prompt also stops the batch, as does a Homebrew failure without an error message, which looks the same. A results screen then lists what failed, was not run, succeeded, or was skipped, with error excerpts and the log path: press `R` to review a retry of the failed and not-run programs, or `Enter`/`Esc` to return to the catalog, where they stay selected. Logs are written to `programs-<date>.log` in `LOG_DIR` (default `~/.dotfiles-logs`); they contain commands, results, and error output, but not Homebrew's standard output.

`drift` is read-only. It compares the active catalogue with Homebrew's installed formulae and Casks. It reports missing catalog programs, explicitly installed formula leaves and Casks not represented in the catalog, and installed applications whose destination differs from `appdir`; formula dependencies are excluded. Core setup formulae and recipe bundle formulae are recognized as managed. Use `drift --json` for machine-readable output, including installed versions. The catalog does not pin expected package versions, so version differences cannot be reported.

In the Ink dashboard, an installed Cask with a changed destination is marked `APPDIR OLD` in the status column and details. Select it and press `Enter`, then confirm, to reinstall it at the catalog's current `appdir`; the confirmation shows the old app bundle that will be deleted.

If `brew list` fails (for example, because an installed package belongs to an untrusted tap), the dashboard keeps the affected package kind `UNKNOWN`, displays the failed command and Homebrew's error, and preserves known states for the other kind. If `brew info` fails, the dashboard reports that moved apps cannot be detected. Press `E` for the full error and `U` to refresh after resolving the Homebrew issue. `list` prints full diagnostics to stderr and exits with status 1; `list --json` still emits its JSON array on stdout, with `installed: null` for unknown states. `drift` refuses to produce an incomplete report, and install/reinstall/remove refuse packages whose installed state is unknown. Dotfiles never trusts taps or bypasses Homebrew's trust checks automatically.


Colima is managed as one bundle: `install colima` and `reinstall colima` also ensure QEMU, Docker CLI, and Buildx, and add Homebrew's `lib/docker/cli-plugins` directory to `~/.docker/config.json` under `cliPluginsExtraDirs`. Removing Colima removes those formulae and only that managed directory entry; other Docker config settings are preserved.

When Colima is installed, new shells export `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock` for tools that ignore Docker contexts, such as Testcontainers. A `DOCKER_HOST` you already set is kept. While it is set, `docker context use` has no effect: run `unset DOCKER_HOST` first, or override it in `~/.zsh_custom.zsh`.

`bash main.sh doctor`, `bash main.sh update`, and the core setup command remain separate from application management.

`dotfiles --doctor` reports broken symlinks and runs `node --version`, showing the error if Node cannot start. `dotfiles --doctor --repair` restores missing `~/.tool-versions` and `~/.p10k.zsh` links and repairs broken links whose old targets match the corresponding Dotfiles config paths. It leaves existing files, valid links, and unrelated broken links untouched. Run repairs from your permanent checkout: the new links point to the checkout running the command.

The `git-checkout <branch>` Zsh helper checks `origin`: if the branch exists there, it fetches and tracks it but stays on the current branch; use `git-checkout --switch <branch>` to switch to it too. If the branch is missing from `origin`, it switches to the local branch, creating it if needed, and pushes it with upstream tracking.

`git-clean-branches` (alias `gpb`) fetches every remote, with remote tags overwriting local ones, and deletes local branches whose upstream is gone. Branches not merged into the current `HEAD`, including squash-merged ones, are listed and deleted only if you confirm in a terminal. Local-only tags are kept unless you pass `--prune-tags`, which deletes the local tags that no remote has. It deletes no tag if the repository has no remote or if the tags of any remote cannot be listed.

`dockerUpdate` shows the digest of the new Portainer image and asks for confirmation. It pulls the image, stops the container, and backs up its data; the old container is removed only once the backup is verified, and is started again if the backup fails or you press `Ctrl-C`. Portainer (ports 9000 and 9443) listens on `127.0.0.1` only. A container created before this restriction keeps its old bindings: `dockerStart` warns about them and prints the command that recreates it.

`ompUntrusted [repo-dir]` starts OMP to review a repository you do not trust (default: the current directory), with `config/omp/untrusted.yml`, write approvals, and no extensions or language servers. OMP starts in an empty temporary directory, so it does not load the repository's `.env`, `.omp/`, or `.mcp.json` at startup. The command prints the repository's path: give it to the agent in your prompt. The temporary directory is deleted afterwards unless files were left in it. Arguments after `repo-dir` are passed to `omp`.

### Update non-Homebrew tools

```bash
cd ~/Dotfiles
git pull --ff-only
bash main.sh --update
```

`--update` moves Oh My Zsh, its Git plugins, and the ASDF plugins to the commits pinned in `lib/install/pins.txt`; a checkout with local changes or commits is reported and left untouched, and other ASDF plugins are not updated. It updates Node.js and pnpm to their latest versions, Java to the newest release of its pinned vendor and major version, declared global npm packages to the newest release published at least 7 days ago, Neovim plugins, Tree-sitter parsers, and the Nerd Font. It keeps the Mason tools at the versions pinned in `config/nvim/lua/plugins.lua`. It changes two tracked files, `config/asdf/tool-versions` and `config/nvim/lazy-lock.json`: commit the changes, or run `git stash` before the next `git pull --ff-only` if upstream changed them too. It does not run Homebrew upgrades; use `brew update && brew upgrade` separately. `bash main.sh --update --dry-run` previews the update without changes.

Oh My Zsh, its Git plugins, and the ASDF plugins never take newer commits on their own, and Oh My Zsh's self-update is disabled. To take newer commits, move the pins, review the compare links, then apply:

```bash
bash lib/install/pins.sh       # Moves every pin and prints a compare link per change
git diff lib/install/pins.txt
bash main.sh --update
```

## Neovim

Neovim 0.12+ uses `config/nvim/init.lua`, `lazy.nvim`, built-in LSP, Mason, Blink completion, Tree-sitter, Telescope, Neo-tree, Bufferline, Trouble, nvim-dap, Gitsigns, Fugitive, Conform, and Lualine. Neo-tree opens automatically as a persistent left sidebar at startup; `<leader>e` toggles it. `close_if_last_window = false` keeps Neovim open when the last file buffer is closed and only the tree remains. Start Neovim in a project directory with `nvim .` to show that project. Bufferline shows open buffers as tabs. Trouble lists diagnostics and symbols. nvim-dap provides breakpoints and a debugger UI; Mason installs adapters for JavaScript/TypeScript, Python, Go, and Rust. On first launch, lazy.nvim bootstraps its plugins, Mason installs the configured language servers, formatters and debug adapters, and Tree-sitter installs parsers. Restart Neovim after the first parser installation if highlighting is not active yet.

Configured servers: `vtsls` and ESLint for TypeScript/JavaScript, `cssls`/HTML/JSON language servers, Pyright and Ruff for Python, rust-analyzer, and gopls. Format-on-save uses Prettier for web files, Ruff for Python, rustfmt for Rust, and goimports (falling back to gofmt) for Go. Format-on-save, ESLint, and rust-analyzer can run code from the project, so they only work in the trusted folders listed in `config/nvim/lua/trusted.lua` (`~/Developments/Grasdouble` and `~/Developments/smouillour`). Go and Rust are available as Homebrew formulae in the `Languages` category.

The Neovim catalog entry bundles Homebrew's `tree-sitter-cli` formula; install and remove it with Neovim.

Leader is Space. Main mappings: `<leader>e` file tree, `<leader>ff` files, `<leader>fg` project search, `<leader>bn`/`<leader>bp` next/previous buffer, `<leader>bd` close buffer, `<leader>xx` workspace diagnostics, `<leader>xX` buffer diagnostics, `<leader>cs` document symbols, `<leader>cl` LSP references/definitions, `<leader>db` breakpoint, `<leader>du` debugger UI, `<leader>dt` nearest Go test, `<F5>` continue, `<F10>` step over, `<F11>` step into, `<F12>` step out, `gd` definition, `gr` references, `K` hover, `<leader>rn` rename, `<leader>ca` code action, and `<leader>f` format. Open `:help dotfile` inside Neovim for the English guide; the French version is `:help dotfile-fr`.

## Herdr TUI

Herdr settings and custom commands are versioned under `config/herdr/`. The top tab bar shows zoom and the clock; `Ctrl+B`, then `Shift+C` (`prefix+shift+c`) opens a tab with two split terminals. OMP session details are shown in OMP’s native Dotfiles widget instead of Herdr.

On an existing machine, pull the repository update and run `herdr server reload-config` to remove the former OMP status item. Herdr reads `HERDR_CONFIG_PATH` when its server starts; an already-running server must be restarted once to pick up the path. After that, reload TOML changes with `herdr server reload-config`.

## Oh My Pi

OMP is installed by the LLM Tools bundle. It offers two repository-managed global configurations: personal (`config/omp/config.yml`) and professional (`config/omp/config.professional.yml`). Both disable Collab auto-start and the browser relay, and let the agent run commands without asking (`tools.approvalMode: yolo`); only the professional one disables automatic OMP updates, while the personal one enables them. Both set `modelRoleStorage: session`, so switching a preset or a model role during a session does not rewrite the tracked file; edit `modelPreset` to change the preset new sessions start on. `config/omp/untrusted.yml` is an overlay for reviewing repositories you do not trust: it asks before the agent runs commands, ignores their MCP servers, asks before reading credential folders, and keeps their own settings from loosening these rules. It does not isolate OMP: a `.env` file in the folder where OMP starts can still set any environment variable that is not already set, including OMP's own. Check for one first, or start OMP from an empty folder and give it the path of the repository. During OMP installation or reinstallation, the bundle asks which configuration to link to the active OMP `config.yml` using `omp config path`; OMP writes persistent settings through that symlink back into the selected repository file. Use `dotfiles reinstall omp` to reinstall OMP and rerun its configuration recipe. The choice does not create a separate OMP profile, so sessions, auth, plugins, and caches remain in the active OMP profile. Do not put credentials or machine-only values in either shared file. The status line now focuses on Vim/agent mode, host, PRs, subagents, total tokens, cost, and active time. Model, project, Git, and context details are in the Dotfiles panel; hook-status messages remain enabled.

Pinned plugins are listed in `config/omp/plugins.txt` for the personal profile and `config/omp/plugins.professional.txt` for the professional one; the LLM Tools bundle installs those of the linked configuration, which `link_config.sh` must set first. To apply a changed manifest manually, run:

```bash
bash lib/programs/omp/scripts/sync_plugins.sh
```

Use `bash lib/programs/omp/scripts/sync_plugins.sh --dry-run` to preview it. The script installs user-scope plugins from the manifest; it does not remove plugins deleted from the list, so uninstall those explicitly with `omp plugin uninstall <package>`. OMP's installed packages, `node_modules`, caches, and plugin state remain outside the repository.

The plugin sync script is not run by `--update`: `omp plugin install` can reset a plugin's enabled/features state when re-applied. Use it after adding or changing a pinned spec.

The LLM Tools bundle also runs `lib/programs/omp/scripts/link_config.sh`, which asks for personal or professional. For non-interactive installs, set `DOTFILES_OMP_CONFIG=personal` or `DOTFILES_OMP_CONFIG=professional`. An existing config matching either repository-managed version is preserved as a `.pre-dotfiles.*` backup before linking the selected file. A custom config or legacy `config.yaml` is left untouched and reported as an error; merge it into the selected file, move the old file aside, then rerun the linker. To link manually, run `bash lib/programs/omp/scripts/link_config.sh`.

The repository also includes a native OMP extension in `config/omp/extensions/dotfiles-info.ts`. The LLM Tools bundle links it into the active OMP agent directory; to link it manually, run `bash lib/programs/omp/scripts/link_extension.sh`, then restart OMP so it loads the extension. The same script links `APPEND_SYSTEM.md` and the model providers file of the linked configuration: `config/omp/models.yml` (personal) declares the local `omlx` server used by the `omlx-*` and `hybrid-*` presets, and `config/omp/models.professional.yml` declares no provider. Keep API keys out of both and name an environment variable instead. An existing `models.yml` that differs from the selected repository file, or a `models.yaml` or `models.json`, is left untouched and reported as an error. After switching configurations, run `link_extension.sh` and `sync_plugins.sh` again, or use `dotfiles reinstall omp`; plugins of the other profile stay installed.

The widget groups information under `SESSION`, `MODELS`, `ADVISOR`, `PROJECT`, and `USAGE`: session name and Vibe mode (only when the session is named or Vibe is on), model roles and active preset, main and subagent advisors, project and Git status, context usage, and the active provider's quota when OMP reports one. `ADVISOR` puts `main` and each subagent group on its own line; other items that do not fit wrap onto further lines. The `github-copilot/` model prefix is omitted. It uses OMP's supported custom-widget API and appears above the editor without taking keyboard focus. Context, model, session, and project data refresh on OMP turn, session, and mode events. `/advisor`, and `/switch`, `/model`, `/models`, `/modelpreset`, and `/effort` with arguments, trigger a refresh after OMP applies the change. Changes to model roles, default thinking level, or the advisor setting made in interactive pickers refresh the widget too; other changes, such as `Shift+Tab`, appear at the next turn. Git status refreshes at session start/switch/branch/tree, turn start/end, agent end, and after Bash/edit/write tool results; changes made outside OMP appear on the next such event. Quota rendering uses OMP's normalized per-provider reports, including each limit window, remaining percentage, reset time, and saved reset credits; each window is colored independently (green at 50%+ remaining, warning at 20–49%, red below 20% or when exhausted). Provider-specific APIs and credentials remain managed by OMP. Quota data refreshes at most once per minute. Use `/dotfiles-info show`, `/dotfiles-info hide`, and `/dotfiles-info refresh` to control the widget. Running `/dotfiles-info` without an option (or with an unsupported option) displays command help.

`MODELS` shows the session's effective `default`, `good`, and `fast` roles even when the preset is `Custom`. Only roles without an assignment are marked `Unavailable`. `preset` is `Custom` when no preset is active or the active one has unsaved edits. Under `ADVISOR`, `main` is `on` with the model reviewing the main session, or `off` with the configured advisor role, dimmed. The other entries list the agents that get their own advisor (`task.agentAdvisor` or agent frontmatter), grouped by model, independently of `main`; `subagents off` means none does. Per-advisor models set in `WATCHDOG.yml` are not reflected.

On OMP 19.2.0, the widget uses the `@oh-my-pi/pi-tui/text/width` API for ANSI-aware truncation and column widths; the old width helpers are no longer exported from the `@oh-my-pi/pi-tui` root.

The Zsh alias `dotfiles` dispatches through `main.sh`: run `dotfiles` for help, `dotfiles --tui` for the interactive program manager, or `dotfiles list`, `dotfiles install`, and other commands directly.

## Repository structure

```text
bootstrap.sh                  # One-liner entry point
main.sh                       # Core setup and CLI dispatcher
bin/dotfiles.mjs              # CLI entry point, argument parsing, and dispatch
bin/ui/                       # Ink program manager: screens, state reducer, terminal handling
package.json                  # CLI dependencies and npm scripts
config/
├── programs.json             # Ordered index of category catalogs
├── programs/
│   ├── catalog/               # One category file with cask/formula arrays
│   ├── profiles.json          # Curated install profiles
│   └── recipes.json           # Display labels for recipe IDs
├── zsh/                      # Zsh config (preload, postload, aliases, p10k)
├── asdf/                     # Runtime versions and npm globals
├── nvim/                     # Neovim config
├── omp/                      # OMP settings, pinned plugins, and extension
└── herdr/                    # Herdr TUI config and custom commands
lib/
├── programs/
│   ├── manager.mjs           # Catalog, Homebrew inventory, plan execution
│   ├── plan.mjs              # Install/reinstall/remove plans and their descriptions
│   ├── batch.mjs             # Runs a plan for the Ink manager: prompts, Ctrl-C, log
│   ├── spawn-command.mjs     # Asynchronous child processes
│   ├── homebrew-info.mjs     # Outdated versions, descriptions, and homepages
│   ├── reinstall-selection.mjs
│   ├── colima/               # Colima plus QEMU, Docker CLI, and Buildx bundle
│   ├── neovim/               # Neovim config and Tree-sitter CLI bundle recipe
│   └── omp/
│       ├── recipe.mjs         # Node lifecycle recipe
│       └── scripts/           # Shell plugin sync and config/extension links
├── utils/
│   ├── colors.sh             # Shared colors, logging, progress, brew wrapper
│   └── link_config.sh        # Backup and symlink helpers
├── ui/
│   └── setup.sh              # Core setup UI and summaries
├── maintenance.mjs           # Doctor and update tasks of the Ink manager
├── doctor.sh                 # Environment health check
├── install/
│   ├── brew.sh                 # Homebrew installation
│   ├── git.sh                  # Git and identity setup
│   ├── zsh.sh                  # Zsh, Oh My Zsh, plugins, shell config
│   ├── asdf.sh                 # ASDF plugins and runtimes
│   ├── pins.txt                # Pinned commits of Oh My Zsh, Zsh plugins, and ASDF plugins
│   ├── pins.sh                 # Pinned checkouts; run directly to move the pins
│   └── core_setup.sh           # Core setup orchestration and exit status
└── update.sh                 # Non-Homebrew update orchestration
tests/                        # Bats and Node CLI suites
```

## Zsh architecture

After install, `~/.zshrc` contains two injected blocks:

- **pre-omz** — exports `DOTFILE_PATH` and sources `config/zsh/zsh_preload.zsh` (theme, plugins, Homebrew completions) before Oh My Zsh loads; if `~/.zshrc` does not load Oh My Zsh, this block also adds the lines that do
- **post-omz** — sources `config/zsh/zsh_postload.zsh` (PATH, aliases, tools, p10k) at end of file

Personal overrides go in `~/.zsh_custom.zsh` — created once on first install, never overwritten. Core setup makes it readable by you only (mode 600), since it may hold tokens.
