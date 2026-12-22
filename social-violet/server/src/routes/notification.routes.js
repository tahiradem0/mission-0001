import { Router } from 'express';
import prisma from '../prisma.js';
import { optionalAuth } from '../middleware/auth.js';
import { formatNotification } from '../db/formatters.js';

const router = Router();

// GET /api/notifications
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const where = req.user?.id
      ? { OR: [{ userId: req.user.id }, { userId: null }] }
      : {};
    const notifs = await prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { actor: true },
    });
    return res.json(notifs.map(formatNotification));
  } catch (err) {
    next(err);
  }
});

// POST /api/notifications
router.post('/', async (req, res, next) => {
  try {
    const { userId, actorId, actorName, actorAvatar, userName, avatar, user, action, icon } = req.body;
    const resolvedActorName =
      actorName || userName || (typeof user === 'object' ? user?.name : null) || 'Facebook Member';
    const resolvedActorAvatar =
      actorAvatar ||
      avatar ||
      (typeof user === 'object' ? user?.avatar : null) ||
      'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=300&q=80';

    const created = await prisma.notification.create({
      data: {
        userId: userId || null,
        actorId: actorId || null,
        actorName: resolvedActorName,
        actorAvatar: resolvedActorAvatar,
        action: typeof action === 'string' ? action : 'interacted with your profile',
        icon: icon || 'heart',
        read: false,
      },
      include: { actor: true },
    });

    return res.status(201).json(formatNotification(created));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/read-all
router.patch('/read-all', optionalAuth, async (req, res, next) => {
  try {
    const where = req.user?.id
      ? { OR: [{ userId: req.user.id }, { userId: null }] }
      : {};
    await prisma.notification.updateMany({
      where,
      data: { read: true },
    });
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/:id/read
router.patch('/:id/read', async (req, res, next) => {
  try {
    const { id } = req.params;
    const updated = await prisma.notification.update({
      where: { id },
      data: { read: true },
      include: { actor: true },
    });
    return res.json(formatNotification(updated));
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Notification not found' });
    }
    next(err);
  }
});

export default router;
