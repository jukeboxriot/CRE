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

## Accounting

`/accounting` (sidebar → Accounting) covers budgets, rent rolls, reporting, receivables and CAM reconciliation for NNN leases.

- **Budgets** (`/accounting/budgets`): annual operating budget per property, monthly amounts by GL category, each line recoverable or not. You can create one blank, from the property's annual budgets, or by copying last year's with an increase %. Budget vs actual comes from `Expense` rows, and completed work orders can post their cost as an expense. "Use for lease estimates" writes the budget's pools back to the property, which drives the monthly CAM, tax and insurance estimates.
- **Rent roll** (`/accounting/rent-rolls`): portfolio or per-property view as of any date. Includes vacant suites, expiring status (12 months or less), occupancy and WALT, with CSV export.
- **Reporting** (`/accounting/reporting`): operating statement (accrual basis), NOI, budget variance, lease expirations and AR aging, with property and date filters and CSV export (`/api/accounting/export?report=...`).
- **Receivables** (`/accounting/receivables`): record payments, view tenant ledgers, and post monthly charges. Posting is idempotent per lease, type and month.
- **CAM reconciliation** (`/accounting/cam-reconciliation`): annual per-property reconciliation of actual recoverable expenses against the estimates billed. Uses pro rata share, gross-up of variable expenses, admin fee, base year or expense stop, cumulative or non-cumulative caps on controllable expenses, and per-lease exclusions. Recovery terms live on the lease (lease page → Recovery terms). The flow is Draft (live numbers) → Finalized (frozen) → Billed (CAM true-up charges). Each tenant gets a printable statement.

Money is stored and computed in integer cents; percentages are exact rationals (`lib/accounting/money.ts`). The math lives in pure, unit-tested modules under `lib/accounting/`. To reseed only the accounting data: `psql "$DATABASE_URL" -f scripts/reset-accounting.sql && npx tsx scripts/seed-accounting.ts`.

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
