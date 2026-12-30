/**
 * LOCAL TEST SERVER — `npm run dev:test`
 *
 * Runs the real API against a throwaway in-memory MongoDB with sample data, so
 * every role can be tried without touching the dev or live database. Nothing is
 * kept: restart to get a clean copy. It never uses the values in backend/.env.
 *
 * Test logins (they exist only inside this throwaway database):
 *   admin@test.local    student@test.local    mentor@test.local
 *   newmentor@test.local (approved, but has not filled in a profile yet)
 *   Password for all of them: Password123      Sign-up code: 123456
 */
import fs from 'node:fs'
import path from 'node:path'

const PORT = process.env.TEST_PORT || '5050'
const PASSWORD = 'Password123'

// Blank every key from backend/.env FIRST: dotenv never overrides a variable
// that already exists, so real databases and services stay unreachable.
const envFile = path.resolve(process.cwd(), '.env')
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const key = line.match(/^\s*([A-Z0-9_]+)\s*=/)?.[1]
    if (key) process.env[key] = ''
  }
}
Object.assign(process.env, {
  NODE_ENV: 'development',
  PORT,
  AUTH_ENFORCED: 'true',
  ACCESS_TOKEN_SECRET: 'local-test-access',
  REFRESH_TOKEN_SECRET: 'local-test-refresh',
  RAZORPAY_KEY_ID: 'local-test',
  RAZORPAY_SECRET_KEY: 'local-test',
  CORS_ORIGINS: 'http://localhost:8080,http://localhost:5173',
  FRONTEND_URL: 'http://localhost:8080',
  DEV_OTP_CODE: '123456',
  BREVO_API_KEY: '',
  DATABASE_URL: '',
})

