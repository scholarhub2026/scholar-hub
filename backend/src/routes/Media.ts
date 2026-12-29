import { Router } from 'express';
import multer from 'multer';
import { uploadMedia } from '../controllers/Media.js';
import { requireAuth } from '../middleware/auth.js';

const upload = multer({ dest: 'uploads/' }); // configure multer to store in /uploads

export const mediaRouter = Router();

// Upload route. requireAuth runs before multer so anonymous files are never read.
mediaRouter.post('/upload', requireAuth, upload.single('image'), uploadMedia);
