import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <main
      style={{
        minHeight: '100vh',
        background: '#F8FAFC',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
      }}
    >
      <div className="neo-box" style={{ maxWidth: 420, padding: 28, textAlign: 'center' }}>
        <h1 style={{ margin: 0, fontSize: 32, fontWeight: 900 }}>404</h1>
        <p className="font-mono-label" style={{ marginTop: 8, fontSize: 13, color: '#475569' }}>
          PAGE NOT FOUND IN LABGUARD CONSOLE
        </p>
        <Link
          href="/dashboard"
          className="neo-btn"
          style={{
            marginTop: 16,
            background: '#FDE047',
            color: '#111827',
            padding: '10px 16px',
            fontSize: 12,
            textDecoration: 'none',
          }}
        >
          RETURN TO DASHBOARD
        </Link>
      </div>
    </main>
  );
}
