export default function Home() {
  return (
    <main className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-4xl font-bold text-gray-900 mb-4">
          CRE Property Platform
        </h1>
        <p className="text-lg text-gray-600 mb-8">
          Starter for multi-property retail & restaurant NNN management — visual-first with floor plans, work orders, and geospatial tools.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white p-6 rounded-lg shadow">
            <h2 className="text-xl font-semibold mb-2">Core Modules</h2>
            <ul className="list-disc list-inside text-gray-700 space-y-1">
              <li>Portfolio Dashboard</li>
              <li>Work Orders + Satellite Pins</li>
              <li>2D Floor Plans + MEP Symbols</li>
              <li>Checklists with Photos</li>
              <li>NNN Lease Tracking</li>
            </ul>
          </div>
          <div className="bg-white p-6 rounded-lg shadow">
            <h2 className="text-xl font-semibold mb-2">Next Steps</h2>
            <ul className="list-disc list-inside text-gray-700 space-y-1">
              <li>Set DATABASE_URL</li>
              <li>npx prisma migrate dev</li>
              <li>Seed MEP symbols</li>
              <li>Build dashboard & editor</li>
            </ul>
          </div>
        </div>
      </div>
    </main>
  );
}
