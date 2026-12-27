---
name: omp-presets
description: Research, design, and propose cost-aware OpenAI, GitHub Copilot, and Anthropic model presets for this Dotfiles repository's Oh My Pi configuration. Use when reviewing or updating OMP presets, Vibe worker model roles, Advisor model roles, provider fallbacks, or the recommended active preset.
---

# OMP Preset Manager

Manage the model configuration in `config/omp/config.yml` for the Dotfiles repository. Communicate with the user in French. Keep this skill and all generated configuration comments in English.

## Non-negotiable decisions

- Build independent OpenAI, GitHub Copilot, and Anthropic preset collections from current evidence. They may contain different numbers and kinds of presets; never create one-to-one provider mirrors merely for symmetry.
- Each provider collection must include the three independently evaluated tiers: `openai-economic`, `openai-daily`, `openai-highcost`, `copilot-economic`, `copilot-daily`, `copilot-highcost`, `anthropic-economic`, `anthropic-daily`, and `anthropic-highcost`. Keep model selectors provider-specific; matching tier names do not require matching models or effort levels.
- Every preset in `config/omp/config.yml` must have a concise English YAML comment immediately above its name explaining when to use it and its main cost or quality tradeoff.
- Prefer OpenAI when recommending the active preset if the evidence and role fit are materially comparable, while keeping Copilot and Anthropic presets independent and respecting each provider's separate allowance.
- Use only models that OMP currently exposes under `openai-codex`, `github-copilot`, or `anthropic`. Anthropic presets target the user's Claude subscription, not Console API billing. Do not add other providers, subscriptions, API keys, or paid services.
- These provider and tier rules cover only the OpenAI, Copilot, and Anthropic collections. Existing local (`omlx-*`) and `hybrid-*` presets are out of scope: leave them unchanged unless the user asks otherwise.
- Each preset defines model selectors for `default`, `fast_worker`, `good_worker`, and `advisor`, plus its thinking level. The Advisor selector is configured per preset and belongs to that preset's provider.
- A preset selects models only. Never enable or disable Vibe, never enable or disable Advisor, and never write `advisor.enabled`. Vibe and Advisor activation remain user-controlled.
- Keep provider allowances independent. Never add a cross-provider fallback; OpenAI fallbacks may target only OpenAI models, Copilot fallbacks only Copilot models, and Anthropic fallbacks only `anthropic` models. Claude models exposed by `github-copilot` belong to Copilot.
- Do not recommend or configure paid usage beyond included allowances. A preset cannot enforce provider billing limits; disclose this and require the user's provider-side additional-usage budget to remain at $0.
- Do not modify the active preset silently. Every proposal includes a recommended `modelPreset` value; apply it only after the user approves the complete diff.
- Do not write any configuration until the user explicitly approves the proposed diff.

## Workflow

### 1. Confirm the target and current state

1. Confirm the current workspace contains `config/omp/config.yml`. If it does not, stop and ask for the target file; do not search parent directories or edit another OMP profile by guess.
2. Read the current YAML without changing it. Inspect `modelRoles`, `modelPresets`, `modelPreset`, `defaultThinkingLevel`, `retry.fallbackChains`, and `advisor.enabled` if present.
3. Run `omp models --kind chat` when available. Record exact provider-prefixed selectors and supported thinking levels. Exclude catalog entries that are not exposed through the three allowed providers. For Anthropic, run `omp usage --provider anthropic --redact` to confirm subscription authentication, the plan, and its limit windows.
4. Treat the current preset names as candidates, not as the required design. Rebuild the proposed collections from the source evidence and the user's cost constraints.
5. Do not query, print, or store credentials, tokens, or account secrets.

### 2. Gather current evidence

Refresh these sources on every invocation that proposes a model change:

