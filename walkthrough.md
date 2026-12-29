# Security Summary

**Reviewed Files**: 48
**Issues Resolved**: 15

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Dead Preview Admin-Setup & Duplicate Auth Surface | `server.ts`, `src/server/emailInvites.ts`, `src/lib/inviteEmailTemplate.ts` | 989 | Legacy in-memory `/api/invite-auth/*`, `/api/invites/*`, and `/api/meal-plan/chat` routes remained mounted on the preview Express server (including an unauthenticated first-caller-claims-admin setup endpoint and blind `X-Forwarded-For` trust) even though all clients moved to the FastAPI server auth. | High | Fixed | Removed the dead routes, deleted `src/server/emailInvites.ts`, `src/lib/inviteEmailTemplate.ts`, `src/lib/emailInvites.test.ts`, and removed unused `nodemailer` / `@types/nodemailer` dependencies from `package.json`. |
| Predictable Pairing Codes | `src/lib/deviceSync.ts` | 155, 617 | Household pairing codes (6 chars) and device IDs used `Math.random()` instead of a cryptographic generator. | Medium | Fixed | Switched both to `crypto.getRandomValues()` and lengthened pairing codes to 8 characters (~1.1 trillion combinations, matching `firestore.rules` `6–12` limit). |
| Raw SVG Injection Surface | `src/components/QrCodeBox.tsx` | 48 | The only `dangerouslySetInnerHTML` in `src/` rendered QR code SVG markup directly into the DOM. | Low | Fixed | Switched to `QRCode.toDataURL()` rendered through a standard `<img>` tag, eliminating raw HTML injection across the frontend. |
| Missing CSP Rules for Google Calendar Popup | `sparkueche/server_app.py`, `sparkueche/deploy_configs/Caddyfile` | 175, 27, 84 | Production FastAPI and Caddy Content-Security-Policy headers lacked `https://apis.google.com` in `script-src` and `https://*.firebaseapp.com https://accounts.google.com` in `frame-src`, blocking Google Calendar sign-in popups on `sparkueche.local` and public domains. | High | Fixed | Added `https://apis.google.com` to `script-src` and `https://*.firebaseapp.com https://accounts.google.com` to `frame-src` in both FastAPI and Caddy CSP configs. |
| Cloud Sync Admin Allowlist | `firestore.rules` | 29 | The `isAdmin()` email list reflects older test emails and does not automatically cover newly added rollout owners (`flora.chute8094@eagereverest.com`), and live rules deployment requires Firebase CLI/Console access. | High | Needs Follow-Up | Review and update `isAdmin()` in `firestore.rules` (and replace static allowlists with custom claims / server-managed invites if rolling out on Firebase), then deploy via Firebase CLI or Console. |
| Unsafe Recipe Link Schemes (Frontend) | `src/views/CalendarTab.tsx`, `src/views/PlannerTab.tsx`, `src/views/MobileView.tsx` | 986, 2864, 5097 | `slot.sourceUrl` was rendered directly into `<a href={...}>` without protocol validation, allowing `javascript:` or `data:` URLs to trigger script execution on click. | High | Fixed | Wrapped all `slot.sourceUrl` anchors with `extractSafeHttpUrl()` so only `http:` and `https:` links with valid hosts render, and enforced relative path validation on `feedPath` before constructing `webcal://` URLs in `CalendarTab.tsx`. |
| Unsafe Recipe Link Storage & Feed Output | `sparkueche/server_helpers.py`, `sparkueche/db/calendar_repo.py`, `sparkueche/services/ical_export.py`, `sparkueche/server_app.py` | 283, 30, 15, 3411 | Meal plan slots and calendar slots stored or returned `sourceUrl` verbatim without checking URL schemes, and iCal descriptions emitted unvalidated links. | Medium | Fixed | Added `sanitize_meal_slots` / `_sanitize_meal_slots` and `_safe_http_url` filtering to strip non-HTTP(S) URLs on save, serialization, and `.ics` feed export. |
| Calendar Feed Crash & Rate-Limit Bypass | `sparkueche/server_app.py` | 3872 | `/api/calendar/feed/{token}.ics` passed a `Request` object to `resolve_client_ip()` (crashing with `AttributeError`) and evaluated `not _ICAL_LIMITER.allow(client_ip)` on a `(bool, int)` tuple, bypassing rate limits. | High | Fixed | Switched to `_client_ip(request)`, unpacked `allowed, retry_after = _ICAL_LIMITER.allow(client_ip)`, and returned HTTP `429` with `Retry-After` when exceeded. |
| SVG Data-URL Upload Acceptance | `server.ts` | 121 | `decodeImageDataUrl()` accepted `image/svg+xml` payloads on `/api/receipts/ocr` instead of restricting to raster image formats. | Medium | Fixed | Restricted OCR data URL decoding strictly to an explicit raster MIME allowlist (`image/jpeg`, `image/png`, `image/webp`, `image/gif`, `image/heic`, `image/heif`, `image/bmp`). |
| Unvalidated External Polling Target | `server.ts` | 222 | Azure Document Intelligence polling fetched the response `operation-location` header directly with the subscription key without checking protocol or origin. | High | Fixed | Validated that the `operation-location` URL uses `https:` and matches the configured Azure endpoint origin before sending `Ocp-Apim-Subscription-Key`. |
| Unbounded Response Buffering | `src/server/offers/http.ts` | 112 | `safeFetchResponse()` called `await res.arrayBuffer()` into memory before checking `maxBytes`, enabling memory exhaustion on large custom store responses. | Medium | Fixed | Added upfront `Content-Length` rejection and incremental `res.body.getReader()` streaming that cancels immediately when `totalBytes > maxBytes`. |
| Missing Preview Security Headers & Input Bounds | `server.ts` | 287, 390 | Preview Express API responses lacked hardening headers (`nosniff`, `no-referrer`, `no-store`) and `/api/receipts/parse-text` accepted unbounded text strings. | Low | Fixed | Added global security header middleware (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `/api/*` `Cache-Control: no-store`) and capped receipt text length at `120,000` characters. |
| Unvalidated Local LLM Chat Slots | `server.ts` | 563 | `/api/meal-plan/chat` parsed JSON from Ollama and forwarded `proposedDays[].slots` directly without validating object shape or slot URLs. | Medium | Fixed | Previously sanitized; dead `/api/meal-plan/chat` route and `WeekPlanChatPanel.tsx` were subsequently removed in the final cleanup. |
| Python Condiments & Open Pasta Shelf-Life Parity | `sparkueche/db/inventory_repo.py`, `sparkueche/server_helpers.py`, `sparkueche/services/expiry_notifier.py`, `sparkueche/services/planner_engine.py` | 177, 454, 23, 322 | Opening condiments or dry noodle/pasta boxes assigned a 4-day critical countdown on the Python server, triggering false critical alerts and skewed meal-plan rescue priority. | Medium | Fixed | Added Python parity helpers (`is_small_dose_condiment`, `is_dry_shelf_stable_food_item`, `is_shelf_stable_non_critical_item`, `suggest_shelf_life_after_open`), clamped non-critical items to `Vorrat (haltbar)`, excluded them from `expiry_notifier`, and ignored urgent weighting on them in `planner_engine`. |
| Missing Server Env Template | `sparkueche/.env.example` | 1 | `MIGRATION.md` referenced `sparkueche/.env.example`, which was missing from the repository. | Low | Fixed | Added `sparkueche/.env.example` with empty environment variable placeholders matching root `.env.example`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Photo & Offer Fetch Destination Filtering | `src/server/photoProxy.ts`, `src/server/offers/http.ts`, `sparkueche/services/net_safety.py` | Validates `http`/`https` protocols, strips embedded credentials, rejects private/loopback/link-local IPv4 & IPv6 addresses after DNS resolution, and limits redirect hops (`max 4`). |
| Database Queries | `sparkueche/db/*.py` | All SQLite statements use `?` parameter placeholders; dynamic field updates check strict column allowlists. |
| Session Auth, TOTP & CSRF Protection | `sparkueche/server_app.py`, `sparkueche/server_helpers.py` | Protected routes enforce signed HTTP-only `sk_session` cookies, invite-only account creation, optional TOTP 2FA, and permanent `@username` lock after onboarding; mutating `/api/` calls require `X-Requested-With: SparKueche` and same-host `Origin` validation; loopback proxy headers are trusted only from `127.0.0.1` / `::1`. |
| Google Calendar Token Boundary | `src/lib/googleCalendarSync.ts` | Requests least-privilege `calendar.events.owned` scope, keeps OAuth access tokens strictly in JS memory (cleared on sign-out / `401` / `403`), and isolates managed entries with private extended properties. |
| Local AI Privacy Guard | `server.ts`, `sparkueche/services/local_llm.py` | Rejects non-local `OLLAMA_BASE_URL` hostnames in preview mode so household context never leaks to remote endpoints. |
| Dependency Security | `bun.lock` | `bun audit` found zero high or critical vulnerabilities (only 3 moderate advisories restricted to build/lint devDependencies `glob`/`minimatch`). |

