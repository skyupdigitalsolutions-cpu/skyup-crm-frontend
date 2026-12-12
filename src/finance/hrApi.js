// src/finance/hrApi.js — Finance Dashboard HR features (Employees, Salary, Tools, Notes).
// Uses the shared finance axios client, so it inherits the finance login and the /api/finance-panel base.
// The backend mounts these under /hr (see routes/financeHrRoutes.js).
import financeApi from "./financeApi";

const unwrap = (p) => p.then((r) => r.data);

// Employees
export const listEmployees   = () => unwrap(financeApi.get("/hr/employees"));
export const getEmployee     = (id) => unwrap(financeApi.get(`/hr/employees/${id}`));
export const createEmployee  = (body) => unwrap(financeApi.post("/hr/employees", body));
export const updateEmployee  = (id, body) => unwrap(financeApi.put(`/hr/employees/${id}`, body));
export const deleteEmployee  = (id) => unwrap(financeApi.delete(`/hr/employees/${id}`));

// Salary slips
export const listSalary      = (params) => unwrap(financeApi.get("/hr/salary", { params }));
export const getSalary       = (id) => unwrap(financeApi.get(`/hr/salary/${id}`));
export const createSalary    = (body) => unwrap(financeApi.post("/hr/salary", body));
export const updateSalary    = (id, body) => unwrap(financeApi.put(`/hr/salary/${id}`, body));
export const markSalaryEmailed = (id) => unwrap(financeApi.post(`/hr/salary/${id}/emailed`));

// Tools & Services
export const listTools       = () => unwrap(financeApi.get("/hr/tools"));
export const createTool      = (body) => unwrap(financeApi.post("/hr/tools", body));
export const updateTool      = (id, body) => unwrap(financeApi.put(`/hr/tools/${id}`, body));
export const deleteTool      = (id) => unwrap(financeApi.delete(`/hr/tools/${id}`));

// Notes
export const listNotes       = () => unwrap(financeApi.get("/hr/notes"));
export const createNote      = (body) => unwrap(financeApi.post("/hr/notes", body));
export const updateNote      = (id, body) => unwrap(financeApi.put(`/hr/notes/${id}`, body));
export const deleteNote      = (id) => unwrap(financeApi.delete(`/hr/notes/${id}`));

// Payment vouchers
export const listVouchers   = (params) => unwrap(financeApi.get("/hr/vouchers", { params }));
export const getVoucher     = (id) => unwrap(financeApi.get(`/hr/vouchers/${id}`));
export const createVoucher  = (body) => unwrap(financeApi.post("/hr/vouchers", body));
export const updateVoucher  = (id, body) => unwrap(financeApi.put(`/hr/vouchers/${id}`, body));
export const cancelVoucher  = (id, reason) => unwrap(financeApi.post(`/hr/vouchers/${id}/cancel`, { reason }));
// Company header (name, logo, address, GSTIN) — same "from" block as invoices
export const getCompanyDetails = () => unwrap(financeApi.get("/settings")).then((d) => d.preview || {});

// Credentials vault (secrets are encrypted server-side; reveal is logged)
export const listCredentials  = (params) => unwrap(financeApi.get("/hr/credentials", { params }));
export const createCredential = (body) => unwrap(financeApi.post("/hr/credentials", body));
export const updateCredential = (id, body) => unwrap(financeApi.put(`/hr/credentials/${id}`, body));
export const deleteCredential = (id) => unwrap(financeApi.delete(`/hr/credentials/${id}`));
export const revealCredential = (id, field) => unwrap(financeApi.post(`/hr/credentials/${id}/reveal`, { field }));
export const credentialLog    = (id) => unwrap(financeApi.get(`/hr/credentials/${id}/log`));

// Project management link (Skyup only; status.enabled is false elsewhere)
export const pmStatus     = () => unwrap(financeApi.get("/hr/pm/status"));
export const pmSync       = () => unwrap(financeApi.post("/hr/pm/sync"));
export const pmAttendance = (employee, month) => unwrap(financeApi.get("/hr/pm/attendance", { params: { employee, month } }));
export const pmClients    = (q) => unwrap(financeApi.get("/hr/pm/clients", { params: { q } }));

// Recurring billing (client charges that repeat; reminded, invoiced on click)
export const listRecurring      = (params) => unwrap(financeApi.get("/hr/recurring", { params }));
export const createRecurring    = (body) => unwrap(financeApi.post("/hr/recurring", body));
export const updateRecurring    = (id, body) => unwrap(financeApi.put(`/hr/recurring/${id}`, body));
export const deleteRecurring    = (id) => unwrap(financeApi.delete(`/hr/recurring/${id}`));
export const setRecurringStatus = (id, status, dates) => unwrap(financeApi.post(`/hr/recurring/${id}/status`, { status, ...(dates || {}) }));
export const invoiceRecurring   = (id, body) => unwrap(financeApi.post(`/hr/recurring/${id}/invoice`, body));
export const financeClients     = (q) => unwrap(financeApi.get("/clients", { params: { q } }));
export const financeAssignees   = () => unwrap(financeApi.get("/assignees"));

// Payment vouchers ← Excel file (uploaded here, or sent live by the PC sync program)
export const getVoucherSheet     = () => unwrap(financeApi.get("/hr/vouchers/sheet"));
export const uploadVoucherExcel  = (file) => unwrap(financeApi.post("/hr/vouchers/sheet/upload", file, {
  headers: { "Content-Type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name), "x-file-modified": new Date(file.lastModified || Date.now()).toISOString() },
  timeout: 180000,
}));
export const getExcelPcProgram   = () => unwrap(financeApi.get("/hr/vouchers/sheet/pc-program"));
export const resetExcelKey       = () => unwrap(financeApi.post("/hr/vouchers/sheet/reset-key"));
export const saveVoucherSheet    = (body) => unwrap(financeApi.put("/hr/vouchers/sheet", body));
export const previewVoucherSheet = (body) => unwrap(financeApi.post("/hr/vouchers/sheet/preview", body));
export const syncVoucherSheet    = () => unwrap(financeApi.post("/hr/vouchers/sheet/sync"));
export const reviewSheetVoucher  = (id, action) => unwrap(financeApi.post(`/hr/vouchers/${id}/sheet-review`, { action }));

// Reports from the Excel file + hand-made vouchers
export const voucherReport  = (params) => unwrap(financeApi.get("/hr/vouchers/reports", { params }));
export const reportHeads    = () => unwrap(financeApi.get("/hr/vouchers/reports/heads"));
export const setReportHead  = (body) => unwrap(financeApi.put("/hr/vouchers/reports/heads", body));
