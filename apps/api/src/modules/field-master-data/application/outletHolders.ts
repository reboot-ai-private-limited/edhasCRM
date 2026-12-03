import { parseBoolean, readConfigOr, type ConfigReader } from '@/shared/config/readConfig.js';
import type { UserDirectoryPort } from '../domain/userDirectory.port.js';

const MR_LEVEL = 1;

/**
 * Who may hold a Doctor or Chemist (2026-11-27). With `MANAGERS_CAN_HOLD_OUTLETS` off (the default) only MRs do: a manager — any
 * designation above MR — sees and calls their team's instead. Used by assign, bulk assign, add-with-assignee and auto-assign on approval.
 */
export class OutletHolders {
  constructor(
    private readonly users: UserDirectoryPort,
    private readonly config: ConfigReader,
  ) {}

  /** Why this person can't hold doctors and chemists, or null when they can. */
  async managerProblem(userId: string, noun: 'doctors' | 'chemists'): Promise<string | null> {
    if (await readConfigOr(this.config, 'MANAGERS_CAN_HOLD_OUTLETS', parseBoolean, false)) return null;
    const [level] = await this.users.getDesignationLevels([userId]);
    return (level?.level ?? MR_LEVEL) > MR_LEVEL ? `Managers don’t hold ${noun} (System settings). Assign it to an MR of their team.` : null;
  }
}

/**
 * How many doctors or chemists one employee may hold (2026-11-29, `MAX_DOCTORS_PER_EMPLOYEE` / `MAX_CHEMISTS_PER_EMPLOYEE`, 0 = no limit).
 * What counts: the ones they hold now, plus the ones they added that are waiting for approval (each would come to them on approval).
 * Someone already over the limit keeps everyone; they just can't add or be given another.
 */
export class OutletLimits {
  constructor(
    private readonly config: ConfigReader,
    private readonly sources: {
      heldDoctors: (userId: string) => Promise<string[]>;
      pendingDoctors: (userId: string) => Promise<string[]>;
      heldChemists: (userId: string) => Promise<string[]>;
      pendingChemists: (userId: string) => Promise<string[]>;
    },
  ) {}

  async limit(noun: OutletNoun): Promise<number> {
    // Not stored yet (before the server re-seeds settings): the defaults, not "no limit".
    return readConfigOr(this.config, noun === 'doctors' ? 'MAX_DOCTORS_PER_EMPLOYEE' : 'MAX_CHEMISTS_PER_EMPLOYEE', (v) => Math.max(0, Number.parseInt(v, 10) || 0), noun === 'doctors' ? 130 : 100);
  }

  /** `except`: the one being decided now (an approval), which must not count against them. */
  async count(userId: string, noun: OutletNoun, except?: string): Promise<number> {
    const [held, pending] = noun === 'doctors'
      ? await Promise.all([this.sources.heldDoctors(userId), this.sources.pendingDoctors(userId)])
      : await Promise.all([this.sources.heldChemists(userId), this.sources.pendingChemists(userId)]);
    const all = new Set([...held, ...pending]);
    if (except) all.delete(except);
    return all.size;
  }

  /** `{ count, limit }` for a page (limit 0: none). */
  async usage(userId: string, noun: OutletNoun): Promise<{ count: number; limit: number }> {
    const [count, limit] = await Promise.all([this.count(userId, noun), this.limit(noun)]);
    return { count, limit };
  }

  /**
   * Why this employee can't take one more, or null. `self`: they are adding it themselves (the phone's words); `given`: Admin is giving
   * it to `name`.
   */
  async problem(userId: string, noun: OutletNoun, who: { self: true } | { name: string }, except?: string): Promise<string | null> {
    const limit = await this.limit(noun);
    if (limit === 0) return null;
    const count = await this.count(userId, noun, except);
    if (count < limit) return null;
    const one = noun === 'doctors' ? 'doctor' : 'chemist';
    return 'self' in who
      ? `You already have ${count} ${noun}, the most allowed is ${limit}. Ask Admin to move one of your ${noun} to someone else before adding another ${one}.`
      : `${who.name} already has ${count} ${noun}; the most one employee may hold is ${limit} (System settings). Move one of theirs to someone else first.`;
  }
}

export type OutletNoun = 'doctors' | 'chemists';
