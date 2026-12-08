"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  ClipboardList,
  CloudUpload,
  Command,
  Download,
  FileBarChart2,
  FileSpreadsheet,
  Filter,
  GraduationCap,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import {
  activity,
  performanceTrend,
  students as demoStudents,
  subjects as demoSubjects,
  type Role,
  type Student,
} from "@/lib/edutrack-data"
import {
  checkHealth,
  createStudent as createStudentRequest,
  createSubject as createSubjectRequest,
  deleteStudent as deleteStudentRequest,
  downloadAttendanceTemplate as downloadAttendanceTemplateRequest,
  downloadMarksTemplate as downloadMarksTemplateRequest,
  downloadStudentsTemplate as downloadStudentsTemplateRequest,
  exportReportFile,
  getAdvisorAccess as getAdvisorAccessRequest,
  getAttendance as getAttendanceRequest,
  getCurrentUser,
  getDepartmentOverview,
  getMarks as getMarksRequest,
  getNotifications as getNotificationsRequest,
  getRiskAnalysis,
  getStoredToken,
  getStudentDashboard,
  getStudentProfile,
  importAttendance as importAttendanceRequest,
  importMarks as importMarksRequest,
  importStudents as importStudentsRequest,
  listStudents as listStudentsRequest,
  listSubjects as listSubjectsRequest,
  listUsers as listUsersRequest,
  loginUser,
  markAllNotificationsRead,
  recomputeRisk as recomputeRiskRequest,
  registerUser as registerUserRequest,
  saveAttendance as saveAttendanceRequest,
  saveMark as saveMarkRequest,
  setAdvisorAccess as setAdvisorAccessRequest,
  setStoredToken,
  updateStudent as updateStudentRequest,
  type ApiMark,
  type ApiNotification,
  type ApiRole,
  type ApiStudent,
  type ApiSubject,
  type AuthUser,
  type DepartmentOverviewResponse,
  type RiskItem,
  type StudentProfileResponse,
} from "@/lib/api"

type LiveStudentRow = Student & { factors?: string[] }

const navItems = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "Students", icon: Users },
  { name: "Attendance", icon: CalendarCheck2 },
  { name: "Internal Marks", icon: ClipboardList },
  { name: "Academic Risk", icon: ShieldCheck },
  { name: "Analytics", icon: BarChart3 },
  { name: "Reports", icon: FileBarChart2 },
  { name: "Notifications", icon: Bell },
]

const riskColor: Record<string, string> = {
  Low: "risk-low",
  Medium: "risk-medium",
  High: "risk-high",
}

const subjectPalette = ["#5078f2", "#27a98a", "#9b70db", "#e3a43b", "#e37b70"]

function apiRoleToUiRole(role: ApiRole): Role {
  if (role === "hod") return "HOD"
  if (role === "advisor") return "Class Advisor"
  if (role === "teacher") return "Subject Teacher"
  return "Student"
}

function apiRiskToShort(level: RiskItem["risk_level"]): "Low" | "Medium" | "High" {
  if (level === "High Risk") return "High"
  if (level === "Medium Risk") return "Medium"
  return "Low"
}

function pctToCgpa(pct: number): number {
  if (pct >= 90) return 10
  if (pct >= 80) return 9
  if (pct >= 70) return 8
  if (pct >= 60) return 7
  if (pct >= 55) return 6
  if (pct >= 50) return 5
  if (pct >= 40) return 4
  return 0
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() ?? "")
    .join("")
}

