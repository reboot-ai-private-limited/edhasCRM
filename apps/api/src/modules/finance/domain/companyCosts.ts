/** What the other modules hand Finance for the company's costs; the composition root fills it. */
export type CostSourcesPort = (range: { fromMonth: string; toMonth: string }) => Promise<{
  runs: Array<{ userId: string; month: string; status: 'DRAFT' | 'FINALIZED'; netPayablePaise: number; statutoryDeductionPaise: number; employerContributionPaise: number; expenseInRunPaise: number; bonusPaise: number; incentivePaise: number }>;
  /** Approved and paid sales incentives, full amount with the employer's PF share, by the month they reward. */
  incentives: Array<{ userId: string; month: string; amountPaise: number }>;
  /** Accepted TA, DA and claims of the range, by employee and month. */
  expenses: Array<{ userId: string; month: string; taPaise: number; daPaise: number; reimbursementPaise: number }>;
  /** All time; the report keeps what falls in its months. */
  gifts: Array<{ date: string; userId: string | null; doctorId: string; what: string; amountPaise: number }>;
  services: Array<{ date: string; userId: string | null; doctorId: string; what: string; amountPaise: number }>;
  given: Array<{ date: string; doctorId: string; productId: string; quantity: number }>;
  /** Sales reported doctor-wise (approved), at the PTS of the time. */
  doctorSales: Array<{ doctorId: string; salesPaise: number }>;
  samples: Array<{ date: string; userId: string; productId: string; quantity: number }>;
  committedPaise: number;
}>;

export interface CompanyExpense {
  id: string;
  date: string;
  category: import('@edhas/contracts').CompanyExpenseCategory;
  amountPaise: number;
  paidTo: string | null;
  note: string | null;
  attachment: { url: string; publicId: string; name: string } | null;
  createdByName: string;
  createdAt: Date;
  updatedByName: string | null;
  updatedAt: Date | null;
}

export interface CompanyExpenseRepositoryPort {
  /** Newest day first; deleted ones left out. */
  list(filter: { from?: string | undefined; to?: string | undefined }): Promise<CompanyExpense[]>;
  findById(id: string): Promise<CompanyExpense | null>;
  create(input: Omit<CompanyExpense, 'id'>): Promise<CompanyExpense>;
  update(id: string, patch: Partial<Omit<CompanyExpense, 'id'>>): Promise<CompanyExpense | null>;
  remove(id: string, byName: string, at: Date): Promise<boolean>;
}
