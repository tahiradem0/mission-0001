/**
 * Facebook Page Full Exporter v7 (Single-File Browser Console Script)
 * -----------------------------------------------------------------------------
 * Extracts maximum displayed & hydrated data from a Facebook Page:
 *   - Page metadata, canonical URL recovery (even from permalink/photo views),
 *     Page Creation Date, Name Change History, Admin Country/Location counts,
 *     "Managed by" / Ad Library info, and Contact clues
 *   - All timeline posts from latest back to account/page creation (remembered
 *     incrementally while scrolling + enriched from initial SSR, React Fiber,
 *     passive GraphQL response observation, and Year filter sweeps)
 *   - Full post text ("See more" expanded, anti-obfuscation decoy/CGJ stripping),
 *     shared posts, displayed text, links, high-resolution images, HD/SD videos
 *   - Comments, nested replies, and conversations ("All comments" filter switch,
 *     pagination, reply threads — both inline and inside post modal dialogs)
 *   - Reaction totals, per-reaction breakdowns, and people who reacted
 *     (DOM feedback bar + modal multi-trigger + tab fallback + GraphQL backup)
 *   - End-of-run sweeps of About sub-tabs, Photos, Videos/Reels, and Mentions
 *   - Automated Administrator Investigation analysis & verification suggestions
 *
 * Usage:
 *   1. Open your Facebook Page main feed (recommended) in Chrome / Edge / Firefox.
 *   2. Open DevTools Console (F12 or Ctrl+Shift+J / Cmd+Option+J).
 *   3. In Chrome/Edge, if prompted about pasting, type:  allow pasting  + Enter.
 *   4. Paste this entire file and press Enter.
 */
/* global globalThis */
(function (root) {
  'use strict';

  const TEST_MODE = Boolean(root && root.__FB_EXPORTER_TEST_MODE__);

  if (!TEST_MODE && root.__fbExporter && root.__fbExporter.isRunning()) {
    console.warn('[FB Exporter] Already running. Use the floating panel or window.__fbExporter.');
    if (typeof root.__fbExporter.focusHud === 'function') {
      root.__fbExporter.focusHud();
    }
    return;
  }

  // ===========================================================================
  // CONFIGURATION
  // ===========================================================================
  const CONFIG = {
    autoStart: true,
    fetchComments: true,
    fetchCommentReplies: true,
    switchCommentsToAll: true,
    fetchReactors: true,
    visitReactionTabs: false,
    fetchPageTransparency: true,
    fetchPageTransparencyViaTab: false,
    sweepAllAboutSubtabs: false,
    sweepByYearFilters: false,
    fetchMediaTabs: false,
    fetchHiddenAlbumPhotos: true,
    recoverPostsFromMediaTabs: true,
    expandSeeMore: true,
    slowInternetMode: false,
    fastMode: true,
    fastModeDelayFactor: 0.3,

    // Limits (0 = unlimited)
    maxPosts: 0,
    maxReactorsPerPost: 0,
    maxCommentExpandClicksPerPost: 300,
    maxReactorScrollSteps: 600,
    maxMediaTabScrollSteps: 50,
    maxMediaHistoryRecovery: 40,

    // Timing (ms) — automatically scaled by 2x when slowInternetMode is true
    scrollStepDelayMs: 1100,
    actionDelayMs: 600,
    modalWaitTimeoutMs: 12000,
    networkIdleTimeoutMs: 45000,
    maxEndOfFeedRetries: 10,

    // OSINT analysis layer (runs after collection; does not slow down scrolling)
    analysisMode: 'full', // 'off' | 'basic' | 'full'
    fetchMediaHashes: false,
    maxMediaHashes: 100,
    maxGraphNodes: 150,
    maxGraphEdges: 500,
    maxActorDirectory: 1500,

    // Persistence & Export
    autoDownloadOnFinish: true,
    saveBackupToIndexedDB: true,
    backupEveryNPosts: 5,

    labels: {
      seeMore: /^(?:…|\.\.\.)?\s*see more$/i,
      moreComments: /^(?:(?:view|see|show|load)\s+(?:all\s+)?(?:\d[\d.,]*\s+)?(?:(?:more|previous|all|other)\s+)?comments?|\d[\d.,]*\s+(?:more|previous)\s+comments?)(?:\s*(?:·|\||\(|\d+\s+of\s+\d+).*|\s+\d+\s+of\s+\d+.*)?$/i,
      moreReplies: /^(?:(?:view|see|show|load)\s+(?:all\s+)?(?:\d[\d.,]*\s+)?(?:(?:more|previous|all|other)\s+)?repl(?:y|ies)|\d[\d.,]*\s+(?:more\s+)?repl(?:y|ies)|.+\s+replied\s*·\s*\d[\d.,]*\s+repl(?:y|ies))(?:\s*(?:·|\||\(|\d+\s+of\s+\d+).*|\s+\d+\s+of\s+\d+.*)?$/i,
      commentCountButton: /^\d[\d.,KMB]*\s+comments?$/i,
      commentCountAria: /^(?:\d[\d.,KMB]*\s+comments?\b|(?:view|see|show|load)\s+(?:all\s+)?(?:\d[\d.,]*\s+)?(?:more\s+)?comments?\b)/i,
      shareCountAria: /^(?:\d[\d.,KMB]*\s+shares?)$/i,
      commentFilterButton: /^(?:most relevant(?:\s+comments?)?|top comments|newest(?:\s+comments?)?|all comments|sort by most relevant|most recent)\b/i,
      allCommentsMenuItem: /^(?:all comments|all)$/i,
      seeMorePosts: /^(?:see\s+more(?:\s+(?:posts?|stories))?|show\s+more(?:\s+posts?)?|see\s+older\s+posts?|load\s+more(?:\s+posts?)?|view\s+more\s+posts?|more\s+posts?|try\s+again|retry|reload)$/i,
      transparencyTitle: /^(?:page|profile)\s+transparency$/i,
      closeButton: /^close$/i,
      reactorTriggerAria: /(?:see who reacted|all reactions|reacted|reactions?|\band\s+\d[\d.,KMB]*\s+others?\b|^\d[\d.,KMB]*\s+others?$|(?:like|love|care|support|haha|wow|sad|angry)\s*:)/i,
      avoidActionText: /^(?:like|remove like|love|care|haha|wow|sad|angry|react|comment|write a comment|leave a comment|share|send|boost|boost post|delete|edit|hide|report|follow|following|unfollow|subscribe|add friend|message|invite|save|copy link)$/i,
      avoidReactorRowText: /^(?:add friend|remove|follow|following|message|invite|invited|friend request sent|cancel request)$/i,
      loadingAria: /^loading(?:\.{3}|\s+(?:more|comments|reactions|posts|results))?$/i,
    },
  };

  // ===========================================================================
  // RUNTIME STATE & CACHE
  // ===========================================================================
  function createEmptyGraphqlCache() {
    return {
      byUrl: new Map(),
      byId: new Map(),
      byFeedbackId: new Map(),
      byMediaId: new Map(),
      byTextSnippet: new Map(),
      recentReactors: [],
      recentComments: [],
      transparency: {
        pageId: '',
        pageName: '',
        creationDate: '',
        nameChanges: [],
        adminLocations: [],
        managedBy: [],
        adLibraryInfo: [],
        historyItems: [],
      },
    };
  }

  function createEmptyDiagnostics() {
    return {
      startedUrl: '',
      canonicalPageUrl: '',
      startedOnSinglePost: false,
      navigationDriftsPrevented: 0,
      activeYears: [],
      yearsSwept: [],
      aboutTabsVisited: [],
      mediaTabsVisited: [],
      transparencySources: [],
      stopReason: '',
    };
  }

  const state = {
    running: false,
    paused: false,
    stopped: false,
    startedAt: null,
    statusText: 'Ready',
    latestTimestampSeen: '',
    postsMap: new Map(),
    postsOrder: [],
    processedElements: new WeakSet(),
    graphqlCache: createEmptyGraphqlCache(),
    activeGraphqlRequests: 0,
    fetchedSubUrls: new Set(),
    diagnostics: createEmptyDiagnostics(),
    hud: null,
    timerInterval: null,
    urlLock: '',
    urlGuardInstalled: false,
    urlWatchInterval: null,
    origPushState: null,
    origReplaceState: null,
    internalClickDepth: 0,
    stats: {
      posts: 0,
      comments: 0,
      reactors: 0,
      media: 0,
    },
  };

  // ===========================================================================
  // TIMING & PAUSE HELPERS
  // ===========================================================================
  function getTimingMultiplier() {
    return CONFIG.slowInternetMode ? 2 : 1;
  }

  function scaledMs(ms) {
    return Math.round(ms * getTimingMultiplier());
  }

  function getFastDelayFactor() {
    if (TEST_MODE || !CONFIG.fastMode) return 1;
    const f = Number(CONFIG.fastModeDelayFactor);
    return Number.isFinite(f) && f > 0.05 && f <= 1 ? f : 0.3;
  }

  // Fast Mode should shrink timeout budgets as well as sleeps. Without this,
  // every missed/negative wait blocks for the full multi-second budget.
  function fastTimeoutMs(ms, floorMs = 300) {
    const base = Math.max(0, Number(ms) || 0);
    if (TEST_MODE || !CONFIG.fastMode) return base;
    return Math.max(Math.min(base, floorMs), Math.round(base * getFastDelayFactor()));
  }

  function sleepRaw(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitWhilePaused() {
    while (state.paused && !state.stopped) {
      await sleepRaw(250);
    }
  }

  async function cancellableSleep(ms) {
    ms = Math.max(0, Math.round(ms * getFastDelayFactor()));
    if (ms === 0) return !state.stopped;
    const step = 200;
    let elapsed = 0;
    while (elapsed < ms) {
      if (state.stopped) return false;
      await waitWhilePaused();
      if (state.stopped) return false;
      const chunk = Math.min(step, ms - elapsed);
      await sleepRaw(chunk);
      elapsed += chunk;
    }
    return !state.stopped;
  }

  async function waitForCondition(predicate, options = {}) {
    const requestedTimeout = options.timeoutMs ?? scaledMs(5000);
    let timeoutMs = fastTimeoutMs(requestedTimeout, 300);
    // Some waits (opening a modal, loading its content) should not be shrunk so
    // far in Fast Mode that a normal Facebook response is missed.
    if (CONFIG.fastMode && !TEST_MODE && Number.isFinite(options.minTimeoutMs)) {
      timeoutMs = Math.max(timeoutMs, Math.min(Math.max(0, requestedTimeout), options.minTimeoutMs));
    }
    const baseInterval = options.intervalMs ?? (CONFIG.fastMode ? 80 : 180);
    const intervalMs =
      TEST_MODE || !CONFIG.fastMode ? baseInterval : Math.max(25, Math.round(baseInterval * getFastDelayFactor()));
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      if (state.stopped) return null;
      await waitWhilePaused();
      if (state.stopped) return null;
      try {
        const result = predicate();
        if (result) return result;
      } catch (_) {
        // Ignore transient DOM detachment errors during polling
      }
      await sleepRaw(intervalMs);
    }
    return null;
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  }

  // ===========================================================================
  // URL, HASH, TEXT & CSV UTILITIES
  // ===========================================================================
  const TRACKING_QUERY_PARAMS = new Set([
    '__tn__',
    'ref',
    'refid',
    'fref',
    'notif_id',
    'notif_t',
    'paipv',
    'eav',
    'mibextid',
    'rdid',
    'share_url',
    'h',
  ]);

  function normalizeFacebookUrl(rawHref, baseOrigin) {
    if (!rawHref || typeof rawHref !== 'string') return '';
    const trimmed = rawHref.trim();
    if (!trimmed || trimmed === '#' || trimmed.startsWith('javascript:')) return '';

    let origin = baseOrigin;
    if (!origin && typeof location !== 'undefined' && location.origin && location.origin !== 'null') {
      origin = location.origin;
    }
    if (!origin) origin = 'https://www.facebook.com';

    let url;
    try {
      url = new URL(trimmed, origin);
    } catch (_) {
      return trimmed;
    }

    const keysToDelete = [];
    url.searchParams.forEach((_, key) => {
      if (TRACKING_QUERY_PARAMS.has(key) || key.startsWith('__cft__') || key.startsWith('c[')) {
        keysToDelete.push(key);
      }
    });
    for (const key of keysToDelete) {
      url.searchParams.delete(key);
    }

    if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
      url.pathname = url.pathname.slice(0, -1);
    }
    url.hash = '';
    return url.toString();
  }

  function isPostPermalink(url) {
    if (!url) return false;
    return (
      /\/posts\//i.test(url) ||
      /\/permalink\//i.test(url) ||
      /\/videos\//i.test(url) ||
      /\/reel\//i.test(url) ||
      /\/watch\b/i.test(url) ||
      /\/photo(?:\.php|\b)/i.test(url) ||
      /[?&](?:story_fbid|fbid|v)=/i.test(url) ||
      /pfbid[0-9A-Za-z]+/.test(url)
    );
  }

  function stableHash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function getComputedStyleSafe(el) {
    if (!el || el.nodeType !== 1) return {};
    const getStyle =
      typeof getComputedStyle === 'function'
        ? getComputedStyle
        : el.ownerDocument && el.ownerDocument.defaultView && el.ownerDocument.defaultView.getComputedStyle;
    if (typeof getStyle === 'function') {
      try {
        return getStyle(el) || el.style || {};
      } catch (_) {
        return el.style || {};
      }
    }
    return el.style || {};
  }

  function isNodeHiddenByStyle(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden) return true;

    const style = getComputedStyleSafe(el);
    if (style.display === 'none' || style.visibility === 'hidden') return true;
    if (style.opacity !== '' && style.opacity !== undefined && parseFloat(style.opacity) === 0) return true;
    if (style.fontSize === '0px') return true;
    if (style.color === 'transparent' || style.color === 'rgba(0, 0, 0, 0)') return true;
    if (/rect\(\s*0(?:px)?\s*,\s*0(?:px)?\s*,\s*0(?:px)?\s*,\s*0(?:px)?\s*\)/i.test(style.clip || '')) return true;
    if (/inset\(\s*(?:50|100)%/.test(style.clipPath || '')) return true;
    if (/scale\(\s*0(?:\s*,\s*0)?\s*\)/i.test(style.transform || '')) return true;

    const w = parseFloat(style.width);
    const h = parseFloat(style.height);
    const mw = parseFloat(style.maxWidth);
    const mh = parseFloat(style.maxHeight);
    if (style.overflow === 'hidden') {
      if ((style.width === '0px' && style.height === '0px') || (!Number.isNaN(w) && w <= 1 && !Number.isNaN(h) && h <= 1)) {
        return true;
      }
      if ((!Number.isNaN(mw) && mw === 0) || (!Number.isNaN(mh) && mh === 0)) {
        return true;
      }
    }

    const pos = style.position;
    if (style.top === '3em') {
      return true;
    }
    if (pos === 'absolute' || pos === 'fixed') {
      const left = parseFloat(style.left);
      const top = parseFloat(style.top);
      if ((!Number.isNaN(left) && left < -100) || (!Number.isNaN(top) && top < -100)) {
        return true;
      }
      if (!Number.isNaN(top) && top > 25 && (style.height === '0px' || style.overflow === 'hidden')) {
        return true;
      }
    }

    return false;
  }

  function isVisuallyClippedInLiveDom(el) {
    if (TEST_MODE || !el || el.nodeType !== 1 || typeof el.getBoundingClientRect !== 'function') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    const ownStyle = getComputedStyleSafe(el);
    const ownDisplay = ownStyle.display;
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      if (ownDisplay !== 'contents' && (!el.childElementCount || el.childElementCount === 0)) {
        return true;
      }
      return false;
    }

    const ownPos = ownStyle.position;
    let anc = el.parentElement;
    for (let depth = 0; anc && anc.nodeType === 1 && depth < 4; depth++) {
      const ancTag = anc.tagName;
      const ancRole = anc.getAttribute ? anc.getAttribute('role') || '' : '';
      if (ancTag === 'BODY' || ancTag === 'HTML' || ancTag === 'MAIN' || ancRole === 'main' || ancRole === 'feed' || ancRole === 'dialog') {
        break;
      }
      const aStyle = getComputedStyleSafe(anc);
      const ovX = aStyle.overflowX || aStyle.overflow || '';
      const ovY = aStyle.overflowY || aStyle.overflow || '';
      const clipsX = ovX === 'hidden' || ovX === 'clip';
      const clipsY = ovY === 'hidden' || ovY === 'clip';

      if (clipsX || clipsY) {
        if (typeof anc.getBoundingClientRect === 'function') {
          const aRect = anc.getBoundingClientRect();
          if (aRect && aRect.width > 0 && aRect.height > 0) {
            if (clipsX && (rect.right <= aRect.left + 0.5 || rect.left >= aRect.right - 0.5)) {
              if (aRect.width <= 120 || ownPos === 'absolute' || ownPos === 'fixed') {
                return true;
              }
            }
            if (clipsY && (rect.bottom <= aRect.top + 0.5 || rect.top >= aRect.bottom - 0.5)) {
              if (aRect.height <= 80 || ownPos === 'absolute' || ownPos === 'fixed') {
                return true;
              }
            }
          }
        }
      }
      anc = anc.parentElement;
    }
    return false;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (isNodeHiddenByStyle(cur)) return false;
      cur = cur.parentElement;
    }

    // Elements with display: contents have zero layout boxes of their own even when children are visible
    const ownDisplay = getComputedStyleSafe(el).display;
    if (ownDisplay === 'contents') {
      return el.children && el.children.length > 0;
    }

    if (typeof el.getClientRects === 'function') {
      const rects = el.getClientRects();
      if (rects && rects.length === 0 && el.offsetParent === null && !TEST_MODE) {
        return false;
      }
    }
    return true;
  }

  const BLOCK_TAGS = new Set([
    'DIV',
    'P',
    'LI',
    'UL',
    'OL',
    'BLOCKQUOTE',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'SECTION',
    'ARTICLE',
    'HEADER',
    'FOOTER',
  ]);

  function resolveSvgUseText(svgOrUseEl) {
    const doc = svgOrUseEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || typeof doc.getElementById !== 'function') return '';
    const href = svgOrUseEl.getAttribute('href') || svgOrUseEl.getAttribute('xlink:href') || '';
    if (!href.startsWith('#')) return '';
    const target = doc.getElementById(href.slice(1));
    if (!target) return '';
    return (target.textContent || '').trim();
  }

  function resolveAriaLabelledByText(el) {
    const doc = el.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || typeof doc.getElementById !== 'function') return '';
    const ids = (el.getAttribute('aria-labelledby') || '').trim().split(/\s+/).filter(Boolean);
    if (ids.length === 0) return '';
    const chunks = [];
    for (const id of ids) {
      const ref = doc.getElementById(id);
      if (ref) {
        const txt = (ref.textContent || '').trim();
        if (txt) chunks.push(txt);
      }
    }
    return chunks.join(' ').trim();
  }

  function getCleanVisibleText(rootEl, options = {}) {
    if (!rootEl) return '';
    const excludePredicate = options.excludePredicate || null;
    // Fast mode skips getBoundingClientRect/ancestor clipping measurements for
    // every descendant. Those force layout and are the single biggest DOM cost
    // inside large comment/reaction dialogs. Hidden-by-style nodes are still skipped.
    const fast = Boolean(options.fast);
    const parts = [];

    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        if (node.nodeValue) parts.push(node.nodeValue);
        return;
      }
      if (node.nodeType !== 1) return;
      if (excludePredicate && excludePredicate(node)) return;
      if (isNodeHiddenByStyle(node)) return;
      if (!fast && isVisuallyClippedInLiveDom(node)) return;

      const tag = node.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;
      if (tag === 'BR') {
        parts.push('\n');
        return;
      }
      if (tag === 'IMG') {
        const alt = (node.getAttribute('alt') || '').trim();
        const src = node.getAttribute('src') || '';
        const isEmojiImg = /emoji\.php|images\/emoji/i.test(src) || /\p{Extended_Pictographic}/u.test(alt);
        if (alt && isEmojiImg && alt.length <= 16) {
          parts.push(alt);
        }
        return;
      }
      if (tag === 'USE') {
        const useTxt = resolveSvgUseText(node);
        if (useTxt) parts.push(useTxt);
        return;
      }

      const isBlock = BLOCK_TAGS.has(tag);
      if (isBlock && parts.length > 0 && parts[parts.length - 1] !== '\n') {
        parts.push('\n');
      }

      const children = Array.from(node.childNodes || []);
      const style = fast ? null : getComputedStyleSafe(node);
      const isFlex = Boolean(style) && typeof style.display === 'string' && style.display.includes('flex');

      if (isFlex && children.length > 1) {
        const withOrder = children.map((ch, idx) => {
          let ord = idx;
          if (ch.nodeType === 1) {
            const chStyle = getComputedStyleSafe(ch);
            const parsedOrd = parseInt(chStyle.order, 10);
            if (!Number.isNaN(parsedOrd)) ord = parsedOrd;
          }
          return { ch, ord, idx };
        });
        const hasExplicitOrder = withOrder.some((item, i) => item.ord !== i);
        if (hasExplicitOrder) {
          withOrder.sort((a, b) => (a.ord !== b.ord ? a.ord - b.ord : a.idx - b.idx));
          for (const item of withOrder) walk(item.ch);
        } else {
          for (const ch of children) walk(ch);
        }
      } else {
        for (const ch of children) walk(ch);
      }

      if (isBlock && parts.length > 0 && parts[parts.length - 1] !== '\n') {
        parts.push('\n');
      }
    }

    walk(rootEl);

    return parts
      .join('')
      .replace(/[\u034F\u200B-\u200F\uFEFF]/g, '')
      .replace(/[ \t\u00A0\u202F]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function escapeCsvCell(value) {
    const str = value == null ? '' : String(value);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function countTotalComments(comments) {
    let total = 0;
    for (const c of comments || []) {
      total += 1;
      if (c.replies && c.replies.length > 0) {
        total += countTotalComments(c.replies);
      }
    }
    return total;
  }

  function buildCsvFromExport(exportData) {
    const headers = [
      'postIndex',
      'postId',
      'permalink',
      'authorName',
      'authorUrl',
      'timestamp',
      'timestampDetail',
      'timestampIso',
      'text',
      'sharedPostText',
      'sharedPostUrl',
      'allDisplayedText',
      'imageUrls',
      'videoUrls',
      'links',
      'reactionsTotal',
      'reactionsLabel',
      'reactionsBreakdown',
      'commentsCountText',
      'sharesCountText',
      'reactorsCountExtracted',
      'reactors',
      'commentsCountExtracted',
      'comments',
    ];

    const rows = [headers.map(escapeCsvCell).join(',')];

    function flattenComments(comments, depth = 0) {
      const lines = [];
      for (const c of comments || []) {
        const prefix = depth > 0 ? '  '.repeat(depth) + '↳ ' : '';
        const who = c.authorName || 'Unknown';
        const time = c.timestamp ? ` (${c.timestamp})` : '';
        const body = (c.text || '').replace(/\s+/g, ' ').trim();
        lines.push(`${prefix}${who}${time}: ${body}`);
        if (c.replies && c.replies.length > 0) {
          lines.push(...flattenComments(c.replies, depth + 1));
        }
      }
      return lines;
    }

    for (const p of exportData.posts || []) {
      const imageUrls = (p.media?.images || []).map((img) => img.url).join(' | ');
      const videoUrls = (p.media?.videos || []).map((v) => v.url || v.poster).filter(Boolean).join(' | ');
      const links = (p.links || []).map((l) => l.url).join(' | ');
      const breakdownStr = p.reactionsSummary?.breakdown
        ? Object.entries(p.reactionsSummary.breakdown).map(([k, v]) => `${k}: ${v}`).join(' | ')
        : '';
      const reactors = (p.reactors || [])
        .map((r) => `${r.name || 'Unknown'}${r.reactionType ? ` [${r.reactionType}]` : ''}${r.profileUrl ? ` (${r.profileUrl})` : ''}`)
        .join(' | ');
      const commentsFormatted = flattenComments(p.comments || []).join('\n');

      const row = [
        p.index,
        p.postId,
        p.permalink,
        p.author?.name || '',
        p.author?.url || '',
        p.timestamp || '',
        p.timestampDetail || '',
        p.timestampIso || '',
        p.text || '',
        p.sharedPost?.text || '',
        p.sharedPost?.url || '',
        p.allDisplayedText || '',
        imageUrls,
        videoUrls,
        links,
        p.reactionsSummary?.totalText || '',
        p.reactionsSummary?.label || '',
        breakdownStr,
        p.reactionsSummary?.commentsCountText || '',
        p.reactionsSummary?.sharesCountText || '',
        (p.reactors || []).length,
        reactors,
        countTotalComments(p.comments || []),
        commentsFormatted,
      ];

      rows.push(row.map(escapeCsvCell).join(','));
    }

    return '\uFEFF' + rows.join('\r\n');
  }

  // ===========================================================================
  // AVATAR / UI IMAGE FILTERING & PASSIVE SSR/GRAPHQL INGESTION
  // ===========================================================================
  function isSmallAvatarUrl(url) {
    if (!url) return true;
    if (/emoji\.php|\/rsrc\.php\/|static\.xx\.fbcdn\.net\/images\/emoji/i.test(url)) return true;
    if (url.startsWith('data:image/svg')) return true;
    if (/[?&]ctp=[sp](?:16|20|24|28|32|36|40|48|50)x(?:16|20|24|28|32|36|40|48|50)\b/i.test(url)) {
      return true;
    }
    return false;
  }

  function getFacebookUrlVariants(url) {
    if (!url || typeof url !== 'string') return [];
    const variants = [url];
    if (/^https?:\/\/(?:www|web|m)\.facebook\.com/i.test(url)) {
      variants.push(url.replace(/^(https?:\/\/)(?:www|web|m)\.facebook\.com/i, '$1www.facebook.com'));
      variants.push(url.replace(/^(https?:\/\/)(?:www|web|m)\.facebook\.com/i, '$1web.facebook.com'));
    }
    return Array.from(new Set(variants));
  }

  function findStoryCacheByUrl(url) {
    for (const v of getFacebookUrlVariants(url)) {
      const hit = state.graphqlCache.byUrl.get(v);
      if (hit) return hit;
    }
    return null;
  }

  function extractMediaIdFromUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const qMatch = url.match(/[?&](?:fbid|v|story_fbid)=(\d{5,})/i);
    if (qMatch) return qMatch[1];
    const pMatch = url.match(/\/(?:videos|reel)\/(\d{5,})/i) || url.match(/\/photos\/(?:[^/?#]+\/)*(\d{6,})/i);
    if (pMatch) return pMatch[1];
    const pfbidMatch = url.match(/\b(pfbid[0-9A-Za-z]{8,})\b/);
    return pfbidMatch ? pfbidMatch[1] : '';
  }

  function normalizeStoryTextKey(text) {
    return (text || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120)
      .toLowerCase();
  }

  function ensureStoryCacheEntry(postId, permalink) {
    const mediaId = extractMediaIdFromUrl(permalink);
    let entry =
      findStoryCacheByUrl(permalink) ||
      (postId && state.graphqlCache.byId.get(postId)) ||
      (mediaId && state.graphqlCache.byMediaId.get(mediaId)) ||
      null;
    if (!entry) {
      entry = {
        postId: postId || '',
        permalink: permalink || '',
        mediaIds: [],
        authorName: '',
        authorUrl: '',
        creationTime: 0,
        timestampIso: '',
        messageText: '',
        imageUrls: [],
        videoUrls: [],
        reactionCount: null,
        commentCount: null,
        shareCount: null,
        breakdown: {},
        comments: [],
        reactors: [],
      };
    }
    if (postId) {
      entry.postId = entry.postId || postId;
      state.graphqlCache.byId.set(postId, entry);
    }
    if (permalink) {
      entry.permalink = entry.permalink || permalink;
      for (const v of getFacebookUrlVariants(permalink)) {
        state.graphqlCache.byUrl.set(v, entry);
      }
    }
    if (mediaId) {
      if (!entry.mediaIds.includes(mediaId)) entry.mediaIds.push(mediaId);
      state.graphqlCache.byMediaId.set(mediaId, entry);
    }
    return entry;
  }

  function extractMediaFromAttachments(attObj, imageUrls, videoUrls, seenVisited, mediaIds) {
    if (!attObj || typeof attObj !== 'object') return;
    if (seenVisited.has(attObj)) return;
    seenVisited.add(attObj);

    if (Array.isArray(attObj)) {
      for (const item of attObj) extractMediaFromAttachments(item, imageUrls, videoUrls, seenVisited, mediaIds);
      return;
    }

    if (Array.isArray(mediaIds)) {
      for (const uKey of ['url', 'wwwURL', 'permalink_url']) {
        const mId = extractMediaIdFromUrl(attObj[uKey]);
        if (mId && !mediaIds.includes(mId)) mediaIds.push(mId);
      }
      if (
        (attObj.__typename === 'Photo' || attObj.__typename === 'Video' || attObj.is_playable) &&
        typeof attObj.id === 'string' &&
        /^\d{5,}$/.test(attObj.id) &&
        !mediaIds.includes(attObj.id)
      ) {
        mediaIds.push(attObj.id);
      }
    }

    for (const key of ['photo_image', 'large_share_image', 'image']) {
      const uri = attObj[key] && typeof attObj[key].uri === 'string' ? attObj[key].uri : '';
      if (uri && !isSmallAvatarUrl(uri) && !imageUrls.includes(uri)) {
        imageUrls.push(uri);
      }
    }

    for (const vKey of ['playable_url_quality_hd', 'browser_native_hd_url', 'playable_url', 'browser_native_sd_url']) {
      if (typeof attObj[vKey] === 'string' && !videoUrls.includes(attObj[vKey])) {
        videoUrls.push(attObj[vKey]);
      }
    }

    for (const nestedKey of ['media', 'styles', 'attachment', 'target', 'subattachments', 'all_subattachments', 'nodes', 'edges', 'node']) {
      if (attObj[nestedKey] && typeof attObj[nestedKey] === 'object') {
        extractMediaFromAttachments(attObj[nestedKey], imageUrls, videoUrls, seenVisited, mediaIds);
      }
    }
  }

  function normalizeReactionLabel(rawType) {
    if (!rawType || typeof rawType !== 'string') return '';
    const m = rawType.match(/\b(Like|Love|Care|Haha|Wow|Sad|Angry|Support)\b/i);
    if (!m) return '';
    const word = m[1].toLowerCase();
    return word === 'support' ? 'Care' : word.charAt(0).toUpperCase() + word.slice(1);
  }

  function inferReactionTypeFromElement(node) {
    if (!node) return '';
    const label = (node.getAttribute('alt') || node.getAttribute('aria-label') || node.getAttribute('title') || '').trim();
    const fromLabel = normalizeReactionLabel(label);
    if (fromLabel) return fromLabel;
    const styleRaw = (node.getAttribute && node.getAttribute('style')) || '';
    const blob = [
      node.getAttribute && node.getAttribute('src'),
      node.baseURI ? '' : '',
      styleRaw,
      node.className && typeof node.className === 'string' ? node.className : '',
      node.getAttribute && node.getAttribute('data-visualcompletion'),
    ]
      .filter(Boolean)
      .join(' ');
    const fromBlob = normalizeReactionLabel(blob);
    if (fromBlob) return fromBlob;
    if (/thumbs?[-_ ]?up|thumb_up|\blike[sd]?\b|1f44d/i.test(blob)) return 'Like';
    if (/\blove[sd]?\b|1f60d|1f970/i.test(blob)) return 'Love';
    if (/\bhaha\b|1f602|1f923/i.test(blob)) return 'Haha';
    if (/\bwow\b|1f62e|1f631/i.test(blob)) return 'Wow';
    if (/\bsad\b|1f622|1f614/i.test(blob)) return 'Sad';
    if (/\bangry\b|1f620|1f621/i.test(blob)) return 'Angry';
    if (/\bcare\b|\bsupport\b|1f917|1f49c/i.test(blob)) return 'Care';
    return '';
  }

  function pushUniqueReactor(targetList, reactor) {
    if (!reactor || (!reactor.name && !reactor.profileUrl)) return;
    const key = reactor.profileUrl || `name:${reactor.name}`;
    const existing = targetList.find((r) => (r.profileUrl || `name:${r.name}`) === key);
    if (!existing) {
      targetList.push({
        name: reactor.name || '',
        profileUrl: reactor.profileUrl || '',
        reactionType: reactor.reactionType || '',
      });
    } else {
      if (!existing.name && reactor.name) existing.name = reactor.name;
      if (!existing.profileUrl && reactor.profileUrl) existing.profileUrl = reactor.profileUrl;
      if (!existing.reactionType && reactor.reactionType) existing.reactionType = reactor.reactionType;
    }
  }

  function isExplicitReactorKeyHint(keyHint) {
    return /(?:^|\.)?(?:reactors|likers|feedback_reaction_events|top_reactions_users|reaction_browser)(?:\.|$)/i.test(keyHint || '');
  }

  function isExcludedReactorKeyHint(keyHint) {
    return /^(?:actors|actor|author|viewer|viewer_actor|owner|owning_profile|comments|comment|replies|attachments|target|media|friends|suggestions|admin|editors|moderators|page|top_reactions|supported_reactions|reaction_infos|profile_owner)$/i.test(
      (keyHint || '').trim()
    );
  }

  function extractReactorFromGraphqlEdge(edge, keyHint) {
    if (!edge || typeof edge !== 'object') return null;
    if (isExcludedReactorKeyHint(keyHint)) return null;
    const node = edge.node && typeof edge.node === 'object' ? edge.node : edge;
    if (!node || typeof node !== 'object') return null;

    const typeName = node.__typename || '';
    if (typeName && !/^(?:User|Page|Actor)$/i.test(typeName)) return null;

    const hasExplicitReactionField = Boolean(
      edge.feedback_reaction_type || edge.reaction_type || node.reaction_type
    );
    const inReactorList = isExplicitReactorKeyHint(keyHint);
    if (!inReactorList && !hasExplicitReactionField) return null;

    const name = typeof node.name === 'string' ? node.name.trim() : '';
    const rawUrl = node.url || node.profile_url || (name && node.id ? `/profile.php?id=${node.id}` : '');
    const profileUrl = rawUrl ? normalizeFacebookUrl(rawUrl) : '';
    if (!name && !(node.url || node.profile_url)) return null;

    const rawReaction =
      (typeof edge.feedback_reaction_type === 'string' && edge.feedback_reaction_type) ||
      (inReactorList && edge.node && typeof edge.node.localized_name === 'string' && edge.node.localized_name) ||
      (typeof edge.reaction_type === 'string' && edge.reaction_type) ||
      (typeof node.reaction_type === 'string' && node.reaction_type) ||
      '';
    const reactionType = normalizeReactionLabel(rawReaction);

    return { name, profileUrl, reactionType };
  }

  function getCommentDedupeKey(c) {
    if (!c) return '';
    if (c.commentUrl) {
      const cidMatch = c.commentUrl.match(/[?&](?:reply_comment_id|comment_id)=([^&#]+)/i);
      if (cidMatch) return `cid:${cidMatch[1]}`;
      return `url:${c.commentUrl}`;
    }
    const who = (c.authorName || '').trim().toLowerCase();
    const txt = (c.text || '').replace(/\s+/g, ' ').trim().slice(0, 140).toLowerCase();
    const media = (c.mediaUrls && c.mediaUrls[0]) || '';
    const when = (c.timestamp || '').replace(/\s+/g, ' ').trim().toLowerCase();
    return `txt:${who}|${txt}|${media}|${when}`;
  }

  function mergeSingleCommentRecord(target, incoming) {
    if (!target || !incoming) return target;
    if (!target.authorName && incoming.authorName) target.authorName = incoming.authorName;
    if (!target.authorUrl && incoming.authorUrl) target.authorUrl = incoming.authorUrl;
    if (!target.timestamp && incoming.timestamp) target.timestamp = incoming.timestamp;
    if (!target.commentUrl && incoming.commentUrl) target.commentUrl = incoming.commentUrl;
    if ((incoming.text || '').length > (target.text || '').length) target.text = incoming.text;
    if (!target.reactionsCountText && incoming.reactionsCountText) target.reactionsCountText = incoming.reactionsCountText;
    if (Array.isArray(incoming.mediaUrls)) {
      for (const m of incoming.mediaUrls) {
        if (m && !target.mediaUrls.includes(m)) target.mediaUrls.push(m);
      }
    }
    if (Array.isArray(incoming.replies) && incoming.replies.length > 0) {
      target.replies = mergeCommentLists(target.replies || [], incoming.replies);
    }
    return target;
  }

  function mergeCommentLists(baseList, extraList) {
    const out = [];
    const byKey = new Map();
    const addOne = (raw) => {
      if (!raw) return;
      if (!raw.authorName && !raw.text && (!raw.mediaUrls || raw.mediaUrls.length === 0)) return;
      const cloned = {
        authorName: raw.authorName || '',
        authorUrl: raw.authorUrl || '',
        timestamp: raw.timestamp || '',
        commentUrl: raw.commentUrl || '',
        text: raw.text || '',
        reactionsCountText: raw.reactionsCountText || '',
        mediaUrls: Array.isArray(raw.mediaUrls) ? [...raw.mediaUrls] : [],
        replies: [],
      };
      if (Array.isArray(raw.replies) && raw.replies.length > 0) {
        cloned.replies = mergeCommentLists([], raw.replies);
      }
      const key = getCommentDedupeKey(cloned);
      if (!key) return;
      if (byKey.has(key)) {
        mergeSingleCommentRecord(byKey.get(key), cloned);
      } else {
        byKey.set(key, cloned);
        out.push(cloned);
      }
    };
    for (const item of baseList || []) addOne(item);
    for (const item of extraList || []) addOne(item);
    return out;
  }

  function extractBasePostUrlFromCommentUrl(commentUrl) {
    if (!commentUrl || typeof commentUrl !== 'string') return '';
    try {
      const u = new URL(commentUrl);
      u.searchParams.delete('comment_id');
      u.searchParams.delete('reply_comment_id');
      u.searchParams.delete('comment_tracking');
      return normalizeFacebookUrl(u.toString());
    } catch (_) {
      return '';
    }
  }

  function extractGraphqlCommentNode(node, seenNodes) {
    if (!node || typeof node !== 'object') return null;
    if (!seenNodes) seenNodes = new WeakSet();
    if (seenNodes.has(node)) return null;
    seenNodes.add(node);

    const text =
      (node.preferred_body && typeof node.preferred_body.text === 'string' && node.preferred_body.text) ||
      (node.body && typeof node.body.text === 'string' && node.body.text) ||
      '';
    const authorName =
      node.author && typeof node.author.name === 'string' ? node.author.name.trim() : '';
    const rawAuthorUrl =
      (node.author && (node.author.url || node.author.profile_url || (node.author.id ? `/profile.php?id=${node.author.id}` : ''))) || '';
    const authorUrl = rawAuthorUrl ? normalizeFacebookUrl(rawAuthorUrl) : '';
    const rawCommentUrl = node.url || node.wwwURL || node.permalink_url || '';
    const commentUrl = rawCommentUrl ? normalizeFacebookUrl(rawCommentUrl) : '';
    const timestamp =
      typeof node.created_time === 'number' && node.created_time > 1000000000
        ? new Date(node.created_time * 1000).toISOString()
        : '';

    const mediaUrls = [];
    if (node.attachments) {
      extractMediaFromAttachments(node.attachments, mediaUrls, [], new WeakSet());
    }

    if (!authorName && !text && mediaUrls.length === 0) return null;

    let reactionsCountText = '';
    const fb = node.feedback && typeof node.feedback === 'object' ? node.feedback : null;
    const rxCount =
      fb?.reactors?.count ??
      fb?.reaction_count?.count ??
      fb?.likers?.count ??
      null;
    if (typeof rxCount === 'number' && rxCount > 0) {
      reactionsCountText = String(rxCount);
    }

    const replies = [];
    const replyEdges = [
      ...(Array.isArray(fb?.replies_connection?.edges) ? fb.replies_connection.edges : []),
      ...(Array.isArray(fb?.comments?.edges) ? fb.comments.edges : []),
      ...(Array.isArray(fb?.comment_rendering_instance?.comments?.edges) ? fb.comment_rendering_instance.comments.edges : []),
      ...(Array.isArray(node.replies?.edges) ? node.replies.edges : []),
    ];
    for (const rEdge of replyEdges) {
      const rNode = rEdge && rEdge.node ? rEdge.node : rEdge;
      const parsedReply = extractGraphqlCommentNode(rNode, seenNodes);
      if (parsedReply) replies.push(parsedReply);
    }

    return {
      authorName,
      authorUrl,
      timestamp,
      commentUrl,
      text,
      reactionsCountText,
      mediaUrls,
      replies,
    };
  }

  function ingestJsonObjectIntoCache(rootObj) {
    if (!rootObj || typeof rootObj !== 'object') return;
    const visited = new WeakSet();
    const tCache = state.graphqlCache.transparency;

    function walk(obj, keyHint, depth, storyEntryContext) {
      if (!obj || typeof obj !== 'object' || depth > 22) return;
      if (visited.has(obj)) return;
      visited.add(obj);

      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) {
          walk(obj[i], keyHint, depth + 1, storyEntryContext);
        }
        return;
      }

      // Page transparency fields (skip story/comment timestamps so posts don't impersonate Page creation_time)
      if (typeof obj.page_id === 'string' && !tCache.pageId) tCache.pageId = obj.page_id;
      const isStoryOrCommentObj = Boolean(obj.post_id || obj.wwwURL || obj.permalink_url || obj.message || obj.comment_id);
      if (!isStoryOrCommentObj && typeof obj.creation_time === 'number' && obj.creation_time > 1000000000 && obj.creation_time < 2500000000) {
        if (typeof obj.page_id === 'string' || (keyHint && /transparency|page_creation|profile_info|page_history/i.test(keyHint))) {
          const iso = new Date(obj.creation_time * 1000).toISOString();
          if (!tCache.creationDate) tCache.creationDate = iso;
          if (!tCache.historyItems.includes(`creation_time: ${iso}`)) {
            tCache.historyItems.push(`creation_time: ${iso}`);
          }
        }
      }

      // Story / Post object detection
      const rawUrl = obj.wwwURL || obj.permalink_url || '';
      const normUrl = typeof rawUrl === 'string' && isPostPermalink(rawUrl) ? normalizeFacebookUrl(rawUrl) : '';
      const postId = typeof obj.post_id === 'string' ? obj.post_id : '';
      const hasStoryFields = Boolean(
        (normUrl || postId) &&
        (obj.creation_time || obj.message || obj.attachments || obj.feedback || obj.comet_sections)
      );

      let nextContext = storyEntryContext;
      if (!nextContext && typeof obj.id === 'string' && state.graphqlCache.byFeedbackId.has(obj.id)) {
        nextContext = state.graphqlCache.byFeedbackId.get(obj.id);
      }
      if (hasStoryFields) {
        const entry = ensureStoryCacheEntry(postId, normUrl);
        nextContext = entry;
        if (typeof obj.creation_time === 'number' && obj.creation_time > 1000000000 && !entry.creationTime) {
          entry.creationTime = obj.creation_time;
          entry.timestampIso = new Date(obj.creation_time * 1000).toISOString();
        }
        if (obj.message && typeof obj.message.text === 'string' && obj.message.text.length > entry.messageText.length) {
          entry.messageText = obj.message.text;
        }
        const textKey = normalizeStoryTextKey(entry.messageText);
        if (textKey.length >= 15 && !state.graphqlCache.byTextSnippet.has(textKey)) {
          state.graphqlCache.byTextSnippet.set(textKey, entry);
        }
        if (Array.isArray(obj.actors) && obj.actors[0]) {
          if (!entry.authorName && typeof obj.actors[0].name === 'string') entry.authorName = obj.actors[0].name;
          if (!entry.authorUrl && typeof obj.actors[0].url === 'string') entry.authorUrl = normalizeFacebookUrl(obj.actors[0].url);
          if (tCache.pageId && obj.actors[0].id === tCache.pageId && !tCache.pageName && obj.actors[0].name) {
            tCache.pageName = obj.actors[0].name;
          }
        }
        if (obj.attachments) {
          extractMediaFromAttachments(obj.attachments, entry.imageUrls, entry.videoUrls, new WeakSet(), entry.mediaIds);
          for (const mId of entry.mediaIds) {
            state.graphqlCache.byMediaId.set(mId, entry);
          }
        }
        if (obj.feedback && typeof obj.feedback === 'object') {
          const fb = obj.feedback;
          if (typeof fb.id === 'string' && fb.id) {
            state.graphqlCache.byFeedbackId.set(fb.id, entry);
          }
          if (fb.reaction_count && typeof fb.reaction_count.count === 'number') {
            entry.reactionCount = fb.reaction_count.count;
          }
          if (fb.comment_rendering_instance?.comments && typeof fb.comment_rendering_instance.comments.total_count === 'number') {
            entry.commentCount = fb.comment_rendering_instance.comments.total_count;
          }
          if (fb.share_count && typeof fb.share_count.count === 'number') {
            entry.shareCount = fb.share_count.count;
          }
          if (Array.isArray(fb.top_reactions?.edges)) {
            for (const edge of fb.top_reactions.edges) {
              const rName = edge?.node?.localized_name || edge?.node?.reaction_type;
              const rCount = edge?.reaction_count;
              if (rName && typeof rCount === 'number') {
                entry.breakdown[rName] = rCount;
              }
            }
          }
          const fbCommentEdges = [
            ...(Array.isArray(fb.comment_rendering_instance?.comments?.edges) ? fb.comment_rendering_instance.comments.edges : []),
            ...(Array.isArray(fb.display_comments?.edges) ? fb.display_comments.edges : []),
            ...(Array.isArray(fb.comments?.edges) ? fb.comments.edges : []),
            ...(Array.isArray(fb.top_level_comments?.edges) ? fb.top_level_comments.edges : []),
          ];
          if (fbCommentEdges.length > 0) {
            const parsedList = [];
            const seenC = new WeakSet();
            for (const cEdge of fbCommentEdges) {
              const cNode = cEdge && cEdge.node ? cEdge.node : cEdge;
              const parsedC = extractGraphqlCommentNode(cNode, seenC);
              if (parsedC) parsedList.push(parsedC);
            }
            if (parsedList.length > 0) {
              entry.comments = mergeCommentLists(entry.comments || [], parsedList);
            }
          }
        }
      }

      // Standalone GraphQL Comment node ingestion (e.g. from CommentsListComponentsPaginationQuery)
      if (obj.__typename === 'Comment' && !/(?:^|\.)(?:replies|replies_connection)$/i.test(keyHint || '')) {
        const parsedComment = extractGraphqlCommentNode(obj, new WeakSet());
        if (parsedComment) {
          let targetEntry = nextContext;
          if (!targetEntry && parsedComment.commentUrl) {
            const baseUrl = extractBasePostUrlFromCommentUrl(parsedComment.commentUrl);
            const baseMid = extractMediaIdFromUrl(baseUrl);
            targetEntry =
              findStoryCacheByUrl(baseUrl) ||
              (baseMid && state.graphqlCache.byMediaId.get(baseMid)) ||
              (baseUrl && isPostPermalink(baseUrl) ? ensureStoryCacheEntry('', baseUrl) : null);
          }
          if (targetEntry) {
            targetEntry.comments = mergeCommentLists(targetEntry.comments || [], [parsedComment]);
          }
          state.graphqlCache.recentComments = mergeCommentLists(state.graphqlCache.recentComments || [], [parsedComment]);
        }
      }

      // GraphQL reactor edge ingestion (explicit reactor lists / reaction fields only)
      const parsedReactor = extractReactorFromGraphqlEdge(obj, keyHint);
      if (parsedReactor) {
        if (nextContext) {
          pushUniqueReactor(nextContext.reactors, parsedReactor);
        }
        if (isExplicitReactorKeyHint(keyHint) || obj.feedback_reaction_type || obj.reaction_type) {
          pushUniqueReactor(state.graphqlCache.recentReactors, parsedReactor);
        }
      }

      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'string') {
          const s = v.trim();
          if (s.length > 0 && s.length < 500) {
            if (/page created|profile created|account created|creation date|created on|date created|joined\s+[a-z]+\s+\d{4}|born on/i.test(s)) {
              if (!tCache.creationDate) tCache.creationDate = s;
              if (!tCache.historyItems.includes(s)) tCache.historyItems.push(s);
            } else if (/changed (?:its |their )?name|previous name|former name|name change|has had \d+ name/i.test(s)) {
              if (!tCache.nameChanges.includes(s)) tCache.nameChanges.push(s);
              if (!tCache.historyItems.includes(s)) tCache.historyItems.push(s);
            } else if (/people who manage this page|primary country\/region|admin location/i.test(s) || (keyHint && /admin_location|primary_country/i.test(keyHint))) {
              if (!tCache.adminLocations.includes(s)) tCache.adminLocations.push(s);
              if (!tCache.historyItems.includes(s)) tCache.historyItems.push(s);
            } else if (/(?:this page is )?managed by\b|responsible for this page|paid for by\b|confirmed page owner/i.test(s)) {
              if (!tCache.managedBy.includes(s)) tCache.managedBy.push(s);
              if (!tCache.historyItems.includes(s)) tCache.historyItems.push(s);
            }
          }
        } else if (v && typeof v === 'object') {
          const childKeyHint =
            /^(?:edges|nodes|node|items|page_info)$/i.test(k) && keyHint ? keyHint : k;
          walk(v, childKeyHint, depth + 1, nextContext);
        }
      }
    }

    walk(rootObj, '', 0, null);
  }

  function ingestSsrAndGraphqlText(rawText) {
    if (!rawText || typeof rawText !== 'string') return;
    const cleaned = rawText.replace(/^for\s*\(;;\);\s*/, '');
    const lines = cleaned.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) continue;
      try {
        const parsed = JSON.parse(trimmed);
        ingestJsonObjectIntoCache(parsed);
      } catch (_) {
        // Ignore partial/non-JSON lines
      }
    }
  }

  function ingestInitialSsrScripts() {
    if (typeof document === 'undefined') return;
    const scripts = document.querySelectorAll('script[type="application/json"]');
    for (const sc of scripts) {
      const txt = sc.textContent || '';
      if (txt.length > 20) {
        ingestSsrAndGraphqlText(txt);
      }
    }
  }

  function installPassiveNetworkTap() {
    if (TEST_MODE || !root || root.__fbExporterTapInstalled) return;
    root.__fbExporterTapInstalled = true;

    const isTrackedNetworkUrl = (u) => Boolean(u && (u.includes('/api/graphql') || u.includes('profile_transparency')));

    try {
      if (typeof root.fetch === 'function') {
        const origFetch = root.fetch;
        root.fetch = async function (...args) {
          const reqUrl = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
          const tracked = isTrackedNetworkUrl(reqUrl);
          if (tracked) state.activeGraphqlRequests++;
          try {
            const response = await origFetch.apply(this, args);
            if (tracked) {
              try {
                if (response && typeof response.clone === 'function') {
                  response
                    .clone()
                    .text()
                    .then(ingestSsrAndGraphqlText)
                    .catch(() => { })
                    .finally(() => {
                      state.activeGraphqlRequests = Math.max(0, state.activeGraphqlRequests - 1);
                    });
                } else {
                  state.activeGraphqlRequests = Math.max(0, state.activeGraphqlRequests - 1);
                }
              } catch (_) {
                state.activeGraphqlRequests = Math.max(0, state.activeGraphqlRequests - 1);
              }
            }
            return response;
          } catch (err) {
            if (tracked) {
              state.activeGraphqlRequests = Math.max(0, state.activeGraphqlRequests - 1);
            }
            throw err;
          }
        };
      }
    } catch (_) {
      // Ignore if fetch is non-writable
    }

    try {
      if (typeof root.XMLHttpRequest === 'function' && root.XMLHttpRequest.prototype) {
        const origOpen = root.XMLHttpRequest.prototype.open;
        const origSend = root.XMLHttpRequest.prototype.send;
        root.XMLHttpRequest.prototype.open = function (method, url, ...rest) {
          this.__fbExporterUrl = typeof url === 'string' ? url : '';
          return origOpen.call(this, method, url, ...rest);
        };
        root.XMLHttpRequest.prototype.send = function (...args) {
          try {
            const u = this.__fbExporterUrl || '';
            if (isTrackedNetworkUrl(u)) {
              state.activeGraphqlRequests++;
              let decremented = false;
              const finishReq = () => {
                if (!decremented) {
                  decremented = true;
                  state.activeGraphqlRequests = Math.max(0, state.activeGraphqlRequests - 1);
                }
              };
              this.addEventListener('load', () => {
                try {
                  if (typeof this.responseText === 'string') {
                    ingestSsrAndGraphqlText(this.responseText);
                  }
                } catch (_) {
                  // Ignore
                } finally {
                  finishReq();
                }
              });
              this.addEventListener('loadend', finishReq);
            }
          } catch (_) {
            // Ignore
          }
          return origSend.apply(this, args);
        };
      }
    } catch (_) {
      // Ignore if XHR prototype is sealed
    }
  }

  // ===========================================================================
  // SAFETY GUARDS FOR DOM INTERACTION (STRICTLY READ-ONLY)
  // ===========================================================================
  function isActionButtonToAvoid(el) {
    if (!el) return true;
    if (el.closest('[contenteditable="true"]')) return true;

    const text = getCleanVisibleText(el, { fast: true }).trim();
    const aria = (el.getAttribute('aria-label') || '').trim();

    if (text && CONFIG.labels.avoidActionText.test(text)) return true;
    if (aria && CONFIG.labels.avoidActionText.test(aria)) return true;
    return false;
  }

  function getNavigatingAnchor(el) {
    if (!el || typeof el.closest !== 'function') return null;
    const anchor = el.tagName === 'A' ? el : el.closest('a[href]');
    if (!anchor) return null;
    const href = (anchor.getAttribute('href') || '').trim();
    if (!href || href === '#' || href.startsWith('#')) return null;
    return anchor;
  }

  function getClickContainerPost(el) {
    if (!el || typeof el.closest !== 'function') return null;
    return el.closest('[role="article"], [data-pagelet^="FeedUnit"], [aria-posinset]');
  }

  function isReelFeedPost(postEl) {
    if (!postEl || typeof postEl.querySelectorAll !== 'function') return false;
    try {
      if (postEl.matches && postEl.matches(
        '[data-video-channel-id], [data-video-id], [data-pagelet*="reel" i], [data-pagelet*="video" i], [data-testid*="reel" i], [data-testid*="video" i]'
      )) {
        return true;
      }
      // Any video-bearing feed unit is treated as non-interactive. Clicking
      // comment/reaction controls on video/reel cards can trigger a full-page
      // navigation to /reel/... even when the control itself is not a link.
      if (postEl.querySelector('video, [data-video-channel-id], [data-video-id], [data-video-url]')) return true;

      const reelLinks = Array.from(postEl.querySelectorAll(
        'a[href*="/reel/"], a[href*="/videos/"], a[href*="/watch"], a[href*="video_id="], [role="link"][href*="/reel/"]'
      ));
      for (const a of reelLinks) {
        // Include links inside shared/nested articles too: a shared Reel card can
        // otherwise be mistaken for a normal post and clicked.
        if (isInsideCommentRegion(a, postEl)) continue;
        return true;
      }

      const reelUnits = Array.from(postEl.querySelectorAll(
        '[data-pagelet*="reel" i], [data-pagelet*="video" i], [data-video-channel-id], [data-video-id], [data-testid*="reel" i], [data-testid*="video" i], [aria-label*="reel" i], [aria-label*="video" i]'
      ));
      for (const unit of reelUnits) {
        if (unit === postEl) continue;
        if (isInsideCommentRegion(unit, postEl)) continue;
        if (unit.closest('[role="dialog"]') && unit.closest('[role="dialog"]') !== postEl) continue;
        return true;
      }
      const ownLabel = (postEl.getAttribute && postEl.getAttribute('aria-label')) || '';
      if (/\b(?:reels?|videos?|watch)\b/i.test(ownLabel)) return true;
    } catch (_) {
      // Be conservative: unreadable/malformed media cards are not clicked.
      return true;
    }
    return false;
  }

  function isInsideReelOrVideoContext(el) {
    if (!el || typeof el.closest !== 'function') return false;
    try {
      // Buttons inside an opened reaction/comment dialog are dialog controls,
      // not feed media cards.
      if (el.closest('[role="dialog"]')) return false;
      if (el.closest('video, [data-video-channel-id], [data-video-id], [data-video-url], [data-pagelet*="reel" i], [data-pagelet*="video" i], [data-testid*="reel" i], [data-testid*="video" i]')) {
        return true;
      }
      const post = getClickContainerPost(el);
      if (post && isReelFeedPost(post)) return true;
      const riskyLabel = el.closest && el.closest('[aria-label*="reel" i], [aria-label*="video" i], [aria-label*="watch" i]');
      if (riskyLabel && riskyLabel !== el) return true;
    } catch (_) {
      return true;
    }
    return false;
  }

  function isNavigationRiskClickTarget(el) {
    if (!el) return true;
    if (getNavigatingAnchor(el)) return true;
    try {
      if (el.getAttribute && el.getAttribute('role') === 'link') return true;
      const roleLinkAncestor = el.closest && el.closest('[role="link"]');
      if (roleLinkAncestor && roleLinkAncestor !== el) return true;
      if (isInsideReelOrVideoContext(el)) return true;

      // Never click a broad container that wraps a link, video, or reel card.
      if (typeof el.querySelector === 'function') {
        const nestedNavigationRisk = el.querySelector(
          'a[href]:not([href="#"]):not([href^="#"]):not([download]), [role="link"], video, [data-video-channel-id], [data-video-id]'
        );
        if (nestedNavigationRisk) return true;
      }

      const ownAria = (el.getAttribute && el.getAttribute('aria-label')) || '';
      if (/\b(?:reel|reels|video|videos|watch|play)\b/i.test(ownAria)) return true;
      const ariaAncestor = el.closest && el.closest('[aria-label*="reel" i], [aria-label*="video" i], [aria-label*="watch" i]');
      if (ariaAncestor) return true;
    } catch (_) {
      return true;
    }
    return false;
  }

  function isSafeNavigationlessButton(el) {
    if (!el) return false;
    if (isActionButtonToAvoid(el)) return false;
    if (getNavigatingAnchor(el)) return false;
    if (isNavigationRiskClickTarget(el)) return false;
    return true;
  }

  function dispatchCometPointerEvents(el) {
    if (!el || !el.isConnected) return;
    const events = [
      ['pointerdown', 'PointerEvent'],
      ['mousedown', 'MouseEvent'],
      ['pointerup', 'PointerEvent'],
      ['mouseup', 'MouseEvent'],
    ];
    for (const [name, kind] of events) {
      try {
        if (kind === 'PointerEvent' && typeof PointerEvent === 'function') {
          el.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true }));
        } else if (typeof MouseEvent === 'function') {
          el.dispatchEvent(new MouseEvent(name, { bubbles: true, cancelable: true }));
        }
      } catch (_) {
        // Ignore in minimal environments
      }
    }
  }

  async function safeClick(el, options = {}) {
    if (!el || !el.isConnected) return false;
    if (!options.allowActionButton && isActionButtonToAvoid(el)) {
      return false;
    }
    if (!options.allowNavigation && getNavigatingAnchor(el)) {
      return false;
    }
    if (!options.allowNavigation && isNavigationRiskClickTarget(el)) {
      return false;
    }

    try {
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
        await cancellableSleep(80);
      }
      if (!el.isConnected) return false;
      // Re-check after the async scroll: Facebook React may have re-rendered the
      // target into a reel/video card while we awaited.
      if (!options.allowNavigation && isNavigationRiskClickTarget(el)) {
        return false;
      }
      const beforeUrl = typeof location !== 'undefined' ? location.href : '';
      state.internalClickDepth = (state.internalClickDepth || 0) + 1;
      try {
        if (options.usePointerSequence) {
          dispatchCometPointerEvents(el);
        }
        if (typeof el.click === 'function') {
          el.click();
        } else {
          return false;
        }
      } finally {
        state.internalClickDepth = Math.max(0, (state.internalClickDepth || 1) - 1);
      }
      if (typeof location !== 'undefined' && beforeUrl && location.href !== beforeUrl) {
        state.diagnostics.navigationDriftsPrevented++;
        enforceLockedUrl();
        await restoreUrlIfChanged(beforeUrl);
        return false;
      }
      return true;
    } catch (_) {
      // Ignore synthetic click failure
    }
    return false;
  }

  function dispatchHoverEvents(el) {
    if (!el || !el.isConnected) return;
    const eventNames = ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'focusin', 'focus'];
    for (const name of eventNames) {
      try {
        if (typeof PointerEvent === 'function' && name.startsWith('pointer')) {
          el.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: false }));
        } else if (typeof MouseEvent === 'function' && (name === 'mouseover' || name === 'mouseenter')) {
          el.dispatchEvent(new MouseEvent(name, { bubbles: true, cancelable: false }));
        } else if (typeof Event === 'function') {
          el.dispatchEvent(new Event(name, { bubbles: true, cancelable: false }));
        }
      } catch (_) {
        // Ignore in limited test environments
      }
    }
  }

  // ===========================================================================
  // NETWORK / SPINNER / MODAL / SCROLL HELPERS
  // ===========================================================================
  function isRealLoadingProgressbar(sp) {
    if (!isElementVisible(sp)) return false;
    if (sp.hasAttribute('aria-valuemax') || sp.hasAttribute('aria-valuenow')) return false;
    if (sp.closest('[data-video-id], [role="slider"]') || (sp.parentElement && sp.parentElement.querySelector('video'))) {
      return false;
    }
    const valText = (sp.getAttribute('aria-valuetext') || sp.getAttribute('aria-label') || '').trim();
    if (valText && !/loading/i.test(valText)) return false;
    return true;
  }

  function isSpinnerVisible(scope) {
    const rootNode = scope || getMainRoot();
    if (!rootNode) return false;
    const scopeRole = rootNode.getAttribute ? rootNode.getAttribute('role') || '' : '';
    const isNarrowScope = scopeRole === 'article' || scopeRole === 'dialog';
    const noiseSelector = isNarrowScope
      ? '[role="complementary"], [role="navigation"], [role="banner"]'
      : '[role="article"], [aria-posinset], [role="complementary"], [role="navigation"], [role="banner"]';

    const progressbars = rootNode.querySelectorAll('[role="progressbar"]');
    for (const sp of progressbars) {
      if (sp.closest(noiseSelector)) continue;
      if (isRealLoadingProgressbar(sp)) return true;
    }

    const busyNodes = rootNode.querySelectorAll('[aria-busy="true"]');
    for (const node of busyNodes) {
      if (node.closest(noiseSelector)) continue;
      if (isElementVisible(node) && !node.querySelector('video')) return true;
    }

    // Narrow the loading-label scan so we do not walk every aria-labelled node on
    // the page every poll (Facebook has thousands of them).
    const labeled = rootNode.querySelectorAll('[aria-label*="loading" i], [aria-label*="Loading" i]');
    for (const node of labeled) {
      if (node.closest(noiseSelector)) continue;
      const label = (node.getAttribute('aria-label') || '').trim();
      if (CONFIG.labels.loadingAria.test(label) && isElementVisible(node)) {
        return true;
      }
    }

    // Feed bottom shimmer skeletons (only outside posts/sidebars/navigation)
    const skeletons = rootNode.querySelectorAll('[data-visualcompletion="loading-state"]');
    for (const sk of skeletons) {
      if (sk.closest('[role="article"], [aria-posinset], [role="complementary"], [role="navigation"], [role="banner"]')) {
        continue;
      }
      if (isElementVisible(sk)) return true;
    }

    return false;
  }

  async function waitForNetworkSettled(scope, maxWaitMs) {
    const requested = maxWaitMs ?? scaledMs(CONFIG.networkIdleTimeoutMs);
    const timeout = fastTimeoutMs(requested, 600);
    const deadline = Date.now() + timeout;
    const pollMs = getFastDelayFactor() < 1 ? 60 : 180;
    const startedAt = Date.now();
    // Background GraphQL traffic (chat/notifications) can stay active forever, so
    // only wait a bounded grace period for requests when no spinner is visible.
    // If a spinner appears (e.g. modal content loading), wait for it to finish.
    const requestOnlyGraceMs = TEST_MODE ? 250 : getFastDelayFactor() < 1 ? 400 : 1500;
    let sawSpinner = false;
    let quietSince = 0;

    while (Date.now() <= deadline) {
      if (state.stopped) return false;
      await waitWhilePaused();
      if (state.stopped) return false;

      const spinnerVisible = isSpinnerVisible(scope);
      const requestsActive = state.activeGraphqlRequests > 0;
      if (spinnerVisible) {
        sawSpinner = true;
        quietSince = 0;
      } else if (!requestsActive) {
        if (!quietSince) quietSince = Date.now();
        // Give React a brief beat to ingest the final response, then release.
        if (Date.now() - quietSince >= (TEST_MODE ? 0 : 120)) return true;
      } else {
        quietSince = 0;
        // Requests are active without a spinner. Wait briefly in case the spinner
        // is about to mount or the dialog response is still arriving, but never
        // block the whole timeout on unrelated background traffic.
        if (!sawSpinner && Date.now() - startedAt >= requestOnlyGraceMs) return true;
      }
      await sleepRaw(pollMs);
    }
    return !isSpinnerVisible(scope);
  }

  function getOpenDialogs() {
    return Array.from(
      document.querySelectorAll('div[role="dialog"], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')
    ).filter((el) => isElementVisible(el) && !el.closest('[data-pagelet*="ProfileHoverCard"]'));
  }

  function findNewlyOpenedDialog(previousDialogs) {
    const prevSet = new Set(previousDialogs || []);
    const current = getOpenDialogs();
    for (let i = current.length - 1; i >= 0; i--) {
      if (!prevSet.has(current[i])) {
        return current[i];
      }
    }
    return null;
  }

  async function closeDialogSafely(dialogEl) {
    if (!dialogEl || !dialogEl.isConnected) return true;
    const isClosed = () => !dialogEl.isConnected || !isElementVisible(dialogEl);

    const buttons = Array.from(
      dialogEl.querySelectorAll('[role="button"], button, [aria-label], [tabindex="0"]')
    ).filter(isElementVisible);

    const closeBtn =
      buttons.find((btn) => CONFIG.labels.closeButton.test((btn.getAttribute('aria-label') || '').trim())) ||
      buttons.find((btn) => /^(?:close|done|cancel|ok|×|x)$/i.test(getCleanVisibleText(btn).trim()));

    if (closeBtn) {
      await safeClick(closeBtn, { allowActionButton: true, usePointerSequence: true });
      if (await waitForCondition(isClosed, { timeoutMs: 3000, intervalMs: 120 })) return true;
      await safeClick(closeBtn, { allowActionButton: true });
      if (await waitForCondition(isClosed, { timeoutMs: 1500, intervalMs: 120 })) return true;
    }

    try {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    } catch (_) {
      // Ignore
    }

    await waitForCondition(isClosed, {
      timeoutMs: 2500,
      intervalMs: 120,
    });
    return isClosed();
  }

  async function closeAllOpenDialogs() {
    for (let pass = 0; pass < 3; pass++) {
      const dialogs = getOpenDialogs();
      if (dialogs.length === 0) return true;
      for (const dlg of dialogs) {
        if (dlg.isConnected) await closeDialogSafely(dlg);
      }
      await cancellableSleep(scaledMs(200));
    }
    return getOpenDialogs().length === 0;
  }

  function findScrollableContainer(rootEl, minOverflow = 5) {
    if (!rootEl) return null;
    const candidates = [rootEl, ...rootEl.querySelectorAll('div, ul')];
    let bestExplicit = null;
    let bestExplicitOverflow = 0;
    let bestFallback = null;
    let bestFallbackOverflow = 0;

    for (const el of candidates) {
      // Cheap rejection first: most elements are not scrollable at all.
      const diff = (el.scrollHeight || 0) - (el.clientHeight || 0);
      if (diff <= minOverflow) continue;
      if (el.closest && el.closest('[role="tablist"], [role="tab"]')) continue;

      const overflowY = getComputedStyleSafe(el).overflowY || '';
      if (overflowY === 'hidden' || overflowY === 'clip') continue;
      if (!isElementVisible(el)) continue;

      if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
        if (diff > bestExplicitOverflow) {
          bestExplicitOverflow = diff;
          bestExplicit = el;
        }
      } else if (diff > 80 || TEST_MODE) {
        if (diff > bestFallbackOverflow) {
          bestFallbackOverflow = diff;
          bestFallback = el;
        }
      }
    }
    return bestExplicit || bestFallback;
  }

  function getFeedScrollAdapter() {
    const docEl = document.scrollingElement || document.documentElement;
    const winOverflow = docEl ? (docEl.scrollHeight || 0) - (window.innerHeight || 0) : 0;

    const mainRoot = getMainRoot();
    if (winOverflow <= 40 && mainRoot) {
      let cur = mainRoot;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const diff = (cur.scrollHeight || 0) - (cur.clientHeight || 0);
        const ov = getComputedStyleSafe(cur).overflowY || '';
        if (diff > 60 && (ov === 'auto' || ov === 'scroll' || ov === 'overlay')) {
          return {
            getTop: () => cur.scrollTop || 0,
            getHeight: () => cur.scrollHeight || 0,
            getViewport: () => cur.clientHeight || window.innerHeight || 800,
            scrollTo: (y) => {
              cur.scrollTop = y;
              try { cur.dispatchEvent(new Event('scroll', { bubbles: true })); } catch (_) { }
            },
            getElement: () => cur,
          };
        }
        cur = cur.parentElement;
      }
    }

    return {
      getTop: () => (typeof window !== 'undefined' ? window.scrollY || 0 : 0),
      getHeight: () => (docEl ? docEl.scrollHeight || 0 : 0),
      getViewport: () => (typeof window !== 'undefined' ? window.innerHeight || 800 : 800),
      scrollTo: (y) => {
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          window.scrollTo(0, y);
          try { window.dispatchEvent(new Event('scroll')); } catch (_) { }
        }
      },
      getElement: () => docEl,
    };
  }

  // ===========================================================================
  // TOP-LEVEL POST & COMMENT DISCRIMINATION
  // ===========================================================================
  function getMainRoot() {
    return document.querySelector('div[role="main"], [role="main"]') || document.body;
  }

  function isInsideExcludedRegion(el, mainRoot) {
    if (!el) return true;
    const excluded = el.closest('[role="dialog"], [role="complementary"], [role="navigation"], [role="banner"]');
    if (excluded && excluded !== mainRoot) return true;
    return false;
  }

  function isCommentLikeArticle(articleEl, rootPostEl) {
    if (!articleEl || articleEl === rootPostEl) return false;
    const aria = (articleEl.getAttribute('aria-label') || '').trim();
    if (/^(?:comment|reply)\b/i.test(aria)) return true;

    // Controls/links inside a nested comment container (even one that uses only
    // aria-label and not role="article") belong to that comment, not to this article.
    const insideNestedCommentContainer = (node) => {
      const c = node.closest &&
        node.closest('[aria-label^="Comment by"], [aria-label^="Reply by"], [aria-label^="comment by"], [aria-label^="reply by"]');
      return Boolean(c && c !== articleEl && articleEl.contains(c));
    };

    const ownButtons = Array.from(articleEl.querySelectorAll('[role="button"], button')).filter(
      (b) => b.closest('[role="article"]') === articleEl && !insideNestedCommentContainer(b)
    );
    const hasReplyBtn = ownButtons.some((b) => /^reply$/i.test(getCleanVisibleText(b, { fast: true }).trim()));
    const hasShareBtn = ownButtons.some((b) => {
      const txt = getCleanVisibleText(b, { fast: true }).trim();
      const bAria = (b.getAttribute('aria-label') || '').trim();
      return /^share$/i.test(txt) || /send this to friends/i.test(bAria);
    });
    if (hasReplyBtn && !hasShareBtn) return true;

    if (!articleEl.hasAttribute('aria-posinset') && !hasShareBtn) {
      const ownLinks = Array.from(articleEl.querySelectorAll('a[href]'))
        .filter((a) => a.closest('[role="article"]') === articleEl && !insideNestedCommentContainer(a))
        .slice(0, 4);
      if (ownLinks.some((a) => /[?&](?:comment_id|reply_comment_id)=/i.test(a.getAttribute('href') || ''))) {
        return true;
      }
    }

    return false;
  }

  function getMainPostArticle(postEl) {
    if (!postEl) return postEl;
    if (postEl.getAttribute && postEl.getAttribute('role') === 'article') return postEl;
    const innerMain = Array.from(postEl.querySelectorAll('[role="article"]')).find((art) => {
      const parentArt = art.parentElement ? art.parentElement.closest('[role="article"]') : null;
      if (parentArt && postEl.contains(parentArt)) return false;
      return !isCommentLikeArticle(art, postEl);
    });
    return innerMain || postEl;
  }

  function findVisibleFeedPosts(mainRoot) {
    const rootNode = mainRoot || getMainRoot();
    if (!rootNode) return [];

    const candidates = [];
    const seen = new Set();

    function addCandidate(el) {
      if (!el || seen.has(el)) return;
      if (isInsideExcludedRegion(el, rootNode)) return;
      for (const existing of candidates) {
        if (existing.contains(el) || el.contains(existing)) return;
      }
      seen.add(el);
      candidates.push(el);
    }

    // Priority 1: Canonical feed item slots ([aria-posinset])
    const posinsets = rootNode.querySelectorAll('[aria-posinset]');
    for (const pos of posinsets) {
      if (pos.parentElement && pos.parentElement.closest('[role="article"]')) continue;
      if (pos.getAttribute('aria-hidden') === 'true') continue;
      addCandidate(pos);
    }

    // Priority 2: FeedUnit / TimelineFeedUnit wrappers
    const feedUnits = rootNode.querySelectorAll('[data-pagelet^="FeedUnit"], [data-pagelet*="TimelineFeedUnit"]');
    for (const u of feedUnits) {
      if (u.getAttribute('aria-hidden') === 'true') continue;
      addCandidate(u);
    }

    // Priority 3: Top-level role="article" (explicitly rejecting comment/reply articles!)
    const articles = rootNode.querySelectorAll('[role="article"]');
    for (const art of articles) {
      if (art.parentElement && art.parentElement.closest('[role="article"]')) continue;
      if (art.getAttribute('aria-hidden') === 'true') continue;
      if (isCommentLikeArticle(art, null)) continue;
      addCandidate(art);
    }

    // Priority 4: Structural fallback for cards without aria-posinset or role="article".
    // Scan even when some candidates already exist so newly lazy-loaded cards with
    // different markup are still discovered.
    {
      const msgNodes = rootNode.querySelectorAll('[data-ad-comet-preview="message"], [data-ad-preview="message"]');
      for (const msg of msgNodes) {
        if (msg.closest('[role="article"]')) continue;
        if (candidates.some((c) => c === msg || c.contains(msg))) continue;
        let card = msg.parentElement;
        while (card && card.parentElement && card.parentElement !== rootNode) {
          const parentChildren = card.parentElement.children;
          if (parentChildren && parentChildren.length >= 1 && card.querySelector('h2, h3, h4, strong')) {
            const hasToolbar = Array.from(card.querySelectorAll('[role="button"]')).some((b) =>
              /^(?:like|comment|share)$/i.test(getCleanVisibleText(b, { fast: true }).trim())
            );
            if (hasToolbar) {
              addCandidate(card);
              break;
            }
          }
          card = card.parentElement;
        }
      }
    }

    const valid = candidates.filter((el) => {
      if (!isElementVisible(el)) return false;
      // Fast text extraction: this runs on every feed scan while scrolling, so
      // avoiding per-descendant layout measurements matters a lot.
      const text = getCleanVisibleText(el, { fast: true });
      const hasMedia = Boolean(el.querySelector('img, video'));
      if (!text && !hasMedia) return false;

      if (
        !el.querySelector('[href*="/posts/"], [href*="story_fbid"], [href*="/photo"], [href*="/videos/"]') &&
        /what's on your mind|create post/i.test(text) &&
        el.querySelector('[contenteditable="true"]') &&
        text.length < 250
      ) {
        return false;
      }
      return true;
    });

    valid.sort((a, b) => {
      if (a === b) return 0;
      const pos = a.compareDocumentPosition(b);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    return valid;
  }

  // ===========================================================================
  // PAGE INFO, TRANSPARENCY, CREATION DATE, NAME HISTORY & MEDIA TABS SWEEP
  // ===========================================================================
  function isSinglePostViewUrl(rawUrl) {
    const u = rawUrl || (typeof location !== 'undefined' ? location.href : '');
    if (!u) return false;
    return (
      /\/permalink\.php\b/i.test(u) ||
      /\/photo(?:\.php|\b)/i.test(u) ||
      /\/posts\//i.test(u) ||
      /\/videos\//i.test(u) ||
      /\/reel\//i.test(u) ||
      /\/watch\b/i.test(u)
    );
  }

  function isOffFeedUrl(rawUrl) {
    if (!rawUrl) return false;
    if (isSinglePostViewUrl(rawUrl)) return true;
    try {
      const u = new URL(rawUrl);
      const sk = u.searchParams.get('sk') || '';
      if (/^(?:photos|albums|videos|reels|about|mentions|reviews|followers|following|friends|directory)$/i.test(sk)) return true;
      if (/\/(?:photos|albums|videos|reels|about|mentions|reviews|directory)(?:\/|$)/i.test(u.pathname || '')) return true;
    } catch (_) {
      // Ignore invalid URL
    }
    return false;
  }

  function isUrlChangeBlocked(rawUrl) {
    if (!state.urlLock || rawUrl == null) return false;
    const raw = String(rawUrl).trim();
    if (!raw || raw === '#' || raw.startsWith('#')) return false;
    try {
      const target = new URL(raw, location.href);
      const locked = new URL(state.urlLock, location.href);
      if (target.origin !== locked.origin) return true;
      if (target.pathname !== locked.pathname) return true;
      if (target.search !== locked.search) return true;
      return false;
    } catch (_) {
      return false;
    }
  }

  function enforceLockedUrl() {
    if (typeof location === 'undefined' || !state.urlLock) return false;
    if (location.href === state.urlLock) return false;
    try {
      const replace = state.origReplaceState || (typeof history !== 'undefined' ? history.replaceState : null);
      if (replace) replace.call(history, history.state, '', state.urlLock);
    } catch (_) {
      // Ignore history API failures
    }
    return location.href === state.urlLock;
  }

  function blockGuardedNavigationEvent(ev, target) {
    try {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      ev.stopPropagation();
    } catch (_) { }
    state.diagnostics.navigationDriftsPrevented++;
    enforceLockedUrl();
  }

  function guardedClickCapture(ev) {
    if (!state.running || !state.urlLock || !ev || !ev.target) return;
    let target = ev.target;
    if (target.nodeType !== 1) target = target.parentElement;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('#fb-page-exporter-hud')) return;

    // Calls made by safeClick() have already been vetted by
    // isNavigationRiskClickTarget() and are the only clicks we allow through.
    if ((state.internalClickDepth || 0) > 0) return;

    if (ev.type === 'submit') {
      blockGuardedNavigationEvent(ev, target);
      return;
    }

    const anchor = target.closest('a[href]');
    if (anchor) {
      if (anchor.hasAttribute('download')) return;
      const href = (anchor.getAttribute('href') || '').trim();
      if (!href || href === '#' || href.startsWith('#') || /^javascript:/i.test(href)) return;
      // Any real anchor click while the exporter runs could unload the script
      // (reel/video/photo/permalink/profile/external). Block all of them.
      blockGuardedNavigationEvent(ev, target);
      return;
    }

    // Elements with role="link" without href are SPA navigation controls on
    // Facebook media/reel cards and profile links; never let them navigate away.
    if (target.closest('[role="link"]')) {
      blockGuardedNavigationEvent(ev, target);
      return;
    }

    // Plain div/span/button controls inside Reel/video cards can also trigger
    // React navigation to /reel/... without being anchors or role=link.
    if (isNavigationRiskClickTarget(target) || isInsideReelOrVideoContext(target)) {
      blockGuardedNavigationEvent(ev, target);
    }
  }

  function guardedBeforeUnload(ev) {
    if (!state.running || !state.urlLock) return undefined;
    if (typeof location === 'undefined' || location.href === state.urlLock) return undefined;
    try {
      ev.preventDefault();
      ev.returnValue = '';
    } catch (_) { }
    return '';
  }

  function installNavigationGuard() {
    if (state.urlGuardInstalled) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    state.urlGuardInstalled = true;

    if (typeof history !== 'undefined' && typeof history.pushState === 'function') {
      const origPush = history.pushState.bind(history);
      const origReplace = history.replaceState.bind(history);
      state.origPushState = origPush;
      state.origReplaceState = origReplace;

      history.pushState = function (stateObj, title, url) {
        // Block before mutating history: Facebook's SPA router treats pushState
        // as the commit point for opening a Reel/video overlay. Calling
        // origPush first and reverting afterwards leaves the Reel UI open even
        // though the URL is restored, so rejected navigations must never reach
        // the real pushState at all.
        if (state.urlLock && url != null && isUrlChangeBlocked(url)) {
          state.diagnostics.navigationDriftsPrevented++;
          return undefined;
        }
        return origPush(stateObj, title, url);
      };

      history.replaceState = function (stateObj, title, url) {
        if (state.urlLock && url != null && isUrlChangeBlocked(url)) {
          state.diagnostics.navigationDriftsPrevented++;
          return origReplace(stateObj, title, state.urlLock);
        }
        return origReplace(stateObj, title, url);
      };
    }

    if (typeof window.open === 'function') {
      const origOpen = window.open;
      window.open = function () {
        if (state.running && state.urlLock) {
          state.diagnostics.navigationDriftsPrevented++;
          return null;
        }
        return origOpen.apply(window, arguments);
      };
    }

    // Register on window too: window capture listeners run before document
    // capture listeners, so even a handler attached at the document level
    // cannot start a Reel navigation before the guard sees the event.
    for (const target of [window, document]) {
      target.addEventListener('click', guardedClickCapture, true);
      target.addEventListener('auxclick', guardedClickCapture, true);
      target.addEventListener('mousedown', guardedClickCapture, true);
      target.addEventListener('pointerdown', guardedClickCapture, true);
      target.addEventListener('submit', guardedClickCapture, true);
    }
    window.addEventListener('beforeunload', guardedBeforeUnload);
  }

  function startUrlLock(url) {
    state.urlLock = url || (typeof location !== 'undefined' ? location.href : '');
    installNavigationGuard();
    if (state.urlWatchInterval) clearInterval(state.urlWatchInterval);
    if (state.urlLock && typeof setInterval === 'function') {
      state.urlWatchInterval = setInterval(() => {
        if (!state.running || !state.urlLock) return;
        if (typeof location !== 'undefined' && location.href !== state.urlLock) {
          enforceLockedUrl();
        }
      }, 200);
    }
  }

  function stopUrlLock() {
    if (state.urlWatchInterval) {
      clearInterval(state.urlWatchInterval);
      state.urlWatchInterval = null;
    }
    if (state.urlLock && typeof location !== 'undefined' && location.href !== state.urlLock) {
      enforceLockedUrl();
    }
    state.urlLock = '';
  }

  async function restoreUrlIfChanged(expectedUrl) {
    if (typeof location === 'undefined' || !expectedUrl) return false;
    if (location.href === expectedUrl) return false;
    state.diagnostics.navigationDriftsPrevented++;
    try {
      const replace = state.origReplaceState || (typeof history !== 'undefined' ? history.replaceState : null);
      if (replace) replace.call(history, history.state, '', expectedUrl);
    } catch (_) {
      // Ignore
    }
    if (location.href === expectedUrl) return true;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        if (typeof history !== 'undefined' && typeof history.back === 'function') history.back();
      } catch (_) { }
      await cancellableSleep(scaledMs(450));
      if (typeof location !== 'undefined' && location.href === expectedUrl) break;
    }
    return true;
  }

  function resolveCanonicalPageUrl(pageInfo) {
    const rawHref = (pageInfo && pageInfo.url) || (typeof location !== 'undefined' ? location.href : '');
    let origin = 'https://www.facebook.com';
    let pathname = '/';
    let searchParams = null;
    try {
      if (rawHref) {
        const parsed = new URL(rawHref);
        origin = parsed.origin;
        pathname = parsed.pathname;
        searchParams = parsed.searchParams;
      }
    } catch (_) {
      // Ignore invalid URL
    }

    const queryId = searchParams ? searchParams.get('id') || '' : '';
    const pageId =
      (pageInfo && pageInfo.pageId) ||
      state.graphqlCache.transparency.pageId ||
      queryId ||
      '';

    if (pathname.includes('profile.php') && (queryId || pageId)) {
      return `${origin}/profile.php?id=${encodeURIComponent(queryId || pageId)}`;
    }

    if (isSinglePostViewUrl(rawHref)) {
      if (pageId) {
        return `${origin}/profile.php?id=${encodeURIComponent(pageId)}`;
      }
      for (const p of state.postsMap.values()) {
        if (p?.author?.url && !isSinglePostViewUrl(p.author.url)) {
          return normalizeFacebookUrl(p.author.url, origin);
        }
      }
    }

    const strippedPath = pathname
      .replace(/\/(posts|about|about_profile_transparency|photos|videos|reels|mentions|reviews|followers|following).*$/i, '')
      .replace(/\/+$/, '');
    if (strippedPath && strippedPath !== '/' && !/\/(?:permalink|photo|watch)\.php$/i.test(strippedPath)) {
      return `${origin}${strippedPath}`;
    }

    if (pageId) {
      return `${origin}/profile.php?id=${encodeURIComponent(pageId)}`;
    }
    return rawHref ? normalizeFacebookUrl(rawHref, origin) : '';
  }

  function cleanPageTitleFallback(rawTitle) {
    return (rawTitle || '')
      .replace(/^\(\d+\+?\)\s*/, '')
      .replace(/\s*[|\-–]\s*Facebook$/i, '')
      .trim();
  }

  function isInvalidPageNameText(txt) {
    if (!txt || typeof txt !== 'string') return true;
    const t = txt.trim();
    if (!t || t.length > 140) return true;
    if (/^(?:facebook|facebook page|notifications|search|watch|marketplace|groups|home|menu|video|gaming|all|about|posts|photos|reels|videos|followers|following|friends|likes|more|details|intro|page|profile)$/i.test(t)) {
      return true;
    }
    if (/^\d[\d.,]*\s*[KMB]?\s*(?:followers?|following|friends?|likes?|mutual friends?|posts?|photos?|videos?)$/i.test(t)) {
      return true;
    }
    return false;
  }

  function extractPageName() {
    const h1s = Array.from(document.querySelectorAll('h1'));
    const sortedH1s = [
      ...h1s.filter((h) => isElementVisible(h) && !h.closest('[role="article"], [aria-posinset], [role="dialog"]')),
      ...h1s.filter((h) => !h.closest('[role="article"], [aria-posinset], [role="dialog"]')),
    ];
    for (const h1 of sortedH1s) {
      const txt = getCleanVisibleText(h1).replace(/\s*Verified account\s*$/i, '').trim();
      if (!isInvalidPageNameText(txt)) {
        return txt;
      }
    }

    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      const content = cleanPageTitleFallback(ogTitle.getAttribute('content') || '');
      if (!isInvalidPageNameText(content)) return content;
    }

    const cleanedTitle = cleanPageTitleFallback(document.title || '');
    if (!isInvalidPageNameText(cleanedTitle)) return cleanedTitle;

    if (state.graphqlCache.transparency.pageName && !isInvalidPageNameText(state.graphqlCache.transparency.pageName)) {
      return state.graphqlCache.transparency.pageName;
    }

    const mainRoot = getMainRoot();
    if (mainRoot && typeof location !== 'undefined') {
      const curId = new URLSearchParams(location.search || '').get('id');
      const pathPart = curId ? `id=${curId}` : location.pathname !== '/' ? location.pathname : '';
      const links = Array.from(mainRoot.querySelectorAll('a[href]'));
      for (const a of links) {
        if (a.closest('[role="article"], [aria-posinset]')) continue;
        const href = a.getAttribute('href') || '';
        if (/[?&]sk=(?:followers|following|friends|photos|reels|videos|about)/i.test(href)) continue;
        const txt = getCleanVisibleText(a).trim();
        if (pathPart && href.includes(pathPart) && !isInvalidPageNameText(txt)) return txt;
      }
    }

    return cleanedTitle && !isInvalidPageNameText(cleanedTitle) ? cleanedTitle : 'Facebook Page';
  }

  function parseTransparencyLines(rawText) {
    const lines = (rawText || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    let creationDate = '';
    const nameChanges = [];
    const adminLocations = [];
    const managedBy = [];
    const adLibraryInfo = [];
    const historyItems = [];
    const DATE_LIKE_RE = /(?:\b(?:19|20)\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2})/i;
    const LABEL_ONLY_CREATION_RE = /^(?:page created|profile created|account created|creation date|created on|date created|joined|born on)$/i;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!creationDate && /(?:page created|profile created|account created|creation date|created on|date created|joined\s+[a-z]+\s+\d{4}|born on)/i.test(line)) {
        creationDate = line;
        if (!DATE_LIKE_RE.test(line)) {
          if (lines[i + 1] && DATE_LIKE_RE.test(lines[i + 1])) {
            creationDate = `${line} — ${lines[i + 1]}`;
          } else if (LABEL_ONLY_CREATION_RE.test(line) && lines[i - 1] && DATE_LIKE_RE.test(lines[i - 1])) {
            creationDate = `${line} — ${lines[i - 1]}`;
          }
        }
      }
      if (/(?:changed (?:its |their )?name|name change|previous name|former name|has had \d+ name)/i.test(line)) {
        nameChanges.push(line);
      }
      if (/(?:people who manage this page|primary country\/region|admin location)/i.test(line)) {
        adminLocations.push(line);
        for (let j = i + 1; j <= Math.min(lines.length - 1, i + 6); j++) {
          const cand = lines[j];
          if (/^(?:ads from this page|history|page is not currently|not currently running ads|confirmed page owner|name changes|close|see all|go to ad library)$/i.test(cand)) {
            break;
          }
          if (/^(?:country\/region|number of accounts|primary country\/region.*includes:?|people who manage this page.*)$/i.test(cand)) {
            continue;
          }
          if (/\(\d+\)/.test(cand) && cand.length < 80) {
            adminLocations.push(cand);
            historyItems.push(`${line}: ${cand}`);
          } else if (
            lines[j + 1] &&
            /^\d{1,5}$/.test(lines[j + 1]) &&
            /^[A-Za-z][A-Za-z\s,.'-]{1,60}$/.test(cand)
          ) {
            const paired = `${cand} (${lines[j + 1]})`;
            adminLocations.push(paired);
            historyItems.push(`${line}: ${paired}`);
            j++;
          } else if (j === i + 1 && /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b/.test(cand) && cand.length < 80) {
            adminLocations.push(cand);
            historyItems.push(`${line}: ${cand}`);
          }
        }
      }
      if (/(?:this page is managed by|managed by\b|responsible for this page|paid for by\b|confirmed page owner)/i.test(line)) {
        managedBy.push(line);
        if (lines[i + 1] && lines[i + 1].length < 100 && !/^(?:see all|close|history)$/i.test(lines[i + 1])) {
          managedBy.push(lines[i + 1]);
        }
      }
      if (/(?:currently running ads|not currently running ads|ad library|ads about social issues)/i.test(line)) {
        adLibraryInfo.push(line);
      }
      if (/(?:created|changed|merged|admin|manage|ads|page id|profile id|transparency|history|joined|born)/i.test(line)) {
        historyItems.push(line);
      }
    }

    return {
      creationDate,
      nameChanges: Array.from(new Set(nameChanges)),
      adminLocations: Array.from(new Set(adminLocations)),
      managedBy: Array.from(new Set(managedBy)),
      adLibraryInfo: Array.from(new Set(adLibraryInfo)),
      historyItems: Array.from(new Set(historyItems)),
      rawText: lines.join('\n'),
    };
  }

  function extractSsrJsonTransparency(html) {
    const found = {
      creationDate: '',
      nameChanges: [],
      adminLocations: [],
      managedBy: [],
      adLibraryInfo: [],
      historyItems: [],
      aboutSnippets: [],
      pageId: '',
    };
    if (!html || typeof html !== 'string') return found;

    const regex = /<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    const seenStrings = new Set();

    function scanObject(val, keyHint, depth) {
      if (val == null || depth > 18) return;
      if (typeof val === 'string') {
        const s = val.trim();
        if (!s || s.length > 500 || seenStrings.has(s)) return;
        if (/page created|profile created|account created|creation date|created\s*[-–:]|joined\s+[a-z]+\s+\d{4}|born on/i.test(s)) {
          seenStrings.add(s);
          if (!found.creationDate) found.creationDate = s;
          found.historyItems.push(s);
        } else if (/changed (?:its |their )?name|previous name|former name|name change|has had \d+ name/i.test(s)) {
          seenStrings.add(s);
          found.nameChanges.push(s);
          found.historyItems.push(s);
        } else if (/people who manage this page|primary country\/region|admin location/i.test(s) || (keyHint && /admin_location|primary_country/i.test(keyHint))) {
          seenStrings.add(s);
          found.adminLocations.push(s);
          found.historyItems.push(s);
        } else if (/(?:this page is )?managed by\b|responsible for this page|paid for by\b/i.test(s)) {
          seenStrings.add(s);
          found.managedBy.push(s);
          found.historyItems.push(s);
        } else if (keyHint && /creation|former_name|previous_name|name_history|transparency/i.test(keyHint)) {
          seenStrings.add(s);
          found.historyItems.push(`${keyHint}: ${s}`);
        }
        return;
      }
      if (typeof val === 'number') {
        if (keyHint && /creation_time|created_time/i.test(keyHint) && val > 1000000000 && val < 2500000000) {
          const iso = new Date(val * 1000).toISOString();
          if (!found.creationDate) found.creationDate = iso;
          found.historyItems.push(`creation_time: ${iso}`);
        }
        return;
      }
      if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i++) {
          scanObject(val[i], keyHint, depth + 1);
        }
        return;
      }
      if (typeof val === 'object') {
        if (typeof val.page_id === 'string' && !found.pageId) found.pageId = val.page_id;
        const isStoryObj = Boolean(val.post_id || val.wwwURL || val.permalink_url || val.message || val.comment_id);
        for (const [k, v] of Object.entries(val)) {
          if (isStoryObj && (k === 'creation_time' || k === 'created_time')) continue;
          scanObject(v, k, depth + 1);
        }
      }
    }

    while ((match = regex.exec(html)) !== null) {
      const jsonStr = match[1];
      if (!jsonStr || jsonStr.length < 10) continue;
      try {
        const parsed = JSON.parse(jsonStr);
        scanObject(parsed, '', 0);
      } catch (_) {
        // Ignore non-JSON script content
      }
    }

    found.nameChanges = Array.from(new Set(found.nameChanges));
    found.adminLocations = Array.from(new Set(found.adminLocations));
    found.managedBy = Array.from(new Set(found.managedBy));
    found.historyItems = Array.from(new Set(found.historyItems));
    return found;
  }

  function normalizeSameEntityAboutHref(rawHref, curOrigin, pageId, basePath) {
    if (!rawHref || !/(?:[?&]sk=(?:about|directory)|\/about|transparency)/i.test(rawHref)) return '';
    const norm = normalizeFacebookUrl(rawHref, curOrigin);
    if (!norm) return '';
    try {
      const u = new URL(norm);
      if (curOrigin && u.origin !== curOrigin) return '';
      const sameProfileId = Boolean(pageId && u.searchParams.get('id') === pageId);
      const isProfilePhp = /\/(?:profile|permalink|photo|watch)\.php$/i.test(u.pathname) || /\/(?:profile|permalink|photo|watch)\.php$/i.test(basePath || '');
      const sameBasePath = Boolean(
        !isProfilePhp &&
        basePath &&
        basePath !== '/' &&
        (u.pathname === basePath || u.pathname.startsWith(`${basePath}/`))
      );
      return sameProfileId || sameBasePath ? norm : '';
    } catch (_) {
      return '';
    }
  }

  function buildPageSubUrls(pageInfo) {
    if (typeof location === 'undefined') return [];
    const results = [];
    const seen = new Set();
    const pushUrl = (u) => {
      if (u && !seen.has(u)) {
        seen.add(u);
        results.push(u);
      }
    };

    try {
      const canonical = resolveCanonicalPageUrl(pageInfo);
      const cur = new URL(canonical || location.href);
      const pageId =
        (pageInfo && pageInfo.pageId) ||
        state.graphqlCache.transparency.pageId ||
        cur.searchParams.get('id') ||
        new URL(location.href).searchParams.get('id') ||
        '';

      const basePath = cur.pathname.replace(/\/(posts|about|about_profile_transparency|photos|videos|reels|mentions|reviews).*$/i, '').replace(/\/+$/, '');
      const isGroupUrl = /\/groups\//i.test(cur.pathname);

      // Prefer real About / Directory / Transparency URLs already linked in the live DOM (avoids guessed 404 routes)
      if (typeof document !== 'undefined') {
        const domLinks = document.querySelectorAll('a[href]');
        for (const a of domLinks) {
          if (a.closest && a.closest('[role="article"], [aria-posinset], [role="dialog"]')) continue;
          const rawHref = a.getAttribute ? a.getAttribute('href') || '' : '';
          const norm = normalizeSameEntityAboutHref(rawHref, cur.origin, pageId, basePath);
          if (norm) pushUrl(norm);
        }
      }

      if (isGroupUrl) {
        if (basePath && /^\/groups\/[^/]+$/i.test(basePath)) {
          pushUrl(`${cur.origin}${basePath}/about`);
        }
        return results;
      }

      // Conservative fallback routes when DOM links are not present yet (e.g. started on a single-post URL).
      // Avoid speculative directory_contact_and_basic_info / personal-profile slugs that 404 on New Pages Experience.
      const corePageSks = ['about_profile_transparency', 'about'];

      if (cur.pathname.includes('profile.php') && (cur.searchParams.get('id') || pageId)) {
        const id = cur.searchParams.get('id') || pageId;
        for (const sk of corePageSks) pushUrl(`${cur.origin}/profile.php?id=${encodeURIComponent(id)}&sk=${sk}`);
        return results;
      }

      if (basePath && basePath !== '/' && !/\/(?:permalink|photo|watch)\.php$/i.test(basePath)) {
        for (const s of corePageSks) {
          pushUrl(`${cur.origin}${basePath}/${s}`);
        }
      }

      if (pageId) {
        for (const sk of corePageSks) pushUrl(`${cur.origin}/profile.php?id=${encodeURIComponent(pageId)}&sk=${sk}`);
      }
      return results;
    } catch (_) {
      return [];
    }
  }

  async function expandAndReadTransparencyDialog(dialog) {
    await waitForNetworkSettled(dialog, scaledMs(8000));
    const chunks = [getCleanVisibleText(dialog)];
    const clicked = new WeakSet();

    for (let pass = 0; pass < 4; pass++) {
      const nextBtn = Array.from(dialog.querySelectorAll('[role="button"], button')).find((b) => {
        if (clicked.has(b) || !isElementVisible(b)) return false;
        const txt = getCleanVisibleText(b).trim();
        return /^(?:history|see all|name changes|see more|go to .*history)$/i.test(txt);
      });
      if (!nextBtn) break;
      clicked.add(nextBtn);
      await safeClick(nextBtn, { allowActionButton: true });
      await cancellableSleep(scaledMs(800));
      await waitForNetworkSettled(dialog, scaledMs(6000));
      const snap = getCleanVisibleText(dialog);
      if (snap && !chunks.includes(snap)) chunks.push(snap);
    }

    return parseTransparencyLines(chunks.join('\n'));
  }

  async function tryOpenOnPageTransparencyModal() {
    const mainRoot = getMainRoot();
    if (!mainRoot) return null;

    const headings = Array.from(mainRoot.querySelectorAll('span, h2, h3, h4, div')).filter((n) => {
      if (n.closest('[role="article"], [aria-posinset]')) return false;
      // Cheap raw check first (no walking/layout); only exact short matches pass.
      const raw = (n.textContent || '').trim();
      if (!raw || raw.length > 80 || !CONFIG.labels.transparencyTitle.test(raw)) return false;
      return CONFIG.labels.transparencyTitle.test(getCleanVisibleText(n, { fast: true }).trim());
    });

    for (const h of headings) {
      let card = h.parentElement;
      for (let up = 0; up < 5 && card && card !== mainRoot; up++) {
        const seeAll = Array.from(card.querySelectorAll('[role="button"], a[role="button"], button')).find((b) =>
          /^(?:see all|history)$/i.test(getCleanVisibleText(b, { fast: true }).trim())
        );
        if (seeAll) {
          const dialogsBefore = getOpenDialogs();
          await safeClick(seeAll, { allowActionButton: true });
          const dialog = await waitForCondition(() => findNewlyOpenedDialog(dialogsBefore), {
            timeoutMs: scaledMs(5000),
            intervalMs: 150,
          });
          if (dialog) {
            try {
              state.diagnostics.transparencySources.push('on-page-modal');
              return await expandAndReadTransparencyDialog(dialog);
            } finally {
              await closeDialogSafely(dialog);
            }
          }
        }
        card = card.parentElement;
      }
    }
    return null;
  }

  function extractPageInfo() {
    const mainRoot = getMainRoot();
    const name = extractPageName();

    const stats = [];
    const introParts = [];
    const headerScope = mainRoot || document.body;

    if (headerScope) {
      const linksAndStats = headerScope.querySelectorAll('a[href*="followers"], a[href*="friends"], a[href*="likes"], a[href*="following"]');
      for (const item of linksAndStats) {
        if (item.closest('[role="article"], [aria-posinset]')) continue;
        const t = getCleanVisibleText(item).trim();
        if (t && !stats.includes(t)) stats.push(t);
      }

      const introSelectors = [
        '[data-pagelet*="ProfileTilesFeed"]',
        '[data-pagelet*="PageIntro"]',
        '[data-pagelet*="ProfileHeader"]',
        '[role="complementary"]',
      ].join(', ');
      const introCandidates = document.querySelectorAll(introSelectors);
      for (const block of introCandidates) {
        if (block.closest('[role="article"], [aria-posinset]')) continue;
        const t = getCleanVisibleText(block).trim();
        if (t && !introParts.includes(t)) introParts.push(t);
      }

      if (introParts.length === 0) {
        const markers = Array.from(headerScope.querySelectorAll('h2, h3, span')).filter((el) => {
          if (el.closest('[role="article"], [aria-posinset]')) return false;
          return /^(?:intro|details|page transparency|profile transparency|about)$/i.test(getCleanVisibleText(el).trim());
        });
        for (const m of markers) {
          const card = m.closest('div[class]')?.parentElement?.parentElement || m.parentElement?.parentElement;
          if (card && !card.querySelector('[aria-posinset]')) {
            const t = getCleanVisibleText(card).trim();
            if (t && t.length < 2500 && !introParts.includes(t)) {
              introParts.push(t);
            }
          }
        }
      }
    }

    let pageId = state.graphqlCache.transparency.pageId || '';
    if (!pageId && typeof location !== 'undefined') {
      try {
        pageId = new URL(location.href).searchParams.get('id') || '';
      } catch (_) {
        // Ignore
      }
    }

    const introText = introParts.join('\n\n').slice(0, 8000);
    const parsedFromIntro = parseTransparencyLines(introText);
    const gT = state.graphqlCache.transparency;
    const rawUrl = typeof location !== 'undefined' ? location.href : '';
    const canonicalPageUrl = resolveCanonicalPageUrl({ pageId, url: rawUrl });

    return {
      name,
      pageId,
      url: canonicalPageUrl || rawUrl,
      startedUrl: rawUrl,
      stats,
      introText,
      activeYears: [],
      transparency: {
        creationDate: parsedFromIntro.creationDate || gT.creationDate || '',
        nameChanges: Array.from(new Set([...parsedFromIntro.nameChanges, ...gT.nameChanges])),
        adminLocations: Array.from(new Set([...(parsedFromIntro.adminLocations || []), ...(gT.adminLocations || [])])),
        managedBy: Array.from(new Set([...(parsedFromIntro.managedBy || []), ...(gT.managedBy || [])])),
        adLibraryInfo: Array.from(new Set([...(parsedFromIntro.adLibraryInfo || []), ...(gT.adLibraryInfo || [])])),
        historyItems: Array.from(new Set([...parsedFromIntro.historyItems, ...gT.historyItems])),
        rawTransparencyText: parsedFromIntro.rawText,
      },
      aboutSections: [],
      allPagePhotos: [],
      allPageAlbums: [],
      allPageVideos: [],
      mentionsOrReviews: [],
    };
  }

  async function enrichPageTransparency(pageInfo, allowTabNavigation) {
    if (!CONFIG.fetchPageTransparency || TEST_MODE) return pageInfo;

    function mergeTransparency(source) {
      if (!source) return;
      if (!pageInfo.transparency) {
        pageInfo.transparency = {
          creationDate: '',
          nameChanges: [],
          adminLocations: [],
          managedBy: [],
          adLibraryInfo: [],
          historyItems: [],
          rawTransparencyText: '',
        };
      }
      if (source.pageId && !pageInfo.pageId) pageInfo.pageId = source.pageId;
      if (source.creationDate && !pageInfo.transparency.creationDate) {
        pageInfo.transparency.creationDate = source.creationDate;
      }
      for (const arrKey of ['nameChanges', 'adminLocations', 'managedBy', 'adLibraryInfo', 'historyItems']) {
        if (source[arrKey] && source[arrKey].length > 0) {
          pageInfo.transparency[arrKey] = Array.from(
            new Set([...(pageInfo.transparency[arrKey] || []), ...source[arrKey]])
          );
        }
      }
      if (source.rawText) {
        const existing = pageInfo.transparency.rawTransparencyText || '';
        if (!existing.includes(source.rawText)) {
          pageInfo.transparency.rawTransparencyText = existing
            ? `${existing}\n---\n${source.rawText}`
            : source.rawText;
        }
      }
    }

    try {
      mergeTransparency(state.graphqlCache.transparency);
      const modalData = await tryOpenOnPageTransparencyModal();
      mergeTransparency(modalData);
    } catch (_) {
      // Ignore non-fatal UI variation
    }

    if (typeof fetch === 'function') {
      if (!state.fetchedSubUrls) state.fetchedSubUrls = new Set();
      const urls = buildPageSubUrls(pageInfo);
      for (const u of urls) {
        if (state.stopped) break;
        if (state.fetchedSubUrls.has(u)) continue;
        state.fetchedSubUrls.add(u);
        try {
          const resp = await fetch(u, { credentials: 'include' });
          if (resp && resp.ok) {
            const html = await resp.text();
            ingestSsrAndGraphqlText(html);
            const ssr = extractSsrJsonTransparency(html);
            if (ssr.creationDate || ssr.nameChanges.length || ssr.adminLocations.length || ssr.historyItems.length) {
              state.diagnostics.transparencySources.push(`ssr:${u.split('sk=')[1] || u.split('/').pop()}`);
            }
            mergeTransparency(ssr);
          }
        } catch (_) {
          // Ignore network errors on optional enrichment
        }
      }
    }

    if (allowTabNavigation && CONFIG.fetchPageTransparencyViaTab && !state.stopped) {
      const aboutStartUrl = typeof location !== 'undefined' ? location.href : '';
      try {
        let aboutTab = findPageNavTab(/^about$/i);
        if (!aboutTab) {
          const moreTab = findPageNavTab(/^more$/i);
          if (moreTab) {
            await safeClick(moreTab, { allowActionButton: true });
            await cancellableSleep(scaledMs(600));
            aboutTab = Array.from(document.querySelectorAll('[role="menuitem"], a[href*="about"], a[href*="directory"]')).find((a) =>
              /^about$/i.test(getCleanVisibleText(a).trim())
            );
          }
        }

        if (aboutTab && !getNavigatingAnchor(aboutTab)) {
          setStatus('Scanning ALL About & Transparency sub-tabs for page history...');
          await safeClick(aboutTab, { allowActionButton: true });
          await cancellableSleep(scaledMs(1500));
          await waitForNetworkSettled(getMainRoot(), scaledMs(10000));

          const visitedUrls = new Set();
          const recordCurrentAboutView = async (tabLabel) => {
            const mainRoot = getMainRoot();
            if (!mainRoot) return;
            const txt = getCleanVisibleText(mainRoot).trim();
            if (txt) {
              pageInfo.aboutSections.push({
                tab: tabLabel,
                url: typeof location !== 'undefined' ? location.href : '',
                text: txt.slice(0, 12000),
              });
              mergeTransparency(parseTransparencyLines(txt));
            }

            const modalTriggers = Array.from(mainRoot.querySelectorAll('[role="button"], button, a[role="link"], a[role="button"]')).filter((b) => {
              if (!isElementVisible(b) || b.closest('[role="article"]')) return false;
              if (!isSafeNavigationlessButton(b)) return false;
              const label = getCleanVisibleText(b).trim();
              return /^(?:see all|history|name changes)$/i.test(label);
            });
            for (const btn of modalTriggers.slice(0, 3)) {
              const dialogsBefore = getOpenDialogs();
              await safeClick(btn, { allowActionButton: true });
              const dialog = await waitForCondition(() => findNewlyOpenedDialog(dialogsBefore), {
                timeoutMs: scaledMs(4500),
                intervalMs: 150,
              });
              if (dialog) {
                try {
                  state.diagnostics.transparencySources.push(`about-modal:${tabLabel}`);
                  mergeTransparency(await expandAndReadTransparencyDialog(dialog));
                } finally {
                  await closeDialogSafely(dialog);
                }
              }
            }
          };

          await recordCurrentAboutView('About Overview');
          state.diagnostics.aboutTabsVisited.push('About Overview');
          if (typeof location !== 'undefined' && location.href) {
            const curAboutNorm = normalizeFacebookUrl(location.href);
            if (curAboutNorm) visitedUrls.add(curAboutNorm);
          }

          if (CONFIG.sweepAllAboutSubtabs) {
            const ABOUT_SUBTAB_LABEL_RE = /^(?:overview|work and education|places lived|contact and basic info|family and relationships|details about.*|life events|page transparency|profile transparency|privacy and legal info|categories|basic info|transparency)$/i;
            const curUrl = (() => {
              try {
                return new URL(resolveCanonicalPageUrl(pageInfo) || location.href);
              } catch (_) {
                return null;
              }
            })();
            const curOrigin = curUrl ? curUrl.origin : '';
            const curPageId =
              (pageInfo && pageInfo.pageId) ||
              state.graphqlCache.transparency.pageId ||
              (curUrl ? curUrl.searchParams.get('id') || '' : '');
            const curBasePath = curUrl
              ? curUrl.pathname.replace(/\/(posts|about|about_profile_transparency|photos|videos|reels|mentions|reviews).*$/i, '').replace(/\/+$/, '')
              : '';

            const subTabLinks = Array.from(
              getMainRoot().querySelectorAll(
                'a[href*="sk=about"], a[href*="/about"], a[href*="sk=directory"], a[href*="transparency"], [role="tab"], a[role="link"], [role="button"], button'
              )
            ).filter((a) => {
              if (a.closest('[role="article"], [aria-posinset], [role="dialog"]') || !isElementVisible(a)) return false;
              const rawHref = a.getAttribute('href') || '';
              const label = getCleanVisibleText(a).trim();
              if (rawHref) {
                return Boolean(normalizeSameEntityAboutHref(rawHref, curOrigin, curPageId, curBasePath));
              }
              if (ABOUT_SUBTAB_LABEL_RE.test(label)) {
                return isSafeNavigationlessButton(a);
              }
              return false;
            });

            const uniqueSubTabs = [];
            const seenLabels = new Set();
            for (const a of subTabLinks) {
              const rawHref = a.getAttribute('href') || '';
              const href = rawHref ? normalizeSameEntityAboutHref(rawHref, curOrigin, curPageId, curBasePath) : '';
              const label = getCleanVisibleText(a).trim();
              if (!label || /^(?:about)$/i.test(label)) continue;
              const normLabel = label.toLowerCase();
              const key = href || `tab:${normLabel}`;
              if (visitedUrls.has(key) || seenLabels.has(normLabel)) continue;
              visitedUrls.add(key);
              seenLabels.add(normLabel);
              uniqueSubTabs.push({ label, href });
            }

            for (const sub of uniqueSubTabs.slice(0, 14)) {
              if (state.stopped) break;
              const liveLink = Array.from(getMainRoot().querySelectorAll('a[href], [role="tab"], a[role="link"], [role="button"], button')).find((a) => {
                if (!isElementVisible(a)) return false;
                if (sub.href) return normalizeFacebookUrl(a.getAttribute('href') || '') === sub.href;
                return getCleanVisibleText(a).trim() === sub.label;
              });
              if (!liveLink || getNavigatingAnchor(liveLink)) continue;

              setStatus(`About sub-tab: ${sub.label}...`);
              await safeClick(liveLink, { allowActionButton: true });
              await cancellableSleep(scaledMs(1200));
              await waitForNetworkSettled(getMainRoot(), scaledMs(10000));
              state.diagnostics.aboutTabsVisited.push(sub.label);
              await recordCurrentAboutView(sub.label);
            }
          }
        }
        await restoreUrlIfChanged(aboutStartUrl);
      } catch (_) {
        // Non-fatal fallback
        await restoreUrlIfChanged(aboutStartUrl);
      }
    }

    return pageInfo;
  }

  function findPageNavTab(labelRegex) {
    return (
      Array.from(document.querySelectorAll('a[role="tab"], [role="tab"], a[href], a[role="link"]')).find((a) => {
        if (a.closest('[role="article"], [aria-posinset], [role="dialog"], [role="banner"]')) return false;
        if (!isElementVisible(a)) return false;
        return labelRegex.test(getCleanVisibleText(a).trim());
      }) || null
    );
  }

  async function sweepPageMediaAndCommunityTabs(pageInfo) {
    if (!CONFIG.fetchMediaTabs || TEST_MODE || state.stopped) return;

    const sweepStartUrl = typeof location !== 'undefined' ? location.href : '';
    const findTabByLabel = findPageNavTab;

    async function scrollTabGrid(label, collector) {
      const scroller = getFeedScrollAdapter();
      let stagnant = 0;
      let prevHeight = 0;
      for (let step = 0; step < CONFIG.maxMediaTabScrollSteps && !state.stopped; step++) {
        await waitWhilePaused();
        if (state.stopped) break;
        collector();
        const curHeight = scroller.getHeight();
        const curTop = scroller.getTop();
        const vp = scroller.getViewport();
        if (curTop + vp >= curHeight - 80 && curHeight === prevHeight) {
          stagnant++;
          if (stagnant >= 2) break;
        } else {
          stagnant = 0;
        }
        prevHeight = curHeight;
        scroller.scrollTo(Math.min(curHeight, curTop + Math.max(500, vp * 0.9)));
        setStatus(`${label}: scanning (${pageInfo.allPagePhotos.length} photos, ${pageInfo.allPageVideos.length} videos)...`);
        await cancellableSleep(scaledMs(800));
        await waitForNetworkSettled(getMainRoot(), scaledMs(8000));
      }
      collector();
    }

    // 1. Photos & Albums tab
    const photosTab = findTabByLabel(/^photos$/i);
    if (photosTab && !getNavigatingAnchor(photosTab) && !state.stopped) {
      try {
        await safeClick(photosTab, { allowActionButton: true });
        await cancellableSleep(scaledMs(1400));
        await waitForNetworkSettled(getMainRoot(), scaledMs(10000));
        state.diagnostics.mediaTabsVisited.push('Photos');
        const seenPhotos = new Set();
        await scrollTabGrid('Photos tab', () => {
          const mainRoot = getMainRoot();
          if (!mainRoot) return;
          for (const img of mainRoot.querySelectorAll('img')) {
            if (isLikelyUiIconOrEmojiImg(img, mainRoot)) continue;
            const url = img.getAttribute('src') || img.src || '';
            if (!url || seenPhotos.has(url)) continue;
            seenPhotos.add(url);
            const a = img.closest('a[href]');
            pageInfo.allPagePhotos.push({
              url,
              alt: (img.getAttribute('alt') || '').trim(),
              photoPageUrl: a ? normalizeFacebookUrl(a.getAttribute('href') || '') : '',
            });
          }
        });

        const albumsTab = findTabByLabel(/^albums$/i);
        if (albumsTab && !getNavigatingAnchor(albumsTab) && !state.stopped) {
          await safeClick(albumsTab, { allowActionButton: true });
          await cancellableSleep(scaledMs(1200));
          await waitForNetworkSettled(getMainRoot(), scaledMs(8000));
          state.diagnostics.mediaTabsVisited.push('Albums');
          for (const a of getMainRoot().querySelectorAll('a[href*="set=a."], a[href*="/albums/"]')) {
            const url = normalizeFacebookUrl(a.getAttribute('href') || '');
            const title = getCleanVisibleText(a).trim();
            if (url && !pageInfo.allPageAlbums.some((al) => al.url === url)) {
              pageInfo.allPageAlbums.push({ title, url });
            }
          }
        }
      } catch (_) { }
    }

    // 2. Videos / Reels tab
    const videosTab = findTabByLabel(/^(?:videos|reels)$/i);
    if (videosTab && !getNavigatingAnchor(videosTab) && !state.stopped) {
      try {
        await safeClick(videosTab, { allowActionButton: true });
        await cancellableSleep(scaledMs(1400));
        await waitForNetworkSettled(getMainRoot(), scaledMs(10000));
        state.diagnostics.mediaTabsVisited.push('Videos/Reels');
        const seenVids = new Set();
        await scrollTabGrid('Videos tab', () => {
          const mainRoot = getMainRoot();
          if (!mainRoot) return;
          for (const a of mainRoot.querySelectorAll('a[href*="/videos/"], a[href*="/reel/"], a[href*="/watch"]')) {
            const url = normalizeFacebookUrl(a.getAttribute('href') || '');
            if (!url || seenVids.has(url)) continue;
            seenVids.add(url);
            const img = a.querySelector('img');
            pageInfo.allPageVideos.push({
              url,
              title: getCleanVisibleText(a).trim(),
              poster: img ? img.getAttribute('src') || '' : '',
            });
          }
        });
      } catch (_) { }
    }

    // 3. Mentions / Reviews tab
    const communityTab = findTabByLabel(/^(?:mentions|reviews)$/i);
    if (communityTab && !getNavigatingAnchor(communityTab) && !state.stopped) {
      try {
        await safeClick(communityTab, { allowActionButton: true });
        await cancellableSleep(scaledMs(1200));
        await waitForNetworkSettled(getMainRoot(), scaledMs(8000));
        state.diagnostics.mediaTabsVisited.push('Mentions/Reviews');
        const txt = getCleanVisibleText(getMainRoot()).trim();
        if (txt) pageInfo.mentionsOrReviews.push(txt.slice(0, 12000));
      } catch (_) { }
    }

    const postsTab = findTabByLabel(/^(?:posts|all)$/i);
    if (postsTab && !getNavigatingAnchor(postsTab)) {
      await safeClick(postsTab, { allowActionButton: true }).catch(() => { });
      await cancellableSleep(500);
    }
    await restoreUrlIfChanged(sweepStartUrl);
  }

  // ===========================================================================
  // BOUNDED READ-ONLY REACT FIBER ENRICHMENT
  // ===========================================================================
  function extractReactStoryMetadata(postEl) {
    if (!postEl || TEST_MODE) return null;

    const meta = {
      postId: '',
      permalink: '',
      creationTime: 0,
      timestampIso: '',
      messageText: '',
      reactionCount: null,
      commentCount: null,
      shareCount: null,
      breakdown: {},
      mediaUrls: [],
      videoUrls: [],
    };

    try {
      let fiber = null;
      const probeNodes = [
        postEl,
        ...Array.from(postEl.querySelectorAll('a[href*="/posts/"], a[href*="story_fbid"], a[href*="/photo"], h2, h3, div')).slice(0, 12),
      ];
      for (const n of probeNodes) {
        const key = Object.keys(n).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
        if (key && n[key]) {
          fiber = n[key];
          break;
        }
      }
      if (!fiber) return null;

      const visited = new WeakSet();
      let budget = 800;

      function inspectObj(obj, depth) {
        if (!obj || typeof obj !== 'object' || depth > 7 || budget <= 0) return;
        if (visited.has(obj)) return;
        visited.add(obj);
        budget--;

        if (Array.isArray(obj)) {
          for (let i = 0; i < Math.min(obj.length, 30); i++) {
            inspectObj(obj[i], depth + 1);
          }
          return;
        }

        if (typeof obj.post_id === 'string' && !meta.postId) meta.postId = obj.post_id;
        if (typeof obj.wwwURL === 'string' && isPostPermalink(obj.wwwURL) && !meta.permalink) {
          meta.permalink = normalizeFacebookUrl(obj.wwwURL);
        }
        if (typeof obj.permalink_url === 'string' && isPostPermalink(obj.permalink_url) && !meta.permalink) {
          meta.permalink = normalizeFacebookUrl(obj.permalink_url);
        }
        if (typeof obj.creation_time === 'number' && obj.creation_time > 1000000000 && !meta.creationTime) {
          meta.creationTime = obj.creation_time;
          meta.timestampIso = new Date(obj.creation_time * 1000).toISOString();
        }
        if (obj.message && typeof obj.message.text === 'string' && obj.message.text.length > meta.messageText.length) {
          meta.messageText = obj.message.text;
        }
        if (obj.reaction_count && typeof obj.reaction_count.count === 'number' && meta.reactionCount === null) {
          meta.reactionCount = obj.reaction_count.count;
        }
        if (obj.comment_rendering_instance?.comments && typeof obj.comment_rendering_instance.comments.total_count === 'number' && meta.commentCount === null) {
          meta.commentCount = obj.comment_rendering_instance.comments.total_count;
        }
        if (obj.share_count && typeof obj.share_count.count === 'number' && meta.shareCount === null) {
          meta.shareCount = obj.share_count.count;
        }
        if (Array.isArray(obj.top_reactions?.edges)) {
          for (const edge of obj.top_reactions.edges) {
            const rName = edge?.node?.localized_name || edge?.node?.reaction_type;
            const rCount = edge?.reaction_count;
            if (rName && typeof rCount === 'number') meta.breakdown[rName] = rCount;
          }
        }
        if (obj.attachments) {
          extractMediaFromAttachments(obj.attachments, meta.mediaUrls, meta.videoUrls, new WeakSet());
        }

        const interestingKeys = [
          'story', 'node', 'feedback', 'attachments', 'media', 'subattachments',
          'all_subattachments', 'nodes', 'comet_sections', 'content', 'context_layout',
          'metadata', 'message', 'target', 'styles', 'attachment', 'data',
        ];
        for (const k of interestingKeys) {
          if (obj[k] && typeof obj[k] === 'object') {
            inspectObj(obj[k], depth + 1);
          }
        }
      }

      let cur = fiber;
      for (let up = 0; up < 18 && cur; up++) {
        if (cur.memoizedProps) inspectObj(cur.memoizedProps, 0);
        if (meta.permalink && meta.creationTime && meta.reactionCount !== null) break;
        cur = cur.return || null;
      }
      if (!cur && typeof fiber === 'object') {
        inspectObj(fiber, 0);
      }
    } catch (_) {
      return null;
    }

    if (!meta.permalink && !meta.creationTime && !meta.messageText && meta.mediaUrls.length === 0 && meta.videoUrls.length === 0) {
      return null;
    }
    return meta;
  }

  function mergeGraphqlEnrichment(reactMeta, permalink, extraHints) {
    const mediaId =
      extractMediaIdFromUrl(permalink) ||
      extractMediaIdFromUrl(reactMeta?.permalink) ||
      (extraHints && extraHints.mediaId) ||
      '';
    const textKey = normalizeStoryTextKey(
      (extraHints && extraHints.text) || (reactMeta && reactMeta.messageText) || ''
    );
    const cached =
      findStoryCacheByUrl(permalink) ||
      findStoryCacheByUrl(reactMeta?.permalink) ||
      (reactMeta?.postId && state.graphqlCache.byId.get(reactMeta.postId)) ||
      (mediaId && state.graphqlCache.byMediaId.get(mediaId)) ||
      (textKey.length >= 15 && state.graphqlCache.byTextSnippet.get(textKey)) ||
      null;

    if (!cached) return reactMeta;
    const merged = Object.assign(
      {
        postId: '',
        permalink: '',
        creationTime: 0,
        timestampIso: '',
        messageText: '',
        reactionCount: null,
        commentCount: null,
        shareCount: null,
        breakdown: {},
        mediaUrls: [],
        videoUrls: [],
        comments: [],
        reactors: [],
      },
      reactMeta || {}
    );

    if (!merged.postId && cached.postId) merged.postId = cached.postId;
    if (!merged.permalink && cached.permalink) merged.permalink = cached.permalink;
    if (!merged.creationTime && cached.creationTime) {
      merged.creationTime = cached.creationTime;
      merged.timestampIso = cached.timestampIso;
    }
    if (cached.messageText && cached.messageText.length > (merged.messageText || '').length) {
      merged.messageText = cached.messageText;
    }
    if (merged.reactionCount === null && cached.reactionCount !== null) merged.reactionCount = cached.reactionCount;
    if (merged.commentCount === null && cached.commentCount !== null) merged.commentCount = cached.commentCount;
    if (merged.shareCount === null && cached.shareCount !== null) merged.shareCount = cached.shareCount;
    merged.breakdown = Object.assign({}, cached.breakdown, merged.breakdown);
    merged.mediaUrls = Array.from(new Set([...(merged.mediaUrls || []), ...(cached.imageUrls || [])]));
    merged.videoUrls = Array.from(new Set([...(merged.videoUrls || []), ...(cached.videoUrls || [])]));
    if (Array.isArray(cached.comments) && cached.comments.length > 0) {
      merged.comments = mergeCommentLists(merged.comments || [], cached.comments);
    }
    if (Array.isArray(cached.reactors)) {
      for (const r of cached.reactors) pushUniqueReactor(merged.reactors, r);
    }
    return merged;
  }

  // ===========================================================================
  // POST FIELD EXTRACTION HELPERS
  // ===========================================================================
  function isInsideNestedArticle(el, postEl) {
    if (!el || el === postEl) return false;
    const mainArt = getMainPostArticle(postEl);
    const closestArt = el.closest('[role="article"]');
    if (!closestArt || closestArt === postEl || closestArt === mainArt) return false;
    return postEl.contains(closestArt);
  }

  function isInsideCommentRegion(el, postEl) {
    if (!el || typeof el.closest !== 'function') return false;
    const region = el.closest(
      '[aria-label^="Comment by"], [aria-label^="Reply by"], [aria-label^="comment by"], [aria-label^="reply by"], [data-comet-comment]'
    );
    if (!region) return false;
    if (postEl && (region === postEl || !postEl.contains(region))) return false;
    return true;
  }

  function isProfileHoverRisk(el, postEl) {
    if (!el) return true;
    if (el.closest && el.closest('h1, h2, h3, h4, strong, [data-hovercard], [data-hovercard-type="user"], [data-hovercard-type="profile"]')) {
      return true;
    }
    const profileUrl = (el.getAttribute && (el.getAttribute('data-hovercard') || el.getAttribute('href') || '')) || '';
    if (/profile\.php|\/people\/|\/friends|\/followers|\/about|\/photos|\/videos|\/reel\//i.test(profileUrl)) return true;
    const aria = (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title') || '')) || '';
    if (/profile|profile picture|photo|video|friend|follow/i.test(aria)) return true;
    // Any anchor that looks like an author/name link is a hover-card risk.
    if (el.parentElement && el.parentElement.closest && el.parentElement.closest('h2, h3, h4, strong')) return true;
    return false;
  }

  async function dismissProfileHoverCards() {
    if (typeof document === 'undefined') return;
    try {
      // Do NOT scan every [data-visualcompletion="ignore"] node (Facebook uses that
      // attribute on thousands of feed elements). Hover cards are dialogs or
      // pagelets explicitly marked as hovercards, and the text check is cheap.
      const hoverCards = Array.from(document.querySelectorAll('[role="dialog"], [data-pagelet*="HoverCard"], [data-pagelet*="hovercard"]'))
        .filter((el) => {
          if (/hover\s*card|link preview/i.test(el.getAttribute('data-pagelet') || '')) return isElementVisible(el);
          if (!/press the up arrow key/i.test(el.textContent || '')) return false;
          return isElementVisible(el) && /press the up arrow key to access the link preview/i.test(getCleanVisibleText(el, { fast: true }));
        });
      if (hoverCards.length === 0) return;
      const active = document.activeElement;
      if (active && typeof active.dispatchEvent === 'function' && typeof MouseEvent === 'function') {
        try {
          active.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true, relatedTarget: document.body }));
          active.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true, cancelable: true, relatedTarget: document.body }));
        } catch (_) { }
      }
      try {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      } catch (_) { }
      await sleepRaw(60);
    } catch (_) {
      // Never let hover-card cleanup break extraction
    }
  }

  async function revealHoverLinks(postEl, skipIfAlreadyKnown) {
    // Deliberately do NOT hover profile links or author headings: Facebook opens a
    // profile preview card that blocks the feed. The only safe hover targets are
    // timestamp anchors whose visible text is exclusively a relative/absolute date.
    if (skipIfAlreadyKnown || !postEl) return;
    if (isReelFeedPost(postEl)) return;
    const links = Array.from(postEl.querySelectorAll('a[href="#"], a[role="link"]'));
    let hovered = 0;
    for (const a of links) {
      if (isInsideNestedArticle(a, postEl)) continue;
      if (isProfileHoverRisk(a, postEl)) continue;
      if (a.closest('[data-hovercard], [aria-haspopup="dialog"]')) continue;
      const txt = getCleanVisibleText(a, { fast: true }).trim();
      if (!txt || !TIMESTAMP_REGEX.test(txt)) continue;
      try {
        if (typeof MouseEvent === 'function') {
          a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: false }));
        }
      } catch (_) { }
      hovered++;
      if (hovered >= 2) break;
    }
    if (hovered > 0) {
      await sleepRaw(60);
      await dismissProfileHoverCards();
    }
  }

  async function expandPostSeeMore(postEl) {
    if (!CONFIG.expandSeeMore || isReelFeedPost(postEl)) return;
    for (let pass = 0; pass < 5; pass++) {
      const buttons = Array.from(postEl.querySelectorAll('[role="button"], button, [role="link"], [tabindex="0"]'));
      const seeMoreBtn = buttons.find((btn) => {
        if (isInsideNestedArticle(btn, postEl)) return false;
        if (btn.closest('[aria-label^="Comment by"], [aria-label^="Reply by"], [role="article"] [role="article"]')) return false;
        if (!isElementVisible(btn)) return false;
        if (!isSafeNavigationlessButton(btn)) return false;
        const txt = getCleanVisibleText(btn).trim();
        return CONFIG.labels.seeMore.test(txt);
      });
      if (!seeMoreBtn) break;
      await safeClick(seeMoreBtn);
      await cancellableSleep(scaledMs(300));
      await waitForNetworkSettled(postEl, scaledMs(3000));
    }
  }

  function extractPostAuthor(postEl) {
    const headingEls = Array.from(postEl.querySelectorAll('h2, h3, h4, strong'));
    for (const h of headingEls) {
      if (isInsideNestedArticle(h, postEl) || isInsideCommentRegion(h, postEl)) continue;
      const link = h.querySelector('a[href]');
      if (link) {
        const name = getCleanVisibleText(link).trim();
        const url = normalizeFacebookUrl(link.getAttribute('href') || '');
        if (name) return { name, url };
      }
      const txt = getCleanVisibleText(h).trim();
      if (txt) return { name: txt, url: '' };
    }

    const firstLinks = Array.from(postEl.querySelectorAll('a[href]'));
    for (const a of firstLinks) {
      if (isInsideNestedArticle(a, postEl) || isInsideCommentRegion(a, postEl)) continue;
      const name = getCleanVisibleText(a).trim();
      if (name && name.length > 1 && !/^\d+[smhdw]$/i.test(name)) {
        return { name, url: normalizeFacebookUrl(a.getAttribute('href') || '') };
      }
    }
    return { name: '', url: '' };
  }

  const TIMESTAMP_REGEX =
    /^(?:just now|\d+\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mos|yr|yrs)|yesterday\b.*|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,\s+.*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}.*|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*.*)$/i;

  function extractPermalinkAndTimestamp(postEl, reactMeta) {
    let permalink = reactMeta?.permalink || '';
    let timestamp = '';
    let timestampDetail = '';
    let utime = reactMeta?.creationTime ? String(reactMeta.creationTime) : '';
    let timestampIso = reactMeta?.timestampIso || '';

    const abbr = postEl.querySelector('abbr[data-utime], abbr');
    if (abbr && !isInsideNestedArticle(abbr, postEl) && !isInsideCommentRegion(abbr, postEl)) {
      utime = utime || abbr.getAttribute('data-utime') || '';
      timestamp = getCleanVisibleText(abbr).trim();
      timestampDetail = abbr.getAttribute('title') || abbr.getAttribute('aria-label') || '';
    }

    const links = Array.from(postEl.querySelectorAll('a[href], a[role="link"], span[role="link"]'));
    for (const a of links) {
      if (isInsideNestedArticle(a, postEl) || isInsideCommentRegion(a, postEl)) continue;
      const rawHref = a.getAttribute('href') || '';
      const norm = normalizeFacebookUrl(rawHref);
      const txt = getCleanVisibleText(a).trim() || (a.innerText ? a.innerText.trim() : '');
      const aria = (a.getAttribute('aria-label') || resolveAriaLabelledByText(a) || '').trim();

      const isCommentHref = /[?&](?:comment_id|reply_comment_id)=/i.test(norm);
      const looksLikeTime = TIMESTAMP_REGEX.test(txt) || TIMESTAMP_REGEX.test(aria);
      const looksLikePermalink = isPostPermalink(norm) && !isCommentHref;

      if (looksLikePermalink && !permalink) {
        permalink = norm;
      }
      if ((looksLikeTime || looksLikePermalink) && !timestamp) {
        if (txt && txt.length <= 60) timestamp = txt;
        if (aria && aria.length <= 120) timestampDetail = aria;
      }
      if (looksLikeTime && looksLikePermalink) {
        permalink = norm;
        if (txt) timestamp = txt;
        if (aria) timestampDetail = aria;
        break;
      }
    }

    if (!timestamp) {
      const spans = Array.from(postEl.querySelectorAll('span[id], span[aria-label], span[aria-labelledby]'));
      for (const sp of spans) {
        if (isInsideNestedArticle(sp, postEl) || isInsideCommentRegion(sp, postEl)) continue;
        const txt = getCleanVisibleText(sp).trim();
        const aria = (sp.getAttribute('aria-label') || resolveAriaLabelledByText(sp) || '').trim();
        if (TIMESTAMP_REGEX.test(txt)) {
          timestamp = txt;
          timestampDetail = aria || timestampDetail;
          break;
        }
        if (TIMESTAMP_REGEX.test(aria)) {
          timestampDetail = aria;
          timestamp = txt || aria;
          break;
        }
      }
    }

    if (!timestamp && timestampIso) {
      timestamp = timestampIso.slice(0, 10);
      if (!timestampDetail) timestampDetail = timestampIso;
    }

    return { permalink, timestamp, timestampDetail, utime, timestampIso };
  }

  function findSharedRoot(postEl) {
    const mainArt = getMainPostArticle(postEl);
    const blockquote = mainArt.querySelector('blockquote');
    if (blockquote) return blockquote;
    const nestedArticles = Array.from(mainArt.querySelectorAll('[role="article"]')).filter(
      (a) => a !== postEl && a !== mainArt && mainArt.contains(a)
    );
    const candidate = nestedArticles.find((a) => {
      if (isCommentLikeArticle(a, mainArt)) return false;
      const txt = getCleanVisibleText(a).trim();
      if (!txt || /^(?:facebook|loading\.{0,3})$/i.test(txt)) return false;
      return Boolean(
        a.querySelector('[data-ad-comet-preview="message"], [data-ad-preview="message"], h2, h3, h4, img, video') ||
        txt.length > 20
      );
    });
    return candidate || null;
  }

  function extractPostTextAndShared(postEl, reactMeta) {
    const sharedRoot = findSharedRoot(postEl);

    const messageNodes = Array.from(
      postEl.querySelectorAll('[data-ad-comet-preview="message"], [data-ad-preview="message"]')
    ).filter((n) => !isInsideNestedArticle(n, postEl) && !isInsideCommentRegion(n, postEl) && !(sharedRoot && sharedRoot.contains(n)));

    const textBlocks = [];
    const seenTexts = new Set();

    function pushUniqueText(raw) {
      const clean = (raw || '').trim();
      if (!clean) return;
      if (seenTexts.has(clean)) return;
      for (const existing of textBlocks) {
        if (existing.includes(clean)) return;
      }
      seenTexts.add(clean);
      textBlocks.push(clean);
    }

    for (const msg of messageNodes) {
      pushUniqueText(getCleanVisibleText(msg));
    }

    if (textBlocks.length === 0) {
      const dirAutoNodes = Array.from(postEl.querySelectorAll('div[dir="auto"], span[dir="auto"]'));
      for (const node of dirAutoNodes) {
        if (isInsideNestedArticle(node, postEl) || isInsideCommentRegion(node, postEl)) continue;
        if (sharedRoot && sharedRoot.contains(node)) continue;
        if (node.closest('h2, h3, h4, [role="button"], button, [contenteditable="true"]')) continue;
        if (node.parentElement && node.parentElement.closest('div[dir="auto"]')) continue;
        const t = getCleanVisibleText(node).trim();
        if (t && !TIMESTAMP_REGEX.test(t) && !CONFIG.labels.avoidActionText.test(t)) {
          pushUniqueText(t);
        }
      }
    }

    if (textBlocks.length === 0 && reactMeta?.messageText) {
      pushUniqueText(reactMeta.messageText);
    }

    let sharedPost = null;
    if (sharedRoot) {
      const sharedAuthorLink = sharedRoot.querySelector('h2 a[href], h3 a[href], h4 a[href], strong a[href]');
      const sharedMsg = sharedRoot.querySelector('[data-ad-comet-preview="message"], [data-ad-preview="message"]');
      const sharedUrlEl = sharedRoot.querySelector('a[href]');
      const sharedText = sharedMsg ? getCleanVisibleText(sharedMsg) : getCleanVisibleText(sharedRoot);
      const sharedUrl = sharedUrlEl ? normalizeFacebookUrl(sharedUrlEl.getAttribute('href') || '') : '';
      if ((sharedText && !/^(?:facebook|loading\.{0,3})$/i.test(sharedText)) || sharedUrl) {
        sharedPost = {
          author: sharedAuthorLink ? getCleanVisibleText(sharedAuthorLink).trim() : '',
          url: sharedUrl,
          text: sharedText,
        };
      }
    }

    const mainArt = getMainPostArticle(postEl);
    const allDisplayedText = getCleanVisibleText(postEl, {
      excludePredicate: (node) => {
        if (node !== postEl && node !== mainArt && node.getAttribute && node.getAttribute('role') === 'article') {
          if (node !== sharedRoot) return true;
        }
        if (node.getAttribute && node.getAttribute('contenteditable') === 'true') {
          return true;
        }
        const role = node.getAttribute ? node.getAttribute('role') : '';
        if (role === 'button') {
          const btnTxt = (node.textContent || '').trim();
          if (CONFIG.labels.avoidActionText.test(btnTxt)) return true;
        }
        return false;
      },
    });

    return {
      text: textBlocks.join('\n\n'),
      sharedPost,
      allDisplayedText,
    };
  }

  function isLikelyUiIconOrEmojiImg(img, postEl) {
    const src = img.getAttribute('src') || img.src || '';
    if (isSmallAvatarUrl(src)) return true;

    const w = img.naturalWidth || img.width || parseInt(img.getAttribute('width') || '0', 10) || 0;
    const h = img.naturalHeight || img.height || parseInt(img.getAttribute('height') || '0', 10) || 0;
    if (w > 0 && h > 0 && w <= 48 && h <= 48) return true;

    if (img.closest('h2, h3, h4')) return true;
    if (img.closest('[contenteditable="true"]')) return true;

    const rect = typeof img.getBoundingClientRect === 'function' ? img.getBoundingClientRect() : null;
    const link = img.closest('a[href]');
    const isPhotoLink = Boolean(link && /\/photo|fbid=|\/posts\//i.test(link.getAttribute('href') || ''));
    if (rect && rect.width > 0 && rect.width <= 56 && rect.height <= 56 && !isPhotoLink) {
      return true;
    }

    if (postEl && link && !isPhotoLink && link.querySelector('svg image, image') && (w === 0 || w <= 64)) {
      return true;
    }

    return false;
  }

  function hasPlusMorePhotosOverlay(postEl) {
    const nodes = Array.from(postEl.querySelectorAll('a[href*="/photo"], span, div'));
    return nodes.some((n) => !isInsideNestedArticle(n, postEl) && /^\+\d+$/.test(getCleanVisibleText(n).trim()));
  }

  function extractPostMediaAndLinks(postEl, authorUrl, permalink, reactMeta) {
    const images = [];
    const seenImgUrls = new Set();

    const imgEls = Array.from(postEl.querySelectorAll('img'));
    for (const img of imgEls) {
      if (isInsideNestedArticle(img, postEl) || isInsideCommentRegion(img, postEl)) continue;
      if (isLikelyUiIconOrEmojiImg(img, postEl)) continue;

      const url = img.getAttribute('src') || img.src || '';
      if (!url || seenImgUrls.has(url)) continue;
      seenImgUrls.add(url);

      const closestLink = img.closest('a[href]');
      const photoPageUrl = closestLink ? normalizeFacebookUrl(closestLink.getAttribute('href') || '') : '';
      images.push({
        url,
        alt: (img.getAttribute('alt') || '').trim(),
        width: img.naturalWidth || img.width || null,
        height: img.naturalHeight || img.height || null,
        photoPageUrl,
      });
    }

    const svgImgs = Array.from(postEl.querySelectorAll('svg image'));
    for (const sImg of svgImgs) {
      if (isInsideNestedArticle(sImg, postEl) || isInsideCommentRegion(sImg, postEl)) continue;
      const url = sImg.getAttribute('xlink:href') || sImg.getAttribute('href') || '';
      if (!url || seenImgUrls.has(url) || isSmallAvatarUrl(url)) continue;

      const svgParent = sImg.closest('svg');
      const rect = svgParent && typeof svgParent.getBoundingClientRect === 'function' ? svgParent.getBoundingClientRect() : null;
      if (rect && rect.width > 0 && rect.width <= 64 && rect.height <= 64) continue;

      const rawW = sImg.getAttribute('width') || '';
      const rawH = sImg.getAttribute('height') || '';
      if (rawW === '100%' || rawH === '100%') {
        if (!rect || rect.width <= 80) continue;
      } else {
        const w = parseInt(rawW || '0', 10) || 0;
        if (w > 0 && w <= 64) continue;
      }

      seenImgUrls.add(url);
      images.push({ url, alt: '', width: rect ? Math.round(rect.width) : null, height: rect ? Math.round(rect.height) : null, photoPageUrl: '' });
    }

    for (const mUrl of reactMeta?.mediaUrls || []) {
      if (mUrl && !seenImgUrls.has(mUrl) && !isSmallAvatarUrl(mUrl)) {
        seenImgUrls.add(mUrl);
        images.push({ url: mUrl, alt: '', width: null, height: null, photoPageUrl: '' });
      }
    }

    const videos = [];
    const seenVideos = new Set();
    const videoEls = Array.from(postEl.querySelectorAll('video'));
    for (const v of videoEls) {
      if (isInsideNestedArticle(v, postEl) || isInsideCommentRegion(v, postEl)) continue;
      const sourceEl = v.querySelector('source[src]');
      const url = v.getAttribute('src') || (sourceEl && sourceEl.getAttribute('src')) || '';
      const poster = v.getAttribute('poster') || '';
      const key = `${url}|${poster}`;
      if ((!url && !poster) || seenVideos.has(key)) continue;
      seenVideos.add(key);
      videos.push({ url, poster });
    }
    for (const vUrl of reactMeta?.videoUrls || []) {
      if (vUrl && !videos.some((v) => v.url === vUrl)) {
        videos.push({ url: vUrl, poster: '' });
      }
    }

    const links = [];
    const seenLinks = new Set();
    const anchorEls = Array.from(postEl.querySelectorAll('a[href]'));
    for (const a of anchorEls) {
      if (isInsideNestedArticle(a, postEl) || isInsideCommentRegion(a, postEl)) continue;
      const norm = normalizeFacebookUrl(a.getAttribute('href') || '');
      if (!norm || norm === authorUrl || norm === permalink || seenLinks.has(norm)) continue;
      if (!norm.startsWith('http')) continue;
      if (/\/hashtag\//i.test(norm)) continue;
      if (/^https?:\/\/(?:www|web|m)\.facebook\.com\/?$/i.test(norm)) continue;
      if (/\/stories\/\d+/i.test(norm)) continue;
      seenLinks.add(norm);
      links.push({
        text: getCleanVisibleText(a).trim(),
        url: norm,
      });
    }

    return {
      media: { images, videos },
      links,
    };
  }

  function isCompactCountText(str) {
    return /^\d[\d.,KMB]*$/i.test(str) || /and \d+ others?/i.test(str) || /^\d[\d.,KMB]*\s+reactions?$/i.test(str);
  }

  function parseCompactNumber(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const othersMatch = trimmed.match(/\band\s+(\d[\d.,]*)\s*([KMB]?)\s+others?/i);
    if (othersMatch) {
      const base = parseFloat(othersMatch[1].replace(/,/g, ''));
      const mult = { K: 1e3, M: 1e6, B: 1e9 }[(othersMatch[2] || '').toUpperCase()] || 1;
      if (!Number.isNaN(base)) return Math.round(base * mult) + 1;
    }
    const m = trimmed.match(/(\d[\d.,]*)\s*([KMB]?)/i);
    if (!m) return null;
    const val = parseFloat(m[1].replace(/,/g, ''));
    if (Number.isNaN(val)) return null;
    const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()] || 1;
    return Math.round(val * mult);
  }

  function getElementAriaText(el) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    return (
      el.getAttribute('aria-label') ||
      resolveAriaLabelledByText(el) ||
      el.getAttribute('title') ||
      ''
    ).trim();
  }

  function getDescendantAriaSignal(el) {
    if (!el || typeof el.querySelectorAll !== 'function') return '';
    const bits = [];
    const nodes = el.querySelectorAll('[aria-label], [aria-labelledby], [title], img[alt], svg, use, i, [class]');
    let count = 0;
    for (const n of Array.from(nodes)) {
      if (count >= 16) break;
      const a = (n.getAttribute && (n.getAttribute('aria-label') || resolveAriaLabelledByText(n) || n.getAttribute('title') || n.getAttribute('alt') || '')) || '';
      if (a) bits.push(a);
      if (n.tagName === 'IMG' || n.tagName === 'USE' || n.tagName === 'svg' || n.tagName === 'SVG' || n.tagName === 'I') {
        const src = (n.getAttribute && (n.getAttribute('src') || n.getAttribute('xlink:href') || n.getAttribute('href') || n.getAttribute('class') || '')) || '';
        if (src) bits.push(src);
      }
      count++;
    }
    return bits.join(' ');
  }

  function getDirectSiblingIndex(parent, child) {
    if (!parent || !child || !parent.children) return -1;
    const children = parent.children;
    const len = Number(children.length) || 0;
    for (let i = 0; i < len; i++) {
      if (children[i] === child) return i;
    }
    return -1;
  }

  function findFeedbackSummaryRow(postEl, reactionTriggerNodes) {
    if (!postEl) return null;
    try {
      const isValidSummaryContainer = (node) => {
        if (!node || node === postEl || isInsideNestedArticle(node, postEl)) return false;
        if (isInsideCommentRegion(node, postEl)) return false;
        if (node.querySelector && node.querySelector('[role="toolbar"], h2, h3, [data-ad-preview="message"], [data-ad-comet-preview="message"], video')) {
          return false;
        }
        const txt = (getCleanVisibleText(node, { fast: true }) || '').trim();
        return txt.length > 0 && txt.length < 260;
      };

      const firstTrigger = reactionTriggerNodes && reactionTriggerNodes[0];
      if (firstTrigger) {
        let cur = firstTrigger.parentElement;
        let best = null;
        for (let up = 0; up < 6 && cur && cur !== postEl; up++) {
          if (!isValidSummaryContainer(cur)) break;
          const buttons = cur.querySelectorAll('[role="button"], [role="link"], button, span[role="button"], a[role="button"], [tabindex="0"]');
          if (buttons.length >= 2) {
            best = cur;
          }
          cur = cur.parentElement;
        }
        if (best) return best;
      }

      const toolbars = Array.from(postEl.querySelectorAll('[role="toolbar"]')).filter(
        (tb) => !isInsideNestedArticle(tb, postEl) && !isInsideCommentRegion(tb, postEl)
      );
      for (const tb of toolbars) {
        let cur = tb;
        for (let up = 0; up < 3 && cur && cur !== postEl; up++) {
          let prev = cur.previousElementSibling || null;
          for (let step = 0; step < 3; step++) {
            if (!prev && cur.parentElement) {
              const siblings = cur.parentElement.children;
              const idx = getDirectSiblingIndex(cur.parentElement, cur);
              if (idx > step && siblings && siblings[idx - 1 - step]) {
                prev = siblings[idx - 1 - step];
              }
            }
            if (!prev) break;
            if (!isInsideNestedArticle(prev, postEl) && isValidSummaryContainer(prev)) {
              const hasControl = Boolean(prev.querySelector('[role="button"], [role="link"], button, [tabindex="0"], img, svg, i'));
              if (hasControl) return prev;
            }
            prev = prev.previousElementSibling || null;
          }
          cur = cur.parentElement;
        }
      }
    } catch (_) {
      // Layout lookup must never abort post/comment extraction
    }
    return null;
  }

  function nodesHas(list, node) {
    for (let i = 0; i < list.length; i++) {
      if (list[i] === node) return true;
    }
    return false;
  }

  function extractReactionsSummary(postEl, reactMeta) {
    let totalText = '';
    let label = '';
    let commentsCountText = '';
    let sharesCountText = '';
    const domBreakdown = {};
    const reactionNodes = [];

    const addBreakdown = (rawType, rawCount) => {
      const type = normalizeReactionLabel(rawType);
      const count = String(rawCount || '')
        .replace(/[^\d.,KMB]/gi, '')
        .replace(/^[.,]+|[.,]+$/g, '');
      if (type && count && !domBreakdown[type]) domBreakdown[type] = count;
    };

    const ariaNodes = Array.from(postEl.querySelectorAll('[aria-label], [aria-labelledby]'));
    for (const node of ariaNodes) {
      if (isInsideNestedArticle(node, postEl) || isInsideCommentRegion(node, postEl)) continue;
      const aria = getElementAriaText(node);
      if (!aria) continue;

      const typedMatches = aria.matchAll(/\b(Like|Love|Care|Support|Haha|Wow|Sad|Angry)\s*:\s*(\d[\d.,KMB]*)/gi);
      for (const m of typedMatches) addBreakdown(m[1], m[2]);
      const reactedWith = aria.matchAll(/(\d[\d.,KMB]*)\s+people\s+(?:who\s+)?reacted\s+with\s+(Like|Love|Care|Support|Haha|Wow|Sad|Angry)/gi);
      for (const m of reactedWith) addBreakdown(m[2], m[1]);

      if (CONFIG.labels.reactorTriggerAria.test(aria) && !CONFIG.labels.avoidActionText.test(aria)) {
        reactionNodes.push(node);
        if (!label) label = aria;
        const txt = getCleanVisibleText(node, { fast: true }).trim();
        if (txt && !totalText && isCompactCountText(txt)) {
          totalText = txt;
        }
        if (!totalText) {
          const countInAria = aria.match(/\b(\d[\d.,KMB]*)\b/);
          if (countInAria && /\b(?:react|reaction|reactions|others?)\b/i.test(aria)) {
            totalText = countInAria[1];
          }
        }
      }
      if (!commentsCountText && /\bcomments?\b/i.test(aria) && /\d/.test(aria) && !/react|share/i.test(aria)) {
        commentsCountText = aria;
      }
      if (!sharesCountText && /\bshares?\b/i.test(aria) && /\d/.test(aria) && !/comment|react/i.test(aria)) {
        sharesCountText = aria;
      }
    }

    const summaryRow = findFeedbackSummaryRow(postEl, reactionNodes);
    if (summaryRow) {
      const controlSelector = '[role="button"], [role="link"], button, span[role="button"], a[role="button"], [tabindex]';
      const rawControls = Array.from(summaryRow.querySelectorAll(controlSelector)).filter((el) => {
        if (!isElementVisible(el)) return false;
        if (isInsideNestedArticle(el, postEl)) return false;
        if (el.closest('[role="toolbar"]') && !summaryRow.contains(el.closest('[role="toolbar"]'))) return false;
        // Keep only the outermost clickable control to avoid duplicate nested spans.
        const parentCtrl = el.parentElement && el.parentElement.closest(controlSelector);
        if (parentCtrl && summaryRow.contains(parentCtrl) && parentCtrl !== el) return false;
        return true;
      });

      const controls = [];
      for (const el of rawControls) {
        const txt = getCleanVisibleText(el, { fast: true }).trim();
        if (!txt || txt.length > 140) continue;
        const firstLine = txt.split('\n')[0].trim();
        if (!/\d/.test(firstLine)) continue;
        const aria = getElementAriaText(el);
        const desc = getDescendantAriaSignal(el);
        const blob = `${firstLine} ${aria} ${desc}`;
        const textHasComment = /\bcomments?\b/i.test(firstLine);
        const textHasShare = /\bshares?\b/i.test(firstLine);
        const ariaHasComment = /\bcomments?\b/i.test(aria) || /\bcomments?\b/i.test(desc);
        const ariaHasShare = /\bshares?\b/i.test(aria) || /\bshares?\b/i.test(desc);
        const reactionSignal =
          /\breact/i.test(blob) ||
          /\b(?:like|love|care|support|haha|wow|sad|angry)\b/i.test(aria) ||
          /\b(?:like|love|care|support|haha|wow|sad|angry)\b/i.test(desc) ||
          /\breactions?\b/i.test(firstLine) ||
          /\band\s+\d/i.test(firstLine);

        let kind = '';
        if (textHasComment || (ariaHasComment && !textHasShare && !ariaHasShare)) kind = 'comments';
        else if (textHasShare || (ariaHasShare && !textHasComment && !ariaHasComment)) kind = 'shares';
        else if (reactionSignal) kind = 'reactions';
        else if (/^\d[\d.,KMB]*$/i.test(firstLine)) kind = 'bare';

        controls.push({ el, firstLine, aria, desc, blob, kind });
      }

      const pickFirst = (kind) => controls.find((c) => c.kind === kind);
      const reactionCtrl = pickFirst('reactions');
      const commentCtrl = pickFirst('comments');
      const shareCtrl = pickFirst('shares');

      if (!totalText && reactionCtrl) {
        totalText = reactionCtrl.firstLine;
      }
      if (!commentsCountText && commentCtrl) {
        commentsCountText = /\bcomments?\b/i.test(commentCtrl.firstLine)
          ? commentCtrl.firstLine
          : `${commentCtrl.firstLine} comments`;
      }
      if (!sharesCountText && shareCtrl) {
        sharesCountText = /\bshares?\b/i.test(shareCtrl.firstLine)
          ? shareCtrl.firstLine
          : `${shareCtrl.firstLine} shares`;
      }

      // Bare numeric controls appear left-to-right as reactions, comments, shares.
      const bare = controls.filter((c) => c.kind === 'bare');
      const missingSlots = [];
      if (!totalText) missingSlots.push('reactions');
      if (!commentsCountText) missingSlots.push('comments');
      if (!sharesCountText) missingSlots.push('shares');
      for (let i = 0; i < bare.length && i < missingSlots.length; i++) {
        const slot = missingSlots[i];
        const val = bare[i].firstLine;
        if (slot === 'reactions' && !totalText) totalText = val;
        else if (slot === 'comments' && !commentsCountText) commentsCountText = `${val} comments`;
        else if (slot === 'shares' && !sharesCountText) sharesCountText = `${val} shares`;
      }
    }

    // Fallback for real Facebook markup where the reaction count text sits in a
    // plain span/div without role=button or a comment/share label on the wrapper.
    if (!totalText) {
      const scopes = [];
      const addScope = (node) => {
        if (!node || nodesHas(scopes, node) || node === postEl) return;
        if (isInsideNestedArticle(node, postEl) || isInsideCommentRegion(node, postEl)) return;
        if (node.querySelector && node.querySelector('[role="toolbar"]')) return;
        scopes.push(node);
      };
      if (summaryRow) addScope(summaryRow);
      for (const rn of reactionNodes.slice(0, 4)) {
        let cur = rn && rn.parentElement;
        for (let up = 0; up < 3 && cur && cur !== postEl; up++) {
          addScope(cur);
          cur = cur.parentElement;
        }
      }
      for (const scope of scopes) {
        if (!scope || typeof scope.querySelectorAll !== 'function') continue;
        const nodes = Array.from(scope.querySelectorAll('span, div, a, b, strong, [role="button"], [role="link"]'));
        for (const node of nodes) {
          const txt = getCleanVisibleText(node, { fast: true }).trim();
          if (!txt || txt.length > 70 || !/\d/.test(txt)) continue;
          if (/\bcomments?\b|\bshares?\b/i.test(txt)) continue;
          const aria = getElementAriaText(node);
          const desc = getDescendantAriaSignal(node);
          if (/\bcomments?\b|\bshares?\b/i.test(`${aria} ${desc}`)) continue;
          if (
            /^\d[\d.,KMB]*$/.test(txt) ||
            /\band\s+\d[\d.,KMB]*\s+others?\b/i.test(txt) ||
            /^\d[\d.,KMB]*\s+reactions?$/i.test(txt)
          ) {
            totalText = txt;
            break;
          }
        }
        if (totalText) break;
      }
    }

    if (!totalText) {
      const toolbars = Array.from(postEl.querySelectorAll('[role="toolbar"]'));
      for (const tb of toolbars) {
        if (isInsideNestedArticle(tb, postEl)) continue;
        const btns = Array.from(tb.querySelectorAll('[role="button"], span'));
        for (const b of btns) {
          if (isActionButtonToAvoid(b)) continue;
          const txt = getCleanVisibleText(b, { fast: true }).trim();
          if (isCompactCountText(txt)) {
            totalText = txt;
            break;
          }
        }
        if (totalText) break;
      }
    }

    const candidates = Array.from(postEl.querySelectorAll('[role="button"], [role="link"], span, a'));
    for (const el of candidates) {
      if (isInsideNestedArticle(el, postEl) || isInsideCommentRegion(el, postEl)) continue;
      const txt = getCleanVisibleText(el, { fast: true }).trim();
      if (!txt || txt.length > 90) continue;
      if (!totalText && (/\band\s+\d[\d.,KMB]*\s+others?\b/i.test(txt) || /^\d[\d.,KMB]*\s+reactions?$/i.test(txt)) && !el.closest('[role="toolbar"]')) {
        totalText = txt;
      } else if (!commentsCountText && /^\d[\d.,KMB]*\s+comments?$/i.test(txt)) {
        commentsCountText = txt;
      } else if (!sharesCountText && /^\d[\d.,KMB]*\s+shares?$/i.test(txt)) {
        sharesCountText = txt;
      }
    }

    if (!totalText && label) {
      const m = label.match(/(\d[\d.,KMB]*)/i);
      if (m) totalText = m[1];
    }

    // If only per-reaction typed labels were available ("Like: 20, Love: 5"), sum them.
    if (!totalText) {
      const breakdownValues = Object.values(domBreakdown)
        .map((v) => parseCompactNumber(String(v)))
        .filter((n) => typeof n === 'number' && n > 0);
      if (breakdownValues.length > 0) {
        totalText = String(breakdownValues.reduce((a, b) => a + b, 0));
      }
    }

    if (!totalText && typeof reactMeta?.reactionCount === 'number' && reactMeta.reactionCount > 0) {
      totalText = String(reactMeta.reactionCount);
    }
    if (!commentsCountText && typeof reactMeta?.commentCount === 'number' && reactMeta.commentCount > 0) {
      commentsCountText = `${reactMeta.commentCount} comments`;
    }
    if (!sharesCountText && typeof reactMeta?.shareCount === 'number' && reactMeta.shareCount > 0) {
      sharesCountText = `${reactMeta.shareCount} shares`;
    }

    const mergedBreakdown = Object.assign({}, domBreakdown, reactMeta?.breakdown || {});
    return {
      totalText,
      label,
      breakdown: mergedBreakdown,
      commentsCountText,
      sharesCountText,
      reactionCountNumeric: reactMeta?.reactionCount ?? parseCompactNumber(totalText || label),
      commentCountNumeric: reactMeta?.commentCount ?? parseCompactNumber(commentsCountText),
      shareCountNumeric: reactMeta?.shareCount ?? parseCompactNumber(sharesCountText),
    };
  }

  // ===========================================================================
  // COMMENTS & REPLIES EXTRACTION
  // ===========================================================================
  function findCommentExpansionTriggers(postEl, summary) {
    if (!postEl || isReelFeedPost(postEl)) return [];
    const results = [];
    const seen = new Set();
    const pushTrigger = (el) => {
      if (!el || seen.has(el)) return;
      // Avoid clicking both a wrapper and a descendant of the same control.
      for (const existing of results) {
        if (existing === el || existing.contains(el) || el.contains(existing)) return;
      }
      seen.add(el);
      results.push(el);
    };

    const buttons = Array.from(
      postEl.querySelectorAll('[role="button"], button, a[role="button"], span[role="button"], [role="link"], [tabindex="0"]')
    );
    const baseOk = (btn) => {
      if (!btn || !btn.isConnected) return false;
      if (isInsideNestedArticle(btn, postEl)) return false;
      if (!isElementVisible(btn)) return false;
      if (getNavigatingAnchor(btn)) return false;
      if (btn.closest('[contenteditable="true"]')) return false;
      return true;
    };
    const readLabel = (btn) => {
      const own = (btn.getAttribute('aria-label') || btn.getAttribute('title') || resolveAriaLabelledByText(btn) || '').trim();
      if (own) return own;
      const inner = btn.querySelector('[aria-label], [title]');
      return inner ? (inner.getAttribute('aria-label') || inner.getAttribute('title') || '').trim() : '';
    };
    const readSignal = (btn) => {
      const selfClass = (btn.getAttribute('class') || '').slice(0, 200);
      return `${readLabel(btn)} ${selfClass} ${getDescendantAriaSignal(btn)}`.trim();
    };
    const looksShare = (blob) => /\b(?:share|shares|send|sent)\b/i.test(blob);
    const looksReaction = (blob) => /\b(?:react|reaction|reactions|reacted|like|love|care|support|haha|wow|sad|angry)\b/i.test(blob);
    const looksComment = (blob) => /\b(?:comment|comments)\b/i.test(blob);

    const commentCountDigits =
      summary && typeof summary.commentCountNumeric === 'number' && summary.commentCountNumeric > 0
        ? String(summary.commentCountNumeric)
        : '';
    const compactDigits = (str) => {
      const m = String(str || '').match(/\d[\d.,]*/);
      return m ? m[0].replace(/[.,]/g, '') : '';
    };

    try {
      // 1. Explicit comment count or "View ... comments" controls.
      for (const btn of buttons) {
        const rawHint = `${btn.textContent || ''} ${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''}`;
        if (!/comment/i.test(rawHint) && !btn.hasAttribute('aria-labelledby')) continue;
        if (!baseOk(btn) || !isSafeNavigationlessButton(btn)) continue;
        const txt = getCleanVisibleText(btn, { fast: true }).trim();
        const firstLine = txt.split('\n')[0].trim();
        const aria = readLabel(btn);
        if (
          CONFIG.labels.commentCountButton.test(firstLine) ||
          CONFIG.labels.moreComments.test(firstLine) ||
          CONFIG.labels.moreComments.test(txt) ||
          CONFIG.labels.commentCountAria.test(aria) ||
          CONFIG.labels.moreComments.test(aria) ||
          (/\bcomments?\b/i.test(aria) && /\d/.test(aria) && !/react|share/i.test(aria))
        ) {
          pushTrigger(btn);
        }
      }

      // 2. Numeric count pills, including the new UI where the visible text is just "91"
      //    and the meaning lives in aria-label, a nested icon, class names, or the metric order.
      const scoredNumeric = [];
      for (const btn of buttons) {
        const rawNum = (btn.textContent || '').trim();
        if (!/\d/.test(rawNum)) continue;
        if (!baseOk(btn) || !isSafeNavigationlessButton(btn)) continue;
        const txt = getCleanVisibleText(btn, { fast: true }).trim();
        if (!/^\d[\d.,KMB]*$/.test(txt)) continue;
        const aria = readLabel(btn);
        const blob = readSignal(btn);
        if ((looksShare(blob) || looksReaction(blob)) && !looksComment(blob)) continue;
        let score = 0;
        if (looksComment(blob)) score += 5;
        if (looksShare(blob)) score -= 6;
        if (looksReaction(blob) && !looksComment(blob)) score -= 5;
        if (commentCountDigits && compactDigits(txt) === commentCountDigits && compactDigits(commentCountDigits) === commentCountDigits) {
          score += 4;
        }
        if (summary && summary.commentCountNumeric === parseCompactNumber(txt)) score += 4;
        if (score > 0) scoredNumeric.push({ btn, score });
      }
      scoredNumeric.sort((a, b) => b.score - a.score);
      for (const item of scoredNumeric) pushTrigger(item.btn);

      // 3. Structural fallback: in the feedback summary row the numeric metrics are ordered
      //    [reactions, comments, shares]. Never guess Share or reaction counts as comments.
      try {
        const row = findFeedbackSummaryRow(postEl, []);
        if (row) {
          const controlSelector = '[role="button"], [role="link"], button, span[role="button"], a[role="button"], [tabindex="0"]';
          const rowNumeric = Array.from(row.querySelectorAll(controlSelector)).filter((btn) => {
            if (!/\d/.test((btn.textContent || '').trim())) return false;
            if (!baseOk(btn) || !isSafeNavigationlessButton(btn)) return false;
            if (!/^\d[\d.,KMB]*$/.test(getCleanVisibleText(btn, { fast: true }).trim())) return false;
            const parentCtrl = btn.parentElement && btn.parentElement.closest(controlSelector);
            if (parentCtrl && row.contains(parentCtrl) && parentCtrl !== btn) return false;
            const blob = readSignal(btn);
            if (looksShare(blob)) return false;
            return true;
          });
          // Deduplicate nested controls while preserving order.
          const uniqueRowNumeric = [];
          for (const b of rowNumeric) {
            if (!uniqueRowNumeric.some((u) => u === b || u.contains(b) || b.contains(u))) uniqueRowNumeric.push(b);
          }
          const explicitlyComments = uniqueRowNumeric.filter((b) => looksComment(readSignal(b)));
          if (explicitlyComments.length > 0) {
            pushTrigger(explicitlyComments[0]);
          } else if (commentCountDigits) {
            const exact = uniqueRowNumeric.find((b) => compactDigits(getCleanVisibleText(b).trim()) === commentCountDigits);
            if (exact) pushTrigger(exact);
          }
          const hasCommentSignal =
            uniqueRowNumeric.length >= 3 ||
            Boolean(summary && ((summary.commentCountNumeric || 0) > 0 || summary.commentsCountText));
          if (uniqueRowNumeric.length >= 3 && hasCommentSignal) {
            pushTrigger(uniqueRowNumeric[1]);
          } else if (uniqueRowNumeric.length === 2 && hasCommentSignal) {
            const firstBlob = readSignal(uniqueRowNumeric[0]);
            const secondBlob = readSignal(uniqueRowNumeric[1]);
            const firstIsReaction = looksReaction(firstBlob) || !looksComment(firstBlob);
            if (firstIsReaction && !looksReaction(secondBlob)) pushTrigger(uniqueRowNumeric[1]);
            else if (looksComment(secondBlob)) pushTrigger(uniqueRowNumeric[1]);
          } else if (uniqueRowNumeric.length === 1 && hasCommentSignal) {
            const onlyBlob = readSignal(uniqueRowNumeric[0]);
            if (looksComment(onlyBlob) || (commentCountDigits && compactDigits(getCleanVisibleText(uniqueRowNumeric[0]).trim()) === commentCountDigits)) {
              pushTrigger(uniqueRowNumeric[0]);
            }
          }
        }
      } catch (_) {
        // Ignore layout lookup errors and fall through to the Comment action button.
      }

      // 4. Fallback: the "Comment" action button in the post toolbar opens/loads comments.
      for (const btn of buttons) {
        const rawHint = `${btn.textContent || ''} ${btn.getAttribute('aria-label') || ''}`;
        if (!/comment/i.test(rawHint)) continue;
        if (!baseOk(btn)) continue;
        const txt = getCleanVisibleText(btn, { fast: true }).trim();
        const aria = readLabel(btn);
        if (/^(?:comment|comments)$/i.test(txt) || /^(?:comment|write a comment|leave a comment|view comments?)$/i.test(aria)) {
          pushTrigger(btn);
        }
      }
    } catch (_) {
      // Never let trigger discovery throw and abort a post.
    }

    return results;
  }

  function findCommentExpansionTrigger(postEl, summary) {
    try {
      return findCommentExpansionTriggers(postEl, summary)[0] || null;
    } catch (_) {
      return null;
    }
  }

  async function switchCommentsFilterToAll(scopeEl) {
    if (!CONFIG.switchCommentsToAll || !scopeEl) return;

    const findFilterText = (el) => {
      const txt = getCleanVisibleText(el, { fast: true }).trim().split('\n')[0].trim();
      const aria = (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
      if (CONFIG.labels.commentFilterButton.test(txt)) return txt;
      if (/comment/i.test(aria) && /(?:filter|sort|relevant|newest|all comments)/i.test(aria)) return aria;
      return '';
    };

    const filterBtn = Array.from(
      scopeEl.querySelectorAll('[role="button"], button, [role="combobox"], [role="tab"], [aria-haspopup]')
    ).find((btn) => {
      const rawHint = `${btn.textContent || ''} ${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''}`;
      if (!/(?:relevant|newest|top comments|all comments|sort|filter)/i.test(rawHint)) return false;
      if (!isElementVisible(btn)) return false;
      if (!isSafeNavigationlessButton(btn)) return false;
      return Boolean(findFilterText(btn));
    });

    if (!filterBtn) return;
    const currentFilter = findFilterText(filterBtn);
    if (CONFIG.labels.allCommentsMenuItem.test(currentFilter)) return;
    await safeClick(filterBtn);
    await cancellableSleep(scaledMs(450));

    const allCommentsItem = await waitForCondition(
      () => {
        const items = Array.from(
          document.querySelectorAll(
            '[role="menuitem"], [role="menuitemradio"], [role="option"], [role="radio"], [role="menu"] [role="button"], [role="listbox"] [role="button"], [role="menu"] [role="link"], [role="listbox"] [role="link"], [role="dialog"] [role="button"], [role="dialog"] [role="menuitem"]'
          )
        );
        for (const item of items) {
          if (item === filterBtn) continue;
          const rawHint = `${item.textContent || ''} ${item.getAttribute('aria-label') || ''}`.trim();
          if (!/^all(?:\s+comments)?\b|\ball\s+comments\b/i.test(rawHint)) continue;
          if (!isElementVisible(item)) continue;
          const txt = getCleanVisibleText(item, { fast: true }).trim();
          const firstLine = txt.split('\n')[0].trim();
          const aria = (item.getAttribute('aria-label') || '').trim();
          if (
            CONFIG.labels.allCommentsMenuItem.test(firstLine) ||
            CONFIG.labels.allCommentsMenuItem.test(txt) ||
            CONFIG.labels.allCommentsMenuItem.test(aria)
          ) {
            return item;
          }
        }
        return null;
      },
      { timeoutMs: scaledMs(3000), intervalMs: 120 }
    );

    if (allCommentsItem) {
      await safeClick(allCommentsItem, { allowActionButton: true, usePointerSequence: true });
      await cancellableSleep(scaledMs(600));
      await waitForNetworkSettled(scopeEl, scaledMs(12000));
      const scopeLooksDialog =
        scopeEl.getAttribute &&
        (scopeEl.getAttribute('role') === 'dialog' || scopeEl.getAttribute('aria-modal') === 'true');
      if (!scopeLooksDialog) {
        await waitForNetworkSettled(document.body, scaledMs(4000));
      }
    } else {
      try {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      } catch (_) {
        // Ignore
      }
      await cancellableSleep(200);
    }
  }

  function findCommentScrollContainer(scopeEl) {
    if (!scopeEl) return null;
    const candidates = [scopeEl, ...scopeEl.querySelectorAll('div, ul')];
    let bestCommentScroller = null;
    let bestCommentOverflow = 0;

    for (const el of candidates) {
      // Cheap rejection first: avoid computed-style/visibility work for the
      // thousands of non-scrolling divs inside a comment dialog.
      const diff = (el.scrollHeight || 0) - (el.clientHeight || 0);
      if (diff <= 5) continue;
      if (el.closest && el.closest('[role="tablist"], [role="tab"]')) continue;
      const overflowY = getComputedStyleSafe(el).overflowY || '';
      if (overflowY === 'hidden' || overflowY === 'clip') continue;
      if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'overlay' && !TEST_MODE) continue;
      if (!isElementVisible(el)) continue;
      const hasCommentContent = Boolean(
        el.querySelector('[role="article"], [aria-label^="Comment by"], [aria-label^="Reply by"], [contenteditable="true"]')
      );
      if (hasCommentContent) {
        if (diff > bestCommentOverflow) {
          bestCommentOverflow = diff;
          bestCommentScroller = el;
        }
      }
    }
    return bestCommentScroller || findScrollableContainer(scopeEl, 5);
  }

  function countCommentsInScope(scopeEl, rootPostEl) {
    if (!scopeEl) return 0;
    const mainArt = rootPostEl ? getMainPostArticle(rootPostEl) : null;
    let count = 0;
    const arts = scopeEl.querySelectorAll('[role="article"]');
    for (const a of arts) {
      if (a === rootPostEl || a === mainArt) continue;
      if (rootPostEl ? isCommentLikeArticle(a, rootPostEl) : isCommentLikeArticle(a, null) || /^(?:comment|reply)\b/i.test(a.getAttribute('aria-label') || '')) {
        count++;
      }
    }
    if (count === 0) {
      count = scopeEl.querySelectorAll('[aria-label^="Comment by"], [aria-label^="Reply by"], [aria-label^="comment by"], [aria-label^="reply by"]').length;
    }
    return count;
  }

  async function expandCommentsInScope(scopeEl, isDialog, initialTrigger, rootPostEl) {
    const seeMoreClicked = new WeakSet();
    const clickHistory = new WeakMap();
    const summaryRowEl = rootPostEl ? findFeedbackSummaryRow(rootPostEl, []) : null;
    let clicks = 0;
    let stagnantRounds = 0;
    let stagnantScrolls = 0;
    let emptySpinnerChecks = 0;
    let harvestedComments = [];
    let lastHarvestSig = '';
    let cachedDialogScroller = null;

    const contentSignature = () => {
      const arts = scopeEl.querySelectorAll('[role="article"]').length;
      const labeled = scopeEl.querySelectorAll('[aria-label^="Comment by"], [aria-label^="Reply by"], [aria-label^="comment by"], [aria-label^="reply by"]').length;
      const imgs = scopeEl.getElementsByTagName ? scopeEl.getElementsByTagName('img').length : 0;
      const len = (scopeEl.textContent || '').length;
      return `${arts}:${labeled}:${imgs}:${len}`;
    };

    const harvestNow = (force) => {
      try {
        const sig = contentSignature();
        // Re-parsing the entire comment tree every scroll/click is expensive and
        // redundant when nothing in the DOM changed.
        if (!force && sig === lastHarvestSig) return;
        lastHarvestSig = sig;
        const snapshot = extractCommentsTree(scopeEl, rootPostEl);
        if (snapshot.length > 0) {
          harvestedComments = mergeCommentLists(harvestedComments, snapshot);
        }
      } catch (_) { }
    };

    harvestNow(true);

    while (clicks < CONFIG.maxCommentExpandClicksPerPost && !state.stopped) {
      await waitWhilePaused();
      if (state.stopped) break;

      const buttons = Array.from(scopeEl.querySelectorAll('[role="button"], button, [role="link"], [tabindex="0"]'));
      const nextBtn = buttons.find((btn) => {
        // Cheap prefilter before visibility/layout and recursive text walks.
        const rawHint = `${btn.textContent || ''} ${btn.getAttribute('aria-label') || ''}`;
        if (!/(?:comment|repl|see more|show more|view|load)/i.test(rawHint)) return false;
        if (!isElementVisible(btn)) return false;
        if (!isSafeNavigationlessButton(btn)) return false;
        if (!isDialog && summaryRowEl && summaryRowEl.contains(btn)) return false;
        if (!isDialog && btn === initialTrigger && btn.closest('[role="toolbar"]')) return false;

        const txt = getCleanVisibleText(btn, { fast: true }).trim();
        const firstLine = txt.split('\n')[0].trim();
        const aria = (btn.getAttribute('aria-label') || '').trim();
        const candidateStr = firstLine || txt || aria;
        if (!candidateStr || candidateStr.length > 110) return false;

        const isSeeMore = CONFIG.expandSeeMore && CONFIG.labels.seeMore.test(firstLine) &&
          Boolean(btn.closest('[role="article"], [aria-label^="Comment by"], [aria-label^="Reply by"]'));

        if (isSeeMore) {
          return !seeMoreClicked.has(btn);
        }

        const isMoreComments =
          CONFIG.labels.moreComments.test(firstLine) ||
          CONFIG.labels.moreComments.test(txt) ||
          CONFIG.labels.moreComments.test(aria);
        const isMoreReplies =
          CONFIG.fetchCommentReplies &&
          (CONFIG.labels.moreReplies.test(firstLine) ||
            CONFIG.labels.moreReplies.test(txt) ||
            CONFIG.labels.moreReplies.test(aria));

        if (!isMoreComments && !isMoreReplies) return false;

        const hist = clickHistory.get(btn);
        if (hist && hist.stagnantCount >= 2 && hist.lastLabel === candidateStr) {
          return false;
        }
        return true;
      });

      if (nextBtn) {
        const btnLabel = (getCleanVisibleText(nextBtn, { fast: true }).trim().split('\n')[0] || nextBtn.getAttribute('aria-label') || '').trim();
        if (CONFIG.labels.seeMore.test(btnLabel) && nextBtn.closest('[role="article"], [aria-label^="Comment by"], [aria-label^="Reply by"]')) {
          seeMoreClicked.add(nextBtn);
        }
        clicks++;
        const beforeSig = contentSignature();

        await safeClick(nextBtn, { allowActionButton: true, usePointerSequence: true });
        await cancellableSleep(scaledMs(CONFIG.actionDelayMs));
        await waitForCondition(() => contentSignature() !== beforeSig, {
          timeoutMs: scaledMs(3500),
          intervalMs: 120,
        });
        await waitForNetworkSettled(scopeEl, scaledMs(15000));
        if (!isDialog) {
          await waitForNetworkSettled(document.body, scaledMs(3000));
        }
        harvestNow();

        const afterSig = contentSignature();
        const prevHist = clickHistory.get(nextBtn) || { lastLabel: '', stagnantCount: 0 };
        if (afterSig === beforeSig) {
          clickHistory.set(nextBtn, { lastLabel: btnLabel, stagnantCount: prevHist.stagnantCount + 1 });
          stagnantRounds++;
          if (stagnantRounds >= 3) break;
        } else {
          clickHistory.set(nextBtn, { lastLabel: btnLabel, stagnantCount: 0 });
          stagnantRounds = 0;
          stagnantScrolls = 0;
          emptySpinnerChecks = 0;
        }
        continue;
      }

      if (isDialog) {
        const dialogScroller = cachedDialogScroller && cachedDialogScroller.isConnected
          ? cachedDialogScroller
          : (cachedDialogScroller = findCommentScrollContainer(scopeEl));
        if (!dialogScroller) {
          // Some dialogs use document scrolling; avoid scanning the whole body DOM.
          const docScroller = document.scrollingElement || document.documentElement;
          const fallbackScroller =
            docScroller && (docScroller.scrollHeight || 0) - (docScroller.clientHeight || 0) > 20 ? docScroller : null;
          if (fallbackScroller) {
            const before = contentSignature();
            const prevTop = fallbackScroller.scrollTop;
            const prevHeight = fallbackScroller.scrollHeight;
            fallbackScroller.scrollTop = Math.min(prevHeight, prevTop + Math.max(400, fallbackScroller.clientHeight * 0.85));
            try { fallbackScroller.dispatchEvent(new Event('scroll', { bubbles: true })); } catch (_) { }
            try { document.dispatchEvent(new Event('scroll', { bubbles: true })); } catch (_) { }
            await cancellableSleep(scaledMs(350));
            await waitForNetworkSettled(scopeEl, scaledMs(5000));
            harvestNow();
            if (contentSignature() !== before || fallbackScroller.scrollHeight > prevHeight + 20) {
              stagnantScrolls = 0;
              continue;
            }
          }
          if ((isSpinnerVisible(scopeEl) || state.activeGraphqlRequests > 0) && emptySpinnerChecks < 4) {
            emptySpinnerChecks++;
            await waitForNetworkSettled(scopeEl, scaledMs(6000));
            harvestNow();
            continue;
          }
          // Last attempt: fire scroll events on the dialog itself for lazy loaders
          // that listen on the dialog/document rather than an inner overflow node.
          const beforeSig = contentSignature();
          try {
            scopeEl.dispatchEvent(new Event('scroll', { bubbles: true }));
            document.dispatchEvent(new Event('scroll', { bubbles: true }));
            scopeEl.scrollTop = (scopeEl.scrollHeight || 0);
          } catch (_) { }
          await cancellableSleep(scaledMs(350));
          await waitForNetworkSettled(scopeEl, scaledMs(4000));
          harvestNow();
          if (contentSignature() !== beforeSig && emptySpinnerChecks < 4) {
            emptySpinnerChecks++;
            continue;
          }
          break;
        }
        const beforeSig = contentSignature();
        const prevTop = dialogScroller.scrollTop;
        const prevHeight = dialogScroller.scrollHeight;
        const maxTop = Math.max(0, prevHeight - dialogScroller.clientHeight);

        if (prevTop < maxTop - 10) {
          dialogScroller.scrollTop = Math.min(maxTop, prevTop + Math.max(400, dialogScroller.clientHeight * 0.85));
        } else {
          // At the bottom: nudge to wake lazy loading, then jump to the end.
          dialogScroller.scrollTop = Math.max(0, maxTop - 400);
          await cancellableSleep(scaledMs(150));
          dialogScroller.scrollTop = dialogScroller.scrollHeight;
        }
        if (typeof dialogScroller.dispatchEvent === 'function') {
          try {
            dialogScroller.dispatchEvent(new Event('scroll', { bubbles: true }));
          } catch (_) {
            // Ignore
          }
        }
        const commentEls = dialogScroller.querySelectorAll('[role="article"], [aria-label^="Comment by"], [aria-label^="Reply by"]');
        const lastCommentEl = commentEls[commentEls.length - 1];
        if (lastCommentEl && typeof lastCommentEl.scrollIntoView === 'function') {
          try {
            lastCommentEl.scrollIntoView({ behavior: 'auto', block: 'end' });
          } catch (_) { }
        }
        await cancellableSleep(scaledMs(400));
        await waitForCondition(
          () => contentSignature() !== beforeSig || dialogScroller.scrollHeight > prevHeight + 20,
          { timeoutMs: scaledMs(2600), intervalMs: 150 }
        );
        await waitForNetworkSettled(scopeEl, scaledMs(6000));
        harvestNow();
        if (contentSignature() === beforeSig && dialogScroller.scrollHeight <= prevHeight + 20) {
          stagnantScrolls++;
          if (stagnantScrolls >= 3) break;
        } else {
          stagnantScrolls = 0;
          stagnantRounds = 0;
        }
        continue;
      }

      if ((isSpinnerVisible(scopeEl) || state.activeGraphqlRequests > 0) && emptySpinnerChecks < 4) {
        emptySpinnerChecks++;
        await waitForNetworkSettled(scopeEl, scaledMs(6000));
        harvestNow();
        continue;
      }

      break;
    }

    harvestNow();
    return harvestedComments;
  }

  function parseSingleCommentArticle(commentEl) {
    let authorName = '';
    let authorUrl = '';
    let timestamp = '';
    let commentUrl = '';
    let reactionsCountText = '';

    const selfAria = (commentEl.getAttribute('aria-label') || '').trim();
    const isReply = /^reply\b/i.test(selfAria);

    const belongsToComment = (node) => {
      let cur = node;
      while (cur && cur !== commentEl) {
        if (cur !== node && cur.getAttribute) {
          const aria = (cur.getAttribute('aria-label') || '').trim();
          if (/^(?:comment|reply)\b/i.test(aria) || cur.getAttribute('role') === 'article') return false;
        }
        cur = cur.parentElement;
      }
      return cur === commentEl;
    };

    const links = Array.from(commentEl.querySelectorAll('a[href], [role="link"]')).filter(belongsToComment);

    // Prefer an explicit permalink/comment link for the timestamp.
    for (const a of links) {
      const rawHref = a.getAttribute('href') || '';
      const norm = rawHref ? normalizeFacebookUrl(rawHref) : '';
      const txt = getCleanVisibleText(a, { fast: true }).trim();
      const aria = (a.getAttribute('aria-label') || '').trim();
      if (!timestamp && (TIMESTAMP_REGEX.test(txt) || TIMESTAMP_REGEX.test(aria) || /[?&](?:comment_id|reply_comment_id)=/i.test(norm)) && norm && /[?&](?:comment_id|reply_comment_id)=/i.test(norm)) {
        timestamp = txt || aria;
        commentUrl = norm;
      }
    }

    for (const a of links) {
      const rawHref = a.getAttribute('href') || '';
      const norm = rawHref ? normalizeFacebookUrl(rawHref) : '';
      const txt = getCleanVisibleText(a, { fast: true }).trim();
      const aria = (a.getAttribute('aria-label') || '').trim();
      if (!txt) continue;

      if (!authorName && !TIMESTAMP_REGEX.test(txt) && !TIMESTAMP_REGEX.test(aria) && !/[?&](?:comment_id|reply_comment_id)=/i.test(norm)) {
        authorName = txt;
        authorUrl = norm || '';
        continue;
      }
      if (!timestamp && (TIMESTAMP_REGEX.test(txt) || TIMESTAMP_REGEX.test(aria) || /[?&](?:comment_id|reply_comment_id)=/i.test(norm))) {
        timestamp = txt || aria;
        if (norm) commentUrl = norm;
      }
    }

    if (!authorName) {
      const ariaMatch = selfAria.match(
        /^(?:comment|reply)\s+by\s+(.+?)(?:\s+(?:\d+\s*(?:s|m|h|d|w|mo|y|sec|secs|min|mins|second|seconds|hour|hours|day|days|week|weeks|month|months|year|years)(?:\s+ago)?|just now|yesterday\b.*|on\s+|at\s+)|$)/i
      );
      if (ariaMatch && ariaMatch[1]) {
        authorName = ariaMatch[1].trim();
      }
    }
    if (!timestamp && selfAria) {
      const ariaTime = selfAria.match(
        /\b(just now|yesterday\b[^,;]*|\d+\s*(?:s|m|h|d|w|mo|y|sec|secs|min|mins|second|seconds|hour|hours|day|days|week|weeks|month|months|year|years)(?:\s+ago)?)\b/i
      );
      if (ariaTime && ariaTime[1]) timestamp = ariaTime[1].trim();
    }
    if (!authorUrl) {
      const authorLink = links.find((a) => {
        const n = normalizeFacebookUrl(a.getAttribute('href') || '');
        return n && getCleanVisibleText(a, { fast: true }).trim() === authorName;
      });
      if (authorLink) authorUrl = normalizeFacebookUrl(authorLink.getAttribute('href') || '');
    }

    const textParts = [];
    const seen = new Set();
    const skipTextNode = (n) => {
      if (!belongsToComment(n)) return true;
      if (n.closest('[role="button"], button, [role="toolbar"], a[href], [role="link"]')) return true;
      if (n.closest('[contenteditable="true"]')) return true;
      return false;
    };
    const acceptText = (raw) => {
      const t = (raw || '').trim();
      if (!t) return;
      if (t === authorName || t === timestamp) return;
      if (CONFIG.labels.avoidActionText.test(t)) return;
      if (/^(?:like|reply|share|see more|view more|hide|report|edited)$/i.test(t)) return;
      if (/^\d[\d.,KMB]*$/.test(t) && reactionsCountText && t === reactionsCountText) return;
      if (/\b(?:reply|replies)\b/i.test(t) && /^view\s+\d/i.test(t)) return;
      if (!seen.has(t)) {
        seen.add(t);
        textParts.push(t);
      }
    };

    const textNodes = Array.from(commentEl.querySelectorAll('div[dir="auto"], span[dir="auto"]')).filter((n) => !skipTextNode(n));
    for (const n of textNodes) {
      if (n.parentElement && n.parentElement.closest('div[dir="auto"], span[dir="auto"]')) continue;
      acceptText(getCleanVisibleText(n, { fast: true }).trim());
    }

    if (textParts.length === 0) {
      // Fallback for markup without dir="auto": use leaf-ish text containers.
      const fallbackNodes = Array.from(commentEl.querySelectorAll('div, span')).filter((n) => {
        if (skipTextNode(n)) return false;
        if (n.querySelector('div, span[dir="auto"], div[dir="auto"]')) return false;
        return true;
      });
      for (const n of fallbackNodes) acceptText(getCleanVisibleText(n, { fast: true }).trim());
    }

    const ariaButtons = Array.from(commentEl.querySelectorAll('[aria-label], [role="button"]')).filter(belongsToComment);
    for (const b of ariaButtons) {
      if (b.closest('[contenteditable="true"]')) continue;
      const aria = (b.getAttribute('aria-label') || '').trim();
      if (/^comment by\b|^reply by\b/i.test(aria)) continue;
      const txt = getCleanVisibleText(b, { fast: true }).trim();
      const hasReactionWord = /(?:^|\b)(?:reaction|reactions|reacted|like|love|care|support|haha|wow|sad|angry)/i.test(aria);
      const ariaHasNumber = /\b\d[\d.,KMB]*\b/i.test(aria);
      const looksLikeReactionCount =
        /^\d[\d.,KMB]*$/.test(txt) ||
        (hasReactionWord && ariaHasNumber) ||
        /\bpeople\s+(?:who\s+)?reacted\b/i.test(aria);
      if (looksLikeReactionCount) {
        reactionsCountText = txt || (aria.match(/(\d[\d.,KMB]*)/) || [])[1] || aria;
        break;
      }
    }

    const mediaUrls = [];
    const imgs = Array.from(commentEl.querySelectorAll('img')).filter(belongsToComment);
    for (const img of imgs) {
      if (img.closest('h2, h3, h4, [role="button"], button')) continue;
      const src = img.getAttribute('src') || img.src || '';
      if (!src || isSmallAvatarUrl(src)) continue;
      const w = img.naturalWidth || img.width || parseInt(img.getAttribute('width') || '0', 10) || 0;
      if (w > 0 && w <= 48) continue;
      const imgLink = img.closest('a[href]');
      if (imgLink) {
        const linkHref = normalizeFacebookUrl(imgLink.getAttribute('href') || '');
        const linkTxt = getCleanVisibleText(imgLink, { fast: true }).trim();
        if (
          !linkHref ||
          /profile\.php|\/people\/|\/friends|\/followers/i.test(linkHref) ||
          (authorUrl && linkHref === authorUrl) ||
          (authorName && linkTxt === authorName)
        ) {
          continue;
        }
      }
      if (!mediaUrls.includes(src)) mediaUrls.push(src);
    }

    if (!timestamp) {
      const timeNode = Array.from(commentEl.querySelectorAll('[aria-label], [title], time, abbr')).find(belongsToComment);
      if (timeNode) {
        const t = (timeNode.getAttribute('aria-label') || timeNode.getAttribute('title') || getCleanVisibleText(timeNode) || '').trim();
        if (t && (TIMESTAMP_REGEX.test(t) || /\b(?:ago|at|on)\b/i.test(t))) timestamp = t;
      }
    }

    return {
      authorName,
      authorUrl,
      timestamp,
      commentUrl,
      text: textParts.join('\n'),
      reactionsCountText,
      mediaUrls,
      replies: [],
      _isReply: isReply || /^reply\b/i.test(selfAria),
    };
  }

  function extractCommentsTree(scopeEl, rootPostEl) {
    const mainArt = rootPostEl ? getMainPostArticle(rootPostEl) : null;
    const sharedRoot = rootPostEl ? findSharedRoot(rootPostEl) : null;
    let allArticles = Array.from(scopeEl.querySelectorAll('[role="article"]')).filter((art) => {
      if (art === rootPostEl || art === mainArt) return false;
      if (sharedRoot && (art === sharedRoot || sharedRoot.contains(art))) return false;
      if (art.closest('blockquote')) return false;
      return true;
    });

    // If the opened dialog includes the post itself, do not treat it as a comment.
    if (!rootPostEl && allArticles.length > 0) {
      const postCandidate = allArticles.find((art) => {
        if (isCommentLikeArticle(art, null)) return false;
        if (/^(?:comment|reply)\b/i.test(art.getAttribute('aria-label') || '')) return false;
        if (art.querySelector('[data-ad-comet-preview="message"], [data-ad-preview="message"]')) return true;
        const pos = art.getAttribute('aria-posinset');
        if (pos === '1' && Boolean(art.querySelector('[role="toolbar"]')) && art.querySelectorAll('[role="article"]').length > 0) {
          return true;
        }
        return Boolean(art.querySelector('[role="toolbar"]')) && Boolean(art.querySelector('h2, h3, h4')) && !art.querySelector('[aria-label^="Comment by"], [aria-label^="Reply by"]');
      });
      if (postCandidate) {
        allArticles = allArticles.filter((art) => art !== postCandidate);
      }
    }

    // Fallback/supplement for new Facebook markup: comments labeled by aria without role="article".
    const labeled = Array.from(
      scopeEl.querySelectorAll('[aria-label^="Comment by"], [aria-label^="Reply by"], [aria-label^="comment by"], [aria-label^="reply by"]')
    ).filter((el) => {
      const raw = (el.textContent || '').trim();
      if (!raw && !el.querySelector('img')) return false;
      return isElementVisible(el) && getCleanVisibleText(el, { fast: true }).trim().length > 0;
    });
    for (const lc of labeled) {
      if (allArticles.includes(lc)) continue;
      const lcLabel = lc.getAttribute('aria-label') || '';
      if (
        allArticles.some((art) => {
          if (art === lc) return true;
          if (lc.contains(art)) return true;
          // Same the aria-label duplicated on an inner wrapper of the same article.
          if (art.contains(lc) && lcLabel && art.getAttribute('aria-label') === lcLabel) return true;
          return false;
        })
      ) {
        continue;
      }
      allArticles.push(lc);
    }

    const nodeToData = new Map();
    const topLevelComments = [];

    for (const art of allArticles) {
      try {
        const data = parseSingleCommentArticle(art);
        if (!data.authorName && !data.text && data.mediaUrls.length === 0) continue;
        nodeToData.set(art, data);
      } catch (_) { }
    }

    let lastTopLevel = null;
    for (const art of allArticles) {
      const data = nodeToData.get(art);
      if (!data) continue;

      let parentArt = null;
      let cur = art.parentElement;
      while (cur && cur !== scopeEl && cur !== document.body) {
        if (nodeToData.has(cur)) {
          parentArt = cur;
          break;
        }
        cur = cur.parentElement;
      }
      if (parentArt && parentArt !== rootPostEl && parentArt !== mainArt) {
        const parentData = nodeToData.get(parentArt);
        if (parentData) parentData.replies.push(data);
        else topLevelComments.push(data);
        lastTopLevel = parentData || lastTopLevel;
      } else if (data._isReply && lastTopLevel) {
        // Flat reply markup (reply is a sibling of its parent comment).
        lastTopLevel.replies.push(data);
      } else {
        topLevelComments.push(data);
        lastTopLevel = data;
      }
    }

    for (const c of nodeToData.values()) {
      if (Object.prototype.hasOwnProperty.call(c, '_isReply')) delete c._isReply;
    }
    return topLevelComments;
  }

  async function fetchPostComments(postEl, summary, enrichedMeta, postPermalink) {
    if (!CONFIG.fetchComments) return [];
    if (isReelFeedPost(postEl)) {
      const visibleComments = extractCommentsTree(postEl, postEl);
      const cachedComments = Array.isArray(enrichedMeta?.comments) ? enrichedMeta.comments : [];
      return mergeCommentLists(visibleComments, cachedComments);
    }

    const existingCommentsCount = countCommentsInScope(postEl, postEl);
    const explicitlyZeroComments =
      existingCommentsCount === 0 &&
      Boolean(summary?.commentsCountText) &&
      /^0(?:[.,]0+)?(?:\s|$)/.test(String(summary.commentsCountText).trim());
    if (explicitlyZeroComments) {
      return Array.isArray(enrichedMeta?.comments) ? enrichedMeta.comments : [];
    }
    const hasCount = Boolean(
      (summary.commentsCountText && !/^0\b/.test(summary.commentsCountText)) ||
      (typeof summary.commentCountNumeric === 'number' && summary.commentCountNumeric > 0)
    );
    const candidates = findCommentExpansionTriggers(postEl, summary);

    if (existingCommentsCount === 0 && !hasCount && candidates.length === 0) {
      return Array.isArray(enrichedMeta?.comments) ? enrichedMeta.comments : [];
    }

    state.graphqlCache.recentComments = [];
    const commentsUrlBefore = typeof location !== 'undefined' ? location.href : '';
    let openedDialog = null;
    let usedTrigger = null;

    for (let idx = 0; idx < Math.min(3, candidates.length); idx++) {
      const trigger = candidates[idx];
      const dialogsBefore = getOpenDialogs();
      const beforeComments = countCommentsInScope(postEl, postEl);
      const beforeLen = (postEl.textContent || '').length;

      const clicked = await safeClick(trigger, { allowActionButton: true, usePointerSequence: true });
      if (!clicked) continue;
      usedTrigger = trigger;

      const quickWaitMs = TEST_MODE
        ? scaledMs(CONFIG.actionDelayMs)
        : scaledMs(Math.min(3000, CONFIG.modalWaitTimeoutMs));

      await waitForCondition(
        () =>
          findNewlyOpenedDialog(dialogsBefore) ||
          countCommentsInScope(postEl, postEl) > beforeComments ||
          (postEl.textContent || '').length > beforeLen + 25 ||
          state.graphqlCache.recentComments.length > 0 ||
          (typeof location !== 'undefined' && location.href !== commentsUrlBefore),
        { timeoutMs: quickWaitMs, intervalMs: 120, minTimeoutMs: 2200 }
      );

      openedDialog = findNewlyOpenedDialog(dialogsBefore);

      if (!openedDialog && (isSpinnerVisible(document.body) || state.activeGraphqlRequests > 0)) {
        await waitForNetworkSettled(document.body, scaledMs(Math.min(7000, CONFIG.modalWaitTimeoutMs)));
        openedDialog = findNewlyOpenedDialog(dialogsBefore);
      }

      if (!openedDialog && typeof location !== 'undefined' && location.href !== commentsUrlBefore) {
        openedDialog = await waitForCondition(() => findNewlyOpenedDialog(dialogsBefore), {
          timeoutMs: scaledMs(1200),
          intervalMs: 100,
          minTimeoutMs: 1200,
        });
        if (!openedDialog) {
          await restoreUrlIfChanged(commentsUrlBefore);
          usedTrigger = null;
          continue;
        }
      }

      if (openedDialog) {
        if (isSpinnerVisible(openedDialog)) {
          await waitForNetworkSettled(openedDialog, scaledMs(12000));
        }
        break;
      }

      const inlineLoaded =
        countCommentsInScope(postEl, postEl) > beforeComments ||
        (postEl.textContent || '').length > beforeLen + 25 ||
        state.graphqlCache.recentComments.length > 0;
      if (inlineLoaded || idx === Math.min(3, candidates.length) - 1) {
        break;
      }
    }

    const scopeEl = openedDialog || postEl;
    const rootRef = openedDialog ? null : postEl;
    let lateDialog = null;

    try {
      await switchCommentsFilterToAll(scopeEl);
      let harvested = await expandCommentsInScope(scopeEl, Boolean(openedDialog), usedTrigger, rootRef);
      let finalDomTree = extractCommentsTree(scopeEl, rootRef);

      // Clicking "View N comments" or the Comment action can open a modal even when
      // the first click looked like an inline expansion. Detect and process it too.
      if (!openedDialog) {
        const openNow = getOpenDialogs();
        lateDialog = openNow.find((d) => d !== scopeEl && !postEl.contains(d) && d.contains(document.activeElement || document.body)) ||
          openNow.find((d) => d !== scopeEl && !postEl.contains(d)) || null;
        if (!lateDialog && openNow.length > 0) {
          lateDialog = openNow[openNow.length - 1];
        }
        if (lateDialog) {
          await waitForNetworkSettled(lateDialog, scaledMs(10000));
          await switchCommentsFilterToAll(lateDialog);
          const lateHarvested = await expandCommentsInScope(lateDialog, true, null, null);
          harvested = mergeCommentLists(harvested, lateHarvested);
          finalDomTree = mergeCommentLists(finalDomTree, extractCommentsTree(lateDialog, null));
        }
      }
      let merged = mergeCommentLists(harvested, finalDomTree);

      if (Array.isArray(enrichedMeta?.comments) && enrichedMeta.comments.length > 0) {
        merged = mergeCommentLists(merged, enrichedMeta.comments);
      }
      const permNorm = postPermalink ? normalizeFacebookUrl(postPermalink) : '';
      const permMid = extractMediaIdFromUrl(permNorm);
      const liveEntry =
        findStoryCacheByUrl(permNorm) ||
        (enrichedMeta?.postId && state.graphqlCache.byId.get(enrichedMeta.postId)) ||
        (permMid && state.graphqlCache.byMediaId.get(permMid)) ||
        null;
      if (Array.isArray(liveEntry?.comments) && liveEntry.comments.length > 0) {
        merged = mergeCommentLists(merged, liveEntry.comments);
      }
      if (state.graphqlCache.recentComments.length > 0) {
        const permVariants = new Set(getFacebookUrlVariants(permNorm));
        const matchingRecent = state.graphqlCache.recentComments.filter((rc) => {
          if (!rc.commentUrl || !permNorm) return Boolean(openedDialog || usedTrigger);
          const base = extractBasePostUrlFromCommentUrl(rc.commentUrl);
          if (!base || permVariants.has(base)) return true;
          const baseMid = extractMediaIdFromUrl(base);
          return Boolean(permMid && baseMid && permMid === baseMid);
        });
        if (matchingRecent.length > 0) {
          merged = mergeCommentLists(merged, matchingRecent);
        }
      }

      return merged;
    } finally {
      if (openedDialog) {
        await closeDialogSafely(openedDialog);
        await cancellableSleep(scaledMs(200));
      }
      if (lateDialog) {
        await closeDialogSafely(lateDialog);
        await cancellableSleep(scaledMs(150));
      }
      if (typeof location !== 'undefined' && location.href !== commentsUrlBefore) {
        await restoreUrlIfChanged(commentsUrlBefore);
      }
    }
  }

  // ===========================================================================
  // REACTORS ("PEOPLE WHO REACTS ON EACH POST") EXTRACTION
  // ===========================================================================
  function isNonReactionControl(el) {
    if (!el) return false;
    const txt = getCleanVisibleText(el).trim();
    const aria = (el.getAttribute('aria-label') || resolveAriaLabelledByText(el) || el.getAttribute('title') || '').trim();
    const label = `${txt} ${aria}`.trim();
    if (!label) return false;
    if (/react/i.test(label)) return false;
    if (/\b(?:share|shares|send|comment|comments|boost|boost post)\b/i.test(label)) return true;
    return /\b(?:photo|photos|video|videos|reel|reels|album|albums|gallery|image|images)\b/i.test(label);
  }

  function findReactorModalTriggers(postEl) {
    if (!postEl || isReelFeedPost(postEl)) return [];
    const ordered = [];
    const seen = new Set();

    const pushTrigger = (el, priority) => {
      if (!el || seen.has(el)) return;
      if (isInsideNestedArticle(el, postEl)) return;
      if (!el.isConnected || !isElementVisible(el)) return;
      if (!isSafeNavigationlessButton(el)) return;
      if (isNonReactionControl(el)) return;
      if (el.closest('h2, h3, h4, h5, strong, [contenteditable="true"]')) return;
      if (el.closest('[role="tablist"], [role="tab"]')) return;
      // Never treat the post author's profile link or media links as the reaction control.
      const anchor = el.closest('a[href]');
      if (anchor && /profile\.php|\/people\/|\/photo|\/videos?\/|\/reel\//i.test(anchor.getAttribute('href') || '')) return;
      seen.add(el);
      ordered.push({ el, priority, order: ordered.length });
    };

    const textOf = (el) => getCleanVisibleText(el, { fast: true }).trim();
    const firstLineOf = (el) => textOf(el).split('\n')[0].trim();
    const labelOf = (el) => (el.getAttribute('aria-label') || resolveAriaLabelledByText(el) || el.getAttribute('title') || '').trim();
    const signalOf = (el) => `${labelOf(el)} ${(el.getAttribute('class') || '').slice(0, 200)} ${getDescendantAriaSignal(el)}`.trim();
    const looksComment = (s) => /\b(?:comment|comments)\b/i.test(s);
    const looksShare = (s) => /\b(?:share|shares|send|sent)\b/i.test(s);
    const looksReaction = (s) =>
      /\b(?:react|reaction|reactions|reacted|others?)\b/i.test(s) ||
      /\b(?:like|love|care|support|haha|wow|sad|angry)\b/i.test(s);
    const isReactionCountText = (txt) =>
      /^\d[\d.,KMB]*$/.test(txt) ||
      /\band\s+\d[\d.,KMB]*\s+others?\b/i.test(txt) ||
      /^\d[\d.,KMB]*\s+reactions?$/i.test(txt);

    try {
      const allControls = Array.from(
        postEl.querySelectorAll('[role="button"], [role="link"], button, span[role="button"], a[role="button"], [tabindex="0"]')
      );

      const summaryRow = findFeedbackSummaryRow(postEl, []);

      // 1. Explicit reaction-labeled controls / phrase controls ("Alice and 3 others", "31 reactions").
      for (const el of allControls) {
        const rawHint = `${el.textContent || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`;
        if (!/(?:react|reaction|reacted|others|\d)/i.test(rawHint) && !el.hasAttribute('aria-labelledby')) continue;
        const txt = firstLineOf(el);
        const aria = labelOf(el);
        const blob = `${txt} ${aria}`;
        if (txt && /^\d[\d.,KMB]*\s+(?:comments?|shares?)$/i.test(txt)) continue;
        const isPhrase = txt && (/\band\s+\d[\d.,KMB]*\s+others?\b/i.test(txt) || /^\d[\d.,KMB]*\s+reactions?$/i.test(txt));
        const isAriaReaction =
          aria &&
          CONFIG.labels.reactorTriggerAria.test(aria) &&
          !CONFIG.labels.avoidActionText.test(aria) &&
          !looksComment(aria) &&
          !looksShare(aria);
        if (isPhrase || isAriaReaction) {
          if (!looksComment(blob) && !looksShare(blob)) pushTrigger(el, 1);
        }
      }

      // 2. Summary-row metric controls. Prefer a reaction icon/aria; otherwise the
      //    first numeric metric in the row is reactions (then comments, then shares).
      if (summaryRow) {
        const controlSelector = '[role="button"], [role="link"], button, span[role="button"], a[role="button"], [tabindex="0"]';
        const rowControls = Array.from(summaryRow.querySelectorAll(controlSelector)).filter((el) => {
          if (!el.isConnected || !isElementVisible(el)) return false;
          if (isInsideNestedArticle(el, postEl)) return false;
          const parentCtrl = el.parentElement && el.parentElement.closest(controlSelector);
          if (parentCtrl && summaryRow.contains(parentCtrl) && parentCtrl !== el) return false;
          const txt = firstLineOf(el);
          if (!txt || !/\d/.test(txt)) return false;
          if (/^\d[\d.,KMB]*\s+(?:comments?|shares?)$/i.test(txt)) return false;
          return true;
        });

        const explicitReaction = rowControls.find((el) => {
          const txt = firstLineOf(el);
          const signal = signalOf(el);
          if (looksComment(signal) || looksShare(signal)) return false;
          return looksReaction(signal) || /^\d[\d.,KMB]*\s+reactions?$/i.test(txt) || /\band\s+\d/i.test(txt);
        });
        if (explicitReaction) {
          pushTrigger(explicitReaction, 2);
        }

        const bareMetrics = rowControls.filter((el) => {
          const txt = firstLineOf(el);
          if (!/^\d[\d.,KMB]*$/.test(txt)) return false;
          const signal = signalOf(el);
          if (looksComment(signal) || looksShare(signal)) return false;
          if (looksReaction(signal)) return false;
          return true;
        });
        if (bareMetrics.length > 0) {
          pushTrigger(bareMetrics[0], 3);
        }

        // Fallback for plain numeric text (no role/tabindex on the number itself).
        if (ordered.length === 0) {
          const numericNodes = Array.from(summaryRow.querySelectorAll('span, div, a, button'));
          for (const node of numericNodes) {
            if (node.closest('[role="toolbar"]')) continue;
            const txt = textOf(node);
            if (!txt || txt.length > 40 || !isReactionCountText(txt)) continue;
            if (looksComment(txt) || looksShare(txt)) continue;
            const signal = signalOf(node) || signalOf(node.parentElement || node);
            if (looksComment(signal) || looksShare(signal)) continue;
            const clickable =
              node.closest('[role="button"], [role="link"], button, span[role="button"], a[role="button"], [tabindex]') ||
              node;
            pushTrigger(clickable, 4);
            if (ordered.length > 0) break;
          }
        }

        // Explicit reaction icons inside the summary row that may not have their own aria.
        if (ordered.length === 0) {
          for (const el of rowControls) {
            const signal = signalOf(el);
            if (!looksComment(signal) && !looksShare(signal) && looksReaction(signal)) {
              pushTrigger(el, 4);
              break;
            }
          }
        }
      }

      // 3. Aria containers marked as reaction summaries (click the nearest safe clickable node).
      const ariaContainers = Array.from(postEl.querySelectorAll('[aria-label], [aria-labelledby]'));
      for (const el of ariaContainers) {
        if (isInsideNestedArticle(el, postEl)) continue;
        const aria = labelOf(el);
        if (!aria || !CONFIG.labels.reactorTriggerAria.test(aria)) continue;
        if (CONFIG.labels.avoidActionText.test(aria) || looksComment(aria) || looksShare(aria)) continue;
        if (!isReactionCountText(textOf(el)) && !/\b(?:react|reaction|reactions|reacted|others?)\b/i.test(aria)) continue;
        const clickable =
          el.closest('[role="button"], [role="link"], button, span[role="button"], a[role="button"], [tabindex]') || el;
        pushTrigger(clickable, 5);
      }
    } catch (_) {
      // Never let trigger discovery abort a post.
    }

    ordered.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.order - b.order));
    const unique = [];
    for (const item of ordered) {
      if (unique.some((u) => u === item.el || u.contains(item.el) || item.el.contains(u))) continue;
      unique.push(item.el);
    }
    return unique;
  }

  function findReactorModalTrigger(postEl) {
    try {
      return findReactorModalTriggers(postEl)[0] || null;
    } catch (_) {
      return null;
    }
  }

  function getReactionTabInfo(tabEl) {
    if (!tabEl) return { isAll: false, reactionType: '', countText: '' };
    const ownTxt = getCleanVisibleText(tabEl, { fast: true }).trim();
    const ownAria = (tabEl.getAttribute('aria-label') || resolveAriaLabelledByText(tabEl) || '').trim();
    const descendantLabels = [];
    if (typeof tabEl.querySelectorAll === 'function') {
      const icons = tabEl.querySelectorAll('img[alt], svg[aria-label], [aria-label], [title], [aria-labelledby]');
      for (const ic of icons) {
        const lbl = (
          ic.getAttribute('alt') ||
          ic.getAttribute('aria-label') ||
          ic.getAttribute('title') ||
          resolveAriaLabelledByText(ic) ||
          ''
        ).trim();
        if (lbl) descendantLabels.push(lbl);
      }
    }
    const combined = [ownTxt, ownAria, ...descendantLabels].filter(Boolean).join(' ');
    const isAll = /\bAll\b/i.test(ownTxt) || /^all\b/i.test(ownAria) || /\bAll\s+\d/i.test(combined);
    const reactionType = isAll ? '' : normalizeReactionLabel(combined);
    const countMatch = ownTxt.match(/\b(\d[\d.,KMB]*)\b/) || combined.match(/\b(\d[\d.,KMB]*)\b/);
    return {
      isAll,
      reactionType,
      countText: countMatch ? countMatch[1] : '',
    };
  }

  function backfillReactionSummaryTotals(reactionsSummary, reactorsMap) {
    if (!reactionsSummary) return;
    const bd = reactionsSummary.breakdown || {};
    if (!reactionsSummary.totalText) {
      if (bd.All) {
        reactionsSummary.totalText = String(bd.All);
      } else {
        let sum = 0;
        let any = false;
        for (const [key, value] of Object.entries(bd)) {
          if (!key || /^all$/i.test(key)) continue;
          const n = parseCompactNumber(String(value || ''));
          if (typeof n === 'number' && n > 0) {
            sum += n;
            any = true;
          }
        }
        if (any) reactionsSummary.totalText = String(sum);
        else if (reactorsMap && reactorsMap.size > 0) reactionsSummary.totalText = String(reactorsMap.size);
      }
    }
    if (
      (reactionsSummary.reactionCountNumeric == null || reactionsSummary.reactionCountNumeric === 0) &&
      reactionsSummary.totalText
    ) {
      const parsed = parseCompactNumber(String(reactionsSummary.totalText));
      if (typeof parsed === 'number' && parsed > 0) reactionsSummary.reactionCountNumeric = parsed;
    }
  }

  function extractModalReactionTabBreakdown(dialogEl) {
    const breakdown = {};
    if (!dialogEl) return breakdown;
    const tabList = Array.from(dialogEl.querySelectorAll('[role="tab"]'));
    const extraTabs = Array.from(
      dialogEl.querySelectorAll('[role="tablist"] [role="link"], [role="tablist"] [role="button"], [role="tablist"] > *')
    ).filter((el) => !el.closest('[role="tabpanel"]'));
    const tabs = [];
    const seen = new Set();
    for (const t of [...tabList, ...extraTabs]) {
      if (!t || seen.has(t) || !isElementVisible(t)) continue;
      seen.add(t);
      tabs.push(t);
    }
    for (const tab of tabs) {
      const info = getReactionTabInfo(tab);
      if (info.isAll && info.countText) {
        breakdown.All = info.countText;
      } else if (info.reactionType && info.countText) {
        breakdown[info.reactionType] = info.countText;
      }
    }
    return breakdown;
  }

  function isReactorProfileLink(href, txt) {
    if (href) {
      if (/\/(?:reactions|help|privacy|ads|sharer|share|photos?|videos?|reels?)\b/i.test(href)) return false;
      if (/[?&](?:story_fbid|comment_id|reply_comment_id)=/i.test(href)) return false;
    }
    if (txt && CONFIG.labels.avoidReactorRowText.test(txt)) return false;
    if (txt && /^\d+\s+mutual friends?$/i.test(txt)) return false;
    if (txt && /^(?:see who reacted|people who reacted|all reactions|like|love|care|haha|wow|sad|angry|all|\d+)$/i.test(txt)) return false;
    return true;
  }

  function parseReactorRow(rowEl, fallbackReactionType) {
    let name = '';
    let profileUrl = '';
    let reactionType = '';

    const links = Array.from(rowEl.querySelectorAll('a[href], [role="link"]'));
    for (const a of links) {
      if (a.closest('[role="tablist"], [role="tab"]')) continue;
      const txt = getCleanVisibleText(a, { fast: true }).trim();
      const rawHref = a.getAttribute('href') || '';
      const href = rawHref ? normalizeFacebookUrl(rawHref) : '';
      if (!isReactorProfileLink(href, txt)) continue;
      if (!profileUrl && href) profileUrl = href;
      if (txt && !name) {
        name = txt;
        profileUrl = href || profileUrl;
        break;
      }
    }

    if (!name) {
      const textNodes = Array.from(rowEl.querySelectorAll('[role="link"], span[dir="auto"], div[dir="auto"], span, div'));
      for (const node of textNodes) {
        if (node.closest('[role="button"], [role="tablist"], [role="tab"]')) continue;
        const txt = getCleanVisibleText(node, { fast: true }).trim();
        if (!txt || txt.length > 90) continue;
        if (CONFIG.labels.avoidReactorRowText.test(txt)) continue;
        if (/^\d+\s+mutual friends?$/i.test(txt) || /^(?:works at|lives in|followed by)/i.test(txt)) continue;
        name = txt;
        break;
      }
    }

    const iconCandidates = Array.from(
      rowEl.querySelectorAll(
        'img, svg, i, [role="img"], [aria-label], [aria-labelledby], [title], [style*="background-image"]'
      )
    );
    for (const ic of iconCandidates) {
      const tag = (ic.tagName || '').toUpperCase();
      // Profile photos are usually wrapped in the profile anchor; their alt text is a name.
      if (tag === 'IMG' && ic.closest('a[href]')) continue;
      if (tag === 'IMG' && /profile|avatar|ctp=/i.test(ic.getAttribute('src') || '')) continue;
      const label = (ic.getAttribute('alt') || ic.getAttribute('aria-label') || ic.getAttribute('title') || resolveAriaLabelledByText(ic) || '').trim();
      let rx = normalizeReactionLabel(label);
      if (!rx) {
        if (
          tag === 'IMG' ||
          tag === 'I' ||
          tag === 'SVG' ||
          ic.getAttribute('role') === 'img' ||
          /background(?:-image)?/i.test(ic.getAttribute('style') || '')
        ) {
          rx = inferReactionTypeFromElement(ic);
        }
      }
      if (rx) {
        reactionType = rx;
        break;
      }
    }

    if (!reactionType && fallbackReactionType) {
      reactionType = fallbackReactionType;
    }

    if (!name && !profileUrl) return null;
    return { name, profileUrl, reactionType };
  }

  function mergeReactorEntry(reactorsMap, parsed) {
    if (!parsed || !parsed.name) return;
    const key = parsed.profileUrl || `name:${parsed.name}`;
    if (!reactorsMap.has(key)) {
      reactorsMap.set(key, parsed);
    } else {
      const existing = reactorsMap.get(key);
      if (!existing.profileUrl && parsed.profileUrl) existing.profileUrl = parsed.profileUrl;
      if (!existing.reactionType && parsed.reactionType) existing.reactionType = parsed.reactionType;
    }
  }

  function getActiveModalTabPanels(dialogEl) {
    if (!dialogEl) return [];
    const panels = Array.from(dialogEl.querySelectorAll('[role="tabpanel"]')).filter(isElementVisible);
    return panels.length > 0 ? panels : [dialogEl];
  }

  function hasReactionDialogContent(dialogEl) {
    if (!dialogEl || !dialogEl.isConnected) return false;
    if (dialogEl.querySelector('[role="tab"], [role="tablist"], [role="listitem"], [role="row"]')) return true;
    const anchors = Array.from(dialogEl.querySelectorAll('a[href]'));
    for (const a of anchors) {
      const href = a.getAttribute('href') || '';
      if (a.closest('[role="tablist"], [role="tab"]')) continue;
      if (isReactorProfileLink(href, '') && getCleanVisibleText(a, { fast: true }).trim()) return true;
    }
    return false;
  }

  function collectReactorsFromDialog(dialogEl, reactorsMap, fallbackReactionType, cache) {
    const activeTab = dialogEl.querySelector('[role="tab"][aria-selected="true"]');
    const activeTabInfo = activeTab ? getReactionTabInfo(activeTab) : { isAll: false, reactionType: '' };
    const activeTabType = fallbackReactionType || (!activeTabInfo.isAll ? activeTabInfo.reactionType : '');
    const rowSeen = cache && cache.rows;
    const anchorSeen = cache && cache.anchors;

    const processRow = (row) => {
      if (!row || !isElementVisible(row)) return;
      if (rowSeen) {
        const icon = row.querySelector('img[alt], [aria-label]');
        const iconSig = icon ? (icon.getAttribute('alt') || icon.getAttribute('aria-label') || '') : '';
        const sig = `${(row.textContent || '').trim().slice(0, 180)}|${iconSig}`;
        if (rowSeen.get(row) === sig) return;
        rowSeen.set(row, sig);
      }
      const parsed = parseReactorRow(row, activeTabType);
      mergeReactorEntry(reactorsMap, parsed);
    };

    const scopes = getActiveModalTabPanels(dialogEl);
    for (const scope of scopes) {
      // First inspect semantic list items / dynamic rows if present
      const listRows = Array.from(scope.querySelectorAll('[role="listitem"], [role="row"], [data-visualcompletion="ignore-dynamic"]'));
      for (const r of listRows) {
        if (r.closest('[role="tablist"], [role="tab"]')) continue;
        if (r.querySelectorAll('a[href]').length > 6) continue;
        processRow(r);
      }

      // Walk up from individual profile links (up to 10 levels, never stopping on textless avatar wrappers)
      const anchors = Array.from(scope.querySelectorAll('a[href], [role="link"]'));
      for (const a of anchors) {
        if (a.closest('[role="tablist"], [role="tab"]')) continue;
        const rawHref = a.getAttribute('href') || '';
        const anchorTxt = getCleanVisibleText(a, { fast: true }).trim();
        if (anchorSeen) {
          const aSig = `${rawHref}|${anchorTxt}`;
          if (anchorSeen.get(a) === aSig) continue;
        }
        if (!isElementVisible(a)) continue;
        const href = rawHref ? normalizeFacebookUrl(rawHref) : '';
        if (!isReactorProfileLink(href, anchorTxt)) continue;
        if (anchorSeen) anchorSeen.set(a, `${rawHref}|${anchorTxt}`);

        let row = a.parentElement;
        for (let up = 0; up < 10 && row && row !== scope && row !== dialogEl; up++) {
          const linkCount = row.querySelectorAll('a[href], [role="link"]').length;
          const rowTxt = getCleanVisibleText(row, { fast: true }).trim();
          if (linkCount >= 1 && linkCount <= 6 && row.querySelector('img, svg, [aria-label], [role="button"], i') && rowTxt.length > 0) {
            break;
          }
          row = row.parentElement;
        }
        if (!row || row === dialogEl) row = a.parentElement || a;

        processRow(row);
      }
    }
  }

  async function scrollAndCollectActiveModalTab(dialogEl, reactorsMap, postIndexLabel, fallbackReactionType, options = {}) {
    let prevCount = reactorsMap.size;
    let stagnantSteps = 0;
    let networkWaitSteps = 0;
    const clickedModalButtons = new WeakSet();
    const collectCache = { rows: new WeakMap(), anchors: new WeakMap() };
    let cachedScroller = null;

    if (options.resetScroll) {
      const activeScope = getActiveModalTabPanels(dialogEl)[0] || dialogEl;
      const initScroller = findScrollableContainer(activeScope, 5) || findScrollableContainer(dialogEl, 5);
      if (initScroller && initScroller.scrollTop > 0) {
        initScroller.scrollTop = 0;
        if (typeof Event === 'function' && typeof initScroller.dispatchEvent === 'function') {
          initScroller.dispatchEvent(new Event('scroll', { bubbles: true }));
        }
      }
    }

    for (let step = 0; step < CONFIG.maxReactorScrollSteps && !state.stopped; step++) {
      await waitWhilePaused();
      if (state.stopped) break;

      if (!dialogEl.isConnected) break;

      // If the dialog shell is still empty, give its GraphQL content a chance to
      // render instead of treating the empty dialog as "no reactors".
      if (!hasReactionDialogContent(dialogEl)) {
        if (networkWaitSteps < 6) {
          networkWaitSteps++;
          if (isSpinnerVisible(dialogEl) || state.activeGraphqlRequests > 0) {
            await waitForNetworkSettled(dialogEl, scaledMs(Math.min(8000, CONFIG.networkIdleTimeoutMs)));
          }
          await cancellableSleep(scaledMs(250));
          continue;
        }
      }

      collectReactorsFromDialog(dialogEl, reactorsMap, fallbackReactionType, collectCache);

      if (CONFIG.maxReactorsPerPost > 0 && reactorsMap.size >= CONFIG.maxReactorsPerPost) {
        break;
      }

      setStatus(`Post ${postIndexLabel}: reading reactors (${reactorsMap.size})...`);

      const activeScope = getActiveModalTabPanels(dialogEl)[0] || dialogEl;
      const seeMoreBtn = Array.from(activeScope.querySelectorAll('[role="button"], button')).find((b) => {
        if (clickedModalButtons.has(b) || b.closest('[role="tablist"], [role="tab"]')) return false;
        const raw = `${b.textContent || ''} ${b.getAttribute('aria-label') || ''}`;
        if (!/(?:see|view|load)\s+more/i.test(raw)) return false;
        if (!isElementVisible(b) || !isSafeNavigationlessButton(b)) return false;
        return /^(?:see more|view more|load more)$/i.test(getCleanVisibleText(b, { fast: true }).trim());
      });
      if (seeMoreBtn) {
        clickedModalButtons.add(seeMoreBtn);
        await safeClick(seeMoreBtn, { allowActionButton: true, usePointerSequence: true });
        await cancellableSleep(scaledMs(Math.min(600, Math.max(40, CONFIG.actionDelayMs))));
        await waitForNetworkSettled(dialogEl, scaledMs(Math.min(6000, CONFIG.networkIdleTimeoutMs)));
        collectReactorsFromDialog(dialogEl, reactorsMap, fallbackReactionType, collectCache);
        prevCount = reactorsMap.size;
        stagnantSteps = 0;
        continue;
      }

      const scroller = cachedScroller && cachedScroller.isConnected
        ? cachedScroller
        : (cachedScroller = findScrollableContainer(activeScope, 5) || findScrollableContainer(dialogEl, 5));
      if (!scroller) {
        if (reactorsMap.size === 0 && networkWaitSteps < 16) {
          networkWaitSteps++;
          await cancellableSleep(scaledMs(250));
          continue;
        }
        break;
      }

      const prevScrollTop = scroller.scrollTop;
      const prevHeight = scroller.scrollHeight;
      const nextTop = Math.min(prevHeight, prevScrollTop + Math.max(350, scroller.clientHeight * 0.85));
      scroller.scrollTop = nextTop;

      if (typeof Event === 'function' && typeof scroller.dispatchEvent === 'function') {
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      }
      const semanticRows = scroller.querySelectorAll('[role="listitem"], [role="row"]');
      const rowEls = semanticRows.length > 0 ? semanticRows : scroller.querySelectorAll('a[href]');
      const lastRow = rowEls[rowEls.length - 1];
      if (lastRow && typeof lastRow.scrollIntoView === 'function') {
        try {
          lastRow.scrollIntoView({ behavior: 'auto', block: 'end' });
        } catch (_) { }
      }

      await cancellableSleep(scaledMs(Math.min(550, Math.max(40, CONFIG.actionDelayMs))));
      await waitForNetworkSettled(dialogEl, scaledMs(Math.min(6000, CONFIG.networkIdleTimeoutMs)));

      collectReactorsFromDialog(dialogEl, reactorsMap, fallbackReactionType, collectCache);

      const moved = Math.abs(scroller.scrollTop - prevScrollTop) > 1;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 8;
      if (reactorsMap.size === prevCount && scroller.scrollHeight === prevHeight && atBottom && !moved) {
        if (
          (state.activeGraphqlRequests > 0 || isSpinnerVisible(dialogEl) || reactorsMap.size === 0) &&
          networkWaitSteps < 20
        ) {
          networkWaitSteps++;
          await waitForNetworkSettled(dialogEl, scaledMs(Math.min(5000, CONFIG.networkIdleTimeoutMs)));
          await cancellableSleep(scaledMs(300));
          continue;
        }
        stagnantSteps++;
        if (stagnantSteps === 1) {
          scroller.scrollTop = Math.max(0, scroller.scrollTop - 160);
          if (typeof Event === 'function' && typeof scroller.dispatchEvent === 'function') {
            scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
          }
          await cancellableSleep(scaledMs(Math.min(350, Math.max(30, CONFIG.actionDelayMs))));
          scroller.scrollTop = scroller.scrollHeight;
          if (typeof Event === 'function' && typeof scroller.dispatchEvent === 'function') {
            scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
          }
          if (lastRow && typeof lastRow.scrollIntoView === 'function') {
            try {
              lastRow.scrollIntoView({ behavior: 'auto', block: 'end' });
            } catch (_) { }
          }
        }
        if (stagnantSteps >= 4) break;
        await cancellableSleep(scaledMs(Math.min(700, Math.max(50, CONFIG.actionDelayMs))));
      } else {
        stagnantSteps = 0;
        networkWaitSteps = 0;
      }
      prevCount = reactorsMap.size;
    }
  }

  async function fetchPostReactors(postEl, postIndexLabel, reactionsSummary, enrichedMeta) {
    if (!CONFIG.fetchReactors) return [];
    if (isReelFeedPost(postEl)) {
      return Array.isArray(enrichedMeta?.reactors) ? enrichedMeta.reactors : [];
    }

    // Skip opening the reactions dialog for posts that explicitly have zero reactions.
    const rawSummaryTotal = String(reactionsSummary?.totalText || '').trim();
    const summaryTotalNum = parseCompactNumber(rawSummaryTotal);
    const breakdownHasPositive =
      reactionsSummary && reactionsSummary.breakdown
        ? Object.values(reactionsSummary.breakdown).some((v) => {
          const n = parseCompactNumber(String(v || ''));
          return typeof n === 'number' && n > 0;
        })
        : false;
    if (
      /^0(?:\s+reactions?)?$/i.test(rawSummaryTotal) &&
      summaryTotalNum === 0 &&
      !breakdownHasPositive &&
      (!enrichedMeta?.reactors || enrichedMeta.reactors.length === 0)
    ) {
      return [];
    }

    const triggers = findReactorModalTriggers(postEl);
    const reactorsMap = new Map();

    // Seed with any already-cached GraphQL reactors for this post
    for (const r of enrichedMeta?.reactors || []) {
      mergeReactorEntry(reactorsMap, r);
    }

    if (triggers.length === 0) {
      return Array.from(reactorsMap.values());
    }

    state.graphqlCache.recentReactors = [];
    const locationBefore = typeof location !== 'undefined' ? location.href : '';
    let dialogEl = null;

    const candidates = triggers.slice(0, 4);
    for (let idx = 0; idx < candidates.length; idx++) {
      const trigger = candidates[idx];
      const dialogsBefore = getOpenDialogs();
      const clicked = await safeClick(trigger, { usePointerSequence: true });
      if (!clicked) continue;

      const waitBudget =
        candidates.length === 1 || idx === candidates.length - 1
          ? scaledMs(CONFIG.modalWaitTimeoutMs)
          : scaledMs(Math.min(2500, CONFIG.modalWaitTimeoutMs));

      dialogEl = await waitForCondition(() => findNewlyOpenedDialog(dialogsBefore), {
        timeoutMs: waitBudget,
        intervalMs: 150,
        minTimeoutMs: 2200,
      });

      if (
        !dialogEl &&
        (isSpinnerVisible(document.body) || state.activeGraphqlRequests > 0) &&
        waitBudget < scaledMs(CONFIG.modalWaitTimeoutMs)
      ) {
        dialogEl = await waitForCondition(() => findNewlyOpenedDialog(dialogsBefore), {
          timeoutMs: Math.max(1200, scaledMs(CONFIG.modalWaitTimeoutMs) - waitBudget),
          intervalMs: 180,
          minTimeoutMs: 2200,
        });
      }

      if (typeof location !== 'undefined' && location.href !== locationBefore) {
        state.diagnostics.navigationDriftsPrevented++;
        try {
          if (typeof history !== 'undefined' && typeof history.back === 'function') history.back();
        } catch (_) { }
        await cancellableSleep(scaledMs(500));
        continue;
      }

      if (dialogEl) break;
    }

    if (dialogEl) {
      try {
        // The reactions dialog mounts as an empty shell first and fills its tabs
        // and reactor list after a GraphQL response. Wait for actual content
        // before reading breakdown or scrolling, otherwise we capture nothing.
        if (isSpinnerVisible(dialogEl)) {
          await waitForNetworkSettled(dialogEl, scaledMs(Math.min(12000, CONFIG.networkIdleTimeoutMs)));
        }
        await waitForCondition(
          () => !dialogEl.isConnected || (hasReactionDialogContent(dialogEl) && !isSpinnerVisible(dialogEl)),
          {
            timeoutMs: scaledMs(CONFIG.modalWaitTimeoutMs),
            minTimeoutMs: 2600,
            intervalMs: 150,
          }
        );

        let modalBreakdown = extractModalReactionTabBreakdown(dialogEl);
        if (reactionsSummary && Object.keys(modalBreakdown).length > 0) {
          reactionsSummary.breakdown = Object.assign({}, reactionsSummary.breakdown || {}, modalBreakdown);
        }

        await scrollAndCollectActiveModalTab(dialogEl, reactorsMap, postIndexLabel, '');

        // Re-read tab labels if they arrived late during scrolling.
        if (dialogEl.isConnected) {
          modalBreakdown = extractModalReactionTabBreakdown(dialogEl);
          if (reactionsSummary && Object.keys(modalBreakdown).length > 0) {
            reactionsSummary.breakdown = Object.assign({}, reactionsSummary.breakdown || {}, modalBreakdown);
          }
        }

        // Per requirement: never click individual reaction-emoji tabs. The complete
        // per-type counts come from the tab labels read above, and all reactors are
        // collected from the default "All" tab.
        if (reactorsMap.size === 0 && state.graphqlCache.recentReactors.length > 0) {
          for (const r of state.graphqlCache.recentReactors) {
            mergeReactorEntry(reactorsMap, r);
          }
        }
        backfillReactionSummaryTotals(reactionsSummary, reactorsMap);
      } finally {
        await closeDialogSafely(dialogEl);
        await cancellableSleep(Math.min(250, Math.max(20, CONFIG.actionDelayMs)));
      }
    }

    const list = Array.from(reactorsMap.values());
    if (CONFIG.maxReactorsPerPost > 0 && list.length > CONFIG.maxReactorsPerPost) {
      return list.slice(0, CONFIG.maxReactorsPerPost);
    }
    return list;
  }

  // ===========================================================================
  // FULL SINGLE-POST ORCHESTRATION & DEDUPLICATION KEY
  // ===========================================================================
  function computePostKey(postData) {
    if (postData.permalink) {
      return `url:${postData.permalink}`;
    }
    const firstPhotoPage = postData.media?.images?.[0]?.photoPageUrl || '';
    const firstMediaSrc = postData.media?.images?.[0]?.url || postData.media?.videos?.[0]?.url || '';
    const signature = [
      postData.author?.name || '',
      postData.timestamp || '',
      postData.timestampDetail || '',
      (postData.text || '').slice(0, 200),
      firstPhotoPage || firstMediaSrc,
    ].join('|');
    return `hash:${stableHash(signature)}`;
  }

  function extractPostMediaHint(postEl) {
    if (!postEl) return '';
    const anchors = Array.from(postEl.querySelectorAll('a[href*="fbid="], a[href*="/videos/"], a[href*="/reel/"]'));
    for (const a of anchors) {
      if (isInsideNestedArticle(a, postEl)) continue;
      const mId = extractMediaIdFromUrl(normalizeFacebookUrl(a.getAttribute('href') || ''));
      if (mId) return mId;
    }
    return '';
  }

  async function extractSinglePost(postEl, tentativeIndex) {
    const scroller = getFeedScrollAdapter();
    const anchorScrollY = scroller.getTop();

    if (typeof postEl.scrollIntoView === 'function') {
      postEl.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
      await cancellableSleep(220);
    }

    const rawReactMeta = extractReactStoryMetadata(postEl);
    await revealHoverLinks(postEl, Boolean(rawReactMeta && rawReactMeta.permalink));
    await expandPostSeeMore(postEl);

    const author = extractPostAuthor(postEl);
    const tsPrelim = extractPermalinkAndTimestamp(postEl, rawReactMeta);
    const preHints = {
      mediaId: extractPostMediaHint(postEl),
      text: getCleanVisibleText(postEl).slice(0, 300),
    };
    let enrichedMeta = mergeGraphqlEnrichment(rawReactMeta, tsPrelim.permalink, preHints);

    const needsSsrPhotoDate =
      !tsPrelim.timestampIso &&
      !tsPrelim.utime &&
      !enrichedMeta?.timestampIso &&
      /\/photo|fbid=/i.test(tsPrelim.permalink || '');
    const needsAlbumPhotos = hasPlusMorePhotosOverlay(postEl) && (enrichedMeta?.mediaUrls?.length || 0) <= 4;

    if (
      !TEST_MODE &&
      CONFIG.fetchHiddenAlbumPhotos &&
      typeof fetch === 'function' &&
      tsPrelim.permalink &&
      (needsAlbumPhotos || needsSsrPhotoDate)
    ) {
      try {
        const resp = await fetch(tsPrelim.permalink, { credentials: 'include' });
        if (resp && resp.ok) {
          ingestSsrAndGraphqlText(await resp.text());
          enrichedMeta = mergeGraphqlEnrichment(enrichedMeta, tsPrelim.permalink, preHints);
        }
      } catch (_) {
        // Ignore network error
      }
    }

    const { permalink, timestamp, timestampDetail, utime, timestampIso } = extractPermalinkAndTimestamp(postEl, enrichedMeta);
    const { text, sharedPost, allDisplayedText } = extractPostTextAndShared(postEl, enrichedMeta);
    const { media, links } = extractPostMediaAndLinks(postEl, author.url, permalink, enrichedMeta);
    const reactionsSummary = extractReactionsSummary(postEl, enrichedMeta);

    const preliminaryData = {
      index: tentativeIndex,
      postId: '',
      permalink,
      author,
      timestamp,
      timestampDetail,
      utime,
      timestampIso,
      text,
      sharedPost,
      allDisplayedText,
      media,
      links,
      reactionsSummary,
      reactors: [],
      comments: [],
      capturedAt: new Date().toISOString(),
    };

    const postId = computePostKey(preliminaryData);
    if (state.postsMap.has(postId)) {
      return Object.assign(preliminaryData, { postId, _alreadyCaptured: true });
    }

    setStatus(`Post #${tentativeIndex}: reading people who reacted...`);
    let reactors = [];
    try {
      reactors = await fetchPostReactors(postEl, `#${tentativeIndex}`, reactionsSummary, enrichedMeta);
    } catch (err) {
      console.warn('[FB Exporter] Reaction read failed for this post, continuing:', err);
      reactors = Array.isArray(enrichedMeta?.reactors) ? enrichedMeta.reactors : [];
      await closeAllOpenDialogs();
    }

    setStatus(`Post #${tentativeIndex}: reading comments...`);
    let comments = [];
    try {
      comments = await fetchPostComments(postEl, reactionsSummary, enrichedMeta, permalink);
    } catch (err) {
      console.warn('[FB Exporter] Comment read failed for this post, keeping reactions:', err);
      comments = Array.isArray(enrichedMeta?.comments) ? enrichedMeta.comments : [];
      await closeAllOpenDialogs();
    }

    if (Math.abs(scroller.getTop() - anchorScrollY) > scroller.getViewport() * 1.5) {
      scroller.scrollTo(anchorScrollY);
      await cancellableSleep(200);
    }

    return Object.assign(preliminaryData, {
      postId,
      reactors,
      comments,
    });
  }

  // ===========================================================================
  // INDEXEDDB CHECKPOINT BACKUP
  // ===========================================================================
  const DB_NAME = 'fb_page_exporter_db';
  const STORE_NAME = 'snapshots';

  function getPageBackupKey() {
    if (typeof location === 'undefined') return 'default';
    const id = new URLSearchParams(location.search || '').get('id');
    return id ? `${location.origin}${location.pathname}?id=${id}` : `${location.origin}${location.pathname}`;
  }

  function openBackupDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveBackupSnapshot(exportObj) {
    if (!CONFIG.saveBackupToIndexedDB) return false;
    try {
      const db = await openBackupDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put({
          key: getPageBackupKey(),
          savedAt: new Date().toISOString(),
          data: exportObj,
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return true;
    } catch (_) {
      return false;
    }
  }

  async function loadBackupSnapshot() {
    try {
      const db = await openBackupDb();
      const record = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(getPageBackupKey());
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return record;
    } catch (_) {
      return null;
    }
  }

  async function clearBackupSnapshot() {
    try {
      const db = await openBackupDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(getPageBackupKey());
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return true;
    } catch (_) {
      return false;
    }
  }

  // ===========================================================================
  // EXPORT BUILD & DOWNLOAD
  // ===========================================================================
  // ===========================================================================
  // PAGE ADMINISTRATOR INVESTIGATION CLUES & SUGGESTIONS
  // ===========================================================================
  function flattenCommentsWithContext(comments, list = []) {
    for (const c of comments || []) {
      list.push(c);
      if (c.replies && c.replies.length > 0) {
        flattenCommentsWithContext(c.replies, list);
      }
    }
    return list;
  }

  function analyzeAdminIndicators(exportData) {
    const pageInfo = exportData?.pageInfo || {};
    const posts = exportData?.posts || [];
    const t = pageInfo.transparency || {};
    const diag = exportData?.diagnostics || {};

    const selfClaimRe = /\b(?:i am|i'm|we are|speaking as|as the)\s+(?:the\s+)?(?:admin|administrator|moderator|mod|owner|founder|manager|editor)\b/i;
    const bylineRe = /(?:^|\n)\s*(?:by|written by|edited by|publisher|respectfully)\s*[:,]\s*([^\n]{2,80})/i;
    const thirdPartyAdminRe = /\b(?:mr\.?\s*admin|admin(?:istrator)?\s+of\s+(?:this|the)\s+(?:page|group)|admin\s+of\s+[^\n.!?]{2,40}|behind\s+this\s+page|might\s+be\s+(?:the\s+)?admin|runs?\s+this\s+page|manages?\s+this\s+page|managed\s+by|delete\s+this\s+(?:post|photo)|copied\s+from\s+our\s+page)\b/i;
    const officialNoticeRe = /\b(?:warning|notice|announcement|disclaimer|official statement|press release)\b/i;
    const emailRe = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
    const phoneLineRe = /(?:phone|tel|call|whatsapp|contact|^[-•]\s*)[:\s]*([+]?\d[\d\s\-()]{6,15}\d)/gim;

    const emails = new Set();
    const phones = new Set();
    const domains = new Set();
    const directAdminClaims = [];
    const thirdPartyAdminMentions = [];
    const officialAnnouncements = [];
    const aiLabeledPosts = [];
    const batchBursts = [];
    const commenterCounts = new Map();
    const reactorCounts = new Map();

    const scanContactsFromText = (txt) => {
      if (!txt) return;
      for (const m of txt.matchAll(emailRe)) emails.add(m[0].toLowerCase());
      for (const m of txt.matchAll(phoneLineRe)) {
        const cleaned = m[1].replace(/\s+/g, ' ').trim();
        if (cleaned.replace(/\D/g, '').length >= 7) phones.add(cleaned);
      }
    };

    scanContactsFromText(pageInfo.introText || '');
    for (const sec of pageInfo.aboutSections || []) {
      scanContactsFromText(sec.text || '');
    }

    const timedPosts = [];
    for (const p of posts) {
      const text = p.text || '';
      const display = p.allDisplayedText || '';
      scanContactsFromText(`${text}\n${display}`);

      for (const l of p.links || []) {
        try {
          const u = new URL(l.url);
          if (!/facebook\.com$/i.test(u.hostname)) domains.add(u.hostname.replace(/^www\./i, ''));
        } catch (_) { }
      }

      if (selfClaimRe.test(text) || bylineRe.test(text)) {
        const byMatch = text.match(bylineRe);
        directAdminClaims.push({
          sourceType: 'page_post_or_republished_text',
          note: 'Published under the Page account; verify whether attributed name is an admin or a quoted external source.',
          postIndex: p.index,
          permalink: p.permalink || '',
          timestamp: p.timestamp || p.timestampIso || '',
          authorName: p.author?.name || '',
          extractedAttribution: byMatch ? byMatch[1].trim() : '',
          excerpt: text.slice(0, 200),
        });
      }

      if (officialNoticeRe.test(text)) {
        officialAnnouncements.push({
          postIndex: p.index,
          permalink: p.permalink || '',
          timestamp: p.timestamp || p.timestampIso || '',
          excerpt: text.slice(0, 180),
        });
      }

      if (/\bAI content\b/i.test(display)) {
        aiLabeledPosts.push({ postIndex: p.index, permalink: p.permalink || '', timestamp: p.timestamp || '' });
      }

      const epochSec = Number(p.utime) || (p.timestampIso ? Math.floor(Date.parse(p.timestampIso) / 1000) : 0);
      if (epochSec > 1000000000) {
        timedPosts.push({ index: p.index, epochSec, timestamp: p.timestamp || p.timestampIso });
      }

      const flatComments = flattenCommentsWithContext(p.comments || []);
      for (const c of flatComments) {
        const cKey = c.authorUrl ? c.authorUrl.split('?')[0] : `name:${c.authorName || 'Unknown'}`;
        if (c.authorName) {
          const prev = commenterCounts.get(cKey) || { name: c.authorName, url: c.authorUrl || '', count: 0 };
          prev.count += 1;
          commenterCounts.set(cKey, prev);
        }

        const cText = c.text || '';
        if (selfClaimRe.test(cText)) {
          directAdminClaims.push({
            sourceType: 'direct_commenter_claim',
            note: 'Commenter explicitly claims an admin/mod/owner role.',
            postIndex: p.index,
            permalink: p.permalink || '',
            commentUrl: c.commentUrl || '',
            timestamp: c.timestamp || '',
            authorName: c.authorName || '',
            authorUrl: c.authorUrl || '',
            excerpt: cText.slice(0, 240),
          });
        }
        if (thirdPartyAdminRe.test(cText)) {
          thirdPartyAdminMentions.push({
            evidenceType: 'unverified_third_party_mention',
            postIndex: p.index,
            permalink: p.permalink || '',
            commentUrl: c.commentUrl || '',
            timestamp: c.timestamp || '',
            commenterName: c.authorName || '',
            commenterUrl: c.authorUrl || '',
            quote: cText.slice(0, 280),
          });
        }
      }

      for (const r of p.reactors || []) {
        const rKey = r.profileUrl || `name:${r.name || 'Unknown'}`;
        if (r.name) {
          const prev = reactorCounts.get(rKey) || { name: r.name, profileUrl: r.profileUrl || '', count: 0, reactions: {} };
          prev.count += 1;
          if (r.reactionType) prev.reactions[r.reactionType] = (prev.reactions[r.reactionType] || 0) + 1;
          reactorCounts.set(rKey, prev);
        }
      }
    }

    // Detect synchronized bulk-publishing bursts (>= 3 posts within 120s)
    timedPosts.sort((a, b) => a.epochSec - b.epochSec);
    for (let i = 0; i < timedPosts.length; i++) {
      const windowEnd = timedPosts[i].epochSec + 120;
      const cluster = timedPosts.filter((tp) => tp.epochSec >= timedPosts[i].epochSec && tp.epochSec <= windowEnd);
      if (cluster.length >= 3) {
        const rangeLabel = `Posts #${cluster.map((x) => x.index).join(', #')}`;
        if (!batchBursts.some((b) => b.rangeLabel === rangeLabel)) {
          batchBursts.push({
            rangeLabel,
            count: cluster.length,
            windowStart: new Date(cluster[0].epochSec * 1000).toISOString(),
            windowEnd: new Date(cluster[cluster.length - 1].epochSec * 1000).toISOString(),
          });
        }
      }
    }

    const repeatCommenters = Array.from(commenterCounts.values())
      .filter((x) => x.count >= 2)
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);
    const repeatReactors = Array.from(reactorCounts.values())
      .filter((x) => x.count >= 2)
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    const suggestions = [
      'Architecture reminder: On a Facebook Page, posts appear under the Page name itself rather than personal admin accounts. Do not equate high posting or commenting frequency with confirmed administration.',
      'Inspect oldest history around the Page Creation Date: early posts, original "updated profile/cover photo" uploads, early comments, and first-day shares frequently preserve links to the creator or initial operators.',
    ];
    if (diag.startedOnSinglePost) {
      suggestions.unshift('Re-run from the main Page feed (e.g. profile.php?id=... or /PageName Posts tab) rather than a single /permalink.php or /photo URL so full timeline history, Year Filters, About tabs, and Page Transparency load completely.');
    }
    if (t.nameChanges && t.nameChanges.length > 0) {
      suggestions.push(`Review all ${t.nameChanges.length} Page Name Change(s) in transparency history — former names often expose an original personal profile conversion or prior organization.`);
    } else {
      suggestions.push('Open About -> Page transparency -> See all (History & Admin info) in the Page view to check Page Creation Date, Name Changes, and manager countries.');
    }
    if (t.adminLocations && t.adminLocations.length > 0) {
      suggestions.push(`Use manager country/location breakdown (${t.adminLocations.join('; ')}) to corroborate suspect locations against public profile clues.`);
    }
    if (thirdPartyAdminMentions.length > 0) {
      suggestions.push(`Independently verify the ${thirdPartyAdminMentions.length} third-party comment lead(s) mentioning admins/controllers (treat user guesses as unverified until corroborated by direct evidence).`);
    }
    if ((exportData?.summary?.totalReactors || 0) === 0) {
      suggestions.push('Reactors count is 0: ensure "Reactors" is checked in the HUD and run on the main Page timeline (use Slow Net 2x if Facebook throttles modals) so repeat/early reactors can be cross-checked.');
    } else {
      suggestions.push('Cross-check top repeat reactors and earliest reactors on newly published/scheduled posts against third-party mentions and linked domains (reacting alone is behavioral, not proof).');
    }
    suggestions.push('Check Meta Ad Library (https://www.facebook.com/ads/library/) for any paid-for-by disclaimers, phone numbers, verified websites, or legal entities linked to the Page.');

    return {
      methodologyNote: 'Separates direct evidence from behavioral indicators and third-party speculation. Does not confirm personal administrators without verifiable proof.',
      pageEntity: {
        name: pageInfo.name || '',
        pageId: pageInfo.pageId || '',
        canonicalUrl: pageInfo.url || '',
        stats: pageInfo.stats || [],
        creationDate: t.creationDate || '',
        nameChanges: t.nameChanges || [],
        adminLocations: t.adminLocations || [],
        managedBy: t.managedBy || [],
        adLibraryInfo: t.adLibraryInfo || [],
      },
      contactAndInfrastructureClues: {
        emails: Array.from(emails),
        phones: Array.from(phones),
        externalDomains: Array.from(domains),
      },
      directAdminClaims,
      thirdPartyAdminMentions,
      editorialAndOperationalSignals: {
        officialAnnouncementsCount: officialAnnouncements.length,
        officialAnnouncements: officialAnnouncements.slice(0, 10),
        aiLabeledPostsCount: aiLabeledPosts.length,
        synchronizedPublishingBursts: batchBursts,
      },
      behavioralEngagementLeaders: {
        note: 'Frequent commenting or reacting is NOT evidence of administrative status.',
        repeatCommenters,
        repeatReactors,
      },
      suggestions,
    };
  }

  // ===========================================================================
  // OSINT ANALYSIS LAYER (entities, actors, timeline, media, content, pivots)
  // ===========================================================================
  function escapeHtmlText(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeXml(value) {
    return escapeHtmlText(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  }

  function safeParseUrl(raw, base) {
    if (!raw || typeof raw !== 'string') return null;
    try {
      return base ? new URL(raw, base) : new URL(raw);
    } catch (_) {
      return null;
    }
  }

  function getCanonicalFacebookHostKey(hostname) {
    return String(hostname || '').toLowerCase().replace(/^(?:www|web|m|mbasic|business)\./, '');
  }

  function isFacebookHost(hostname) {
    const h = getCanonicalFacebookHostKey(hostname);
    return h === 'facebook.com' || h === 'fb.com' || h === 'fb.watch';
  }

  function isPlatformInfraHost(hostname) {
    const h = String(hostname || '').toLowerCase();
    return (
      isFacebookHost(h) ||
      h === 'facebook.com' ||
      h.endsWith('.facebook.com') ||
      h === 'fbcdn.net' ||
      h.endsWith('.fbcdn.net') ||
      h === 'fbsbx.com' ||
      h.endsWith('.fbsbx.com') ||
      h === 'facebook.net' ||
      h.endsWith('.facebook.net') ||
      h === 'messenger.com' ||
      h.endsWith('.messenger.com')
    );
  }

  function unwrapExternalRedirectUrl(rawUrl) {
    const parsed = safeParseUrl(rawUrl);
    if (!parsed) return '';
    const host = getCanonicalFacebookHostKey(parsed.hostname);
    if (host === 'facebook.com' && /^\/l\.php$|\/l\.php$/i.test(parsed.pathname)) {
      const target = parsed.searchParams.get('u');
      if (target) {
        const tp = safeParseUrl(target);
        if (tp) return tp.toString();
      }
    }
    if (host === 'l.facebook.com' || host === 'lm.facebook.com') {
      const target = parsed.searchParams.get('u');
      if (target) {
        const tp = safeParseUrl(target);
        if (tp) return tp.toString();
      }
    }
    return parsed.toString();
  }

  function extractUrlsFromText(text) {
    if (!text || typeof text !== 'string') return [];
    const found = [];
    const seen = new Set();
    const re = /(?:https?:\/\/|www\.)[^\s<>"'`{}|\\^\u0000-\u001F]+/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      let raw = m[0].replace(/[.,;:!?)\]]+$/g, '');
      if (!raw) continue;
      if (/^www\./i.test(raw)) raw = `https://${raw}`;
      const unwrapped = unwrapExternalRedirectUrl(raw) || raw;
      if (!seen.has(unwrapped)) {
        seen.add(unwrapped);
        found.push(unwrapped);
      }
    }
    return found;
  }

  function parseFacebookProfileReference(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const unwrapped = unwrapExternalRedirectUrl(rawUrl) || rawUrl;
    const parsed = safeParseUrl(unwrapped, 'https://www.facebook.com');
    if (!parsed || !isFacebookHost(parsed.hostname)) return null;
    const pathname = parsed.pathname || '/';

    if (/^\/profile\.php$/i.test(pathname)) {
      const id = String(parsed.searchParams.get('id') || '').trim();
      if (/^\d+$/.test(id)) {
        return {
          key: `https://www.facebook.com/profile.php?id=${id}`,
          url: `https://www.facebook.com/profile.php?id=${id}`,
          profileId: id,
          kind: 'numeric_id',
        };
      }
      return null;
    }

    const peopleMatch = pathname.match(/^\/people\/([^/]+)\/(\d{5,})\/?$/i);
    if (peopleMatch) {
      return {
        key: `https://www.facebook.com/people/${peopleMatch[1]}/${peopleMatch[2]}/`,
        url: `https://www.facebook.com/people/${peopleMatch[1]}/${peopleMatch[2]}/`,
        profileId: peopleMatch[2],
        kind: 'people_path',
      };
    }

    const segment = pathname.replace(/^\/+|\/+$/g, '');
    if (!segment || segment.includes('/')) return null;
    const reserved = new Set([
      'about', 'ads', 'bookmarks', 'business', 'campaign', 'careers', 'checkpoint', 'comments',
      'community', 'directory', 'events', 'explore', 'feed', 'friends', 'fundraisers', 'gaming',
      'groups', 'hashtag', 'help', 'home.php', 'horizon', 'jobs', 'login', 'login.php', 'marketplace',
      'memories', 'messages', 'messenger', 'music', 'notifications', 'offers', 'pages', 'permalink.php',
      'photo', 'photo.php', 'photos', 'places', 'policies', 'posts', 'privacy', 'reel', 'reels',
      'reviews', 'save', 'saved', 'search', 'settings', 'share', 'sharer', 'share.php', 'stories',
      'story.php', 'support', 'terms', 'video', 'videos', 'watch', 'weather',
    ]);
    if (reserved.has(segment.toLowerCase())) return null;
    return {
      key: `https://www.facebook.com/${segment}/`,
      url: `https://www.facebook.com/${segment}/`,
      profileId: segment,
      kind: 'username',
    };
  }

  function buildPivotLinks(kind, value, extra) {
    const v = String(value == null ? '' : value).trim();
    if (!v) return [];
    const q = encodeURIComponent(v);
    const out = [];
    const add = (label, url) => {
      if (url) out.push({ label, url });
    };
    if (kind === 'domain') {
      const d = v.replace(/^www\./i, '');
      add('Google site search', `https://www.google.com/search?q=${encodeURIComponent(`site:${d}`)}`);
      add('Bing site search', `https://www.bing.com/search?q=${encodeURIComponent(`site:${d}`)}`);
      add('Meta Ad Library mentions', `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&q=${encodeURIComponent(d)}`);
      add('Wayback history', `https://web.archive.org/web/*/${encodeURIComponent(d)}/*`);
      add('urlscan.io', `https://urlscan.io/domain/${encodeURIComponent(d)}`);
      add('Certificate transparency', `https://crt.sh/?q=${encodeURIComponent(`%.${d}`)}`);
      add('WHOIS lookup', `https://www.whois.com/whois/${encodeURIComponent(d)}`);
    } else if (kind === 'facebook_profile') {
      add('Open Facebook profile', v);
      add('Google profile search', `https://www.google.com/search?q=${encodeURIComponent(v)}`);
      add('Bing profile search', `https://www.bing.com/search?q=${encodeURIComponent(v)}`);
      if (extra && extra.name) {
        add('Search name', `https://www.google.com/search?q=${encodeURIComponent(`"${extra.name}"`)}`);
      }
    } else if (kind === 'email') {
      add('Google email search', `https://www.google.com/search?q=${encodeURIComponent(`"${v}"`)}`);
      add('Bing email search', `https://www.bing.com/search?q=${encodeURIComponent(`"${v}"`)}`);
      add('Have I Been Pwned', `https://haveibeenpwned.com/Account/${encodeURIComponent(v)}`);
    } else if (kind === 'phone') {
      const digits = v.replace(/\D/g, '');
      add('Google phone search', `https://www.google.com/search?q=${encodeURIComponent(`"${v}"`)}`);
      add('Bing phone search', `https://www.bing.com/search?q=${encodeURIComponent(`"${v}"`)}`);
      if (digits.length >= 7) add('WhatsApp lookup', `https://wa.me/${digits}`);
    } else if (kind === 'handle') {
      add('Google handle search', `https://www.google.com/search?q=${encodeURIComponent(`"${v}"`)}`);
      add('Bing handle search', `https://www.bing.com/search?q=${encodeURIComponent(`"${v}"`)}`);
    } else if (kind === 'hashtag') {
      const tag = v.replace(/^#/, '');
      add('Facebook hashtag', `https://www.facebook.com/hashtag/${encodeURIComponent(tag)}`);
      add('Google hashtag search', `https://www.google.com/search?q=${encodeURIComponent(`#${tag}`)}`);
      add('Bing hashtag search', `https://www.bing.com/search?q=${encodeURIComponent(`#${tag}`)}`);
    } else if (kind === 'media_url') {
      add('Google Lens', `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(v)}`);
      add('Google reverse image', `https://www.google.com/searchbyimage?image_url=${encodeURIComponent(v)}`);
      add('Bing visual search', `https://www.bing.com/images/search?view=detailv2&iss=sbi&form=SBIIDP&sbisrc=UrlPaste&q=imgurl:${encodeURIComponent(v)}`);
      add('Yandex reverse image', `https://yandex.com/images/search?rpt=imageview&url=${encodeURIComponent(v)}`);
      add('TinEye', `https://tineye.com/search?url=${encodeURIComponent(v)}`);
    } else if (kind === 'page') {
      add('Meta Ad Library', `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&view_all_page_id=${encodeURIComponent(extra && extra.pageId || v)}`);
      add('Google page search', `https://www.google.com/search?q=${encodeURIComponent(extra && extra.name || v)}`);
      add('Wayback history', `https://web.archive.org/web/*/${encodeURIComponent(v)}*`);
    }
    return out;
  }

  function createMentionRecord() {
    return {
      count: 0,
      names: new Set(),
      platforms: new Set(),
      contexts: new Set(),
      postIndices: new Set(),
      occurrences: [],
      sampleUrls: new Set(),
      firstSeenPostIndex: null,
      lastSeenPostIndex: null,
    };
  }

  function addMentionOccurrence(rec, info) {
    if (!rec || !info) return;
    rec.count += 1;
    if (info.name) rec.names.add(info.name);
    if (info.platform) rec.platforms.add(info.platform);
    if (info.context) rec.contexts.add(info.context);
    if (info.url) rec.sampleUrls.add(info.url);
    if (typeof info.postIndex === 'number' && info.postIndex > 0) {
      rec.postIndices.add(info.postIndex);
      if (rec.firstSeenPostIndex == null || info.postIndex < rec.firstSeenPostIndex) rec.firstSeenPostIndex = info.postIndex;
      if (rec.lastSeenPostIndex == null || info.postIndex > rec.lastSeenPostIndex) rec.lastSeenPostIndex = info.postIndex;
    }
    if (rec.occurrences.length < 40) {
      rec.occurrences.push({
        context: info.context || '',
        postIndex: info.postIndex || null,
        timestamp: info.timestamp || '',
        url: info.url || '',
        snippet: String(info.snippet || '').slice(0, 240),
      });
    }
  }

  function finalizeMentionRecord(id, rec, extra) {
    const obj = Object.assign({
      id,
      count: rec.count,
      postIndices: Array.from(rec.postIndices).sort((a, b) => a - b),
      firstSeenPostIndex: rec.firstSeenPostIndex,
      lastSeenPostIndex: rec.lastSeenPostIndex,
      contexts: Array.from(rec.contexts),
      occurrences: rec.occurrences,
    }, extra || {});
    if (rec.sampleUrls && rec.sampleUrls.size) obj.sampleUrls = Array.from(rec.sampleUrls).slice(0, 10);
    return obj;
  }

  function extractOsintEntities(exportData) {
    const pageInfo = exportData.pageInfo || {};
    const posts = exportData.posts || [];
    const profiles = new Map();
    const domains = new Map();
    const emails = new Map();
    const phones = new Map();
    const handles = new Map();
    const hashtags = new Map();

    const ensureMapRecord = (map, key, factory) => {
      if (!map.has(key)) map.set(key, factory());
      return map.get(key);
    };

    const noteProfile = (rawUrl, name, context, postIndex, timestamp, snippet) => {
      const ref = parseFacebookProfileReference(rawUrl);
      if (!ref) return false;
      const rec = ensureMapRecord(profiles, ref.key, createMentionRecord);
      if (name) rec.names.add(name);
      addMentionOccurrence(rec, { name, context, postIndex, timestamp, url: ref.url, snippet });
      return true;
    };

    const noteDomain = (rawUrl, context, postIndex, timestamp, snippet) => {
      const unwrapped = unwrapExternalRedirectUrl(rawUrl);
      const parsed = safeParseUrl(unwrapped);
      if (!parsed || !/^https?:$/i.test(parsed.protocol)) return;
      if (isPlatformInfraHost(parsed.hostname)) return;
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (!host || !/\./.test(host)) return;
      const rec = ensureMapRecord(domains, host, createMentionRecord);
      addMentionOccurrence(rec, { context, postIndex, timestamp, url: parsed.toString(), snippet });
    };

    const noteEmail = (value, context, postIndex, timestamp, snippet) => {
      const key = String(value || '').toLowerCase();
      if (!key) return;
      const rec = ensureMapRecord(emails, key, createMentionRecord);
      addMentionOccurrence(rec, { context, postIndex, timestamp, snippet });
    };

    const notePhone = (value, context, postIndex, timestamp, snippet) => {
      const digits = String(value || '').replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) return;
      const rec = ensureMapRecord(phones, digits, () => {
        const base = createMentionRecord();
        base.display = String(value).replace(/\s+/g, ' ').trim();
        return base;
      });
      addMentionOccurrence(rec, { context, postIndex, timestamp, snippet });
    };

    const noteHandle = (platform, value, context, postIndex, timestamp, snippet) => {
      const clean = String(value || '').replace(/^@/, '').trim();
      if (!clean) return;
      const key = `${platform}:${clean.toLowerCase()}`;
      const rec = ensureMapRecord(handles, key, () => {
        const base = createMentionRecord();
        base.platform = platform;
        base.handle = clean;
        base.display = `@${clean}`;
        return base;
      });
      addMentionOccurrence(rec, { platform, name: `@${clean}`, context, postIndex, timestamp, snippet });
    };

    const noteHashtag = (tag, context, postIndex, timestamp, snippet) => {
      const clean = String(tag || '').replace(/^#/, '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      const rec = ensureMapRecord(hashtags, key, () => {
        const base = createMentionRecord();
        base.tag = clean;
        return base;
      });
      addMentionOccurrence(rec, { name: `#${clean}`, context, postIndex, timestamp, snippet });
    };

    const inspectText = (text, context, postIndex, timestamp) => {
      if (!text || typeof text !== 'string') return;
      const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 240);
      for (const url of extractUrlsFromText(text)) {
        const profile = parseFacebookProfileReference(url);
        if (profile) {
          noteProfile(url, '', context, postIndex, timestamp, snippet);
        } else {
          noteDomain(url, context, postIndex, timestamp, snippet);
          const parsed = safeParseUrl(url);
          if (parsed) noteSocialHandleFromUrl(parsed, context, postIndex, timestamp, snippet);
        }
      }
      for (const m of text.matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi)) {
        noteEmail(m[0], context, postIndex, timestamp, snippet);
      }
      for (const m of text.matchAll(/(?:phone|tel|telephone|call|whatsapp|mobile|hotline|contact|cell|fax)\s*[:#\-]?\s*(\+?\d[\d\s().\-]{6,18}\d)/gi)) {
        notePhone(m[1], context, postIndex, timestamp, snippet);
      }
      for (const m of text.matchAll(/(?:^|[^\w])(\+\d[\d\s().\-]{7,16}\d)/g)) {
        notePhone(m[1], context, postIndex, timestamp, snippet);
      }
      for (const m of text.matchAll(/(?:^|[^\w.+-])@([A-Za-z0-9_.]{2,32})\b/g)) {
        noteHandle('mention', m[1].replace(/\.+$/, ''), context, postIndex, timestamp, snippet);
      }
      for (const m of text.matchAll(/(?:^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{2,60})/gu)) {
        noteHashtag(m[1], context, postIndex, timestamp, snippet);
      }
    };

    const noteSocialHandleFromUrl = (parsed, context, postIndex, timestamp, snippet) => {
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const segs = parsed.pathname.split('/').filter(Boolean);
      if (!segs.length) return;
      if (host === 't.me' || host === 'telegram.me') {
        noteHandle('telegram', segs[0], context, postIndex, timestamp, snippet);
      } else if (host === 'wa.me' || host === 'api.whatsapp.com') {
        noteHandle('whatsapp', segs[0], context, postIndex, timestamp, snippet);
      } else if (host === 'twitter.com' || host === 'x.com') {
        noteHandle('x', segs[0], context, postIndex, timestamp, snippet);
      } else if (host === 'tiktok.com') {
        const at = segs.find((s) => s.startsWith('@'));
        if (at) noteHandle('tiktok', at, context, postIndex, timestamp, snippet);
      } else if (host === 'youtube.com' || host === 'youtu.be') {
        if (segs[0].startsWith('@')) noteHandle('youtube', segs[0], context, postIndex, timestamp, snippet);
        else if ((segs[0] === 'c' || segs[0] === 'channel') && segs[1]) noteHandle('youtube', segs[1], context, postIndex, timestamp, snippet);
      } else if (host === 'instagram.com') {
        if (!['p', 'reel', 'reels', 'tv', 'stories', 'explore'].includes(segs[0].toLowerCase())) {
          noteHandle('instagram', segs[0], context, postIndex, timestamp, snippet);
        }
      }
    };

    // Page-level text and about sections
    inspectText(pageInfo.introText || '', 'page_intro', null, '');
    for (const sec of pageInfo.aboutSections || []) {
      inspectText(sec.text || '', `page_about:${sec.tab || ''}`, null, '');
    }
    inspectText(pageInfo.transparency?.rawTransparencyText || '', 'page_transparency', null, '');

    // Page profile links in about sections
    const aboutAllText = `${pageInfo.introText || ''}\n${(pageInfo.aboutSections || []).map((s) => s.text || '').join('\n')}`;
    for (const url of extractUrlsFromText(aboutAllText)) {
      noteProfile(url, '', 'page_about_link', null, '', '');
    }

    // Posts / comments / actors
    for (const p of posts) {
      const idx = p.index;
      const ts = p.timestampIso || p.timestamp || '';
      const snippetBase = (p.text || p.sharedPost?.text || '').replace(/\s+/g, ' ').trim().slice(0, 240);

      if (p.author?.url) noteProfile(p.author.url, p.author.name || '', 'post_author', idx, ts, snippetBase);
      if (p.author?.name && !p.author?.url) {
        // still preserve actor in network; entity list only has verifiable URLs
      }

      inspectText(p.text || '', 'post_text', idx, ts);
      inspectText(p.sharedPost?.text || '', 'shared_post_text', idx, ts);
      inspectText(p.allDisplayedText || '', 'post_displayed_text', idx, ts);
      if (p.sharedPost?.url) {
        const prof = parseFacebookProfileReference(p.sharedPost.url);
        if (prof) noteProfile(p.sharedPost.url, p.sharedPost.author || '', 'shared_post_url', idx, ts, snippetBase);
        else noteDomain(p.sharedPost.url, 'shared_post_url', idx, ts, snippetBase);
      }
      for (const link of p.links || []) {
        const prof = parseFacebookProfileReference(link.url);
        if (prof) noteProfile(link.url, link.text || '', 'post_link', idx, ts, snippetBase);
        else {
          noteDomain(link.url, 'post_link', idx, ts, link.text || snippetBase);
          const parsed = safeParseUrl(link.url);
          if (parsed) noteSocialHandleFromUrl(parsed, 'post_link', idx, ts, link.text || snippetBase);
        }
      }

      for (const img of p.media?.images || []) {
        if (img.url) noteDomain(img.url, 'post_media_url', idx, ts, img.alt || '');
        if (img.photoPageUrl) {
          const prof = parseFacebookProfileReference(img.photoPageUrl);
          if (prof) noteProfile(img.photoPageUrl, '', 'post_photo_link', idx, ts, img.alt || '');
        }
      }
      for (const video of p.media?.videos || []) {
        if (video.url) noteDomain(video.url, 'post_video_url', idx, ts, '');
        if (video.poster) noteDomain(video.poster, 'post_video_poster_url', idx, ts, '');
      }

      for (const r of p.reactors || []) {
        if (r.profileUrl) noteProfile(r.profileUrl, r.name || '', 'reactor', idx, ts, `Reacted: ${r.reactionType || ''}`);
        if (r.name) {
          for (const m of String(r.name).matchAll(/(?:^|[^\w.+-])@([A-Za-z0-9_.]{2,32})\b/g)) {
            noteHandle('mention', m[1].replace(/\.+$/, ''), 'reactor_name', idx, ts, r.name);
          }
        }
      }

      const walkComments = (list) => {
        for (const c of list || []) {
          const cTs = c.timestamp || ts;
          const cSnippet = (c.text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
          if (c.authorUrl) noteProfile(c.authorUrl, c.authorName || '', 'commenter', idx, cTs, cSnippet);
          if (c.commentUrl) {
            const prof = parseFacebookProfileReference(c.commentUrl);
            if (prof && c.authorName) noteProfile(c.commentUrl, c.authorName, 'comment_url', idx, cTs, cSnippet);
          }
          inspectText(c.text || '', 'comment_text', idx, cTs);
          for (const mediaUrl of c.mediaUrls || []) {
            noteDomain(mediaUrl, 'comment_media_url', idx, cTs, cSnippet);
          }
          if (c.replies && c.replies.length) walkComments(c.replies);
        }
      };
      walkComments(p.comments || []);
    }

    const profileList = Array.from(profiles.entries()).map(([key, rec]) => {
      const ref = parseFacebookProfileReference(key) || { profileId: '', kind: '' };
      const names = Array.from(rec.names).filter(Boolean);
      return finalizeMentionRecord(`fb_profile_${stableHash(key)}`, rec, {
        type: 'facebook_profile',
        url: ref.url || key,
        profileId: ref.profileId || '',
        profileKind: ref.kind || '',
        names,
        displayName: names[0] || ref.profileId || key,
        pivotLinks: buildPivotLinks('facebook_profile', ref.url || key, { name: names[0] || '' }),
      });
    }).sort((a, b) => b.count - a.count || a.displayName.localeCompare(b.displayName));

    const domainList = Array.from(domains.entries()).map(([host, rec]) =>
      finalizeMentionRecord(`domain_${stableHash(host)}`, rec, {
        type: 'external_domain',
        domain: host,
        pivotLinks: buildPivotLinks('domain', host),
      })
    ).sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));

    const emailList = Array.from(emails.entries()).map(([email, rec]) =>
      finalizeMentionRecord(`email_${stableHash(email)}`, rec, {
        type: 'email',
        email,
        pivotLinks: buildPivotLinks('email', email),
      })
    ).sort((a, b) => b.count - a.count || a.email.localeCompare(b.email));

    const phoneList = Array.from(phones.entries()).map(([digits, rec]) =>
      finalizeMentionRecord(`phone_${stableHash(digits)}`, rec, {
        type: 'phone',
        number: rec.display || digits,
        digits,
        pivotLinks: buildPivotLinks('phone', rec.display || digits),
      })
    ).sort((a, b) => b.count - a.count || a.digits.localeCompare(b.digits));

    const handleList = Array.from(handles.entries()).map(([key, rec]) =>
      finalizeMentionRecord(`handle_${stableHash(key)}`, rec, {
        type: 'social_handle',
        platform: rec.platform || '',
        handle: rec.handle || '',
        display: rec.display || '',
        pivotLinks: buildPivotLinks('handle', rec.display || rec.handle || ''),
      })
    ).sort((a, b) => b.count - a.count || a.display.localeCompare(b.display));

    const hashtagList = Array.from(hashtags.entries()).map(([key, rec]) =>
      finalizeMentionRecord(`hashtag_${stableHash(key)}`, rec, {
        type: 'hashtag',
        tag: rec.tag || key,
        display: `#${rec.tag || key}`,
        pivotLinks: buildPivotLinks('hashtag', rec.tag || key),
      })
    ).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

    const pageId = pageInfo.pageId || '';
    const pagePivots = buildPivotLinks('page', pageInfo.url || '', { pageId, name: pageInfo.name || '' });

    return {
      generatedAt: new Date().toISOString(),
      methodologyNote: 'Entities are extracted only from data visible in the captured Facebook session. Counts include repeated mentions and actor links; always verify context in the occurrence snippets.',
      pageEntity: {
        name: pageInfo.name || '',
        pageId,
        url: pageInfo.url || '',
        stats: pageInfo.stats || [],
        pivotLinks: pagePivots,
      },
      facebookProfiles: profileList,
      externalDomains: domainList,
      emails: emailList,
      phones: phoneList,
      handles: handleList,
      hashtags: hashtagList,
      counts: {
        facebookProfiles: profileList.length,
        externalDomains: domainList.length,
        emails: emailList.length,
        phones: phoneList.length,
        handles: handleList.length,
        hashtags: hashtagList.length,
      },
    };
  }

  function collectOsintActorsAndNetwork(exportData) {
    const posts = exportData.posts || [];
    const actorMap = new Map();
    const postActors = new Map();
    const replyEdges = new Map();
    const firstEngagersByPost = [];

    const normalizeActorKey = (name, url) => {
      const ref = parseFacebookProfileReference(url);
      if (ref) return ref.url;
      if (url) {
        const parsed = safeParseUrl(url, 'https://www.facebook.com');
        if (parsed && isFacebookHost(parsed.hostname)) {
          return `https://www.facebook.com${parsed.pathname.replace(/\/+$/, '')}/`;
        }
      }
      return `name:${String(name || 'Unknown').trim().toLowerCase()}`;
    };

    const ensureActor = (name, url) => {
      const cleanName = String(name || '').trim();
      const cleanUrl = url ? String(url).trim() : '';
      const key = normalizeActorKey(cleanName, cleanUrl);
      let actor = actorMap.get(key);
      if (!actor) {
        actor = {
          key,
          id: `actor_${stableHash(key)}`,
          name: cleanName || 'Unknown',
          profileUrl: parseFacebookProfileReference(cleanUrl)?.url || cleanUrl,
          roles: new Set(),
          reactionCount: 0,
          commentCount: 0,
          replyCount: 0,
          reactionTypes: {},
          postIndices: new Set(),
          firstSeenPostIndex: null,
          lastSeenPostIndex: null,
          interactionOrder: 0,
        };
        actorMap.set(key, actor);
      } else {
        if ((!actor.name || actor.name === 'Unknown') && cleanName) actor.name = cleanName;
        if (!actor.profileUrl && cleanUrl) actor.profileUrl = parseFacebookProfileReference(cleanUrl)?.url || cleanUrl;
      }
      return actor;
    };

    const touchPost = (actor, postIndex) => {
      if (typeof postIndex !== 'number' || postIndex <= 0) return;
      actor.postIndices.add(postIndex);
      if (actor.firstSeenPostIndex == null || postIndex < actor.firstSeenPostIndex) actor.firstSeenPostIndex = postIndex;
      if (actor.lastSeenPostIndex == null || postIndex > actor.lastSeenPostIndex) actor.lastSeenPostIndex = postIndex;
      if (!postActors.has(postIndex)) postActors.set(postIndex, new Set());
      postActors.get(postIndex).add(actor.id);
    };

    const addReplyEdge = (sourceId, targetId, postIndex) => {
      if (!sourceId || !targetId || sourceId === targetId) return;
      const key = `${sourceId}|${targetId}`;
      let edge = replyEdges.get(key);
      if (!edge) {
        edge = { source: sourceId, target: targetId, type: 'replied_to', weight: 0, postIndices: new Set() };
        replyEdges.set(key, edge);
      }
      edge.weight += 1;
      if (postIndex) edge.postIndices.add(postIndex);
    };

    for (const p of posts) {
      const idx = p.index;
      const firstReactors = [];
      const firstCommenters = [];

      for (const r of p.reactors || []) {
        const actor = ensureActor(r.name, r.profileUrl);
        actor.roles.add('reactor');
        actor.reactionCount += 1;
        if (r.reactionType) {
          actor.reactionTypes[r.reactionType] = (actor.reactionTypes[r.reactionType] || 0) + 1;
        }
        touchPost(actor, idx);
        if (firstReactors.length < 5 && actor.name) {
          firstReactors.push({ id: actor.id, name: actor.name, profileUrl: actor.profileUrl || '', reactionType: r.reactionType || '' });
        }
      }

      const walkComments = (list, parentActor, depth) => {
        for (const c of list || []) {
          const actor = ensureActor(c.authorName, c.authorUrl);
          actor.roles.add(depth > 0 ? 'replier' : 'commenter');
          actor.commentCount += 1;
          if (depth > 0) actor.replyCount += 1;
          touchPost(actor, idx);
          if (depth > 0 && parentActor) addReplyEdge(parentActor.id, actor.id, idx);
          if (firstCommenters.length < 5 && actor.name && depth === 0) {
            firstCommenters.push({ id: actor.id, name: actor.name, profileUrl: actor.profileUrl || '' });
          }
          if (c.replies && c.replies.length) walkComments(c.replies, actor, depth + 1);
        }
      };
      walkComments(p.comments || [], null, 0);

      if (firstReactors.length || firstCommenters.length) {
        firstEngagersByPost.push({
          postIndex: idx,
          permalink: p.permalink || '',
          timestamp: p.timestampIso || p.timestamp || '',
          firstReactors,
          firstCommenters,
          note: 'Order reflects DOM/modal capture order, not guaranteed chronological order.',
        });
      }
    }

    const actors = Array.from(actorMap.values());
    for (const a of actors) {
      a.engagementScore =
        a.reactionCount +
        a.commentCount * 2 +
        a.replyCount * 2 +
        a.postIndices.size * 3;
    }
    actors.sort((a, b) => b.engagementScore - a.engagementScore || b.commentCount - a.commentCount || a.name.localeCompare(b.name));

    const serializeActor = (a, withPivot) => {
      const out = {
        id: a.id,
        name: a.name,
        profileUrl: a.profileUrl || '',
        roles: Array.from(a.roles),
        reactionCount: a.reactionCount,
        commentCount: a.commentCount,
        replyCount: a.replyCount,
        reactionTypes: a.reactionTypes,
        postCount: a.postIndices.size,
        postIndices: Array.from(a.postIndices).sort((x, y) => x - y),
        firstSeenPostIndex: a.firstSeenPostIndex,
        lastSeenPostIndex: a.lastSeenPostIndex,
        engagementScore: a.engagementScore,
      };
      if (withPivot && a.profileUrl) {
        out.pivotLinks = buildPivotLinks('facebook_profile', a.profileUrl, { name: a.name });
      }
      return out;
    };

    const topReactors = actors
      .filter((a) => a.reactionCount > 0)
      .sort((a, b) => b.reactionCount - a.reactionCount || b.engagementScore - a.engagementScore)
      .slice(0, 25)
      .map((a) => serializeActor(a, false));
    const topCommenters = actors
      .filter((a) => a.commentCount > 0)
      .sort((a, b) => b.commentCount - a.commentCount || b.replyCount - a.replyCount || b.engagementScore - a.engagementScore)
      .slice(0, 25)
      .map((a) => serializeActor(a, false));

    // Co-engagement is computed only for repeat/multi-post actors to avoid quadratic blow-up on huge reaction lists.
    const maxGraphNodes = Math.max(10, Number(CONFIG.maxGraphNodes) || 150);
    const maxGraphEdges = Math.max(20, Number(CONFIG.maxGraphEdges) || 500);
    const eligibleActors = actors
      .filter((a) => a.postIndices.size >= 2 || a.engagementScore >= 8)
      .slice(0, maxGraphNodes);
    const eligibleIds = new Set(eligibleActors.map((a) => a.id));

    const coEdgeMap = new Map();
    for (const [postIndex, actorIds] of postActors.entries()) {
      const ids = Array.from(actorIds).filter((id) => eligibleIds.has(id)).sort();
      if (ids.length < 2 || ids.length > 90) continue;
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const key = `${ids[i]}|${ids[j]}`;
          let edge = coEdgeMap.get(key);
          if (!edge) {
            edge = { source: ids[i], target: ids[j], type: 'co_engagement', weight: 0, postIndices: new Set() };
            coEdgeMap.set(key, edge);
          }
          edge.weight += 1;
          edge.postIndices.add(postIndex);
        }
      }
    }

    const serializeEdge = (e) => ({
      source: e.source,
      target: e.target,
      type: e.type,
      weight: e.weight,
      postIndices: Array.from(e.postIndices || []).sort((a, b) => a - b),
    });

    const coEdges = Array.from(coEdgeMap.values())
      .sort((a, b) => b.weight - a.weight || b.postIndices.size - a.postIndices.size)
      .slice(0, maxGraphEdges)
      .map(serializeEdge);
    const replyEdgeList = Array.from(replyEdges.values())
      .sort((a, b) => b.weight - a.weight)
      .slice(0, maxGraphEdges)
      .map(serializeEdge);

    const actorById = new Map(actors.map((a) => [a.id, a]));
    const nodeIds = new Set();
    for (const a of eligibleActors) nodeIds.add(a.id);
    for (const e of coEdges.concat(replyEdgeList)) {
      nodeIds.add(e.source);
      nodeIds.add(e.target);
    }
    const networkNodes = Array.from(nodeIds)
      .map((id) => actorById.get(id))
      .filter(Boolean)
      .slice(0, maxGraphNodes + 1)
      .map((a) => ({
        id: a.id,
        label: a.name || 'Unknown',
        type: 'actor',
        roles: Array.from(a.roles),
        profileUrl: a.profileUrl || '',
        reactionCount: a.reactionCount,
        commentCount: a.commentCount,
        postCount: a.postIndices.size,
        engagementScore: a.engagementScore,
      }));
    const nodeIdSet = new Set(networkNodes.map((n) => n.id));
    const validEdges = coEdges.concat(replyEdgeList).filter((e) => nodeIdSet.has(e.source) && nodeIdSet.has(e.target));

    const clusterEdges = validEdges.filter((e) => e.type === 'co_engagement' && e.weight >= 2);
    const clusterSource = clusterEdges.length ? clusterEdges : validEdges.filter((e) => e.type === 'co_engagement');
    const adj = new Map();
    for (const e of clusterSource) {
      if (!adj.has(e.source)) adj.set(e.source, new Set());
      if (!adj.has(e.target)) adj.set(e.target, new Set());
      adj.get(e.source).add(e.target);
      adj.get(e.target).add(e.source);
    }
    const visited = new Set();
    const clusters = [];
    for (const start of adj.keys()) {
      if (visited.has(start)) continue;
      const stack = [start];
      const members = [];
      visited.add(start);
      while (stack.length) {
        const cur = stack.pop();
        members.push(cur);
        for (const nxt of adj.get(cur) || []) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            stack.push(nxt);
          }
        }
      }
      if (members.length >= 2) {
        clusters.push({
          id: `cluster_${stableHash(members.slice().sort().join('|'))}`,
          size: members.length,
          actorIds: members.slice().sort(),
          names: members.map((id) => actorById.get(id)?.name || id).sort(),
        });
      }
    }
    clusters.sort((a, b) => b.size - a.size || a.names[0].localeCompare(b.names[0]));

    const actorDirectory = actors
      .slice(0, Math.max(50, Number(CONFIG.maxActorDirectory) || 1500))
      .map((a) => serializeActor(a, false));

    return {
      summary: {
        totalActors: actors.length,
        reactors: actors.filter((a) => a.reactionCount > 0).length,
        commenters: actors.filter((a) => a.commentCount > 0).length,
        replyAuthors: actors.filter((a) => a.replyCount > 0).length,
        repeatReactors: actors.filter((a) => a.reactionCount >= 2).length,
        repeatCommenters: actors.filter((a) => a.commentCount >= 2).length,
        multiPostActors: actors.filter((a) => a.postIndices.size >= 2).length,
        networkNodes: networkNodes.length,
        networkEdges: validEdges.length,
      },
      topReactors,
      topCommenters,
      actors: actorDirectory,
      firstEngagersByPost: firstEngagersByPost.slice(0, 150),
      coEngagementClusters: clusters.slice(0, 20),
      network: {
        directed: false,
        nodes: networkNodes,
        edges: validEdges,
        note: 'Co-engagement edges connect actors appearing on the same posts (repeat actors preferred). Replied-to edges come from nested comment/reply relationships. Edge counts are behavioral leads, not proof of coordination.',
      },
    };
  }

  function parsePostEpochSeconds(p) {
    let u = Number(p && p.utime);
    if (Number.isFinite(u) && u > 0) {
      if (u > 1e14) u = Math.floor(u / 1e6);
      else if (u > 1e12) u = Math.floor(u / 1000);
      if (u > 1000000000 && u < 4000000000) return Math.floor(u);
    }
    if (p && p.timestampIso) {
      const ms = Date.parse(p.timestampIso);
      if (Number.isFinite(ms)) return Math.floor(ms / 1000);
    }
    if (p && p.timestamp) {
      const ms = Date.parse(p.timestamp);
      if (Number.isFinite(ms)) return Math.floor(ms / 1000);
    }
    return 0;
  }

  function getIsoWeekKey(epochSec) {
    const d = new Date(epochSec * 1000);
    const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = utc.getUTCDay() || 7;
    utc.setUTCDate(utc.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
    return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  }

  function collectOsintTimeline(exportData) {
    const posts = exportData.posts || [];
    const timed = [];
    for (const p of posts) {
      const epoch = parsePostEpochSeconds(p);
      if (epoch > 0) {
        timed.push({
          postIndex: p.index,
          epoch,
          iso: new Date(epoch * 1000).toISOString(),
          timestamp: p.timestamp || p.timestampIso || '',
          permalink: p.permalink || '',
        });
      }
    }
    timed.sort((a, b) => a.epoch - b.epoch);

    const byDay = {};
    const byWeek = {};
    const byMonth = {};
    const byYear = {};
    const hourDistribution = new Array(24).fill(0);
    const weekdayDistribution = new Array(7).fill(0);
    for (const t of timed) {
      const d = new Date(t.epoch * 1000);
      const day = d.toISOString().slice(0, 10);
      const month = day.slice(0, 7);
      const year = day.slice(0, 4);
      const week = getIsoWeekKey(t.epoch);
      byDay[day] = (byDay[day] || 0) + 1;
      byWeek[week] = (byWeek[week] || 0) + 1;
      byMonth[month] = (byMonth[month] || 0) + 1;
      byYear[year] = (byYear[year] || 0) + 1;
      hourDistribution[d.getUTCHours()] += 1;
      weekdayDistribution[d.getUTCDay()] += 1;
    }

    const sortedObject = (obj) => {
      const out = {};
      for (const key of Object.keys(obj).sort()) out[key] = obj[key];
      return out;
    };

    const gaps = [];
    for (let i = 1; i < timed.length; i++) {
      const gapHours = (timed[i].epoch - timed[i - 1].epoch) / 3600;
      gaps.push({
        fromPostIndex: timed[i - 1].postIndex,
        toPostIndex: timed[i].postIndex,
        from: timed[i - 1].iso,
        to: timed[i].iso,
        gapHours: Math.round(gapHours * 100) / 100,
        gapDays: Math.round((gapHours / 24) * 100) / 100,
      });
    }
    const largestGaps = gaps.slice().sort((a, b) => b.gapHours - a.gapHours).slice(0, 15);

    const bursts = [];
    let i = 0;
    while (i < timed.length) {
      let j = i;
      while (j + 1 < timed.length && timed[j + 1].epoch - timed[i].epoch <= 3600) j++;
      if (j - i + 1 >= 3) {
        bursts.push({
          start: timed[i].iso,
          end: timed[j].iso,
          postCount: j - i + 1,
          postIndices: timed.slice(i, j + 1).map((t) => t.postIndex),
          windowMinutes: Math.round(((timed[j].epoch - timed[i].epoch) / 60) * 100) / 100,
        });
        i = j + 1;
      } else {
        i++;
      }
    }

    const activeDays = Object.keys(byDay).length;
    const spanDays = timed.length > 1 ? (timed[timed.length - 1].epoch - timed[0].epoch) / 86400 : 0;
    const transparency = exportData?.pageInfo?.transparency || {};

    return {
      methodologyNote: 'All timeline values use timestamps parsed from captured posts (UTC buckets). Relative labels such as "2h" without an absolute timestamp are excluded from numeric timeline statistics.',
      totalTimestampedPosts: timed.length,
      totalUntimestampedPosts: Math.max(0, posts.length - timed.length),
      range: timed.length
        ? {
            first: timed[0].iso,
            last: timed[timed.length - 1].iso,
            spanDays: Math.round(spanDays * 100) / 100,
            activeDays,
            averagePostsPerActiveDay: activeDays ? Math.round((timed.length / activeDays) * 100) / 100 : 0,
            averagePostsPerSpanDay: spanDays > 0 ? Math.round((timed.length / (spanDays + 1)) * 100) / 100 : timed.length,
          }
        : null,
      frequencyByDay: sortedObject(byDay),
      frequencyByWeek: sortedObject(byWeek),
      frequencyByMonth: sortedObject(byMonth),
      frequencyByYear: sortedObject(byYear),
      postingHourDistributionUtc: hourDistribution,
      weekdayDistributionUtc: {
        sunday: weekdayDistribution[0],
        monday: weekdayDistribution[1],
        tuesday: weekdayDistribution[2],
        wednesday: weekdayDistribution[3],
        thursday: weekdayDistribution[4],
        friday: weekdayDistribution[5],
        saturday: weekdayDistribution[6],
      },
      largestGaps,
      publishingBursts: bursts.slice(0, 50),
      pageHistory: {
        creationDate: transparency.creationDate || '',
        nameChanges: transparency.nameChanges || [],
        adminLocations: transparency.adminLocations || [],
        managedBy: transparency.managedBy || [],
        adLibraryInfo: transparency.adLibraryInfo || [],
        historyItems: transparency.historyItems || [],
      },
    };
  }

  function getCanonicalMediaUrl(rawUrl) {
    let raw = String(rawUrl || '').trim();
    if (!raw) return '';
    const parsed = safeParseUrl(raw, 'https://www.facebook.com');
    if (!parsed) return raw;
    if (/\/safe_image\.php$/i.test(parsed.pathname)) {
      const inner = parsed.searchParams.get('url');
      if (inner) {
        const innerUrl = safeParseUrl(inner);
        if (innerUrl) return innerUrl.toString();
      }
    }
    return unwrapExternalRedirectUrl(parsed.toString()) || parsed.toString();
  }

  function getMediaAssetIdentity(rawUrl) {
    const url = getCanonicalMediaUrl(rawUrl);
    if (!url) return { key: '', url: '' };
    const mediaId = extractMediaIdFromUrl(url);
    if (mediaId) return { key: `id:${mediaId}`, url, mediaId };
    const parsed = safeParseUrl(url);
    if (!parsed) return { key: `raw:${stableHash(url)}`, url, mediaId: '' };
    return {
      key: `url:${parsed.hostname.toLowerCase()}${parsed.pathname}`,
      url,
      mediaId: '',
    };
  }

  function collectOsintMedia(exportData) {
    const posts = exportData.posts || [];
    const assets = new Map();
    let totalOccurrences = 0;

    const addAsset = (rawUrl, kind, postIndex, context, extra) => {
      const identity = getMediaAssetIdentity(rawUrl);
      if (!identity.key || !identity.url) return;
      if (/^data:/i.test(identity.url)) return;
      let rec = assets.get(identity.key);
      if (!rec) {
        rec = {
          key: identity.key,
          url: identity.url,
          mediaId: identity.mediaId || '',
          kinds: new Set(),
          urls: new Set(),
          postIndices: new Set(),
          contexts: new Set(),
          occurrenceCount: 0,
          occurrences: [],
          alt: '',
          width: null,
          height: null,
          firstSeenPostIndex: null,
          lastSeenPostIndex: null,
        };
        assets.set(identity.key, rec);
      }
      totalOccurrences += 1;
      rec.occurrenceCount += 1;
      rec.kinds.add(kind);
      rec.urls.add(identity.url);
      if (context) rec.contexts.add(context);
      if (extra && extra.alt && !rec.alt) rec.alt = extra.alt;
      if (extra && extra.width && !rec.width) rec.width = extra.width;
      if (extra && extra.height && !rec.height) rec.height = extra.height;
      if (typeof postIndex === 'number' && postIndex > 0) {
        rec.postIndices.add(postIndex);
        if (rec.firstSeenPostIndex == null || postIndex < rec.firstSeenPostIndex) rec.firstSeenPostIndex = postIndex;
        if (rec.lastSeenPostIndex == null || postIndex > rec.lastSeenPostIndex) rec.lastSeenPostIndex = postIndex;
      }
      if (rec.occurrences.length < 30) {
        rec.occurrences.push({
          postIndex: postIndex || null,
          context: context || '',
          kind,
          url: identity.url,
        });
      }
    };

    for (const p of posts) {
      for (const img of p.media?.images || []) {
        addAsset(img.url || '', 'image', p.index, 'post_image', { alt: img.alt || '', width: img.width, height: img.height });
      }
      for (const video of p.media?.videos || []) {
        if (video.url) addAsset(video.url, 'video', p.index, 'post_video', {});
        if (video.poster) addAsset(video.poster, 'video_poster', p.index, 'post_video_poster', {});
      }
      const walkCommentMedia = (list) => {
        for (const c of list || []) {
          for (const mUrl of c.mediaUrls || []) {
            addAsset(mUrl, 'comment_image', p.index, 'comment_image', {});
          }
          if (c.replies && c.replies.length) walkCommentMedia(c.replies);
        }
      };
      walkCommentMedia(p.comments || []);
    }

    const list = Array.from(assets.values()).map((rec) => {
      const kinds = Array.from(rec.kinds);
      const isVisual = kinds.some((k) => ['image', 'video_poster', 'comment_image'].includes(k));
      const out = {
        id: `media_${stableHash(rec.key)}`,
        key: rec.key,
        mediaId: rec.mediaId || '',
        url: rec.url,
        urls: Array.from(rec.urls).slice(0, 8),
        kinds,
        postIndices: Array.from(rec.postIndices).sort((a, b) => a - b),
        postCount: rec.postIndices.size,
        occurrenceCount: rec.occurrenceCount,
        contexts: Array.from(rec.contexts),
        occurrences: rec.occurrences,
        alt: rec.alt || '',
        width: rec.width || null,
        height: rec.height || null,
        firstSeenPostIndex: rec.firstSeenPostIndex,
        lastSeenPostIndex: rec.lastSeenPostIndex,
      };
      if (isVisual) out.pivotLinks = buildPivotLinks('media_url', rec.url);
      if (rec.mediaId) out.facebookMediaUrl = /^\d+$/.test(rec.mediaId) ? `https://www.facebook.com/${rec.mediaId}` : '';
      return out;
    }).sort((a, b) => b.occurrenceCount - a.occurrenceCount || b.postCount - a.postCount);

    const reused = list
      .filter((a) => a.postCount > 1 || a.occurrenceCount > 1)
      .sort((a, b) => b.postCount - a.postCount || b.occurrenceCount - a.occurrenceCount)
      .slice(0, 150);
    const byKind = {};
    for (const a of list) {
      for (const k of a.kinds) byKind[k] = (byKind[k] || 0) + 1;
    }

    return {
      methodologyNote: 'Media assets are grouped by Facebook media ID when available, otherwise by hostname+pathname (query signatures ignored). Reused assets are candidates for visual verification, not proof of manipulation.',
      totalOccurrences,
      uniqueAssets: list.length,
      reusedAssetCount: list.filter((a) => a.postCount > 1 || a.occurrenceCount > 1).length,
      byKind,
      reusedAssets: reused,
      assets: list,
    };
  }

  const OSINT_STOPWORDS = new Set(
    (
      'the a an and or but if then than so because as of to in on at by for with from into over under again further once here there when where why how all any both each few more most other some such no nor not only own same too very can will just should now is are was were be been being have has had having do does did doing would could ought i me my myself we our ours ourselves you your yours yourself yourselves he him his himself she her hers herself it its itself they them their theirs themselves what which who whom this that these those am about above after against before below between during through while up down out off also via per vs etc amp http https www com org net facebook fb post posts page pages comment comments share shares like likes see more less new update updates today yesterday photo photos video videos'
    ).split(/\s+/)
  );

  function tokenizeContentText(text) {
    if (!text || typeof text !== 'string') return [];
    const matches = text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]{2,}/gu);
    return matches || [];
  }

  function detectLanguageHint(text) {
    if (!text || typeof text !== 'string') return { code: 'unknown', label: 'Unknown', confidence: 0 };
    const letters = (text.match(/\p{L}/gu) || []).length;
    if (!letters) return { code: 'unknown', label: 'Unknown', confidence: 0 };
    const scriptCounts = {
      arabic: (text.match(/[\u0600-\u06FF]/g) || []).length,
      cyrillic: (text.match(/[\u0400-\u04FF]/g) || []).length,
      han: (text.match(/[\u4E00-\u9FFF]/g) || []).length,
      devanagari: (text.match(/[\u0900-\u097F]/g) || []).length,
      hebrew: (text.match(/[\u0590-\u05FF]/g) || []).length,
      greek: (text.match(/[\u0370-\u03FF]/g) || []).length,
      hangul: (text.match(/[\uAC00-\uD7AF]/g) || []).length,
      thai: (text.match(/[\u0E00-\u0E7F]/g) || []).length,
    };
    const scriptLabels = {
      arabic: { code: 'ar', label: 'Arabic script' },
      cyrillic: { code: 'ru', label: 'Cyrillic script' },
      han: { code: 'zh', label: 'Han/CJK script' },
      devanagari: { code: 'hi', label: 'Devanagari script' },
      hebrew: { code: 'he', label: 'Hebrew script' },
      greek: { code: 'el', label: 'Greek script' },
      hangul: { code: 'ko', label: 'Hangul script' },
      thai: { code: 'th', label: 'Thai script' },
    };
    let topScript = '';
    let topCount = 0;
    for (const [name, count] of Object.entries(scriptCounts)) {
      if (count > topCount) {
        topCount = count;
        topScript = name;
      }
    }
    if (topScript && topCount / letters >= 0.25) {
      const info = scriptLabels[topScript];
      return { code: info.code, label: info.label, confidence: Math.round((topCount / letters) * 100) / 100 };
    }

    const languageWords = {
      en: ['the', 'and', 'you', 'that', 'this', 'with', 'have', 'from', 'for', 'not', 'are', 'was', 'were', 'will', 'our', 'your'],
      es: ['que', 'los', 'las', 'para', 'por', 'con', 'una', 'uno', 'del', 'este', 'esta', 'como', 'más', 'pero', 'son', 'fue'],
      fr: ['les', 'des', 'pour', 'dans', 'une', 'avec', 'est', 'sur', 'pas', 'vous', 'nous', 'mais', 'plus', 'cette', 'aux'],
      de: ['und', 'der', 'die', 'das', 'mit', 'für', 'nicht', 'ein', 'eine', 'auf', 'von', 'ist', 'wir', 'sie', 'auch', 'werden'],
      pt: ['que', 'para', 'com', 'uma', 'não', 'dos', 'das', 'por', 'mais', 'como', 'mas', 'foi', 'são', 'seus', 'nossa'],
      id: ['yang', 'dan', 'untuk', 'dengan', 'tidak', 'dari', 'dalam', 'akan', 'pada', 'ini', 'itu', 'kami', 'kita', 'adalah'],
      tr: ['ve', 'bir', 'için', 'ile', 'bu', 'da', 'de', 'olan', 'daha', 'çok', 'gibi', 'kadar', 'ama', 'değil', 'olarak'],
    };
    const tokens = tokenizeContentText(text);
    const scores = {};
    for (const [code, words] of Object.entries(languageWords)) {
      const set = new Set(words);
      let score = 0;
      for (const token of tokens) if (set.has(token)) score += 1;
      scores[code] = score;
    }
    const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] > 0) {
      const total = Object.values(scores).reduce((a, b) => a + b, 0);
      return {
        code: best[0],
        label: best[0].toUpperCase(),
        confidence: total ? Math.round((best[1] / total) * 100) / 100 : 0,
      };
    }
    return { code: 'unknown', label: 'Unknown / too short', confidence: 0 };
  }

  function collectOsintContent(exportData, timeline) {
    const posts = exportData.posts || [];
    const positiveWords = new Set('good great excellent amazing success successful win won progress hope support proud happy love beautiful brave hero freedom peace reform truth honest transparent help rescue recover improve better best welcome congratulations thank thanks'.split(/\s+/));
    const negativeWords = new Set('bad worst crisis danger dangerous warning urgent attack killed dead death injured wounded fraud scam fake liar lie corrupt corruption crime criminal arrested prison war violence explosion bomb disaster fail failed failure problem threat hate angry sad terrible horrible shocking chaos illegal abuse'.split(/\s+/));
    const claimCueRe = /\b(?:announce|announced|announcement|breaking|urgent|report|reports|confirmed|confirm|official|claim|claims|warning|notice|election|attack|killed|arrested|fraud|scam|fake|exclusive|source|investigation|statement|alert)\b/i;

    const keywordStats = new Map();
    const languageCounts = new Map();
    const sentimentByMonth = new Map();
    const repeatedGroups = new Map();
    const featurePosts = {
      hashtag: new Map(),
      domain: new Map(),
      keyword: new Map(),
    };
    const claimCandidates = [];
    const claimSeen = new Set();
    let totalPos = 0;
    let totalNeg = 0;
    let totalWords = 0;
    const postByIdx = new Map();

    for (const p of posts) {
      postByIdx.set(p.index, p);
      const text = [p.text || '', p.sharedPost?.text || ''].filter(Boolean).join('\n');
      const tokens = tokenizeContentText(text);
      totalWords += tokens.length;
      const lang = detectLanguageHint(text);
      if (!languageCounts.has(lang.code)) {
        languageCounts.set(lang.code, { code: lang.code, label: lang.label, posts: 0, words: 0 });
      }
      const lc = languageCounts.get(lang.code);
      lc.posts += 1;
      lc.words += tokens.length;

      let pos = 0;
      let neg = 0;
      const seenInPost = new Set();
      for (const token of tokens) {
        if (OSINT_STOPWORDS.has(token) || token.length < 3 || /^\d+$/.test(token)) continue;
        if (positiveWords.has(token)) pos += 1;
        if (negativeWords.has(token)) neg += 1;
        if (!seenInPost.has(token)) {
          seenInPost.add(token);
          let ks = keywordStats.get(token);
          if (!ks) {
            ks = { term: token, count: 0, postIndices: new Set() };
            keywordStats.set(token, ks);
          }
          ks.count += 1;
          ks.postIndices.add(p.index);
        }
      }
      totalPos += pos;
      totalNeg += neg;

      const epoch = parsePostEpochSeconds(p);
      const month = epoch ? new Date(epoch * 1000).toISOString().slice(0, 7) : '';
      if (month) {
        if (!sentimentByMonth.has(month)) sentimentByMonth.set(month, { month, posts: 0, positiveHits: 0, negativeHits: 0 });
        const sm = sentimentByMonth.get(month);
        sm.posts += 1;
        sm.positiveHits += pos;
        sm.negativeHits += neg;
      }

      for (const m of text.matchAll(/(?:^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{2,60})/gu)) {
        const tag = m[1].toLowerCase();
        if (!featurePosts.hashtag.has(tag)) featurePosts.hashtag.set(tag, new Set());
        featurePosts.hashtag.get(tag).add(p.index);
      }
      for (const link of p.links || []) {
        const parsed = safeParseUrl(unwrapExternalRedirectUrl(link.url || ''));
        if (parsed && !isPlatformInfraHost(parsed.hostname)) {
          const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
          if (!featurePosts.domain.has(host)) featurePosts.domain.set(host, new Set());
          featurePosts.domain.get(host).add(p.index);
        }
      }

      const normalizedForDup = text
        .toLowerCase()
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (normalizedForDup.length >= 40) {
        if (!repeatedGroups.has(normalizedForDup)) repeatedGroups.set(normalizedForDup, []);
        repeatedGroups.get(normalizedForDup).push(p.index);
      }

      const sentences = text.split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length >= 25 && s.length <= 320);
      let claimsThisPost = 0;
      for (const sentence of sentences) {
        if (claimsThisPost >= 2) break;
        const hasDigitOrDate = /\d/.test(sentence) || /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(sentence);
        if (!claimCueRe.test(sentence) && !hasDigitOrDate) continue;
        const key = sentence.toLowerCase().replace(/\s+/g, ' ').slice(0, 180);
        if (claimSeen.has(key)) continue;
        claimSeen.add(key);
        claimCandidates.push({
          id: `claim_${stableHash(key)}`,
          postIndex: p.index,
          timestamp: p.timestampIso || p.timestamp || '',
          permalink: p.permalink || '',
          cueMatched: claimCueRe.test(sentence),
          hasDigitOrDate,
          sentence,
        });
        claimsThisPost += 1;
      }
    }

    const topKeywords = Array.from(keywordStats.values())
      .map((k) => ({
        term: k.term,
        count: k.count,
        postCount: k.postIndices.size,
        postIndices: Array.from(k.postIndices).sort((a, b) => a - b).slice(0, 100),
      }))
      .sort((a, b) => b.postCount - a.postCount || b.count - a.count || a.term.localeCompare(b.term))
      .slice(0, 100);
    for (const kw of topKeywords) {
      if (kw.postCount >= 2) featurePosts.keyword.set(kw.term, new Set(kw.postIndices));
    }

    const repeatedPosts = Array.from(repeatedGroups.entries())
      .filter(([, indices]) => indices.length > 1)
      .map(([normalized, indices]) => ({
        id: `repeat_${stableHash(normalized)}`,
        postCount: indices.length,
        postIndices: indices.slice().sort((a, b) => a - b),
        excerpt: normalized.slice(0, 240),
      }))
      .sort((a, b) => b.postCount - a.postCount)
      .slice(0, 50);

    const narrativeClusters = [];
    for (const [featureType, map] of Object.entries(featurePosts)) {
      for (const [feature, indexSet] of map.entries()) {
        const indices = Array.from(indexSet).sort((a, b) => a - b);
        if (indices.length < 2) continue;
        if (posts.length >= 8 && indices.length > Math.max(4, Math.floor(posts.length * 0.75))) continue;
        narrativeClusters.push({
          id: `narr_${featureType}_${stableHash(feature)}`,
          featureType,
          feature,
          postCount: indices.length,
          postIndices: indices.slice(0, 100),
        });
      }
    }
    narrativeClusters.sort((a, b) => b.postCount - a.postCount || a.feature.localeCompare(b.feature));

    const sentimentTimeline = Array.from(sentimentByMonth.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => ({
        month: m.month,
        posts: m.posts,
        positiveHits: m.positiveHits,
        negativeHits: m.negativeHits,
        polarity: m.positiveHits + m.negativeHits ? Math.round(((m.positiveHits - m.negativeHits) / (m.positiveHits + m.negativeHits)) * 100) / 100 : 0,
      }));

    return {
      methodologyNote: 'Language, keyword, sentiment, and claim signals are lightweight offline heuristics for triage. They are not factual verification or coordination proof.',
      totalWordsAnalyzed: totalWords,
      languageHints: Array.from(languageCounts.values()).sort((a, b) => b.words - a.words || b.posts - a.posts),
      topKeywords,
      repeatedPostGroups: repeatedPosts,
      narrativeClusters: narrativeClusters.slice(0, 40),
      claimCandidates: claimCandidates.slice(0, 80),
      sentimentHeuristic: {
        note: 'Lexicon-based positive/negative word hit counts; sarcasm, negation, and context are not modeled.',
        positiveHits: totalPos,
        negativeHits: totalNeg,
        polarity: totalPos + totalNeg ? Math.round(((totalPos - totalNeg) / (totalPos + totalNeg)) * 100) / 100 : 0,
        byMonth: sentimentTimeline,
      },
    };
  }

  function enrichExportEvidence(exportData) {
    const exportedAt = exportData.exportedAt || new Date().toISOString();
    const pageUrl = exportData.pageInfo?.url || '';
    const pageId = exportData.pageInfo?.pageId || '';
    for (const p of exportData.posts || []) {
      const postKey = p.postId || stableHash([p.permalink, p.author?.url, p.text, p.timestampIso].join('|'));
      if (!p.evidenceId) p.evidenceId = `post_${postKey}`;
      p.provenance = Object.assign({
        source: 'facebook_session_capture',
        method: 'dom+passive_network',
        sourceUrl: p.permalink || pageUrl,
        capturedAt: p.capturedAt || exportedAt,
        confidence: p.permalink ? 'observed' : 'observed-partial',
      }, p.provenance || {});

      for (const r of p.reactors || []) {
        if (!r.evidenceId) {
          r.evidenceId = `reactor_${stableHash([postKey, r.profileUrl || r.name || '', r.reactionType || ''].join('|'))}`;
        }
        r.provenance = Object.assign({
          source: 'reactions_dialog_or_graphql',
          postIndex: p.index,
          postId: p.postId || '',
        }, r.provenance || {});
      }

      const walk = (comments, parentId) => {
        for (const c of comments || []) {
          const commentKey = [postKey, parentId || '', c.commentUrl || '', c.authorUrl || c.authorName || '', c.timestamp || '', c.text || ''].join('|');
          if (!c.evidenceId) c.evidenceId = `comment_${stableHash(commentKey)}`;
          c.provenance = Object.assign({
            source: 'comments_dom_or_graphql',
            postIndex: p.index,
            postId: p.postId || '',
            sourceUrl: c.commentUrl || p.permalink || pageUrl,
            capturedAt: p.capturedAt || exportedAt,
            confidence: c.commentUrl ? 'observed-linked' : 'observed',
          }, c.provenance || {});
          if (c.replies && c.replies.length) walk(c.replies, c.evidenceId);
        }
      };
      walk(p.comments || [], '');
    }
  }

  function buildOsintAnalysis(exportData) {
    const mode = CONFIG.analysisMode || 'full';
    const analysis = {
      analysisVersion: '1.0',
      generatedAt: new Date().toISOString(),
      mode,
      methodologyNote: 'All findings are derived from data captured in the current logged-in browser session. Observations are separated from heuristic/inferred leads; validate before relying on any conclusion.',
      pageLink: {
        name: exportData.pageInfo?.name || '',
        pageId: exportData.pageInfo?.pageId || '',
        url: exportData.pageInfo?.url || '',
        pivotLinks: buildPivotLinks('page', exportData.pageInfo?.url || '', {
          pageId: exportData.pageInfo?.pageId || '',
          name: exportData.pageInfo?.name || '',
        }),
      },
      entities: null,
      actors: null,
      timeline: null,
      media: null,
      content: null,
      snapshotDiff: null,
    };
    if (mode === 'off') return analysis;

    try {
      analysis.entities = extractOsintEntities(exportData);
    } catch (err) {
      console.warn('[FB Exporter] Entity extraction failed:', err);
      analysis.entities = { error: String(err && err.message || err), facebookProfiles: [], externalDomains: [], emails: [], phones: [], handles: [], hashtags: [] };
    }
    try {
      analysis.timeline = collectOsintTimeline(exportData);
    } catch (err) {
      console.warn('[FB Exporter] Timeline analysis failed:', err);
      analysis.timeline = { error: String(err && err.message || err) };
    }
    if (mode !== 'basic') {
      try {
        analysis.actors = collectOsintActorsAndNetwork(exportData);
      } catch (err) {
        console.warn('[FB Exporter] Actor/network analysis failed:', err);
        analysis.actors = { error: String(err && err.message || err), actors: [], network: { nodes: [], edges: [] } };
      }
      try {
        analysis.media = collectOsintMedia(exportData);
      } catch (err) {
        console.warn('[FB Exporter] Media analysis failed:', err);
        analysis.media = { error: String(err && err.message || err), assets: [] };
      }
      try {
        analysis.content = collectOsintContent(exportData, analysis.timeline);
      } catch (err) {
        console.warn('[FB Exporter] Content analysis failed:', err);
        analysis.content = { error: String(err && err.message || err) };
      }
    }
    return analysis;
  }

  async function computeMediaHashes(exportData, options = {}) {
    const assets = exportData?.analysis?.media?.assets || [];
    if (!assets.length) return { attempted: 0, hashed: 0, failed: 0 };
    if (typeof fetch !== 'function' || typeof crypto === 'undefined' || !crypto.subtle) {
      return { attempted: 0, hashed: 0, failed: 0, reason: 'fetch or WebCrypto unavailable' };
    }
    const max = Math.max(1, Number(options.max || CONFIG.maxMediaHashes) || 100);
    let attempted = 0;
    let hashed = 0;
    let failed = 0;
    for (const asset of assets) {
      if (attempted >= max || state.stopped) break;
      if (asset.sha256 || !/^https?:\/\//i.test(asset.url || '')) continue;
      if (!asset.kinds?.some((k) => ['image', 'video_poster', 'comment_image', 'video'].includes(k))) continue;
      attempted += 1;
      try {
        const resp = await fetch(asset.url, { credentials: 'omit' });
        if (!resp || !resp.ok) {
          failed += 1;
          continue;
        }
        const blob = await resp.blob();
        if (blob.size > 60 * 1024 * 1024) {
          failed += 1;
          asset.hashNote = 'skipped: larger than 60 MB';
          continue;
        }
        const buf = await blob.arrayBuffer();
        const digest = await crypto.subtle.digest('SHA-256', buf);
        const bytes = new Uint8Array(digest);
        asset.sha256 = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
        asset.byteLength = blob.size;
        asset.mimeType = blob.type || '';
        asset.sha256Source = 'browser-fetch';
        hashed += 1;
      } catch (err) {
        failed += 1;
        asset.hashError = String(err && err.message || err).slice(0, 160);
      }
    }
    return { attempted, hashed, failed };
  }

  function buildPostLookup(exportData) {
    const map = new Map();
    for (const p of exportData?.posts || []) {
      const key = p.postId || p.evidenceId || `idx:${p.index}`;
      map.set(key, p);
    }
    return map;
  }

  function computeSnapshotDiff(currentExport, previousRecordOrExport) {
    const prevExport = previousRecordOrExport?.data || previousRecordOrExport;
    if (!currentExport || !prevExport) {
      return { available: false, reason: 'No previous snapshot supplied.' };
    }
    const prevSavedAt = previousRecordOrExport?.savedAt || prevExport.exportedAt || '';
    const prevPosts = buildPostLookup(prevExport);
    const curPosts = buildPostLookup(currentExport);

    const describePost = (p) => ({
      postId: p.postId || p.evidenceId || '',
      index: p.index,
      permalink: p.permalink || '',
      timestamp: p.timestampIso || p.timestamp || '',
      excerpt: String(p.text || p.sharedPost?.text || '').replace(/\s+/g, ' ').slice(0, 220),
      reactionsTotal: p.reactionsSummary?.totalText || '',
      commentsCaptured: countTotalComments(p.comments || []),
      reactorsCaptured: (p.reactors || []).length,
    });

    const postsAdded = [];
    const postsRemoved = [];
    const postsChanged = [];
    let commentsAdded = 0;
    let commentsRemoved = 0;
    let reactorsAdded = 0;
    let reactorsRemoved = 0;

    const collectCommentKeys = (comments, set, prefix) => {
      for (const c of comments || []) {
        const key = c.evidenceId || stableHash([c.commentUrl || '', c.authorUrl || c.authorName || '', c.timestamp || '', c.text || ''].join('|'));
        set.add(key);
        if (c.replies && c.replies.length) collectCommentKeys(c.replies, set, prefix);
      }
    };
    const collectReactorKeys = (reactors) => {
      const set = new Set();
      for (const r of reactors || []) {
        set.add(r.evidenceId || stableHash([r.profileUrl || r.name || '', r.reactionType || ''].join('|')));
      }
      return set;
    };

    for (const [key, p] of curPosts.entries()) {
      if (!prevPosts.has(key)) {
        postsAdded.push(describePost(p));
        continue;
      }
      const before = prevPosts.get(key);
      const prevComments = new Set();
      const curComments = new Set();
      collectCommentKeys(before.comments || [], prevComments, key);
      collectCommentKeys(p.comments || [], curComments, key);
      const prevReactors = collectReactorKeys(before.reactors || []);
      const curReactors = collectReactorKeys(p.reactors || []);
      let localCAdd = 0;
      let localCRem = 0;
      let localRAdd = 0;
      let localRRem = 0;
      for (const k of curComments) if (!prevComments.has(k)) localCAdd += 1;
      for (const k of prevComments) if (!curComments.has(k)) localCRem += 1;
      for (const k of curReactors) if (!prevReactors.has(k)) localRAdd += 1;
      for (const k of prevReactors) if (!curReactors.has(k)) localRRem += 1;
      commentsAdded += localCAdd;
      commentsRemoved += localCRem;
      reactorsAdded += localRAdd;
      reactorsRemoved += localRRem;
      const textChanged = (before.text || '') !== (p.text || '');
      const reactionsChanged = (before.reactionsSummary?.totalText || '') !== (p.reactionsSummary?.totalText || '');
      if (localCAdd || localCRem || localRAdd || localRRem || textChanged || reactionsChanged) {
        postsChanged.push(Object.assign(describePost(p), {
          delta: {
            commentsAdded: localCAdd,
            commentsRemoved: localCRem,
            reactorsAdded: localRAdd,
            reactorsRemoved: localRRem,
            textChanged,
            reactionsChanged,
          },
        }));
      }
    }
    for (const [key, p] of prevPosts.entries()) {
      if (!curPosts.has(key)) postsRemoved.push(describePost(p));
    }

    return {
      available: true,
      previousSavedAt: prevSavedAt,
      currentGeneratedAt: currentExport.exportedAt || new Date().toISOString(),
      summary: {
        postsBefore: prevPosts.size,
        postsAfter: curPosts.size,
        postsAdded: postsAdded.length,
        postsRemoved: postsRemoved.length,
        postsChanged: postsChanged.length,
        commentsAdded,
        commentsRemoved,
        reactorsAdded,
        reactorsRemoved,
      },
      postsAdded: postsAdded.slice(0, 200),
      postsRemoved: postsRemoved.slice(0, 200),
      postsChanged: postsChanged.slice(0, 200),
    };
  }

  function buildGraphFromExport(exportData) {
    if (!exportData) exportData = buildExportObject();
    if (!exportData?.analysis?.actors?.network) {
      const analysis = buildOsintAnalysis(exportData);
      if (analysis.actors?.network) {
        exportData.analysis = Object.assign(exportData.analysis || {}, { actors: analysis.actors });
      }
    }
    const network = exportData?.analysis?.actors?.network || { nodes: [], edges: [] };
    const nodes = (network.nodes || []).map((n) => ({
      id: n.id,
      label: n.label || n.id,
      type: n.type || 'actor',
      roles: Array.isArray(n.roles) ? n.roles : [],
      profileUrl: n.profileUrl || '',
      reactionCount: n.reactionCount || 0,
      commentCount: n.commentCount || 0,
      postCount: n.postCount || 0,
      engagementScore: n.engagementScore || 0,
    }));
    const nodeIds = new Set(nodes.map((n) => n.id));
    const edges = (network.edges || [])
      .filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target))
      .map((e) => ({
        source: e.source,
        target: e.target,
        type: e.type || 'co_engagement',
        weight: e.weight || 0,
        postIndices: e.postIndices || [],
      }));
    return {
      directed: Boolean(network.directed),
      generatedAt: new Date().toISOString(),
      page: {
        name: exportData?.pageInfo?.name || '',
        pageId: exportData?.pageInfo?.pageId || '',
        url: exportData?.pageInfo?.url || '',
      },
      nodes,
      edges,
    };
  }

  function buildGraphML(exportData) {
    const graph = buildGraphFromExport(exportData);
    const lines = [];
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push('<graphml xmlns="http://graphml.graphdrawing.org/xmlns" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://graphml.graphdrawing.org/xmlns http://graphml.graphdrawing.org/xmlns/1.0/graphml.xsd">');
    const keys = [
      ['n_label', 'node', 'label', 'string'],
      ['n_roles', 'node', 'roles', 'string'],
      ['n_profile', 'node', 'profileUrl', 'string'],
      ['n_reactions', 'node', 'reactionCount', 'int'],
      ['n_comments', 'node', 'commentCount', 'int'],
      ['n_posts', 'node', 'postCount', 'int'],
      ['n_score', 'node', 'engagementScore', 'int'],
      ['e_type', 'edge', 'type', 'string'],
      ['e_weight', 'edge', 'weight', 'int'],
      ['e_posts', 'edge', 'postIndices', 'string'],
    ];
    for (const [id, domain, attr, type] of keys) {
      lines.push(`  <key id="${id}" for="${domain}" attr.name="${attr}" attr.type="${type}"/>`);
    }
    lines.push('  <graph id="fb_osint_graph" edgedefault="' + (graph.directed ? 'directed' : 'undirected') + '">');
    for (const n of graph.nodes) {
      lines.push(`    <node id="${escapeXml(n.id)}">`);
      lines.push(`      <data key="n_label">${escapeXml(n.label)}</data>`);
      lines.push(`      <data key="n_roles">${escapeXml(n.roles.join(','))}</data>`);
      lines.push(`      <data key="n_profile">${escapeXml(n.profileUrl)}</data>`);
      lines.push(`      <data key="n_reactions">${Number(n.reactionCount) || 0}</data>`);
      lines.push(`      <data key="n_comments">${Number(n.commentCount) || 0}</data>`);
      lines.push(`      <data key="n_posts">${Number(n.postCount) || 0}</data>`);
      lines.push(`      <data key="n_score">${Number(n.engagementScore) || 0}</data>`);
      lines.push('    </node>');
    }
    let edgeId = 0;
    for (const e of graph.edges) {
      edgeId += 1;
      lines.push(`    <edge id="e${edgeId}" source="${escapeXml(e.source)}" target="${escapeXml(e.target)}">`);
      lines.push(`      <data key="e_type">${escapeXml(e.type)}</data>`);
      lines.push(`      <data key="e_weight">${Number(e.weight) || 0}</data>`);
      lines.push(`      <data key="e_posts">${escapeXml((e.postIndices || []).join(','))}</data>`);
      lines.push('    </edge>');
    }
    lines.push('  </graph>');
    lines.push('</graphml>');
    return lines.join('\n');
  }

  function buildExportObject(pageInfo) {
    const posts = state.postsOrder.map((key, idx) => {
      const p = state.postsMap.get(key);
      return Object.assign({}, p, { index: idx + 1 });
    });

    const resolvedPageInfo = pageInfo || extractPageInfo();
    if (resolvedPageInfo) {
      if (isInvalidPageNameText(resolvedPageInfo.name)) {
        const dominantAuthor = posts.find((p) => p.author?.name && !isInvalidPageNameText(p.author.name))?.author?.name;
        if (state.graphqlCache.transparency.pageName && !isInvalidPageNameText(state.graphqlCache.transparency.pageName)) {
          resolvedPageInfo.name = state.graphqlCache.transparency.pageName;
        } else if (dominantAuthor) {
          resolvedPageInfo.name = dominantAuthor;
        }
      }
      const canonical = resolveCanonicalPageUrl(resolvedPageInfo);
      if (canonical) resolvedPageInfo.url = canonical;
    }

    const baseExport = {
      exporterVersion: '7.0',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      pageInfo: resolvedPageInfo,
      summary: {
        totalPosts: posts.length,
        totalComments: posts.reduce((acc, p) => acc + countTotalComments(p.comments), 0),
        totalReactors: posts.reduce((acc, p) => acc + (p.reactors?.length || 0), 0),
        totalImages: posts.reduce((acc, p) => acc + (p.media?.images?.length || 0), 0),
        totalVideos: posts.reduce((acc, p) => acc + (p.media?.videos?.length || 0), 0),
      },
      diagnostics: state.diagnostics,
      adminInvestigation: null,
      analysis: null,
      posts,
    };
    enrichExportEvidence(baseExport);
    baseExport.adminInvestigation = analyzeAdminIndicators(baseExport);
    if (CONFIG.analysisMode !== 'off') {
      baseExport.analysis = buildOsintAnalysis(baseExport);
    }
    return baseExport;
  }

  function buildHtmlReport(exportData) {
    const data = exportData || buildExportObject();
    if (!data.analysis && CONFIG.analysisMode !== 'off') {
      data.analysis = buildOsintAnalysis(data);
    }
    const jsonForScript = JSON.stringify(data)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    const pageName = escapeHtmlText(data.pageInfo?.name || 'Facebook Page');
    const pageUrl = escapeHtmlText(data.pageInfo?.url || '');
    const generatedAt = escapeHtmlText(data.exportedAt || new Date().toISOString());
    const summary = data.summary || {};
    const admin = data.adminInvestigation || {};
    const an = data.analysis || {};
    const entityCounts = an.entities?.counts || {};
    const actorSummary = an.actors?.summary || {};

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>OSINT Report - ${pageName}</title>
<style>
:root{color-scheme:dark;--bg:#0c1018;--panel:#141a25;--panel2:#1a2231;--border:#2b3548;--text:#e6ebf5;--muted:#95a3ba;--accent:#60a5fa;--accent2:#34d399;--warn:#f59e0b;--bad:#f87171}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
header{position:sticky;top:0;z-index:20;background:rgba(12,16,24,.96);border-bottom:1px solid var(--border);padding:14px 22px}
header h1{margin:0 0 4px;font-size:20px}header .meta{color:var(--muted);font-size:12px;word-break:break-word}
nav{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}nav a{background:var(--panel2);border:1px solid var(--border);border-radius:999px;padding:4px 10px;font-size:12px;color:var(--text)}
main{max-width:1320px;margin:0 auto;padding:20px}
section{margin:0 0 28px;scroll-margin-top:120px}
section>h2{font-size:18px;margin:0 0 12px;border-left:4px solid var(--accent);padding-left:10px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:12px}
.card{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:12px}
.stat{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:12px;text-align:center}
.stat b{display:block;font-size:22px;color:#fff}.stat span{font-size:11px;color:var(--muted)}
.panel{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:14px;margin-bottom:12px;overflow:hidden}
.panel h3{margin:0 0 10px;font-size:15px}.muted{color:var(--muted)}.small{font-size:12px}
table{width:100%;border-collapse:collapse;font-size:12px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);vertical-align:top;word-break:break-word}
th{color:var(--muted);font-weight:600;background:var(--panel2)}
input,select,button{font:inherit}input[type=search],select{background:var(--panel2);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:7px 10px}
button{background:var(--accent);color:#07111f;border:0;border-radius:8px;padding:7px 12px;font-weight:600;cursor:pointer}
.toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
.post{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:14px;margin-bottom:12px}
.post .head{display:flex;gap:8px;flex-wrap:wrap;align-items:baseline;margin-bottom:8px}
.post .idx{font-weight:700;color:#fff}.post .body{white-space:pre-wrap;margin:8px 0}
.pill{display:inline-block;background:var(--panel2);border:1px solid var(--border);border-radius:999px;padding:2px 8px;font-size:11px;margin:2px 4px 2px 0;color:var(--text)}
.chips{display:flex;flex-wrap:wrap;gap:6px}.chip{background:var(--panel2);border:1px solid var(--border);border-radius:999px;padding:3px 9px;font-size:12px}
.media-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}
.media-card{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:8px;font-size:11px;overflow:hidden}
.media-card img{width:100%;height:130px;object-fit:cover;border-radius:6px;background:#0a0e15;margin-bottom:6px}
.media-card .url{word-break:break-all;color:var(--muted)}
.comment{border-left:2px solid var(--border);margin:6px 0 0 4px;padding:4px 0 4px 10px}
.comment .who{font-weight:600}.comment .txt{white-space:pre-wrap}
details{margin:8px 0}summary{cursor:pointer;color:var(--accent)}
pre{background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:10px;overflow:auto;max-height:520px;font-size:11px;white-space:pre-wrap;word-break:break-word}
.bar-row{display:grid;grid-template-columns:100px 1fr 50px;gap:8px;align-items:center;margin:4px 0;font-size:12px}
.bar-track{background:var(--panel2);border-radius:4px;height:14px;overflow:hidden}.bar-fill{background:var(--accent);height:100%}
canvas{width:100%;max-width:1100px;height:auto;background:var(--panel2);border:1px solid var(--border);border-radius:10px}
.notice{border-left:3px solid var(--warn);padding:8px 10px;background:rgba(245,158,11,.08);border-radius:6px;color:#fcd9a0;font-size:12px;margin:8px 0}
.raw-link{word-break:break-all}
@media print{header{position:static}nav{display:none}body{background:#fff;color:#000}.panel,.post,.media-card{border-color:#ccc}}
</style>
</head>
<body>
<header>
  <h1>${pageName} — OSINT / Investigation Report</h1>
  <div class="meta">Exported: ${generatedAt} &nbsp;|&nbsp; Canonical page: ${pageUrl ? `<a href="${pageUrl}" target="_blank" rel="noopener noreferrer">${pageUrl}</a>` : '—'} &nbsp;|&nbsp; Schema v${escapeHtmlText(data.schemaVersion || 2)}</div>
  <nav>
    <a href="#overview">Overview</a>
    <a href="#posts">Posts (${data.posts?.length || 0})</a>
    <a href="#entities">Entities (${(entityCounts.facebookProfiles || 0) + (entityCounts.externalDomains || 0) + (entityCounts.emails || 0) + (entityCounts.phones || 0)})</a>
    <a href="#actors">Actors &amp; Network (${actorSummary.totalActors || 0})</a>
    <a href="#timeline">Timeline</a>
    <a href="#media">Media</a>
    <a href="#content">Content</a>
    <a href="#admin">Admin Leads</a>
    <a href="#raw">Raw Data</a>
  </nav>
</header>
<main>
<section id="overview">
  <h2>Executive Overview</h2>
  <div id="overviewCards" class="grid"></div>
  <div class="notice">Observed facts and heuristic leads are intentionally separated. Confirm any attribution, coordination, or admin finding independently before acting on it.</div>
  <div id="overviewPanels"></div>
</section>
<section id="posts">
  <h2>Post Explorer</h2>
  <div class="toolbar">
    <input id="postSearch" type="search" placeholder="Search posts, authors, comments, links...">
    <span id="postCountLabel" class="muted small"></span>
  </div>
  <div id="postsList"></div>
  <button id="showMorePosts" type="button" style="display:none">Show more posts</button>
</section>
<section id="entities">
  <h2>Entities &amp; Indicators</h2>
  <div id="entityPanels"></div>
</section>
<section id="actors">
  <h2>Actors, Engagement &amp; Network</h2>
  <div id="actorSummary" class="grid"></div>
  <div class="panel"><h3>Co-Engagement / Reply Network</h3><div class="muted small" id="networkNote"></div><canvas id="networkCanvas" width="1100" height="560"></canvas></div>
  <div id="actorPanels"></div>
</section>
<section id="timeline">
  <h2>Timeline &amp; Behavioral Analysis</h2>
  <div id="timelinePanels"></div>
</section>
<section id="media">
  <h2>Media Intelligence</h2>
  <div id="mediaSummary" class="grid"></div>
  <div id="mediaPanels"></div>
  <div id="mediaGrid" class="media-grid"></div>
</section>
<section id="content">
  <h2>Content &amp; Narrative Analysis</h2>
  <div id="contentPanels"></div>
</section>
<section id="admin">
  <h2>Administrator Investigation Leads</h2>
  <div id="adminPanels"></div>
</section>
<section id="raw">
  <h2>Raw Export</h2>
  <div class="toolbar"><button id="downloadJsonBtn" type="button">Download full JSON</button><button id="downloadGraphBtn" type="button">Download network JSON</button></div>
  <pre id="rawPreview"></pre>
</section>
</main>
<script>
(function () {
  'use strict';
  var DATA = ${jsonForScript};
  var S = DATA.summary || {};
  var A = DATA.analysis || {};
  var E = A.entities || {};
  var ACT = A.actors || {};
  var TIM = A.timeline || {};
  var MED = A.media || {};
  var CON = A.content || {};
  var ADMIN = DATA.adminInvestigation || {};
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function safeUrl(u) {
    if (!u) return '';
    try {
      var x = new URL(String(u), location.href);
      if (x.protocol === 'http:' || x.protocol === 'https:') return x.href;
    } catch (e) {}
    return '';
  }
  function link(u, label) {
    var s = safeUrl(u);
    if (!s) return esc(label || u || '');
    return '<a href="' + esc(s) + '" target="_blank" rel="noopener noreferrer">' + esc(label || s) + '</a>';
  }
  function pivotHtml(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return list.map(function (p) { return link(p.url, p.label); }).join(' &middot; ');
  }
  function setHtml(id, html) { var el = document.getElementById(id); if (el) el.innerHTML = html; }
  function statCard(value, label) {
    return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>';
  }
  function kvTable(headers, rows) {
    if (!rows.length) return '<div class="muted small">No data captured.</div>';
    return '<div style="overflow:auto"><table><thead><tr>' + headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  function barRows(obj, limit) {
    var entries = Object.keys(obj || {}).sort().map(function (k) { return [k, obj[k]]; });
    if (limit && entries.length > limit) entries = entries.slice(-limit);
    if (!entries.length) return '<div class="muted small">No timestamped data.</div>';
    var max = Math.max.apply(null, entries.map(function (e) { return e[1]; })) || 1;
    return entries.map(function (e) {
      return '<div class="bar-row"><span>' + esc(e[0]) + '</span><div class="bar-track"><div class="bar-fill" style="width:' + Math.round((e[1] / max) * 100) + '%"></div></div><span>' + esc(e[1]) + '</span></div>';
    }).join('');
  }
  function renderOverview() {
    var cards = [
      statCard(S.totalPosts || 0, 'Posts'),
      statCard(S.totalComments || 0, 'Comments'),
      statCard(S.totalReactors || 0, 'Reactors captured'),
      statCard(S.totalImages || 0, 'Images'),
      statCard(S.totalVideos || 0, 'Videos'),
      statCard((E.counts && (E.counts.facebookProfiles || 0)) || 0, 'FB profiles'),
      statCard((E.counts && (E.counts.externalDomains || 0)) || 0, 'External domains'),
      statCard((ACT.summary && ACT.summary.totalActors) || 0, 'Actors'),
      statCard((CON.claimCandidates && CON.claimCandidates.length) || 0, 'Claim candidates')
    ];
    setHtml('overviewCards', cards.join(''));
    var html = '';
    var page = DATA.pageInfo || {};
    var tr = page.transparency || {};
    html += '<div class="panel"><h3>Page Identity &amp; Transparency</h3>';
    html += '<div class="small"><b>Name:</b> ' + esc(page.name || '') + ' &nbsp; <b>Page ID:</b> ' + esc(page.pageId || '') + '</div>';
    if (page.url) html += '<div class="small"><b>URL:</b> ' + link(page.url) + '</div>';
    if (page.stats && page.stats.length) html += '<div class="chips" style="margin-top:8px">' + page.stats.map(function (s) { return '<span class="chip">' + esc(s) + '</span>'; }).join('') + '</div>';
    if (tr.creationDate) html += '<div class="small" style="margin-top:8px"><b>Creation date:</b> ' + esc(tr.creationDate) + '</div>';
    if (tr.nameChanges && tr.nameChanges.length) html += '<div class="small"><b>Name changes:</b> ' + tr.nameChanges.map(esc).join(' | ') + '</div>';
    if (tr.adminLocations && tr.adminLocations.length) html += '<div class="small"><b>Manager locations:</b> ' + tr.adminLocations.map(esc).join(' | ') + '</div>';
    if (tr.managedBy && tr.managedBy.length) html += '<div class="small"><b>Managed by:</b> ' + tr.managedBy.map(esc).join(' | ') + '</div>';
    if (tr.adLibraryInfo && tr.adLibraryInfo.length) html += '<div class="small"><b>Ad Library info:</b> ' + tr.adLibraryInfo.map(esc).join(' | ') + '</div>';
    if (A.pageLink && A.pageLink.pivotLinks) html += '<div class="small" style="margin-top:8px"><b>Pivots:</b> ' + pivotHtml(A.pageLink.pivotLinks) + '</div>';
    html += '</div>';
    var clues = ADMIN.contactAndInfrastructureClues || {};
    html += '<div class="panel"><h3>Contact &amp; Infrastructure Clues</h3>';
    html += '<div class="small"><b>Emails:</b> ' + ((clues.emails || []).map(esc).join(', ') || '—') + '</div>';
    html += '<div class="small"><b>Phones:</b> ' + ((clues.phones || []).map(esc).join(', ') || '—') + '</div>';
    html += '<div class="small"><b>External domains:</b> ' + ((clues.externalDomains || []).map(esc).join(', ') || '—') + '</div>';
    html += '</div>';
    var sd = A.snapshotDiff;
    if (sd && sd.available) {
      var ds = sd.summary || {};
      html += '<div class="panel"><h3>Snapshot Comparison</h3><div class="muted small">Previous snapshot: ' + esc(sd.previousSavedAt || '') + '</div>';
      html += '<div class="grid" style="margin-top:8px">' + [
        statCard(ds.postsAdded || 0, 'New posts'), statCard(ds.postsRemoved || 0, 'Removed posts'),
        statCard(ds.commentsAdded || 0, 'New comments'), statCard(ds.reactorsAdded || 0, 'New reactors')
      ].join('') + '</div></div>';
    } else if (sd) {
      html += '<div class="panel"><h3>Snapshot Comparison</h3><div class="muted small">' + esc(sd.reason || 'No previous snapshot available.') + '</div></div>';
    }
    html += '<div class="panel"><h3>Methodology</h3><div class="small muted">' + esc(A.methodologyNote || '') + '</div></div>';
    setHtml('overviewPanels', html);
  }
  function renderComments(comments) {
    if (!Array.isArray(comments) || !comments.length) return '<div class="muted small">No comments captured.</div>';
    return comments.map(function (c) {
      var h = '<div class="comment"><span class="who">' + esc(c.authorName || 'Unknown') + '</span>';
      if (c.authorUrl) h += ' ' + link(c.authorUrl, '[profile]');
      if (c.timestamp) h += ' <span class="muted small">' + esc(c.timestamp) + '</span>';
      if (c.reactionsCountText) h += ' <span class="pill">' + esc(c.reactionsCountText) + ' reactions</span>';
      if (c.evidenceId) h += ' <span class="muted small">' + esc(c.evidenceId) + '</span>';
      h += '<div class="txt">' + esc(c.text || '') + '</div>';
      if (c.mediaUrls && c.mediaUrls.length) h += '<div class="small">' + c.mediaUrls.map(function (u) { return link(u, 'comment media'); }).join(' | ') + '</div>';
      if (c.replies && c.replies.length) h += renderComments(c.replies);
      h += '</div>';
      return h;
    }).join('');
  }
  function postCard(p) {
    var h = '<article class="post" data-post-index="' + esc(p.index) + '">';
    h += '<div class="head"><span class="idx">Post #' + esc(p.index) + '</span>';
    if (p.author && p.author.name) h += '<span>' + (p.author.url ? link(p.author.url, p.author.name) : esc(p.author.name)) + '</span>';
    if (p.timestamp) h += '<span class="muted small">' + esc(p.timestamp) + '</span>';
    if (p.timestampIso) h += '<span class="muted small">' + esc(p.timestampIso) + '</span>';
    if (p.permalink) h += link(p.permalink, 'permalink');
    h += '<span class="pill">' + esc(p.evidenceId || p.postId || '') + '</span></div>';
    h += '<div class="body">' + esc(p.text || '') + '</div>';
    if (p.sharedPost && (p.sharedPost.text || p.sharedPost.url)) {
      h += '<div class="panel"><b class="small">Shared post' + (p.sharedPost.author ? ' — ' + esc(p.sharedPost.author) : '') + '</b><div class="small">' + esc(p.sharedPost.text || '') + '</div>' + (p.sharedPost.url ? '<div class="small">' + link(p.sharedPost.url) + '</div>' : '') + '</div>';
    }
    var imgs = (p.media && p.media.images) || [];
    var vids = (p.media && p.media.videos) || [];
    if (imgs.length || vids.length) {
      h += '<div class="small" style="margin:6px 0">';
      imgs.forEach(function (img) { var s = safeUrl(img.url); if (s) h += '<a href="' + esc(s) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(s) + '" loading="lazy" style="max-width:140px;max-height:100px;border-radius:6px;margin:3px"></a>'; });
      vids.forEach(function (v) { if (v.url) h += '<div>' + link(v.url, 'Video') + (v.poster ? ' ' + link(v.poster, 'poster') : '') + '</div>'; });
      h += '</div>';
    }
    if (p.links && p.links.length) h += '<div class="small" style="margin:6px 0"><b>Links:</b> ' + p.links.map(function (l) { return link(l.url, l.text || l.url); }).join(' | ') + '</div>';
    var rs = p.reactionsSummary || {};
    h += '<div style="margin:8px 0">';
    if (rs.label || rs.totalText) h += '<span class="pill">' + esc(rs.label || rs.totalText) + '</span>';
    if (rs.breakdown) Object.keys(rs.breakdown).forEach(function (k) { h += '<span class="pill">' + esc(k) + ': ' + esc(rs.breakdown[k]) + '</span>'; });
    h += '</div>';
    if (p.reactors && p.reactors.length) {
      h += '<details><summary>Reactors captured (' + p.reactors.length + ')</summary><div class="small">';
      h += p.reactors.map(function (r) { return (r.profileUrl ? link(r.profileUrl, r.name || 'Unknown') : esc(r.name || 'Unknown')) + (r.reactionType ? ' [' + esc(r.reactionType) + ']' : ''); }).join(' &middot; ');
      h += '</div></details>';
    }
    h += '<details><summary>Comments (' + (p.comments ? p.comments.length : 0) + ' top-level)</summary>' + renderComments(p.comments) + '</details>';
    h += '</article>';
    return h;
  }
  var allPosts = Array.isArray(DATA.posts) ? DATA.posts : [];
  var shownPosts = 25;
  function filteredPosts() {
    var q = (document.getElementById('postSearch').value || '').trim().toLowerCase();
    if (!q) return allPosts;
    return allPosts.filter(function (p) {
      if (!p) return false;
      var hay = [p.index, p.text, p.permalink, p.author && p.author.name, p.author && p.author.url, JSON.stringify(p.comments || []), JSON.stringify(p.links || [])].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }
  function renderPosts(resetLimit) {
    if (resetLimit) shownPosts = 25;
    var list = filteredPosts();
    var visible = list.slice(0, shownPosts);
    setHtml('postsList', visible.map(postCard).join('') || '<div class="muted">No matching posts.</div>');
    document.getElementById('postCountLabel').textContent = 'Showing ' + visible.length + ' of ' + list.length + ' posts';
    var btn = document.getElementById('showMorePosts');
    btn.style.display = list.length > visible.length ? 'inline-block' : 'none';
  }
  function entityPanel(title, items, renderRow) {
    var rows = (items || []).map(function (it) { return '<tr>' + renderRow(it) + '</tr>'; });
    return '<div class="panel"><h3>' + esc(title) + ' (' + (items ? items.length : 0) + ')</h3>' + kvTable(['Entity', 'Count', 'Post #', 'Context', 'Pivots'], rows) + '</div>';
  }
  function renderEntities() {
    var html = '';
    html += entityPanel('Facebook Profiles', E.facebookProfiles, function (x) {
      return '<td>' + link(x.url, x.displayName || x.url) + '<div class="muted small">' + esc(x.profileId || '') + '</div></td><td>' + esc(x.count) + '</td><td>' + esc((x.postIndices || []).slice(0, 20).join(', ')) + '</td><td>' + esc((x.contexts || []).join(', ')) + '</td><td>' + pivotHtml(x.pivotLinks) + '</td>';
    });
    html += entityPanel('External Domains', E.externalDomains, function (x) {
      return '<td>' + link((x.sampleUrls || [])[0] || ('https://' + x.domain), x.domain) + '</td><td>' + esc(x.count) + '</td><td>' + esc((x.postIndices || []).slice(0, 20).join(', ')) + '</td><td>' + esc((x.contexts || []).join(', ')) + '</td><td>' + pivotHtml(x.pivotLinks) + '</td>';
    });
    html += entityPanel('Emails', E.emails, function (x) {
      return '<td>' + esc(x.email || '') + '</td><td>' + esc(x.count) + '</td><td>' + esc((x.postIndices || []).join(', ')) + '</td><td>' + esc((x.contexts || []).join(', ')) + '</td><td>' + pivotHtml(x.pivotLinks) + '</td>';
    });
    html += entityPanel('Phones', E.phones, function (x) {
      return '<td>' + esc(x.number || '') + '</td><td>' + esc(x.count) + '</td><td>' + esc((x.postIndices || []).join(', ')) + '</td><td>' + esc((x.contexts || []).join(', ')) + '</td><td>' + pivotHtml(x.pivotLinks) + '</td>';
    });
    html += entityPanel('Social Handles / Mentions', E.handles, function (x) {
      return '<td>' + esc(x.display || '') + ' <span class="muted small">' + esc(x.platform || '') + '</span></td><td>' + esc(x.count) + '</td><td>' + esc((x.postIndices || []).join(', ')) + '</td><td>' + esc((x.contexts || []).join(', ')) + '</td><td>' + pivotHtml(x.pivotLinks) + '</td>';
    });
    html += entityPanel('Hashtags', E.hashtags, function (x) {
      return '<td>' + esc(x.display || '') + '</td><td>' + esc(x.count) + '</td><td>' + esc((x.postIndices || []).slice(0, 20).join(', ')) + '</td><td>' + esc((x.contexts || []).join(', ')) + '</td><td>' + pivotHtml(x.pivotLinks) + '</td>';
    });
    setHtml('entityPanels', html);
  }
  function actorTable(title, actors) {
    var rows = (actors || []).map(function (a) {
      return '<tr><td>' + (a.profileUrl ? link(a.profileUrl, a.name) : esc(a.name)) + '</td><td>' + esc(a.reactionCount || 0) + '</td><td>' + esc(a.commentCount || 0) + '</td><td>' + esc(a.postCount || 0) + '</td><td>' + esc(a.engagementScore || 0) + '</td><td>' + esc((a.postIndices || []).slice(0, 20).join(', ')) + '</td></tr>';
    });
    return '<div class="panel"><h3>' + esc(title) + '</h3>' + kvTable(['Actor', 'Reactions', 'Comments', 'Posts', 'Score', 'Post #'], rows) + '</div>';
  }
  function renderActors() {
    var s = ACT.summary || {};
    setHtml('actorSummary', [
      statCard(s.totalActors || 0, 'Total actors'), statCard(s.reactors || 0, 'Reactors'),
      statCard(s.commenters || 0, 'Commenters'), statCard(s.multiPostActors || 0, 'Multi-post actors'),
      statCard(s.networkNodes || 0, 'Network nodes'), statCard(s.networkEdges || 0, 'Network edges')
    ].join(''));
    var net = ACT.network || { nodes: [], edges: [] };
    setHtml('networkNote', (net.note || '') + ' Focus/reaction/comment lists show capture order, not guaranteed chronology.');
    var html = '';
    html += actorTable('Top Reactors (repeat)', ACT.topReactors);
    html += actorTable('Top Commenters (repeat)', ACT.topCommenters);
    if (ACT.coEngagementClusters && ACT.coEngagementClusters.length) {
      html += '<div class="panel"><h3>Co-Engagement Clusters</h3>' + ACT.coEngagementClusters.map(function (c) {
        return '<div class="small" style="margin:5px 0"><span class="pill">Cluster ' + esc(c.id) + ' · ' + esc(c.size) + ' actors</span> ' + esc((c.names || []).join(', ')) + '</div>';
      }).join('') + '</div>';
    }
    html += actorTable('Actor Directory (top by engagement score)', (ACT.actors || []).slice(0, 250));
    setHtml('actorPanels', html);
    drawNetwork();
  }
  function drawNetwork() {
    var canvas = document.getElementById('networkCanvas');
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var net = (ACT.network || { nodes: [], edges: [] });
    var nodes = (net.nodes || []).slice(0, 90);
    var ids = {};
    nodes.forEach(function (n, i) { ids[n.id] = i; });
    var edges = (net.edges || []).filter(function (e) { return ids[e.source] !== undefined && ids[e.target] !== undefined; });
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#1a2231'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    var cx = canvas.width / 2, cy = canvas.height / 2, radius = Math.min(cx, cy) - 55;
    var pos = {};
    nodes.forEach(function (n, i) {
      var angle = (i / Math.max(1, nodes.length)) * Math.PI * 2 - Math.PI / 2;
      pos[n.id] = { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
    });
    var maxWeight = 1;
    edges.forEach(function (e) { if ((e.weight || 1) > maxWeight) maxWeight = e.weight || 1; });
    edges.forEach(function (e) {
      var a = pos[e.source], b = pos[e.target]; if (!a || !b) return;
      ctx.strokeStyle = e.type === 'replied_to' ? 'rgba(52,211,153,.38)' : 'rgba(96,165,250,.28)';
      ctx.lineWidth = 1 + ((e.weight || 1) / maxWeight) * 2;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    });
    nodes.forEach(function (n) {
      var p = pos[n.id]; if (!p) return;
      var r = 5 + Math.min(12, Math.sqrt(n.engagementScore || 1));
      var isCommenter = (n.commentCount || 0) > (n.reactionCount || 0);
      ctx.fillStyle = isCommenter ? '#34d399' : '#60a5fa';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      if (nodes.length <= 70) {
        ctx.fillStyle = '#dbe5f5'; ctx.font = '11px system-ui,sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(String(n.label || '').slice(0, 20), p.x, p.y + r + 12);
      }
    });
    if (!nodes.length) {
      ctx.fillStyle = '#95a3ba'; ctx.font = '16px system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('No network nodes captured.', cx, cy);
    }
  }
  function renderTimeline() {
    var html = '';
    if (TIM.range) {
      var r = TIM.range;
      html += '<div class="grid">' + [
        statCard(TIM.totalTimestampedPosts || 0, 'Timestamped posts'),
        statCard(r.spanDays || 0, 'Span days'),
        statCard(r.activeDays || 0, 'Active days'),
        statCard(r.averagePostsPerActiveDay || 0, 'Posts / active day')
      ].join('') + '</div>';
    }
    html += '<div class="panel"><h3>Posts by Month (UTC)</h3>' + barRows(TIM.frequencyByMonth, 36) + '</div>';
    html += '<div class="panel"><h3>Posts by Year (UTC)</h3>' + barRows(TIM.frequencyByYear) + '</div>';
    html += '<div class="panel"><h3>Posts by Day of Week (UTC)</h3>' + barRows(TIM.weekdayDistributionUtc) + '</div>';
    html += '<div class="panel"><h3>Publishing Bursts (≥3 posts within 1 hour)</h3>' + kvTable(['Window start', 'Window end', 'Posts', 'Post #'], (TIM.publishingBursts || []).map(function (b) {
      return '<tr><td>' + esc(b.start) + '</td><td>' + esc(b.end) + '</td><td>' + esc(b.postCount) + '</td><td>' + esc((b.postIndices || []).join(', ')) + '</td></tr>';
    })) + '</div>';
    html += '<div class="panel"><h3>Largest Gaps</h3>' + kvTable(['From', 'To', 'Gap days', 'Post #'], (TIM.largestGaps || []).map(function (g) {
      return '<tr><td>' + esc(g.fromPostIndex) + '</td><td>' + esc(g.toPostIndex) + '</td><td>' + esc(g.gapDays) + '</td><td>' + esc(g.gapHours + ' h') + '</td></tr>';
    })) + '</div>';
    var ph = TIM.pageHistory || {};
    html += '<div class="panel"><h3>Page Transparency Timeline Signals</h3>';
    html += '<div class="small"><b>Creation:</b> ' + esc(ph.creationDate || '—') + '</div>';
    html += '<div class="small"><b>Name changes:</b> ' + ((ph.nameChanges || []).map(esc).join(' | ') || '—') + '</div>';
    html += '<div class="small"><b>Manager locations:</b> ' + ((ph.adminLocations || []).map(esc).join(' | ') || '—') + '</div>';
    html += '</div>';
    setHtml('timelinePanels', html);
  }
  function renderMedia() {
    var assets = Array.isArray(MED.assets) ? MED.assets : [];
    setHtml('mediaSummary', [
      statCard(MED.totalOccurrences || 0, 'Occurrences'),
      statCard(MED.uniqueAssets || 0, 'Unique assets'),
      statCard(MED.reusedAssetCount || 0, 'Reused assets'),
      statCard((MED.byKind && MED.byKind.image) || 0, 'Images')
    ].join(''));
    var html = '';
    if (MED.reusedAssets && MED.reusedAssets.length) {
      html += '<div class="panel"><h3>Reused Media Candidates</h3>' + kvTable(['Asset', 'Occurrences', 'Posts', 'Kinds'], MED.reusedAssets.slice(0, 80).map(function (a) {
        return '<tr><td>' + link(a.url, a.mediaId || a.id) + '</td><td>' + esc(a.occurrenceCount) + '</td><td>' + esc((a.postIndices || []).join(', ')) + '</td><td>' + esc((a.kinds || []).join(', ')) + '</td></tr>';
      })) + '</div>';
    }
    setHtml('mediaPanels', html);
    var grid = assets.slice(0, 240).map(function (a) {
      var u = safeUrl(a.url);
      var isVisual = (a.kinds || []).some(function (k) { return k === 'image' || k === 'video_poster' || k === 'comment_image'; });
      var h = '<div class="media-card">';
      if (u && isVisual) h += '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(u) + '" loading="lazy" alt=""></a>';
      h += '<div><b>' + esc((a.kinds || []).join(', ')) + '</b>' + (a.mediaId ? ' · ID ' + esc(a.mediaId) : '') + '</div>';
      h += '<div class="url">' + link(a.url, a.id) + '</div>';
      h += '<div>Posts: ' + esc((a.postIndices || []).slice(0, 20).join(', ')) + ' · Count: ' + esc(a.occurrenceCount) + '</div>';
      if (a.sha256) h += '<div class="url">SHA-256: ' + esc(a.sha256) + '</div>';
      if (a.pivotLinks) h += '<div>' + pivotHtml(a.pivotLinks) + '</div>';
      h += '</div>';
      return h;
    }).join('');
    setHtml('mediaGrid', grid || '<div class="muted">No media captured.</div>');
  }
  function renderContent() {
    var html = '';
    var sl = CON.sentimentHeuristic || {};
    html += '<div class="grid">' + [
      statCard(CON.totalWordsAnalyzed || 0, 'Words analyzed'),
      statCard(sl.positiveHits || 0, 'Positive hits'),
      statCard(sl.negativeHits || 0, 'Negative hits'),
      statCard(sl.polarity || 0, 'Heuristic polarity')
    ].join('') + '</div>';
    html += '<div class="panel"><h3>Language Hints</h3>' + kvTable(['Language', 'Posts', 'Words'], (CON.languageHints || []).map(function (l) {
      return '<tr><td>' + esc(l.label) + ' (' + esc(l.code) + ')</td><td>' + esc(l.posts) + '</td><td>' + esc(l.words) + '</td></tr>';
    })) + '</div>';
    html += '<div class="panel"><h3>Top Keywords</h3><div class="chips">' + (CON.topKeywords || []).map(function (k) {
      return '<span class="chip">' + esc(k.term) + ' · ' + esc(k.postCount) + ' posts / ' + esc(k.count) + ' uses</span>';
    }).join('') + '</div></div>';
    html += '<div class="panel"><h3>Repeated Post Text Groups</h3>' + kvTable(['Posts', 'Post #', 'Excerpt'], (CON.repeatedPostGroups || []).map(function (g) {
      return '<tr><td>' + esc(g.postCount) + '</td><td>' + esc((g.postIndices || []).join(', ')) + '</td><td>' + esc(g.excerpt) + '</td></tr>';
    })) + '</div>';
    html += '<div class="panel"><h3>Shared-Feature Narrative Clusters (exploratory)</h3>' + kvTable(['Feature type', 'Feature', 'Posts', 'Post #'], (CON.narrativeClusters || []).map(function (c) {
      return '<tr><td>' + esc(c.featureType) + '</td><td>' + esc(c.feature) + '</td><td>' + esc(c.postCount) + '</td><td>' + esc((c.postIndices || []).slice(0, 30).join(', ')) + '</td></tr>';
    })) + '</div>';
    html += '<div class="panel"><h3>Claim / Announcement Candidates</h3>' + kvTable(['Post #', 'Timestamp', 'Cue', 'Sentence'], (CON.claimCandidates || []).slice(0, 80).map(function (c) {
      return '<tr><td>' + esc(c.postIndex) + '</td><td>' + esc(c.timestamp) + '</td><td>' + esc(c.cueMatched ? 'cue+context' : 'number/date') + '</td><td>' + esc(c.sentence) + '</td></tr>';
    })) + '</div>';
    html += '<div class="panel"><h3>Heuristic Sentiment by Month</h3>' + kvTable(['Month', 'Posts', 'Positive hits', 'Negative hits', 'Polarity'], (sl.byMonth || []).map(function (m) {
      return '<tr><td>' + esc(m.month) + '</td><td>' + esc(m.posts) + '</td><td>' + esc(m.positiveHits) + '</td><td>' + esc(m.negativeHits) + '</td><td>' + esc(m.polarity) + '</td></tr>';
    })) + '</div>';
    setHtml('contentPanels', html);
  }
  function renderAdmin() {
    var html = '';
    html += '<div class="panel"><h3>Methodology</h3><div class="small muted">' + esc(ADMIN.methodologyNote || '') + '</div></div>';
    var clues = ADMIN.contactAndInfrastructureClues || {};
    html += '<div class="panel"><h3>Contact &amp; Infrastructure</h3>' + kvTable(['Type', 'Values'], [
      '<tr><td>Emails</td><td>' + esc((clues.emails || []).join(', ') || '—') + '</td></tr>',
      '<tr><td>Phones</td><td>' + esc((clues.phones || []).join(', ') || '—') + '</td></tr>',
      '<tr><td>External domains</td><td>' + esc((clues.externalDomains || []).join(', ') || '—') + '</td></tr>'
    ]) + '</div>';
    html += '<div class="panel"><h3>Direct Admin/Owner Claims</h3>' + kvTable(['Type', 'Post #', 'Author', 'Excerpt'], (ADMIN.directAdminClaims || []).map(function (c, i) {
      return '<tr><td>' + esc(c.sourceType || i) + '</td><td>' + esc(c.postIndex || '') + '</td><td>' + esc(c.authorName || c.extractedAttribution || '') + '</td><td>' + esc(c.excerpt || '') + '</td></tr>';
    })) + '</div>';
    html += '<div class="panel"><h3>Third-Party Admin Mentions (unverified)</h3>' + kvTable(['Post #', 'Commenter', 'Quote'], (ADMIN.thirdPartyAdminMentions || []).map(function (c) {
      return '<tr><td>' + esc(c.postIndex || '') + '</td><td>' + esc(c.commenterName || '') + '</td><td>' + esc(c.quote || '') + '</td></tr>';
    })) + '</div>';
    var sig = ADMIN.editorialAndOperationalSignals || {};
    html += '<div class="panel"><h3>Operational Signals</h3>';
    html += '<div class="small"><b>Official/announcement-like posts:</b> ' + esc(sig.officialAnnouncementsCount || 0) + ' &nbsp; <b>AI-labeled posts:</b> ' + esc(sig.aiLabeledPostsCount || 0) + '</div>';
    html += kvTable(['Burst window start', 'End', 'Posts', 'Post #'], (sig.synchronizedPublishingBursts || []).map(function (b) {
      return '<tr><td>' + esc(b.windowStart) + '</td><td>' + esc(b.windowEnd) + '</td><td>' + esc(b.count) + '</td><td>' + esc(b.rangeLabel) + '</td></tr>';
    }));
    html += '</div>';
    html += '<div class="panel"><h3>Suggestions / Verification Checklist</h3><ul>' + (ADMIN.suggestions || []).map(function (s) { return '<li class="small" style="margin:5px 0">' + esc(s) + '</li>'; }).join('') + '</ul></div>';
    html += '<div class="panel"><h3>Behavioral Engagement Leaders (NOT proof of administration)</h3><div class="small muted">' + esc(ADMIN.behavioralEngagementLeaders?.note || '') + '</div>' + kvTable(['Role', 'Name', 'Count', 'Profile'], [
      ...((ADMIN.behavioralEngagementLeaders && ADMIN.behavioralEngagementLeaders.repeatReactors) || []).map(function (r) { return '<tr><td>Repeat reactor</td><td>' + esc(r.name) + '</td><td>' + esc(r.count) + '</td><td>' + link(r.profileUrl) + '</td></tr>'; }),
      ...((ADMIN.behavioralEngagementLeaders && ADMIN.behavioralEngagementLeaders.repeatCommenters) || []).map(function (r) { return '<tr><td>Repeat commenter</td><td>' + esc(r.name) + '</td><td>' + esc(r.count) + '</td><td>' + link(r.url) + '</td></tr>'; })
    ]) + '</div>';
    setHtml('adminPanels', html);
  }
  function initRaw() {
    var preview = document.getElementById('rawPreview');
    var raw = JSON.stringify(DATA, null, 2);
    preview.textContent = raw.length > 40000 ? raw.slice(0, 40000) + '\\n\\n... truncated preview; use Download JSON for full data ...' : raw;
    function download(name, content, mime) {
      var blob = new Blob([content], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 3000);
    }
    document.getElementById('downloadJsonBtn').addEventListener('click', function () {
      download('osint_export.json', raw, 'application/json;charset=utf-8');
    });
    document.getElementById('downloadGraphBtn').addEventListener('click', function () {
      var net = ACT.network || { nodes: [], edges: [] };
      download('osint_network.json', JSON.stringify({ page: DATA.pageInfo || {}, generatedAt: new Date().toISOString(), nodes: net.nodes || [], edges: net.edges || [] }, null, 2), 'application/json;charset=utf-8');
    });
  }
  renderOverview();
  renderPosts(true);
  renderEntities();
  renderActors();
  renderTimeline();
  renderMedia();
  renderContent();
  renderAdmin();
  initRaw();
  document.getElementById('postSearch').addEventListener('input', function () { renderPosts(true); });
  document.getElementById('showMorePosts').addEventListener('click', function () { shownPosts += 25; renderPosts(false); });
  window.addEventListener('resize', function () { drawNetwork(); });
})();
</script>
</body>
</html>`;
  }

  function makeSafeFilename(baseName, ext) {
    const slug = (baseName || 'facebook_page')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'facebook_page';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    return `fb_export_${slug}_${stamp}.${ext}`;
  }

  function triggerFileDownload(content, mimeType, filename) {
    try {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 5000);
      return true;
    } catch (err) {
      console.error('[FB Exporter] File download failed:', err);
      return false;
    }
  }

  function downloadJSON(exportOverride) {
    const data = exportOverride || buildExportObject();
    const json = JSON.stringify(data, null, 2);
    const filename = makeSafeFilename(data.pageInfo?.name, 'json');
    triggerFileDownload(json, 'application/json;charset=utf-8', filename);
    return data;
  }

  function downloadCSV(exportOverride) {
    const data = exportOverride || buildExportObject();
    const csv = buildCsvFromExport(data);
    const filename = makeSafeFilename(data.pageInfo?.name, 'csv');
    triggerFileDownload(csv, 'text/csv;charset=utf-8', filename);
    return data;
  }

  function downloadHTMLReport(exportOverride) {
    const data = exportOverride || buildExportObject();
    const html = buildHtmlReport(data);
    const filename = makeSafeFilename(data.pageInfo?.name, 'html');
    triggerFileDownload(html, 'text/html;charset=utf-8', filename);
    return data;
  }

  function downloadGraphML(exportOverride) {
    const data = exportOverride || buildExportObject();
    const xml = buildGraphML(data);
    const filename = makeSafeFilename(`${data.pageInfo?.name || 'facebook_page'}_network`, 'graphml');
    triggerFileDownload(xml, 'application/graphml+xml;charset=utf-8', filename);
    return data;
  }

  // ===========================================================================
  // FLOATING CONTROL HUD (STRICTLY TRUSTED-TYPES SAFE — NO innerHTML)
  // ===========================================================================
  function createEl(tag, styles, text, attrs) {
    const node = document.createElement(tag);
    if (styles) Object.assign(node.style, styles);
    if (text != null) node.textContent = text;
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, v);
      }
    }
    return node;
  }

  function setStatus(msg) {
    state.statusText = msg;
    if (state.hud && state.hud.statusEl) {
      state.hud.statusEl.textContent = msg;
    }
  }

  function refreshHudStats() {
    if (!state.hud) return;
    state.hud.postsVal.textContent = String(state.stats.posts);
    state.hud.commentsVal.textContent = String(state.stats.comments);
    state.hud.reactorsVal.textContent = String(state.stats.reactors);
    state.hud.mediaVal.textContent = String(state.stats.media);
    state.hud.dateVal.textContent = state.latestTimestampSeen || '—';
    if (state.startedAt) {
      state.hud.elapsedVal.textContent = formatDuration(Date.now() - state.startedAt);
    }
    if (state.hud.pauseBtn) {
      state.hud.pauseBtn.textContent = state.paused ? 'Resume' : 'Pause';
    }
  }

  function mountHud() {
    if (TEST_MODE || typeof document === 'undefined' || !document.body) return null;

    const existing = document.getElementById('fb-page-exporter-hud');
    if (existing) existing.remove();

    const container = createEl(
      'div',
      {
        position: 'fixed',
        top: '16px',
        right: '16px',
        width: '350px',
        zIndex: '2147483647',
        backgroundColor: '#12141a',
        color: '#f3f4f6',
        border: '1px solid #2d3343',
        borderRadius: '12px',
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        fontSize: '13px',
        lineHeight: '1.4',
        overflow: 'hidden',
      },
      null,
      { id: 'fb-page-exporter-hud' }
    );

    const header = createEl('div', {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '10px 14px',
      backgroundColor: '#1a1e28',
      borderBottom: '1px solid #2d3343',
      fontWeight: '600',
    });
    const title = createEl('span', { color: '#60a5fa' }, 'FB Page Exporter v7.1 OSINT');
    const minBtn = createEl(
      'button',
      {
        background: 'transparent',
        color: '#9ca3af',
        border: '1px solid #374151',
        borderRadius: '6px',
        padding: '2px 8px',
        cursor: 'pointer',
        fontSize: '12px',
      },
      'Minimize'
    );
    header.appendChild(title);
    header.appendChild(minBtn);

    const body = createEl('div', { padding: '12px 14px' });

    const statusEl = createEl(
      'div',
      {
        backgroundColor: '#1b202c',
        border: '1px solid #2a3142',
        borderRadius: '8px',
        padding: '8px 10px',
        marginBottom: '10px',
        fontSize: '12px',
        color: '#d1d5db',
        minHeight: '34px',
        wordBreak: 'break-word',
      },
      state.statusText
    );
    body.appendChild(statusEl);

    const grid = createEl('div', {
      display: 'grid',
      gridTemplateColumns: 'repeat(3, 1fr)',
      gap: '6px',
      marginBottom: '10px',
    });

    function makeStatCell(labelText) {
      const box = createEl('div', {
        backgroundColor: '#181c26',
        borderRadius: '8px',
        padding: '6px 8px',
        textAlign: 'center',
      });
      const val = createEl('div', { fontSize: '14px', fontWeight: '700', color: '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, '0');
      const lbl = createEl('div', { fontSize: '11px', color: '#9ca3af' }, labelText);
      box.appendChild(val);
      box.appendChild(lbl);
      grid.appendChild(box);
      return val;
    }

    const postsVal = makeStatCell('Posts');
    const commentsVal = makeStatCell('Comments');
    const reactorsVal = makeStatCell('Reactors');
    const mediaVal = makeStatCell('Media');
    const dateVal = makeStatCell('Post Date');
    dateVal.textContent = '—';
    const elapsedVal = makeStatCell('Elapsed');
    elapsedVal.textContent = '00:00';
    body.appendChild(grid);

    const togglesWrap = createEl('div', {
      display: 'grid',
      gridTemplateColumns: '1fr 1fr',
      gap: '6px',
      marginBottom: '10px',
      fontSize: '12px',
    });

    function makeToggle(labelText, initialChecked, onChange) {
      const lbl = createEl('label', {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        cursor: 'pointer',
        color: '#d1d5db',
      });
      const cb = createEl('input', { cursor: 'pointer' }, null, { type: 'checkbox' });
      cb.checked = initialChecked;
      cb.addEventListener('change', () => onChange(cb.checked));
      lbl.appendChild(cb);
      lbl.appendChild(createEl('span', null, labelText));
      togglesWrap.appendChild(lbl);
    }

    makeToggle('Comments', CONFIG.fetchComments, (v) => { CONFIG.fetchComments = v; });
    makeToggle('Replies', CONFIG.fetchCommentReplies, (v) => { CONFIG.fetchCommentReplies = v; });
    makeToggle('Reactors', CONFIG.fetchReactors, (v) => { CONFIG.fetchReactors = v; });
    makeToggle('Fast Mode', CONFIG.fastMode, (v) => { CONFIG.fastMode = v; });
    makeToggle('Slow Net 2x', CONFIG.slowInternetMode, (v) => { CONFIG.slowInternetMode = v; });
    makeToggle('Media/About Tabs', CONFIG.fetchMediaTabs, (v) => { CONFIG.fetchMediaTabs = v; });
    makeToggle('Year Filters', CONFIG.sweepByYearFilters, (v) => { CONFIG.sweepByYearFilters = v; });
    makeToggle('OSINT Analysis', CONFIG.analysisMode !== 'off', (v) => { CONFIG.analysisMode = v ? 'full' : 'off'; });
    makeToggle('Media SHA-256', CONFIG.fetchMediaHashes, (v) => { CONFIG.fetchMediaHashes = v; });
    body.appendChild(togglesWrap);

    function makeBtn(label, bg, onClick) {
      const b = createEl(
        'button',
        {
          backgroundColor: bg,
          color: '#ffffff',
          border: 'none',
          borderRadius: '8px',
          padding: '7px 10px',
          fontSize: '12px',
          fontWeight: '600',
          cursor: 'pointer',
        },
        label
      );
      b.addEventListener('click', onClick);
      return b;
    }

    const row1 = createEl('div', { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' });
    const pauseBtn = makeBtn('Pause', '#d97706', () => {
      if (!state.running) {
        startExporter();
        return;
      }
      state.paused = !state.paused;
      setStatus(state.paused ? 'Paused by user' : 'Resumed...');
      refreshHudStats();
    });
    const stopBtn = makeBtn('Stop', '#dc2626', () => stopExporter());
    row1.appendChild(pauseBtn);
    row1.appendChild(stopBtn);
    body.appendChild(row1);

    const row2 = createEl('div', { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' });
    const jsonBtn = makeBtn('Download JSON', '#2563eb', () => downloadJSON());
    const csvBtn = makeBtn('Download CSV', '#059669', () => downloadCSV());
    row2.appendChild(jsonBtn);
    row2.appendChild(csvBtn);
    body.appendChild(row2);

    const row3 = createEl('div', { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' });
    const htmlBtn = makeBtn('HTML Report', '#7c3aed', () => downloadHTMLReport());
    const graphBtn = makeBtn('Network GraphML', '#0f766e', () => downloadGraphML());
    row3.appendChild(htmlBtn);
    row3.appendChild(graphBtn);
    body.appendChild(row3);

    const recoverBtn = makeBtn('Recover Previous Backup', '#4b5563', async () => {
      const rec = await loadBackupSnapshot();
      if (!rec || !rec.data) {
        setStatus('No saved backup found for this page.');
        return;
      }
      downloadJSON(rec.data);
      setStatus(`Recovered backup (${rec.data.posts?.length || 0} posts from ${rec.savedAt}).`);
    });
    recoverBtn.style.width = '100%';
    recoverBtn.style.display = 'none';
    body.appendChild(recoverBtn);

    let minimized = false;
    minBtn.addEventListener('click', () => {
      minimized = !minimized;
      body.style.display = minimized ? 'none' : 'block';
      minBtn.textContent = minimized ? 'Expand' : 'Minimize';
    });

    container.appendChild(header);
    container.appendChild(body);
    document.body.appendChild(container);

    loadBackupSnapshot().then((rec) => {
      if (rec && rec.data && (rec.data.posts?.length || 0) > 0) {
        recoverBtn.style.display = 'block';
        recoverBtn.textContent = `Recover Backup (${rec.data.posts.length} posts)`;
      }
    });

    state.hud = {
      container,
      body,
      minBtn,
      statusEl,
      postsVal,
      commentsVal,
      reactorsVal,
      mediaVal,
      dateVal,
      elapsedVal,
      pauseBtn,
      stopBtn,
    };

    return state.hud;
  }

  // ===========================================================================
  // MAIN INCREMENTAL SCROLL & CAPTURE ENGINE
  // ===========================================================================
  async function tryClickFeedLoadMoreButtons(mainRoot) {
    const rootNode = mainRoot || getMainRoot();
    if (!rootNode) return false;
    const btns = Array.from(rootNode.querySelectorAll('[role="button"], button, [role="link"], [tabindex="0"]'));
    for (const b of btns) {
      if (b.closest('[role="dialog"], [role="article"], [aria-posinset]')) continue;
      if (!b.isConnected || !isElementVisible(b)) continue;
      if (!isSafeNavigationlessButton(b)) continue;
      const txt = getCleanVisibleText(b).trim();
      const aria = (b.getAttribute('aria-label') || '').trim();
      if (CONFIG.labels.seeMorePosts.test(txt) || CONFIG.labels.seeMorePosts.test(aria)) {
        await safeClick(b, { allowActionButton: true, usePointerSequence: true });
        return true;
      }
    }
    return false;
  }

  function dispatchFeedScrollSignals(scroller, deltaY) {
    try {
      if (typeof window !== 'undefined' && typeof Event === 'function') {
        window.dispatchEvent(new Event('scroll'));
        if (typeof WheelEvent === 'function') {
          window.dispatchEvent(new WheelEvent('wheel', { deltaY: deltaY || 600, bubbles: true, cancelable: true }));
        } else {
          window.dispatchEvent(new Event('wheel'));
        }
      }
      if (typeof document !== 'undefined' && typeof Event === 'function') {
        document.dispatchEvent(new Event('scroll'));
      }
      const el = scroller && typeof scroller.getElement === 'function' ? scroller.getElement() : null;
      if (el && typeof Event === 'function') {
        try {
          el.dispatchEvent(new Event('scroll', { bubbles: true }));
          if (typeof WheelEvent === 'function') {
            el.dispatchEvent(new WheelEvent('wheel', { deltaY: deltaY || 600, bubbles: true, cancelable: true }));
          }
        } catch (_) { }
      }
    } catch (_) { }
  }

  function nudgeFeedSentinelIntoView(mainRoot) {
    try {
      const visiblePosts = findVisibleFeedPosts(mainRoot);
      const lastPost = visiblePosts[visiblePosts.length - 1];
      if (lastPost && typeof lastPost.scrollIntoView === 'function') {
        lastPost.scrollIntoView({ behavior: 'auto', block: 'end', inline: 'nearest' });
      }
      const feedRoot = mainRoot && mainRoot.querySelector ? mainRoot.querySelector('[role="feed"]') : null;
      const feedSentinel = feedRoot && feedRoot.lastElementChild ? feedRoot.lastElementChild : null;
      if (feedSentinel && typeof feedSentinel.scrollIntoView === 'function') {
        feedSentinel.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
      }
      if (lastPost) {
        const sentinel = lastPost.nextElementSibling || (lastPost.parentElement && lastPost.parentElement.nextElementSibling);
        if (sentinel && sentinel !== feedSentinel && typeof sentinel.scrollIntoView === 'function') {
          sentinel.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
        }
      }
      dispatchFeedScrollSignals(getFeedScrollAdapter(), 600);
    } catch (_) {
      // Ignore
    }
  }

  function getPostElementSignature(postEl) {
    if (!postEl) return '';
    try {
      const perm = postEl.querySelector(
        'a[href*="/posts/"], a[href*="story_fbid="], a[href*="permalink.php"], a[href*="/photo"], a[href*="/videos/"], a[href*="/reel/"]'
      );
      const href = perm ? normalizeFacebookUrl(perm.getAttribute('href') || '') : '';
      if (href) {
        const commentHref = /[?&](?:comment_id|reply_comment_id)=/i.test(href);
        if (!commentHref) return `url:${href}`;
      }
      const heading = Array.from(postEl.querySelectorAll('h2, h3, h4, strong')).find(
        (h) => !isInsideNestedArticle(h, postEl)
      );
      const author = heading ? getCleanVisibleText(heading).trim().slice(0, 80) : '';
      const timeNode = Array.from(postEl.querySelectorAll('abbr, [aria-label], span')).find((n) => {
        if (isInsideNestedArticle(n, postEl)) return false;
        const t = getCleanVisibleText(n).trim();
        return t && t.length <= 40 && TIMESTAMP_REGEX.test(t);
      });
      const timeTxt = timeNode ? getCleanVisibleText(timeNode).trim() : '';
      const msg = Array.from(postEl.querySelectorAll('[data-ad-comet-preview="message"], [data-ad-preview="message"], div[dir="auto"]'))
        .filter((n) => !isInsideNestedArticle(n, postEl))
        .map((n) => getCleanVisibleText(n).trim())
        .filter(Boolean)
        .join(' ')
        .slice(0, 140);
      return `sig:${author}|${timeTxt}|${msg}`;
    } catch (_) {
      return '';
    }
  }

  function isPostElementProcessed(postEl) {
    if (!postEl) return true;
    if (!state.processedElements.has(postEl)) return false;
    const stored = postEl.dataset ? postEl.dataset.fbExporterSig || '' : '';
    if (!stored) return true;
    const current = getPostElementSignature(postEl);
    return !current || current === stored;
  }

  function markPostElementProcessed(postEl) {
    if (!postEl) return;
    state.processedElements.add(postEl);
    if (postEl.dataset) {
      postEl.dataset.fbExporterDone = '1';
      postEl.dataset.fbExporterSig = getPostElementSignature(postEl);
    }
  }

  async function scrollAndWaitForMorePosts(mainRoot) {
    const scroller = getFeedScrollAdapter();
    let lastKnownHeight = scroller.getHeight();
    let lastCacheSize = state.graphqlCache.byUrl.size;
    const perStepSpinnerWait = scaledMs(Math.min(3500, CONFIG.networkIdleTimeoutMs));
    const retrySpinnerWait = scaledMs(Math.min(7000, CONFIG.networkIdleTimeoutMs));
    let pendingCacheAt = 0;
    let pendingCacheVal = false;
    const hasPending = () => {
      const now = Date.now();
      // Avoid re-scanning/validating the entire feed DOM on every poll tick.
      if (now - pendingCacheAt < (TEST_MODE ? 0 : 80)) return pendingCacheVal;
      pendingCacheAt = now;
      pendingCacheVal = findVisibleFeedPosts(mainRoot).some((el) => !isPostElementProcessed(el));
      return pendingCacheVal;
    };

    nudgeFeedSentinelIntoView(mainRoot);

    for (let step = 0; step < 400 && !state.stopped; step++) {
      await waitWhilePaused();
      if (state.stopped) return false;

      if (hasPending()) return true;
      const curHeight = scroller.getHeight();
      const curTop = scroller.getTop();
      const viewport = scroller.getViewport();
      const atBottom = curTop + viewport >= curHeight - 100;
      if (atBottom) break;

      const stepTarget = Math.min(curHeight, curTop + Math.max(500, Math.round(viewport * 0.85)));
      scroller.scrollTo(stepTarget);
      dispatchFeedScrollSignals(scroller, 600);
      await cancellableSleep(scaledMs(CONFIG.scrollStepDelayMs));
      await waitForNetworkSettled(mainRoot, perStepSpinnerWait);

      if (hasPending()) return true;
    }

    const maxEndRetries = Math.max(1, CONFIG.maxEndOfFeedRetries);
    let growthExtensions = 0;
    let noGrowthStreak = 0;

    for (let attempt = 0; attempt < maxEndRetries && !state.stopped; attempt++) {
      await waitWhilePaused();
      if (state.stopped) return false;
      if (hasPending()) return true;

      setStatus(`Waiting for older posts (attempt ${attempt + 1}/${maxEndRetries})...`);

      const bottom = Math.max(scroller.getHeight(), scroller.getTop());
      if (attempt % 2 === 0) {
        // Scroll up, then force down + sentinel to wake lazy loaders that require movement.
        scroller.scrollTo(Math.max(0, scroller.getTop() - 900));
        dispatchFeedScrollSignals(scroller, -600);
        await cancellableSleep(scaledMs(350));
        scroller.scrollTo(Math.max(0, bottom - 700));
        nudgeFeedSentinelIntoView(mainRoot);
        scroller.scrollTo(bottom);
        await cancellableSleep(scaledMs(250));
      } else {
        nudgeFeedSentinelIntoView(mainRoot);
        await cancellableSleep(scaledMs(250));
        scroller.scrollTo(0);
        dispatchFeedScrollSignals(scroller, -600);
        await cancellableSleep(scaledMs(150));
        scroller.scrollTo(scroller.getHeight());
        scroller.scrollTo(Math.max(0, scroller.getHeight() - 50));
        await cancellableSleep(scaledMs(150));
        scroller.scrollTo(scroller.getHeight());
      }
      dispatchFeedScrollSignals(scroller, 600);

      const clickedLoadMore = await tryClickFeedLoadMoreButtons(mainRoot);
      if (clickedLoadMore) {
        await cancellableSleep(scaledMs(900));
        await waitForNetworkSettled(mainRoot, retrySpinnerWait);
        if (hasPending()) return true;
      }

      const grew = await waitForCondition(
        () => {
          if (hasPending()) return 'posts';
          if (scroller.getHeight() > lastKnownHeight + 40) return 'height';
          if (state.graphqlCache.byUrl.size > lastCacheSize) return 'cache';
          return null;
        },
        {
          timeoutMs: TEST_MODE ? scaledMs(400) : CONFIG.fastMode ? 3200 + attempt * 900 : 4500 + attempt * 1000,
          intervalMs: 150,
        }
      );

      if (grew) {
        lastKnownHeight = scroller.getHeight();
        lastCacheSize = state.graphqlCache.byUrl.size;
        noGrowthStreak = 0;
        await waitForNetworkSettled(mainRoot, retrySpinnerWait);
        if (hasPending()) return true;
        nudgeFeedSentinelIntoView(mainRoot);
        if (growthExtensions < 40) {
          growthExtensions++;
          attempt = Math.max(-1, attempt - 1);
        }
        continue;
      }

      noGrowthStreak++;
      // Stop after several clean no-growth attempts (we already tried scroll
      // nudges and "See more posts" clicks). Avoid burning the full 10-retry
      // budget with long waits when the page is genuinely finished.
      if (noGrowthStreak >= 4 && !isSpinnerVisible(mainRoot) && state.activeGraphqlRequests === 0) {
        break;
      }

      await closeAllOpenDialogs();
    }

    pendingCacheAt = 0;
    return hasPending();
  }

  function recordExtractedPost(postData, postEl) {
    if (postEl) {
      markPostElementProcessed(postEl);
    }

    const key = postData.postId;
    if (!state.postsMap.has(key)) {
      state.postsMap.set(key, postData);
      state.postsOrder.push(key);
      const pMid = extractMediaIdFromUrl(postData.permalink);
      const pTxtKey = normalizeStoryTextKey(postData.text || postData.allDisplayedText);
      const gEntry =
        (postData.permalink && findStoryCacheByUrl(postData.permalink)) ||
        (pMid && state.graphqlCache.byMediaId.get(pMid)) ||
        (pTxtKey.length >= 15 && state.graphqlCache.byTextSnippet.get(pTxtKey)) ||
        null;
      if (gEntry) gEntry.capturedInDom = true;
      state.stats.posts = state.postsOrder.length;
      state.stats.comments += countTotalComments(postData.comments);
      state.stats.reactors += postData.reactors?.length || 0;
      state.stats.media += (postData.media?.images?.length || 0) + (postData.media?.videos?.length || 0);
      if (postData.timestamp || postData.timestampIso) {
        state.latestTimestampSeen = postData.timestamp || postData.timestampIso.slice(0, 10);
      }
    }
    refreshHudStats();
  }

  function collectCapturedMediaIdsSet() {
    const ids = new Set();
    for (const p of state.postsMap.values()) {
      const pMid = extractMediaIdFromUrl(p.permalink);
      if (pMid) ids.add(pMid);
      for (const img of p.media?.images || []) {
        const m = extractMediaIdFromUrl(img.photoPageUrl);
        if (m) ids.add(m);
      }
      for (const vid of p.media?.videos || []) {
        const m = extractMediaIdFromUrl(vid.url);
        if (m) ids.add(m);
      }
    }
    return ids;
  }

  function mergeRemainingPageGraphqlStories(pageInfo) {
    if (!pageInfo?.pageId && !pageInfo?.name) return;
    const existingTextSnippets = new Set();
    for (const p of state.postsMap.values()) {
      const t1 = normalizeStoryTextKey(p.text);
      const t2 = normalizeStoryTextKey(p.allDisplayedText);
      if (t1.length >= 12) existingTextSnippets.add(t1);
      if (t2.length >= 12) existingTextSnippets.add(t2);
    }
    const existingMediaIds = collectCapturedMediaIdsSet();

    for (const entry of state.graphqlCache.byUrl.values()) {
      if (entry.capturedInDom) continue;
      const key = `url:${entry.permalink}`;
      if (state.postsMap.has(key)) continue;

      const entryMediaIds = new Set(entry.mediaIds || []);
      const permMediaId = extractMediaIdFromUrl(entry.permalink);
      if (permMediaId) entryMediaIds.add(permMediaId);
      let mediaMatched = false;
      for (const mId of entryMediaIds) {
        if (existingMediaIds.has(mId)) {
          mediaMatched = true;
          break;
        }
      }
      if (mediaMatched) continue;

      const msgSnippet = normalizeStoryTextKey(entry.messageText);
      if (msgSnippet.length >= 12 && existingTextSnippets.has(msgSnippet)) continue;

      const resolvedPageName = isInvalidPageNameText(pageInfo.name) ? '' : pageInfo.name;
      const belongsToPage =
        entry.fromMediaHistory === true ||
        (pageInfo.pageId && (entry.permalink.includes(pageInfo.pageId) || (entry.authorUrl || '').includes(pageInfo.pageId))) ||
        (resolvedPageName && entry.authorName && entry.authorName.toLowerCase() === resolvedPageName.toLowerCase());
      if (!belongsToPage || (!entry.messageText && entry.imageUrls.length === 0 && entry.videoUrls.length === 0)) {
        continue;
      }

      if (msgSnippet.length >= 12) existingTextSnippets.add(msgSnippet);
      for (const mId of entryMediaIds) existingMediaIds.add(mId);

      recordExtractedPost({
        index: state.postsOrder.length + 1,
        postId: key,
        permalink: entry.permalink,
        author: { name: entry.authorName || resolvedPageName || pageInfo.name, url: entry.authorUrl || pageInfo.url },
        timestamp: entry.timestampIso ? entry.timestampIso.slice(0, 10) : '',
        timestampDetail: entry.timestampIso || '',
        utime: entry.creationTime ? String(entry.creationTime) : '',
        timestampIso: entry.timestampIso || '',
        text: entry.messageText || '',
        sharedPost: null,
        allDisplayedText: entry.messageText || '',
        media: {
          images: entry.imageUrls.map((u) => ({ url: u, alt: '', width: null, height: null, photoPageUrl: '' })),
          videos: entry.videoUrls.map((u) => ({ url: u, poster: '' })),
        },
        links: [],
        reactionsSummary: {
          totalText: entry.reactionCount != null ? String(entry.reactionCount) : '',
          label: '',
          breakdown: entry.breakdown || {},
          commentsCountText: entry.commentCount != null ? `${entry.commentCount} comments` : '',
          sharesCountText: entry.shareCount != null ? `${entry.shareCount} shares` : '',
          reactionCountNumeric: entry.reactionCount,
          commentCountNumeric: entry.commentCount,
          shareCountNumeric: entry.shareCount,
        },
        reactors: entry.reactors || [],
        comments: entry.comments || [],
        capturedAt: new Date().toISOString(),
        source: entry.fromMediaHistory ? 'media-history-ssr' : 'graphql-cache',
      });
    }
  }

  async function recoverHistoryFromMediaTabs(pageInfo) {
    if (TEST_MODE || !CONFIG.recoverPostsFromMediaTabs || state.stopped || typeof fetch !== 'function') return;
    const capturedIds = collectCapturedMediaIdsSet();
    const candidates = [];
    const seenUrls = new Set();

    const addCandidate = (rawUrl, fallbackImg, fallbackText) => {
      const url = normalizeFacebookUrl(rawUrl || '');
      if (!url || seenUrls.has(url)) return;
      const mId = extractMediaIdFromUrl(url);
      if (mId && capturedIds.has(mId)) return;
      seenUrls.add(url);
      candidates.push({ url, mId, fallbackImg: fallbackImg || '', fallbackText: fallbackText || '' });
    };

    for (const p of pageInfo.allPagePhotos || []) {
      addCandidate(p.photoPageUrl, p.url, p.alt);
    }
    for (const v of pageInfo.allPageVideos || []) {
      addCandidate(v.url, v.poster, v.title);
    }
    if (candidates.length === 0) return;

    const limit = Math.max(1, CONFIG.maxMediaHistoryRecovery || 40);
    let batch = candidates;
    if (candidates.length > limit) {
      const head = Math.floor(limit / 2);
      const tail = limit - head;
      batch = [...candidates.slice(0, head), ...candidates.slice(-tail)];
    }

    for (let i = 0; i < batch.length && !state.stopped; i++) {
      await waitWhilePaused();
      if (state.stopped) break;
      const item = batch[i];
      setStatus(`Recovering historical media posts (${i + 1}/${batch.length})...`);
      try {
        const resp = await fetch(item.url, { credentials: 'include' });
        if (!resp || !resp.ok) {
          if (resp && (resp.status === 429 || resp.status === 403)) break;
          continue;
        }
        const html = await resp.text();
        const prevSize = state.graphqlCache.byUrl.size;
        const prevKeys = prevSize > 0 ? new Set(state.graphqlCache.byUrl.keys()) : null;
        ingestSsrAndGraphqlText(html);

        let entry =
          state.graphqlCache.byUrl.get(item.url) ||
          (item.mId && state.graphqlCache.byMediaId.get(item.mId)) ||
          null;
        let addedEntries = 0;
        for (const [uKey, cachedEntry] of state.graphqlCache.byUrl.entries()) {
          if (!prevKeys || !prevKeys.has(uKey)) {
            cachedEntry.fromMediaHistory = true;
            addedEntries++;
          }
        }
        if (!entry && addedEntries === 0 && (item.fallbackImg || item.fallbackText)) {
          entry = ensureStoryCacheEntry('', item.url);
          if (item.fallbackImg && !entry.imageUrls.includes(item.fallbackImg)) {
            entry.imageUrls.push(item.fallbackImg);
          }
          if (item.fallbackText && !entry.messageText) {
            entry.messageText = item.fallbackText;
          }
        }
        if (entry) {
          entry.fromMediaHistory = true;
          if (item.fallbackImg && !isSmallAvatarUrl(item.fallbackImg) && !entry.imageUrls.includes(item.fallbackImg)) {
            entry.imageUrls.push(item.fallbackImg);
          }
        }
      } catch (_) {
        // Ignore transient network errors during optional history recovery
      }
      await cancellableSleep(scaledMs(280));
    }
  }

  function findPostFiltersButton(mainRoot) {
    const rootNode = mainRoot || getMainRoot();
    if (!rootNode) return null;
    const btns = Array.from(rootNode.querySelectorAll('[role="button"], button, span[role="button"]'));
    return btns.find((b) => {
      if (b.closest('[role="article"], [aria-posinset], [role="dialog"]')) return false;
      if (!isElementVisible(b)) return false;
      if (!isSafeNavigationlessButton(b)) return false;
      const txt = getCleanVisibleText(b).trim();
      const aria = (b.getAttribute('aria-label') || '').trim();
      return /^(?:filters|go to)$/i.test(txt) || /^(?:filters|post filters|filter posts|go to)$/i.test(aria);
    }) || null;
  }

  function findYearSelectorInDialog(dialog) {
    if (!dialog) return null;
    const candidates = Array.from(dialog.querySelectorAll('select, [role="combobox"], [role="button"], button'));
    return candidates.find((el) => {
      if (!isElementVisible(el)) return false;
      const txt = getCleanVisibleText(el).trim();
      const aria = (el.getAttribute('aria-label') || '').trim();
      return /^year\b/i.test(txt) || /^year\b/i.test(aria) || /select year/i.test(aria) || /^(?:19|20)\d{2}$/.test(txt);
    }) || null;
  }

  function getYearOptionCandidates(rootScope) {
    const root = rootScope || document;
    const results = [];
    const seen = new Set();
    const add = (el, priority) => {
      if (!el || seen.has(el)) return;
      if (!isElementVisible(el)) return;
      const year = getCleanVisibleText(el).trim();
      if (!/^(?:19|20)\d{2}$/.test(year)) return;
      seen.add(el);
      results.push({ el, year, priority });
    };
    const selectors = [
      ['[role="listbox"] [role="option"]', 1],
      ['[role="option"]', 1],
      ['select option', 1],
      ['[role="menu"] [role="menuitem"]', 2],
      ['[role="menu"] [role="menuitemradio"]', 2],
      ['[role="menuitemradio"]', 2],
      ['[role="menuitem"]', 2],
    ];
    for (const [sel, prio] of selectors) {
      for (const el of root.querySelectorAll(sel)) add(el, prio);
    }
    for (const container of root.querySelectorAll('[role="listbox"], [role="menu"], [role="dialog"]')) {
      for (const el of container.querySelectorAll('div, span, li, [role="button"], [role="link"]')) {
        if (el.children && el.children.length > 1) continue;
        const raw = (el.textContent || '').trim();
        if (!/^(?:19|20)\d{2}$/.test(raw)) continue;
        add(el, 3);
      }
    }
    results.sort((a, b) => a.priority - b.priority);
    return results;
  }

  async function discoverYearsInFiltersDialog(dialog) {
    const yearEl = findYearSelectorInDialog(dialog);
    if (!yearEl) return [];

    if (yearEl.tagName === 'SELECT') {
      const years = Array.from(yearEl.querySelectorAll('option'))
        .map((o) => getCleanVisibleText(o).trim())
        .filter((t) => /^(?:19|20)\d{2}$/.test(t));
      return Array.from(new Set(years)).sort((a, b) => Number(b) - Number(a));
    }

    await safeClick(yearEl, { allowActionButton: true, usePointerSequence: true });
    await cancellableSleep(scaledMs(450));

    const optionTexts = await waitForCondition(
      () => {
        const yrs = getYearOptionCandidates(document).map((o) => o.year);
        return yrs.length > 0 ? yrs : null;
      },
      { timeoutMs: scaledMs(3500), intervalMs: 120 }
    );

    try {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    } catch (_) { }
    await cancellableSleep(150);

    return Array.from(new Set(optionTexts || [])).sort((a, b) => Number(b) - Number(a));
  }

  async function applyYearInFiltersDialog(dialog, targetYear) {
    const yearEl = findYearSelectorInDialog(dialog);
    if (!yearEl) return false;

    if (yearEl.tagName === 'SELECT') {
      const opt = Array.from(yearEl.querySelectorAll('option')).find(
        (o) => getCleanVisibleText(o).trim() === String(targetYear)
      );
      if (!opt) return false;
      yearEl.value = opt.value;
      try { yearEl.dispatchEvent(new Event('change', { bubbles: true })); } catch (_) { }
    } else {
      await safeClick(yearEl, { allowActionButton: true, usePointerSequence: true });
      await cancellableSleep(scaledMs(400));

      const targetOpt = await waitForCondition(
        () => {
          const found = getYearOptionCandidates(document).find((o) => o.year === String(targetYear));
          return found ? found.el : null;
        },
        { timeoutMs: scaledMs(3500), intervalMs: 120 }
      );
      if (!targetOpt) return false;
      await safeClick(targetOpt, { allowActionButton: true, usePointerSequence: true });
      await cancellableSleep(scaledMs(400));
    }

    const doneBtn = Array.from(dialog.querySelectorAll('[role="button"], button')).find((b) =>
      isElementVisible(b) && /^(?:done|apply|show results|save|ok)$/i.test(getCleanVisibleText(b).trim())
    );
    if (doneBtn) {
      await safeClick(doneBtn, { allowActionButton: true, usePointerSequence: true });
      await waitForCondition(() => !dialog.isConnected || !isElementVisible(dialog), {
        timeoutMs: scaledMs(4000),
        intervalMs: 150,
      });
      return true;
    }
    return false;
  }

  async function consumeVisibleFeedPostsAndScroll(pageInfo, statusPrefix) {
    while (!state.stopped) {
      await waitWhilePaused();
      if (state.stopped) break;
      await dismissProfileHoverCards();

      if (CONFIG.maxPosts > 0 && state.postsOrder.length >= CONFIG.maxPosts) {
        state.diagnostics.stopReason = `maxPosts (${CONFIG.maxPosts})`;
        setStatus(`Reached configured maxPosts limit (${CONFIG.maxPosts}).`);
        break;
      }

      const mainRoot = getMainRoot();
      const visiblePosts = findVisibleFeedPosts(mainRoot);
      const nextPostEl = visiblePosts.find((el) => !isPostElementProcessed(el));

      if (nextPostEl) {
        const tentativeIndex = state.postsOrder.length + 1;
        const urlBeforePost = typeof location !== 'undefined' ? location.href : '';
        try {
          const postData = await extractSinglePost(nextPostEl, tentativeIndex);
          if (postData._alreadyCaptured) {
            markPostElementProcessed(nextPostEl);
            continue;
          }
          recordExtractedPost(postData, nextPostEl);
          const snippet = (postData.text || postData.allDisplayedText || '').slice(0, 44).replace(/\s+/g, ' ');
          setStatus(`${statusPrefix}Post #${state.stats.posts} (${postData.timestamp || 'date n/a'}): "${snippet}..."`);

          if (CONFIG.saveBackupToIndexedDB && state.stats.posts % CONFIG.backupEveryNPosts === 0) {
            await saveBackupSnapshot(buildExportObject(pageInfo));
          }
        } catch (err) {
          console.warn('[FB Exporter] Error processing post, keeping other posts:', err);
          markPostElementProcessed(nextPostEl);
        }

        await closeAllOpenDialogs();
        await dismissProfileHoverCards();
        await cancellableSleep(scaledMs(200));
        if (typeof location !== 'undefined' && urlBeforePost && location.href !== urlBeforePost) {
          await restoreUrlIfChanged(urlBeforePost);
        }
        continue;
      }

      setStatus(`${statusPrefix}Captured ${state.stats.posts} posts — scrolling to load older posts...`);
      const loadedMore = await scrollAndWaitForMorePosts(mainRoot);
      if (!loadedMore) {
        break;
      }
    }
  }

  async function sweepHistoryByYearFilters(pageInfo) {
    if (!CONFIG.sweepByYearFilters || state.stopped) return;
    if (CONFIG.maxPosts > 0 && state.postsOrder.length >= CONFIG.maxPosts) return;

    const mainRoot = getMainRoot();
    const scroller = getFeedScrollAdapter();
    scroller.scrollTo(0);
    await cancellableSleep(scaledMs(500));

    const filtersBtn = findPostFiltersButton(mainRoot);
    if (!filtersBtn) return;

    let years = [];
    try {
      const dialogsBefore = getOpenDialogs();
      await safeClick(filtersBtn, { allowActionButton: true, usePointerSequence: true });
      const initDialog = await waitForCondition(() => findNewlyOpenedDialog(dialogsBefore), {
        timeoutMs: scaledMs(5000),
        intervalMs: 150,
      });
      if (!initDialog) return;

      try {
        years = await discoverYearsInFiltersDialog(initDialog);
      } finally {
        await closeDialogSafely(initDialog);
        await closeAllOpenDialogs();
      }

      if (years.length === 0) return;
      pageInfo.activeYears = years;
      state.diagnostics.activeYears = years;

      for (const yr of years) {
        if (state.stopped) break;
        if (CONFIG.maxPosts > 0 && state.postsOrder.length >= CONFIG.maxPosts) break;

        scroller.scrollTo(0);
        await cancellableSleep(scaledMs(400));

        const btn = findPostFiltersButton(getMainRoot());
        if (!btn) break;

        const dBefore = getOpenDialogs();
        await safeClick(btn, { allowActionButton: true, usePointerSequence: true });
        const dlg = await waitForCondition(() => findNewlyOpenedDialog(dBefore), {
          timeoutMs: scaledMs(5000),
          intervalMs: 150,
        });
        if (!dlg) continue;

        setStatus(`Filtering posts for year ${yr} (${years[years.length - 1]}–${years[0]})...`);
        const applied = await applyYearInFiltersDialog(dlg, yr);
        await closeDialogSafely(dlg);
        await closeAllOpenDialogs();
        if (!applied) continue;

        state.diagnostics.yearsSwept.push(yr);
        await cancellableSleep(scaledMs(1400));
        await waitForNetworkSettled(getMainRoot(), scaledMs(12000));
        await consumeVisibleFeedPostsAndScroll(pageInfo, `[Year ${yr}] `);
        await closeAllOpenDialogs();
      }
    } finally {
      await closeAllOpenDialogs();
    }
  }

  async function startExporter() {
    if (state.running) return null;

    state.running = true;
    state.paused = false;
    state.stopped = false;
    state.startedAt = Date.now();
    state.latestTimestampSeen = '';
    startUrlLock(typeof location !== 'undefined' ? location.href : '');
    state.postsMap = new Map();
    state.postsOrder = [];
    state.processedElements = new WeakSet();
    state.activeGraphqlRequests = 0;
    state.fetchedSubUrls = new Set();
    if (!TEST_MODE) {
      state.graphqlCache = createEmptyGraphqlCache();
    }
    state.diagnostics = createEmptyDiagnostics();
    state.stats = { posts: 0, comments: 0, reactors: 0, media: 0 };

    installPassiveNetworkTap();
    ingestInitialSsrScripts();

    if (!state.hud) mountHud();
    if (state.timerInterval) clearInterval(state.timerInterval);
    state.timerInterval = setInterval(refreshHudStats, 1000);

    const pageInfo = extractPageInfo();
    state.diagnostics.startedUrl = pageInfo.startedUrl || pageInfo.url || '';
    state.diagnostics.canonicalPageUrl = pageInfo.url || '';
    state.diagnostics.startedOnSinglePost = isSinglePostViewUrl(state.diagnostics.startedUrl);

    if (state.diagnostics.startedOnSinglePost) {
      setStatus(`Started on single post URL; fetching "${pageInfo.name}" history & metadata...`);
    } else {
      setStatus(`Checking page metadata & history for "${pageInfo.name}"...`);
    }
    await enrichPageTransparency(pageInfo, false);

    const historyHint = pageInfo.transparency?.creationDate
      ? ` (Created: ${pageInfo.transparency.creationDate.slice(0, 24)}${pageInfo.transparency.nameChanges?.length ? `, Name changes: ${pageInfo.transparency.nameChanges.length}` : ''})`
      : '';
    setStatus(`Scanning "${pageInfo.name}"${historyHint}...`);
    refreshHudStats();

    try {
      await consumeVisibleFeedPostsAndScroll(pageInfo, '');

      if (!state.stopped) {
        await sweepHistoryByYearFilters(pageInfo);
      }

      mergeRemainingPageGraphqlStories(pageInfo);

      if (!state.stopped) {
        await enrichPageTransparency(pageInfo, true);
        await sweepPageMediaAndCommunityTabs(pageInfo);
        await recoverHistoryFromMediaTabs(pageInfo);
        mergeRemainingPageGraphqlStories(pageInfo);
        if (!state.diagnostics.stopReason) {
          state.diagnostics.stopReason = 'completed-all-available-history';
        }
      } else if (!state.diagnostics.stopReason) {
        state.diagnostics.stopReason = 'stopped-by-user';
      }
    } finally {
      await closeAllOpenDialogs();
      state.running = false;
      stopUrlLock();
      if (state.timerInterval) {
        clearInterval(state.timerInterval);
        state.timerInterval = null;
      }
      refreshHudStats();
    }

    const finalExport = buildExportObject(pageInfo);
    if (CONFIG.fetchMediaHashes && finalExport.analysis?.media && !state.stopped) {
      setStatus('Computing optional media SHA-256 fingerprints...');
      const hashResult = await computeMediaHashes(finalExport);
      finalExport.analysis.media.hashSummary = hashResult;
    }
    if (CONFIG.saveBackupToIndexedDB && finalExport.posts.length > 0) {
      let previousBackup = null;
      if (finalExport.analysis) {
        try {
          previousBackup = await loadBackupSnapshot();
        } catch (_) {
          previousBackup = null;
        }
        if (previousBackup && previousBackup.data) {
          finalExport.analysis.snapshotDiff = computeSnapshotDiff(finalExport, previousBackup);
        }
      }
      await saveBackupSnapshot(finalExport);
    }

    if (!TEST_MODE && typeof console !== 'undefined' && typeof console.info === 'function' && finalExport.adminInvestigation) {
      console.info('[FB Exporter v7.1] Admin Investigation Clues:', {
        pageEntity: finalExport.adminInvestigation.pageEntity,
        contactClues: finalExport.adminInvestigation.contactAndInfrastructureClues,
        directClaimsCount: finalExport.adminInvestigation.directAdminClaims.length,
        thirdPartyMentionsCount: finalExport.adminInvestigation.thirdPartyAdminMentions.length,
        suggestions: finalExport.adminInvestigation.suggestions,
      });
      if (finalExport.analysis?.entities) {
        console.info('[FB Exporter v7.1] OSINT Analysis Summary:', {
          entities: finalExport.analysis.entities.counts,
          actors: finalExport.analysis.actors?.summary,
          timeline: finalExport.analysis.timeline?.range,
          media: {
            uniqueAssets: finalExport.analysis.media?.uniqueAssets,
            reusedAssetCount: finalExport.analysis.media?.reusedAssetCount,
          },
          snapshotDiff: finalExport.analysis.snapshotDiff?.summary || null,
        });
      }
    }

    const adminClueCount =
      (finalExport.adminInvestigation?.directAdminClaims?.length || 0) +
      (finalExport.adminInvestigation?.thirdPartyAdminMentions?.length || 0);
    const entityTotal = finalExport.analysis?.entities?.counts
      ? Object.values(finalExport.analysis.entities.counts).reduce((a, b) => a + (Number(b) || 0), 0)
      : 0;
    const actorTotal = finalExport.analysis?.actors?.summary?.totalActors || 0;

    if (!state.stopped && CONFIG.autoDownloadOnFinish && finalExport.posts.length > 0) {
      setStatus(
        `Complete! Downloaded JSON (${finalExport.posts.length} posts, ${finalExport.summary.totalReactors} reactors, ${adminClueCount} admin clues, ${entityTotal} entities, ${actorTotal} actors).`
      );
      downloadJSON(finalExport);
    } else if (state.stopped) {
      setStatus(`Stopped at ${finalExport.posts.length} posts. Click Download JSON or CSV to save.`);
    } else {
      setStatus(`Complete! ${finalExport.posts.length} posts ready.`);
    }

    return finalExport;
  }

  function stopExporter() {
    state.stopped = true;
    state.paused = false;
    setStatus(`Stopping... (${state.stats.posts} posts captured so far)`);
    refreshHudStats();
  }

  function pauseExporter() {
    if (!state.running) return;
    state.paused = true;
    setStatus('Paused');
    refreshHudStats();
  }

  function resumeExporter() {
    if (!state.running) return;
    state.paused = false;
    setStatus('Resumed');
    refreshHudStats();
  }

  // ===========================================================================
  // PUBLIC API & AUTO-START
  // ===========================================================================
  const publicApi = {
    config: CONFIG,
    start: startExporter,
    stop: stopExporter,
    pause: pauseExporter,
    resume: resumeExporter,
    isRunning: () => state.running,
    getData: () => buildExportObject(),
    getAnalysis: () => buildExportObject().analysis,
    downloadJSON,
    downloadCSV,
    downloadHTML: downloadHTMLReport,
    downloadReport: downloadHTMLReport,
    downloadGraphML,
    buildGraph: buildGraphFromExport,
    compareSnapshots: computeSnapshotDiff,
    hashMedia: async (options) => {
      const data = buildExportObject();
      if (!data.analysis?.media) return { attempted: 0, hashed: 0, failed: 0 };
      const result = await computeMediaHashes(data, options || {});
      await saveBackupSnapshot(data);
      return result;
    },
    recoverBackup: loadBackupSnapshot,
    clearBackup: clearBackupSnapshot,
    focusHud: () => {
      if (!state.hud) mountHud();
      if (state.hud && state.hud.body) {
        state.hud.body.style.display = 'block';
        state.hud.minBtn.textContent = 'Minimize';
      }
    },
    _internals: {
      normalizeFacebookUrl,
      isPostPermalink,
      stableHash,
      getCleanVisibleText,
      isElementVisible,
      escapeCsvCell,
      buildCsvFromExport,
      countTotalComments,
      isActionButtonToAvoid,
      isSafeNavigationlessButton,
      isCommentLikeArticle,
      isRealLoadingProgressbar,
      isSpinnerVisible,
      isSmallAvatarUrl,
      ingestSsrAndGraphqlText,
      mergeGraphqlEnrichment,
      mergeRemainingPageGraphqlStories,
      isSinglePostViewUrl,
      resolveCanonicalPageUrl,
      buildPageSubUrls,
      findVisibleFeedPosts,
      findPostFiltersButton,
      discoverYearsInFiltersDialog,
      applyYearInFiltersDialog,
      sweepHistoryByYearFilters,
      extractMediaIdFromUrl,
      normalizeStoryTextKey,
      isInvalidPageNameText,
      findPageNavTab,
      extractPageName,
      parseTransparencyLines,
      extractSsrJsonTransparency,
      extractPageInfo,
      extractPostAuthor,
      extractPermalinkAndTimestamp,
      extractPostTextAndShared,
      extractPostMediaAndLinks,
      extractReactionsSummary,
      parseCompactNumber,
      findCommentExpansionTrigger,
      findCommentExpansionTriggers,
      findFeedbackSummaryRow,
      fetchPostComments,
      parseSingleCommentArticle,
      extractCommentsTree,
      parseReactorRow,
      getReactionTabInfo,
      collectReactorsFromDialog,
      extractModalReactionTabBreakdown,
      findReactorModalTrigger,
      findReactorModalTriggers,
      fetchPostReactors,
      analyzeAdminIndicators,
      computePostKey,
      extractSinglePost,
      recordExtractedPost,
      buildExportObject,
      buildOsintAnalysis,
      extractOsintEntities,
      collectOsintActorsAndNetwork,
      collectOsintTimeline,
      collectOsintMedia,
      collectOsintContent,
      enrichExportEvidence,
      computeSnapshotDiff,
      buildGraphFromExport,
      buildGraphML,
      buildHtmlReport,
      computeMediaHashes,
      buildPivotLinks,
      parseFacebookProfileReference,
      escapeHtmlText,
      state,
    },
  };

  if (root) {
    root.__fbExporter = publicApi;
  }

  if (!TEST_MODE) {
    mountHud();
    if (CONFIG.autoStart) {
      startExporter();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