- BenchLeader coding: <https://www.benchleader.com/best/llm-for-coding>
- BenchLeader agent/tool-use ranking: <https://www.benchleader.com/best/llm-for-agents>
- BenchLeader main site and value/cost boards: <https://www.benchleader.com>
- SlopAlytics task cost, latency, and token comparisons: <https://slopalytics.com>
- The current OMP model catalog and official OpenAI/GitHub/Anthropic provider pricing or allowance documentation.
- Claude plan limits and usage credits: <https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan> and <https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans>

Record the evidence date and the actual model effort/configuration being compared. BenchLeader's blended API prices are not OpenAI subscription usage, GitHub AI credits, or Claude plan usage. Claude plans can have five-hour, weekly, and separate Fable weekly limits; account for the windows that apply to the user's plan. Use provider-specific included-credit/rate data when available; never convert API dollars into subscription credits by assumption. If SlopAlytics data are not readable or a model is not represented, mark that evidence unavailable instead of inventing a value.

### 3. Evaluate roles and preset value

Evaluate roles separately; do not assign one overall leaderboard winner to every role:

- `default`: prioritize agent/tool-use performance for Vibe orchestration, then coding quality, supported effort, latency, and provider allowance. It also remains the primary model when Vibe is inactive.
- `fast_worker`: minimize task cost/allowance and latency among models with adequate coding and tool-use evidence.
- `good_worker`: prioritize coding and agentic task quality while accounting for the provider's actual included allowance.
- `advisor`: choose a provider-local review model for each preset using agent/tool-use and coding evidence, context capability, and allowance. Do not enable it.

Do not invent an undisclosed quality floor, score weighting, or quota-conversion formula. When the evidence does not establish a clear winner, present the tradeoff and ask the user instead of silently choosing.

A preset is worth keeping only when it serves a distinct workflow and offers a meaningful capability, quality, latency, availability, or included-credit tradeoff versus the other presets for that same provider. Keep a small, non-dominated set per provider. The OpenAI, Copilot, and Anthropic sets are independent. Each provider's required economic, daily, and highcost tiers must be meaningfully distinct; if the evidence cannot support that, explain the gap and ask instead of padding a tier.

### 4. Propose, then wait

Before editing, show a French proposal containing:

1. Each OpenAI, Copilot, and Anthropic preset in scope, with its purpose and the exact English YAML use-case comment to place immediately above it.
2. Exact provider-prefixed model selectors and thinking levels for all four roles.
3. The evidence and dates behind each selection, separating coding, agent/tool-use, task cost/latency/tokens, and provider allowance.
4. Any models or measurements that could not be verified.
5. Provider-local fallback chains only; state explicitly that there is no cross-provider quota routing.
6. The recommended active preset and why. Do not preserve the existing active preset automatically; recommend the best fit from the new independent collections.
7. A complete diff for `config/omp/config.yml` and any necessary extension correction.

Ask for approval of that exact diff. A request to create or refine this skill is not approval to apply its proposed model configuration. If the user rejects the proposal, revise it and show a new diff. Do not write until approval is explicit.

### 5. Apply and verify an approved proposal

After explicit approval:

- Edit only the approved configuration paths. Keep `advisor.enabled` and Vibe runtime mode state untouched.
- Remove or avoid any extension behavior that toggles `advisor.enabled` or Vibe based on preset selection.
- Validate YAML parsing, exact model availability with `omp models --kind chat`, provider-local fallback boundaries, and that the proposed active preset exists.
- Check the OMP config schema using read-only `omp config` commands when available. Do not spend provider quota by sending model prompts.
- Report the exact checks and results in French. If a check cannot run, say so and do not claim the configuration is runtime-verified.

## Safety boundaries

- Never purchase credits, enable automatic reload, change provider billing budgets, or alter provider accounts. Explain that the user must keep additional-usage budgets at $0 in OpenAI/GitHub billing settings and keep usage credits disabled in Claude settings. Never spend a saved Anthropic limit reset.
- Never treat `advisor.enabled` as part of a preset. Never make a preset implicitly change the current TUI mode.
- Never use cross-provider fallback to make one provider appear to have more allowance.
- Never apply model or active-preset changes without the approved diff.
