"use client";

import AdminCrudPage from "@/components/AdminCrudPage";

export default function StudentScholarshipsAdminPage() {
  return (
    <AdminCrudPage
      title="🎓 Student Scholarships"
      description="Per-student scholarship awards. Each row links a scholarship template to a specific student with an effective period and amount."
      endpoint="/api/student-scholarships"
      columns={[
        { key: "studentId", label: "Student", required: true, placeholder: "uuid" },
        { key: "scholarshipId", label: "Scholarship", required: true, placeholder: "uuid" },
        // StudentScholarship's fields are discountAmount/startDate/endDate (no amount/percentage/
        // effectiveFrom/effectiveTo) — the old keys rendered blank and were dropped on save.
        { key: "discountAmount", label: "Amount (VND)", type: "number" },
        { key: "startDate", label: "From", type: "date" },
        { key: "endDate", label: "To", type: "date" },
        { key: "status", label: "Status", type: "select", options: [
          { value: "PENDING", label: "PENDING" },
          { value: "APPROVED", label: "APPROVED" },
          { value: "REJECTED", label: "REJECTED" },
          { value: "ACTIVE", label: "ACTIVE" },
          { value: "EXPIRED", label: "EXPIRED" },
          { value: "REVOKED", label: "REVOKED" },
        ]},
        { key: "notes", label: "Notes", type: "textarea", hideInList: true },
      ]}
      defaults={{ status: "ACTIVE" }}
      // The controller has no PUT (GET/POST/DELETE only), so Edit could only ever fail.
      canEdit={false}
    />
  );
}