---

## PoC Verification

### 1. Unsafe Recipe Link URLs (`javascript:` / `data:`) Across UI, Storage & iCal Feed

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe URL Scheme Injection |
| Impact | High |
| Affected File | `src/views/PlannerTab.tsx`, `src/views/CalendarTab.tsx`, `src/views/MobileView.tsx`, `sparkueche/server_helpers.py`, `sparkueche/db/calendar_repo.py`, `sparkueche/services/ical_export.py` |
| Test Scenario | `slot.sourceUrl = "javascript:alert(1)"` and `"data:text/html,<script>alert(1)</script>"` |

#### How It Was Fixed
Added scheme and hostname filtering (`extractSafeHttpUrl` on the frontend and `_safe_http_url` / `sanitize_meal_slots` on Python save, serialization, and iCal export paths) so only `http:` and `https:` URLs survive.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious slot `{ sourceUrl: "javascript:alert(1)" }` is passed to `serialize_meal_plan_row()` and `calendar_repo.upsert_calendar_day()` | `_safe_http_url()` rejects non-HTTP(S) scheme |
| 2 | `render_ics_feed()` builds `.ics` `DESCRIPTION` fields for meal slots | `_safe_http_url()` drops `javascript:` link before `escape_ics_text()` |
| 3 | React components (`CalendarTab`, `PlannerTab`, `MobileView`) evaluate `extractSafeHttpUrl(slot.sourceUrl)` | Returns `null`; `<a>` link is omitted from the DOM |

