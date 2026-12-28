# Zana Partner API: signed delivery webhooks

Zana calls your server when one of your deliveries changes state. You do not need to poll.

## Setup (server to server, with your existing `x-zana-api-key`)
- `PUT  /api/v1/food-partners/webhook` body `{"url":"https://your.host/path"}` sets the target and returns `signingSecret` (shown once; calling it again issues a new secret).
- `POST /api/v1/food-partners/webhook/test` sends a `webhook.test` event now.
- `GET  /api/v1/food-partners/webhook/events` shows the last 50 events and their delivery status.
- `DELETE /api/v1/food-partners/webhook` turns webhooks off.

The URL must be public HTTPS on port 443 (no IP literals for private ranges, no credentials, redirects are not followed).

## Events
`delivery.created`, `delivery.assigned` (courier accepted), `delivery.picked_up`, `delivery.delivered`, `delivery.cancelled`, `webhook.test`.

Body:
```json
{ "id": "evt-uuid", "type": "delivery.assigned", "createdAt": "ISO", "data": { "id": "...", "partnerOrderRef": "...", "trackingCode": "...", "status": "COURIER_ASSIGNED", "fee": 1000, "currency": "RWF", "driver": { "name": "...", "phone": "..." } } }
```
Headers: `x-zana-event`, `x-zana-event-id`, `x-zana-signature: t=<unix>,v1=<hex>`.

## Verify the signature
`v1 = HMAC_SHA256(signingSecret, t + "." + rawBody)` as lowercase hex. Compute it over the raw request body, compare in constant time, and reject if `t` is more than 5 minutes old.

## Delivery and retries
Answer with any 2xx within 8 seconds. Otherwise Zana retries up to 8 times (10s, 30s, 2m, 10m, 30m, 1h, 2h, 6h). Events can arrive more than once, so de-duplicate on the event `id`. Order is not guaranteed; use `data.status` and timestamps.
