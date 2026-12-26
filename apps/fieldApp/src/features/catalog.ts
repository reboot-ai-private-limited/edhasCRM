import type { Href } from 'expo-router';
import type { SymbolViewProps } from 'expo-symbols';

import type { Accent } from '@/constants/theme';

/**
 * Every Home tile (PRD §6.2) in one list, so Home, the gate and the placeholder screen agree.
 *
 * `gate`:
 *   'plan'     — needs today's Tour Plan approved AND the account unblocked (HLD 10 §1): the
 *                calls, followups and expenses.
 *   'unblocked'— needs only the account unblocked (HLD 10 §2): submitting plans and the day.
 *   'none'     — always available, including while blocked (leave, reports, reference).
 * `stage` is the build stage in docs/mobile-app-plan.md that replaces the placeholder.
 */
export type FeatureKey =
  | 'daily-plan' | 'monthly-plan' | 'dr-call' | 'dr-followup' | 'chemist-call' | 'chemist-followup'
  | 'doctors' | 'chemists' | 'missed-calls' | 'expenses' | 'leave' | 'summary'
  | 'orders' | 'visuals' | 'targets' | 'secondary-sales' | 'doctor-sales' | 'gifts' | 'sample-requests' | 'services' | 'products' | 'distributors'
  | 'inbox' | 'my-requests' | 'holidays' | 'financial-year' | 'incentives';

export type Gate = 'plan' | 'unblocked' | 'none';
/** Home's categories. PRD §6.2 also lists Resources (the document library); that is the Docs tab, so Home has no tab for it. */
export type Section = 'DCR' | 'Marketing' | 'Utility';

export type Feature = {
  key: FeatureKey;
  title: string;
  section: Section;
  gate: Gate;
  stage: number;
  icon: SymbolViewProps['name'];
  /** Short line under the title on the Home tile. */
  subtitle: string;
  /** Tile colour on Home. */
  accent: Accent;
  /** Shown as a wide, gradient call-to-action tile instead of a regular one. */
  cta?: boolean;
  /** The real screen, once built; until then the tile opens the placeholder. */
  route?: Href;
  /** One line shown on the placeholder screen. */
  about: string;
};

const icon = (ios: string, android: string): SymbolViewProps['name'] =>
  ({ ios, android, web: android }) as SymbolViewProps['name'];

/**
 * Tiles that only exist to enter something: while a past financial year is selected they are locked (decision-log 2026-11-19). The mixed screens (Doctors, Chemists,
 * Expenses, Leave, Orders, Secondary Sales, Gifts, Services, Visuals) stay open to look at history; anything they would save is refused.
 */
export const ENTRY_ONLY_FEATURES: readonly FeatureKey[] = ['daily-plan', 'monthly-plan', 'dr-call', 'dr-followup', 'chemist-call', 'chemist-followup', 'summary'];

