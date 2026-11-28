/** The setting the daily report's own approval switch was folded into (decision-log 2026-11-23). */
export const AUTO_APPROVE_KEY = 'APPROVAL_AUTO_APPROVE_KINDS';
/** The retired switch. `--apply` deletes its row once its value is carried over: nothing reads it any more. */
export const LEGACY_KEY = 'DCR_APPROVAL_REQUIRED';

export type DcrSwitchPlan = { change: false; reason: string } | { change: true; value: string };

/**
 * What the fold needs: `DCR_APPROVAL_REQUIRED = false` meant "daily reports are approved the moment they are sent", which is now `DCR` in
 * the auto-approve list. `true` (or no row at all) meant they are reviewed, which is the list not naming DCR: nothing to write. A list that
 * already names DCR is left as it is, so running this twice changes nothing the second time.
 */
export function planDcrApprovalSwitch(legacy: string | null, autoList: string | null): DcrSwitchPlan {
  if (legacy === null) return { change: false, reason: 'no DCR_APPROVAL_REQUIRED row: nothing to carry over' };
  if (legacy !== 'false') return { change: false, reason: 'daily reports need approval: the list stays as it is' };
  const kinds = (autoList ?? 'NONE').split(',').map((k) => k.trim().toUpperCase()).filter((k) => k !== '' && k !== 'NONE');
  if (kinds.includes('DCR')) return { change: false, reason: 'DCR is already in the auto-approve list' };
  return { change: true, value: [...kinds, 'DCR'].join(',') };
}
