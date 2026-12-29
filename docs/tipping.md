# Tipping

Customers can thank a driver with an optional tip after a completed ride or delivery.

**Money rules**
- The driver receives 100%: no commission and no wallet processing fee. Tips are passed through, not Zana revenue.
- Paid from the customer's wallet, or by mobile money through Eversend (customer is debited exactly the tip, same as top-ups).
- One tip per job, only by the customer on that job, within 24 hours of completion. RWF 200 to 20,000 per tip, RWF 50,000 per customer per day.
- Flagged for admin review: tip larger than the fare, or 3rd tip between the same customer and driver in a week.

**During the ride.** While a ride (or a picked-up delivery) is in progress the rider can choose a tip on the tracking screen (5/10/15% of the fare, rounded to RWF 100 and never below the minimum, or a custom amount). It is stored as a `PLANNED` tip, nothing is charged, and it is paid from the wallet the moment the job completes (checked when the rider opens the rating screen, and by the once-a-minute sweep). If the wallet no longer covers it, nothing is charged and the rider is asked again after the ride. The rider can change or remove it until then. `DELETE /tips/plan?tripId=` removes it.

**Feature flag.** Off unless the API has `TIPS_ENABLED=true`. When off, `/tips/job` reports `enabled:false`, the apps show nothing and `POST /tips` is refused.

**API**
- `GET /tips/job?tripId=|deliveryId=` (customer): can this job be tipped, has it been
- `POST /tips` (customer): `{ tripId|deliveryId, amount, method: WALLET|MOBILE_MONEY, anonymous?, phone?, otp? }`
- `GET /tips/:id/status` (customer): poll a mobile-money tip
- `GET /tips/mine` (driver): totals and recent tips
- `GET /admin/tips?days=&flagged=1` (admin)

**Data.** One additive table, `Tip`. Ledger rows in `WalletTransaction` use reference `Tip`. Mobile-money tips are also settled by a once-a-minute sweep so a closed app never leaves money in limbo.

Not in v1: tips on partner-API deliveries (their customers are not Zana users), merchant staff tips.