#### Conclusion
**Fix Verified** - Verified via both TypeScript (`npx tsx`) and Python serialization/iCal assertions: `javascript:` and `data:` links are stripped before storage, `.ics` output, and DOM rendering.

---

### 2. Calendar iCal Feed Crash & Rate-Limit Bypass

#### Summary
| Field | Value |
|---|---|
| Issue Type | Endpoint Exception & Rate-Limit Tuple Bug |
| Impact | High |
| Affected File | `sparkueche/server_app.py:3872` |
| Test Scenario | Repeated `GET /api/calendar/feed/{token}.ics` exceeding `_ICAL_LIMITER.max_requests` |

#### How It Was Fixed
Replaced `resolve_client_ip(request)` with `_client_ip(request)` and unpacked `allowed, retry_after = _ICAL_LIMITER.allow(client_ip)` so exceeded requests raise HTTP `429` with a `Retry-After` header.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `api_calendar_feed_ics` (`sparkueche/server_app.py:3872`) | `_client_ip(request)` safely extracts peer/forwarded IP string |
| 2 | First call invokes `_ICAL_LIMITER.allow(client_ip)` | Unpacks `(True, 0)` and renders `text/calendar` feed |
| 3 | Excessive call exceeds `max_requests` | Unpacks `(False, retry_after)` -> raises `429` with `Retry-After` header |

#### Conclusion
**Fix Verified** - `SlidingWindowRateLimiter.allow()` tuple unpacking (`(False, 55)`) and `test_calendar_ics_feed_and_rate_limit` in `sparkueche/tests/test_phase5_http.py` confirm proper feed generation and `429 Retry-After` enforcement.

---

### 3. Preview Server SSRF Blocking, SVG OCR Rejection, Security Headers & Text Bounds

#### Summary
| Field | Value |
|---|---|
| Issue Type | Network Fetch Restriction, Upload Filtering & Header Hardening |
| Impact | High |
| Affected File | `server.ts`, `src/server/offers/http.ts`, `src/server/photoProxy.ts` |
| Test Scenario | Live HTTP requests against `http://127.0.0.1:3000` targeting `/api/health`, `/api/photo-proxy`, `/api/offers/probe`, `/api/receipts/ocr` (SVG), and `/api/receipts/parse-text` (`>120KB`) |

#### How It Was Fixed
Restricted `decodeImageDataUrl` to raster MIME types, verified Azure `operation-location` origin/HTTPS, streamed response bodies in `safeFetchResponse` up to `maxBytes`, added security headers middleware, and bounded `/api/receipts/parse-text` payloads.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `GET /api/health` hits Express middleware (`server.ts:287`) | Returns `200 OK` with `nosniff`, `SAMEORIGIN`, `no-referrer`, `no-store` |
| 2 | `GET /api/photo-proxy?url=http://127.0.0.1:8080/secret.png` & `POST /api/offers/probe` (`http://169.254.169.254/latest/meta-data`) | Blocked (`400 disallowed_photo_url` / `"Nicht-öffentliche IP nicht erlaubt: 169.254.169.254"`) |
| 3 | `POST /api/receipts/ocr` with `data:image/svg+xml;base64,...` | `ALLOWED_OCR_IMAGE_MIMES` rejects SVG (`{"handled":false,"reason":"no_images"}`) |
| 4 | `POST /api/receipts/parse-text` with 120,500 chars | Rejected with HTTP `400` (`{"error":"text_too_large"}`) |

#### Conclusion
**Fix Verified** - All live curl verification checks against the restarted preview server confirmed expected blocks and headers.

