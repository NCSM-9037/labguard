import { handleAdminRequest } from '@/lib/adminHttp';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export async function GET() {
  return handleAdminRequest(async () => {
    const db = getSupabaseAdmin();
    const [pcsRes, sessionsRes, pendingRes, batchesRes, studentsRes, aiPendingRes] = await Promise.all([
      db.from('computers').select('id, status'),
      db.from('sessions').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      db.from('permission_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      db.from('batches').select('id', { count: 'exact', head: true }).eq('is_active', true),
      db.from('students').select('id', { count: 'exact', head: true }),
      db
        .from('audit_logs')
        .select('id', { count: 'exact', head: true })
        .eq('action', 'ai_suspension_recommendation')
        .eq('details->>status', 'pending'),
    ]);

    const pcs = pcsRes.data ?? [];
    const onlinePcs = pcs.filter((p) => p.status === 'online').length;
    const lockedPcs = pcs.filter((p) => p.status === 'locked').length;

    return {
      total_pcs: pcs.length,
      online_pcs: onlinePcs,
      locked_pcs: lockedPcs,
      active_students: sessionsRes.count ?? 0,
      pending_permissions: pendingRes.count ?? 0,
      pending_ai_recommendations: aiPendingRes.count ?? 0,
      total_batches: batchesRes.count ?? 0,
      total_students: studentsRes.count ?? 0,
    };
  });
}
