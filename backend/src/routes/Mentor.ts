import Router from 'express';
import { createMentor, deleteMentor, getMentorAvailabilityController, getMentors, resendMentorCredentials, updateMentor, updateMentorAvailability } from '../controllers/Mentor';
import { attachUser, requireAuth, requireRole, requireSelfOrAdmin } from '../middleware/auth';


export const mentorRouter=Router();

mentorRouter.get('/', attachUser, getMentors); // public: mentor directory (admins/self also get private fields)
mentorRouter.get('/:id/availability', getMentorAvailabilityController); // public: bookable slots + remaining seats
mentorRouter.post('/', createMentor); // public: "Become a mentor" application (stays pending until an admin approves)
mentorRouter.post('/:id/resend-credentials', requireAuth, requireRole('ADMIN'), resendMentorCredentials);
mentorRouter.put('/:id/availability', requireAuth, requireRole('TUTOR','ADMIN'), requireSelfOrAdmin, updateMentorAvailability);
mentorRouter.put('/:id', requireAuth, requireRole('ADMIN','TUTOR'), requireSelfOrAdmin, updateMentor);
mentorRouter.delete('/:id', requireAuth, requireRole('ADMIN'), deleteMentor);