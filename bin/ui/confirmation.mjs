import { root } from '../../lib/programs/manager.mjs';
import { describePlan, summarizePlan } from '../../lib/programs/plan.mjs';

const titles = {
  install: 'CONFIRM INSTALLATION', reinstall: 'CONFIRM REINSTALLATION', upgrade: 'CONFIRM UPGRADE', remove: 'CONFIRM REMOVAL',
};
const count = (total, noun) => `${total} ${noun}${total === 1 ? '' : 's'}`;

function summaryText(plan, ignored) {
  const { install, reinstall, upgrade, remove, deletions, blocked } = summarizePlan(plan);
  return [
    install && `install ${count(install, 'package')}`,
    reinstall && `reinstall ${count(reinstall, 'package')}`,
    upgrade && `upgrade ${count(upgrade, 'package')}`,
    remove && `UNINSTALL ${count(remove, 'package')}`,
    deletions && `DELETE ${count(deletions, 'app bundle')}`,
    blocked && `${count(blocked, 'program')} cannot run`,
    ignored && `skip ${count(ignored, 'program')} ${plan.operation === 'upgrade' ? 'without a known update' : 'not confirmed installed'}`,
  ].filter(Boolean).join(' · ') || 'Nothing to do';
}

export function confirmationScreen({ plan, ignored, appdirError, scroll }) {
  const lines = describePlan(plan, { root }).map(({ text, heading, destructive }) => (heading
    ? { text, bold: true }
    : { text, indent: 2, color: destructive ? 'red' : undefined }));
  if (appdirError && plan.operation !== 'remove') {
    lines.unshift({ text: `App destinations are unknown, so moved apps cannot be detected. ${appdirError.replaceAll('\n', ' ')}`, color: 'yellow' });
  }
  if (plan.operation === 'upgrade') {
    lines.push({
      text: 'Homebrew may also upgrade dependencies or programs that depend on these; it then asks before continuing.',
      dimColor: true,
    });
  }
  if (plan.operation === 'remove') {
    lines.push({
      text: 'Dependencies that are no longer needed are kept; run brew autoremove to remove them.',
      dimColor: true,
    });
  }
  return {
    title: titles[plan.operation],
    color: 'yellow',
    summary: summaryText(plan, ignored),
    lines,
    keys: 'Y confirm · N/Esc cancel',
    scroll,
  };
}
