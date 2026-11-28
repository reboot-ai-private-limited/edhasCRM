import type { RoleName } from '@edhas/contracts';
import type { ApprovalKindDefinition } from './approvalKind.js';
import type { ApprovalAuthority, ApprovalRequest, ApprovalStatus } from './approvalRequest.entity.js';

export interface Actor {
  id: string;
  role: RoleName;
}

/** Admin always; any other role only when the kind names it in `overrideRoles`. */
export function canOverride(kind: ApprovalKindDefinition | undefined, role: RoleName): boolean {
  return role === 'ADMIN' || (kind?.overrideRoles?.includes(role) ?? false);
}

/**
 * The manager whose turn it is. On `MANAGER_CHAIN` after a first approval that is the last approver's manager; otherwise the submitter's.
 * The caller resolves both live, so a reassigned employee's pending requests follow them to the new manager. Null = nobody above.
 */
export function turnHolderManagerId(
  request: Pick<ApprovalRequest, 'workflow' | 'lastApproverId'>,
  submitterManagerId: string | null,
  lastApproverManagerId: string | null,
): string | null {
  return request.workflow === 'MANAGER_CHAIN' && request.lastApproverId ? lastApproverManagerId : submitterManagerId;
}

/**
 * Who may approve or reject `request` right now, and in what capacity — `null` if `actor` may
 * not. Pure: the caller supplies the CURRENT manager whose turn it is (`turnHolderManagerId`).
 *
 * - `SUBMITTED` → that manager; or, when there is none (top of chain), the kind's final approvers; or Admin (and the kind's
 *   `overrideRoles`) at any time (standing override, HLD 05 §5).
 * - `SUBMITTED` on `MANAGER_CHAIN` → only that manager. No Admin/HR override while a manager is still to act; the final approvers step in
 *   only when the chain has run out (a submitter with no manager, or a last approver whose manager was since removed).
 * - `MANAGER_APPROVED` → the kind's final approvers only.
 * - Nobody ever acts on their own request.
 */
export function resolveAuthority(
  request: Pick<ApprovalRequest, 'status' | 'submitterId'> & Partial<Pick<ApprovalRequest, 'workflow'>>,
  actor: Actor,
  managerId: string | null,
  kind: ApprovalKindDefinition,
): Exclude<ApprovalAuthority, 'SUBMITTER'> | null {
  if (actor.id === request.submitterId) return null;
  const isFinalApprover = kind.finalApproverRoles.includes(actor.role);

  if (request.status === 'SUBMITTED') {
    if (managerId !== null && actor.id === managerId) return 'MANAGER';
    if (managerId === null && isFinalApprover) return 'TOP_OF_CHAIN';
    if (request.workflow === 'MANAGER_CHAIN') return null;
    if (canOverride(kind, actor.role)) return 'ADMIN_OVERRIDE';
    return null;
  }
  if (request.status === 'MANAGER_APPROVED') return isFinalApprover ? 'FINAL' : null;
  return null;
}

/**
 * Where an approval leads. Only the manager's own approval can stop at `MANAGER_APPROVED`, and
 * only when the workflow has a final stage. Every other authority IS the final word: a top-of-
 * chain request has no separate second stage (PRD §7.1.4), and Admin overriding the manager is
 * already the final approver, so making them approve twice would add a click, not a check.
 * On `MANAGER_CHAIN` a manager's approval passes the request up (`SUBMITTED`) while that manager has a manager of their own, and is the
 * decision when they do not.
 */
export function statusAfterApproval(
  authority: Exclude<ApprovalAuthority, 'SUBMITTER'>,
  workflow: ApprovalRequest['workflow'],
  approverHasManager = false,
): ApprovalStatus {
  if (workflow === 'MANAGER_CHAIN') return authority === 'MANAGER' && approverHasManager ? 'SUBMITTED' : 'APPROVED';
  return authority === 'MANAGER' && workflow === 'MANAGER_THEN_FINAL' ? 'MANAGER_APPROVED' : 'APPROVED';
}

/** A routing setting's value (`APPROVAL_MANAGER_ONLY_KINDS`, `APPROVAL_FULL_CHAIN_KINDS`, `APPROVAL_AUTO_APPROVE_KINDS`) → its set of kinds. */
export function parseManagerOnlyKinds(value: string): Set<string> {
  const kinds = value
    .split(',')
    .map((k) => k.trim().toUpperCase())
    .filter((k) => k !== '' && k !== 'NONE');
  return new Set(kinds);
}

export type ApprovalRouting = 'AUTO_APPROVE' | ApprovalRequest['workflow'];

/**
 * How a kind is routed, from what its owner declared and what Admin has set. Auto-approve beats full-chain beats manager-only, and a
 * kind is only ever moved to a mode its owner declared (`routableAs`), so naming the wrong kind in a setting changes nothing.
 * With every setting at `NONE` the answer is the kind's own routing, as before the settings existed.
 */
export function resolveRouting(
  kind: ApprovalKindDefinition,
  lists: { fullChain: Set<string>; autoApprove: Set<string>; managerOnly: Set<string> },
): ApprovalRouting {
  const name = kind.kind.toUpperCase();
  if (kind.routableAs?.includes('AUTO_APPROVE') && lists.autoApprove.has(name)) return 'AUTO_APPROVE';
  if (kind.routableAs?.includes('FULL_CHAIN') && lists.fullChain.has(name)) return 'MANAGER_CHAIN';
  return kind.managerOnly || lists.managerOnly.has(name) ? 'MANAGER_ONLY' : 'MANAGER_THEN_FINAL';
}
