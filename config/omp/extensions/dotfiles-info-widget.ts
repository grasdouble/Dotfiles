import { truncate, visibleWidth } from "@oh-my-pi/pi-tui/text/width";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import type { SubagentAdvisor } from "./dotfiles-info-subagents.ts";

type Host = ExtensionAPI["pi"];
type Settings = Host["settings"];

export type WidgetColor = "accent" | "error" | "muted" | "success" | "warning";

export type WidgetData = {
  /** Undefined while the session is unnamed. */
  session: string | undefined;
  project: string;
  git: string;
  gitColor: WidgetColor;
  usage: { tokens: number; contextWindow: number } | undefined;
  contextPercent: number | undefined;
  filled: number;
  contextColor: WidgetColor;
  quotaLines: { text: string; color: WidgetColor }[][];
  /** Undefined until agent discovery completes. */
  subagentAdvisors: SubagentAdvisor[] | undefined;
};

const LABEL_WIDTH = 10;
const GAP = "   ";

function activePresetName(settings: Settings): string {
  const selection = settings.sessionModelPreset;
  // As in OMP, a preset with unsaved role or thinking edits is no longer active.
  if (!selection?.preset || selection.roles || selection.defaultThinkingLevel) return "Custom";
  return settings.getOwnedModelPreset(selection.preset) ? selection.preset : "Custom";
}

// The default provider is implied; any other one stays visible.
function shortModel(model: string): string {
  return model.startsWith("github-copilot/") ? model.slice("github-copilot/".length) : model;
}

export function mountWidget(
  ctx: ExtensionContext,
  host: Host,
  getData: () => WidgetData | undefined,
  onRenderChange: (requestRender: (() => void) | undefined) => void,
): void {
  if (!ctx.hasUI) return;
  const compactTokens = new Intl.NumberFormat(undefined, {
    notation: "compact",
    maximumFractionDigits: 1,
  });

  ctx.ui.setWidget("dotfiles-info", (tui, theme) => {
    onRenderChange(() => tui.requestRender());
    return {
      render(width: number): readonly string[] {
        const data = getData();
        if (!data) return [];

        /**
         * Labeled block: items wrap whole onto further lines. A `null` separator
         * gives each item its own line.
         */
        const section = (label: string, items: string[], separator: string | null = GAP) => {
          const room = width - LABEL_WIDTH;
          const lines: string[] = [];
          for (const item of items) {
            const joined =
              separator !== null && lines.length ? `${lines[lines.length - 1]}${separator}${item}` : undefined;
            if (joined !== undefined && visibleWidth(joined) <= room) lines[lines.length - 1] = joined;
            else lines.push(item);
          }
          return lines.map((line, index) =>
            truncate(`${theme.fg("accent", (index ? "" : label).padEnd(LABEL_WIDTH))}${line}`, width),
          );
        };
        const field = (name: string, value: string) => `${theme.fg("muted", name)} ${value}`;
        const formatModel = (model: string) => {
          const match = model.match(/^(.*?)(:(?:off|minimal|low|medium|high|max|xhigh|auto))$/i);
          return match
            ? `${theme.fg("text", shortModel(match[1]))}${theme.fg("warning", match[2])}`
            : theme.fg("text", shortModel(model));
        };
        const formatRole = (name: string, role: string) => {
          const model = host.settings.getModelRole(role);
          return field(name, model ? formatModel(model) : theme.fg("muted", "Unavailable"));
        };
        // `/advisor on|off` is session state that no setting reflects.
        const formatMainAdvisor = () => {
          const session = host.AgentRegistry.global().get(ctx.agent.id)?.session;
          if (!session?.isAdvisorEnabled()) {
            // Dimmed: the configured model, not reviewing anything.
            const configured = shortModel(host.settings.getModelRole("advisor") ?? "Unavailable");
            return field("main", theme.fg("muted", `off ${configured}`));
          }
          const on = field("main", theme.fg("success", "on"));
          const { advisors } = session.getAdvisorStatusOverview();
          if (advisors.length === 0) return `${on} ${theme.fg("warning", "no model")}`;
          // Only the first advisor's thinking level is exposed.
          const thinking = advisors.length === 1 ? session.getAdvisorAgent()?.state.thinkingLevel : undefined;
          const models = advisors.map(({ name, model, status }) => {
            if (!model) return theme.fg("warning", `${name}: no model`);
            const formatted = formatModel(`${model.provider}/${model.id}${thinking ? `:${thinking}` : ""}`);
            return status === "running"
              ? formatted
              : `${formatted} ${theme.fg("error", `(${status.replaceAll("_", " ")})`)}`;
          });
          return `${on} ${models.join(theme.fg("muted", ", "))}`;
        };
        const subagents = data.subagentAdvisors?.length
          ? data.subagentAdvisors.map(
              ({ agents, model }) => `${field(agents.join(", "), theme.fg("muted", "→"))} ${formatModel(model)}`,
            )
          : [field("subagents", theme.fg("muted", data.subagentAdvisors ? "off" : "checking"))];

        const preset = activePresetName(host.settings);
        const session: string[] = [];
        if (data.session) session.push(theme.fg("text", data.session));
        if (ctx.sessionModes?.getState().vibe.status === "active") {
          session.push(field("vibe", theme.fg("success", "on")));
        }
        const context =
          data.usage && data.contextPercent !== undefined
            ? `${theme.fg(data.contextColor, "█".repeat(data.filled))}${theme.fg("muted", "░".repeat(8 - data.filled))} ${theme.fg(data.contextColor, `${data.contextPercent.toFixed(1)}%`)} ${theme.fg("muted", `· ${compactTokens.format(data.usage.tokens)}/${compactTokens.format(data.usage.contextWindow)}`)}`
            : theme.fg("muted", "Unavailable");

        return [
          theme.fg("muted", "─".repeat(width)),
          ...section("SESSION", session),
          ...section("MODELS", [
            formatRole("default", "default"),
            formatRole("good", "good_worker"),
            formatRole("fast", "fast_worker"),
            field("preset", theme.fg(preset === "Custom" ? "warning" : "success", preset)),
          ]),
          ...section("ADVISOR", [formatMainAdvisor(), ...subagents], null),
          ...section("PROJECT", [theme.fg("text", data.project), field("git", theme.fg(data.gitColor, data.git))]),
          ...section("USAGE", [field("context", context)]),
          ...data.quotaLines.flatMap((segments) =>
            section(
              "",
              segments.map(({ text, color }) => theme.fg(color, text)),
              theme.fg("muted", " · "),
            ),
          ),
          theme.fg("muted", "─".repeat(width)),
        ];
      },
      dispose() {
        onRenderChange(undefined);
      },
    };
  }, { placement: "aboveEditor" });
}
