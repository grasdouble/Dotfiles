import type { AgentDefinition, ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";

type Host = ExtensionAPI["pi"];

export type SubagentAdvisor = { model: string; agents: string[] };

function describeModel(ctx: ExtensionContext, spec: string): string {
  if (!spec.startsWith("@")) return spec;
  const model = ctx.models.resolve(spec);
  const level = spec.match(/:[a-z]+$/i)?.[0] ?? "";
  return model ? `${model.provider}/${model.id}${level}` : spec;
}

/**
 * Advised subagents grouped by advisor model. Mirrors OMP's
 * `resolveAgentAdvisorSelection`, which extensions cannot import:
 * `task.agentAdvisor` wins over the agent's `advisor` frontmatter.
 */
export function subagentAdvisors(host: Host, ctx: ExtensionContext, agents: AgentDefinition[]): SubagentAdvisor[] {
  const overrides = (lookup("task.agentAdvisor")?.get(host.settings) ?? {}) as Record<string, string>;
  const disabled = (lookup("task.disabledAgents")?.get(host.settings) ?? []) as string[];
  const byModel = new Map<string, string[]>();
  for (const { name, advisor } of agents) {
    if (disabled.includes(name)) continue;
    const override = overrides[name]?.trim();
    const setting = override?.toLowerCase();
    if (setting === "off" || setting === "false") continue;
    const own = typeof advisor === "string" ? advisor.trim() : "";
    if (!override && advisor !== true && !own) continue;
    const pattern = override && setting !== "on" && setting !== "true" ? override : own;
    const model = describeModel(ctx, pattern || host.settings.getModelRole("advisor") || "@advisor");
    const group = byModel.get(model);
    if (group) group.push(name);
    else byModel.set(model, [name]);
  }
  return Array.from(byModel, ([model, names]) => ({ model, agents: names }));
}
