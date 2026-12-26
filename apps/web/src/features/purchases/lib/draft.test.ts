import { describe, expect, it } from 'vitest';
import { emptyLine, newDraft, toInput, totalsOf } from './draft';

const defaults = { gstPercent: 5, buyer: { name: 'EDHAS PHARMA', address: 'Siliguri', gstin: '19AAHCE5668A1ZK', stateName: 'West Bengal' } };
const line = (quantity: string, rate: string) => ({ ...emptyLine(5), productId: 'p', batchNo: 'NHN26L333', expiryDate: '2028-05-31', quantity, rate });
const supplier = { gstin: '24AAAAA0000A1Z5', stateCode: '24' } as never;

describe('purchase invoice draft', () => {
  it('matches the sample invoice SUP/26-27/167 to the paisa', () => {
    const draft = { ...newDraft(defaults, '2026-12-03'), lines: [line('504', '367'), line('264', '128'), line('264', '143')] };
    expect(totalsOf(draft, supplier)).toMatchObject({ taxablePaise: 25651200, gstPaise: 1282560, roundOffPaise: 40, totalPaise: 26933800, interState: true });
    expect(totalsOf(draft, { gstin: '19AAAAA0000A1Z5', stateCode: null } as never).interState).toBe(false);
  });

  it('says what is missing, and builds the body when nothing is', () => {
    const draft = { ...newDraft(defaults, '2026-12-03'), supplierId: 's', invoiceNumber: 'N/1', lines: [line('', '367')] };
    expect(toInput(draft)).toEqual({ errors: { 'lines.0.quantity': 'Enter it.' } });
    expect(toInput({ ...draft, supplierId: '' })).toMatchObject({ errors: { supplierId: 'Choose the supplier.', 'lines.0.quantity': 'Enter it.' } });
    expect(toInput({ ...draft, lines: [line('2', '367.50')], roundOff: '-0.25' })).toMatchObject({ body: { roundOffPaise: -25, lines: [{ ratePaise: 36750, gstPercent: 5, freeQty: 0 }] } });
  });
});
