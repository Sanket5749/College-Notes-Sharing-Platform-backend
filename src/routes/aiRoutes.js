import express from 'express';
import { listModels, chat } from '../controllers/aiController.js';

const router = express.Router();

router.post('/models', listModels);
router.post('/chat', chat);

export default router;
