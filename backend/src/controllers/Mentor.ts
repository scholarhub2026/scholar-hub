import { encryptPassword } from '../helpers/Auth'
import AuthModal from '../models/Auth'
import { catchAsync } from '../utils/catchAsync'
import { generatePass } from '../utils/generatePassword'
import {
  mongooseIdValidator,
  validateRequiredFeilds,
} from '../utils/validateFeilds'
import { Request, Response } from 'express'

import { paginate } from '../utils/pagination'
import { sendMail } from '../utils/mailService'
import { sendPushToUser } from '../utils/pushService'
import { withBilledPrices } from '../utils/displayPrices'
import { getSlotUsage, TIME_RE, dateKey } from '../utils/availability'
import type { AuthedRequest } from '../middleware/auth'

/**
 * What anyone may see about a mentor. This is an allow-list on purpose: a field
 * added to the Auth model later stays private until it is listed here.
 */
const PUBLIC_MENTOR_FIELDS = [
  'firstName',
  'lastName',
  'role',
  'profile_pic',
  'experience',
  'education_qualification',
  'additional_details',
  'location',
  'rating',
  'selected_class',
  'custom_fee_enabled',
  'weekly_availability',
  'is_available',
  'is_first_login', // clients hide mentors who haven't finished onboarding
  'completed_profile',
].join(' ')

/** Never returned, not even to an admin or the mentor themselves. */
const SECRET_MENTOR_FIELDS =
  '-password -emailVerified -admin_approve -emailVerificationOTP -otpExpiry -fcmTokens'

/**
 * Profile fields a mentor may change on their own account (admins too). Anything
 * else in the payload is ignored, not rejected: the web form posts back the whole
 * record it loaded. Role, password, rating, rewards etc. must never be added.
 */
const EDITABLE_MENTOR_FIELDS = [
  'firstName',
  'lastName',
  'email',
  'phoneNumber',
  'gender',
  'location',
  'experience',
  'education_qualification',
  'additional_details',
  'message',
  'profile_pic',
  'id_proof',
  'payment_details',
  'selected_class',
  'weekly_availability',
  'is_available',
  'is_first_login',
  'completed_profile',
]

/** Decides whose rates are billed, so only an admin may switch it. */
const ADMIN_EDITABLE_MENTOR_FIELDS = [
  ...EDITABLE_MENTOR_FIELDS,
  'custom_fee_enabled',
]

interface WeeklySlotInput {
  _id?: string
  dayOfWeek: number
  startTime: string
  endTime: string
  capacity?: number
  isActive?: boolean
}

/**
 * Validate a weekly_availability payload. Returns an error string or null.
 * Rejects malformed entries and overlapping *active* slots on the same day.
 */
function validateWeeklyAvailability(slots: unknown): string | null {
  if (!Array.isArray(slots)) return 'weekly_availability must be an array'
  for (const s of slots as WeeklySlotInput[]) {
    if (
      typeof s.dayOfWeek !== 'number' ||
      !Number.isInteger(s.dayOfWeek) ||
      s.dayOfWeek < 0 ||
      s.dayOfWeek > 6
    ) {
      return 'dayOfWeek must be an integer 0–6'
    }
    if (!TIME_RE.test(s.startTime || '') || !TIME_RE.test(s.endTime || '')) {
      return 'startTime and endTime must be "HH:mm" (24h)'
    }
    if (s.endTime <= s.startTime) return 'endTime must be after startTime'
    if (
      s.capacity != null &&
      (!Number.isInteger(s.capacity) || s.capacity < 1)
    ) {
      return 'capacity must be an integer ≥ 1'
    }
  }
  const active = (slots as WeeklySlotInput[]).filter(s => s.isActive !== false)
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]
      const b = active[j]
      if (a.dayOfWeek !== b.dayOfWeek) continue
      // Half-open overlap: [aStart,aEnd) intersects [bStart,bEnd).
      if (a.startTime < b.endTime && b.startTime < a.endTime) {
        return `Overlapping availability on the same day (${a.startTime}-${a.endTime} vs ${b.startTime}-${b.endTime})`
      }
    }
  }
  return null
}

/**
 * POST /api/mentor  (public)
 * "Become a mentor" application. Anyone can call this, so only the form's own
 * fields are used and the account always starts as an unapproved mentor.
 */