export const FEATURES: Feature[] = [
  { key: 'daily-plan', title: 'Daily Plan', subtitle: 'Plan today’s visits', accent: 'blue', section: 'DCR', gate: 'unblocked', stage: 3, route: '/daily-plan', icon: icon('calendar', 'today'), about: 'Pick the day’s working type, who you work with and your routes, then submit for approval.' },
  { key: 'monthly-plan', title: 'Tour Plan', subtitle: 'Plan your month, day by day', accent: 'indigo', section: 'DCR', gate: 'unblocked', stage: 3, route: '/monthly-plan', icon: icon('calendar.badge.clock', 'calendar_month'), about: 'Plan next month day by day before the cutoff.' },
  { key: 'dr-call', title: 'Dr Call', subtitle: 'Log a doctor visit', accent: 'teal', section: 'DCR', gate: 'plan', stage: 4, route: '/dr-call', icon: icon('stethoscope', 'medical_services'), about: 'Log a visit to a doctor, with samples given. Your location is checked against the doctor’s.' },
  { key: 'dr-followup', title: 'Dr Followup', subtitle: 'Pending doctor followups', accent: 'sky', section: 'DCR', gate: 'plan', stage: 4, route: '/dr-followup', icon: icon('text.bubble', 'chat'), about: 'Add a follow-up note on a doctor.' },
  // Moved from Marketing to DCR (2026-10-14): the e-detailing visuals are what the MR shows a doctor during a call. Not day-gated: they can be browsed any time.
  { key: 'visuals', title: 'Visuals', subtitle: 'E-detailing for doctors', accent: 'purple', section: 'DCR', gate: 'none', stage: 6, route: '/visuals', icon: icon('photo.on.rectangle', 'slideshow'), about: 'Show e-detailing visuals to doctors.' },
  { key: 'chemist-call', title: 'Chemist Call', subtitle: 'Log a chemist visit', accent: 'green', section: 'DCR', gate: 'plan', stage: 4, route: '/chemist-call', icon: icon('cross.case', 'local_pharmacy'), about: 'Log a visit to a chemist. Your location is checked against the chemist’s.' },
  { key: 'chemist-followup', title: 'Chemist Followup', subtitle: 'Pending chemist followups', accent: 'lime', section: 'DCR', gate: 'plan', stage: 4, route: '/chemist-followup', icon: icon('text.bubble.fill', 'forum'), about: 'Add a follow-up note on a chemist.' },
  { key: 'doctors', title: 'Doctors', subtitle: 'Your doctors, and add a new one', accent: 'purple', section: 'DCR', gate: 'none', stage: 4, route: '/doctors', icon: icon('person.2', 'groups'), about: 'Every doctor assigned to you, and the ones you added that wait for approval. Add a new doctor from here.' },
  { key: 'chemists', title: 'Chemists', subtitle: 'Add a chemist, see your added ones', accent: 'green', section: 'DCR', gate: 'none', stage: 4, route: '/chemists', icon: icon('cross.case', 'local_pharmacy'), about: 'Add a chemist with your location; your manager or Admin approves it. See the ones you added and where each stands.' },
  { key: 'missed-calls', title: 'Missed Calls', subtitle: 'Planned but not visited', accent: 'red', section: 'DCR', gate: 'none', stage: 4, route: '/missed-calls', icon: icon('phone.arrow.down.left', 'phone_missed'), about: 'Your doctors’ monthly visit targets against the calls you made.' },
  { key: 'expenses', title: 'Expenses', subtitle: 'Add daily allowance & bills', accent: 'amber', section: 'Utility', gate: 'none', stage: 4, route: '/expenses', icon: icon('indianrupeesign.circle', 'payments'), about: 'Your month of TA, DA and other costs. Send it after the month ends; your manager approves it.' },
  { key: 'leave', title: 'Leave', subtitle: 'Apply or view leave', accent: 'pink', section: 'Utility', gate: 'none', stage: 4, route: '/leave', icon: icon('beach.umbrella', 'beach_access'), about: 'See your balances and request leave. Still available while your account is blocked.' },
  { key: 'summary', title: 'Summary & Submit', subtitle: 'Review today’s DCR and submit to your manager', accent: 'orange', cta: true, section: 'DCR', gate: 'unblocked', stage: 4, route: '/summary', icon: icon('checkmark.seal', 'task_alt'), about: 'Review the whole day and send it with Final Submission. Needs a connection.' },

  { key: 'orders', title: 'Orders', subtitle: 'Chemist and distributor orders', accent: 'orange', section: 'Marketing', gate: 'none', stage: 6, route: '/orders', icon: icon('cart', 'shopping_cart'), about: 'Take chemist and distributor orders by product.' },
  { key: 'targets', title: 'Targets', subtitle: 'Your monthly targets', accent: 'red', section: 'Marketing', gate: 'none', stage: 6, route: '/targets', icon: icon('target', 'track_changes'), about: 'Your monthly targets, and your team’s if you manage one.' },
  { key: 'secondary-sales', title: 'Secondary Sales', subtitle: 'Units by distributor & product', accent: 'green', section: 'Marketing', gate: 'none', stage: 6, route: '/secondary-sales', icon: icon('chart.line.uptrend.xyaxis', 'trending_up'), about: 'Enter opening, primary and secondary units for each distributor and product, attach a proof file and submit the month to your manager. Managers see their team’s approved figures.' },
  { key: 'doctor-sales', title: 'Doctor Sales', subtitle: 'Units by doctor & product', accent: 'teal', section: 'Marketing', gate: 'none', stage: 6, route: '/doctor-sales', icon: icon('stethoscope', 'medical_services'), about: 'Add each doctor with the units sold per product, attach a proof file and submit the month to your manager. Managers submit their team’s approved total.' },
  { key: 'gifts', title: 'Gifts', subtitle: 'Gifts for your doctors', accent: 'pink', section: 'Marketing', gate: 'none', stage: 6, route: '/gifts', icon: icon('gift', 'redeem'), about: 'Gifts Admin allocated to your doctors — mark each done once given.' },
  { key: 'sample-requests', title: 'Sample & LBL', subtitle: 'Request samples and LBL', accent: 'teal', section: 'Marketing', gate: 'none', stage: 6, route: '/sample-requests', icon: icon('pills', 'medication'), about: 'Ask for samples or LBL, see what was credited and what you gave your doctors.' },
  { key: 'services', title: 'Services', subtitle: 'Request a doctor service', accent: 'indigo', section: 'Marketing', gate: 'none', stage: 6, route: '/services', icon: icon('briefcase', 'work'), about: 'Request a service for a doctor; it goes through approval.' },
  { key: 'distributors', title: 'Distributors', subtitle: 'Your distributors', accent: 'lime', section: 'Marketing', gate: 'none', stage: 6, route: '/distributors', icon: icon('shippingbox', 'local_shipping'), about: 'The distributors handed to you, with contact, GST and the routes they serve. Search by name, place or contact. Managers also open their team’s distributors from here.' },
  { key: 'products', title: 'Products', subtitle: 'MRP, PTR and PTS prices', accent: 'teal', section: 'Marketing', gate: 'none', stage: 6, route: '/products', icon: icon('pills', 'medication'), about: 'The product list with each product’s MRP, PTR and PTS.' },

  { key: 'incentives', title: 'Incentives', subtitle: 'Your sales incentives', accent: 'green', section: 'Utility', gate: 'none', stage: 7, route: '/incentives', icon: icon('rosette', 'workspace_premium'), about: 'The incentives approved for you and when each was paid.' },
  { key: 'inbox', title: 'Inbox', subtitle: 'Messages for you', accent: 'blue', section: 'Utility', gate: 'none', stage: 7, route: '/inbox', icon: icon('tray', 'inbox'), about: 'Messages your company sent you.' },
  { key: 'my-requests', title: 'My Requests', subtitle: 'Sent for approval', accent: 'teal', section: 'Utility', gate: 'none', stage: 7, route: '/my-requests', icon: icon('checklist', 'assignment_turned_in'), about: 'Everything you sent for approval, where it stands and why it was rejected.' },
  { key: 'holidays', title: 'Holiday List', subtitle: 'National, zone and HQ', accent: 'sky', section: 'Utility', gate: 'none', stage: 7, route: '/holidays', icon: icon('calendar.circle', 'event'), about: 'National, zone and HQ holidays.' },
  { key: 'financial-year', title: 'Financial Year', subtitle: 'Look back, read-only', accent: 'indigo', section: 'Utility', gate: 'none', stage: 7, route: '/financial-year', icon: icon('clock.arrow.circlepath', 'history'), about: 'Look back at a previous financial year (read-only).' },
];

export const SECTIONS: Section[] = ['DCR', 'Marketing', 'Utility'];

export const featureByKey = (key: string | undefined) => FEATURES.find((f) => f.key === key);
