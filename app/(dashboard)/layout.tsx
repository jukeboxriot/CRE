export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <aside className="w-64 bg-gray-900 text-white p-6">
        <h2 className="text-xl font-bold mb-8">CRE Platform</h2>
        <nav className="space-y-2">
          <a href="/" className="block py-2 px-3 rounded hover:bg-gray-800">Dashboard</a>
          <a href="/properties" className="block py-2 px-3 rounded hover:bg-gray-800">Properties</a>
          <a href="/work-orders" className="block py-2 px-3 rounded hover:bg-gray-800">Work Orders</a>
          <a href="/floor-plans" className="block py-2 px-3 rounded hover:bg-gray-800">Floor Plans</a>
          <a href="/checklists" className="block py-2 px-3 rounded hover:bg-gray-800">Checklists</a>
        </nav>
      </aside>
      <main className="flex-1 p-8 bg-gray-50">{children}</main>
    </div>
  );
}
