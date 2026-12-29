import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../app'
import Auth from '../models/Auth'
import { seedAdmin, seedMentor, seedStudent } from './helpers'

const app = createApp()

describe('Mentor flow', () => {
  describe('POST /api/mentor (public application)', () => {
    it('creates a mentor application', async () => {
      const admin = await seedAdmin()
      const res = await request(app)
        .post('/api/mentor')
        .set('Authorization', admin.token)
        .send({ email: 'mentor1@test.com', name: 'Mentor One', phone: '9991110000', place: 'City', message: 'hi' })
      expect(res.status).toBe(201)
    })

    it('rejects a duplicate mentor email', async () => {
      const admin = await seedAdmin()
      await request(app).post('/api/mentor').set('Authorization', admin.token)
        .send({ email: 'dupmentor@test.com', name: 'M', phone: '9991110001', place: 'C', message: 'x' })
      const res = await request(app).post('/api/mentor').set('Authorization', admin.token)
        .send({ email: 'dupmentor@test.com', name: 'M', phone: '9991110002', place: 'C', message: 'x' })
      expect(res.status).toBe(400)
    })

    const form = { email: 'New@Test.com', name: 'New Mentor', phone: '9991110003', place: 'City', message: 'hello' }

    it('lets a visitor apply without logging in, pending approval', async () => {
      const res = await request(app).post('/api/mentor').send(form)
      expect(res.status).toBe(201)
      const saved = await Auth.findOne({ email: 'new@test.com' }).lean()
      expect(saved).toMatchObject({
        role: 'TUTOR', admin_approve: false, firstName: 'New Mentor',
        phoneNumber: '9991110003', message: 'hello',
      })
    })

    it('ignores privileged fields sent with an application', async () => {
      const res = await request(app).post('/api/mentor').send({
        ...form, role: 'ADMIN', admin_approve: true, password: 'Chosen123',
        rewardBalance: 9999, rating: '5', emailVerified: true,
      })
      expect(res.status).toBe(201)
      const saved = await Auth.findOne({ email: 'new@test.com' }).lean()
      expect(saved).toMatchObject({ role: 'TUTOR', admin_approve: false, rewardBalance: 0, emailVerified: false })
      expect(saved?.password).not.toBe('Chosen123')
      expect(saved?.rating).toBeUndefined()
    })

    it('rejects an invalid or non-text email, and a repeated phone number', async () => {
      for (const email of ['nope', { $ne: null }]) {
        expect((await request(app).post('/api/mentor').send({ ...form, email })).status).toBe(400)
      }
      await request(app).post('/api/mentor').send(form)
      const res = await request(app).post('/api/mentor').send({ ...form, email: 'other@test.com' })
      expect(res.status).toBe(400)
    })
  })

  describe('PUT /api/mentor/:id (profile edit)', () => {
    const put = (id: string, token: string, body: object) =>
      request(app).put(`/api/mentor/${id}`).set('Authorization', token).send(body)

    it('saves the mentor’s own profile without returning secrets', async () => {
      const mentor = await seedMentor()
      const res = await put(mentor.id, mentor.token, {
        firstName: 'Asha', location: 'Kochi', payment_details: { upi_id: 'a@upi' },
        is_first_login: false, completed_profile: true,
      })
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({ firstName: 'Asha', location: 'Kochi', completed_profile: true })
      expect(res.body.data).not.toHaveProperty('password')
    })

    it('ignores privileged fields', async () => {
      const mentor = await seedMentor()
      const res = await put(mentor.id, mentor.token, {
        firstName: 'Asha', role: 'ADMIN', password: 'x', rating: '5',
        rewardBalance: 9999, custom_fee_enabled: true, isActive: false,
      })
      expect(res.status).toBe(200)
      const saved = await Auth.findById(mentor.id).lean()
      expect(saved).toMatchObject({
        firstName: 'Asha', role: 'TUTOR', password: mentor.user.password,
        rewardBalance: 0, custom_fee_enabled: false, isActive: true,
      })
      expect(saved?.rating).toBeUndefined()
    })

    it('blocks editing another mentor’s profile or availability', async () => {
      const mentor = await seedMentor()
      const other = await seedMentor()
      expect((await put(other.id, mentor.token, { firstName: 'Hacked' })).status).toBe(403)
      expect((await put(`${other.id}/availability`, mentor.token, { is_available: false })).status).toBe(403)
      expect(await Auth.findById(other.id).lean()).toMatchObject({ firstName: 'Test', is_available: true })
    })

    it('lets an admin toggle custom fees without wiping the rest of the profile', async () => {
      const admin = await seedAdmin()
      const mentor = await seedMentor({
        additional_details: 'bio',
        weekly_availability: [{ dayOfWeek: 1, startTime: '18:00', endTime: '19:00' }],
      })
      expect((await put(mentor.id, admin.token, { custom_fee_enabled: true })).status).toBe(200)
      const saved = await Auth.findById(mentor.id).lean()
      expect(saved).toMatchObject({ custom_fee_enabled: true, additional_details: 'bio' })
      expect(saved?.weekly_availability?.length).toBe(1)
    })

    it('cannot edit an account that is not a mentor', async () => {
      const admin = await seedAdmin()
      const student = await seedStudent()
      expect((await put(student.id, admin.token, { firstName: 'X' })).status).toBe(404)
    })
  })

  describe('PUT /api/mentor/:id (approve)', () => {
    it('admin approves a mentor and gets credentials + email sent', async () => {
      const admin = await seedAdmin()
      const mentor = await seedMentor({ admin_approve: false })
      const res = await request(app)
        .put(`/api/mentor/${mentor.id}`)
        .set('Authorization', admin.token)
        .send({ admin_approve: true })
      expect(res.status).toBe(200)
      expect(res.body.credentials).toBeTruthy()
      expect(res.body.emailSent).toBe(true)
    })

    it('blocks a non-admin from approving (403)', async () => {
      const mentor = await seedMentor({ admin_approve: false })
      const res = await request(app)
        .put(`/api/mentor/${mentor.id}`)
        .set('Authorization', mentor.token)
        .send({ admin_approve: true })
      expect(res.status).toBe(403)
    })
  })

  describe('POST /api/mentor/:id/resend-credentials', () => {
    it('returns fresh credentials', async () => {
      const admin = await seedAdmin()
      const mentor = await seedMentor()
      const res = await request(app)
        .post(`/api/mentor/${mentor.id}/resend-credentials`)
        .set('Authorization', admin.token)
      expect(res.status).toBe(200)
      expect(res.body.credentials?.email).toBeTruthy()
    })
  })

  describe('PUT /api/mentor/:id/availability', () => {
    it('mentor sets their weekly availability', async () => {
      const mentor = await seedMentor()
      const res = await request(app)
        .put(`/api/mentor/${mentor.id}/availability`)
        .set('Authorization', mentor.token)
        .send({
          is_available: true,
          weekly_availability: [
            { dayOfWeek: 1, startTime: '18:00', endTime: '19:00', capacity: 1 },
            { dayOfWeek: 6, startTime: '10:00', endTime: '11:00', capacity: 3 },
          ],
        })
      expect(res.status).toBe(200)
      expect(res.body.data.weekly_availability.length).toBe(2)
    })

    it('rejects overlapping slots on the same day', async () => {
      const mentor = await seedMentor()
      const res = await request(app)
        .put(`/api/mentor/${mentor.id}/availability`)
        .set('Authorization', mentor.token)
        .send({
          weekly_availability: [
            { dayOfWeek: 1, startTime: '18:00', endTime: '19:30' },
            { dayOfWeek: 1, startTime: '19:00', endTime: '20:00' },
          ],
        })
      expect(res.status).toBe(400)
    })

    it('rejects endTime before startTime', async () => {
      const mentor = await seedMentor()
      const res = await request(app)
        .put(`/api/mentor/${mentor.id}/availability`)
        .set('Authorization', mentor.token)
        .send({
          weekly_availability: [
            { dayOfWeek: 2, startTime: '19:00', endTime: '18:00' },
          ],
        })
      expect(res.status).toBe(400)
    })
  })

  describe('GET /api/mentor/:id/availability (public)', () => {
    it('returns active slots with remaining seats', async () => {
      const mentor = await seedMentor()
      await request(app)
        .put(`/api/mentor/${mentor.id}/availability`)
        .set('Authorization', mentor.token)
        .send({
          weekly_availability: [
            { dayOfWeek: 1, startTime: '18:00', endTime: '19:00', capacity: 2 },
          ],
        })
      const res = await request(app).get(`/api/mentor/${mentor.id}/availability`)
      expect(res.status).toBe(200)
      expect(res.body.slots.length).toBe(1)
      expect(res.body.slots[0].recurringRemaining).toBe(2)
    })
  })

  describe('DELETE /api/mentor/:id', () => {
    it('admin deletes a mentor', async () => {
      const admin = await seedAdmin()
      const mentor = await seedMentor()
      const res = await request(app).delete(`/api/mentor/${mentor.id}`).set('Authorization', admin.token)
      expect(res.status).toBe(200)
    })

    it('blocks a non-admin', async () => {
      const mentor = await seedMentor()
      const res = await request(app).delete(`/api/mentor/${mentor.id}`).set('Authorization', mentor.token)
      expect(res.status).toBe(403)
    })
  })

  describe('GET /api/mentor (public)', () => {
    it('lists mentors', async () => {
      await seedMentor()
      const res = await request(app).get('/api/mentor')
      expect(res.status).toBe(200)
      expect(Array.isArray(res.body.data)).toBe(true)
    })

    it('gets a single mentor by id', async () => {
      const mentor = await seedMentor()
      const res = await request(app).get(`/api/mentor?id=${mentor.id}`)
      expect(res.status).toBe(200)
      expect(res.body.data._id).toBe(mentor.id)
    })

    describe('private details', () => {
      const PRIVATE = {
        phoneNumber: '9998887777',
        id_proof: 'https://img/id.png',
        message: 'application note',
        rewardBalance: 100,
        payment_details: { back_account: '000111222', upi_id: 'test@upi' },
      }
      const SECRET = { emailVerificationOTP: '123456', fcmTokens: ['device-token'] }
      const PUBLIC_KEYS = [
        '_id', 'firstName', 'lastName', 'role', 'profile_pic', 'experience',
        'education_qualification', 'additional_details', 'location', 'rating',
        'selected_class', 'custom_fee_enabled', 'weekly_availability',
        'is_available', 'is_first_login', 'completed_profile',
      ]
      const get = (query: string, token?: string) => {
        const r = request(app).get(`/api/mentor${query}`)
        return token ? r.set('Authorization', token) : r
      }
      const expectPublicOnly = (m: Record<string, unknown>) => {
        expect(m.firstName).toBe('Test')
        expect(Object.keys(m).filter(k => !PUBLIC_KEYS.includes(k))).toEqual([])
      }
      const expectPrivateNoSecrets = (m: any) => {
        expect(m.email).toBeTruthy()
        expect(m.phoneNumber).toBe(PRIVATE.phoneNumber)
        expect(m.payment_details.back_account).toBe('000111222')
        for (const k of ['password', 'otpExpiry', ...Object.keys(SECRET)]) {
          expect(m).not.toHaveProperty(k)
        }
      }

      it('are hidden from visitors, students and other mentors', async () => {
        const mentor = await seedMentor({ ...PRIVATE, ...SECRET })
        const student = await seedStudent()
        const other = await seedMentor()
        for (const token of [undefined, student.token, other.token]) {
          const list = await get('?type=approve&limit=100', token)
          expect(list.status).toBe(200)
          expect(list.body.data.length).toBe(2)
          list.body.data.forEach(expectPublicOnly)
          expectPublicOnly((await get(`?id=${mentor.id}`, token)).body.data)
        }
      })

      it('are visible to an admin and to the mentor themselves, without secrets', async () => {
        const mentor = await seedMentor({ ...PRIVATE, ...SECRET })
        const admin = await seedAdmin()
        expectPrivateNoSecrets((await get('?type=approve', admin.token)).body.data[0])
        expectPrivateNoSecrets((await get(`?id=${mentor.id}`, admin.token)).body.data)
        expectPrivateNoSecrets((await get(`?id=${mentor.id}`, mentor.token)).body.data)
      })

      it('shows pending applications only to admins', async () => {
        const pending = await seedMentor({ admin_approve: false })
        const admin = await seedAdmin()
        expect((await get('')).body.data).toEqual([])
        expect((await get(`?id=${pending.id}`)).status).toBe(404)
        expect((await get('', admin.token)).body.data[0]._id).toBe(pending.id)
        expect((await get(`?id=${pending.id}`, admin.token)).status).toBe(200)
      })

      it('gives a disabled admin only the public view', async () => {
        await seedMentor(PRIVATE)
        const admin = await seedAdmin({ isActive: false })
        expectPublicOnly((await get('?type=approve', admin.token)).body.data[0])
      })

      it('401s on an invalid token so the client refreshes its session', async () => {
        expect((await get('?type=approve', 'Bearer not-a-token')).status).toBe(401)
      })
    })

    it('404s for an unknown mentor id', async () => {
      const res = await request(app).get('/api/mentor?id=64b64b64b64b64b64b64b64b')
      expect(res.status).toBe(404)
    })
  })
})