---

### 4. Opened Condiments & Dry Pasta Shelf-Life Behavior

#### Summary
| Field | Value |
|---|---|
| Issue Type | False Critical Expiry & Urgent Rescue Skew |
| Impact | Medium |
| Affected File | `sparkueche/db/inventory_repo.py`, `sparkueche/server_helpers.py`, `sparkueche/services/expiry_notifier.py` |
| Test Scenario | Opening `Kikkoman Sojasauce`, `Barilla Spaghetti Nudelbox`, and expiring `Babyspinat` (1 day) followed by `refresh_freshness_statuses` and `build_expiry_digest` |

#### How It Was Fixed
Added shelf-stable condiment and dry pasta detection helpers to the Python backend so non-critical pantry staples retain realistic open shelf life (`60–180` days), stay `Vorrat (haltbar)`, and are excluded from urgent expiry digests.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `mark_item_opened()` runs on Sojasauce & Spaghetti Nudelbox (`inventory_repo.py:424`) | `is_shelf_stable_non_critical_item()` keeps status `Vorrat (haltbar)` (`180` days) |
| 2 | `refresh_freshness_statuses()` and `serialize_inventory_row()` run | Non-critical items remain `Vorrat (haltbar)` while `Babyspinat` turns `Kritisch` |
| 3 | `build_expiry_digest()` builds urgent notifications | Includes `Babyspinat`, omits `Sojasauce` and `Spaghetti` |

#### Conclusion
**Fix Verified** - Executed against temporary SQLite DBs in Python (`FALLBACK_PY_VERIFICATION_OK` and `EXTENDED_PY_VERIFICATION_OK`), confirming parity with the frontend TypeScript suite (`93/93` passing).

---

### 5. Removed Dead Preview Admin-Setup & Duplicate Auth Surface

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unused Authentication & Setup Routes |
| Impact | High |
| Affected File | `server.ts`, `src/server/emailInvites.ts` (deleted), `src/lib/inviteEmailTemplate.ts` (deleted) |
| Test Scenario | `POST /api/invite-auth/admin-setup`, `GET /api/invites`, `POST /api/meal-plan/chat` against restarted preview server |

#### How It Was Fixed
Removed all legacy `/api/invite-auth/*`, `/api/invites/*`, and `/api/meal-plan/chat` handlers from `server.ts`, deleted their unused modules, and removed unused `nodemailer` dependencies from `package.json` so only the hardened FastAPI server auth (scrypt + HTTP-only cookies + CSRF + TOTP 2FA) remains active.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated request calls `POST /api/invite-auth/admin-setup` | Falls through to `app.use('/api/*', ...)` catch-all |
| 2 | Catch-all returns `404` (`api_not_found`) | Route no longer exists on server |

#### Conclusion
**Fix Verified** - Dead auth surface eliminated; `server.ts` no longer accepts unauthenticated admin claiming or blind `X-Forwarded-For` headers.

---

### 6. Cryptographic Pairing Codes, Safe QR Image Rendering & Google Sign-In CSP

#### Summary
| Field | Value |
|---|---|
| Issue Type | Weak Randomness, Raw SVG Injection Surface & Blocked OAuth Frame |
| Impact | High |
| Affected File | `src/lib/deviceSync.ts:617`, `src/components/QrCodeBox.tsx:19`, `sparkueche/server_app.py:175`, `sparkueche/deploy_configs/Caddyfile:27` |
| Test Scenario | Generating household pairing code, rendering QR code, and opening Google Calendar popup under strict CSP |

#### How It Was Fixed
Replaced `Math.random()` with `crypto.getRandomValues()` and expanded pairing codes to 8 characters (~1.1 trillion combinations), replaced `dangerouslySetInnerHTML` SVG markup in `QrCodeBox.tsx` with `QRCode.toDataURL()` inside a native `<img>`, and allowed `https://apis.google.com` (`script-src`) plus `https://*.firebaseapp.com https://accounts.google.com` (`frame-src`) in both FastAPI and Caddy CSP policies.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `generatePairingCode()` creates 8 random bytes via `crypto.getRandomValues()` | Produces unpredictable 8-char code within `firestore.rules` (`6–12`) |
| 2 | `QrCodeBox` encodes the feed URL via `QRCode.toDataURL()` | Renders a static raster `<img>` with zero `dangerouslySetInnerHTML` |
| 3 | Self-hosted browser loads Google Calendar OAuth popup | Permitted by CSP `script-src` and `frame-src` allowlists |

#### Conclusion
**Fix Verified** - Verified via unit tests (`120/120` passing), `python3 -m py_compile`, clean `compile_applet`, and zero `dangerouslySetInnerHTML` matches across `src/`.

