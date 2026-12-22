import { Router } from 'express';
import prisma from '../prisma.js';
import { optionalAuth } from '../middleware/auth.js';

const router = Router();

// GET /api/users/contacts
router.get('/contacts', async (req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
    });
    const contacts = users.map((u) => ({
      id: u.id,
      name: u.name,
      avatar: u.avatar,
      online: u.online,
      statusText: u.statusText || u.bio || 'Active now',
      lastMessage: 'Tap to send a message 👋',
    }));
    return res.json(contacts);
  } catch (err) {
    next(err);
  }
});

// PUT /api/users/profile
router.put('/profile', optionalAuth, async (req, res, next) => {
  try {
    const { id, name, shortName, avatar, coverPhoto, bio, statusText, badge, online } = req.body;
    const targetId = id || req.user?.id;
    if (!targetId) {
      return res.status(400).json({ message: 'User id or authentication required' });
    }

    const updated = await prisma.user.update({
      where: { id: targetId },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(shortName !== undefined ? { shortName } : {}),
        ...(avatar !== undefined ? { avatar } : {}),
        ...(coverPhoto !== undefined ? { coverPhoto } : {}),
        ...(bio !== undefined ? { bio } : {}),
        ...(statusText !== undefined ? { statusText } : {}),
        ...(badge !== undefined ? { badge } : {}),
        ...(online !== undefined ? { online: Boolean(online) } : {}),
      },
    });
    return res.json(updated);
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'User not found' });
    }
    next(err);
  }
});

// GET /api/users/:id
router.get('/:id', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { posts: true } } },
    });
    if (!user) return res.status(404).json({ message: 'User not found' });
    return res.json(user);
  } catch (err) {
    next(err);
  }
});

export default router;
