import { buildPaginatedResult, type PaginatedResult, type PaginationQuery } from '@/shared/http/pagination.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { EmployeeProfileRepositoryPort } from '../../domain/employeeProfile.repository.port.js';
import type { CtcAssignmentRepositoryPort } from '../../domain/ctcAssignment.repository.port.js';
import type { RoleRepositoryPort } from '../../domain/role.repository.port.js';
import { toUserSummary, type UserSummary } from '../../domain/user.entity.js';

/** A row of the employee list: the summary plus what the table shows without a second request. */
export type UserListItem = UserSummary & { managerName: string | null; hqId: string | null; zoneId: string | null; payFlags?: PayFlag[] };
/** What an office account's salary still lacks, or that it has none. */
export type PayFlag = 'NOT_ON_PAYROLL' | 'CTC_NOT_SET' | 'BANK_MISSING';
import type {
  UserListFilters,
  UserRepositoryPort,
} from '../../domain/user.repository.port.js';

export class ListUsersUseCase {
  constructor(
    private readonly userRepository: UserRepositoryPort,
    private readonly roleRepository: RoleRepositoryPort,
    private readonly employeeProfileRepository: EmployeeProfileRepositoryPort,
    private readonly ctcAssignments?: Pick<CtcAssignmentRepositoryPort, 'findEffective'>,
  ) {}

  async execute(
    pagination: PaginationQuery,
    filters: UserListFilters,
  ): Promise<PaginatedResult<UserListItem>> {
    const { items, total } = await this.userRepository.list(pagination, filters);

    // Resolve each item's role name once per distinct roleId, not once per user.
    const roleIds = [...new Set(items.map((u) => u.roleId))];
    const roles = await Promise.all(roleIds.map((id) => this.roleRepository.findById(id)));
    const roleNameById = new Map(roles.filter((r) => r !== null).map((r) => [r.id, r.name]));

    // One batched query for the whole page's profiles, not one per user.
    const profiles = await this.employeeProfileRepository.findByUserIds(items.map((u) => u.id));
    const profileByUserId = new Map(profiles.map((p) => [p.userId, p]));

    // The managers' names, in one query for the page.
    const managerIds = [...new Set(profiles.map((p) => p.managerId).filter((id): id is string => id !== null))];
    const managerNameById = new Map((await this.userRepository.findByIds(managerIds)).map((m) => [m.id, m.name]));

    // Office accounts only, and there are only a few of them on any page.
    const flags = new Map<string, PayFlag[]>();
    for (const user of items) {
      const roleName = roleNameById.get(user.roleId);
      if (!roleName || roleName === 'FIELD' || !this.ctcAssignments) continue;
      const profile = profileByUserId.get(user.id);
      if (!profile?.onPayroll) {
        flags.set(user.id, ['NOT_ON_PAYROLL']);
        continue;
      }
      const missing: PayFlag[] = [];
      if (!(await this.ctcAssignments.findEffective(user.id, '9999-12'))) missing.push('CTC_NOT_SET');
      if (!profile.bankDetails?.accountNumber) missing.push('BANK_MISSING');
      flags.set(user.id, missing);
    }

    const summaries = items.map((user) => {
      const roleName = roleNameById.get(user.roleId);
      if (!roleName) throw AppError.internal('INTERNAL', { reason: 'ROLE_NOT_FOUND', roleId: user.roleId });
      const profile = profileByUserId.get(user.id) ?? null;
      return {
        ...toUserSummary(user, roleName, profile),
        managerName: (profile?.managerId && managerNameById.get(profile.managerId)) || null,
        hqId: profile?.hqId ?? null,
        zoneId: profile?.zoneId ?? null,
        ...(flags.has(user.id) && { payFlags: flags.get(user.id)! }),
      };
    });

    return buildPaginatedResult(summaries, total, pagination);
  }
}
