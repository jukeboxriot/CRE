import Link from "next/link";

// Every page under here reads live data from Postgres; never prerender at build time.
export const dynamic = "force-dynamic";

const nav = [
  { href: "/", label: "Dashboard" },
  { href: "/properties", label: "Properties" },
  { href: "/work-orders", label: "Work Orders" },
  { href: "/vendors", label: "Vendors" },
  { href: "/floor-plans", label: "Floor Plans" },
  { href: "/checklists", label: "Checklists" },
  { href: "/hvac", label: "HVAC" },
  { href: "/messages", label: "Messages" },
  { href: "/accounting", label: "Accounting" },
];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <aside className="w-64 shrink-0 bg-gray-900 text-white p-6 print:hidden">
        <h2 className="text-xl font-bold mb-8">CRE Platform</h2>
        <nav className="space-y-2">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="block py-2 px-3 rounded hover:bg-gray-800">
              {n.label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="flex-1 min-w-0 p-8 bg-gray-50 print:bg-white print:p-0">{children}</main>
    </div>
  );
}
