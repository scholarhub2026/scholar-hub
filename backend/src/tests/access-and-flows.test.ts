import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../app'
import Auth from '../models/Auth'
import Booking from '../models/Booking'
import Inquiry from '../models/Inquery-form'
import Payment from '../models/Payment'
import {
  seedAdmin,
  seedClass,
  seedMentor,
  seedStudent,
  seedSubject,
} from './helpers'

const app = createApp()

/** A confirmed flat-fee booking, made the way the admin makes them. */
const setup = async () => {
  const [admin, student, mentor, stranger, otherMentor] = await Promise.all([
    seedAdmin(),
    seedStudent({ firstName: 'Sam' }),
    seedMentor({ firstName: 'Maya' }),
    seedStudent(),
    seedMentor(),
  ])
  const res = await request(app)
    .post('/api/booking/admin')
    .set('Authorization', admin.token)
    .send({
      studentName: 'Sam',
      email: student.user.email,
      phone: '9999999999',
      mentorId: mentor.id,
      totalAmount: 1500,
      paymentFrequency: 'monthly',
      classStartDate: '2026-01-05',
    })
  expect(res.status).toBe(201)
  return { admin, student, mentor, stranger, otherMentor, bookingId: res.body.booking._id as string }
}

describe('who can see and change bookings', () => {
  it('lists bookings only for their owner or an admin', async () => {
    const s = await setup()
    const list = (id: string, token: string) =>
      request(app).get(`/api/booking/${id}`).set('Authorization', token)
    expect((await list(s.student.id, s.student.token)).status).toBe(200)
    expect((await list(s.student.id, s.admin.token)).status).toBe(200)
    expect((await list(s.student.id, s.stranger.token)).status).toBe(403)
    // An admin's id returns every booking, so it must not work for anyone else.
    expect((await list(s.admin.id, s.stranger.token)).status).toBe(403)
  })

  it('lets only an admin edit a booking', async () => {
    const s = await setup()
    const put = (token: string) =>
      request(app)
        .put(`/api/booking/${s.bookingId}`)
        .set('Authorization', token)
        .send({ totalAmount: 1, paymentStatus: 'completed' })
    expect((await put(s.student.token)).status).toBe(403)
    expect((await put(s.mentor.token)).status).toBe(403)
    expect((await Booking.findById(s.bookingId))?.totalAmount).toBe(1500)
    expect((await put(s.admin.token)).status).toBe(200)
  })

  it('keeps a mentor out of another mentor’s earnings', async () => {
    const s = await setup()
    const get = (token: string) =>
      request(app).get(`/api/booking/mentor/${s.mentor.id}/earnings`).set('Authorization', token)
    expect((await get(s.otherMentor.token)).status).toBe(403)
    expect((await get(s.mentor.token)).status).toBe(200)
  })

  it('keeps session logs to the booking’s own mentor and student', async () => {
    const s = await setup()
    const url = `/api/bookingLog/${s.bookingId}`
    const log = { date: '2026-01-06', startTime: '10:00', endTime: '11:00' }
    const post = (token: string, body = log) =>
      request(app).post(url).set('Authorization', token).send(body)

    expect((await post(s.otherMentor.token)).status).toBe(403)
    expect((await post(s.mentor.token, { ...log, endTime: '09:00' })).status).toBe(400)
    expect((await post(s.mentor.token)).status).toBe(200)

    const get = (token: string) => request(app).get(url).set('Authorization', token)
    expect((await get(s.stranger.token)).status).toBe(403)
    const mine = await get(s.student.token)
    expect(mine.body.bookingLogs).toHaveLength(1)

    const edit = (token: string) =>
      request(app)
        .put(`${url}/${mine.body.bookingLogs[0]._id}`)
        .set('Authorization', token)
        .send({ endTime: '12:00' })
    expect((await edit(s.otherMentor.token)).status).toBe(403)
    expect((await edit(s.mentor.token)).body.bookingLogs[0].endTime).toBe('12:00')
  })

  it('does not let a student review in someone else’s name', async () => {
    const s = await setup()
    const post = (token: string) =>
      request(app)
        .post('/api/review')
        .set('Authorization', token)
        .send({ studentId: s.student.id, mentorId: s.mentor.id, rating: 1 })
    expect((await post(s.stranger.token)).status).toBe(403)
    expect((await post(s.student.token)).status).toBe(201)
  })
})

