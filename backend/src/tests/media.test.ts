import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'

const { upload } = vi.hoisted(() => ({ upload: vi.fn() }))
vi.mock('../utils/cloudinary', () => ({ default: { uploader: { upload } } }))

import { createApp } from '../app'
import { seedMentor } from './helpers'

const app = createApp()
const image = Buffer.from('fake-image')

describe('Media upload', () => {
  beforeEach(() => {
    upload.mockReset()
    upload.mockResolvedValue({ secure_url: 'https://img/x.png', public_id: 'x', folder: 'scholarHub' })
  })

  it.each(['/api/media', '/api/media/upload'])('blocks anonymous uploads to %s', async path => {
    const res = await request(app).post(path)
    expect(res.status).toBe(401)
    expect(upload).not.toHaveBeenCalled()
  })

  it('lets a logged-in user upload', async () => {
    const mentor = await seedMentor()
    const res = await request(app)
      .post('/api/media')
      .set('Authorization', mentor.token)
      .attach('image', image, { filename: 'x.png', contentType: 'image/png' })
    expect(res.status).toBe(200)
    expect(res.body.url).toBe('https://img/x.png')
    expect(upload).toHaveBeenCalledOnce()
  })
})
