import { authenticator } from 'otplib'
import bcrypt from 'bcryptjs'

/**
 * TEST ENVIRONMENTS ONLY. When DEV_OTP_CODE is set to 6 digits, every OTP is that
 * fixed code, so sign-up can be tested while email isn't configured. Anyone who
 * knows it can verify any address: never set it on the live backend.
 */
const devOtp = (): string | undefined => {
  const code = process.env.DEV_OTP_CODE?.trim()
  return code && /^\d{6}$/.test(code) ? code : undefined
}

export const generateOTP = () => {
  const secret = authenticator.generateSecret()
  const otp = devOtp() ?? authenticator.generate(secret)
  const otpExpiry = new Date(Date.now() + 10 * 60 * 1000)

  return {
    otp,
    otpExpiry,
  }
}

export const verifyOTP = async (
  hashedOtp: string,
  otp: string,
  expiry: Date
) => {
  const isValid = await bcrypt.compare(otp, hashedOtp)

  if (!isValid || new Date() > expiry) {
    return false
  }
  return true
}