export const createMentor = catchAsync(async (req: Request, res: Response) => {
  const requiredFields = ['email', 'name', 'phone', 'place', 'message']
  const validationError = validateRequiredFeilds(req.body, requiredFields)

  if (validationError) {
    return res.status(400).json({ message: validationError })
  }
  // Coerce to strings so a crafted object can't reach the query below.
  const text = (value: unknown) => String(value ?? '').trim()
  const email = text(req.body.email).toLowerCase()
  const phone = text(req.body.phone)

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ message: 'Please enter a valid email address' })
  }

  const mentorData = {
    email,
    phoneNumber: phone,
    firstName: text(req.body.firstName) || text(req.body.name),
    location: text(req.body.place),
    message: text(req.body.message),
    role: 'TUTOR',
    password: await generatePass(),
    admin_approve: false,
  }

  const isExist = await AuthModal.findOne({
    $or: [{ email }, { phoneNumber: phone }],
  })

  if (isExist) {
    return res.status(400).json({
      message:
        'User already exists with this email or phone number please contact admin',
    })
  }
  await new AuthModal(mentorData).save()

  return res.status(201).json({
    message: 'Form Submitted Successfully',
  })
})

/**
 * GET /api/mentor  (public; expects `attachUser` to have run)
 * Visitors, students and other mentors get approved mentors with public fields
 * only. Contact, payment and ID details go to admins and the mentor themselves.
 */
export const getMentors = catchAsync(async (req: Request, res: Response) => {
  const { type } = req.query
  const id = req.query.id ? String(req.query.id) : undefined
  const { user } = req as AuthedRequest

  // An expired token must not silently downgrade an admin/mentor to the public
  // view (their profile form would load blank). 401 makes the client refresh.
  if (req.headers.authorization && !user) {
    return res.status(401).json({ message: 'Unauthorized' })
  }

  const isActiveUser = !!user && user.isActive !== false
  const isAdmin = isActiveUser && user.role === 'ADMIN'
  const isSelf = isActiveUser && !!id && user._id === id
  const page = parseInt(req.query.page as string) || 1
  const limit = parseInt(req.query.limit as string) || 10

  // If ID is passed, fetch and return that specific mentor
  if (id) {
    const mentor = await AuthModal.findOne(
      {
        _id: id,
        role: 'TUTOR',
        ...(isAdmin || isSelf ? {} : { admin_approve: true }),
      },
      isAdmin || isSelf ? SECRET_MENTOR_FIELDS : PUBLIC_MENTOR_FIELDS
    ).populate({
      path: 'selected_class.class_id', // populate class_id
      select: ['class','syllabus'], // only return class name (or any other fields you need)
    })
    .populate({
      path: 'selected_class.subject.subject_id', // populate nested subject_id
      select: 'name', // only return subject name
    })

    if (!mentor) {
      return res.status(404).json({ message: 'Mentor not found', data: null })
    }

    // Admins and the mentor get the stored prices, because they edit them.
    return res.status(200).json({
      message: 'Mentor details fetched successfully',
      data:
        isAdmin || isSelf
          ? mentor
          : (await withBilledPrices([mentor.toJSON()]))[0],
    })
  }

  // Otherwise, return paginated mentors
  // const mentors = await paginate(
  //   AuthModal,
  //   { role: 'TUTOR', admin_approve: type === 'approve' ? true : false },
  //   page,
  //   limit,
  //   undefined,
  //   {
  //     password: 0,
  //     emailVerified: 0,
  //     admin_approve: 0,
  //   }
  // );

  // Pending applications are for admins only; everyone else sees approved ones.
  const approved = !isAdmin || type === 'approve'
  const filter = { role: 'TUTOR', admin_approve: approved }
  const total = await AuthModal.countDocuments(filter)
  const mentors = await AuthModal.find(
    filter,
    isAdmin ? SECRET_MENTOR_FIELDS : PUBLIC_MENTOR_FIELDS
  )
    .populate({
      path: 'selected_class.class_id', // populate class_id
      select: 'class', // only return class name (or any other fields you need)
    })
    .populate({
      path: 'selected_class.subject.subject_id', // populate nested subject_id
      select: 'name', // only return subject name
    })
    .sort({ _id: approved ? 1 : -1 }) // newest applications first
    .skip((page - 1) * limit)
    .limit(limit)

  if (!mentors) {
    return res.status(400).json({ message: 'No mentors requested', data: [] })
  }

  return res.status(200).json({
    message: `${
      approved ? 'Approved' : 'Unapproved'
    } mentor details fetched successfully`,
    data: isAdmin
      ? mentors
      : await withBilledPrices(mentors.map((m) => m.toJSON())),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  })
})

