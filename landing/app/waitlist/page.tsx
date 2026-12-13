export default function WaitlistPage() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '32px', background: '#f6f8f7' }}>
      <section style={{ width: '100%', maxWidth: '520px', background: '#fff', borderRadius: '28px', padding: '36px', boxShadow: '0 18px 60px rgba(0,0,0,.07)' }}>
        <img src="/zana-mark.png" alt="Zana" width="52" height="52" />
        <p style={{ marginTop: '28px', color: '#008d70', fontSize: '12px', fontWeight: 800, letterSpacing: '.16em' }}>ZANA PRE-LAUNCH</p>
        <h1 style={{ fontSize: '38px', lineHeight: 1.1, fontWeight: 900, color: '#101b19', marginTop: '10px' }}>Get ready to move with Zana.</h1>
        <p style={{ color: '#596561', lineHeight: 1.7, marginTop: '16px' }}>Create your normal Zana customer account to join the waitlist. Your account, Zana ID and contact details will stay with you when we launch.</p>
        <a href="https://app.zanaride.rw/signup" style={{ display: 'block', marginTop: '26px', borderRadius: '14px', background: '#00a082', color: '#fff', padding: '15px 18px', textAlign: 'center', fontWeight: 800 }}>Create your Zana account ↗</a>
        <p style={{ marginTop: '16px', fontSize: '12px', color: '#77827e' }}>Already registered? <a href="https://app.zanaride.rw/login" style={{ color: '#008d70', fontWeight: 700 }}>Log in</a>.</p>
      </section>
    </main>
  );
}
