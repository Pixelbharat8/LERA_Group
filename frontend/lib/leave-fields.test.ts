/**
 * POST /api/leaves/apply binds directly onto the TeacherStaffLeave entity, and the guard in
 * front of it rejects a body with no centerId ("centerId required on leave", 400).
 * /dashboard/staff/attendance posted its raw form — startDate/endDate/leaveType/reason, with
 * no userId, centerId, userType or requestedBy — so every leave application from that page was
 * refused before it reached the database. `startDate` is not a column either; the first day of
 * leave is `leaveDate`, which the table marks NOT NULL.
 *
 * The same page, and the centre admin's approvals screen, then read the decision back from
 * `remarks`, `appliedAt` and `reviewedAt` — none of which exist. The approver's note is stored
 * in `comments` (or `rejectionReason` on a refusal) and the submission time in `requestedAt`,
 * so a rejection reason was saved correctly and never shown to anyone, and every row of the
 * staff member's own leave history read "Applied: Invalid Date".
 */
import { readFileSync } from "fs";
import { join } from "path";

const repo = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(repo, p), "utf8");

const ATTENDANCE = "backend/attendance_service/src/main/java/com/lera/attendance_service";
const entity = read(`${ATTENDANCE}/entity/TeacherStaffLeave.java`);
const guard = read(`${ATTENDANCE}/security/AttendanceAuthorizationService.java`);
const staffPage = read("frontend/app/dashboard/staff/attendance/page.tsx");
const approvalsPage = read("frontend/app/dashboard/center-admin/attendance/approvals/page.tsx");

describe("the leave entity is the contract", () => {
  it("names the first day leaveDate, not startDate", () => {
    expect(entity).toMatch(/@Column\(name = "leave_date", nullable = false\)/);
    expect(entity).not.toMatch(/private LocalDate startDate;/);
  });

  it("stores the approver's note as comments / rejectionReason, never remarks", () => {
    expect(entity).toMatch(/private String comments;/);
    expect(entity).toMatch(/private String rejectionReason;/);
    expect(entity).not.toMatch(/private String remarks;/);
  });

  it("times the submission with requestedAt, not appliedAt", () => {
    expect(entity).toMatch(/private LocalDateTime requestedAt/);
    expect(entity).not.toMatch(/private LocalDateTime appliedAt/);
  });

  it("refuses an application with no centerId", () => {
    expect(guard).toMatch(/centerId required on leave/);
  });
});

describe("staff leave application", () => {
  const body = staffPage.slice(
    staffPage.indexOf("/api/leave/apply"),
    staffPage.indexOf("/api/leave/apply") + 900
  );

  it("sends every identity column the guard and the table require", () => {
    for (const field of ["userId", "centerId", "userType", "requestedBy", "leaveDate"]) {
      expect(body).toMatch(new RegExp(`${field}:`));
    }
  });

  it("never posts a startDate the entity would silently drop", () => {
    expect(staffPage).not.toMatch(/startDate:/);
  });

  it("uses the platform's leave-type vocabulary", () => {
    expect(staffPage).toMatch(/"CASUAL_LEAVE"/);
    expect(staffPage).not.toMatch(/value="CASUAL"/);
  });
});

describe("leave decisions are read back from the fields they were written to", () => {
  it("shows the staff member the reason their leave was refused", () => {
    expect(staffPage).toMatch(/leave\.rejectionReason \|\| leave\.comments/);
    expect(staffPage).not.toMatch(/leave\.remarks/);
  });

  it("dates the application from requestedAt on both screens", () => {
    expect(staffPage).toMatch(/leave\.requestedAt/);
    expect(approvalsPage).toMatch(/l\.requestedAt/);
    expect(staffPage).not.toMatch(/leave\.appliedAt/);
  });

  it("maps the approver's note on the approvals screen", () => {
    expect(approvalsPage).toMatch(/l\.rejectionReason : l\.comments/);
  });
});

/**
 * Later defects on the same two leave screens (/dashboard/teacher/leave and
 * /dashboard/attendance/leave-approvals):
 *  - a teacher could never cancel their own request: DELETE /api/leaves/{id} was role-gated to
 *    approvers, so the self-cancel branch behind it was unreachable;
 *  - every decision was recorded as "CENTER_ADMIN" because the page hard-coded the role in the
 *    body and the controller stored whatever the body said;
 *  - the balance cards showed an invented 12 / 12 whenever the balance call failed.
 */
describe("leave self-service and approver identity", () => {
  const controller = read(`${ATTENDANCE}/controller/TeacherStaffLeaveController.java`);
  const teacherLeavePage = read("frontend/app/dashboard/teacher/leave/page.tsx");
  const leaveApprovalsPage = read("frontend/app/dashboard/attendance/leave-approvals/page.tsx");

  it("takes the approver's identity and role from the login, never the request body", () => {
    expect(controller).not.toMatch(/payload\.get\("approverRole"\)/);
    expect(controller).not.toMatch(/payload\.get\("approvedBy"\)/);
    expect(controller).not.toMatch(/payload\.get\("rejectedBy"\)/);
    expect(leaveApprovalsPage).not.toMatch(/approverRole:/);
    expect(leaveApprovalsPage).not.toMatch(/Approved by Center Admin/);
  });

  it("lets the owner of a leave reach the cancel endpoint", () => {
    const cancel = controller.slice(controller.indexOf('@DeleteMapping("/{id}")'));
    expect(cancel.slice(0, 200)).toMatch(/@PreAuthorize\("isAuthenticated\(\)"\)/);
    expect(cancel.slice(0, 1500)).toMatch(/authUser\.getUserId\(\)\.equals\(lv\.getUserId\(\)\)/);
  });

  it("never shows an invented leave balance", () => {
    expect(teacherLeavePage).not.toMatch(/remainingLeaves: 12/);
    expect(teacherLeavePage).not.toMatch(/\?\? 12\)/);
    expect(teacherLeavePage).toMatch(/Could not load your leave balance/);
  });

  it("names the requester and loads the org-wide list for roles with no centre", () => {
    expect(leaveApprovalsPage).not.toMatch(/User ID: \{/);
    expect(leaveApprovalsPage).toMatch(/leave\.userName/);
    expect(leaveApprovalsPage).toMatch(/\/api\/leaves\/all/);
  });
});