/**
 * DELETE /api/mentor/:id
 * Admin — permanently remove a mentor account (pending application OR approved
 * mentor). Past bookings/reviews keep their records; their mentor reference
 * simply stops resolving.
 */
export const deleteMentor = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params
  if (!mongooseIdValidator(id)) {
    return res.status(400).json({ message: 'Invalid Id' })
  }

  // Scoped to TUTOR so this endpoint can never delete an admin/student.
  const deleted = await AuthModal.findOneAndDelete({ _id: id, role: 'TUTOR' })
  if (!deleted) {
    return res.status(404).json({ message: 'Mentor not found' })
  }

  return res.status(200).json({ message: 'Mentor removed successfully' })
})

/**
 * PUT /api/mentor/:id/availability  body: { weekly_availability?, is_available? }
 * Mentor/Admin — update ONLY availability. Dedicated (not `updateMentor`) so a
 * partial payload can't wipe selected_class / additional_details.
 */
export const updateMentorAvailability = catchAsync(
  async (req: Request, res: Response) => {
    const { id } = req.params
    if (!mongooseIdValidator(id)) {
      return res.status(400).json({ message: 'Invalid Id' })
    }

    const update: Record<string, any> = {}
    if (req.body.weekly_availability !== undefined) {
      const err = validateWeeklyAvailability(req.body.weekly_availability)
      if (err) return res.status(400).json({ message: err })
      update.weekly_availability = req.body.weekly_availability
    }
    if (typeof req.body.is_available === 'boolean') {
      update.is_available = req.body.is_available
    }
    if (Object.keys(update).length === 0) {
      return res
        .status(400)
        .json({ message: 'Provide weekly_availability and/or is_available' })
    }

    const updated = await AuthModal.findOneAndUpdate(
      { _id: id, role: 'TUTOR' },
      { $set: update },
      { new: true }
    ).select('weekly_availability is_available')

    if (!updated) {
      return res.status(404).json({ message: 'Mentor not found' })
    }

    return res
      .status(200)
      .json({ message: 'Availability updated successfully', data: updated })
  }
)

/**
 * GET /api/mentor/:id/availability  (public)
 * Returns the mentor's active weekly slots, each annotated with:
 *  - recurringRemaining: seats left for a recurring hold (capacity − recurring holds)
 *  - dateHolds: { "YYYY-MM-DD": singleCount } for future single-session holds,
 *    so the client can compute remainingOnDate = recurringRemaining − dateHolds[D].
 */
export const getMentorAvailabilityController = catchAsync(
  async (req: Request, res: Response) => {
    const { id } = req.params
    if (!mongooseIdValidator(id)) {
      return res.status(400).json({ message: 'Invalid Id' })
    }

    const mentor = await AuthModal.findOne({ _id: id, role: 'TUTOR' }).select(
      'weekly_availability is_available'
    )
    if (!mentor) {
      return res.status(404).json({ message: 'Mentor not found' })
    }

    const usage = await getSlotUsage(id)
    const todayKey = dateKey(new Date())

    const slots = (mentor.weekly_availability || [])
      .filter((s: any) => s.isActive !== false)
      .map((s: any) => {
        const slotId = s._id.toString()
        const u = usage.get(slotId)
        const capacity = s.capacity ?? 1
        const recurringRemaining = Math.max(0, capacity - (u?.recurring || 0))
        const dateHolds: Record<string, number> = {}
        if (u) {
          for (const [k, v] of u.single) {
            if (k >= todayKey) dateHolds[k] = v
          }
        }
        return {
          _id: slotId,
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
          capacity,
          isActive: true,
          recurringRemaining,
          dateHolds,
        }
      })

    return res.status(200).json({
      is_available: mentor.is_available !== false,
      slots,
    })
  }
)

