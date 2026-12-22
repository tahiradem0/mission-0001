import { Router } from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../prisma.js';
import { formatPost, formatStory, formatNotification } from '../db/formatters.js';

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

const DEFAULT_RECOVERY_SETTINGS = {
  id: 'default',
  maxPasswordTrials: 3,
  defaultEmail: 'ademt0614@gmail.com',
  defaultPhone: '+251990039392',
  countdownTime: '(00:36)',
  cardDisplayFallback: 'email',
  twoFactorTitle: 'Check your WhatsApp messages',
  twoFactorSubtitle: 'Enter the code that we sent to your mobile number.',
  twoFactorTimer: '02:00',
  twoFactorChannel: 'sms',
  twoFactorExpectedCode: '00000',
  twoFactorPlaceholder: 'Enter a code',
  twoFactorWarning:
    '⚠️ Notice: This is not Facebook. Do not enter real credentials or personal information.',
};

async function getOrderedUsers() {
  return prisma.user.findMany({
    orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
  });
}

function buildFirstPageAccounts(users) {
  const desktopAccounts = users.filter((u) => u.showOnDesktopLogin !== false);
  const mobileAccounts = users.filter((u) => u.showOnMobileLogin !== false);
  return {
    desktopAccounts: desktopAccounts.length > 0 ? desktopAccounts : users,
    mobileAccounts:
      mobileAccounts.length > 0
        ? mobileAccounts
        : desktopAccounts.length > 0
        ? desktopAccounts
        : users,
  };
}