export function EduTrackApp() {
  const [role, setRole] = useState<Role>("HOD")
  const [authUser, setAuthUser] = useState<AuthUser | null>(null)
  const [authChecking, setAuthChecking] = useState<boolean>(true)
  const [apiConnected, setApiConnected] = useState<boolean>(false)
  const [showLoginModal, setShowLoginModal] = useState(false)
  const [loginEmail, setLoginEmail] = useState("hod@edutrack.demo.invalid")
  const [loginPassword, setLoginPassword] = useState("DemoPass123!")
  const [loginBusy, setLoginBusy] = useState(false)

  const [page, setPage] = useState("Overview")
  const [collapsed, setCollapsed] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const [query, setQuery] = useState("")
  const [riskFilter, setRiskFilter] = useState("All risk")

  // Live backend state
  const [apiStudents, setApiStudents] = useState<ApiStudent[]>([])
  const [apiSubjects, setApiSubjects] = useState<ApiSubject[]>([])
  const [riskItems, setRiskItems] = useState<RiskItem[]>([])
  const [overviewData, setOverviewData] = useState<DepartmentOverviewResponse | null>(null)
  const [studentSelfData, setStudentSelfData] = useState<StudentProfileResponse | null>(null)
  const [apiMarks, setApiMarks] = useState<ApiMark[]>([])
  const [apiNotifications, setApiNotifications] = useState<ApiNotification[]>([])

  // Attendance state
  const [attendanceMode, setAttendanceMode] = useState<"Manual entry" | "Excel upload">("Manual entry")
  const [attendance, setAttendance] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(demoStudents.map((student, i) => [student.usn, i % 9 !== 0])),
  )
  const [attendanceSubject, setAttendanceSubject] = useState(demoSubjects[0].code)
  const [attendanceDate, setAttendanceDate] = useState("2026-11-24")
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [savingAttendance, setSavingAttendance] = useState(false)
  const [saved, setSaved] = useState(false)
  const [selectedFile, setSelectedFile] = useState("")
  const [imported, setImported] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  // Modals & drawers
  const [toastMessage, setToastMessage] = useState("")
  const [sortBy, setSortBy] = useState<"name" | "attendance">("name")
  const [pageIndex, setPageIndex] = useState(0)
  const [studentDetail, setStudentDetail] = useState<LiveStudentRow | null>(null)
  const [drawerProfile, setDrawerProfile] = useState<StudentProfileResponse | null>(null)
  const [showAddStudentModal, setShowAddStudentModal] = useState(false)
  const [showImportStudentsModal, setShowImportStudentsModal] = useState(false)
  const [studentImportFile, setStudentImportFile] = useState<File | null>(null)
  const [importingStudents, setImportingStudents] = useState(false)
  const [newStudentUsn, setNewStudentUsn] = useState("")
  const [newStudentName, setNewStudentName] = useState("")
  const [newStudentEmail, setNewStudentEmail] = useState("")
  const [newStudentSem, setNewStudentSem] = useState(5)

  const [showAddMarkModal, setShowAddMarkModal] = useState(false)
  const [markUsn, setMarkUsn] = useState("4AD23CS001")
  const [markSubject, setMarkSubject] = useState("CS501")
  const [markAssessment, setMarkAssessment] = useState("IA 1")
  const [markObtained, setMarkObtained] = useState("24")
  const [markMax, setMarkMax] = useState("30")

  const [calcCredits, setCalcCredits] = useState([3, 4, 3])
  const [calcGrades, setCalcGrades] = useState([8, 9, 7])
  const [notificationOpen, setNotificationOpen] = useState(false)
  const [advisorAccessEnabled, setAdvisorAccessEnabled] = useState(true)
  const [managedUsers, setManagedUsers] = useState<AuthUser[]>([])
  const [showAddSubjectModal, setShowAddSubjectModal] = useState(false)
  const [newSubjectCode, setNewSubjectCode] = useState("")
  const [newSubjectName, setNewSubjectName] = useState("")
  const [newSubjectSem, setNewSubjectSem] = useState(5)
  const [showRegisterUserModal, setShowRegisterUserModal] = useState(false)
  const [newUserEmail, setNewUserEmail] = useState("")
  const [newUserPassword, setNewUserPassword] = useState("")
  const [newUserRole, setNewUserRole] = useState<ApiRole>("teacher")

  const notify = useCallback((message: string) => {
    setToastMessage(message)
    window.setTimeout(() => setToastMessage(""), 3500)
  }, [])

  const loadBackendData = useCallback(async (currentUser: AuthUser | null) => {
    try {
      const health = await checkHealth()
      setApiConnected(health.database === "connected")
    } catch {
      setApiConnected(false)
      return
    }

    try {
      const [studs, subjs] = await Promise.all([listStudentsRequest(), listSubjectsRequest()])
      setApiStudents(studs)
      setApiSubjects(subjs)
      if (studs.length) {
        setAttendance((prev) => {
          const next = { ...prev }
          for (const s of studs) {
            if (next[s.usn] === undefined) next[s.usn] = true
          }
          return next
        })
      }
      if (subjs.length && !subjs.some((s) => s.code === attendanceSubject)) {
        setAttendanceSubject(subjs[0].code)
      }
    } catch {
      // Keep fallback demo list if fetch fails
    }

    if (!currentUser) {
      setOverviewData(null)
      setRiskItems([])
      setApiMarks([])
      setApiNotifications([])
      setStudentSelfData(null)
      setManagedUsers([])
      return
    }

    try {
      const [notifs, adv] = await Promise.all([getNotificationsRequest(), getAdvisorAccessRequest()])
      setApiNotifications(notifs)
      setAdvisorAccessEnabled(adv.enabled)
    } catch {
      // Ignore notification fetch failure
    }

    if (currentUser.role === "hod") {
      try {
        setManagedUsers(await listUsersRequest())
      } catch {
        setManagedUsers([])
      }
    } else {
      setManagedUsers([])
    }

    if (currentUser.role === "student") {
      try {
        const [dash, marks] = await Promise.all([getStudentDashboard(), getMarksRequest()])
        setStudentSelfData(dash)
        setApiMarks(marks)
      } catch {
        // Student might not be linked yet
      }
      return
    }

    try {
      const [overview, risk, marks] = await Promise.all([
        getDepartmentOverview(),
        getRiskAnalysis(),
        getMarksRequest(),
      ])
      setOverviewData(overview)
      setRiskItems(risk.students)
      setApiMarks(marks)
    } catch {
      // Fallback gracefully
    }
  }, [attendanceSubject])

  useEffect(() => {
    let active = true
    const init = async () => {
      try {
        const token = getStoredToken()
        if (token) {
          try {
            const me = await getCurrentUser()
            if (!active) return
            setAuthUser(me)
            setRole(apiRoleToUiRole(me.role))
            await loadBackendData(me)
            return
          } catch {
            setStoredToken(null)
          }
        }
        if (active) {
          setAuthUser(null)
          await loadBackendData(null)
        }
      } finally {
        if (active) setAuthChecking(false)
      }
    }
    void init()
    return () => {
      active = false
    }
  }, [loadBackendData])

  useEffect(() => {
    if (page !== "Attendance") return
    let active = true
    getAttendanceRequest({ subject_code: attendanceSubject, session_date: attendanceDate })
      .then((result) => {
        if (!active) return
        if (result.records.length) {
          setAttendance((prev) => ({
            ...prev,
            ...Object.fromEntries(result.records.map((record) => [record.usn, record.present])),
          }))
          setSaved(true)
        } else {
          setSaved(false)
        }
      })
      .catch((error) => {
        if (active) notify(error instanceof Error ? error.message : "Could not load attendance.")
      })
    return () => {
      active = false
    }
  }, [page, attendanceSubject, attendanceDate, notify])

  useEffect(() => {
    if (!studentDetail || !authUser) {
      setDrawerProfile(null)
      return
    }
    let active = true
    getStudentProfile(studentDetail.usn)
      .then((profile) => {
        if (active) setDrawerProfile(profile)
      })
      .catch(() => {
        if (active) setDrawerProfile(null)
      })
    return () => {
      active = false
    }
  }, [studentDetail, authUser])

  const liveStudents: LiveStudentRow[] = useMemo(() => {
    if (!apiStudents.length) return demoStudents
    const riskByUsn = new Map(riskItems.map((r) => [r.usn, r]))
    const demoByUsn = new Map(demoStudents.map((d) => [d.usn, d]))
    return apiStudents.map((s) => {
      const r = riskByUsn.get(s.usn)
      const d = demoByUsn.get(s.usn)
      const att = r?.attendance_pct ?? d?.attendance ?? 0
      const internal = r?.avg_marks_pct ?? d?.internal ?? 0
      const cgpa = r?.avg_marks_pct != null ? pctToCgpa(r.avg_marks_pct) : d?.cgpa ?? 0
      const risk = r ? apiRiskToShort(r.risk_level) : d?.risk ?? "Low"
      return {
        usn: s.usn,
        name: s.full_name,
        email: s.email,
        attendance: Math.round(att),
        internal: Math.round(internal),
        cgpa,
        risk,
        semester: s.semester,
        initials: initialsOf(s.full_name),
        factors: r?.factors,
      }
    })
  }, [apiStudents, riskItems])

  const liveSubjects = useMemo(() => {
    if (!apiSubjects.length) return demoSubjects
    const overviewByCode = new Map((overviewData?.subjects ?? []).map((s) => [s.code, s]))
    const demoByCode = new Map(demoSubjects.map((s) => [s.code, s]))
    return apiSubjects.map((s, idx) => {
      const ov = overviewByCode.get(s.code)
      const dm = demoByCode.get(s.code)
      return {
        code: s.code,
        name: s.name,
        teacher: dm?.teacher ?? "Department Faculty",
        average: Math.round(ov?.average_marks_pct ?? dm?.average ?? 0),
        attendance: Math.round(ov?.attendance_pct ?? dm?.attendance ?? 0),
        color: dm?.color ?? subjectPalette[idx % subjectPalette.length],
      }
    })
  }, [apiSubjects, overviewData])

  const visibleStudents = useMemo(() => {
    let list = liveStudents.filter((s) =>
      `${s.name} ${s.usn}`.toLowerCase().includes(query.toLowerCase()),
    )
    if (riskFilter !== "All risk") list = list.filter((s) => s.risk === riskFilter)
    return [...list].sort((a, b) =>
      sortBy === "name" ? a.name.localeCompare(b.name) : a.attendance - b.attendance,
    )
  }, [liveStudents, query, riskFilter, sortBy])

  const liveTrend = useMemo(() => {
    if (overviewData?.trend?.length) return overviewData.trend
    return performanceTrend.map((p) => ({ label: p.month, average: p.average, attendance: p.attendance }))
  }, [overviewData])

  const liveActivity = useMemo(() => {
    if (overviewData?.recent_activity?.length) return overviewData.recent_activity
    return activity
  }, [overviewData])

  const totalStudentCount = liveStudents.length
  const presentCount = liveStudents.filter((s) => attendance[s.usn]).length
  const currentStudents = visibleStudents.slice(pageIndex * 8, pageIndex * 8 + 8)
  const roleName = role === "HOD" ? "Head of Department" : role
  const greeting =
    role === "Student"
      ? `Good morning, ${studentSelfData?.student.full_name.split(" ")[0] ?? "Ananya"}`
      : role === "Subject Teacher"
        ? "Good morning, Priya"
        : role === "Class Advisor"
          ? "Good morning, Kiran"
          : "Good morning, HOD"

  const riskCounts = useMemo(() => {
    if (overviewData) {
      return {
        Low: overviewData.risk_distribution["Low Risk"] ?? 0,
        Medium: overviewData.risk_distribution["Medium Risk"] ?? 0,
        High: overviewData.risk_distribution["High Risk"] ?? 0,
      }
    }
    return {
      Low: liveStudents.filter((s) => s.risk === "Low").length,
      Medium: liveStudents.filter((s) => s.risk === "Medium").length,
      High: liveStudents.filter((s) => s.risk === "High").length,
    }
  }, [overviewData, liveStudents])

  const atRiskTotal = riskCounts.Medium + riskCounts.High
  const unreadNotifCount = apiNotifications.filter((n) => !n.read).length

  const changePage = (next: string) => {
    setPage(next)
    setMobileNav(false)
    setPageIndex(0)
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginBusy(true)
    try {
      await loginUser(loginEmail.trim(), loginPassword)
      const me = await getCurrentUser()
      setAuthUser(me)
      setRole(apiRoleToUiRole(me.role))
      setPage("Overview")
      setShowLoginModal(false)
      await loadBackendData(me)
      notify(`Signed in as ${me.email} (${apiRoleToUiRole(me.role)}).`)
    } catch (error) {
      notify(error instanceof Error ? error.message : "Sign in failed.")
    } finally {
      setLoginBusy(false)
    }
  }

  const handleLogout = async () => {
    setStoredToken(null)
    setAuthUser(null)
    await loadBackendData(null)
    setPage("Overview")
    notify("Signed out successfully.")
  }

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const created = await createStudentRequest({
        usn: newStudentUsn.trim().toUpperCase(),
        full_name: newStudentName.trim(),
        email: newStudentEmail.trim(),
        semester: newStudentSem,
      })
      setShowAddStudentModal(false)
      setNewStudentUsn("")
      setNewStudentName("")
      setNewStudentEmail("")
      await loadBackendData(authUser)
      notify(`Added student ${created.full_name} (${created.usn}).`)
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not add student.")
    }
  }

  const handleSaveMark = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const savedMark = await saveMarkRequest({
        usn: markUsn,
        subject_code: markSubject,
        assessment_name: markAssessment,
        marks_obtained: Number(markObtained),
        max_marks: Number(markMax),
      })
      setShowAddMarkModal(false)
      await loadBackendData(authUser)
      notify(`Saved ${savedMark.assessment_name} marks for ${savedMark.usn ?? markUsn} (${savedMark.subject_code ?? markSubject}).`)
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save marks.")
    }
  }

  const downloadTemplate = async () => {
    try {
      await downloadAttendanceTemplateRequest()
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not download the template.")
    }
  }

  const handleFile = (file?: File) => {
    if (!file) return
    if (!/\.xlsx$/i.test(file.name)) {
      notify("Please choose an .xlsx file.")
      return
    }
    setUploadFile(file)
    setSelectedFile(file.name)
    setImported(false)
  }

  const saveAttendance = async () => {
    setSavingAttendance(true)
    try {
      const result = await saveAttendanceRequest({
        subject_code: attendanceSubject,
        session_date: attendanceDate,
        records: liveStudents.map((s) => ({ usn: s.usn, present: Boolean(attendance[s.usn]) })),
      })
      setSaved(true)
      setShowConfirm(false)
      notify(`${result.created} attendance records saved to the database.`)
      await loadBackendData(authUser)
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save attendance.")
    } finally {
      setSavingAttendance(false)
    }
  }

  const importSelectedAttendance = async () => {
    if (!uploadFile) return notify("Choose an Excel workbook first.")
    try {
      const result = await importAttendanceRequest({
        subject_code: attendanceSubject,
        session_date: attendanceDate,
        file: uploadFile,
      })
      setImported(false)
      setSelectedFile("")
      setUploadFile(null)
      notify(`${result.created} Excel attendance records saved to the database.`)
      await loadBackendData(authUser)
    } catch (error) {
      notify(error instanceof Error ? error.message : "Excel import failed.")
    }
  }

  if (authChecking) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#f7f8fa",
          padding: 20,
        }}
      >
        <div className="modal-card" style={{ textAlign: "center", maxWidth: 380 }}>
          <div className="brand-mark" style={{ margin: "0 auto 14px", width: 42, height: 42 }}>
            <GraduationCap size={22} strokeWidth={2.3} />
          </div>
          <h2>EduTrack AI</h2>
          <p style={{ marginBottom: 0 }}>Checking your session…</p>
        </div>
      </div>
    )
  }

  if (!authUser) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "linear-gradient(135deg, #172238 0%, #243554 55%, #172238 100%)",
          padding: 20,
        }}
      >
        <form
          className="modal-card"
          style={{ width: "min(440px, 100%)", padding: 28 }}
          onSubmit={handleLogin}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div className="brand-mark" style={{ width: 36, height: 36 }}>
                <GraduationCap size={20} strokeWidth={2.3} />
              </div>
              <div>
                <div style={{ fontSize: 18, fontWeight: 700, color: "#202838", letterSpacing: "-0.4px" }}>
                  edutrack<span style={{ color: "#4d70e8", marginLeft: 2 }}>AI</span>
                </div>
                <div style={{ fontSize: 10, color: "#818b9c" }}>Academic Performance & Risk System</div>
              </div>
            </div>
            <span className={`risk-pill ${apiConnected ? "risk-low" : "risk-high"}`}>
              <i />
              {apiConnected ? "API Online" : "API Offline"}
            </span>
          </div>

          <h2 style={{ fontSize: 18, marginBottom: 6 }}>Sign in to continue</h2>
          <p style={{ marginTop: 4, marginBottom: 14 }}>
            Choose a role below or enter your credentials to access your dashboard.
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
            {[
              ["HOD", "hod@edutrack.demo.invalid"],
              ["Class Advisor", "advisor@edutrack.demo.invalid"],
              ["Subject Teacher", "teacher@edutrack.demo.invalid"],
              ["Student", "ananya.rao@student.edu"],
            ].map(([label, email]) => (
              <button
                key={email}
                type="button"
                className={`button button-small ${loginEmail === email ? "button-primary" : "button-outline"}`}
                onClick={() => {
                  setLoginEmail(email)
                  setLoginPassword("DemoPass123!")
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="form-label" style={{ marginBottom: 10 }}>
            Email address
            <input
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
            />
          </label>
          <label className="form-label">
            Password
            <input
              type="password"
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
            />
          </label>
          <button type="submit" className="button button-primary modal-submit" disabled={loginBusy}>
            <LogIn size={15} /> {loginBusy ? "Signing in…" : "Sign in to dashboard"}
          </button>

          <div className="access-note" style={{ marginTop: 14 }}>
            <ShieldCheck size={14} />
            <span>
              JWT authentication & role-based access control enforced by FastAPI + PostgreSQL.
            </span>
          </div>
        </form>

        {toastMessage && (
          <div className="toast-message">
            <div className="toast-check">
              <Check size={14} />
            </div>
            {toastMessage}
            <button onClick={() => setToastMessage("")} aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="app-frame">
      <aside className={`sidebar ${collapsed ? "sidebar-collapsed" : ""} ${mobileNav ? "sidebar-mobile-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
            <GraduationCap size={19} strokeWidth={2.3} />
          </div>
          {!collapsed && (
            <div className="brand-name">
              edutrack<span>AI</span>
            </div>
          )}
          <button className="sidebar-toggle" aria-label="Collapse sidebar" onClick={() => setCollapsed(!collapsed)}>
            <ChevronLeft size={16} />
          </button>
        </div>
        {!collapsed && (
          <div className="workspace-switch">
            <div className="workspace-avatar">C</div>
            <div className="workspace-copy">
              <strong>Computer Science</strong>
              <span>Academic year 2026–27</span>
            </div>
            <ChevronsUpDown size={15} />
          </div>
        )}
        <div className="nav-label">WORKSPACE</div>
        <nav className="nav-list" aria-label="Main navigation">
          {navItems
            .filter(
              (item) =>
                role !== "Student" ||
                ["Overview", "Attendance", "Internal Marks", "Analytics", "Notifications"].includes(item.name),
            )
            .map((item) => (
              <button
                key={item.name}
                onClick={() => changePage(item.name)}
                className={`nav-item ${page === item.name ? "nav-active" : ""}`}
                title={collapsed ? item.name : undefined}
              >
                <item.icon size={17} strokeWidth={1.8} />
                <span>{item.name}</span>
                {item.name === "Academic Risk" && !collapsed && (
                  <span className="nav-count">{atRiskTotal}</span>
                )}
              </button>
            ))}
        </nav>
        {!collapsed && (
          <>
            <div className="nav-label nav-label-bottom">MANAGE</div>
            <button className={`nav-item ${page === "Settings" ? "nav-active" : ""}`} onClick={() => changePage("Settings")}>
              <Settings size={17} />
              <span>Settings</span>
            </button>
          </>
        )}
        <div className="sidebar-spacer" />
        {!collapsed && (
          <div className="sidebar-help">
            <div className="help-icon">
              <CircleHelp size={16} />
            </div>
            <div>
              <strong>{authUser ? "Authenticated" : "Demo Preview"}</strong>
              <span>{authUser ? authUser.email : "Sign in for live analytics"}</span>
            </div>
            <ArrowRight size={14} />
          </div>
        )}
        <div className="sidebar-profile">
          <div className="avatar avatar-dark">
            {role === "Student" ? "AR" : role === "Subject Teacher" ? "PN" : "RK"}
          </div>
          {!collapsed && (
            <>
              <div className="profile-copy">
                <strong>
                  {authUser
                    ? authUser.email.split("@")[0]
                    : role === "Student"
                      ? "Ananya Rao"
                      : role === "Subject Teacher"
                        ? "Dr. Priya Nair"
                        : "Rohan Kumar"}
                </strong>
                <span>{roleName}</span>
              </div>
              <button
                className="icon-button profile-more"
                aria-label={authUser ? "Sign out" : "Sign in"}
                onClick={() => (authUser ? void handleLogout() : setShowLoginModal(true))}
              >
                {authUser ? <LogOut size={16} /> : <LogIn size={16} />}
              </button>
            </>
          )}
        </div>
      </aside>

      <section className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setMobileNav(!mobileNav)}>
              <Menu size={19} />
            </button>
            <div className="breadcrumbs">
              <span>EduTrack</span>
              <span className="crumb-slash">/</span>
              <strong>{page}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            {authUser ? (
              <button className="button button-outline button-small" onClick={() => void handleLogout()}>
                <LogOut size={13} /> {role} · Sign out
              </button>
            ) : (
              <>
                <div className="role-switch">
                  <span>View as</span>
                  <select
                    aria-label="Choose demo role"
                    value={role}
                    onChange={(e) => {
                      setRole(e.target.value as Role)
                      setPage("Overview")
                    }}
                  >
                    <option>HOD</option>
                    <option>Class Advisor</option>
                    <option>Subject Teacher</option>
                    <option>Student</option>
                  </select>
                  <ChevronDown size={13} />
                </div>
                <button className="button button-primary button-small" onClick={() => setShowLoginModal(true)}>
                  <LogIn size={13} /> Sign in
                </button>
              </>
            )}
            <button className="top-search" onClick={() => document.getElementById("student-search")?.focus()}>
              <Search size={15} />
              <span>Search anything...</span>
              <kbd>⌘ K</kbd>
            </button>
            <div className="notification-wrap">
              <button
                className="icon-button notification-button"
                aria-label="Notifications"
                onClick={() => setNotificationOpen(!notificationOpen)}
              >
                <Bell size={18} />
                {(unreadNotifCount > 0 || !authUser) && <i />}
              </button>
              {notificationOpen && (
                <div className="notification-popover">
                  <div className="popover-heading">
                    <strong>Notifications</strong>
                    <button onClick={() => setNotificationOpen(false)} aria-label="Close">
                      <X size={15} />
                    </button>
                  </div>
                  {authUser && apiNotifications.length > 0 ? (
                    apiNotifications.slice(0, 3).map((n) => (
                      <div className="popover-note" key={n.id}>
                        <span className={`notice-dot ${n.read ? "notice-blue" : "notice-red"}`} />
                        <div>
                          <strong>{n.title}</strong>
                          <small>{n.body}</small>
                        </div>
                      </div>
                    ))
                  ) : (
                    <>
                      <div className="popover-note">
                        <span className="notice-dot notice-red" />
                        <div>
                          <strong>Attendance below 85%</strong>
                          <small>Aarav Sharma · Data Mining · 12 min ago</small>
                        </div>
                      </div>
                      <div className="popover-note">
                        <span className="notice-dot notice-blue" />
                        <div>
                          <strong>Marks uploaded</strong>
                          <small>Cloud Computing · 3 hrs ago</small>
                        </div>
                      </div>
                    </>
                  )}
                  <button
                    className="popover-link"
                    onClick={() => {
                      changePage("Notifications")
                      setNotificationOpen(false)
                    }}
                  >
                    View all notifications <ArrowRight size={13} />
                  </button>
                </div>
              )}
            </div>
            <div className="avatar avatar-top">
              {role === "Student" ? "AR" : role === "Subject Teacher" ? "PN" : "RK"}
            </div>
          </div>
        </header>

        <main className="content-area">
          {page === "Overview" && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">
                    <span className="eyebrow-dot" />
                    ACADEMIC YEAR 2026–27 <span className="eyebrow-separator">·</span> SEMESTER 5
                  </div>
                  <h1>
                    {greeting}
                    <span className="wave">,</span>
                  </h1>
                  <p>
                    {role === "Student"
                      ? "Here’s your academic progress at a glance."
                      : "Here’s an overview of your department’s academic performance."}
                  </p>
                </div>
                <button className="button button-outline date-button">
                  <CalendarCheck2 size={15} /> Last 30 days <ChevronDown size={14} />
                </button>
              </div>
              {role === "Student" ? (
                <StudentOverview
                  profile={studentSelfData}
                  calcCredits={calcCredits}
                  setCalcCredits={setCalcCredits}
                  calcGrades={calcGrades}
                  setCalcGrades={setCalcGrades}
                  subjects={liveSubjects}
                />
              ) : (
                <>
                  <section className="metrics-grid" aria-label="Academic metrics">
                    <MetricCard
                      icon={<Users size={18} />}
                      label="Total students"
                      value={String(overviewData?.total_students ?? totalStudentCount)}
                      trend={overviewData ? "Synced with PostgreSQL" : "4 new this semester"}
                      trendKind="neutral"
                      tone="blue"
                    />
                    <MetricCard
                      icon={<GraduationCap size={19} />}
                      label="Class average CGPA"
                      value={(overviewData?.class_average_cgpa ?? 7.82).toFixed(2)}
                      trend={overviewData ? `Avg marks ${overviewData.average_marks_pct}%` : "0.24 from last semester"}
                      trendKind="positive"
                      tone="purple"
                    />
                    <MetricCard
                      icon={<CalendarCheck2 size={18} />}
                      label="Attendance alerts"
                      value={String(overviewData?.attendance_alerts ?? 4).padStart(2, "0")}
                      trend="Subject records below 85%"
                      trendKind="negative"
                      tone="amber"
                    />
                    <MetricCard
                      icon={<ShieldCheck size={18} />}
                      label="Students at risk"
                      value={String(atRiskTotal).padStart(2, "0")}
                      trend={`${riskCounts.High} high · ${riskCounts.Medium} medium risk`}
                      trendKind="negative"
                      tone="red"
                    />
                  </section>
                  <section className="dashboard-grid">
                    <div className="panel performance-panel">
                      <div className="panel-heading">
                        <div>
                          <h2>Academic performance</h2>
                          <p>Class average across the semester</p>
                        </div>
                        <button className="select-like">
                          This semester <ChevronDown size={13} />
                        </button>
                      </div>
                      <div className="chart-summary">
                        <strong>
                          {overviewData?.average_marks_pct ?? 72.4}
                          <span>%</span>
                        </strong>
                        <span className="chart-up">
                          <ArrowUpRight size={14} /> {overviewData ? `${overviewData.average_attendance_pct}% att.` : "6.2%"}
                        </span>
                        <small>{overviewData ? "live internal average" : "vs. previous semester"}</small>
                      </div>
                      <div className="performance-chart">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={liveTrend} margin={{ top: 10, right: 5, left: -22, bottom: 0 }}>
                            <defs>
                              <linearGradient id="fillPerformance" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#5279ef" stopOpacity={0.16} />
                                <stop offset="95%" stopColor="#5279ef" stopOpacity={0.01} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid vertical={false} stroke="#eef0f4" strokeDasharray="3 4" />
                            <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 11 }} dy={10} />
                            <YAxis
                              axisLine={false}
                              tickLine={false}
                              tick={{ fill: "#98a1b2", fontSize: 11 }}
                              domain={[50, 100]}
                              ticks={[50, 60, 70, 80, 90, 100]}
                            />
                            <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #eaedf2", fontSize: 12 }} />
                            <Area
                              type="monotone"
                              dataKey="average"
                              stroke="#5279ef"
                              strokeWidth={2.5}
                              fill="url(#fillPerformance)"
                              activeDot={{ r: 5, fill: "#5279ef", stroke: "#fff", strokeWidth: 2 }}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="chart-legend">
                        <span>
                          <i className="legend-blue" /> Class average
                        </span>
                        <span className="chart-legend-muted">Out of 100</span>
                      </div>
                    </div>
                    <div className="panel risk-panel">
                      <div className="panel-heading">
                        <div>
                          <h2>Academic risk</h2>
                          <p>Student distribution by risk level</p>
                        </div>
                        <button className="icon-button">
                          <MoreHorizontal size={18} />
                        </button>
                      </div>
                      <div className="risk-chart-wrap">
                        <div className="risk-chart">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={[
                                  { name: "Low risk", value: riskCounts.Low, color: "#43b58e" },
                                  { name: "Medium risk", value: riskCounts.Medium, color: "#efb649" },
                                  { name: "High risk", value: riskCounts.High, color: "#e67570" },
                                ]}
                                dataKey="value"
                                innerRadius={56}
                                outerRadius={76}
                                paddingAngle={3}
                                stroke="none"
                                startAngle={90}
                                endAngle={-270}
                              >
                                {[{ color: "#43b58e" }, { color: "#efb649" }, { color: "#e67570" }].map((item, i) => (
                                  <Cell key={i} fill={item.color} />
                                ))}
                              </Pie>
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                        <div className="risk-center">
                          <strong>{overviewData?.total_students ?? totalStudentCount}</strong>
                          <span>students</span>
                        </div>
                      </div>
                      <div className="risk-legend">
                        <div>
                          <span>
                            <i className="risk-dot" style={{ background: "#43b58e" }} />
                            Low risk
                          </span>
                          <strong>{String(riskCounts.Low).padStart(2, "0")}</strong>
                        </div>
                        <div>
                          <span>
                            <i className="risk-dot" style={{ background: "#efb649" }} />
                            Medium
                          </span>
                          <strong>{String(riskCounts.Medium).padStart(2, "0")}</strong>
                        </div>
                        <div>
                          <span>
                            <i className="risk-dot" style={{ background: "#e67570" }} />
                            High risk
                          </span>
                          <strong>{String(riskCounts.High).padStart(2, "0")}</strong>
                        </div>
                      </div>
                      <button className="text-link" onClick={() => changePage("Academic Risk")}>
                        View risk analysis <ArrowRight size={14} />
                      </button>
                    </div>
                  </section>
                  <section className="dashboard-grid lower-grid">
                    <div className="panel subject-panel">
                      <div className="panel-heading">
                        <div>
                          <h2>Subject performance</h2>
                          <p>Average internal assessment score by subject</p>
                        </div>
                        <button className="text-link" onClick={() => changePage("Analytics")}>
                          View analytics <ArrowRight size={14} />
                        </button>
                      </div>
                      <div className="subject-chart">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={liveSubjects} margin={{ top: 8, right: 12, left: -24, bottom: 0 }} barSize={26}>
                            <CartesianGrid vertical={false} stroke="#eef0f4" strokeDasharray="3 4" />
                            <XAxis dataKey="code" axisLine={false} tickLine={false} tick={{ fill: "#8791a2", fontSize: 10 }} dy={8} />
                            <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 10 }} />
                            <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #eaedf2", fontSize: 12 }} />
                            <Bar dataKey="average" radius={[5, 5, 0, 0]}>
                              {liveSubjects.map((s) => (
                                <Cell key={s.code} fill={s.color} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="subject-rows">
                        {liveSubjects.slice(0, 3).map((s) => (
                          <div className="subject-row" key={s.code}>
                            <span className="subject-color" style={{ background: s.color }} />
                            <strong>{s.name}</strong>
                            <span>{s.code}</span>
                            <b>{s.average}%</b>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="panel activity-panel">
                      <div className="panel-heading">
                        <div>
                          <h2>Recent activity</h2>
                          <p>Latest updates from your department</p>
                        </div>
                        <button className="icon-button">
                          <MoreHorizontal size={18} />
                        </button>
                      </div>
                      <div className="activity-list">
                        {liveActivity.map((item, idx) => (
                          <div className="activity-item" key={`${item.title}-${idx}`}>
                            <div className={`activity-icon activity-${item.type}`}>
                              {item.type === "upload" ? (
                                <CloudUpload size={15} />
                              ) : item.type === "alert" ? (
                                <AlertTriangle size={15} />
                              ) : item.type === "marks" ? (
                                <ClipboardList size={15} />
                              ) : (
                                <Activity size={15} />
                              )}
                            </div>
                            <div className="activity-copy">
                              <strong>{item.title}</strong>
                              <span>{item.detail}</span>
                            </div>
                            <time>{item.time}</time>
                          </div>
                        ))}
                      </div>
                      <button className="activity-footer" onClick={() => changePage("Notifications")}>
                        View all activity <ArrowRight size={14} />
                      </button>
                    </div>
                  </section>
                  <section className="panel student-panel">
                    <div className="panel-heading student-panel-heading">
                      <div>
                        <h2>Student overview</h2>
                        <p>Monitor student progress and academic standing</p>
                      </div>
                      <button className="button button-outline button-small" onClick={() => changePage("Students")}>
                        <Users size={14} /> All students <ArrowRight size={14} />
                      </button>
                    </div>
                    <div className="table-controls">
                      <div className="search-field">
                        <Search size={15} />
                        <input
                          id="student-search"
                          placeholder="Search by name or USN..."
                          value={query}
                          onChange={(e) => {
                            setQuery(e.target.value)
                            setPageIndex(0)
                          }}
                        />
                      </div>
                      <select
                        className="filter-select"
                        aria-label="Filter by risk"
                        value={riskFilter}
                        onChange={(e) => {
                          setRiskFilter(e.target.value)
                          setPageIndex(0)
                        }}
                      >
                        <option>All risk</option>
                        <option>High</option>
                        <option>Medium</option>
                        <option>Low</option>
                      </select>
                      <button
                        className="button button-outline button-small"
                        onClick={() => setSortBy(sortBy === "name" ? "attendance" : "name")}
                      >
                        <SlidersHorizontal size={14} /> Sort: {sortBy === "name" ? "Name" : "Attendance"}
                      </button>
                      <button className="icon-button filter-icon" aria-label="More filters">
                        <Filter size={15} />
                      </button>
                    </div>
                    <StudentTable list={currentStudents} onSelect={setStudentDetail} />
                  </section>
                </>
              )}
            </>
          )}

          {page === "Attendance" && (
            <AttendancePage
              students={liveStudents}
              subjects={liveSubjects}
              attendanceSubject={attendanceSubject}
              setAttendanceSubject={setAttendanceSubject}
              attendanceDate={attendanceDate}
              setAttendanceDate={setAttendanceDate}
              importSelectedAttendance={importSelectedAttendance}
              attendanceMode={attendanceMode}
              setAttendanceMode={setAttendanceMode}
              attendance={attendance}
              setAttendance={setAttendance}
              presentCount={presentCount}
              selectedFile={selectedFile}
              handleFile={handleFile}
              downloadTemplate={downloadTemplate}
              imported={imported}
              saved={saved}
              savingAttendance={savingAttendance}
              setShowConfirm={setShowConfirm}
              notify={notify}
            />
          )}

          {page === "Students" && (
            <>
              <PageIntro
                title="Students"
                subtitle="Manage student records and track academic progress."
                action={
                  role !== "Student" ? (
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        className="button button-outline"
                        onClick={() => {
                          if (!authUser) {
                            notify("Sign in as HOD, Class Advisor, or Subject Teacher to upload students.")
                            setShowLoginModal(true)
                            return
                          }
                          setStudentImportFile(null)
                          setShowImportStudentsModal(true)
                        }}
                      >
                        <FileSpreadsheet size={15} /> Bulk upload (.xlsx)
                      </button>
                      <button
                        className="button button-primary"
                        onClick={() => {
                          if (!authUser) {
                            notify("Sign in as HOD, Class Advisor, or Subject Teacher to add students.")
                            setShowLoginModal(true)
                            return
                          }
                          setShowAddStudentModal(true)
                        }}
                      >
                        <Plus size={15} /> Add student
                      </button>
                    </div>
                  ) : undefined
                }
              />
              <section className="panel student-panel directory-panel">
                <div className="table-controls">
                  <div className="search-field">
                    <Search size={15} />
                    <input
                      placeholder="Search by name or USN..."
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value)
                        setPageIndex(0)
                      }}
                    />
                  </div>
                  <select
                    className="filter-select"
                    value={riskFilter}
                    onChange={(e) => {
                      setRiskFilter(e.target.value)
                      setPageIndex(0)
                    }}
                  >
                    <option>All risk</option>
                    <option>High</option>
                    <option>Medium</option>
                    <option>Low</option>
                  </select>
                  <button
                    className="button button-outline button-small"
                    onClick={() => setSortBy(sortBy === "name" ? "attendance" : "name")}
                  >
                    <Filter size={14} /> Sort: {sortBy === "name" ? "Name" : "Attendance"}
                  </button>
                </div>
                <StudentTable list={visibleStudents.slice(pageIndex * 12, pageIndex * 12 + 12)} onSelect={setStudentDetail} />
                <Pagination pageIndex={pageIndex} totalPages={Math.ceil(visibleStudents.length / 12)} onChange={setPageIndex} />
              </section>
            </>
          )}

          {page === "Internal Marks" && (
            <MarksPage
              students={liveStudents}
              subjects={liveSubjects}
              apiMarks={apiMarks}
              authenticated={Boolean(authUser)}
              role={role}
              onOpenEnterMarks={() => {
                if (!authUser) {
                  notify("Sign in as faculty or HOD to enter internal marks.")
                  setShowLoginModal(true)
                  return
                }
                if (liveStudents.length) setMarkUsn(liveStudents[0].usn)
                if (liveSubjects.length) setMarkSubject(liveSubjects[0].code)
                setShowAddMarkModal(true)
              }}
              onImportMarks={async (subjectCode, assessmentName, file) => {
                if (!authUser) {
                  notify("Sign in as faculty or HOD to upload internal marks.")
                  setShowLoginModal(true)
                  return
                }
                try {
                  const res = await importMarksRequest({
                    subject_code: subjectCode,
                    assessment_name: assessmentName,
                    file,
                  })
                  await loadBackendData(authUser)
                  notify(
                    `Imported ${res.created} new and updated ${res.updated} marks for ${res.subject_code} (${res.assessment_name}).`,
                  )
                } catch (error) {
                  notify(error instanceof Error ? error.message : "Marks Excel import failed.")
                }
              }}
              notify={notify}
            />
          )}

          {page === "Academic Risk" && (
            <RiskPage
              students={liveStudents}
              counts={riskCounts}
              liveRisk={Boolean(authUser && riskItems.length > 0)}
              classifierVersion={riskItems[0]?.classifier}
              onRecompute={
                authUser && role !== "Student"
                  ? async () => {
                      try {
                        const res = await recomputeRiskRequest()
                        await loadBackendData(authUser)
                        notify(
                          `ML risk recomputed & saved for ${res.persisted} students (${res.alerts_created} alerts).`,
                        )
                      } catch (error) {
                        notify(error instanceof Error ? error.message : "Could not recompute risk.")
                      }
                    }
                  : undefined
              }
              onSelect={setStudentDetail}
            />
          )}

          {page === "Analytics" && (
            <AnalyticsPage overview={overviewData} trend={liveTrend} subjects={liveSubjects} atRiskCount={atRiskTotal} />
          )}

          {page === "Reports" && (
            <ReportsPage subjects={liveSubjects} authenticated={Boolean(authUser)} notify={notify} />
          )}

          {page === "Notifications" && (
            <NotificationsPage
              notifications={apiNotifications}
              authenticated={Boolean(authUser)}
              onMarkAllRead={async () => {
                try {
                  const res = await markAllNotificationsRead()
                  await loadBackendData(authUser)
                  notify(`Marked ${res.updated} notifications as read.`)
                } catch (error) {
                  notify(error instanceof Error ? error.message : "Could not update notifications.")
                }
              }}
            />
          )}

          {page === "Settings" && (
            <SettingsPage
              role={role}
              apiConnected={apiConnected}
              authUser={authUser}
              advisorAccessEnabled={advisorAccessEnabled}
              managedUsers={managedUsers}
              onToggleAdvisorAccess={async (next) => {
                try {
                  const res = await setAdvisorAccessRequest(next)
                  setAdvisorAccessEnabled(res.enabled)
                  notify(`Class Advisor access ${res.enabled ? "enabled" : "disabled"}.`)
                } catch (error) {
                  notify(error instanceof Error ? error.message : "Could not update advisor access.")
                }
              }}
              onOpenAddSubject={() => setShowAddSubjectModal(true)}
              onOpenRegisterUser={() => setShowRegisterUserModal(true)}
              onOpenLogin={() => setShowLoginModal(true)}
            />
          )}
        </main>

        <footer className="app-footer">
          <span>© 2026 EduTrack AI</span>
          <span>
            <span
              className="mock-indicator"
              style={{ background: authUser && apiConnected ? "#43b58e" : "#e5ad51" }}
            />{" "}
            {authUser && apiConnected
              ? "Connected to FastAPI + PostgreSQL"
              : apiConnected
                ? "FastAPI connected · Sign in for live analytics & marks"
                : "Demo preview · Start FastAPI on port 8000 for live writes"}
          </span>
          <button onClick={() => notify("EduTrack AI · Academic Performance System")}>
            Help & feedback <ArrowRight size={12} />
          </button>
        </footer>
      </section>

      {showConfirm && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowConfirm(false)
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
            <button className="modal-close" onClick={() => setShowConfirm(false)} aria-label="Close">
              <X size={17} />
            </button>
            <div className="modal-symbol">
              <CalendarCheck2 size={21} />
            </div>
            <h2 id="confirm-title">Confirm attendance</h2>
            <p>
              You’re about to save attendance for{" "}
              <strong>{liveSubjects.find((subject) => subject.code === attendanceSubject)?.name ?? attendanceSubject}</strong>{" "}
              on {attendanceDate}.
            </p>
            <div className="confirm-stats">
              <div>
                <strong>{presentCount}</strong>
                <span>Present</span>
              </div>
              <div>
                <strong>{totalStudentCount - presentCount}</strong>
                <span>Absent</span>
              </div>
              <div>
                <strong>{totalStudentCount}</strong>
                <span>Total</span>
              </div>
            </div>
            <div className="confirm-note">
              <AlertTriangle size={15} /> The API will create these records once. Existing records for this session cannot be overwritten.
            </div>
            <button className="button button-primary modal-submit" onClick={saveAttendance} disabled={savingAttendance}>
              <Check size={15} /> {savingAttendance ? "Saving…" : "Confirm and save"}
            </button>
          </div>
        </div>
      )}

      {showLoginModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowLoginModal(false)
          }}
        >
          <form className="modal-card" role="dialog" aria-modal="true" aria-labelledby="login-title" onSubmit={handleLogin}>
            <button type="button" className="modal-close" onClick={() => setShowLoginModal(false)} aria-label="Close">
              <X size={17} />
            </button>
            <div className="modal-symbol">
              <LogIn size={21} />
            </div>
            <h2 id="login-title">Sign in to EduTrack AI</h2>
            <p>Authenticate with JWT to access live marks, analytics, risk analysis, and student CRUD.</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
              {[
                ["HOD", "hod@edutrack.demo.invalid"],
                ["Advisor", "advisor@edutrack.demo.invalid"],
                ["Teacher", "teacher@edutrack.demo.invalid"],
                ["Student", "ananya.rao@student.edu"],
              ].map(([label, email]) => (
                <button
                  key={email}
                  type="button"
                  className="button button-outline button-small"
                  onClick={() => {
                    setLoginEmail(email)
                    setLoginPassword("DemoPass123!")
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Email
              <input type="email" required value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} />
            </label>
            <label className="form-label">
              Password
              <input type="password" required value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} />
            </label>
            <button type="submit" className="button button-primary modal-submit" disabled={loginBusy}>
              <Check size={15} /> {loginBusy ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </div>
      )}

      {showAddStudentModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowAddStudentModal(false)
          }}
        >
          <form className="modal-card" role="dialog" aria-modal="true" onSubmit={handleAddStudent}>
            <button type="button" className="modal-close" onClick={() => setShowAddStudentModal(false)} aria-label="Close">
              <X size={17} />
            </button>
            <div className="modal-symbol">
              <Users size={21} />
            </div>
            <h2>Add student</h2>
            <p>Create a new active student record in PostgreSQL.</p>
            <label className="form-label" style={{ marginBottom: 10 }}>
              USN
              <input required placeholder="4AD23CS059" value={newStudentUsn} onChange={(e) => setNewStudentUsn(e.target.value)} />
            </label>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Full name
              <input required placeholder="Student Name" value={newStudentName} onChange={(e) => setNewStudentName(e.target.value)} />
            </label>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Email
              <input type="email" required placeholder="name@student.edu" value={newStudentEmail} onChange={(e) => setNewStudentEmail(e.target.value)} />
            </label>
            <label className="form-label">
              Semester
              <input type="number" min={1} max={12} required value={newStudentSem} onChange={(e) => setNewStudentSem(Number(e.target.value))} />
            </label>
            <button type="submit" className="button button-primary modal-submit">
              <Plus size={15} /> Save student
            </button>
          </form>
        </div>
      )}

      {showImportStudentsModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowImportStudentsModal(false)
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true">
            <button
              type="button"
              className="modal-close"
              onClick={() => setShowImportStudentsModal(false)}
              aria-label="Close"
            >
              <X size={17} />
            </button>
            <div className="modal-symbol">
              <FileSpreadsheet size={21} />
            </div>
            <h2>Import students (.xlsx)</h2>
            <p>Upload an Excel workbook with columns: USN, Full Name, Email, Semester.</p>
            <button
              type="button"
              className="template-link"
              onClick={() =>
                void downloadStudentsTemplateRequest().catch((error) =>
                  notify(error instanceof Error ? error.message : "Could not download template."),
                )
              }
            >
              <Download size={14} /> Download students template
            </button>
            <label className="dropzone" style={{ height: 112 }}>
              <input
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file && !/\.xlsx$/i.test(file.name)) {
                    notify("Please choose an .xlsx file.")
                    return
                  }
                  setStudentImportFile(file ?? null)
                }}
              />
              <span className="upload-icon">
                <CloudUpload size={20} />
              </span>
              {studentImportFile ? (
                <>
                  <strong>{studentImportFile.name}</strong>
                  <span>Click to replace file</span>
                </>
              ) : (
                <>
                  <strong>Choose .xlsx workbook</strong>
                  <span>USNs already in PostgreSQL are skipped safely</span>
                </>
              )}
            </label>
            <button
              type="button"
              className="button button-primary modal-submit"
              disabled={!studentImportFile || importingStudents}
              onClick={async () => {
                if (!studentImportFile) return
                setImportingStudents(true)
                try {
                  const res = await importStudentsRequest(studentImportFile)
                  setShowImportStudentsModal(false)
                  setStudentImportFile(null)
                  await loadBackendData(authUser)
                  notify(`Imported ${res.created} students (${res.skipped} existing skipped).`)
                } catch (error) {
                  notify(error instanceof Error ? error.message : "Student import failed.")
                } finally {
                  setImportingStudents(false)
                }
              }}
            >
              <Check size={15} /> {importingStudents ? "Importing…" : "Import students"}
            </button>
          </div>
        </div>
      )}

      {showAddMarkModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowAddMarkModal(false)
          }}
        >
          <form className="modal-card" role="dialog" aria-modal="true" onSubmit={handleSaveMark}>
            <button type="button" className="modal-close" onClick={() => setShowAddMarkModal(false)} aria-label="Close">
              <X size={17} />
            </button>
            <div className="modal-symbol">
              <ClipboardList size={21} />
            </div>
            <h2>Enter internal marks</h2>
            <p>Upsert marks for a student, subject, and internal assessment.</p>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Student
              <select value={markUsn} onChange={(e) => setMarkUsn(e.target.value)}>
                {liveStudents.map((s) => (
                  <option key={s.usn} value={s.usn}>
                    {s.usn} · {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Subject
              <select value={markSubject} onChange={(e) => setMarkSubject(e.target.value)}>
                {liveSubjects.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Assessment
              <select value={markAssessment} onChange={(e) => setMarkAssessment(e.target.value)}>
                <option value="IA 1">IA 1</option>
                <option value="IA 2">IA 2</option>
                <option value="IA 3">IA 3</option>
              </select>
            </label>
            <div className="upload-field-grid">
              <label className="form-label">
                Marks obtained
                <input type="number" min={0} step="0.5" required value={markObtained} onChange={(e) => setMarkObtained(e.target.value)} />
              </label>
              <label className="form-label">
                Max marks
                <input type="number" min={1} step="0.5" required value={markMax} onChange={(e) => setMarkMax(e.target.value)} />
              </label>
            </div>
            <button type="submit" className="button button-primary modal-submit">
              <Check size={15} /> Save marks
            </button>
          </form>
        </div>
      )}

      {showAddSubjectModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowAddSubjectModal(false)
          }}
        >
          <form
            className="modal-card"
            role="dialog"
            aria-modal="true"
            onSubmit={async (e) => {
              e.preventDefault()
              try {
                const subj = await createSubjectRequest({
                  code: newSubjectCode.trim().toUpperCase(),
                  name: newSubjectName.trim(),
                  semester: newSubjectSem,
                })
                setShowAddSubjectModal(false)
                setNewSubjectCode("")
                setNewSubjectName("")
                await loadBackendData(authUser)
                notify(`Created subject ${subj.code} · ${subj.name}.`)
              } catch (error) {
                notify(error instanceof Error ? error.message : "Could not create subject.")
              }
            }}
          >
            <button type="button" className="modal-close" onClick={() => setShowAddSubjectModal(false)} aria-label="Close">
              <X size={17} />
            </button>
            <div className="modal-symbol">
              <ClipboardList size={21} />
            </div>
            <h2>Add subject</h2>
            <p>Add a new course to the department catalog (HOD only).</p>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Subject code
              <input required placeholder="CS506" value={newSubjectCode} onChange={(e) => setNewSubjectCode(e.target.value)} />
            </label>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Subject name
              <input required placeholder="Artificial Intelligence" value={newSubjectName} onChange={(e) => setNewSubjectName(e.target.value)} />
            </label>
            <label className="form-label">
              Semester
              <input type="number" min={1} max={12} required value={newSubjectSem} onChange={(e) => setNewSubjectSem(Number(e.target.value))} />
            </label>
            <button type="submit" className="button button-primary modal-submit">
              <Plus size={15} /> Create subject
            </button>
          </form>
        </div>
      )}

      {showRegisterUserModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowRegisterUserModal(false)
          }}
        >
          <form
            className="modal-card"
            role="dialog"
            aria-modal="true"
            onSubmit={async (e) => {
              e.preventDefault()
              try {
                const user = await registerUserRequest({
                  email: newUserEmail.trim(),
                  password: newUserPassword,
                  role: newUserRole,
                })
                setShowRegisterUserModal(false)
                setNewUserEmail("")
                setNewUserPassword("")
                await loadBackendData(authUser)
                notify(`Created ${user.role} account for ${user.email}.`)
              } catch (error) {
                notify(error instanceof Error ? error.message : "Could not create user.")
              }
            }}
          >
            <button type="button" className="modal-close" onClick={() => setShowRegisterUserModal(false)} aria-label="Close">
              <X size={17} />
            </button>
            <div className="modal-symbol">
              <Users size={21} />
            </div>
            <h2>Create user account</h2>
            <p>Provision a new authenticated user (HOD only).</p>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Email
              <input type="email" required placeholder="faculty@college.edu" value={newUserEmail} onChange={(e) => setNewUserEmail(e.target.value)} />
            </label>
            <label className="form-label" style={{ marginBottom: 10 }}>
              Password
              <input type="password" minLength={6} required placeholder="Minimum 6 characters" value={newUserPassword} onChange={(e) => setNewUserPassword(e.target.value)} />
            </label>
            <label className="form-label">
              Role
              <select value={newUserRole} onChange={(e) => setNewUserRole(e.target.value as ApiRole)}>
                <option value="teacher">Teacher</option>
                <option value="advisor">Class Advisor</option>
                <option value="student">Student</option>
                <option value="hod">HOD</option>
              </select>
            </label>
            <button type="submit" className="button button-primary modal-submit">
              <Check size={15} /> Create account
            </button>
          </form>
        </div>
      )}

      {studentDetail && (
        <StudentDrawer
          student={studentDetail}
          liveProfile={drawerProfile}
          subjects={liveSubjects}
          canEdit={Boolean(authUser && role !== "Student")}
          canDelete={Boolean(authUser && role === "HOD")}
          onUpdateStudent={async (usn, patch) => {
            try {
              await updateStudentRequest(usn, patch)
              await loadBackendData(authUser)
              const refreshed = await getStudentProfile(usn)
              setDrawerProfile(refreshed)
              setStudentDetail((prev) =>
                prev
                  ? {
                      ...prev,
                      name: refreshed.student.full_name,
                      email: refreshed.student.email,
                      semester: refreshed.student.semester,
                      initials: initialsOf(refreshed.student.full_name),
                    }
                  : null,
              )
              notify(`Updated student ${usn}.`)
            } catch (error) {
              notify(error instanceof Error ? error.message : "Could not update student.")
            }
          }}
          onDeleteStudent={async (usn) => {
            try {
              await deleteStudentRequest(usn)
              setStudentDetail(null)
              await loadBackendData(authUser)
              notify(`Deactivated student ${usn}.`)
            } catch (error) {
              notify(error instanceof Error ? error.message : "Could not deactivate student.")
            }
          }}
          close={() => setStudentDetail(null)}
        />
      )}

      {toastMessage && (
        <div className="toast-message">
          <div className="toast-check">
            <Check size={14} />
          </div>
          {toastMessage}
          <button onClick={() => setToastMessage("")} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  )
}

function MetricCard({
  icon,
  label,
  value,
  trend,
  trendKind,
  tone,
}: {
  icon: React.ReactNode
  label: string
  value: string
  trend: string
  trendKind: string
  tone: string
}) {
  return (
    <div className="metric-card">
      <div className="metric-top">
        <div className={`metric-icon metric-${tone}`}>{icon}</div>
        <button className="icon-button metric-more" aria-label={`${label} details`}>
          <MoreHorizontal size={17} />
        </button>
      </div>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      <div className={`metric-trend trend-${trendKind}`}>
        {trendKind === "positive" ? (
          <ArrowUpRight size={13} />
        ) : trendKind === "negative" ? (
          <ArrowDownRight size={13} />
        ) : (
          <span className="trend-dot" />
        )}
        {trend}
      </div>
    </div>
  )
}

function PageIntro({ title, subtitle, action }: { title: string; subtitle: string; action?: React.ReactNode }) {
  return (
    <div className="page-heading secondary-heading">
      <div>
        <div className="eyebrow">
          <span className="eyebrow-dot" />
          ACADEMIC YEAR 2026–27
        </div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {action}
    </div>
  )
}

function StudentTable({ list, onSelect }: { list: LiveStudentRow[]; onSelect: (student: LiveStudentRow) => void }) {
  return (
    <div className="table-scroll">
      <table className="student-table">
        <thead>
          <tr>
            <th>STUDENT</th>
            <th>USN</th>
            <th>ATTENDANCE</th>
            <th>INTERNAL AVG.</th>
            <th>CGPA</th>
            <th>ACADEMIC RISK</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((s) => (
            <tr key={s.usn} onClick={() => onSelect(s)} className="clickable-row">
              <td>
                <div className="student-cell">
                  <span className={`avatar avatar-student avatar-color-${s.usn.slice(-1)}`}>{s.initials}</span>
                  <span>
                    <strong>{s.name}</strong>
                    <small>{s.email}</small>
                  </span>
                </div>
              </td>
              <td className="mono-cell">{s.usn}</td>
              <td>
                <div className="attendance-cell">
                  <span className="mini-progress">
                    <i style={{ width: `${s.attendance}%`, background: s.attendance < 85 ? "#e6a643" : "#51b68f" }} />
                  </span>
                  <span className={s.attendance < 85 ? "text-warn" : ""}>{s.attendance}%</span>
                </div>
              </td>
              <td>{s.internal}%</td>
              <td>
                <strong className="cgpa-value">{s.cgpa.toFixed(1)}</strong>
              </td>
              <td>
                <span className={`risk-pill ${riskColor[s.risk]}`}>
                  <i />
                  {s.risk} risk
                </span>
              </td>
              <td>
                <button className="icon-button row-more" aria-label={`View ${s.name}`}>
                  <ArrowRight size={15} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.length === 0 && <div className="empty-table">No students match your search.</div>}
    </div>
  )
}

function Pagination({
  pageIndex,
  totalPages,
  onChange,
}: {
  pageIndex: number
  totalPages: number
  onChange: (i: number) => void
}) {
  return (
    <div className="pagination">
      <span>
        Page <strong>{pageIndex + 1}</strong> of <strong>{Math.max(totalPages, 1)}</strong>
      </span>
      <div>
        <button
          aria-label="Previous page"
          disabled={pageIndex === 0}
          onClick={() => onChange(Math.max(0, pageIndex - 1))}
        >
          <ChevronLeft size={15} />
        </button>
        <button
          aria-label="Next page"
          disabled={pageIndex >= totalPages - 1}
          onClick={() => onChange(Math.min(totalPages - 1, pageIndex + 1))}
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  )
}

function StudentOverview({
  profile,
  calcCredits,
  setCalcCredits,
  calcGrades,
  setCalcGrades,
  subjects,
}: {
  profile: StudentProfileResponse | null
  calcCredits: number[]
  setCalcCredits: (v: number[]) => void
  calcGrades: number[]
  setCalcGrades: (v: number[]) => void
  subjects: Array<{ code: string; name: string; teacher: string; average: number; attendance: number; color: string }>
}) {
  const [showCalc, setShowCalc] = useState(false)
  const score =
    calcCredits.reduce((sum, credit, i) => sum + credit * calcGrades[i], 0) /
    calcCredits.reduce((a, b) => a + b, 0)

  const liveCgpa = profile?.cgpa_estimate.cgpa ?? 8.24
  const liveAtt = profile?.risk.attendance_pct ?? 91.6
  const liveMarks = profile?.risk.avg_marks_pct ?? 76.8
  const liveRisk = profile?.risk.risk_level ?? "Low Risk"

  return (
    <>
      <section className="metrics-grid student-metrics">
        <MetricCard
          icon={<GraduationCap size={19} />}
          label="Estimated CGPA"
          value={liveCgpa.toFixed(2)}
          trend={profile ? "Computed from internal marks" : "0.32 this semester"}
          trendKind="positive"
          tone="purple"
        />
        <MetricCard
          icon={<CalendarCheck2 size={18} />}
          label="Overall attendance"
          value={`${liveAtt}%`}
          trend={liveAtt >= 85 ? "Above the 85% requirement" : "Below the 85% requirement"}
          trendKind={liveAtt >= 85 ? "positive" : "negative"}
          tone="blue"
        />
        <MetricCard
          icon={<ClipboardList size={18} />}
          label="Internal average"
          value={`${liveMarks}%`}
          trend={`Across ${subjects.length} subjects`}
          trendKind="neutral"
          tone="amber"
        />
        <MetricCard
          icon={<ShieldCheck size={18} />}
          label="Academic standing"
          value={liveRisk.replace(" Risk", "")}
          trend={liveRisk === "Low Risk" ? "On track this semester" : "Needs attention"}
          trendKind={liveRisk === "Low Risk" ? "positive" : "negative"}
          tone="red"
        />
      </section>
      <section className="dashboard-grid">
        <div className="panel performance-panel">
          <div className="panel-heading">
            <div>
              <h2>CGPA history</h2>
              <p>Your academic progress over time</p>
            </div>
          </div>
          <div className="chart-summary">
            <strong>{liveCgpa.toFixed(2)}</strong>
            <span className="chart-up">
              <ArrowUpRight size={14} /> 0.32
            </span>
            <small>from last semester</small>
          </div>
          <div className="performance-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={[
                  { month: "Sem 1", average: 7.4 },
                  { month: "Sem 2", average: 7.6 },
                  { month: "Sem 3", average: 7.8 },
                  { month: "Sem 4", average: 7.92 },
                  { month: "Sem 5", average: liveCgpa },
                ]}
                margin={{ top: 10, right: 5, left: -22, bottom: 0 }}
              >
                <CartesianGrid vertical={false} stroke="#eef0f4" strokeDasharray="3 4" />
                <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 11 }} />
                <YAxis domain={[0, 10]} axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 11 }} />
                <Area type="monotone" dataKey="average" stroke="#5279ef" strokeWidth={2.5} fill="#5279ef" fillOpacity={0.1} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="panel calc-panel">
          <div className="panel-heading">
            <div>
              <h2>CGPA calculator</h2>
              <p>Estimate your semester GPA</p>
            </div>
            <div className="metric-icon metric-purple">
              <GraduationCap size={17} />
            </div>
          </div>
          <p className="calc-description">Adjust credits and expected grades for your upcoming subjects.</p>
          {[0, 1, 2].map((i) => (
            <div className="calc-row" key={i}>
              <span>Subject {i + 1}</span>
              <label>
                Credits{" "}
                <input
                  type="number"
                  min="1"
                  max="6"
                  value={calcCredits[i]}
                  onChange={(e) => setCalcCredits(calcCredits.map((v, j) => (j === i ? Number(e.target.value) : v)))}
                />
              </label>
              <label>
                Grade{" "}
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={calcGrades[i]}
                  onChange={(e) => setCalcGrades(calcGrades.map((v, j) => (j === i ? Number(e.target.value) : v)))}
                />
              </label>
            </div>
          ))}
          <div className="calc-result">
            <span>Estimated semester GPA</span>
            <strong>{Number.isFinite(score) ? score.toFixed(2) : "0.00"}</strong>
          </div>
        </div>
      </section>
      <section className="panel student-panel">
        <div className="panel-heading student-panel-heading">
          <div>
            <h2>My subjects</h2>
            <p>Semester 5 · 2026–27</p>
          </div>
          <button className="button button-outline button-small" onClick={() => setShowCalc(!showCalc)}>
            View full schedule <ArrowRight size={14} />
          </button>
        </div>
        <div className="table-scroll">
          <table className="student-table">
            <thead>
              <tr>
                <th>SUBJECT</th>
                <th>INSTRUCTOR</th>
                <th>INTERNAL AVG.</th>
                <th>ATTENDANCE</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {subjects.map((s, i) => {
                const attRow = profile?.attendance.find((a) => a.subject_code === s.code)
                const markRows = profile?.marks.filter((m) => m.subject_code === s.code) ?? []
                const markPct = markRows.length
                  ? Math.round(markRows.reduce((sum, m) => sum + m.pct, 0) / markRows.length)
                  : [82, 74, 69, 88, 71][i % 5]
                const attPct = attRow ? attRow.pct : [94, 90, 87, 96, 91][i % 5]
                return (
                  <tr key={s.code}>
                    <td>
                      <div className="subject-name-cell">
                        <span className="subject-color" style={{ background: s.color }} />
                        <span>
                          <strong>{s.name}</strong>
                          <small>{s.code}</small>
                        </span>
                      </div>
                    </td>
                    <td>{s.teacher}</td>
                    <td>
                      <strong>{markPct}%</strong>
                    </td>
                    <td>{attPct}%</td>
                    <td>
                      <span className={`risk-pill ${attPct < 85 ? "risk-medium" : "risk-low"}`}>
                        <i />
                        {attPct < 85 ? "Watch" : "On track"}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      {showCalc && (
        <div className="info-note">
          <Sparkles size={16} /> Your estimated GPA updates as you change subject credits and expected grades.
        </div>
      )}
    </>
  )
}

function AttendancePage({
  students,
  subjects,
  attendanceSubject,
  setAttendanceSubject,
  attendanceDate,
  setAttendanceDate,
  importSelectedAttendance,
  attendanceMode,
  setAttendanceMode,
  attendance,
  setAttendance,
  presentCount,
  selectedFile,
  handleFile,
  downloadTemplate,
  imported,
  saved,
  savingAttendance,
  setShowConfirm,
  notify,
}: {
  students: LiveStudentRow[]
  subjects: Array<{ code: string; name: string }>
  attendanceSubject: string
  setAttendanceSubject: (v: string) => void
  attendanceDate: string
  setAttendanceDate: (v: string) => void
  importSelectedAttendance: () => void
  attendanceMode: "Manual entry" | "Excel upload"
  setAttendanceMode: (v: "Manual entry" | "Excel upload") => void
  attendance: Record<string, boolean>
  setAttendance: (v: Record<string, boolean>) => void
  presentCount: number
  selectedFile: string
  handleFile: (file?: File) => void
  downloadTemplate: () => void
  imported: boolean
  saved: boolean
  savingAttendance: boolean
  setShowConfirm: (v: boolean) => void
  notify: (s: string) => void
}) {
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("All students")
  const list = students
    .filter((s) => `${s.name} ${s.usn}`.toLowerCase().includes(search.toLowerCase()))
    .filter((s) => (statusFilter === "All students" ? true : statusFilter === "Present" ? attendance[s.usn] : !attendance[s.usn]))
  const totalCount = students.length

  return (
    <>
      <PageIntro
        title="Attendance"
        subtitle="Record, import, and monitor class attendance."
        action={
          <button className="button button-outline" onClick={downloadTemplate}>
            <Download size={15} /> Download template
          </button>
        }
      />
      <section className="attendance-kpis">
        <div className="attendance-kpi">
          <span className="metric-icon metric-blue">
            <Users size={17} />
          </span>
          <span>
            <small>Total students</small>
            <strong>{totalCount}</strong>
          </span>
        </div>
        <div className="attendance-kpi">
          <span className="metric-icon metric-green">
            <Check size={17} />
          </span>
          <span>
            <small>Present today</small>
            <strong>{presentCount}</strong>
          </span>
        </div>
        <div className="attendance-kpi">
          <span className="metric-icon metric-red">
            <X size={17} />
          </span>
          <span>
            <small>Absent today</small>
            <strong>{totalCount - presentCount}</strong>
          </span>
        </div>
        <div className="attendance-kpi">
          <span className="metric-icon metric-amber">
            <AlertTriangle size={17} />
          </span>
          <span>
            <small>Below 85% attendance</small>
            <strong>{String(students.filter((s) => s.attendance < 85).length).padStart(2, "0")}</strong>
          </span>
        </div>
      </section>
      <div className="attendance-toolbar">
        <div className="tab-switch" role="tablist" aria-label="Attendance entry method">
          <button
            role="tab"
            aria-selected={attendanceMode === "Manual entry"}
            className={attendanceMode === "Manual entry" ? "tab-active" : ""}
            onClick={() => setAttendanceMode("Manual entry")}
          >
            <ClipboardList size={15} /> Manual entry
          </button>
          <button
            role="tab"
            aria-selected={attendanceMode === "Excel upload"}
            className={attendanceMode === "Excel upload" ? "tab-active" : ""}
            onClick={() => setAttendanceMode("Excel upload")}
          >
            <FileSpreadsheet size={15} /> Excel upload
          </button>
        </div>
        <div className="class-context">
          <span className="live-dot" />
          CS · Semester 5 · Section A
        </div>
      </div>
      {attendanceMode === "Manual entry" ? (
        <section className="panel attendance-panel">
          <div className="attendance-selectors">
            <label>
              Subject
              <select value={attendanceSubject} onChange={(e) => setAttendanceSubject(e.target.value)}>
                {subjects.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Semester
              <select defaultValue="5">
                <option value="5">Semester 5</option>
                <option value="6">Semester 6</option>
              </select>
            </label>
            <label>
              Date
              <input type="date" value={attendanceDate} onChange={(e) => setAttendanceDate(e.target.value)} />
            </label>
            <div className="save-status">
              {saved ? (
                <>
                  <Check size={14} /> Saved session loaded
                </>
              ) : (
                <>
                  <span className="draft-dot" /> Unsaved changes
                </>
              )}
            </div>
          </div>
          <div className="attendance-summary">
            <div>
              <strong>Mark attendance</strong>
              <span>
                {attendanceDate} · {subjects.find((s) => s.code === attendanceSubject)?.name ?? attendanceSubject}
              </span>
            </div>
            <div className="bulk-actions">
              <button onClick={() => setAttendance(Object.fromEntries(students.map((s) => [s.usn, true])))}>
                Mark all present
              </button>
              <button onClick={() => setAttendance(Object.fromEntries(students.map((s) => [s.usn, false])))}>
                Mark all absent
              </button>
            </div>
          </div>
          <div className="table-controls attendance-controls">
            <div className="search-field">
              <Search size={15} />
              <input placeholder="Search students..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option>All students</option>
              <option>Present</option>
              <option>Absent</option>
            </select>
            <div className="attendance-counts">
              <span className="count-present">
                <i /> {presentCount} present
              </span>
              <span className="count-absent">
                <i /> {totalCount - presentCount} absent
              </span>
            </div>
          </div>
          <div className="table-scroll">
            <table className="attendance-table">
              <thead>
                <tr>
                  <th>STUDENT</th>
                  <th>USN</th>
                  <th>STATUS</th>
                  <th className="align-right">ACTION</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, 15).map((s) => (
                  <tr key={s.usn}>
                    <td>
                      <div className="student-cell">
                        <span className={`avatar avatar-student avatar-color-${s.usn.slice(-1)}`}>{s.initials}</span>
                        <span>
                          <strong>{s.name}</strong>
                          <small>{s.email}</small>
                        </span>
                      </div>
                    </td>
                    <td className="mono-cell">{s.usn}</td>
                    <td>
                      <span className={`attendance-state ${attendance[s.usn] ? "state-present" : "state-absent"}`}>
                        <i />
                        {attendance[s.usn] ? "Present" : "Absent"}
                      </span>
                    </td>
                    <td className="align-right">
                      <div className="attendance-toggle">
                        <button
                          aria-label={`Mark ${s.name} present`}
                          className={attendance[s.usn] ? "selected-present" : ""}
                          onClick={() => setAttendance({ ...attendance, [s.usn]: true })}
                        >
                          <Check size={14} />
                        </button>
                        <button
                          aria-label={`Mark ${s.name} absent`}
                          className={!attendance[s.usn] ? "selected-absent" : ""}
                          onClick={() => setAttendance({ ...attendance, [s.usn]: false })}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="attendance-footer">
            <span>
              Showing <strong>{Math.min(list.length, 15)}</strong> of {totalCount} students
            </span>
            <div className="attendance-footer-actions">
              <span className="backend-note">
                <Bell size={13} /> Writes directly to PostgreSQL attendance table
              </span>
              <button className="button button-primary" onClick={() => setShowConfirm(true)} disabled={savingAttendance}>
                <Check size={15} /> Save attendance
              </button>
            </div>
          </div>
        </section>
      ) : (
        <div className="upload-layout">
          <section className="panel upload-panel">
            <div className="panel-heading">
              <div>
                <h2>Import attendance</h2>
                <p>Upload an Excel file to record attendance in bulk.</p>
              </div>
              <span className="step-badge">STEP 1 OF 2</span>
            </div>
            <button className="template-link" onClick={downloadTemplate}>
              <FileSpreadsheet size={16} /> Download Excel template <Download size={14} />
            </button>
            <label
              className="dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                handleFile(e.dataTransfer.files[0])
              }}
            >
              <input type="file" accept=".xlsx" onChange={(e) => handleFile(e.target.files?.[0])} />
              <span className="upload-icon">
                <CloudUpload size={22} />
              </span>
              {selectedFile ? (
                <>
                  <strong>{selectedFile}</strong>
                  <span>File selected · Click to replace</span>
                </>
              ) : (
                <>
                  <strong>Drop your Excel file here</strong>
                  <span>
                    or <b>browse files</b> from your device
                  </span>
                </>
              )}
              <small>Supports .xlsx · Max file size 10 MB</small>
            </label>
            <div className="upload-field-grid">
              <label>
                Subject
                <select value={attendanceSubject} onChange={(e) => setAttendanceSubject(e.target.value)}>
                  {subjects.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} · {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Attendance date
                <input type="date" value={attendanceDate} onChange={(e) => setAttendanceDate(e.target.value)} />
              </label>
            </div>
            <p className="mock-footnote">
              Choose a workbook and click Validate and import. The API checks USNs and refuses duplicate sessions.
            </p>
            <div className="upload-actions">
              <span>
                <ShieldCheck size={14} /> Existing records are never silently overwritten.
              </span>
              <button className="button button-primary" disabled={!selectedFile} onClick={importSelectedAttendance}>
                Validate and import <ArrowRight size={14} />
              </button>
            </div>
          </section>
          <section className="panel upload-guidance">
            <div className="guidance-heading">
              <div className="metric-icon metric-blue">
                <FileSpreadsheet size={17} />
              </div>
              <div>
                <h3>File requirements</h3>
                <p>Keep your data consistent</p>
              </div>
            </div>
            <ul className="requirement-list">
              <li>
                <Check size={14} />
                <span>One row per student attendance record</span>
              </li>
              <li>
                <Check size={14} />
                <span>USN is used to match student records</span>
              </li>
              <li>
                <Check size={14} />
                <span>Dates should use YYYY-MM-DD format</span>
              </li>
              <li>
                <Check size={14} />
                <span>Status must be Present or Absent</span>
              </li>
            </ul>
            <div className="columns-card">
              <strong>Required columns</strong>
              <div>
                <span>USN</span>
                <span>Student Name</span>
                <span>Attendance Status</span>
              </div>
            </div>
            <div className="guidance-alert">
              <AlertTriangle size={15} />
              <p>
                <strong>Duplicate records found?</strong> Duplicate sessions return HTTP 409 so existing records remain unchanged.
              </p>
            </div>
          </section>
          {imported && (
            <section className="panel preview-panel">
              <div className="panel-heading">
                <div>
                  <h2>Import preview</h2>
                  <p>Review each row before confirming.</p>
                </div>
                <span className="step-badge step-ready">STEP 2 OF 2</span>
              </div>
              <div className="attendance-footer">
                <button className="button button-primary" onClick={() => notify("Imported.")}>
                  <Check size={14} /> Confirm import
                </button>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  )
}

function MarksPage({
  students,
  subjects,
  apiMarks,
  authenticated,
  role,
  onOpenEnterMarks,
  onImportMarks,
  notify,
}: {
  students: LiveStudentRow[]
  subjects: Array<{ code: string; name: string; average: number }>
  apiMarks: ApiMark[]
  authenticated: boolean
  role: Role
  onOpenEnterMarks: () => void
  onImportMarks: (subjectCode: string, assessmentName: string, file: File) => Promise<void>
  notify: (m: string) => void
}) {
  const [subject, setSubject] = useState(subjects[0]?.code ?? "CS501")
  const [importAssessment, setImportAssessment] = useState("IA 1")
  const [marksFile, setMarksFile] = useState<File | null>(null)
  const [uploadingMarks, setUploadingMarks] = useState(false)

  const rows = useMemo(() => {
    if (authenticated && apiMarks.length > 0) {
      const byUsn = new Map<
        string,
        { usn: string; name: string; ia1?: string; ia2?: string; ia3?: string; pcts: number[] }
      >()
      for (const m of apiMarks) {
        if ((m.subject_code ?? "") !== subject) continue
        const usn = m.usn ?? String(m.student_id)
        const entry = byUsn.get(usn) ?? {
          usn,
          name: m.student_name ?? usn,
          pcts: [],
        }
        const obt = Number(m.marks_obtained)
        const max = Number(m.max_marks)
        const pct = max > 0 ? (obt / max) * 100 : 0
        entry.pcts.push(pct)
        if (m.assessment_name === "IA 1") entry.ia1 = `${obt}/${max}`
        else if (m.assessment_name === "IA 2") entry.ia2 = `${obt}/${max}`
        else if (m.assessment_name === "IA 3") entry.ia3 = `${obt}/${max}`
        byUsn.set(usn, entry)
      }
      return Array.from(byUsn.values())
    }
    return null
  }, [authenticated, apiMarks, subject])

  return (
    <>
      <PageIntro
        title="Internal marks"
        subtitle="Manage assessments and track subject-wise performance."
        action={
          role !== "Student" ? (
            <button className="button button-primary" onClick={onOpenEnterMarks}>
              <Plus size={15} /> Enter marks
            </button>
          ) : undefined
        }
      />
      <section className="attendance-kpis">
        <div className="attendance-kpi">
          <span className="metric-icon metric-purple">
            <ClipboardList size={17} />
          </span>
          <span>
            <small>Marks records loaded</small>
            <strong>{authenticated ? apiMarks.length : "Demo"}</strong>
          </span>
        </div>
        <div className="attendance-kpi">
          <span className="metric-icon metric-blue">
            <BarChart3 size={17} />
          </span>
          <span>
            <small>Subject average</small>
            <strong>{subjects.find((s) => s.code === subject)?.average ?? 72}%</strong>
          </span>
        </div>
        <div className="attendance-kpi">
          <span className="metric-icon metric-green">
            <Check size={17} />
          </span>
          <span>
            <small>Subjects tracked</small>
            <strong>{subjects.length}</strong>
          </span>
        </div>
      </section>
      <section className="panel student-panel">
        <div className="panel-heading student-panel-heading">
          <div>
            <h2>Assessment records</h2>
            <p>Semester 5 · Internal Assessment 1, 2, and 3</p>
          </div>
          <div className="subject-select-wrap">
            <label htmlFor="marks-subject">Subject</label>
            <select id="marks-subject" value={subject} onChange={(e) => setSubject(e.target.value)}>
              {subjects.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} · {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="table-scroll">
          <table className="student-table">
            <thead>
              <tr>
                <th>STUDENT</th>
                <th>USN</th>
                <th>IA 1</th>
                <th>IA 2</th>
                <th>IA 3</th>
                <th>AVERAGE</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {rows
                ? rows.slice(0, 15).map((r) => {
                    const avg = r.pcts.length ? Math.round(r.pcts.reduce((a, b) => a + b, 0) / r.pcts.length) : 0
                    return (
                      <tr key={r.usn}>
                        <td>
                          <div className="student-cell">
                            <span className={`avatar avatar-student avatar-color-${r.usn.slice(-1)}`}>
                              {initialsOf(r.name)}
                            </span>
                            <strong>{r.name}</strong>
                          </div>
                        </td>
                        <td className="mono-cell">{r.usn}</td>
                        <td>{r.ia1 ?? "—"}</td>
                        <td>{r.ia2 ?? "—"}</td>
                        <td>{r.ia3 ?? "—"}</td>
                        <td>
                          <strong>{avg}%</strong>
                        </td>
                        <td>
                          <span className={`risk-pill ${avg < 50 ? "risk-high" : "risk-low"}`}>
                            <i />
                            {avg < 50 ? "Needs review" : "Complete"}
                          </span>
                        </td>
                      </tr>
                    )
                  })
                : students.slice(0, 10).map((s, i) => {
                    const a = [24, 19, 26, 16, 22, 14, 27, 21, 23, 18][i]
                    const b = [25, 21, 24, 19, 20, 13, 26, 23, 18, 22][i]
                    const c = [22, 24, 23, 17, 26, 15, 22, 25, 21, 19][i]
                    return (
                      <tr key={s.usn}>
                        <td>
                          <div className="student-cell">
                            <span className={`avatar avatar-student avatar-color-${s.usn.slice(-1)}`}>{s.initials}</span>
                            <strong>{s.name}</strong>
                          </div>
                        </td>
                        <td className="mono-cell">{s.usn}</td>
                        <td>{a} / 30</td>
                        <td>{b} / 30</td>
                        <td>{c} / 30</td>
                        <td>
                          <strong>{Math.round(((a + b + c) / 90) * 100)}%</strong>
                        </td>
                        <td>
                          <span className={`risk-pill ${s.risk === "High" ? "risk-high" : "risk-low"}`}>
                            <i />
                            {s.risk === "High" ? "Needs review" : "Complete"}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="dashboard-grid" style={{ marginTop: 14 }}>
        <div className="panel performance-panel">
          <div className="panel-heading">
            <div>
              <h2>Subject-wise average</h2>
              <p>Internal assessment scores · out of 100</p>
            </div>
          </div>
          <div className="subject-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={subjects} margin={{ top: 10, right: 15, left: -22, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eef0f4" />
                <XAxis dataKey="code" axisLine={false} tickLine={false} tick={{ fill: "#8791a2", fontSize: 10 }} />
                <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="average" fill="#5279ef" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="panel upload-guidance">
          <div className="guidance-heading">
            <div className="metric-icon metric-blue">
              <FileSpreadsheet size={17} />
            </div>
            <div>
              <h3>Upload marks from Excel</h3>
              <p>Bulk upsert marks for {subject}</p>
            </div>
          </div>
          {role !== "Student" ? (
            <>
              <div className="upload-field-grid" style={{ marginBottom: 10 }}>
                <label>
                  Assessment
                  <select value={importAssessment} onChange={(e) => setImportAssessment(e.target.value)}>
                    <option value="IA 1">IA 1</option>
                    <option value="IA 2">IA 2</option>
                    <option value="IA 3">IA 3</option>
                  </select>
                </label>
                <label>
                  Subject
                  <select value={subject} onChange={(e) => setSubject(e.target.value)}>
                    {subjects.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.code}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="dropzone marks-drop" style={{ height: 112 }}>
                <input
                  type="file"
                  accept=".xlsx"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file && !/\.xlsx$/i.test(file.name)) {
                      notify("Please choose an .xlsx file.")
                      return
                    }
                    setMarksFile(file ?? null)
                  }}
                />
                <CloudUpload size={20} />
                <strong>{marksFile ? marksFile.name : "Upload assessment .xlsx"}</strong>
                <span>{marksFile ? "Click to replace file" : "USN, Marks Obtained, Max Marks"}</span>
              </label>
              <div className="upload-actions" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="template-link"
                  style={{ marginBottom: 0 }}
                  onClick={() =>
                    void downloadMarksTemplateRequest().catch((error) =>
                      notify(error instanceof Error ? error.message : "Could not download marks template."),
                    )
                  }
                >
                  <Download size={14} /> Download template
                </button>
                <button
                  type="button"
                  className="button button-primary button-small"
                  disabled={!marksFile || uploadingMarks}
                  onClick={async () => {
                    if (!marksFile) return
                    setUploadingMarks(true)
                    try {
                      await onImportMarks(subject, importAssessment, marksFile)
                      setMarksFile(null)
                    } finally {
                      setUploadingMarks(false)
                    }
                  }}
                >
                  <Check size={14} /> {uploadingMarks ? "Importing…" : "Import marks"}
                </button>
              </div>
            </>
          ) : (
            <div className="access-note" style={{ marginTop: 12 }}>
              <ShieldCheck size={15} /> Faculty and HOD can upload internal marks from Excel workbooks.
            </div>
          )}
        </div>
      </section>
    </>
  )
}

function RiskPage({
  students,
  counts,
  liveRisk,
  classifierVersion,
  onRecompute,
  onSelect,
}: {
  students: LiveStudentRow[]
  counts: { Low: number; Medium: number; High: number }
  liveRisk: boolean
  classifierVersion?: string
  onRecompute?: () => void
  onSelect: (s: LiveStudentRow) => void
}) {
  return (
    <>
      <PageIntro
        title="Academic risk"
        subtitle="Early-warning signals to support timely student intervention."
        action={
          onRecompute ? (
            <button className="button button-primary" onClick={onRecompute}>
              <Sparkles size={15} /> Recompute & save ML risk
            </button>
          ) : (
            <button className="button button-outline">
              <Download size={15} /> {liveRisk ? "Live ML classifier" : "Demo data"}
            </button>
          )
        }
      />
      <div className="risk-disclaimer">
        <ShieldCheck size={17} />
        <span>
          <strong>Early-warning indicator</strong>{" "}
          {liveRisk
            ? `Risk classification is computed live by the scikit-learn ML classifier (${classifierVersion ?? "ml_logreg_v1"}) using attendance and internal assessment features.`
            : "Sign in as HOD, Advisor, or Teacher to compute live ML risk classifications from PostgreSQL."}
        </span>
      </div>
      <section className="metrics-grid risk-metrics">
        <MetricCard icon={<ShieldCheck size={18} />} label="Low risk" value={String(counts.Low).padStart(2, "0")} trend="Performing on track" trendKind="positive" tone="green" />
        <MetricCard icon={<AlertTriangle size={18} />} label="Medium risk" value={String(counts.Medium).padStart(2, "0")} trend="Monitor progress" trendKind="neutral" tone="amber" />
        <MetricCard icon={<AlertTriangle size={18} />} label="High risk" value={String(counts.High).padStart(2, "0")} trend="Intervention recommended" trendKind="negative" tone="red" />
        <MetricCard icon={<Users size={18} />} label="Students reviewed" value={String(students.length)} trend="Active semester" trendKind="neutral" tone="blue" />
      </section>
      <section className="dashboard-grid">
        <div className="panel performance-panel">
          <div className="panel-heading">
            <div>
              <h2>Risk trend</h2>
              <p>Student count by classification over time</p>
            </div>
            <button className="select-like">
              Last 6 months <ChevronDown size={13} />
            </button>
          </div>
          <div className="risk-trend-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={[
                  { month: "Jun", low: 39, medium: 14, high: 5 },
                  { month: "Jul", low: 41, medium: 12, high: 5 },
                  { month: "Aug", low: 43, medium: 12, high: 3 },
                  { month: "Sep", low: 44, medium: 11, high: 3 },
                  { month: "Oct", low: 45, medium: 10, high: 3 },
                  { month: "Nov", low: counts.Low, medium: counts.Medium, high: counts.High },
                ]}
                margin={{ top: 12, right: 10, left: -22, bottom: 0 }}
              >
                <CartesianGrid vertical={false} stroke="#eef0f4" strokeDasharray="3 4" />
                <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 11 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 11 }} />
                <Tooltip />
                <Area type="monotone" dataKey="low" stackId="1" stroke="#43b58e" fill="#43b58e" fillOpacity={0.17} />
                <Area type="monotone" dataKey="medium" stackId="2" stroke="#efb649" fill="#efb649" fillOpacity={0.18} />
                <Area type="monotone" dataKey="high" stackId="3" stroke="#e67570" fill="#e67570" fillOpacity={0.2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="chart-legend">
            <span>
              <i className="legend-green" /> Low risk
            </span>
            <span>
              <i className="legend-amber" /> Medium risk
            </span>
            <span>
              <i className="legend-red" /> High risk
            </span>
          </div>
        </div>
        <div className="panel intervention-panel">
          <div className="panel-heading">
            <div>
              <h2>Suggested interventions</h2>
              <p>Prioritized by risk indicators</p>
            </div>
          </div>
          {students
            .filter((s) => s.risk === "High")
            .slice(0, 3)
            .map((s, i) => (
              <div className="intervention-item" key={s.usn}>
                <span className="intervention-number">0{i + 1}</span>
                <div>
                  <strong>{s.name}</strong>
                  <span>
                    {s.attendance}% attendance · {s.internal}% internal avg.
                  </span>
                  <small>{s.factors?.[0] ?? (s.attendance < 80 ? "Schedule an attendance check-in" : "Review recent assessment performance")}</small>
                </div>
                <button className="icon-button" onClick={() => onSelect(s)} aria-label={`View ${s.name}`}>
                  <ArrowRight size={15} />
                </button>
              </div>
            ))}
        </div>
      </section>
      <section className="panel student-panel">
        <div className="panel-heading student-panel-heading">
          <div>
            <h2>Students requiring attention</h2>
            <p>Understandable contributing factors for flagged students</p>
          </div>
          <button className="button button-outline button-small">
            <Filter size={14} /> Flagged students
          </button>
        </div>
        <div className="table-scroll">
          <table className="student-table">
            <thead>
              <tr>
                <th>STUDENT</th>
                <th>USN</th>
                <th>ATTENDANCE</th>
                <th>INTERNAL AVG.</th>
                <th>RISK</th>
                <th>CONTRIBUTING FACTORS</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {students
                .filter((s) => s.risk !== "Low")
                .slice(0, 15)
                .map((s) => (
                  <tr key={s.usn} className="clickable-row" onClick={() => onSelect(s)}>
                    <td>
                      <div className="student-cell">
                        <span className={`avatar avatar-student avatar-color-${s.usn.slice(-1)}`}>{s.initials}</span>
                        <strong>{s.name}</strong>
                      </div>
                    </td>
                    <td className="mono-cell">{s.usn}</td>
                    <td>
                      <span className={s.attendance < 85 ? "text-warn" : ""}>{s.attendance}%</span>
                    </td>
                    <td>{s.internal}%</td>
                    <td>
                      <span className={`risk-pill ${riskColor[s.risk]}`}>
                        <i />
                        {s.risk}
                      </span>
                    </td>
                    <td>
                      <span className="factor-copy">
                        {s.factors?.length
                          ? s.factors.join(" · ")
                          : s.attendance < 80
                            ? `Attendance is ${s.attendance}%`
                            : "Internal assessment average below target"}
                      </span>
                    </td>
                    <td>
                      <ArrowRight size={14} />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function AnalyticsPage({
  overview,
  trend,
  subjects,
  atRiskCount,
}: {
  overview: DepartmentOverviewResponse | null
  trend: Array<{ label: string; average: number; attendance: number }>
  subjects: Array<{ code: string; name: string; teacher: string; average: number; attendance: number; color: string }>
  atRiskCount: number
}) {
  return (
    <>
      <PageIntro
        title="Analytics"
        subtitle="Explore trends across attendance, assessments, and student progress."
        action={
          <button className="button button-outline">
            <CalendarCheck2 size={14} /> Semester 5 <ChevronDown size={13} />
          </button>
        }
      />
      <section className="metrics-grid">
        <MetricCard
          icon={<BarChart3 size={18} />}
          label="Average internal score"
          value={`${overview?.average_marks_pct ?? 72.4}%`}
          trend={overview ? "Live PostgreSQL aggregate" : "6.2% from last semester"}
          trendKind="positive"
          tone="blue"
        />
        <MetricCard
          icon={<CalendarCheck2 size={18} />}
          label="Average attendance"
          value={`${overview?.average_attendance_pct ?? 89.2}%`}
          trend={overview ? "Across active students" : "2.1% from last month"}
          trendKind="positive"
          tone="green"
        />
        <MetricCard
          icon={<GraduationCap size={19} />}
          label="Average CGPA"
          value={(overview?.class_average_cgpa ?? 7.82).toFixed(2)}
          trend="Estimated from internals"
          trendKind="positive"
          tone="purple"
        />
        <MetricCard
          icon={<Users size={18} />}
          label="At-risk students"
          value={String(atRiskCount)}
          trend="Medium + High risk"
          trendKind="negative"
          tone="red"
        />
      </section>
      <section className="dashboard-grid">
        <div className="panel performance-panel">
          <div className="panel-heading">
            <div>
              <h2>Performance & attendance</h2>
              <p>Monthly class averages · current semester</p>
            </div>
          </div>
          <div className="performance-chart tall-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend} margin={{ top: 10, right: 5, left: -22, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eef0f4" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 11 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 11 }} />
                <Tooltip />
                <Area type="monotone" dataKey="average" stroke="#5279ef" fill="#5279ef" fillOpacity={0.1} />
                <Area type="monotone" dataKey="attendance" stroke="#38ab87" fill="#38ab87" fillOpacity={0.06} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="chart-legend">
            <span>
              <i className="legend-blue" /> Internal average
            </span>
            <span>
              <i className="legend-green" /> Attendance
            </span>
          </div>
        </div>
        <div className="panel performance-panel">
          <div className="panel-heading">
            <div>
              <h2>Subject comparison</h2>
              <p>Average internal marks by subject</p>
            </div>
          </div>
          <div className="subject-chart taller-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={subjects} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }} barSize={18}>
                <CartesianGrid horizontal={false} stroke="#eef0f4" />
                <XAxis type="number" domain={[0, 100]} axisLine={false} tickLine={false} tick={{ fill: "#98a1b2", fontSize: 10 }} />
                <YAxis dataKey="code" type="category" axisLine={false} tickLine={false} tick={{ fill: "#798395", fontSize: 10 }} width={52} />
                <Tooltip />
                <Bar dataKey="average" fill="#5279ef" radius={[0, 5, 5, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>
      <section className="panel student-panel">
        <div className="panel-heading student-panel-heading">
          <div>
            <h2>Subject-level metrics</h2>
            <p>Performance and attendance by course</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="student-table">
            <thead>
              <tr>
                <th>SUBJECT</th>
                <th>INSTRUCTOR</th>
                <th>CLASS AVERAGE</th>
                <th>ATTENDANCE</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {subjects.map((s) => (
                <tr key={s.code}>
                  <td>
                    <div className="subject-name-cell">
                      <span className="subject-color" style={{ background: s.color }} />
                      <span>
                        <strong>{s.name}</strong>
                        <small>{s.code}</small>
                      </span>
                    </div>
                  </td>
                  <td>{s.teacher}</td>
                  <td>
                    <strong>{s.average}%</strong>
                  </td>
                  <td>{s.attendance}%</td>
                  <td>
                    <span className="chart-up">
                      <ArrowUpRight size={13} /> {s.attendance < 85 ? "Monitor" : "Healthy"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function ReportsPage({
  subjects,
  authenticated,
  notify,
}: {
  subjects: Array<{ code: string; name: string }>
  authenticated: boolean
  notify: (m: string) => void
}) {
  const [report, setReport] = useState("Overall class performance")
  const [subjectFilter, setSubjectFilter] = useState("All subjects")
  const [fromDate, setFromDate] = useState("2026-11-01")
  const [toDate, setToDate] = useState("2026-12-31")
  const [riskCategory, setRiskCategory] = useState("All risk categories")
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null)

  const handleExport = async (format: "excel" | "pdf", customType?: string, customRisk?: string) => {
    if (!authenticated) {
      notify("Sign in as HOD, Advisor, or Teacher to export live reports.")
      return
    }
    setExporting(format)
    try {
      await exportReportFile(format, {
        report_type: customType ?? report,
        subject_code: subjectFilter,
        risk_level: customRisk ?? riskCategory,
        from_date: fromDate || undefined,
        to_date: toDate || undefined,
      })
      notify(`Downloaded ${format.toUpperCase()} report from PostgreSQL.`)
    } catch (error) {
      notify(error instanceof Error ? error.message : `Could not export ${format.toUpperCase()} report.`)
    } finally {
      setExporting(null)
    }
  }

  return (
    <>
      <PageIntro title="Reports" subtitle="Generate and export academic reports for your department." />
      <section className="report-layout">
        <div className="panel report-builder">
          <div className="panel-heading">
            <div>
              <h2>Build a report</h2>
              <p>Choose a report type and refine its scope.</p>
            </div>
            <span className="metric-icon metric-blue">
              <FileBarChart2 size={17} />
            </span>
          </div>
          <label className="form-label">
            Report type
            <select value={report} onChange={(e) => setReport(e.target.value)}>
              <option>Overall class performance</option>
              <option>Subject-wise performance</option>
              <option>Attendance summary</option>
              <option>Internal assessment marks</option>
              <option>Academic risk analysis</option>
              <option>Individual student performance</option>
            </select>
          </label>
          <div className="report-filters">
            <label className="form-label">
              Semester
              <select defaultValue="Semester 5 · 2026–27">
                <option>Semester 5 · 2026–27</option>
                <option>Semester 4 · 2025–26</option>
              </select>
            </label>
            <label className="form-label">
              Subject
              <select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)}>
                <option>All subjects</option>
                {subjects.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-label">
              From date
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </label>
            <label className="form-label">
              To date
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </label>
            <label className="form-label">
              Risk category
              <select value={riskCategory} onChange={(e) => setRiskCategory(e.target.value)}>
                <option>All risk categories</option>
                <option>High Risk</option>
                <option>Medium Risk</option>
                <option>Low Risk</option>
              </select>
            </label>
          </div>
          <div className="report-actions">
            <button className="button button-outline" disabled={exporting !== null} onClick={() => void handleExport("excel")}>
              <FileSpreadsheet size={15} /> {exporting === "excel" ? "Exporting…" : "Export Excel"}
            </button>
            <button className="button button-primary" disabled={exporting !== null} onClick={() => void handleExport("pdf")}>
              <Download size={15} /> {exporting === "pdf" ? "Generating…" : "Generate PDF"}
            </button>
          </div>
        </div>
        <div className="panel recent-reports">
          <div className="panel-heading">
            <div>
              <h2>Quick exports</h2>
              <p>One-click department report downloads</p>
            </div>
          </div>
          {[
            { title: "Semester 5 attendance & marks workbook", meta: "Multi-sheet Excel", format: "excel" as const, type: "Overall class performance", risk: "All risk categories" },
            { title: "Department academic risk summary", meta: "Printable PDF", format: "pdf" as const, type: "Academic risk analysis", risk: "All risk categories" },
            { title: "High-risk students intervention list", meta: "Filtered PDF", format: "pdf" as const, type: "Academic risk analysis", risk: "High Risk" },
          ].map((r) => (
            <div className="recent-report" key={r.title}>
              <span className="file-icon">
                <FileBarChart2 size={16} />
              </span>
              <div>
                <strong>{r.title}</strong>
                <small>{r.meta}</small>
              </div>
              <button
                className="icon-button"
                onClick={() => void handleExport(r.format, r.type, r.risk)}
                aria-label={`Download ${r.title}`}
              >
                <Download size={15} />
              </button>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}

function NotificationsPage({
  notifications,
  authenticated,
  onMarkAllRead,
}: {
  notifications: ApiNotification[]
  authenticated: boolean
  onMarkAllRead: () => void
}) {
  return (
    <>
      <PageIntro
        title="Notifications"
        subtitle="Stay up to date with academic activity and student alerts."
        action={
          authenticated ? (
            <button className="button button-outline" onClick={onMarkAllRead}>
              Mark all as read
            </button>
          ) : undefined
        }
      />
      <section className="panel notifications-panel">
        <div className="notification-date">{authenticated ? "YOUR NOTIFICATIONS" : "SAMPLE NOTIFICATIONS"}</div>
        {authenticated && notifications.length > 0 ? (
          notifications.map((n) => (
            <div className="notification-row" key={n.id}>
              <span className={`notification-symbol ${n.read ? "notification-success" : "notification-alert"}`}>
                {n.read ? <Check size={16} /> : <AlertTriangle size={16} />}
              </span>
              <div>
                <strong>{n.title}</strong>
                <p>{n.body}</p>
                <small>{new Date(n.created_at).toLocaleString()}</small>
              </div>
              {!n.read && <span className="unread-dot" />}
            </div>
          ))
        ) : (
          [
            {
              title: "Attendance below 85%",
              body: "Aarav Sharma is below the 85% threshold across Semester 5 subjects.",
              time: "Sample alert",
              type: "alert",
            },
            {
              title: "Internal marks available",
              body: "Sign in to load your live notification feed from PostgreSQL.",
              time: "Sample info",
              type: "success",
            },
          ].map((n) => (
            <div className="notification-row" key={n.title}>
              <span className={`notification-symbol notification-${n.type}`}>
                {n.type === "alert" ? <AlertTriangle size={16} /> : <Check size={16} />}
              </span>
              <div>
                <strong>{n.title}</strong>
                <p>{n.body}</p>
                <small>{n.time}</small>
              </div>
              <span className="unread-dot" />
            </div>
          ))
        )}
      </section>
    </>
  )
}

function SettingsPage({
  role,
  apiConnected,
  authUser,
  advisorAccessEnabled,
  managedUsers,
  onToggleAdvisorAccess,
  onOpenAddSubject,
  onOpenRegisterUser,
  onOpenLogin,
}: {
  role: Role
  apiConnected: boolean
  authUser: AuthUser | null
  advisorAccessEnabled: boolean
  managedUsers: AuthUser[]
  onToggleAdvisorAccess: (next: boolean) => void
  onOpenAddSubject: () => void
  onOpenRegisterUser: () => void
  onOpenLogin: () => void
}) {
  return (
    <>
      <PageIntro title="Settings" subtitle="Manage your workspace preferences and access controls." />
      <section className="settings-layout">
        <div className="panel settings-panel">
          <div className="panel-heading">
            <div>
              <h2>Workspace</h2>
              <p>Department configuration</p>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <strong>Department</strong>
              <span>Computer Science & Engineering</span>
            </div>
            <button className="button button-outline button-small">Active</button>
          </div>
          <div className="setting-row">
            <div>
              <strong>Academic year</strong>
              <span>2026–27 · Semester 5</span>
            </div>
            <button className="button button-outline button-small">Current</button>
          </div>
          <div className="setting-row">
            <div>
              <strong>Signed-in account</strong>
              <span>{authUser ? `${authUser.email} (${authUser.role})` : "Not signed in (Demo preview)"}</span>
            </div>
            {!authUser && (
              <button className="button button-primary button-small" onClick={onOpenLogin}>
                Sign in
              </button>
            )}
          </div>
        </div>
        {role === "HOD" ? (
          <div className="panel settings-panel">
            <div className="panel-heading">
              <div>
                <h2>Access management</h2>
                <p>Persisted in PostgreSQL advisor_access table.</p>
              </div>
              <ShieldCheck size={20} className="settings-shield" />
            </div>
            <div className="setting-row">
              <div>
                <strong>Class Advisor access</strong>
                <span>advisor@edutrack.demo.invalid · Academic analytics</span>
              </div>
              <button
                role="switch"
                aria-checked={advisorAccessEnabled}
                className={`switch-button ${advisorAccessEnabled ? "switch-on" : ""}`}
                onClick={() => onToggleAdvisorAccess(!advisorAccessEnabled)}
              >
                <i />
              </button>
            </div>
            <div className="access-note">
              <ShieldCheck size={14} />
              {advisorAccessEnabled
                ? "The Class Advisor can view students, attendance, marks, and risk analysis."
                : "Class Advisor access is currently disabled in PostgreSQL."}
            </div>
            {authUser?.role === "hod" && (
              <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                <button className="button button-outline button-small" onClick={onOpenAddSubject}>
                  <Plus size={14} /> Add subject
                </button>
                <button className="button button-primary button-small" onClick={onOpenRegisterUser}>
                  <Users size={14} /> Create user ({managedUsers.length})
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="panel settings-panel">
            <div className="panel-heading">
              <div>
                <h2>Your access</h2>
                <p>Permissions for your assigned role</p>
              </div>
            </div>
            <div className="access-note">
              <ShieldCheck size={15} />
              {role === "Class Advisor"
                ? advisorAccessEnabled
                  ? "HOD has granted full academic analytics access."
                  : "Class Advisor access is currently disabled by HOD."
                : role === "Subject Teacher"
                  ? "You can record attendance, add students, and enter internal marks."
                  : "You can view your own attendance, marks, CGPA estimate, and notifications."}
            </div>
          </div>
        )}
        <div className="panel settings-panel">
          <div className="panel-heading">
            <div>
              <h2>Integrations</h2>
              <p>Live FastAPI & PostgreSQL backend status</p>
            </div>
          </div>
          <div className="integration-placeholder">
            <span className="metric-icon metric-purple">
              <Command size={17} />
            </span>
            <div>
              <strong>FastAPI backend</strong>
              <span>{apiConnected ? "Connected · PostgreSQL healthy" : "Not reachable on localhost:8000"}</span>
            </div>
            <span className={`risk-pill ${apiConnected ? "risk-low" : "risk-high"}`}>
              <i />
              {apiConnected ? "Online" : "Offline"}
            </span>
          </div>
        </div>
      </section>
    </>
  )
}

function StudentDrawer({
  student,
  liveProfile,
  subjects,
  canEdit,
  canDelete,
  onUpdateStudent,
  onDeleteStudent,
  close,
}: {
  student: LiveStudentRow
  liveProfile: StudentProfileResponse | null
  subjects: Array<{ code: string; name: string }>
  canEdit: boolean
  canDelete: boolean
  onUpdateStudent: (usn: string, patch: { full_name?: string; email?: string; semester?: number }) => Promise<void>
  onDeleteStudent: (usn: string) => Promise<void>
  close: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState(student.name)
  const [editEmail, setEditEmail] = useState(student.email)
  const [editSemester, setEditSemester] = useState(student.semester)

  useEffect(() => {
    setEditing(false)
    setEditName(liveProfile?.student.full_name ?? student.name)
    setEditEmail(liveProfile?.student.email ?? student.email)
    setEditSemester(liveProfile?.student.semester ?? student.semester)
  }, [student, liveProfile])

  const displayAtt = liveProfile?.risk.attendance_pct ?? student.attendance
  const displayMarks = liveProfile?.risk.avg_marks_pct ?? student.internal
  const displayCgpa = liveProfile?.cgpa_estimate.cgpa ?? student.cgpa
  const displayFactors = liveProfile?.risk.factors ?? student.factors

  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(e) => {
        if (e.currentTarget === e.target) close()
      }}
    >
      <aside className="student-drawer" role="dialog" aria-modal="true" aria-label={`${student.name} student profile`}>
        <div className="drawer-top">
          <span>STUDENT PROFILE</span>
          <button className="icon-button" onClick={close} aria-label="Close profile">
            <X size={18} />
          </button>
        </div>
        <div className="drawer-identity">
          <span className={`avatar drawer-avatar avatar-color-${student.usn.slice(-1)}`}>{student.initials}</span>
          <div>
            <h2>{student.name}</h2>
            <span>
              {student.usn} · Semester {student.semester}
            </span>
          </div>
        </div>
        {editing ? (
          <form
            style={{ display: "grid", gap: 10, marginBottom: 14 }}
            onSubmit={async (e) => {
              e.preventDefault()
              await onUpdateStudent(student.usn, {
                full_name: editName.trim(),
                email: editEmail.trim(),
                semester: editSemester,
              })
              setEditing(false)
            }}
          >
            <label className="form-label">
              Full name
              <input required value={editName} onChange={(e) => setEditName(e.target.value)} />
            </label>
            <label className="form-label">
              Email
              <input type="email" required value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
            </label>
            <label className="form-label">
              Semester
              <input type="number" min={1} max={12} required value={editSemester} onChange={(e) => setEditSemester(Number(e.target.value))} />
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="button button-outline button-small" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="submit" className="button button-primary button-small">
                <Check size={14} /> Save changes
              </button>
            </div>
          </form>
        ) : (
          <div className="drawer-status">
            <span className={`risk-pill ${riskColor[student.risk]}`}>
              <i />
              {student.risk} academic risk
            </span>
            <span>{liveProfile ? `ML score ${liveProfile.risk.risk_score}` : "Summary view"}</span>
          </div>
        )}
        <div className="drawer-kpis">
          <div>
            <span>CGPA</span>
            <strong>{displayCgpa.toFixed(1)}</strong>
          </div>
          <div>
            <span>Attendance</span>
            <strong>{displayAtt}%</strong>
          </div>
          <div>
            <span>Internal avg.</span>
            <strong>{displayMarks}%</strong>
          </div>
        </div>
        <div className="drawer-section">
          <h3>Subject attendance</h3>
          {liveProfile?.attendance.length
            ? liveProfile.attendance.map((a) => (
                <div className="drawer-subject" key={a.subject_code}>
                  <div>
                    <strong>{a.subject_name}</strong>
                    <span>{a.subject_code}</span>
                  </div>
                  <div className="drawer-progress">
                    <i style={{ width: `${a.pct}%` }} />
                  </div>
                  <span>{a.pct}%</span>
                </div>
              ))
            : subjects.slice(0, 4).map((s, i) => (
                <div className="drawer-subject" key={s.code}>
                  <div>
                    <strong>{s.name}</strong>
                    <span>{s.code}</span>
                  </div>
                  <div className="drawer-progress">
                    <i style={{ width: `${Math.max(25, student.attendance - i * 3)}%` }} />
                  </div>
                  <span>{Math.max(25, student.attendance - i * 3)}%</span>
                </div>
              ))}
        </div>
        <div className="drawer-section">
          <h3>Risk factors</h3>
          {displayFactors?.length ? (
            displayFactors.map((f) => (
              <div className="drawer-factor" key={f}>
                <AlertTriangle size={15} />
                <span>{f}</span>
              </div>
            ))
          ) : (
            <>
              <div className="drawer-factor">
                <AlertTriangle size={15} />
                <span>
                  {student.attendance < 85
                    ? `Attendance is ${student.attendance}%, below the 85% threshold.`
                    : "Attendance is within the expected range."}
                </span>
              </div>
              <div className="drawer-factor">
                <Activity size={15} />
                <span>
                  {student.internal < 60
                    ? `Internal assessment average is ${student.internal}%, below target.`
                    : "Internal assessment performance is on track."}
                </span>
              </div>
            </>
          )}
        </div>
        <div className="drawer-actions">
          {canEdit && !editing && (
            <button className="button button-outline" onClick={() => setEditing(true)}>
              Edit student
            </button>
          )}
          {canDelete && (
            <button className="button button-outline" onClick={() => void onDeleteStudent(student.usn)}>
              Deactivate
            </button>
          )}
          <button className="button button-primary" onClick={close}>
            Close
          </button>
        </div>
      </aside>
    </div>
  )
}
