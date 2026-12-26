import { describe, expect, it } from 'vitest';
import type { Order } from '../../domain/order.entity.js';
import type { OrderRepositoryPort } from '../../domain/order.repository.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { CorrectBatchesUseCase } from './invoices.usecase.js';

const ID = 'a'.repeat(24);
const item = (over: object) => ({ productId: 'p', quantity: 5, unitPricePaise: 100, amountPaise: 500, suppliedQty: 5, batchNo: 'OLD', expiry: '2028-01', ...over });
const order = { id: ID, status: 'DONE', outlet: { type: 'DISTRIBUTOR', id: 'd' }, invoiceNumber: '1', invoice: {}, items: [item({}), item({ suppliedQty: 0, batchNo: null, expiry: null })] } as unknown as Order;

const kit = () => {
  const calls: unknown[] = [];
  const orders = { findById: async () => order, correctBatches: async (_id: string, c: unknown) => void calls.push(c) } as unknown as OrderRepositoryPort;
  const users = { namePeople: async () => [{ id: 'u', name: 'Asha', designation: null }] } as unknown as UserDirectoryPort;
  return { calls, use: new CorrectBatchesUseCase(orders, users) };
};

describe('correcting a batch on an issued invoice', () => {
  it('changes only batch and expiry, and records who and what', async () => {
    const { calls, use } = kit();
    await use.execute('u', ID, [{ itemIndex: 0, batches: [{ batchNo: 'NEW', expiry: '2028-05', quantity: 5 }] }]);
    expect(calls).toMatchObject([[{ itemIndex: 0, batches: [{ batchNo: 'NEW' }], log: { byName: 'Asha', from: 'OLD (2028-01)', to: 'NEW (2028-05)' } }]]);
  });

  it('writes nothing when nothing changed, and refuses a line that was not delivered', async () => {
    const { calls, use } = kit();
    await use.execute('u', ID, [{ itemIndex: 0, batches: [{ batchNo: 'OLD', expiry: '2028-01', quantity: 5 }] }]);
    expect(calls).toEqual([]);
    await expect(use.execute('u', ID, [{ itemIndex: 1, batches: [{ batchNo: 'X', expiry: '2028-05', quantity: 5 }] }])).rejects.toBeDefined();
  });

  it('splits a line over several batches only when the units add up', async () => {
    const { calls, use } = kit();
    const split = (second: number) => [{ itemIndex: 0, batches: [{ batchNo: 'A', expiry: '2028-01', quantity: 3 }, { batchNo: 'B', expiry: '2028-02', quantity: second }] }];
    await expect(use.execute('u', ID, split(1))).rejects.toThrow('add up to 4');
    await use.execute('u', ID, split(2));
    expect(calls).toMatchObject([[{ log: { to: 'A (2028-01) × 3, B (2028-02) × 2' } }]]);
  });
});
