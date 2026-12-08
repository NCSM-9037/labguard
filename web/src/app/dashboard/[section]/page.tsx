import { AdminShell } from '@/components/AdminShell';

export default async function UpcomingFeaturePage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  const heading = section.replaceAll('-', ' ').toUpperCase();

  return (
    <AdminShell title={heading} subtitleTag="UPCOMING SDLC FEATURE MODULE">
      <div className="neo-box" style={{ padding: 28 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>{heading}</h2>
        <p className="font-mono-label" style={{ marginTop: 8, fontSize: 13, color: '#475569' }}>
          This section is wired into the Neo-Brutalist Admin Shell and will be built in its upcoming SDLC feature stage.
        </p>
      </div>
    </AdminShell>
  );
}
