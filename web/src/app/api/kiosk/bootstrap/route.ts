import { handleKioskRequest } from '@/lib/kioskHttp';
import { getBootstrapData } from '@/lib/kioskService';

export async function GET(request: Request) {
  return handleKioskRequest(request, ({ repo, computer }) =>
    getBootstrapData(repo, computer)
  );
}
