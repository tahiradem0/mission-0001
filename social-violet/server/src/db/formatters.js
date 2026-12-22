/**
 * Shared Prisma-to-API response formatters so feed, story, notification,
 * and admin endpoints return consistent shapes.
 */

export function formatRelativeTime(dateInput) {
  if (!dateInput) return 'Just now';
  const date = new Date(dateInput);
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return date.toLocaleDateString();
}

export function formatPost(post, currentUserId = null) {
  const reactions = post.reactions || [];
  const comments = post.comments || [];
  const computedLikes = Math.max(post.likesCount || 0, reactions.length);

  let reactionBreakdown = post.reactionBreakdown;
  if (!reactionBreakdown || typeof reactionBreakdown !== 'object') {
    reactionBreakdown = {};
    for (const r of reactions) {
      reactionBreakdown[r.type] = (reactionBreakdown[r.type] || 0) + 1;
    }
    if (Object.keys(reactionBreakdown).length === 0 && computedLikes > 0) {
      reactionBreakdown = { like: computedLikes };
    }
  }

  const userReaction = currentUserId
    ? reactions.find((r) => r.userId === currentUserId)?.type || null
    : null;

  return {
    id: post.id,
    author: post.author
      ? {
          id: post.author.id,
          name: post.author.name,
          avatar: post.author.avatar,
          badge: post.author.badge || '',
          verified: Boolean(post.author.verified),
          hasFollow: true,
        }
      : {
          id: post.authorId,
          name: 'Sphere User',
          avatar: '',
          badge: '',
          verified: false,
          hasFollow: true,
        },
    content: post.content || '',
    caption: post.caption || '',
    privacy: post.privacy || 'public',
    backgroundCard: post.backgroundCard || null,
    hasTranslation: Boolean(post.hasTranslation),
    timestamp: formatRelativeTime(post.createdAt),
    media: (post.media || []).map((m) => ({
      id: m.id,
      type: m.type,
      url: m.url,
      aspect: m.aspect || undefined,
    })),
    stats: {
      likes: computedLikes,
      comments: comments.length,
      shares: post.sharesCount || 0,
      reactionBreakdown,
    },
    userReaction,
    comments: comments.map((c) => ({
      id: c.id,
      author: c.author
        ? {
            id: c.author.id,
            name: c.author.name,
            avatar: c.author.avatar,
          }
        : { name: 'Sphere User', avatar: '' },
      text: c.text,
      timestamp: formatRelativeTime(c.createdAt),
      likes: c.likes || 0,
    })),
    createdAt: post.createdAt,
  };
}

export function formatStory(story) {
  return {
    id: story.id,
    userId: story.userId,
    userName: story.user?.name || 'Sphere User',
    userAvatar:
      story.user?.avatar ||
      'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=400&q=80',
    mediaUrl: story.mediaUrl,
    caption: story.caption || '',
    timestamp: formatRelativeTime(story.createdAt),
    unseen: true,
    suggested: Boolean(story.suggested),
    createdAt: story.createdAt,
  };
}

export function formatNotification(notif) {
  return {
    id: notif.id,
    user: {
      name: notif.actor?.name || notif.actorName || 'Facebook Member',
      avatar:
        notif.actor?.avatar ||
        notif.actorAvatar ||
        'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=300&q=80',
    },
    action: notif.action,
    time: formatRelativeTime(notif.createdAt),
    read: Boolean(notif.read),
    icon: notif.icon || 'heart',
    createdAt: notif.createdAt,
  };
}