export const updateMentor = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { admin_approve } = req.body;

  // ✅ Validate MongoDB ID
  if (!mongooseIdValidator(id)) {
    return res.status(400).json({ message: "Invalid Id" });
  }

  // ✅ Initialize payload — only allowed fields that were actually sent
  const isAdmin = (req as AuthedRequest).user?.role === 'ADMIN';
  const payload: Record<string, any> = {};
  for (const field of isAdmin ? ADMIN_EDITABLE_MENTOR_FIELDS : EDITABLE_MENTOR_FIELDS) {
    if (req.body[field] !== undefined) payload[field] = req.body[field];
  }

  // On approval we return the generated credentials to the (admin) caller so
  // they can be shared manually when email is unavailable/failed.
  let approvedCredentials: { email: string; password: string } | null = null;
  let emailSent = false;
  let emailError: string | null = null;

  // ✅ Handle admin approval logic
  if (admin_approve) {
    // req.user is set by the requireAuth middleware, which decodes the token
    // safely. A missing/expired/invalid token leaves it unset → return 401 so
    // the client silently refreshes and retries, instead of a hard 400 that
    // strands the admin (the old manual decodeToken threw "invalid signature").
    const authedUser = (req as { user?: { _id?: string; role?: string } }).user;

    if (!authedUser?._id) {
      return res.status(401).json({ message: "Session expired. Please try again." });
    }
    if (authedUser.role !== "ADMIN") {
      return res
        .status(403)
        .json({ message: "You do not have permission to approve mentors" });
    }

    const user = await AuthModal.findOne({ _id: id, role: "TUTOR" });
    if (!user) {
      return res.status(400).json({ message: "User not found" });
    }

    const pass = await generatePass();

    // ✅ Try sending email — but continue even if it fails
    try {
      await sendMail(user.email, "Your Login credentials", "user", {
        email: user.email,
        pass: pass,
      });
      emailSent = true;
    } catch (err: any) {
      emailError = err?.message ?? "unknown error";
      console.error("❌ Failed to send email:", emailError);
      // Continue anyway — the admin gets the credentials in the response.
    }

    approvedCredentials = { email: user.email, password: pass };

    // ✅ Set payload regardless of email success/failure
    payload.admin_approve = true;
    payload.is_first_login = true;
    payload.password = await encryptPassword(pass);
  }

  // ✅ Always update mentor info (even if email fails)
  const updatedUser = await AuthModal.findOneAndUpdate(
    { _id: id, role: 'TUTOR' },
    { $set: payload },
    { new: true }
  ).select(SECRET_MENTOR_FIELDS);

  if (!updatedUser) {
    return res.status(404).json({ message: 'Mentor not found' });
  }

  // Tell the mentor (on their device, if signed in) they've been approved.
  if (admin_approve) {
    sendPushToUser(id, {
      title: "You're approved! 🎉",
      body: 'Your mentor account is active. Set up your profile to start teaching.',
      data: { type: 'mentor_approved' },
    }).catch(err => console.error('[push] mentor approve notify failed:', err.message))
  }

  return res.status(200).json({
    message: "User Details Updated Successfully",
    data: updatedUser,
    // Present only on approval: lets the admin share credentials manually
    // (e.g. WhatsApp) when email is not configured or delivery failed.
    ...(approvedCredentials
      ? { credentials: approvedCredentials, emailSent, emailError }
      : {}),
  });
});

/**
 * POST /api/mentor/:id/resend-credentials
 * Admin — regenerate a mentor's password and (try to) email it again. Always
 * returns the new credentials so the admin can share them manually if email
 * is down. Use when a mentor lost their password or the email never arrived.
 */
export const resendMentorCredentials = catchAsync(
  async (req: Request, res: Response) => {
    const { id } = req.params
    if (!mongooseIdValidator(id)) {
      return res.status(400).json({ message: 'Invalid Id' })
    }

    const authedUser = (req as { user?: { _id?: string; role?: string } }).user
    if (!authedUser?._id) {
      return res.status(401).json({ message: 'Session expired. Please try again.' })
    }
    if (authedUser.role !== 'ADMIN') {
      return res.status(403).json({ message: 'You do not have permission' })
    }

    const mentor = await AuthModal.findOne({ _id: id, role: 'TUTOR' })
    if (!mentor) {
      return res.status(404).json({ message: 'Mentor not found' })
    }

    const pass = await generatePass()
    mentor.password = await encryptPassword(pass)
    // "First login" hides a mentor from students until the profile is filled in,
    // so a mentor who is already set up must stay visible after a password reset.
    mentor.is_first_login = !mentor.completed_profile
    await mentor.save()

    let emailSent = false
    let emailError: string | null = null
    try {
      await sendMail(mentor.email, 'Your Login credentials', 'user', {
        email: mentor.email,
        pass,
      })
      emailSent = true
    } catch (err: any) {
      emailError = err?.message ?? 'unknown error'
      console.error('❌ Failed to resend credentials email:', emailError)
    }

    return res.status(200).json({
      message: 'Credentials regenerated',
      credentials: { email: mentor.email, password: pass },
      emailSent,
      emailError,
    })
  }
)
