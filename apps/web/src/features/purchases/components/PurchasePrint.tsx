'use client';

import type { PurchaseDto } from '@edhas/contracts';
import Link from 'next/link';
import { useEffect } from 'react';
import { Button } from '@/components/ui/Button';
import { DataState } from '@/components/ui/DataState';
import { toErrorState } from '@/lib/api/toErrorState';
import { usePurchase } from '../hooks/usePurchases';
import { amount, hsnSummary, inrWords, monthYear, shortDate } from '../lib/print';

const B = 'border-black';
const TH = `border ${B} px-1 py-1 font-normal`;
const TD = `border-x ${B} px-1 py-1 align-top`;

/** A purchase invoice laid out like the supplier's own (Neivon NHPL/26-27/167), for viewing, printing or saving as PDF. */
export function PurchasePrintScreen({ id }: { id: string }) {
  const query = usePurchase(id);
  const purchase = query.data;
  // Opened from the list's Print or Download PDF (`?print=1`): name the document after the invoice, which the browser offers as the
  // file name when saving as PDF, and open the print dialog once it is on screen (2026-12-10).
  useEffect(() => {
    if (!purchase || new URLSearchParams(window.location.search).get('print') !== '1') return;
    const before = document.title;
    document.title = `Purchase ${purchase.invoiceNumber} ${purchase.supplier.name}`.replace(/[\\/:*?"<>|]+/g, '-');
    const timer = setTimeout(() => window.print(), 400);
    return () => {
      clearTimeout(timer);
      document.title = before;
    };
  }, [purchase]);
  return (
    <>
      <div data-print-hide className="mb-4 flex items-center justify-between">
        <Link href={`/purchases/${id}`} className="text-sm text-text-muted hover:text-accent hover:underline">← Purchase</Link>
        <Button disabled={!query.data} onClick={() => window.print()}>Print or save as PDF</Button>
      </div>
      <DataState isLoading={query.isLoading} error={query.error ? toErrorState(query.error, () => void query.refetch()) : null} isEmpty={false} empty={{ title: '' }}>
        {query.data ? <PurchaseSheet p={query.data} /> : null}
      </DataState>
    </>
  );
}

const Meta = ({ label, value, className = '' }: { label: string; value: string | null; className?: string }) => (
  <div className={`min-h-10 border-b ${B} px-1 py-0.5 ${className}`}>
    <p>{label}</p>
    <p className="font-bold">{value}</p>
  </div>
);

export function PurchaseSheet({ p }: { p: PurchaseDto }) {
  const s = p.supplier;
  const t = p.totals;
  const units = p.lines.reduce((n, l) => n + l.quantity + l.freeQty, 0);
  // CGST takes the odd paisa of each rate.
  const cgst = t.taxes.reduce((n, x) => n + Math.ceil(x.gstPaise / 2), 0);
  // Labelled as the supplier prints them: their output tax.
  const taxRows: Array<[string, number]> = t.interState ? [['OUTPUT IGST', t.gstPaise]] : [['OUTPUT CGST', cgst], ['OUTPUT SGST', t.gstPaise - cgst]];
  if (t.freightPaise) taxRows.push(['Freight & other charges', t.freightPaise]);
  if (t.roundOffPaise) taxRows.push(['R/F', t.roundOffPaise]);
  const half = t.interState ? ['IGST'] : ['CGST', 'SGST'];

  return (
    <article className="mx-auto max-w-4xl overflow-x-auto bg-white p-4 text-[11px] leading-tight text-black print:p-0">
      <h1 className="mb-2 text-center text-lg font-bold">TAX INVOICE</h1>
      <div className={`border ${B}`}>
        <div className={`grid grid-cols-[3fr_2fr] border-b ${B}`}>
          <div className={`border-r ${B}`}>
            <div className={`border-b ${B} p-1`}>
              <p className="text-sm font-bold">{s.name}</p>
              {s.address ? <p className="whitespace-pre-line">{s.address}</p> : null}
              {s.gstin ? <p>GSTIN/UIN: {s.gstin}</p> : null}
              {s.stateName ? <p>State Name : {s.stateName}{s.stateCode ? `, Code : ${s.stateCode}` : ''}</p> : null}
              {s.phone ? <p>Contact : {s.phone}</p> : null}
              {s.email ? <p>E-Mail : {s.email}</p> : null}
            </div>
            <div className="p-1">
              <p>Buyer (Bill to)</p>
              <p className="text-xs font-bold">{p.buyer.name}</p>
              <p className="whitespace-pre-line">{p.buyer.address}</p>
              <p>GSTIN/UIN : {p.buyer.gstin}</p>
              <p>State Name : {p.buyer.stateName}{p.buyer.gstin ? `, Code : ${p.buyer.gstin.slice(0, 2)}` : ''}</p>
              {p.placeOfSupply ? <p>Place of Supply : {p.placeOfSupply}</p> : null}
            </div>
          </div>
          <div className="grid auto-rows-min grid-cols-2">
            <div className={`grid grid-cols-[auto_1fr] whitespace-nowrap border-r ${B}`}>
              <Meta label="Invoice No." value={p.invoiceNumber} />
              <Meta label="e-Way Bill" value={p.eWayBillNo} />
            </div>
            <Meta label="Dated" value={shortDate(p.invoiceDate)} />
            <Meta label="Delivery Note" value={p.deliveryNote} className="border-r" />
            <Meta label="" value={null} />
            <Meta label="Dispatch Doc No." value={p.dispatchDocNo} className="border-r" />
            <Meta label="Delivery Note Date" value={p.deliveryNoteDate && shortDate(p.deliveryNoteDate)} />
            <Meta label="Dispatched through" value={p.dispatchedThrough} className="border-r" />
            <Meta label="Destination" value={p.destination} />
          </div>
        </div>

        <table className="w-full border-collapse">
          <thead>
            <tr>
              {['Sl No.', 'No. & Kind of Pkgs.', 'Description of Goods', 'HSN/SAC', 'GST Rate', 'MRP/ Marginal', 'Quantity', 'Rate', 'per', 'Amount'].map((h) => (
                <th key={h} className={`${TH} border-t-0 first:border-l-0 last:border-r-0`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.lines.map((l, i) => (
              <tr key={`${l.productId}-${l.batchNo}-${l.amountPaise}`}>
                <td className={`${TD} border-l-0`}>{i + 1}</td>
                <td className={`${TD} text-center`}>{l.packages}</td>
                <td className={TD}>
                  <p className="font-bold">{l.productName}</p>
                  <p className="pl-4"><i>Batch</i> : {l.batchNo}</p>
                  {l.mfgMonth ? <p className="pl-4"><i>Mfg Dt.</i> : {monthYear(l.mfgMonth)}</p> : null}
                  <p className="pl-4"><i>Expiry</i> : {shortDate(l.expiryDate)}</p>
                </td>
                <td className={TD}>{l.hsn}</td>
                <td className={`${TD} text-right`}>{l.gstPercent} %</td>
                <td className={`${TD} text-right`}>{l.mrpPaise === null ? '' : `${amount(l.mrpPaise)}/NOS.`}</td>
                <td className={`${TD} text-right`}>
                  <p className="font-bold">{l.quantity.toLocaleString('en-IN')} NOS.</p>
                  {/* The quantity of this batch, beside its "Batch" line. */}
                  <p>{l.quantity.toLocaleString('en-IN')} NOS.</p>
                  {l.freeQty ? <p>+ {l.freeQty.toLocaleString('en-IN')} free</p> : null}
                </td>
                <td className={`${TD} text-right`}>{amount(l.ratePaise)}</td>
                <td className={TD}>NOS.</td>
                <td className={`${TD} border-r-0 text-right font-bold`}>{amount(l.amountPaise)}</td>
              </tr>
            ))}
            <tr>
              <td className={`${TD} border-l-0`} />
              <td className={TD} />
              <td className={`${TD} pt-6 text-right font-bold italic`}>
                <p className="invisible">.</p>
                {taxRows.map(([label]) => <p key={label}>{label}</p>)}
              </td>
              {[3, 4, 5, 6, 7, 8].map((n) => <td key={n} className={`${TD} h-40`} />)}
              <td className={`${TD} border-r-0 pt-6 text-right`}>
                <p className={`border-t ${B} pt-0.5`}>{amount(t.taxablePaise)}</p>
                {taxRows.map(([label, paise]) => <p key={label} className="font-bold">{amount(paise)}</p>)}
              </td>
            </tr>
            <tr className={`border-y ${B}`}>
              <td className={`${TD} border-l-0`} />
              <td className={TD} />
              <td className={`${TD} text-right`}>Total</td>
              <td className={TD} /><td className={TD} /><td className={TD} />
              <td className={`${TD} text-right font-bold`}>{units.toLocaleString('en-IN')} NOS.</td>
              <td className={TD} /><td className={TD} />
              <td className={`${TD} border-r-0 text-right text-sm font-bold`}>₹ {amount(t.totalPaise)}</td>
            </tr>
          </tbody>
        </table>

        <div className="break-inside-avoid p-1">
          <p className="flex justify-between"><span>Amount Chargeable (in words)</span><i>E. &amp; O.E</i></p>
          <p className="text-xs font-bold">{inrWords(t.totalPaise)}</p>
        </div>

        <table className="w-full border-collapse break-inside-avoid">
          <thead>
            <tr>
              <th className={`${TH} border-l-0`}>HSN/SAC</th>
              <th className={TH}>Taxable Value</th>
              {half.map((h) => [<th key={`${h}r`} className={TH}>{h} Rate</th>, <th key={`${h}a`} className={TH}>{h} Amount</th>])}
              <th className={`${TH} border-r-0`}>Total Tax Amount</th>
            </tr>
          </thead>
          <tbody>
            {hsnSummary(p.lines).map((r) => (
              <tr key={`${r.hsn}-${r.rate}`}>
                <td className={`${TH} border-l-0`}>{r.hsn}</td>
                <td className={`${TH} text-right`}>{amount(r.taxablePaise)}</td>
                {half.map((h, i) => {
                  const part = t.interState ? r.taxPaise : i === 0 ? Math.ceil(r.taxPaise / 2) : Math.floor(r.taxPaise / 2);
                  return [<td key={`${h}r`} className={`${TH} text-right`}>{t.interState ? r.rate : r.rate / 2}%</td>, <td key={`${h}a`} className={`${TH} text-right`}>{amount(part)}</td>];
                })}
                <td className={`${TH} border-r-0 text-right`}>{amount(r.taxPaise)}</td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className={`${TH} border-l-0 text-right font-bold`}>Total</td>
              <td className={`${TH} text-right font-bold`}>{amount(t.taxablePaise)}</td>
              {half.map((h, i) => [<td key={`${h}r`} className={TH} />, <td key={`${h}a`} className={`${TH} text-right font-bold`}>{amount(t.interState ? t.gstPaise : i === 0 ? cgst : t.gstPaise - cgst)}</td>])}
              <td className={`${TH} border-r-0 text-right font-bold`}>{amount(t.gstPaise)}</td>
            </tr>
          </tbody>
        </table>

        <div className="break-inside-avoid">
          <p className="p-1">Tax Amount (in words) : <b>{inrWords(t.gstPaise)}</b></p>
          <div className="grid grid-cols-2">
            <div className="self-end p-1">
              {s.declaration ? (
                <>
                  <p className="underline">Declaration</p>
                  <p className="whitespace-pre-line">{s.declaration}</p>
                </>
              ) : null}
            </div>
            <div>
              {s.bankName || s.bankAccount ? (
                <div className="p-1">
                  <p>Company&rsquo;s Bank Details</p>
                  <p>A/c Holder&rsquo;s Name : <b>{s.name}</b></p>
                  <p>Bank Name : <b>{s.bankName}</b></p>
                  <p>A/c No. : <b>{s.bankAccount}</b></p>
                  <p>Branch &amp; IFS Code : <b>{s.bankIfsc}</b></p>
                </div>
              ) : null}
              <div className={`border-l border-t ${B} p-1 text-right`}>
                <p className="font-bold">for {s.name}</p>
                <p className="pt-8">Authorised Signatory</p>
              </div>
            </div>
          </div>
        </div>
      </div>
      <p className="mt-2 text-center">Copy printed from Edhas&rsquo;s purchase records, not the supplier&rsquo;s original.</p>
    </article>
  );
}
