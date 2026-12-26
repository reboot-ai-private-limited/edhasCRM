import type { SaleLine } from './profit.js';

/** Every delivered line of every Done distributor order. */
export type SalesLinesPort = () => Promise<SaleLine[]>;

export interface FinanceNamesPort {
  product(id: string): Promise<string | null>;
  distributor(id: string): Promise<string | null>;
  doctor: (id: string) => Promise<string | null>;
  user(id: string): Promise<string | null>;
}
