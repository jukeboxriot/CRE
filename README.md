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
