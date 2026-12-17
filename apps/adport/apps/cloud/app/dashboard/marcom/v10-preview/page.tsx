import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/** V10.0 has been approved at Gate B and promoted into production /dashboard/marcom/optimization. */
export default function MarcomV10PreviewRedirectPage() {
  redirect('/dashboard/marcom/optimization');
}
