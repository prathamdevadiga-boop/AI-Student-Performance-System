const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"
const TOKEN_STORAGE_KEY = "edutrack_access_token"

export type ApiRole = "hod" | "advisor" | "teacher" | "student"

export type AuthUser = {
  id: number
  email: string
  role: ApiRole
  is_active: boolean
}

export type ApiStudent = {
  id: number
  usn: string
  full_name: string
  email: string
  semester: number
  is_active: boolean
}

export type ApiSubject = {
  id: number
  code: string
  name: string
  semester: number
}

export type ApiMark = {
  id: number
  student_id: number
  subject_id: number
  usn: string | null
  student_name: string | null
  subject_code: string | null
  subject_name: string | null
  assessment_name: string
  marks_obtained: string | number
  max_marks: string | number
}

export type RiskItem = {
  usn: string
  full_name: string
  semester: number
  attendance_pct: number | null
  avg_marks_pct: number | null
  risk_level: "Low Risk" | "Medium Risk" | "High Risk"
  risk_score: number
  factors: string[]
  classifier: string
}

export type RiskAnalysisResponse = {
  students: RiskItem[]
  distribution: Record<"Low Risk" | "Medium Risk" | "High Risk", number>
  total: number
}

export type DepartmentOverviewResponse = {
  total_students: number
  total_subjects: number
  attendance_alerts: number
  risk_distribution: Record<"Low Risk" | "Medium Risk" | "High Risk", number>
  average_attendance_pct: number
  average_marks_pct: number
  class_average_cgpa: number
  subjects: Array<{
    code: string
    name: string
    semester: number
    attendance_pct: number
    average_marks_pct: number
  }>
}

export type StudentProfileResponse = {
  student: {
    usn: string
    full_name: string
    email: string
    semester: number
  }
  attendance: Array<{
    subject_code: string
    subject_name: string
    total: number
    present: number
    pct: number
  }>
  marks: Array<{
    subject_code: string
    subject_name: string
    assessment: string
    obtained: number
    max: number
    pct: number
  }>
  cgpa_estimate: {
    cgpa: number | null
    subjects_counted?: number
    note: string
  }
  risk: RiskItem
}

export type ApiNotification = {
  id: number
  title: string
  body: string
  read: boolean
  created_at: string
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null
  return window.localStorage.getItem(TOKEN_STORAGE_KEY)
}

export function setStoredToken(token: string | null) {
  if (typeof window === "undefined") return
  if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token)
  else window.localStorage.removeItem(TOKEN_STORAGE_KEY)
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getStoredToken()
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  }
}

async function readResponse(response: Response) {
  if (response.ok) return response
  const body = await response.json().catch(() => null)
  const detail = body?.detail
  const message = typeof detail === "string" ? detail : detail ? JSON.stringify(detail) : `API request failed (${response.status})`
  throw new Error(message)
}

export async function checkHealth() {
  const response = await readResponse(await fetch(`${API_BASE_URL}/health`))
  return response.json() as Promise<{ status: string; database: string }>
}

export async function loginUser(email: string, password: string) {
  const form = new URLSearchParams()
  form.set("username", email)
  form.set("password", password)
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    }),
  )
  const data = (await response.json()) as { access_token: string; token_type: string; role: ApiRole }
  setStoredToken(data.access_token)
  return data
}

export async function getCurrentUser() {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/auth/me`, { headers: authHeaders() }),
  )
  return response.json() as Promise<AuthUser>
}

export async function listStudents(search?: string) {
  const query = search ? `?${new URLSearchParams({ search }).toString()}` : ""
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/students${query}`, { headers: authHeaders() }),
  )
  return response.json() as Promise<ApiStudent[]>
}

export async function createStudent(input: {
  usn: string
  full_name: string
  email: string
  semester: number
}) {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/students`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(input),
    }),
  )
  return response.json() as Promise<ApiStudent>
}

export async function listSubjects() {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/subjects`, { headers: authHeaders() }),
  )
  return response.json() as Promise<ApiSubject[]>
}

