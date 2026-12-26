import { describe, expect, it } from 'vitest';
import { mayChangePay } from './payRights.js';

describe('who may change pay', () => {
  it.each([
    ['ADMIN', 'FIELD', true],
    ['ADMIN', 'HR', true],
    ['ADMIN', 'ADMIN', true],
    ['HR', 'FIELD', true],
    ['HR', 'ACCOUNTANT', true],
    ['HR', 'HR', false],
    ['HR', 'ADMIN', false],
    ['ACCOUNTANT', 'FIELD', false],
    ['FIELD', 'FIELD', false],
  ])('%s on %s: %s', (actor, target, allowed) => expect(mayChangePay(actor, target)).toBe(allowed));
});
