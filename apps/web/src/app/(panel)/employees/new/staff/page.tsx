import { redirect } from 'next/navigation';

/** The old one-page form's address: office staff are now added through the same steps as field employees. */
export default function NewStaffPage() {
  redirect('/employees/new?kind=office');
}
