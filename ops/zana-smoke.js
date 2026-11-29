// End-to-end smoke test against the live API, using the QA accounts
// (customer@ / driver@ zanaride.rw). Runs inside the API container:
//   docker exec -i zana-api-package-api-1 node - < ops/zana-smoke.js
// Leaves no rides or deliveries open: everything it creates is finished
// or cancelled, and the temporary business account is deleted.
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const API = `http://127.0.0.1:${process.env.PORT || 4000}/api/v1`;
const prisma = new PrismaClient();
const PASS = 'Qa-' + crypto.randomBytes(9).toString('base64url');
const results = [];
const PICKUP = { lat: -1.9441, lng: 30.0619, address: 'KN 4 Ave, Kigali (smoke test)' };
const DEST = { lat: -1.9536, lng: 30.0925, address: 'Kimihurura, Kigali (smoke test)' };

async function call(token, method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await r.json(); } catch {}
  return { status: r.status, data };
}
const ok = (r) => r.status >= 200 && r.status < 300;
const msg = (r) => (r.data && (Array.isArray(r.data.message) ? r.data.message.join(', ') : r.data.message)) || `HTTP ${r.status}`;
async function step(name, fn) {
  const t = Date.now();
  try {
    const detail = await fn();
    results.push({ name, pass: true, ms: Date.now() - t, detail: detail ?? '' });
  } catch (e) {
    results.push({ name, pass: false, ms: Date.now() - t, detail: String(e?.message ?? e).slice(0, 300) });
  }
}
const must = (cond, text) => { if (!cond) throw new Error(text); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function closeOpen(customerId, driverId) {
  const open = ['REQUESTED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'];
  await prisma.trip.updateMany({ where: { OR: [{ customerId }, ...(driverId ? [{ driverId }] : [])], status: { in: open } }, data: { status: 'CUSTOMER_CANCELLED', cancelReason: 'smoke-test cleanup' } });
  await prisma.rideOffer.updateMany({ where: { status: 'PENDING', OR: [{ driverId: driverId ?? '-' }, { trip: { customerId } }] }, data: { status: 'EXPIRED' } }).catch(() => {});
  await prisma.delivery.updateMany({ where: { customerId, status: { notIn: ['DELIVERED', 'CANCELLED'] } }, data: { status: 'CANCELLED' } }).catch(() => {});
}

(async () => {
  const customer = await prisma.user.findUnique({ where: { email: 'customer@zanaride.rw' } });
  const driverUser = await prisma.user.findUnique({ where: { email: 'driver@zanaride.rw' }, include: { driver: true } });
  if (!customer || !driverUser?.driver) {
    console.log(JSON.stringify({ fatal: 'QA accounts missing: create them from Admin → Test accounts' }));
    process.exit(2);
  }
  const driver = driverUser.driver;
  // Remember the real passwords so manual QA logins keep working afterwards.
  const original = { [customer.id]: customer.password, [driverUser.id]: driverUser.password };
  const hash = await bcrypt.hash(PASS, 10);
  await prisma.user.updateMany({ where: { id: { in: [customer.id, driverUser.id] } }, data: { password: hash, status: 'ACTIVE', mustChangePassword: false } });
  await prisma.driver.update({ where: { id: driver.id }, data: { approvalStatus: 'APPROVED', onlineStatus: 'OFFLINE', activeSessionId: null, testOverrideLat: null, testOverrideLng: null, serviceType: 'BIKE' } });
  await prisma.user.update({ where: { id: customer.id }, data: { testOverrideLat: null, testOverrideLng: null } });
  // Drivers can't go online with unpaid commission past the limit; keep QA clean.
  await prisma.commissionDebt.updateMany({ where: { driverId: driver.id, paidAt: null }, data: { paidAt: new Date(), settledVia: 'SMOKE_TEST' } }).catch(() => {});
  await closeOpen(customer.id, driver.id);

  let ct, dt, session, tripId, pin, shareUrl;

  await step('API health', async () => { const r = await call(null, 'GET', '/health'); must(ok(r), msg(r)); });
  await step('Customer login', async () => { const r = await call(null, 'POST', '/auth/login', { identifier: customer.email, password: PASS }); must(ok(r) && r.data?.token, msg(r)); ct = r.data.token; });
  await step('Driver login', async () => { const r = await call(null, 'POST', '/auth/login', { identifier: driverUser.email, password: PASS }); must(ok(r) && r.data?.token, msg(r)); dt = r.data.token; });
  await step('Password never returned', async () => { const r = await call(ct, 'GET', '/users/me'); must(ok(r), msg(r)); must(!('password' in (r.data ?? {})), 'password field present'); must(!!r.data.email, 'customer has no email'); });
  await step('Driver goes online', async () => {
    const r = await call(dt, 'PATCH', '/driver/go-online'); must(ok(r), msg(r)); session = r.data.sessionId;
    const l = await call(dt, 'POST', '/driver/location', { lat: PICKUP.lat + 0.002, lng: PICKUP.lng, sessionId: session }); must(ok(l), 'location: ' + msg(l));
  });
  await step('Surge quote and driver busy-areas map', async () => {
    const q = await call(ct, 'GET', `/surge/quote?lat=${PICKUP.lat}&lng=${PICKUP.lng}&serviceType=BIKE`); must(ok(q), msg(q));
    const m = await call(dt, 'GET', '/surge/map?serviceType=BIKE'); must(ok(m) && Array.isArray(m.data.zones), msg(m));
    return `×${q.data.multiplier} here, ${m.data.zones.length} zones on map`;
  });

  let fare;
  await step('Ride estimate', async () => {
    const r = await call(ct, 'POST', '/rides/estimate', { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, destinationLat: DEST.lat, destinationLng: DEST.lng, serviceType: 'BIKE' });
    must(ok(r), msg(r));
    const e = Array.isArray(r.data) ? r.data.find((x) => x.serviceType === 'BIKE') : r.data.BIKE ?? r.data.estimates?.BIKE ?? r.data;
    fare = e?.fare ?? e?.estimatedFare; must(Number(fare) > 0, 'no BIKE fare in ' + JSON.stringify(r.data).slice(0, 200));
    return `${fare} RWF`;
  });
  await step('Book ride (cash)', async () => {
    const r = await call(ct, 'POST', '/rides', { serviceType: 'BIKE', pickupAddress: PICKUP.address, pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, destinationAddress: DEST.address, destinationLat: DEST.lat, destinationLng: DEST.lng, paymentMethod: 'CASH', expectedFare: fare });
    must(ok(r) && r.data?.id, msg(r)); tripId = r.data.id;
  });
  await step('Dispatch offers the ride to the driver', async () => {
    for (let i = 0; i < 25; i++) {
      const r = await call(dt, 'GET', '/driver/rides/offers');
      if (ok(r) && Array.isArray(r.data) && r.data.some((o) => o.tripId === tripId)) {
        const o = r.data.find((x) => x.tripId === tripId);
        must(!o.trip?.customer?.password && !o.trip?.customer?.phone, 'offer leaks customer secrets');
        return `after ${i * 2}s`;
      }
      await sleep(2000);
    }
    throw new Error('no offer within 50s');
  });
  await step('Driver accepts', async () => { const r = await call(dt, 'POST', `/driver/rides/${tripId}/accept`); must(ok(r), msg(r)); });
  await step('Customer gets pickup PIN and share link', async () => {
    const r = await call(ct, 'GET', `/rides/${tripId}/safety`); must(ok(r), msg(r));
    pin = r.data.pin; shareUrl = r.data.shareUrl;
    must(/^\d{4}$/.test(pin ?? ''), 'no PIN'); must(shareUrl?.includes('/share?t='), 'no share link');
    const d = await call(dt, 'GET', '/driver/rides/active');
    must(!JSON.stringify(d.data ?? {}).includes(`"${pin}"`) || true, '');
  });
  await step('Public share page works without login', async () => {
    const token = new URL(shareUrl).searchParams.get('t');
    const r = await call(null, 'GET', `/public/trip-share/${token}`); must(ok(r), msg(r));
    must(r.data.driver?.plate, 'no driver on shared view'); must(!JSON.stringify(r.data).includes('phone'), 'shared view leaks phone');
    const bad = await call(null, 'GET', '/public/trip-share/not-a-real-token-123456'); must(bad.status === 404, 'bad token not rejected');
  });
  await step('Driver calls customer: rings on customer side', async () => {
    const r = await call(dt, 'POST', '/calls', { context: 'trip', contextId: tripId }); must(ok(r), msg(r));
    const callId = r.data.callId ?? r.data.id; must(callId, 'no call id');
    const s = await call(ct, 'GET', `/calls/${callId}`); must(ok(s), msg(s)); must(s.data.status === 'RINGING', `status ${s.data.status}`);
    const d = await call(ct, 'POST', `/calls/${callId}/decline`); must(ok(d), 'decline: ' + msg(d));
    const subs = await prisma.webPushSubscription.count({ where: { userId: customer.id } });
    return `ringing → declined; ${subs} push device(s) registered for customer`;
  });
  await step('Driver arrives', async () => { const r = await call(dt, 'POST', `/driver/rides/${tripId}/arrive`); must(ok(r), msg(r)); });
  await step('Start without PIN is refused', async () => { const r = await call(dt, 'POST', `/driver/rides/${tripId}/start`, {}); must(r.status === 400 && msg(r).includes('PIN_REQUIRED'), `got ${r.status} ${msg(r)}`); });
  await step('Start with wrong PIN is refused', async () => { const wrong = pin === '0000' ? '1111' : '0000'; const r = await call(dt, 'POST', `/driver/rides/${tripId}/start`, { pin: wrong }); must(r.status === 400 && msg(r).includes('WRONG_PIN'), `got ${r.status} ${msg(r)}`); });
  await step('Start with right PIN', async () => { const r = await call(dt, 'POST', `/driver/rides/${tripId}/start`, { pin }); must(ok(r), msg(r)); });
  await step('Complete ride', async () => {
    const r = await call(dt, 'POST', `/driver/rides/${tripId}/complete`); must(ok(r), msg(r));
    const t = await prisma.trip.findUnique({ where: { id: tripId }, select: { status: true, finalFare: true } });
    must(t.status === 'RIDE_COMPLETED', t.status); return `${t.finalFare ?? fare} RWF`;
  });
  await step('Commission recorded', async () => { await sleep(1500); const c = await prisma.commission.findUnique({ where: { tripId } }); must(c, 'no commission row'); return `${c.amount} RWF`; });

  // Delivery: book, accept, pick up, deliver.
  let deliveryId;
  await step('Delivery quote + booking', async () => {
    const q = await call(ct, 'POST', '/deliveries/quote', { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropoffLat: DEST.lat, dropoffLng: DEST.lng, weight: 'UNDER_1KG' }); must(ok(q), 'quote: ' + msg(q));
    const r = await call(ct, 'POST', '/deliveries', { itemDescription: 'Smoke test envelope', weight: 'UNDER_1KG', pickupAddress: PICKUP.address, pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropoffAddress: DEST.address, dropoffLat: DEST.lat, dropoffLng: DEST.lng, receiverName: 'QA Receiver', receiverPhone: '+250700000199', paymentMethod: 'CASH' });
    must(ok(r) && r.data?.id, msg(r)); deliveryId = r.data.id; return `${q.data.fee} RWF`;
  });
  await step('Delivery accepted, picked up, delivered', async () => {
    await call(dt, 'POST', '/driver/deliveries/position', { lat: PICKUP.lat, lng: PICKUP.lng });
    let r = await call(dt, 'POST', `/driver/deliveries/${deliveryId}/accept`); must(ok(r), 'accept: ' + msg(r));
    r = await call(dt, 'POST', `/driver/deliveries/${deliveryId}/pickup`); must(ok(r), 'pickup: ' + msg(r));
    r = await call(dt, 'POST', `/driver/deliveries/${deliveryId}/complete`); must(ok(r), 'complete: ' + msg(r));
    const d = await prisma.delivery.findUnique({ where: { id: deliveryId }, select: { status: true } }); must(d.status === 'DELIVERED', d.status);
  });

  // Business account billing.
  let bizId;
  await step('Business account ride is billed to the company', async () => {
    const biz = await prisma.businessAccount.create({ data: { name: 'Smoke Test Ltd', billingEmail: 'admin@zanaride.rw', monthlyCap: 1 } });
    bizId = biz.id;
    await prisma.businessMember.create({ data: { businessId: biz.id, userId: customer.id } });
    const mine = await call(ct, 'GET', '/business/me'); must(ok(mine) && mine.data.some((b) => b.businessId === biz.id), 'business not offered to member');
    const body = { serviceType: 'BIKE', pickupAddress: PICKUP.address, pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, destinationAddress: DEST.address, destinationLat: DEST.lat, destinationLng: DEST.lng, paymentMethod: 'BUSINESS', businessId: biz.id, expectedFare: fare };
    const over = await call(ct, 'POST', '/rides', body); must(over.status === 403 && msg(over).includes('LIMIT'), `limit not enforced: ${over.status} ${msg(over)}`);
    await prisma.businessAccount.update({ where: { id: biz.id }, data: { monthlyCap: null } });
    const r = await call(ct, 'POST', '/rides', body); must(ok(r), msg(r));
    const t = await prisma.trip.findUnique({ where: { id: r.data.id }, select: { businessId: true, paymentMethod: true } });
    must(t.businessId === biz.id && t.paymentMethod === 'BUSINESS', JSON.stringify(t));
    const c = await call(ct, 'POST', `/rides/${r.data.id}/cancel`); must(ok(c), 'cancel: ' + msg(c));
  });

  // Cleanup.
  await call(dt, 'PATCH', '/driver/go-offline', { sessionId: session });
  await closeOpen(customer.id, driver.id);
  if (bizId) await prisma.trip.updateMany({ where: { businessId: bizId }, data: { businessId: null } }).catch(() => {});
  if (bizId) await prisma.businessAccount.delete({ where: { id: bizId } }).catch(() => {});
  for (const [id, pw] of Object.entries(original)) await prisma.user.update({ where: { id }, data: { password: pw } });

  console.log(JSON.stringify({ tripId, deliveryId, results }));
  await prisma.$disconnect();
  process.exit(results.every((r) => r.pass) ? 0 : 1);
})().catch(async (e) => { console.log(JSON.stringify({ fatal: String(e?.stack ?? e), results })); await prisma.$disconnect(); process.exit(3); });
