import { redirect } from 'next/navigation';
import { isAdminAuthenticated } from '@/lib/adminAuth';

export default async function HomePage() {
  const authed = await isAdminAuthenticated();
  redirect(authed ? '/dashboard' : '/login');
}