describe('booking search and earnings', () => {
  it('finds a match that is not on the first page', async () => {
    const s = await setup()
    const base = (await Booking.findById(s.bookingId))!.toObject()
    for (let i = 0; i < 6; i++) {
      const { _id, ...rest } = base as any
      await Booking.create({ ...rest, studentName: `Filler ${i}`, email: `f${i}@test.com`, studentId: s.stranger.id, mentorId: s.otherMentor.id })
    }
    const search = async (term: string) =>
      (
        await request(app)
          .get(`/api/booking/${s.admin.id}`)
          .query({ page: 1, limit: 5, search: term })
          .set('Authorization', s.admin.token)
      ).body
    const byMentor = await search('maya')
    expect(byMentor.bookings).toHaveLength(1)
    expect(byMentor.pagination.totalRecords).toBe(1)
    // Regex characters are plain text, not a crash.
    expect((await search('(')).bookings).toEqual([])
  })

  it('counts fees the admin collected in the mentor’s earnings, not voided ones', async () => {
    const s = await setup()
    const paid = await request(app)
      .post(`/api/booking/${s.bookingId}/payments`)
      .set('Authorization', s.admin.token)
      .send({ amount: 1500, method: 'cash' })
    expect(paid.status).toBe(200)
    const earnings = async () =>
      (
        await request(app)
          .get(`/api/booking/mentor/${s.mentor.id}/earnings`)
          .set('Authorization', s.mentor.token)
      ).body.data
    expect(await earnings()).toMatchObject({ totalEarnings: 1500, thisMonthEarnings: 1500 })
    await Payment.updateMany({}, { status: 'void' })
    expect((await earnings()).totalEarnings).toBe(0)
  })
})

describe('validation errors never look like an expired session (401)', () => {
  it('subjects: duplicate name is 409, and the active switch works', async () => {
    const admin = await seedAdmin()
    const [maths, physics] = [await seedSubject('maths'), await seedSubject('physics')]
    const put = (id: unknown, body: object) =>
      request(app).put(`/api/subject/${id}`).set('Authorization', admin.token).send(body)

    expect((await put(maths._id, { name: 'physics' })).status).toBe(409)
    expect((await put(maths._id, {})).status).toBe(400)
    const off = await put(maths._id, { name: 'maths', isActive: false })
    expect(off.status).toBe(201)
    expect(off.body.data.isActive).toBe(false)

    // Creating a hidden subject again brings it back.
    const create = (name: string) =>
      request(app).post('/api/subject/subject').set('Authorization', admin.token).send({ name })
    expect((await create('Maths')).body.data).toMatchObject({ _id: String(maths._id), isActive: true })
    expect((await create(physics.name)).status).toBe(409)
  })

  it('password change and email code', async () => {
    const { id, token } = await seedStudent({ emailVerified: false })
    const put = (body: object) =>
      request(app).put(`/api/auth/${id}`).set('Authorization', token).send(body)
    expect((await put({ password: 'NewPass1!' })).status).toBe(400)
    expect((await put({ password: 'NewPass1!', confirmPassword: 'x' })).status).toBe(400)
    expect((await request(app).post(`/api/auth/verify/${id}`).send({})).status).toBe(400)
  })

  it('login without a password is a single clean 400', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'a@test.com' })
    expect(res.status).toBe(400)
  })
})

describe('sign-up code', () => {
  it('verifies the account with the right code only', async () => {
    process.env.DEV_OTP_CODE = '123456'
    try {
      const res = await request(app).post('/api/auth/signin').send({
        email: 'code@test.com', phoneNumber: '9990007771', firstName: 'C', lastName: 'D', password: 'Password123',
      })
      const verify = (otp: string) =>
        request(app).post(`/api/auth/verify/${res.body.data.userId}`).send({ otp })
      expect((await verify('000000')).status).toBe(400)
      expect((await verify('123456')).status).toBe(201)
      expect((await Auth.findOne({ email: 'code@test.com' }))?.emailVerified).toBe(true)
    } finally {
      delete process.env.DEV_OTP_CODE
    }
  })
})

describe('enquiry status', () => {
  it('stores "IN PROGRESS" as the valid IN_PROGRESS and rejects unknown values', async () => {
    const admin = await seedAdmin()
    const doc = await Inquiry.create({
      name: 'A', email: 'a@test.com', phoneNumber: '1', place: 'Kochi', subject: 'class 10',
    })
    const put = (status: string) =>
      request(app).put(`/api/inquery-form/${doc._id}`).set('Authorization', admin.token).send({ status })
    expect((await put('IN PROGRESS')).body.data.status).toBe('IN_PROGRESS')
    expect((await put('whatever')).status).toBe(400)
  })
})

