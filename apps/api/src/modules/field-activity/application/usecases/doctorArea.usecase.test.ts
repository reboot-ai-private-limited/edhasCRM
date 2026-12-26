import { payslipFileName } from '@edhas/contracts';
import { describe, expect, it } from 'vitest';
import type { FieldMasterDataPort } from '../../domain/fieldMasterData.port.js';
import type { DoctorGiftRepositoryPort } from '../../domain/records.repository.port.js';
import { ListGiftsUseCase } from './servicesAndGifts.usecase.js';

describe('a gift says where its doctor is (2026-12-08)', () => {
  it('names the doctor’s place', async () => {
    const gifts = { list: async () => [{ id: 'g1', doctorId: 'd1', allocatedBy: 'a', requestedBy: null, origin: 'ADMIN' }] } as unknown as DoctorGiftRepositoryPort;
    const master = { getDoctor: async () => ({ id: 'd1', name: 'Dr A', placeId: 'p1' }) } as unknown as FieldMasterDataPort;
    const list = new ListGiftsUseCase(gifts, master, undefined, async (placeId) => (placeId === 'p1' ? 'Dinhata' : ''));
    const [gift] = await list.execute({ id: 'a', role: 'ADMIN' } as Parameters<ListGiftsUseCase['execute']>[0], {} as Parameters<ListGiftsUseCase['execute']>[1]);
    expect(gift).toMatchObject({ doctorName: 'Dr A', doctorPlace: 'Dinhata' });
  });
});

describe('the salary slip file name', () => {
  it('is the person and the month in words', () => {
    expect(payslipFileName('Laxman Mandal', '2026-11')).toBe('salary-slip-laxman-mandal-november-2026.pdf');
  });
});
