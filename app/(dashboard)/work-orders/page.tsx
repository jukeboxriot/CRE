import WorkOrderMap from "@/components/WorkOrderMap";

export default function WorkOrdersPage() {
  return (
    <div>
      <h1 className="text-3xl font-bold mb-6">Work Orders</h1>
      <WorkOrderMap />
      <div className="mt-8 bg-white p-6 rounded-lg shadow">
        <p className="text-gray-600">
          Work order list, creation form with photo upload, and vendor SMS/email dispatch will go here.
        </p>
      </div>
    </div>
  );
}