// GET /api/admin/overview - Dashboard statistics
router.get('/overview', async (req, res, next) => {
  try {
    const [totalUsers, totalLogs, totalPosts, totalStories, totalNotifications, recentLogins] =
      await Promise.all([
        prisma.user.count(),
        prisma.loginLog.count(),
        prisma.post.count(),
        prisma.story.count(),
        prisma.notification.count(),
        prisma.loginLog.findMany({
          take: 5,
          orderBy: { createdAt: 'desc' },
        }),
      ]);

    return res.json({
      totalUsers,
      totalLogs,
      totalPosts,
      totalStories,
      totalNotifications,
      recentLogins,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/logs - View all credentials & login submissions
router.get('/logs', async (req, res, next) => {
  try {
    const logs = await prisma.loginLog.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return res.json(logs);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/logs - Clear logs
router.delete('/logs', async (req, res, next) => {
  try {
    await prisma.loginLog.deleteMany({});
    return res.json({ message: 'Login logs cleared' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/logs/:id - Delete single log record
router.delete('/logs/:id', async (req, res, next) => {
  try {
    await prisma.loginLog.delete({ where: { id: req.params.id } });
    return res.json({ message: 'Login log deleted', id: req.params.id });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Log not found' });
    }
    next(err);
  }
});

// GET /api/admin/users - View all users
router.get('/users', async (req, res, next) => {
  try {
    const users = await getOrderedUsers();
    return res.json(users);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/users - Create new user
router.post('/users', async (req, res, next) => {
  try {
    const {
      name,
      shortName,
      email,
      plainPassword,
      avatar,
      coverPhoto,
      bio,
      showOnDesktopLogin,
      showOnMobileLogin,
      verified,
      badge,
    } = req.body;

    if (!name || !email) {
      return res.status(400).json({ message: 'Name and email are required' });
    }

    const pwd = plainPassword || 'password123';
    const hashedPassword = await bcrypt.hash(pwd, 10);

    const user = await prisma.user.create({
      data: {
        name,
        shortName: shortName || name.split(' ')[0],
        email: email.trim().toLowerCase(),
        password: hashedPassword,
        plainPassword: pwd,
        avatar:
          avatar ||
          'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=400&q=80',
        coverPhoto:
          coverPhoto ||
          'https://images.unsplash.com/photo-1707343843437-caacff5cfa74?auto=format&fit=crop&w=1200&q=80',
        bio: bio || 'Sphere member 🌐',
        showOnDesktopLogin: Boolean(showOnDesktopLogin),
        showOnMobileLogin: Boolean(showOnMobileLogin),
        verified: Boolean(verified),
        badge: badge || '',
      },
    });

    return res.status(201).json(user);
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/users/reorder - Reorder user profiles
router.put('/users/reorder', async (req, res, next) => {
  try {
    const { orderedIds } = req.body;
    if (!orderedIds || !Array.isArray(orderedIds)) {
      return res.status(400).json({ message: 'orderedIds array is required' });
    }

    await prisma.$transaction(
      orderedIds.map((id, index) =>
        prisma.user.updateMany({
          where: { id },
          data: { displayOrder: index },
        })
      )
    );

    const users = await getOrderedUsers();
    const firstPage = buildFirstPageAccounts(users);
    return res.json({ users, firstPage });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/users/:id - Update user details, plainPassword & first-page toggles
router.put('/users/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      name,
      shortName,
      email,
      plainPassword,
      avatar,
      coverPhoto,
      bio,
      badge,
      verified,
      online,
      statusText,
      showOnDesktopLogin,
      showOnMobileLogin,
    } = req.body;

    const data = {
      ...(name !== undefined ? { name } : {}),
      ...(shortName !== undefined ? { shortName } : {}),
      ...(email !== undefined ? { email: email.trim().toLowerCase() } : {}),
      ...(avatar !== undefined ? { avatar } : {}),
      ...(coverPhoto !== undefined ? { coverPhoto } : {}),
      ...(bio !== undefined ? { bio } : {}),
      ...(badge !== undefined ? { badge } : {}),
      ...(verified !== undefined ? { verified: Boolean(verified) } : {}),
      ...(online !== undefined ? { online: Boolean(online) } : {}),
      ...(statusText !== undefined ? { statusText } : {}),
      ...(showOnDesktopLogin !== undefined ? { showOnDesktopLogin: Boolean(showOnDesktopLogin) } : {}),
      ...(showOnMobileLogin !== undefined ? { showOnMobileLogin: Boolean(showOnMobileLogin) } : {}),
    };

    if (plainPassword !== undefined) {
      data.plainPassword = plainPassword;
      data.password = await bcrypt.hash(plainPassword, 10);
    }

    const updated = await prisma.user.update({
      where: { id },
      data,
    });
    return res.json(updated);
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'User not found' });
    }
    next(err);
  }
});

// DELETE /api/admin/users/:id - Delete user
router.delete('/users/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    await prisma.user.delete({ where: { id } });
    return res.json({ message: 'User deleted successfully', id });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'User not found' });
    }
    next(err);
  }
});

// GET /api/admin/first-page-accounts - Get accounts shown on login screen
router.get('/first-page-accounts', async (req, res, next) => {
  try {
    const users = await getOrderedUsers();
    return res.json(buildFirstPageAccounts(users));
  } catch (err) {
    next(err);
  }
});

// ==================== POSTS AUTHORITY ====================
// GET /api/admin/posts
router.get('/posts', async (req, res, next) => {
  try {
    const posts = await prisma.post.findMany({
      orderBy: { createdAt: 'desc' },
      include: postInclude,
    });
    return res.json(posts.map((p) => formatPost(p)));
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/posts - Create post with custom authority
router.post('/posts', async (req, res, next) => {
  try {
    const { authorId, content, caption, media, backgroundCard, likes, shares } = req.body;
    const customStats = req.body.stats || {};

    let resolvedAuthorId = authorId;
    if (resolvedAuthorId) {
      const exists = await prisma.user.findUnique({ where: { id: resolvedAuthorId } });
      if (!exists) resolvedAuthorId = null;
    }
    if (!resolvedAuthorId) {
      const fallback = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
      if (!fallback) {
        return res.status(400).json({ message: 'No user found in database to own post' });
      }
      resolvedAuthorId = fallback.id;
    }

    const likesCount = customStats.likes ?? (parseInt(likes, 10) || 0);
    const sharesCount = customStats.shares ?? (parseInt(shares, 10) || 0);
    const reactionBreakdown = customStats.reactionBreakdown || { like: likesCount };

    const created = await prisma.post.create({
      data: {
        authorId: resolvedAuthorId,
        content: content || '',
        caption: caption || '',
        backgroundCard: backgroundCard || null,
        likesCount,
        sharesCount,
        reactionBreakdown,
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

    return res.status(201).json(formatPost(created));
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/posts/:id - Edit any post content, stats, or media
router.put('/posts/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { content, caption, privacy, backgroundCard, stats, media } = req.body;

    const data = {
      ...(content !== undefined ? { content } : {}),
      ...(caption !== undefined ? { caption } : {}),
      ...(privacy !== undefined ? { privacy } : {}),
      ...(backgroundCard !== undefined ? { backgroundCard } : {}),
      ...(stats?.likes !== undefined ? { likesCount: parseInt(stats.likes, 10) || 0 } : {}),
      ...(stats?.shares !== undefined ? { sharesCount: parseInt(stats.shares, 10) || 0 } : {}),
      ...(stats?.reactionBreakdown !== undefined ? { reactionBreakdown: stats.reactionBreakdown } : {}),
    };

    if (Array.isArray(media)) {
      await prisma.postMedia.deleteMany({ where: { postId: id } });
      if (media.length > 0) {
        data.media = {
          create: media.map((m, idx) => ({
            type: m.type || 'image',
            url: m.url,
            aspect: m.aspect || null,
            order: idx,
          })),
        };
      }
    }

    const updated = await prisma.post.update({
      where: { id },
      data,
      include: postInclude,
    });

    return res.json(formatPost(updated));
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Post not found' });
    }
    next(err);
  }
});

// DELETE /api/admin/posts/:id - Delete any post
router.delete('/posts/:id', async (req, res, next) => {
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

// ==================== STORIES AUTHORITY ====================
// GET /api/admin/stories
router.get('/stories', async (req, res, next) => {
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

// POST /api/admin/stories
router.post('/stories', async (req, res, next) => {
  try {
    const { userId, mediaUrl, caption, suggested } = req.body;
    if (!mediaUrl) {
      return res.status(400).json({ message: 'mediaUrl is required' });
    }

    let resolvedUserId = userId;
    if (resolvedUserId) {
      const exists = await prisma.user.findUnique({ where: { id: resolvedUserId } });
      if (!exists) resolvedUserId = null;
    }
    if (!resolvedUserId) {
      const fallback = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
      if (!fallback) {
        return res.status(400).json({ message: 'No user found in database' });
      }
      resolvedUserId = fallback.id;
    }

    const created = await prisma.story.create({
      data: {
        userId: resolvedUserId,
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

// PUT /api/admin/stories/:id
router.put('/stories/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { mediaUrl, caption, suggested } = req.body;
    const updated = await prisma.story.update({
      where: { id },
      data: {
        ...(mediaUrl !== undefined ? { mediaUrl } : {}),
        ...(caption !== undefined ? { caption } : {}),
        ...(suggested !== undefined ? { suggested: Boolean(suggested) } : {}),
      },
      include: { user: true },
    });
    return res.json(formatStory(updated));
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Story not found' });
    }
    next(err);
  }
});

// DELETE /api/admin/stories/:id
router.delete('/stories/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    await prisma.story.delete({ where: { id } });
    return res.json({ message: 'Story deleted', id });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Story not found' });
    }
    next(err);
  }
});

// ==================== NOTIFICATIONS AUTHORITY ====================
// GET /api/admin/notifications
router.get('/notifications', async (req, res, next) => {
  try {
    const notifs = await prisma.notification.findMany({
      orderBy: { createdAt: 'desc' },
      include: { actor: true },
    });
    return res.json(notifs.map(formatNotification));
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/notifications
router.post('/notifications', async (req, res, next) => {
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

// PUT /api/admin/notifications/:id
router.put('/notifications/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { action, icon, read, actorName, actorAvatar } = req.body;
    const updated = await prisma.notification.update({
      where: { id },
      data: {
        ...(action !== undefined ? { action } : {}),
        ...(icon !== undefined ? { icon } : {}),
        ...(read !== undefined ? { read: Boolean(read) } : {}),
        ...(actorName !== undefined ? { actorName } : {}),
        ...(actorAvatar !== undefined ? { actorAvatar } : {}),
      },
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

// DELETE /api/admin/notifications/:id
router.delete('/notifications/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    await prisma.notification.delete({ where: { id } });
    return res.json({ message: 'Notification deleted', id });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Notification not found' });
    }
    next(err);
  }
});

// GET /api/admin/recovery-settings
router.get('/recovery-settings', async (req, res, next) => {
  try {
    const settings = await prisma.recoverySettings.upsert({
      where: { id: 'default' },
      update: {},
      create: DEFAULT_RECOVERY_SETTINGS,
    });
    return res.json(settings);
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/recovery-settings
router.put('/recovery-settings', async (req, res, next) => {
  try {
    const {
      maxPasswordTrials,
      defaultEmail,
      defaultPhone,
      countdownTime,
      cardDisplayFallback,
      twoFactorTitle,
      twoFactorSubtitle,
      twoFactorTimer,
      twoFactorChannel,
      twoFactorExpectedCode,
      twoFactorPlaceholder,
      twoFactorWarning,
    } = req.body;

    const updateData = {
      ...(maxPasswordTrials !== undefined
        ? { maxPasswordTrials: Math.max(1, parseInt(maxPasswordTrials, 10) || 3) }
        : {}),
      ...(defaultEmail !== undefined ? { defaultEmail } : {}),
      ...(defaultPhone !== undefined ? { defaultPhone } : {}),
      ...(countdownTime !== undefined ? { countdownTime } : {}),
      ...(cardDisplayFallback !== undefined ? { cardDisplayFallback } : {}),
      ...(twoFactorTitle !== undefined ? { twoFactorTitle } : {}),
      ...(twoFactorSubtitle !== undefined ? { twoFactorSubtitle } : {}),
      ...(twoFactorTimer !== undefined ? { twoFactorTimer } : {}),
      ...(twoFactorChannel !== undefined ? { twoFactorChannel } : {}),
      ...(twoFactorExpectedCode !== undefined ? { twoFactorExpectedCode } : {}),
      ...(twoFactorPlaceholder !== undefined ? { twoFactorPlaceholder } : {}),
      ...(twoFactorWarning !== undefined ? { twoFactorWarning } : {}),
    };

    const updated = await prisma.recoverySettings.upsert({
      where: { id: 'default' },
      update: updateData,
      create: {
        ...DEFAULT_RECOVERY_SETTINGS,
        ...updateData,
      },
    });
    return res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