const main = async () => {
  const { MongoMemoryServer } = await import('mongodb-memory-server')
  const mongoose = (await import('mongoose')).default
  const { createApp } = await import('../src/app.js')
  const Auth = (await import('../src/models/Auth.js')).default
  const Classes = (await import('../src/models/Classes.js')).default
  const Subject = (await import('../src/models/Subject.js')).default
  const InqueryForm = (await import('../src/models/Inquery-form.js')).default
  const { encryptPassword } = await import('../src/helpers/Auth.js')

  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  await new Promise<void>((resolve) => createApp().listen(Number(PORT), () => resolve()))

  // ---- Catalogue -------------------------------------------------------------
  const [maths, physics, english] = await Subject.create(
    ['maths', 'physics', 'english'].map((name) => ({ name, type: 'subject' })),
    { ordered: true }
  )
  await Subject.create(
    ['cbse', 'state'].map((name) => ({ name, type: 'syllabus' })),
    { ordered: true }
  )
  const [class10] = await Classes.create(
    [
      {
        class: 'class 10',
        syllabus: 'cbse',
        basePrice: '1000',
        sortOrder: 1,
        subjects: [
          { subjectId: maths._id, price: 500 },
          { subjectId: physics._id, price: 450 },
        ],
      },
      {
        class: 'class 8',
        syllabus: 'state',
        basePrice: '800',
        sortOrder: 2,
        subjects: [{ subjectId: english._id, price: 300 }],
      },
    ],
    { ordered: true }
  )

  // ---- Accounts --------------------------------------------------------------
  const password = await encryptPassword(PASSWORD)
  const account = (role: string, first: string, email: string, n: number, extra = {}) =>
    Auth.create({
      role,
      firstName: first,
      lastName: 'Test',
      email,
      phoneNumber: `900000000${n}`,
      password,
      emailVerified: true,
      completed_profile: true,
      is_first_login: false,
      referralCode: `TEST0${n}`,
      ...extra,
    } as any)

  await account('ADMIN', 'Asha', 'admin@test.local', 1)
  const student = await account('STUDENT', 'Sam', 'student@test.local', 2)
  const mentor = await account('TUTOR', 'Maya', 'mentor@test.local', 3, {
    admin_approve: true,
    education_qualification: 'MSc Mathematics',
    experience: '6 years',
    location: 'Kochi',
    gender: 'female',
    additional_details: '<p>Patient maths and physics teacher.</p>',
    selected_class: [
      {
        class_id: class10._id,
        price: 1000,
        subject: [
          { subject_id: maths._id, subject_price: 500 },
          { subject_id: physics._id, subject_price: 450 },
        ],
      },
    ],
    weekly_availability: [
      { dayOfWeek: 1, startTime: '18:00', endTime: '19:00', capacity: 1 },
      { dayOfWeek: 3, startTime: '18:00', endTime: '19:00', capacity: 5 },
    ],
  })
  await account('TUTOR', 'Nikhil', 'newmentor@test.local', 4, {
    admin_approve: true,
    completed_profile: false,
    is_first_login: true,
  })
  await account('TUTOR', 'Priya', 'applicant@test.local', 5, {
    admin_approve: false,
    completed_profile: false,
    is_first_login: true,
  })
  await InqueryForm.create({
    name: 'Walk-in Parent',
    email: 'parent@test.local',
    phoneNumber: '9000000099',
    place: 'Kochi',
    subject: 'maths',
    message: 'Looking for weekend classes.',
  })

  // ---- Bookings, through the real API so they follow the real rules ----------
  const api = async (method: string, url: string, token: string, body?: unknown) => {
    const res = await fetch(`http://localhost:${PORT}/api${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(`seed ${method} ${url} → ${res.status} ${JSON.stringify(data)}`)
    return data
  }
  const login = async (email: string) =>
    (await api('POST', '/auth/login', '', { email, password: PASSWORD })).token as string
  const [adminT, studentT, mentorT] = await Promise.all(
    ['admin@test.local', 'student@test.local', 'mentor@test.local'].map(login)
  )

  const today = new Date().toISOString().slice(0, 10)
  const lastWeek = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10)
  const book = async (subject: any, price: number, paymentFrequency: string) =>
    (
      await api('POST', '/booking', studentT, {
        studentId: student.id,
        mentorId: mentor.id,
        studentName: 'Sam Test',
        email: student.email,
        phone: '9000000002',
        sessionType: 'recurring',
        agreeToTerms: true,
        selectedSyllabus: 'cbse',
        bookingType: 'individual',
        totalAmount: price,
        paymentFrequency,
        classStartDate: today,
        selectedSubjects: [String(subject._id)],
        selectedClass: {
          class_id: { _id: class10.id, class: 'class 10', syllabus: 'cbse' },
          price: 1000,
          subject: [
            { subject_id: { _id: String(subject._id), name: subject.name }, subject_price: price },
          ],
        },
      })
    ).newBooking._id as string

  // 1) metered + confirmed, one verified (invoiced) and one waiting session
  const metered = await book(maths, 500, 'per-session')
  await api('PATCH', `/booking/${metered}/approve`, adminT)
  await api('PATCH', `/booking/${metered}/teacher-accept`, mentorT)
  for (const [startTime, endTime, verify] of [
    ['08:00', '09:00', true],
    ['10:00', '11:00', false],
  ] as const) {
    const res = await api('POST', '/sessions', mentorT, {
      bookingId: metered,
      date: today,
      startTime,
      endTime,
    })
    if (verify) await api('PATCH', `/sessions/${(res.session ?? res.data)._id}/verify`, adminT)
  }
  // 2) approved by the admin, waiting for the teacher
  const waiting = await book(physics, 450, 'monthly')
  await api('PATCH', `/booking/${waiting}/approve`, adminT)
  // 3) flat-fee booking made by the admin, already due
  await api('POST', '/booking/admin', adminT, {
    studentName: 'Sam Test',
    email: student.email,
    phone: '9000000002',
    mentorId: mentor.id,
    totalAmount: 1500,
    paymentFrequency: 'weekly',
    classStartDate: lastWeek,
    bookingType: 'subject-wise',
    selectedSyllabus: 'cbse',
    className: 'class 10',
    subjects: [{ subjectId: maths.id, name: 'maths', price: 1500 }],
  })
  // 4) a new enquiry and a review
  await api('POST', '/enquiry', studentT, {
    studentName: 'Ravi Kumar',
    email: 'ravi@test.local',
    phone: '9000000088',
    mentorId: mentor.id,
    enquiryType: 'subject-wise',
    selectedSyllabus: 'cbse',
    classId: class10.id,
    className: 'class 10',
    subjects: [{ subjectId: maths.id, name: 'maths', price: 500 }],
    message: 'Evenings please',
  })
  await api('POST', '/review', studentT, {
    studentId: student.id,
    mentorId: mentor.id,
    rating: 5,
    comment: 'Explains things clearly.',
  })

  console.log(`\n✅ Local test API ready on http://localhost:${PORT}/api (in-memory data)`)
}

main().catch((err) => {
  console.error('❌ Local test server failed:', err)
  process.exit(1)
})
