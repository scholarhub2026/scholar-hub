/** API-shaped sample data shared by the integration tests. */
export const maths = { _id: "sub1", name: "maths" };
export const physics = { _id: "sub2", name: "physics" };
export const class10 = { _id: "cls1", class: "class 10", syllabus: "cbse" };

export const mentor = {
  _id: "mentor1",
  firstName: "Maya",
  lastName: "Test",
  email: "mentor@test.local",
  phoneNumber: "9000000003",
  role: "TUTOR",
  isActive: true,
  is_available: true,
  is_first_login: false,
  completed_profile: true,
  experience: "6 years",
  education_qualification: "MSc Mathematics",
  additional_details: "<p>Patient teacher.</p>",
  weekly_availability: [
    { _id: "slot1", dayOfWeek: 1, startTime: "18:00", endTime: "19:00", capacity: 1, isActive: true },
  ],
  selected_class: [
    {
      class_id: class10,
      price: 1000,
      subject: [
        { subject_id: maths, subject_price: 500 },
        { subject_id: physics, subject_price: 450 },
      ],
    },
  ],
};

export const booking = {
  _id: "book1",
  studentName: "Sam Test",
  email: "student@test.local",
  phone: "9000000002",
  mentorId: { _id: "mentor1", firstName: "Maya", lastName: "Test", email: "mentor@test.local" },
  studentId: { _id: "student1", firstName: "Sam", email: "student@test.local" },
  bookingStatus: "confirmed",
  paymentStatus: "pending",
  paymentFrequency: "monthly",
  bookingType: "individual",
  totalAmount: 1500,
  classStartDate: "2026-01-05T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  selectedClass: { class_id: class10, price: 1000, subject: [] },
  selectedSubjects: ["sub1"],
  remarks: "",
};

export const enquiry = {
  _id: "enq1",
  studentName: "Ravi Kumar",
  email: "ravi@test.local",
  phone: "9000000088",
  mentorId: "mentor1",
  mentorName: "Maya Test",
  selectedSyllabus: "cbse",
  classId: "cls1",
  className: "class 10",
  enquiryType: "subject-wise",
  subjects: [{ subjectId: "sub1", name: "maths", price: 500 }],
  estimatedAmount: 500,
  status: "new",
  bookingId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

export const session = {
  _id: "ses1",
  bookingId: { _id: "book1", studentName: "Sam Test", selectedClass: { class_id: class10 } },
  mentorId: { _id: "mentor1", firstName: "Maya", lastName: "Test" },
  studentId: { _id: "student1", firstName: "Sam" },
  date: "2026-01-06T00:00:00.000Z",
  startTime: "10:00",
  endTime: "11:30",
  durationMinutes: 90,
  subjectName: "maths",
  status: "logged",
  notes: "",
  invoiceId: null,
};

export const invoice = {
  _id: "inv1",
  invoiceNumber: "SH-INV-1",
  studentName: "Sam Test",
  email: "student@test.local",
  mentorName: "Maya Test",
  mentorId: "mentor1",
  periodLabel: "January",
  lineItems: [{ description: "maths", quantity: 1, unit: "hour", rate: 500, amount: 500 }],
  amount: 500,
  status: "payment_due",
  daysOverdue: 0,
};

export const page = (totalPages = 1, totalRecords = 1) => ({
  currentPage: 1,
  totalPages,
  totalRecords,
  limit: 10,
});
export const bookings = (...list: object[]) => ({
  bookings: list,
  pagination: page(1, list.length),
});
/** The `{ data, total }` shape used by the older list endpoints. */
export const list = (...data: object[]) => ({ data, total: data.length, totalPages: 1, page: 1 });
