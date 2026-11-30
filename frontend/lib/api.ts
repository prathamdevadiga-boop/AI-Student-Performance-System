const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"

async function readResponse(response: Response) {
  if (response.ok) return response
  const body = await response.json().catch(() => null)
  const detail = body?.detail
  const message = typeof detail === "string" ? detail : detail ? JSON.stringify(detail) : `API request failed (${response.status})`
  throw new Error(message)
}

export async function saveAttendance(input: {
  subject_code: string
  session_date: string
  records: Array<{ usn: string; present: boolean }>
}) {
  const response = await readResponse(await fetch(`${API_BASE_URL}/api/v1/attendance`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  }))
  return response.json() as Promise<{ created: number; subject_code: string; session_date: string }>
}

export async function getAttendance(input: { subject_code: string; session_date: string }) {
  const query = new URLSearchParams(input)
  const response = await readResponse(await fetch(`${API_BASE_URL}/api/v1/attendance?${query.toString()}`))
  return response.json() as Promise<{ subject_code: string; session_date: string; records: Array<{ usn: string; present: boolean }> }>
}

export async function importAttendance(input: { subject_code: string; session_date: string; file: File }) {
  const form = new FormData()
  form.set("subject_code", input.subject_code)
  form.set("session_date", input.session_date)
  form.set("file", input.file)
  const response = await readResponse(await fetch(`${API_BASE_URL}/api/v1/attendance/import`, { method: "POST", body: form }))
  return response.json() as Promise<{ created: number; subject_code: string; session_date: string }>
}

export async function downloadAttendanceTemplate() {
  const response = await readResponse(await fetch(`${API_BASE_URL}/api/v1/attendance/template`))
  const blob = await response.blob()
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = "attendance-template.xlsx"
  link.click()
  URL.revokeObjectURL(link.href)
}
