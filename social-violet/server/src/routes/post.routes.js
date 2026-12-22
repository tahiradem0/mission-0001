import { Router } from 'express';
import prisma from '../prisma.js';
import { optionalAuth } from '../middleware/auth.js';
import { formatPost } from '../db/formatters.js';

const router = Router();

const postInclude = {
  author: true,
  media: { orderBy: { order: 'asc' } },
  reactions: true,
  comments: {
    include: { author: true },
    orderBy: { createdAt: 'desc' },
  },
};

// GET /api/posts - Get feed posts
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const posts = await prisma.post.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: postInclude,
    });
    return res.json(posts.map((p) => formatPost(p, req.user?.id)));
  } catch (err) {
    next(err);
  }
});

// POST /api/posts - Create new post
router.post('/', optionalAuth, async (req, res, next) => {
  try {
    const { content, caption, privacy, backgroundCard, media, author } = req.body;

    let authorId = req.user?.id || author?.id;
    if (authorId) {
      const exists = await prisma.user.findUnique({ where: { id: authorId } });
      if (!exists) authorId = null;
    }
    if (!authorId) {
      const fallbackUser = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
      if (!fallbackUser) {
        return res.status(400).json({ message: 'No author user found in database' });
      }
      authorId = fallbackUser.id;
    }

    const created = await prisma.post.create({
      data: {
        authorId,
        content: content || '',
        caption: caption || '',
        privacy: privacy || 'public',
        backgroundCard: backgroundCard || null,
        media:
          Array.isArray(media) && media.length > 0
            ? {
                create: media.map((m, idx) => ({
                  type: m.type || 'image',
                  url: m.url,
                  aspect: m.aspect || null,
                  order: idx,
                })),
              }
            : undefined,
      },
      include: postInclude,
    });

    return res.status(201).json(formatPost(created, req.user?.id));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/posts/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    await prisma.post.delete({ where: { id } });
    return res.json({ message: 'Post deleted successfully', id });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Post not found' });
    }
    next(err);
  }
});

// POST /api/posts/:id/react - Toggle/update reaction
router.post('/:id/react', optionalAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { type = 'like' } = req.body;

    let userId = req.user?.id;
    if (!userId) {
      const fallbackUser = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
      userId = fallbackUser?.id;
    }

    if (!userId) {
      return res.status(400).json({ message: 'No user available to record reaction' });
    }

    const existing = await prisma.reaction.findUnique({
      where: { postId_userId: { postId: id, userId } },
    });

    if (existing) {
      if (existing.type === type) {
        await prisma.reaction.delete({ where: { id: existing.id } });
      } else {
        await prisma.reaction.update({
          where: { id: existing.id },
          data: { type },
        });
      }
    } else {
      await prisma.reaction.create({
        data: { postId: id, userId, type },
      });
    }

    const updated = await prisma.post.findUnique({
      where: { id },
      include: postInclude,
    });
    if (!updated) {
      return res.status(404).json({ message: 'Post not found' });
    }

    return res.json(formatPost(updated, userId));
  } catch (err) {
    next(err);
  }
});

// POST /api/posts/:id/comments - Add comment
router.post('/:id/comments', optionalAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { text, author } = req.body;

    if (!text || !text.trim()) {
      return res.status(400).json({ message: 'Comment text is required' });
    }

    let authorId = req.user?.id || author?.id;
    if (authorId) {
      const exists = await prisma.user.findUnique({ where: { id: authorId } });
      if (!exists) authorId = null;
    }
    if (!authorId) {
      const fallbackUser = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
      authorId = fallbackUser?.id;
    }

    if (!authorId) {
      return res.status(400).json({ message: 'No author user found in database' });
    }

    const created = await prisma.comment.create({
      data: {
        postId: id,
        authorId,
        text: text.trim(),
      },
      include: { author: true },
    });

    return res.status(201).json({
      id: created.id,
      author: {
        id: created.author.id,
        name: created.author.name,
        avatar: created.author.avatar,
      },
      text: created.text,
      timestamp: 'Just now',
      likes: created.likes,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
