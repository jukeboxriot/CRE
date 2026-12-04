import { AcctTabs } from "@/components/accounting/AcctTabs";

export default function AccountingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <AcctTabs />
      {children}
    </div>
  );
}
