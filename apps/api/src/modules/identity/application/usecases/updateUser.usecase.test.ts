import { describe, expect, it } from 'vitest';
import type { RoleName } from '@edhas/contracts';
import type { AppError } from '@/shared/errors/AppError.js';
import type { EmployeeProfile } from '../../domain/employeeProfile.entity.js';
import type { User } from '../../domain/user.entity.js';
import { UpdateUserUseCase } from './updateUser.usecase.js';

const user = (id: string): User => ({
  id,
  employeeCode: id.toUpperCase(),
  name: id,
  email: null,
  phone: null,
  status: 'pending',
  roleId: 'role-field',
  passwordHash: 'x',
  lastLoginAt: null,
  isBlocked: false,
});

const profile = (userId: string, managerId: string | null, extra: Partial<EmployeeProfile> = {}): EmployeeProfile => ({
  id: `p-${userId}`,
  userId,
  designationId: null,
  payBandId: null,
  managerId,
  dateOfJoining: null,
  onProbation: false,
  probationMonths: null,
  esiNumber: null,
  epfNumber: null,
  mobileNumber: null,
  hqId: null, zoneId: null, alternateMobile: null,
  guardianName: null,
  dateOfBirth: null,
  address: null,
  permanentAddress: null,
  permanentSameAsPresent: false,
  qualification: null,
  qualifications: [],
  previousEmployment: [],
  bankDetails: null,
  documents: [],
  ...extra,
});

/** `chain` maps a user to their manager: `{ a: 'b', b: 'c' }` is a → b → c. */
function build(chain: Record<string, string | null>, extra: Record<string, Partial<EmployeeProfile>> = {}, roleName: RoleName = 'FIELD') {
  const ids = new Set([...Object.keys(chain), ...Object.values(chain).filter((v): v is string => v !== null)]);
  const profiles = new Map(Object.entries(chain).map(([id, mgr]) => [id, profile(id, mgr, extra[id])]));
  const writes: Array<{ userId: string; input: Partial<EmployeeProfile> }> = [];
  const history: Array<Record<string, unknown>> = [];
  const users = new Map([...ids].map((id) => [id, user(id)]));
  const useCase = new UpdateUserUseCase(
    {
      findById: async (id: string) => users.get(id) ?? null,
      findByEmail: async (email: string) => [...users.values()].find((u) => u.email === email) ?? null,
      update: async (id: string, patch: Partial<User>) => {
        const next = { ...(users.get(id) as User), ...patch };
        users.set(id, next);
        return next;
      },
    } as never,
    { findById: async () => ({ id: 'role-field', name: roleName }) } as never,
    {
      findById: async (id: string) => {
        const level = { 'des-1': 1, 'des-2': 2, 'des-3': 3, 'des-top': 5 }[id];
        return level ? { id, name: id, level } : null;
      },
      list: async () => [
        { id: 'des-1', level: 1 },
        { id: 'des-top', level: 5 },
      ],
    } as never,
    { findById: async (id: string) => (id === 'band-1' ? { id } : null) } as never,
    {
      findByUserId: async (id: string) => profiles.get(id) ?? null,
      upsert: async (userId: string, input: Partial<EmployeeProfile>) => {
        writes.push({ userId, input });
        const merged = { ...(profiles.get(userId) ?? profile(userId, null)), ...input };
        profiles.set(userId, merged);
        return merged;
      },
    } as never,
    {
      record: async (input: Record<string, unknown>) => {
        history.push(input);
        return input;
      },
    } as never,
    async () => '2026-10',
  );
  return { useCase, writes, profiles, users, history };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    return error as AppError;
  }
  throw new Error('expected a rejection');
}

