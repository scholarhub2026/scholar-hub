import Booking from "../models/Booking";
import { catchAsync } from "../utils/catchAsync";
import { Request, Response } from 'express'
import type { AuthedRequest } from '../middleware/auth'

/** Only an admin, the booking's mentor or its student may see or change its logs. */
const canAccess = (req: Request, booking: { mentorId?: unknown; studentId?: unknown }) => {
  const user = (req as AuthedRequest).user
  if (!user || user.role === 'ADMIN') return true // no user: requireAuth already decided
  return [booking.mentorId, booking.studentId].some((id) => String(id) === user._id)
}
const FORBIDDEN = { success: false, message: 'This is not your booking.' }

export const createBookingLog =catchAsync(async(req:Request,res:Response)=>{

  const { bookingId } = req.params;
    const { date, startTime, endTime } = req.body;

    // Validate required fields
    if (!date || !startTime || !endTime) {
      return res.status(400).json({ success: false, message: 'Missing required fields' });
    }

    // Find the booking
    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (!canAccess(req, booking)) return res.status(403).json(FORBIDDEN);
    if (endTime <= startTime) {
      return res.status(400).json({ success: false, message: 'End time must be after the start time' });
    }

    // Push the new log entry
    booking.bookingLogs.push({
      date,
      startTime,
      endTime,
      
    });

    await booking.save();

    return res.status(200).json({
      success: true,
      message: 'Booking log added successfully',
      booking,
    });

})


export const getBookingLogs =catchAsync(async(req:Request,res:Response)=>{
  const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId).select('bookingLogs mentorId studentId');

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (!canAccess(req, booking)) return res.status(403).json(FORBIDDEN);

    res.status(200).json({
      success: true,
      bookingLogs: booking.bookingLogs,
    });
})


export const updateBookingLog =catchAsync(async(req:Request,res:Response)=>{

    const { bookingId, logId } = req.params;
    const { date, startTime, endTime, notes } = req.body;

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found" });
    }

    if (!canAccess(req, booking)) return res.status(403).json(FORBIDDEN);

    const log = booking.bookingLogs?.find((log) => log._id?.toString() === logId);
    if (!log) {
      return res.status(404).json({ success: false, message: "Booking log not found" });
    }

    // Update only provided fields
    if (date) log.date = date;
    if (startTime) log.startTime = startTime;
    if (endTime) log.endTime = endTime;
    if (notes !== undefined) log.notes = notes;

    await booking.save();

    return res.status(200).json({
      success: true,
      message: "Booking log updated successfully",
      bookingLogs: booking.bookingLogs,
    });
  
})