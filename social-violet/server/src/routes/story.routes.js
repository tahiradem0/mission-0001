import { Router } from 'express';
import prisma from '../prisma.js';
import { optionalAuth } from '../middleware/auth.js';
import { formatStory } from '../db/formatters.js';

const router = Router();

// GET /api/stories
router.get('/', async (req, res, next) => {
  try {
    const stories = await prisma.story.findMany({
      orderBy: { createdAt: 'desc' },
      include: { user: true },
    });
    return res.json(stories.map(formatStory));
  } catch (err) {
    next(err);
  }
});

// POST /api/stories
router.post('/', optionalAuth, async (req, res, next) => {
  try {
    const { userId: bodyUserId, mediaUrl, caption, suggested } = req.body;
    if (!mediaUrl) {
      return res.status(400).json({ message: 'mediaUrl is required' });
    }

    let userId = req.user?.id || bodyUserId;
    if (userId) {
      const exists = await prisma.user.findUnique({ where: { id: userId } });
      if (!exists) userId = null;
    }
    if (!userId) {
      const fallbackUser = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
      if (!fallbackUser) {
        return res.status(400).json({ message: 'No user found in database' });
      }
      userId = fallbackUser.id;
    }

    const created = await prisma.story.create({
      data: {
        userId,
        mediaUrl,
        caption: caption || '',
        suggested: Boolean(suggested),
      },
      include: { user: true },
    });

    return res.status(201).json(formatStory(created));
  } catch (err) {
    next(err);
  }
});

export default router;