describe('UpdateUserUseCase — the manager', () => {
  it('refuses an employee as their own manager', async () => {
    const { useCase, writes } = build({ a: null });
    const error = await rejection(useCase.execute('a', { managerId: 'a' }));
    expect(error).toMatchObject({ statusCode: 400, message: 'An employee cannot report to themselves.' });
    expect(writes).toEqual([]);
  });

  it('refuses two people managing each other', async () => {
    const { useCase, writes } = build({ a: null, b: 'a' }); // b reports to a
    const error = await rejection(useCase.execute('a', { managerId: 'b' }));
    expect(error).toMatchObject({ statusCode: 400, message: expect.stringMatching(/already reports to this employee/) });
    expect(writes).toEqual([]);
  });

  it('refuses a loop through the whole chain', async () => {
    const { useCase } = build({ a: null, b: 'a', c: 'b', d: 'c' }); // d → c → b → a
    await expect(useCase.execute('a', { managerId: 'd' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(useCase.execute('b', { managerId: 'd' })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('allows a manager elsewhere in the tree, including moving up and sideways', async () => {
    const { useCase, writes } = build({ top: null, a: 'top', b: 'top', c: 'a' });
    await useCase.execute('c', { managerId: 'b' }); // sideways
    await useCase.execute('c', { managerId: 'top' }); // up
    expect(writes.map((w) => w.input.managerId)).toEqual(['b', 'top']);
  });

  it('allows the first manager of someone with none', async () => {
    const { useCase, writes } = build({ a: null, b: null });
    await useCase.execute('a', { managerId: 'b' });
    expect(writes).toHaveLength(1);
  });

  it('still reports an unknown manager as such', async () => {
    const { useCase } = build({ a: null });
    await expect(useCase.execute('a', { managerId: 'ghost' })).rejects.toMatchObject({ message: 'Unknown manager.' });
  });

  it('does not hang on a loop that already exists elsewhere in the data', async () => {
    const { useCase, writes } = build({ x: 'y', y: 'x', a: null }); // bad data: x ↔ y
    await useCase.execute('a', { managerId: 'x' });
    expect(writes).toHaveLength(1);
  });

  it('walks the chain it was given and stops at its top', async () => {
    const { useCase } = build({ top: null, a: 'top', b: 'a' });
    await expect(useCase.execute('top', { managerId: 'b' })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('UpdateUserUseCase — clearing an optional field', () => {
  const filled = {
    a: {
      guardianName: 'R. Rao',
      qualification: 'B.Pharm',
      dateOfJoining: new Date('2024-04-01'),
      mobileNumber: '9830012345',
    },
  };

  it('null clears the guardian, the qualification and the joining date', async () => {
    const { useCase, profiles } = build({ a: null }, filled);
    await useCase.execute('a', { basicDetails: { guardianName: null, qualification: null, dateOfJoining: null } });
    expect(profiles.get('a')).toMatchObject({ guardianName: null, qualification: null, dateOfJoining: null });
  });

  it('leaves every other field alone, including the ones not mentioned', async () => {
    const { useCase, profiles } = build({ a: null }, filled);
    await useCase.execute('a', { basicDetails: { guardianName: null } });
    expect(profiles.get('a')).toMatchObject({
      guardianName: null,
      qualification: 'B.Pharm',
      dateOfJoining: new Date('2024-04-01'),
      mobileNumber: '9830012345',
    });
  });

  it('a missing key keeps the stored value, and a new value replaces it', async () => {
    const { useCase, profiles } = build({ a: null }, filled);
    await useCase.execute('a', { basicDetails: { name: 'New Name' } });
    expect(profiles.get('a')).toMatchObject({ guardianName: 'R. Rao', qualification: 'B.Pharm' });
    await useCase.execute('a', { basicDetails: { guardianName: 'S. Rao' } });
    expect(profiles.get('a')).toMatchObject({ guardianName: 'S. Rao' });
  });

  it('clearing optional fields does not change an employee who is otherwise complete', async () => {
    const complete = {
      a: {
        ...filled.a,
        dateOfBirth: new Date('1995-08-20'),
        address: { district: 'D', state: 'S', pincode: '734001', country: 'India' },
        designationId: 'des-1',
        payBandId: 'band-1',
        managerId: 'm',
        bankDetails: { bankName: 'SBI', ifsc: 'SBIN0001234', accountNumber: '123456', accountHolderName: 'A', branchName: null },
      },
    };
    const { useCase } = build({ a: 'm', m: null }, complete);
    const result = await useCase.execute('a', { basicDetails: { guardianName: null, qualification: null, dateOfJoining: null } });
    expect(result.status).toBe('active');
  });
});

describe('UpdateUserUseCase — an inactive account', () => {
  it('keeps an inactive account inactive through a later edit', async () => {
    const { useCase, users } = build({ a: null });
    users.set('a', { ...(users.get('a') as User), status: 'inactive' });
    const result = await useCase.execute('a', { basicDetails: { name: 'Changed' } });
    expect(result.status).toBe('inactive');
  });

  it('the ESI number and probation months are set, kept when not mentioned, and cleared by null', async () => {
    const { useCase, profiles } = build({ a: null }, { a: { mobileNumber: '9830012345' } });
    await useCase.execute('a', { basicDetails: { esiNumber: '12345678901234567', probationMonths: 3 } });
    expect(profiles.get('a')).toMatchObject({ esiNumber: '12345678901234567', probationMonths: 3 });
    await useCase.execute('a', { basicDetails: { name: 'New Name' } });
    expect(profiles.get('a')).toMatchObject({ esiNumber: '12345678901234567', probationMonths: 3 });
    await useCase.execute('a', { basicDetails: { esiNumber: null, probationMonths: null } });
    expect(profiles.get('a')).toMatchObject({ esiNumber: null, probationMonths: null });
    await useCase.execute('a', { basicDetails: { epfNumber: 'MH/BAN/123' } });
    expect(profiles.get('a')).toMatchObject({ epfNumber: 'MH/BAN/123' });
    await useCase.execute('a', { basicDetails: { epfNumber: null } });
    expect(profiles.get('a')).toMatchObject({ epfNumber: null });
  });
});

describe('manager history', () => {
  it('records a change of manager for the month it is made in, with who it was before', async () => {
    const { useCase, history } = build({ emp: 'old', old: null, fresh: null });
    await useCase.execute('emp', { managerId: 'fresh' });
    expect(history).toEqual([{ userId: 'emp', managerId: 'fresh', previousManagerId: 'old', effectiveFrom: '2026-10', source: 'PROFILE_EDIT', promotionId: null, createdBy: null }]);
  });

  it('records nothing when the manager is unchanged or not sent', async () => {
    const { useCase, history } = build({ emp: 'old', old: null });
    await useCase.execute('emp', { managerId: 'old' });
    await useCase.execute('emp', { basicDetails: { name: 'Emp' } });
    expect(history).toEqual([]);
  });
});

describe('UpdateUserUseCase — the top designation needs no manager', () => {
  const complete = {
    a: {
      payBandId: 'band-1',
      mobileNumber: '9830012345',
      dateOfBirth: new Date('1990-01-01'),
      address: { district: 'Kolkata', state: 'WB', pincode: '700001', country: 'India' },
      bankDetails: { bankName: 'SBI', ifsc: 'SBIN0000001', accountNumber: '1', accountHolderName: 'A', branchName: null },
    },
  };

  it('is active at the top designation with no manager', async () => {
    const { useCase } = build({ a: null }, complete);
    const result = await useCase.execute('a', { designationId: 'des-top' });
    expect(result.status).toBe('active');
  });

  it('is active below the top designation with no manager too (a vacant level reports to Admin/HR)', async () => {
    const { useCase } = build({ a: null }, complete);
    expect((await useCase.execute('a', { designationId: 'des-1' })).status).toBe('active');
  });
});

describe('UpdateUserUseCase — the manager must be higher', () => {
  const levels = { mr: { designationId: 'des-1' }, asm: { designationId: 'des-2' }, asm2: { designationId: 'des-2' }, rsm: { designationId: 'des-3' }, nsm: { designationId: 'des-top' } };

  it('refuses a manager of the same or a lower designation', async () => {
    const { useCase, writes } = build({ mr: null, asm: null, asm2: null }, levels);
    expect(await rejection(useCase.execute('asm', { managerId: 'asm2' }))).toMatchObject({ statusCode: 400 });
    expect(await rejection(useCase.execute('asm', { managerId: 'mr' }))).toMatchObject({ statusCode: 400 });
    expect(writes).toEqual([]);
  });

  it('allows any higher level, skipping vacant ones (an RSM straight under an NSM, an MR under an RSM)', async () => {
    const { useCase, profiles } = build({ mr: null, rsm: null, nsm: null }, levels);
    await useCase.execute('rsm', { managerId: 'nsm' });
    await useCase.execute('mr', { managerId: 'rsm' });
    expect(profiles.get('rsm')?.managerId).toBe('nsm');
    expect(profiles.get('mr')?.managerId).toBe('rsm');
  });

  it('judges the designation sent in the same call', async () => {
    const { useCase } = build({ x: null, asm: null }, levels);
    await useCase.execute('x', { designationId: 'des-1', managerId: 'asm' });
    expect(await rejection(useCase.execute('x', { designationId: 'des-3', managerId: 'asm' }))).toMatchObject({ statusCode: 400 });
  });
});

describe('UpdateUserUseCase — the email (where password reset codes go)', () => {
  it('adds an email (trimmed, lower-cased), changes it, and clears it with null', async () => {
    const { useCase, users } = build({ a: null });
    await useCase.execute('a', { email: '  Asha@Example.COM ' });
    expect(users.get('a')!.email).toBe('asha@example.com');
    await useCase.execute('a', { email: 'asha.new@example.com' });
    expect(users.get('a')!.email).toBe('asha.new@example.com');
    await useCase.execute('a', { email: null });
    expect(users.get('a')!.email).toBeNull();
  });

  it('refuses an address another person already has, but lets the same person keep theirs', async () => {
    const { useCase, users } = build({ a: null, b: null });
    await useCase.execute('a', { email: 'shared@example.com' });
    const refused = await rejection(useCase.execute('b', { email: 'shared@example.com' }));
    expect(refused.statusCode).toBe(409);
    expect(users.get('b')!.email).toBeNull();
    await expect(useCase.execute('a', { email: 'shared@example.com' })).resolves.toBeTruthy();
  });

  it('leaves the email alone when the key is missing', async () => {
    const { useCase, users } = build({ a: null });
    await useCase.execute('a', { email: 'asha@example.com' });
    await useCase.execute('a', { basicDetails: { name: 'Asha' } });
    expect(users.get('a')!.email).toBe('asha@example.com');
  });
});

describe('an office account\u2019s email', () => {
  it.each(['ADMIN', 'HR', 'ACCOUNTANT'] as const)('of an %s is changed by an Admin only', async (role) => {
    const { useCase, users } = build({ a: null }, {}, role);
    await expect(useCase.execute('a', { email: 'new@example.com' }, { role: 'HR' })).rejects.toMatchObject({ statusCode: 403 });
    expect(users.get('a')!.email).toBeNull();
    await useCase.execute('a', { email: 'new@example.com' }, { role: 'ADMIN' });
    expect(users.get('a')!.email).toBe('new@example.com');
  });

  it('leaves a field employee\u2019s email editable by HR', async () => {
    const { useCase, users } = build({ a: null });
    await useCase.execute('a', { email: 'mr@example.com' }, { role: 'HR' });
    expect(users.get('a')!.email).toBe('mr@example.com');
  });
});
