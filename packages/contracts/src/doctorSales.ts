/** Doctor-wise sales (2026-12-08): units an MR sold through each of their doctors in a month, valued at PTS, beside what was spent on that doctor. */
export type DoctorSalesStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';

/** What was spent on a doctor: approved services and accepted gifts. */
export interface DoctorCostDto {
  servicesPaise: number;
  giftsPaise: number;
  costPaise: number;
}

export interface DoctorSalesLineDto {
  product: { id: string; name: string; sku: string };
  qty: number;
  /** Frozen when the month is sent; the current PTS while it is a draft; `null` for a product with none. */
  ptsPaise: number | null;
  amountPaise: number;
  managerEdit: { by: { id: string; name: string }; at: string; reason: string; originalQty: number } | null;
}

export interface DoctorSalesDoctorDto {
  doctorId: string;
  name: string;
  specialty: string;
  clinicName: string | null;
  area: string;
  qty: number;
  amountPaise: number;
  /** This month's cost, and sales and cost from the start of the financial year up to this month. */
  cost: DoctorCostDto;
  year: DoctorCostDto & { amountPaise: number };
  lines: DoctorSalesLineDto[];
}

export interface DoctorSalesTotalsDto extends DoctorCostDto {
  qty: number;
  amountPaise: number;
}

export interface DoctorSalesAttachmentDto {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

/** One MR's month. */
export interface DoctorSalesMonthDto {
  userId: string;
  month: string;
  status: 'NOT_ENTERED' | DoctorSalesStatus;
  /** The last day it can be sent (`YYYY-MM-DD`). */
  dueDate: string;
  doctors: DoctorSalesDoctorDto[];
  totals: DoctorSalesTotalsDto;
  attachments: DoctorSalesAttachmentDto[];
  /** Whether a file must be attached before the month can be sent (a system setting). */
  proofRequired: boolean;
}

export interface DoctorSalesSourceDto {
  mrUserId: string;
  name: string;
  employeeCode: string;
  status: string;
  qty: number;
  amountPaise: number;
}

/** A manager's month: the approved reports of the MRs below, added up by doctor and product. */
export interface DoctorSalesTeamDto {
  userId: string;
  month: string;
  status: 'NOT_SUBMITTED' | DoctorSalesStatus;
  dueDate: string;
  mrCount: number;
  approvedMrCount: number;
  /** An MR report changed after this was sent. */
  outOfDate: boolean;
  canSubmit: boolean;
  requestId: string | null;
  doctors: DoctorSalesDoctorDto[];
  totals: DoctorSalesTotalsDto;
  sources: DoctorSalesSourceDto[];
}

/** One MR's block of the office's and a manager's report; only months that were sent appear. */
export interface DoctorSalesReportPersonDto {
  userId: string;
  name: string;
  employeeCode: string;
  hqId: string | null;
  hqName: string;
  status: DoctorSalesMonthDto['status'];
  doctors: DoctorSalesDoctorDto[];
  totals: DoctorSalesTotalsDto;
}
export interface DoctorSalesReportDto {
  month: string;
  people: DoctorSalesReportPersonDto[];
  totals: DoctorSalesTotalsDto;
}
/** One doctor's approved sales and cost over a financial year. */
export interface DoctorSalesHistoryDto {
  doctorId: string;
  months: Array<{ month: string; amountPaise: number; servicesPaise: number; giftsPaise: number }>;
}

/** What Admin's correction grid needs (2026-12-15): every doctor the MR holds against every active product, 0 where nothing was sent. */
export interface DoctorSalesSheetDto {
  userId: string;
  month: string;
  status: DoctorSalesMonthDto['status'];
  /** The PTS a sent month was frozen at, else today's; `null` for a product with none. */
  products: Array<{ id: string; name: string; sku: string; ptsPaise: number | null }>;
  doctors: Array<{ doctorId: string; name: string; area: string; /** Units by product id; a product left out was not sent. */ qty: Record<string, number> }>;
}
