import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { createApp } from '../app'
import Auth from '../models/Auth'
import { sentMails } from './stubs/mailService'
import { seedUser, seedStudent, bearer } from './helpers'
import jwt from 'jsonwebtoken'

const app = createApp()

describe('Auth flow', () => {
  describe('POST /api/auth/signin (register)', () => {
    it('registers a new student and returns a token', async () => {
      const res = await request(app).post('/api/auth/signin').send({
        email: 'newuser@test.com',
        phoneNumber: '9990001111',
        firstName: 'New',
        lastName: 'User',
        password: 'Password123',
      })
      expect(res.status).toBe(201)
      expect(res.body?.data?.token).toBeTruthy()
      expect(res.body?.data?.role).toBe('STUDENT')
    })

    it('emails a working verification code and never the password', async () => {
      const email = 'verify@test.com'
      const res = await request(app).post('/api/auth/signin').send({
        email, phoneNumber: '9990004444', firstName: 'New', lastName: 'User', password: 'Password123',
      })
      const mail = sentMails.find(m => m.to === email)
      expect(mail?.type).toBe('otp')
      expect(JSON.stringify(mail)).not.toContain('Password123')
      const verify = await request(app)
        .post(`/api/auth/verify/${res.body.data.userId}`)
        .send({ otp: mail?.data })
      expect(verify.status).toBe(201)
    })

    it('uses the fixed test code only when DEV_OTP_CODE is a 6-digit value', async () => {
      const signUpCode = async (email: string, phoneNumber: string) => {
        await request(app).post('/api/auth/signin').send({
          email, phoneNumber, firstName: 'Dev', lastName: 'User', password: 'Password123',
        })
        return sentMails.find(m => m.to === email)?.data
      }
      try {
        process.env.DEV_OTP_CODE = '246810'
        expect(await signUpCode('devotp1@test.com', '9990006661')).toBe('246810')
        process.env.DEV_OTP_CODE = 'yes'
        expect(await signUpCode('devotp2@test.com', '9990006662')).toMatch(/^\d{6}$/)
      } finally {
        delete process.env.DEV_OTP_CODE
      }
    })

    it('does not write the login token to the logs', async () => {
      const log = vi.spyOn(console, 'log')
      try {
        const res = await request(app).post('/api/auth/signin').send({
          email: 'nolog@test.com', phoneNumber: '9990005555', firstName: 'N', lastName: 'L', password: 'Password123',
        })
        expect(res.status).toBe(201)
        expect(JSON.stringify(log.mock.calls)).not.toContain(res.body.data.token)
      } finally {
        log.mockRestore()
      }
    })

    it('rejects a short password', async () => {
      const res = await request(app).post('/api/auth/signin').send({
        email: 'shortpw@test.com',
        phoneNumber: '9990002222',
        firstName: 'A',
        lastName: 'B',
        password: '123',
      })
      expect(res.status).toBe(400)
    })

    it('rejects a duplicate email', async () => {
      await seedUser({ email: 'dupe@test.com' })
      const res = await request(app).post('/api/auth/signin').send({
        email: 'dupe@test.com',
        phoneNumber: '9990003333',
        firstName: 'A',
        lastName: 'B',
        password: 'Password123',
      })
      expect(res.status).toBe(400)
    })

    it('rejects missing required fields', async () => {
      const res = await request(app).post('/api/auth/signin').send({ email: 'x@test.com' })
      expect(res.status).toBe(400)
    })
  })

  describe('POST /api/auth/login', () => {
    it('logs in with correct credentials', async () => {
      const { user, password } = await seedStudent({ email: 'login@test.com' })
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'login@test.com', password })
      expect(res.status).toBe(201)
      expect(res.body.token).toBeTruthy()
      // Refresh token is also returned in the body for native (mobile) clients.
      expect(res.body.refreshToken).toBeTruthy()
      expect(res.body.user.email).toBe(user.email)
      expect(res.body.user.role).toBe('STUDENT')
    })

    it('rejects a wrong password', async () => {
      await seedStudent({ email: 'wrongpw@test.com' })
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'wrongpw@test.com', password: 'nope' })
      expect(res.status).toBe(400)
    })

    it('rejects an unknown email', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'ghost@test.com', password: 'Password123' })
      expect(res.status).toBe(400)
    })

    it('rejects a disabled account', async () => {
      const { password } = await seedStudent({ email: 'disabled@test.com', isActive: false })
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'disabled@test.com', password })
      expect(res.status).toBe(400)
    })
  })

  describe('GET /api/auth/verify-token', () => {
    it('validates a good token', async () => {
      const { id } = await seedStudent()
      const res = await request(app)
        .get('/api/auth/verify-token')
        .set('Authorization', bearer(id))
      expect(res.status).toBe(200)
      expect(res.body.valid).toBe(true)
      expect(res.body.user.id).toBe(id)
    })

    it('rejects a missing token', async () => {
      const res = await request(app).get('/api/auth/verify-token')
      expect(res.status).toBe(401)
    })
  })

  describe('POST /api/auth/refresh', () => {
    it('issues a new access token from a refresh token', async () => {
      const { id } = await seedStudent()
      const refreshToken = jwt.sign({ _id: id }, process.env.REFRESH_TOKEN_SECRET as string)
      const res = await request(app).post('/api/auth/refresh').send({ refreshToken })
      expect(res.status).toBe(200)
      expect(res.body.token).toBeTruthy()
      // Rotated refresh token returned in the body for native clients.
      expect(res.body.refreshToken).toBeTruthy()
      expect(res.body.user.id).toBe(id)
    })

    it('rejects a missing refresh token', async () => {
      const res = await request(app).post('/api/auth/refresh').send({})
      expect(res.status).toBe(401)
    })
  })

  describe('PUT /api/auth/:id (account update)', () => {
    const put = (path: string, token: string, body: object) =>
      request(app).put(`/api/auth/${path}`).set('Authorization', token).send(body)
    const newPass = { password: 'Changed123', confirmPassword: 'Changed123' }

    it('lets a user change their own password and log in with it', async () => {
      const student = await seedStudent()
      expect((await put(student.id, student.token, newPass)).status).toBe(200)
      const login = await request(app).post('/api/auth/login')
        .send({ email: student.user.email, password: newPass.password })
      expect(login.status).toBe(201)
    })

    it('blocks changing another account’s password or push devices', async () => {
      const student = await seedStudent()
      const admin = await seedUser({ role: 'ADMIN' })
      expect((await put(admin.id, student.token, newPass)).status).toBe(403)
      expect((await put(`fcm-token/${admin.id}`, student.token, { token: 'spy' })).status).toBe(403)
      const saved = await Auth.findById(admin.id).lean()
      expect(saved?.password).toBe(admin.user.password)
      expect(saved?.fcmTokens).toEqual([])
    })

    it('never changes privileged fields', async () => {
      const student = await seedStudent()
      const res = await put(student.id, student.token, { firstName: 'New', role: 'ADMIN', rewardBalance: 999 })
      expect(res.status).toBe(200)
      expect(await Auth.findById(student.id).lean())
        .toMatchObject({ firstName: 'New', role: 'STUDENT', rewardBalance: 0 })
      expect((await put(student.id, student.token, { role: 'ADMIN' })).status).toBe(400)
    })

    it('requires re-verification after an email change', async () => {
      const student = await seedStudent()
      expect((await put(student.id, student.token, { email: 'moved@test.com' })).status).toBe(200)
      const saved = await Auth.findById(student.id).lean()
      expect(saved).toMatchObject({ email: 'moved@test.com', emailVerified: false })
      expect(saved?.emailVerificationOTP).toBeTruthy()
    })

    it('still lets a user register their own device for notifications', async () => {
      const student = await seedStudent()
      expect((await put(`fcm-token/${student.id}`, student.token, { token: 'mine' })).status).toBe(200)
    })
  })
})
