import { describe, expect, it } from 'vitest';
import { WithdrawApprovalUseCase } from './withdrawApproval.usecase.js';

const request = { id: 'r1', kind: 'DOCTOR_SALES', submitterId: 'mr1', status: 'SUBMITTED' };

describe('withdrawing', () => {
  it('is refused for a kind that locks once sent', async () => {
    const withdraw = new WithdrawApprovalUseCase({ findById: async () => request } as never, { find: () => ({ submitterMayWithdraw: false }) } as never, {} as never);
    await expect(withdraw.execute('r1', { id: 'mr1', role: 'FIELD' } as never)).rejects.toMatchObject({ statusCode: 409 });
  });
});
