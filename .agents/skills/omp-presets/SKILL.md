---
name: omp-presets
description: Add, change, upgrade, compare, or review the OpenAI, GitHub Copilot, and Anthropic model presets of this Dotfiles repository's Oh My Pi configuration. Use for any question or change about presets, model roles (default, fast_worker, good_worker, advisor), effort levels, newer model versions, benchmark comparisons between models or presets, config/omp/model-scores.md, provider fallbacks, or the active preset.
---

# OMP Preset Manager

Communicate with the user in French. Keep this skill, generated files, and configuration comments in English.

Files in scope:

- `config/omp/config.yml`: top-level `modelRoles`, `modelPresets`, `modelPreset`, `retry`.
- `config/omp/config.professional.yml`: its own copies of some cloud presets, and its own `modelPreset`.
- `config/omp/model-scores.md`: record of benchmark figures and preset profiles.

## Invariants

- **Approval:** never change a config file, including `modelPreset`, before the user approves the exact diff. A request to edit this skill approves no model change. `model-scores.md` needs no separate approval when it follows an approved change or an explicit refresh request.
- **Providers:** only `openai-codex`, `github-copilot`, and `anthropic` models that OMP currently exposes. Anthropic presets use the Claude subscription, not Console API billing. Claude models under `github-copilot` belong to Copilot. A preset and its fallback chains never cross providers.
- **Spending:** never add a provider, subscription, API key, or paid service; never purchase credits, enable automatic reload, change a billing budget, or spend a saved limit reset. Presets cannot enforce billing limits: tell the user to keep OpenAI and GitHub additional-usage budgets at $0 and Claude usage credits disabled.
- **Scope of a preset:** model selectors and thinking level only. Never write `advisor.enabled` or make a preset change the TUI mode; Vibe and Advisor stay user-controlled.
- **Shape:** every cloud preset defines `default`, `fast_worker`, `good_worker`, and `advisor`, sets `defaultThinkingLevel` to the `default` role effort, and has an English comment immediately above its name giving its use and main tradeoff. Claim no advantage in a comment that shared benchmarks do not show.
- **Tiers:** each provider has independent `economic`, `daily`, and `highcost` presets, meaningfully distinct, not mirrors of another provider. `anthropic-fable` is an opt-in experiment outside the tiers. `omlx-*` and `hybrid-*` presets change only on request.

## Roles

| Role | Used by | Choose for |
| --- | --- | --- |
| `default` | the session, and Vibe orchestration | agent and tool use, then coding, latency, allowance |
| `fast_worker` | `sonic` subagents | low cost and latency with adequate coding and tool use |
| `good_worker` | `task` subagents | coding and agentic quality within the allowance |
| `advisor` | reviews of the session and of `task` subagents | review quality, context size, allowance |

`sonic` and `task` follow these roles through `task.agentModelOverrides`, with or without Vibe. `task.agentAdvisor` also attaches the advisor to `task` subagents, so its cost applies there too.

## Script

`node .agents/skills/omp-presets/scripts/bench.mjs <command>`. Use it instead of parsing BenchLeader or the model catalog by hand.

| Command | Purpose |
| --- | --- |
| `outdated` | selectors with a newer version of their family (both configs, fallback keys and entries) |
| `check` | offline consistency: preset shape, fallback chains, duplicates, profiles table. Lists the roles without scores without failing on them |
| `profiles` | rebuild the preset profiles table |
| `scores` | refresh the score tables, profiles, and snapshot date from BenchLeader. A new model without results is skipped with a warning and shows "–" in the profiles; losing a recorded model aborts without writing |
| `compare <model:effort> <model:effort> ...` | every Coding and Agents benchmark shared by the configurations |

## Pick the mode

Run `outdated` and `check` first in every mode, and report what they find, even if the request is about something else.

| Request | Do | Sources |
| --- | --- | --- |
| Question or comparison | answer from `compare` and the record; edit nothing | the pages `compare` reads |
| Add or change one preset | propose only that preset | `compare`, `omp models`, plan terms that apply |
| Upgrade versions | follow "Version upgrades" | `outdated`, `compare`, `omp models` |
| Refresh scores | run `scores`, then review groups, comparison, and agents ranking by hand | BenchLeader |
| Rebuild the collections | re-evaluate every tier of the three providers | all sources |

## Evidence

- `omp models --kind chat --json`: exact selectors and supported efforts.
- `omp usage --provider anthropic --redact`: subscription, plan, and limit windows. Never print or store credentials or account secrets.
- BenchLeader: model pages (through the script), [agents ranking](https://www.benchleader.com/best/llm-for-agents), [coding ranking](https://www.benchleader.com/best/llm-for-coding), [value boards](https://www.benchleader.com).
- [SlopAlytics](https://slopalytics.com) for task cost and latency. It renders in the browser only; if its figures stay unreadable, mark them unavailable.
- Claude terms: [plan limits](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan), [usage credits](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans), [Fable](https://support.claude.com/en/articles/15424964-claude-fable-models-on-your-plan). The Fable cap is a share of the weekly limit, not an extra reserve, and Fable drains it faster: keep Fable out of `fast_worker`.
- Official OpenAI and GitHub allowance pages for those providers.

Record the evidence date and the effort compared. API prices are not subscription usage, AI credits, or plan usage: never convert them. A higher effort uses more tokens, but real quota overhead per effort is unknown.

## Deciding

- **Default to no change.** Recommend a model or effort change only for a material gain on shared benchmarks. Version upgrades are the one exception.
- Index, Coding, and Agents scores aggregate benchmarks that differ between models and efforts: never decide from them.
- Compare with `compare` and report every shared benchmark, including those pointing the other way. Never pick a favorable subset.
- The agents ranking only counts efforts with results on at least three agent benchmarks: do not rely on a per-effort Agents score it does not retain.
- A `good_worker` weaker than `default`, or an `advisor` weaker than what it reviews, needs a stated reason such as cost.
- No invented quality floor, role weighting, single preset score, or quota formula. When the evidence does not settle it, present the tradeoff and ask.
- Prefer OpenAI for the active preset when evidence and role fit are materially comparable.

## Version upgrades

Presets must not stay on a superseded version. For each selector `outdated` reports, propose the newest version and keep the effort if supported. It replaces the old one unless it is clearly worse for that role, meaning behind on most shared benchmarks or more expensive per token; then say so and let the user choose. If it has no results yet, say that.

The diff covers every occurrence. Rename `retry.fallbackChains` keys with their selectors, otherwise the fallback silently stops applying. After applying, run `scores`.

## Propose, then wait

Show, in French, for the presets concerned:

1. Purpose, the English YAML comment, and the four selectors with efforts.
2. The evidence and its date, and what could not be verified.
3. Any fallback chain. Chains need `retry.modelFallback: true`, a global setting that also affects helpers outside the presets: disclose it. Key a chain on the exact model selector and keep `retry.fallbackOn: usage-limit`. There is no cross-provider quota routing.
4. Whether the active preset should change.
5. The complete diff.

Then ask for approval of that diff. If it is rejected, show a new one.

## Apply and verify

1. Edit only the approved paths. In the same diff, keep the top-level `modelRoles` of each config file equal to its active preset, and the professional presets equal to the main ones of the same name; if only one file should change, say so.
2. On any preset change (role, effort, new or removed preset), run `profiles`, or `scores` when a model has no row yet.
3. Run `check` and `outdated`. Read `retry` settings with `omp config get` when they changed. Send no model prompt.
4. Report the checks and results. Say what is not runtime-verified.
