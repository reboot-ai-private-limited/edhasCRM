import { readConfig, readDayStart, type ConfigReader } from '@/shared/config/readConfig.js';
import { assertFinancialYearOpen } from '@/shared/time/financialYearClose.js';
import { addDays, assertTimeZone, businessDate } from '@/shared/time/businessTime.js';

/** Business timezone and the stock deadline day, read from Config on every call. `now` is injectable for tests. */
export class SalesClock {
  constructor(
    private readonly config: ConfigReader,
    readonly now: () => Date = () => new Date(),
  ) {}

  /** An order dated inside a financial year an Admin has closed cannot be placed. */
  assertDayOpen(date: string): Promise<void> {
    return assertFinancialYearOpen(this.config, date, 'This order');
  }

  timeZone(): Promise<string> {
    return readConfig(this.config, 'BUSINESS_TIMEZONE', (v) => {
      assertTimeZone(v);
      return v;
    });
  }

  /** When the business day rolls over (`HH:mm`). */
  dayStart(): Promise<string> {
    return readDayStart(this.config);
  }

  deadlineDay(): Promise<number> {
    return this.dayOfMonth('MONTHLY_STOCK_DEADLINE_DAY');
  }

  /** Doctor-wise sales have their own day (2026-12-08). */
  doctorSalesDeadlineDay(): Promise<number> {
    return this.dayOfMonth('DOCTOR_SALES_DEADLINE_DAY');
  }

  private dayOfMonth(key: string): Promise<number> {
    return readConfig(this.config, key, (v) => {
      const n = Number(v);
      if (!/^\d+$/.test(v) || n < 1 || n > 28) throw new RangeError(`Not a whole number from 1 to 28: ${v}`);
      return n;
    });
  }

  async today(): Promise<string> {
    return businessDate(this.now(), await this.timeZone(), await this.dayStart());
  }

  /** The month that ended most recently, `YYYY-MM` — what the stock-check job looks at by default. */
  async previousMonth(): Promise<string> {
    const today = businessDate(this.now(), await this.timeZone(), await this.dayStart());
    return addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  }
}
