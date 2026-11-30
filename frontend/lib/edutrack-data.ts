export type Role = "HOD" | "Class Advisor" | "Subject Teacher" | "Student"
export type Student = { usn: string; name: string; email: string; attendance: number; internal: number; cgpa: number; risk: "Low" | "Medium" | "High"; semester: number; initials: string }
const names = ["Aarav Sharma","Ananya Rao","Ishaan Kulkarni","Meera Nair","Rohan Shetty","Diya Menon","Arjun Patel","Sana Khan","Vihaan Joshi","Nisha Reddy","Kabir Das","Aditi Iyer","Reyansh Gupta","Tara Bhat","Dev Malhotra","Mira Shah","Advik Rao","Sara Thomas","Neil Fernandes","Kavya Pillai","Dhruv Jain","Ira Mukherjee","Om Prakash","Zoya Ali","Ayaan Kapoor","Riya Desai","Kian Mathew","Myra Suresh","Yash Verma","Anika Bose","Ritvik Nair","Kiara Singh","Arnav Shetty","Avni Rao","Pranav Das","Aisha Khan","Siddharth Menon","Sia Patel","Atharv Joshi","Tanya Reddy","Parth Iyer","Navya Gupta","Krish Bhat","Ishita Malhotra","Reva Shah","Aryan Thomas","Veda Fernandes","Manav Pillai","Saanvi Jain","Kush Mukherjee","Aarohi Prakash","Zain Ali","Devika Kapoor","Harsh Desai","Nyla Mathew","Rudra Suresh","Amara Verma","Akhil Bose"]
export const students: Student[] = names.map((name, i) => {
  const attendance = [78,82,88,94,91,73,86,97,83,89,92,85,79,96,90,87,94,81,88,93,76,91,84,98,89,86,95,80,92,87,90,74,97,85,88,93,82,91,86,95,89,77,94,88,83,96,90,85,92,80,98,87,91,84,95,89,78,93][i]
  const internal = [42,56,68,82,74,38,63,91,54,71,79,66,48,88,73,61,85,52,69,77,44,81,59,92,67,72,86,53,76,64,78,41,90,62,71,83,57,75,68,89,73,46,84,70,55,93,77,63,80,51,95,66,74,58,87,72,43,82][i]
  const risk = attendance < 80 || internal < 45 ? "High" : attendance < 86 || internal < 60 ? "Medium" : "Low"
  return { usn: `4AD23CS${String(i + 1).padStart(3, "0")}`, name, email: `${name.toLowerCase().replaceAll(" ", ".")}@student.edu`, attendance, internal, cgpa: Number((5.8 + ((i * 17) % 35) / 10).toFixed(1)), risk, semester: 5, initials: name.split(" ").map(x => x[0]).join("") }
})
export const subjects = [
  { code: "CS501", name: "Machine Learning", teacher: "Dr. Priya Nair", average: 72, attendance: 89, color: "#5078f2" },
  { code: "CS502", name: "Cloud Computing", teacher: "Prof. Kiran Rao", average: 68, attendance: 92, color: "#27a98a" },
  { code: "CS503", name: "Computer Networks", teacher: "Dr. A. Menon", average: 75, attendance: 86, color: "#9b70db" },
  { code: "CS504", name: "Software Engineering", teacher: "Prof. S. Kulkarni", average: 81, attendance: 94, color: "#e3a43b" },
  { code: "CS505", name: "Data Mining", teacher: "Dr. Priya Nair", average: 64, attendance: 83, color: "#e37b70" },
]
export const performanceTrend = [{ month: "Jan", average: 64, attendance: 82 }, { month: "Feb", average: 68, attendance: 84 }, { month: "Mar", average: 66, attendance: 83 }, { month: "Apr", average: 73, attendance: 87 }, { month: "May", average: 70, attendance: 88 }, { month: "Jun", average: 78, attendance: 91 }]
export const activity = [
  { title: "Attendance uploaded", detail: "Machine Learning · Dr. Priya Nair", time: "12 min ago", type: "upload" },
  { title: "Low attendance alert", detail: "Aarav Sharma · 78% in Data Mining", time: "1 hr ago", type: "alert" },
  { title: "Internal marks updated", detail: "Cloud Computing · Assessment 2", time: "3 hrs ago", type: "marks" },
  { title: "Risk level changed", detail: "Diya Menon · Medium → Low risk", time: "Yesterday", type: "risk" },
]