export async function saveAttendance(input: {
  subject_code: string
  session_date: string
  records: Array<{ usn: string; present: boolean }>
}) {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/attendance`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(input),
    }),
  )
  return response.json() as Promise<{ created: number; subject_code: string; session_date: string }>
}

export async function getAttendance(input: { subject_code: string; session_date: string }) {
  const query = new URLSearchParams(input)
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/attendance?${query.toString()}`, { headers: authHeaders() }),
  )
  return response.json() as Promise<{
    subject_code: string
    session_date: string
    records: Array<{ usn: string; present: boolean }>
  }>
}

export async function importAttendance(input: { subject_code: string; session_date: string; file: File }) {
  const form = new FormData()
  form.set("subject_code", input.subject_code)
  form.set("session_date", input.session_date)
  form.set("file", input.file)
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/attendance/import`, {
      method: "POST",
      headers: authHeaders(),
      body: form,
    }),
  )
  return response.json() as Promise<{ created: number; subject_code: string; session_date: string }>
}

async function downloadXlsx(path: string, filename: string) {
  const response = await readResponse(await fetch(`${API_BASE_URL}${path}`, { headers: authHeaders() }))
  const blob = await response.blob()
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  URL.revokeObjectURL(link.href)
}

export async function downloadAttendanceTemplate() {
  return downloadXlsx("/api/v1/attendance/template", "attendance-template.xlsx")
}

export async function downloadStudentsTemplate() {
  return downloadXlsx("/api/v1/students/template", "students-template.xlsx")
}

export async function importStudents(file: File) {
  const form = new FormData()
  form.set("file", file)
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/students/import`, {
      method: "POST",
      headers: authHeaders(),
      body: form,
    }),
  )
  return response.json() as Promise<{ created: number; skipped: number }>
}

export async function downloadMarksTemplate() {
  return downloadXlsx("/api/v1/marks/template", "marks-template.xlsx")
}

export async function importMarks(input: { subject_code: string; assessment_name: string; file: File }) {
  const form = new FormData()
  form.set("subject_code", input.subject_code)
  form.set("assessment_name", input.assessment_name)
  form.set("file", input.file)
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/marks/import`, {
      method: "POST",
      headers: authHeaders(),
      body: form,
    }),
  )
  return response.json() as Promise<{
    created: number
    updated: number
    subject_code: string
    assessment_name: string
  }>
}

export async function getMarks(params?: { usn?: string; subject_code?: string }) {
  const query = new URLSearchParams()
  if (params?.usn) query.set("usn", params.usn)
  if (params?.subject_code) query.set("subject_code", params.subject_code)
  const qs = query.toString() ? `?${query.toString()}` : ""
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/marks${qs}`, { headers: authHeaders() }),
  )
  return response.json() as Promise<ApiMark[]>
}

export async function saveMark(input: {
  usn: string
  subject_code: string
  assessment_name: string
  marks_obtained: number
  max_marks: number
}) {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/marks`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(input),
    }),
  )
  return response.json() as Promise<ApiMark>
}

export async function getDepartmentOverview() {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/dashboard/overview`, { headers: authHeaders() }),
  )
  return response.json() as Promise<DepartmentOverviewResponse>
}

export async function getStudentDashboard() {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/dashboard/student`, { headers: authHeaders() }),
  )
  return response.json() as Promise<StudentProfileResponse>
}

export async function getRiskAnalysis() {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/analytics/risk`, { headers: authHeaders() }),
  )
  return response.json() as Promise<RiskAnalysisResponse>
}

export async function getStudentProfile(usn: string) {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/students/${encodeURIComponent(usn)}/profile`, {
      headers: authHeaders(),
    }),
  )
  return response.json() as Promise<StudentProfileResponse>
}

export async function getNotifications() {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/notifications`, { headers: authHeaders() }),
  )
  return response.json() as Promise<ApiNotification[]>
}

export async function markAllNotificationsRead() {
  const response = await readResponse(
    await fetch(`${API_BASE_URL}/api/v1/notifications/read-all`, {
      method: "POST",
      headers: authHeaders(),
    }),
  )
  return response.json() as Promise<{ updated: number }>
}
