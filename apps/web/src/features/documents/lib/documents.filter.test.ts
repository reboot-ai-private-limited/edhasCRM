import { describe, expect, it } from 'vitest';
import { filterDocuments, NO_DOCUMENT_FILTERS } from './documents';

const docs = [
  { id: 'a', category: 'POLICY', everyone: true },
  { id: 'b', category: 'OFFER_LETTER', everyone: false, userIds: ['u1'] },
  { id: 'c', category: 'OFFER_LETTER', everyone: false, userIds: ['u2', 'u3'] },
];
const desig = (id: string) => ({ u1: 'MR', u2: 'ASM', u3: 'MR' })[id as 'u1'] ?? null;
const ids = (f: Partial<typeof NO_DOCUMENT_FILTERS>) => filterDocuments(docs, { ...NO_DOCUMENT_FILTERS, ...f }, desig).map((d) => d.id);

describe('the Documents filters', () => {
  it('no filter lists everything', () => expect(ids({})).toEqual(['a', 'b', 'c']));
  it('a category narrows by category', () => expect(ids({ category: 'OFFER_LETTER' })).toEqual(['b', 'c']));
  it('a person gets their own documents and everyone’s', () => expect(ids({ person: 'u2' })).toEqual(['a', 'c']));
  it('a designation gets documents naming someone who holds it, and everyone’s', () => {
    expect(ids({ designation: 'ASM' })).toEqual(['a', 'c']);
    expect(ids({ designation: 'MR', category: 'OFFER_LETTER' })).toEqual(['b', 'c']);
  });
});
