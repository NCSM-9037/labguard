import { describe, expect, it } from 'vitest';
import {
  buildZeroCostAuditReport,
  type CostAuditRepository,
} from '../src/lib/costAuditService';

class FakeCostAuditRepo implements CostAuditRepository {
  async closeStaleScreenSessions() {
    return 1;
  }

  async getTableCounts() {
    return {
      computers: 8,
      students: 120,
      sessions: 450,
      session_app_usage: 900,
      session_website_usage: 620,
      audit_logs: 500,
      backup_logs: 4,
      screen_view_sessions: 3,
    };
  }

  async countPrunableSessions() {
    return 15;
  }
}

describe('costAuditService', () => {
  it('verifies zero monthly cost, zero cloud storage, and aggregates database row footprint', async () => {
    const report = await buildZeroCostAuditReport(new FakeCostAuditRepo());
    expect(report.monthly_cost_inr).toBe(0);
    expect(report.cloud_storage_bytes).toBe(0);
    expect(report.stale_streams_cleaned).toBe(1);
    expect(report.prunable_sessions_count).toBe(15);
    expect(report.total_rows).toBe(2605);
    expect(report.stack.every((s) => s.cost === '₹0/mo')).toBe(true);
  });
});
