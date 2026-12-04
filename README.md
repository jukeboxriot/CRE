# CRE Property Platform — Starter

Visual-first web platform for managing commercial real estate portfolios focused on retail and restaurant tenants on NNN leases.

## Features (MVP Scope)
- Multi-property dashboard
- Visual property documentation (photos, aerial HVAC)
- Work orders with satellite map geolocation pins
- Vendor SMS/email dispatch with response timeframes
- Move-out / inspection checklists with per-item photos
- 2D floor plan editor (LiDAR-enhanced path ready) with restaurant MEP symbol library
- Basic NNN lease tracking

## Tech Stack
- **Frontend**: Next.js 15 (App Router) + TypeScript + Tailwind CSS
- **Database**: PostgreSQL 16+ with PostGIS
- **ORM**: Prisma
- **Maps**: Mapbox GL JS
- **Floor Plans**: Konva.js / react-konva
- **Auth**: Clerk or NextAuth (to be added)
- **Storage**: S3 / R2 (to be configured)

## Getting Started

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment**
   Create `.env` and set:
   ```
   DATABASE_URL="postgresql://user:password@localhost:5432/cre_platform?schema=public"
   NEXT_PUBLIC_MAPBOX_TOKEN="your_mapbox_token"
   ```

3. **Enable PostGIS** (in your PostgreSQL instance)
   ```sql
   CREATE EXTENSION IF NOT EXISTS postgis;
   ```

4. **Run migrations**
   ```bash
   npx prisma migrate dev --name init
   npx prisma generate
   ```

5. **Start development server**
   ```bash
   npm run dev
   ```

## SMS texting

Vendors and tenants are texted about work orders, and their replies are logged on the work order (or on the
property when there's no work order). Tenants can text in maintenance requests, which become work orders.

- **Vendors** (with a mobile number and "Text this vendor" opt-in) get a text when assigned and when status, schedule,
  due date, priority or scope change. A note can also be texted to the vendor ("Also text this note").
- **Tenants**: contacts on a lease (lease page → Tenant contacts) with SMS opt-in get status updates for their suite's
  work orders. A contact who texts in a request gets updates on it too.
- **Two-way**: every text is a `Message` in a `Conversation` (one per number per work order, or per property).
  Threads show on the work order page, under Property → Messages, and in the `/messages` inbox, with reply boxes.
- **Text-in requests**: an inbound text from a tenant contact's number opens a work order on their property/suite and
  gets an acknowledgement. Replies within 72 h join the open work order's thread; start a text with `NEW` for another
  issue. Unknown numbers go to **Messages → Unmatched** for triage (file under a property, create a work order, or
  save as a tenant contact).
- **Opt-out**: `STOP` (and UNSUBSCRIBE, CANCEL, END, QUIT…) blocks every text to that number until it texts `START`.
  Phones are stored in E.164 (`+15125550142`).

Drivers (`SMS_DRIVER`):
- `mock` (default) sends nothing, saves every text, and enables the dev-only "Simulate an inbound text" form on
  `/messages` and `POST /api/sms/simulate` (`{"from": "+15125550152", "body": "..."}`). Disabled in production.
- `twilio` sends through Twilio's REST API. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
  (or `TWILIO_MESSAGING_SERVICE_SID`) and `SMS_WEBHOOK_BASE_URL`, then point the number's "A message comes in" webhook
  to `POST {SMS_WEBHOOK_BASE_URL}/api/sms/inbound`. Delivery receipts arrive at `/api/sms/status`. Both endpoints
  require a valid `X-Twilio-Signature`.

## Project Structure
```
app/                  # Next.js App Router
components/           # UI components (maps, floor-plan-editor, etc.)
lib/                  # prisma client, utilities
prisma/
  schema.prisma       # Full data model
```

## Next Development Steps
- Seed the SymbolLibrary with restaurant MEP symbols
- Build Work Order form with Mapbox pin drop
- Implement Floor Plan canvas editor
- Add photo upload flow
- Integrate auth and multi-tenant middleware

---
Generated as a production-oriented starter for the CRE Property Platform.
