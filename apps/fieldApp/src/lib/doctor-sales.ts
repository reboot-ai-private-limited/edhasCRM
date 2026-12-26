import { apiGet, apiGetFile, apiPatch, apiPost } from './api';
import { listMine } from './approvals';
import { deliverXlsx } from './csv';
import type { SecondaryAttachment } from './sales';
import type { MonthStatus, RollupStatus } from './stock-counts';

/** Doctor-wise sales (docs/mobile/doctor-sales.md, 2026-12-08): units per doctor and product, valued at PTS, beside what was spent on the doctor. */
export const DOCTOR_SALES_KIND = 'DOCTOR_SALES';

export type DoctorCost = { servicesPaise: number; giftsPaise: number; costPaise: number };
export type DoctorSalesLine = {
  product: { id: string; name: string; sku: string };
  qty: number;
  ptsPaise: number | null;
  amountPaise: number;
  managerEdit: { by: { id: string; name: string }; at: string; reason: string; originalQty: number } | null;
};
export type DoctorSalesDoctor = {
  doctorId: string;
  name: string;
  specialty: string;
  clinicName: string | null;
  area: string;
  qty: number;
  amountPaise: number;
  cost: DoctorCost;
  year: DoctorCost & { amountPaise: number };
  lines: DoctorSalesLine[];
};
export type DoctorSalesTotals = DoctorCost & { qty: number; amountPaise: number };
export type DoctorSalesMonth = {
  userId: string;
  month: string;
  status: MonthStatus;
  dueDate: string;
  doctors: DoctorSalesDoctor[];
  totals: DoctorSalesTotals;
  attachments: SecondaryAttachment[];
  /** Absent from an older server: a file is needed. */
  proofRequired?: boolean;
};
export type DoctorSalesTeam = {
  userId: string;
  month: string;
  status: RollupStatus;
  dueDate: string;
  mrCount: number;
  approvedMrCount: number;
  outOfDate: boolean;
  canSubmit: boolean;
  requestId: string | null;
  doctors: DoctorSalesDoctor[];
  totals: DoctorSalesTotals;
  sources: { mrUserId: string; name: string; employeeCode: string; status: string; qty: number; amountPaise: number }[];
};
export type DoctorSalesReport = {
  month: string;
  people: { userId: string; name: string; employeeCode: string; hqName: string; status: MonthStatus; doctors: DoctorSalesDoctor[]; totals: DoctorSalesTotals }[];
  totals: DoctorSalesTotals;
};
export type DoctorSaleInput = { doctorId: string; productId: string; qty: number };

export const getDoctorSales = (userId: string, month: string) => apiGet<DoctorSalesMonth>(`/sales/doctor-sales?userId=${userId}&month=${month}`, { fy: true });
export const getDoctorTeam = (userId: string, month: string) => apiGet<DoctorSalesTeam>(`/sales/doctor-sales/team?userId=${userId}&month=${month}`, { fy: true });
/** Sent months only: a person's (a manager's is their MRs), or, with no `userId`, yours and your team's. */
export const getDoctorSalesReport = (month: string, userId?: string) => apiGet<DoctorSalesReport>(`/reports/doctor-sales?month=${month}${userId ? `&userId=${userId}` : ''}`, { auth: true });

/** The lines sent replace the month. */
export const saveDoctorSales = (month: string, lines: DoctorSaleInput[]) => apiPost<{ saved: number }>('/sales/doctor-sales', { month, lines }, { auth: true });
export const correctDoctorSales = (userId: string, month: string, reason: string, lines: DoctorSaleInput[]) =>
  apiPatch<{ changed: number }>('/sales/doctor-sales', { userId, month, reason: reason.trim(), lines }, { auth: true });
/** A doctor's MRF in lakhs: information only, saved at once whatever the month's state. */
export const saveDoctorMrf = (doctorId: string, mrfLakhs: number | null) => apiPatch<{ id: string; mrfLakhs: number | null }>(`/field-master-data/doctors/${doctorId}/mrf`, { mrfLakhs }, { auth: true });
export const submitDoctorSales = (month: string) => apiPost<{ requestId: string; autoApproved: boolean }>('/sales/doctor-sales/submit', { month }, { auth: true });

/** The approval request of my own month (or team report), for withdrawing it or reading why it was sent back. */
export const findMyDoctorSalesRequest = async (userId: string, month: string, team = false) =>
  (await listMine(100)).items.find((r) => r.kind === DOCTOR_SALES_KIND && r.recordId === `${userId}:${month}${team ? ':team' : ''}`) ?? null;

/** The company's doctor-wise business chart as Excel: one person's, or yours and your team's. */
export async function downloadDoctorSalesSheet(month: string, person?: { id: string; name: string }): Promise<string | null> {
  const bytes = await apiGetFile(`/reports/doctor-sales-sheet?month=${month}${person ? `&userId=${person.id}` : ''}`);
  const name = person ? person.name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : 'TEAM';
  return deliverXlsx(`EDHAS DOCTOR WISE SALES ${month} ${name}.xlsx`, bytes, `Doctor-wise sales ${month}`);
}