describe('mentor list', () => {
  it('reports the total so the admin can page past the first five', async () => {
    const admin = await seedAdmin()
    for (let i = 0; i < 6; i++) await seedMentor({ admin_approve: false })
    const res = await request(app).get('/api/mentor?page=2&limit=5').set('Authorization', admin.token)
    expect(res.body).toMatchObject({ total: 6, totalPages: 2 })
    expect(res.body.data).toHaveLength(1)
  })

  it('shows a mentor the admin created from the Users page', async () => {
    const admin = await seedAdmin()
    await request(app).post('/api/users').set('Authorization', admin.token).send({
      email: 'made@test.com', firstName: 'Made', lastName: 'Mentor', role: 'TUTOR', password: 'Password123',
    })
    const res = await request(app).get('/api/mentor?type=approve').set('Authorization', admin.token)
    expect(res.body.data.map((m: any) => m.email)).toContain('made@test.com')
  })

  it('keeps a finished mentor visible after a password reset', async () => {
    const admin = await seedAdmin()
    const done = await seedMentor({ completed_profile: true, is_first_login: false })
    const fresh = await seedMentor({ completed_profile: false })
    for (const m of [done, fresh]) {
      await request(app).post(`/api/mentor/${m.id}/resend-credentials`).set('Authorization', admin.token)
    }
    expect((await Auth.findById(done.id))?.is_first_login).toBe(false)
    expect((await Auth.findById(fresh.id))?.is_first_login).toBe(true)
  })
})

describe('classes', () => {
  it('frees the sort order of a deleted class', async () => {
    const admin = await seedAdmin()
    const cls = await seedClass({ sortOrder: 7 })
    await request(app).delete(`/api/classes/${cls._id}`).set('Authorization', admin.token)
    const subject = await seedSubject()
    const res = await request(app).post('/api/classes').set('Authorization', admin.token).send({
      class: 'class 9', syllabus: 'cbse', basePrice: 100, sortOrder: 7,
      subjects: [{ subjectId: subject._id, price: 10 }],
    })
    expect(res.status).toBe(200)
  })
})

describe('a mentor who switched off "Accepting bookings"', () => {
  it('gets no new enquiries until switched back on', async () => {
    const mentor = await seedMentor()
    const flip = (is_available: boolean) =>
      request(app)
        .put(`/api/mentor/${mentor.id}/availability`)
        .set('Authorization', mentor.token)
        .send({ is_available })
    const enquire = () =>
      request(app).post('/api/enquiry').send({
        studentName: 'A', email: 'a@test.com', phone: '1', mentorId: mentor.id, enquiryType: 'demo',
      })
    expect((await flip(false)).status).toBe(200)
    expect((await enquire()).status).toBe(409)
    await flip(true)
    expect((await enquire()).status).toBe(201)
  })
})

describe('prices shown to students', () => {
  // Class list: ₹1500 / ₹800. The mentor saved ₹1800 / ₹0.
  const seed = async (custom_fee_enabled: boolean) => {
    const subject = await seedSubject()
    const cls = await seedClass({ subject, basePrice: '1500', price: 800 })
    const mentor = await seedMentor({
      custom_fee_enabled,
      selected_class: [
        { class_id: cls._id, price: 1800, subject: [{ subject_id: subject._id, subject_price: 0 }] },
      ],
    })
    return { subject, cls, mentor }
  }
  const pricesIn = (m: any) => [
    Number(m.selected_class[0].price),
    Number(m.selected_class[0].subject[0].subject_price),
  ]

  it('are the class prices while custom fees are off, in the list and the profile', async () => {
    const { mentor, subject } = await seed(false)
    const student = await seedStudent()
    const one = await request(app).get(`/api/mentor?id=${mentor.id}`).set('Authorization', student.token)
    expect(pricesIn(one.body.data)).toEqual([1500, 800])
    expect(one.body.data.selected_class[0].subject[0].subject_id.name).toBe(subject.name)
    const list = await request(app).get('/api/mentor')
    expect(pricesIn(list.body.data[0])).toEqual([1500, 800])
  })

  it('are the mentor prices once an admin turns custom fees on', async () => {
    const { mentor } = await seed(true)
    const res = await request(app).get(`/api/mentor?id=${mentor.id}`)
    expect(pricesIn(res.body.data)).toEqual([1800, 0])
  })

  it('leave the stored prices visible to the mentor and admin, who edit them', async () => {
    const { mentor } = await seed(false)
    const admin = await seedAdmin()
    for (const token of [mentor.token, admin.token]) {
      const res = await request(app).get(`/api/mentor?id=${mentor.id}`).set('Authorization', token)
      expect(pricesIn(res.body.data)).toEqual([1800, 0])
    }
  })

  it('survive a class that was deleted', async () => {
    const { mentor, cls } = await seed(false)
    await cls.deleteOne()
    expect((await request(app).get('/api/mentor')).status).toBe(200)
    expect((await request(app).get(`/api/mentor?id=${mentor.id}`)).status).toBe(200)
  })

  it('decide the enquiry fee, whatever price the browser sends', async () => {
    const { mentor, cls, subject } = await seed(false)
    const res = await request(app).post('/api/enquiry').send({
      studentName: 'A', email: 'a@test.com', phone: '1', mentorId: mentor.id,
      enquiryType: 'subject-wise', classId: String(cls._id),
      subjects: [{ subjectId: String(subject._id), name: 'maths', price: 1 }],
    })
    expect(res.status).toBe(201)
    expect(res.body.enquiry.estimatedAmount).toBe(800)
    expect(res.body.enquiry.subjects[0].price).toBe(800)
  })
})
