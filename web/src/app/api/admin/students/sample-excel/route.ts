import { NextResponse } from 'next/server';
import { requireAdminOr401 } from '@/lib/adminAuth';
import { buildSampleStudentsExcelBuffer } from '@/lib/studentManagementService';

export async function GET() {
  const unauthorized = await requireAdminOr401();
  if (unauthorized) return unauthorized;

  const buffer = await buildSampleStudentsExcelBuffer();
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="LabGuard_Students_Template.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
}
