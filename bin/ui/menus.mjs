import { maintenanceTasks, taskCommand } from '../../lib/maintenance.mjs';
import { manifest } from '../../lib/programs/manager.mjs';
import { isLoaded } from './program-status.mjs';

export function profiles({ inventory }) {
  const programById = new Map(inventory.programs.map((program) => [program.id, program]));
  return Object.entries(manifest.profiles).map(([name, ids]) => {
    const programs = ids.map((id) => programById.get(id));
    return {
      name,
      programs,
      installed: programs.filter(({ installed }) => installed === true),
      missing: programs.filter(({ installed }) => installed === false),
      unknown: programs.filter(({ installed }) => installed === null),
    };
  });
}

export const menuEntries = [
  { id: 'drift', name: 'Drift report', summary: 'Compare the catalog with what Homebrew has installed.' },
  ...maintenanceTasks.map((task) => ({ id: task.id, name: task.name, summary: task.summary, task })),
];

/** Lines of a menu: each item is a focusable heading with its details. */
function menuLines(items, cursor) {
  return items.flatMap(({ heading, details }, item) => [
    { text: `${item === cursor ? '›' : ' '} ${heading}`, bold: item === cursor, color: item === cursor ? 'cyan' : undefined, item },
    ...details.map((text) => ({ text, indent: 4, item })),
  ]);
}

export function profilesScreen(state) {
  const { cursor } = state.overlay;
  const items = profiles(state).map(({ name, programs, installed, missing, unknown }) => {
    if (!isLoaded(state.inventory)) return { heading: `${name} · ${programs.length} programs · loading…`, details: [] };
    const counts = `${installed.length} installed · ${missing.length} missing${unknown.length ? ` · ${unknown.length} unknown` : ''}`;
    return {
      heading: `${name} · ${programs.length} programs · ${counts}`,
      details: missing.length ? [`Missing: ${missing.map((program) => program.name).join(', ')}`] : [],
    };
  });
  return {
    title: 'PROFILES',
    color: 'cyan',
    summary: 'Choose a profile to select its missing programs.',
    lines: menuLines(items, cursor),
    keys: '↑↓ choose · Enter select missing · P/Esc close · Q quit',
    cursor,
  };
}

export function menuScreen({ overlay: { cursor } }) {
  const items = menuEntries.map(({ name, summary, task }) => ({
    heading: `${name}${task?.confirm ? ' (asks for confirmation)' : ''}`,
    details: [summary],
  }));
  return {
    title: 'MAINTENANCE',
    color: 'cyan',
    summary: 'Tasks run in the normal terminal, then report here.',
    lines: menuLines(items, cursor),
    keys: '↑↓ choose · Enter open · M/Esc close · Q quit',
    cursor,
  };
}

export function taskConfirmationScreen({ task, scroll }) {
  return {
    title: `CONFIRM ${task.name.toUpperCase()}`,
    color: 'yellow',
    summary: task.summary,
    lines: [
      ...task.confirm.map((text) => ({ text, color: /^MODIFIES/.test(text) ? 'red' : undefined })),
      { text: `run: ${taskCommand(task).join(' ')}` },
    ],
    keys: 'Y confirm · N/Esc cancel',
    scroll,
  };
}

export function driftScreen({ drift, overlay: { scroll } }) {
  const base = { title: 'DRIFT REPORT', color: 'cyan', keys: 'Esc close · Q quit', scroll };
  if (!drift) return { ...base, summary: 'Comparing the catalog with Homebrew…', lines: [] };
  if (drift.error) {
    return {
      ...base, color: 'yellow', summary: 'The report is unavailable.', lines: drift.error.split(/\r?\n/).map((text) => ({ text })),
    };
  }
  const { missing, unmanaged, appdirOutdated, appdirError } = drift.report;
  const section = (title, entries) => [
    { text: `${title} (${entries.length})`, bold: true },
    ...(entries.length ? entries : ['none']).map((text) => ({ text, indent: 2 })),
  ];
  return {
    ...base,
    summary: `${missing.length} missing · ${unmanaged.length} unmanaged · ${appdirOutdated.length} moved`,
    lines: [
      ...section('MISSING: in the catalog, not installed', missing.map(({ name }) => name)),
      ...section('UNMANAGED: installed, not in the catalog', unmanaged.map(({ kind, package: name, version }) =>
        `${kind} ${name}${version ? ` ${version}` : ''}`)),
      ...section('MOVED: installed outside the configured folder', appdirOutdated.map(({ name, appdir }) =>
        `${name} · expected in ${appdir}`)),
      ...(appdirError ? [{ text: `Moved apps cannot be detected: ${appdirError.replaceAll('\n', ' ')}`, color: 'yellow' }] : []),
    ],
    keys: `${missing.length ? 'A select missing · ' : ''}Esc close · Q quit`,
  };
}
