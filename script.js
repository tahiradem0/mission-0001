'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// =============================================================================
// LIGHTWEIGHT ZERO-DEPENDENCY DOM SHIM FOR TESTING IN NODE
// =============================================================================
const NodeConsts = {
    ELEMENT_NODE: 1,
    TEXT_NODE: 3,
    DOCUMENT_POSITION_DISCONNECTED: 1,
    DOCUMENT_POSITION_PRECEDING: 2,
    DOCUMENT_POSITION_FOLLOWING: 4,
    DOCUMENT_POSITION_CONTAINS: 8,
    DOCUMENT_POSITION_CONTAINED_BY: 16,
};

function matchesSingleCompound(el, compound) {
    if (!el || el.nodeType !== 1) return false;
    let rest = compound.trim();
    if (!rest) return false;

    // Tag prefix
    const tagMatch = rest.match(/^([a-zA-Z0-9_-]+|\*)/);
    if (tagMatch) {
        const tag = tagMatch[1];
        if (tag !== '*' && el.tagName !== tag.toUpperCase()) return false;
        rest = rest.slice(tag.length);
    }

    // Attribute / ID / class selectors
    while (rest.length > 0) {
        if (rest[0] === '#') {
            const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
            if (!m) return false;
            if (el.getAttribute('id') !== m[1]) return false;
            rest = rest.slice(m[0].length);
        } else if (rest[0] === '.') {
            const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
            if (!m) return false;
            const cls = (el.getAttribute('class') || '').split(/\s+/);
            if (!cls.includes(m[1])) return false;
            rest = rest.slice(m[0].length);
        } else if (rest[0] === '[') {
            const closeIdx = rest.indexOf(']');
            if (closeIdx === -1) return false;
            const inner = rest.slice(1, closeIdx).trim();
            rest = rest.slice(closeIdx + 1);

            const opMatch = inner.match(/^([a-zA-Z0-9_:-]+)\s*(\^=|\*=|\$=|=)\s*(?:"([^"]*)"|'([^']*)'|([^\]]*))$/);
            if (opMatch) {
                const attrName = opMatch[1];
                const op = opMatch[2];
                const expected = opMatch[3] ?? opMatch[4] ?? opMatch[5] ?? '';
                const actual = el.getAttribute(attrName);
                if (actual === null) return false;
                if (op === '=' && actual !== expected) return false;
                if (op === '^=' && !actual.startsWith(expected)) return false;
                if (op === '*=' && !actual.includes(expected)) return false;
                if (op === '$=' && !actual.endsWith(expected)) return false;
            } else {
                if (el.getAttribute(inner) === null) return false;
            }
        } else {
            return false;
        }
    }
    return true;
}

function matchesSelector(el, selectorList) {
    const selectors = selectorList.split(',').map((s) => s.trim()).filter(Boolean);
    for (const sel of selectors) {
        const tokens = sel.split(/\s+/).filter(Boolean);
        if (tokens.length === 0) continue;
        if (!matchesSingleCompound(el, tokens[tokens.length - 1])) continue;
        if (tokens.length === 1) return true;

        let cur = el.parentElement;
        let idx = tokens.length - 2;
        while (cur && idx >= 0) {
            if (matchesSingleCompound(cur, tokens[idx])) {
                idx--;
            }
            cur = cur.parentElement;
        }
        if (idx < 0) return true;
    }
    return false;
}

class MockTextNode {
    constructor(text, ownerDocument) {
        this.nodeType = 3;
        this.nodeValue = String(text);
        this.ownerDocument = ownerDocument;
        this.parentElement = null;
    }
}

class MockElement {
    constructor(tagName, ownerDocument) {
        this.nodeType = 1;
        this.tagName = tagName.toUpperCase();
        this.ownerDocument = ownerDocument;
        this.attributes = new Map();
        this.childNodes = [];
        this.parentElement = null;
        this.style = {};
        this.dataset = {};
        this.hidden = false;
        this.scrollTop = 0;
        this.scrollHeight = 0;
        this.clientHeight = 0;
        this.naturalWidth = 0;
        this.naturalHeight = 0;
        this.width = 0;
        this.height = 0;
        this.offsetHeight = 100;
        this.offsetParent = {};
        this._listeners = new Map();
        this._rect = null;
    }

    get isConnected() {
        let cur = this;
        while (cur) {
            if (cur === this.ownerDocument.documentElement) return true;
            cur = cur.parentElement;
        }
        return false;
    }

    get children() {
        return this.childNodes.filter((n) => n.nodeType === 1);
    }

    get previousElementSibling() {
        if (!this.parentElement) return null;
        const ch = this.parentElement.children;
        const idx = ch.indexOf(this);
        return idx > 0 ? ch[idx - 1] : null;
    }

    get nextElementSibling() {
        if (!this.parentElement) return null;
        const ch = this.parentElement.children;
        const idx = ch.indexOf(this);
        return idx !== -1 && idx + 1 < ch.length ? ch[idx + 1] : null;
    }

    get lastElementChild() {
        const ch = this.children;
        return ch.length > 0 ? ch[ch.length - 1] : null;
    }

    get textContent() {
        return this.childNodes
            .map((n) => (n.nodeType === 3 ? n.nodeValue : n.textContent))
            .join('');
    }

    set textContent(val) {
        this.childNodes = [];
        if (val !== null && val !== undefined && val !== '') {
            const t = new MockTextNode(val, this.ownerDocument);
            t.parentElement = this;
            this.childNodes.push(t);
        }
    }

    get src() {
        return this.getAttribute('src') || '';
    }

    set src(v) {
        this.setAttribute('src', v);
    }

    get checked() {
        return Boolean(this._checked);
    }

    set checked(v) {
        this._checked = Boolean(v);
    }

    setAttribute(k, v) {
        this.attributes.set(String(k), String(v));
    }

    getAttribute(k) {
        const val = this.attributes.get(String(k));
        return val === undefined ? null : val;
    }

    hasAttribute(k) {
        return this.attributes.has(String(k));
    }

    appendChild(child) {
        if (child.parentElement) {
            const idx = child.parentElement.childNodes.indexOf(child);
            if (idx !== -1) child.parentElement.childNodes.splice(idx, 1);
        }
        child.parentElement = this;
        this.childNodes.push(child);
        return child;
    }

    remove() {
        if (this.parentElement) {
            const idx = this.parentElement.childNodes.indexOf(this);
            if (idx !== -1) this.parentElement.childNodes.splice(idx, 1);
            this.parentElement = null;
        }
    }

    contains(other) {
        let cur = other;
        while (cur) {
            if (cur === this) return true;
            cur = cur.parentElement;
        }
        return false;
    }

    closest(selector) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
            if (matchesSelector(cur, selector)) return cur;
            cur = cur.parentElement;
        }
        return null;
    }

    querySelectorAll(selector) {
        const results = [];
        const visit = (node) => {
            for (const ch of node.childNodes) {
                if (ch.nodeType === 1) {
                    if (matchesSelector(ch, selector)) results.push(ch);
                    visit(ch);
                }
            }
        };
        visit(this);
        return results;
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }

    compareDocumentPosition(other) {
        if (this === other) return 0;
        const preOrder = [];
        const walk = (n) => {
            preOrder.push(n);
            for (const ch of n.childNodes) {
                if (ch.nodeType === 1) walk(ch);
            }
        };
        walk(this.ownerDocument.documentElement);
        const i1 = preOrder.indexOf(this);
        const i2 = preOrder.indexOf(other);
        if (i1 === -1 || i2 === -1) return NodeConsts.DOCUMENT_POSITION_DISCONNECTED;
        return i1 < i2 ? NodeConsts.DOCUMENT_POSITION_FOLLOWING : NodeConsts.DOCUMENT_POSITION_PRECEDING;
    }

    addEventListener(type, fn) {
        if (!this._listeners.has(type)) this._listeners.set(type, []);
        this._listeners.get(type).push(fn);
    }

    dispatchEvent(ev) {
        const list = this._listeners.get(ev.type) || [];
        for (const fn of list) fn(ev);
        return true;
    }

    click() {
        this.dispatchEvent({ type: 'click', target: this });
    }

    scrollIntoView() { }

    getBoundingClientRect() {
        return this._rect || { width: 400, height: 100, top: 0, bottom: 100, left: 0, right: 400 };
    }

    getClientRects() {
        return [this.getBoundingClientRect()];
    }
}

class MockDocument {
    constructor() {
        this.documentElement = new MockElement('html', this);
        this.documentElement.scrollHeight = 1200;
        this.body = new MockElement('body', this);
        this.documentElement.appendChild(this.body);
        this.title = 'My Test Page | Facebook';
        this._listeners = new Map();
    }

    createElement(tag) {
        return new MockElement(tag, this);
    }

    createTextNode(txt) {
        return new MockTextNode(txt, this);
    }

    querySelector(sel) {
        return this.documentElement.querySelector(sel);
    }

    querySelectorAll(sel) {
        return this.documentElement.querySelectorAll(sel);
    }

    getElementById(id) {
        return this.querySelector(`#${id}`);
    }

    addEventListener(type, fn) {
        if (!this._listeners.has(type)) this._listeners.set(type, []);
        this._listeners.get(type).push(fn);
    }

    dispatchEvent(ev) {
        const list = this._listeners.get(ev.type) || [];
        for (const fn of list) fn(ev);
        return true;
    }
}

function el(doc, tag, attrs = {}, children = []) {
    const node = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === 'style') {
            Object.assign(node.style, v);
        } else if (k === 'onClick') {
            node.addEventListener('click', v);
        } else if (k === 'onMouseOver') {
            node.addEventListener('mouseover', v);
        } else if (k === 'naturalWidth' || k === 'naturalHeight' || k === 'width' || k === 'height' || k === 'scrollHeight' || k === 'clientHeight' || k === 'hidden') {
            node[k] = v;
        } else if (k === 'rect') {
            node._rect = v;
        } else {
            node.setAttribute(k, v);
        }
    }
    for (const ch of children) {
        if (typeof ch === 'string') {
            node.appendChild(doc.createTextNode(ch));
        } else if (ch) {
            node.appendChild(ch);
        }
    }
    return node;
}

function loadExporterInSandbox(doc, customLocation = 'https://www.facebook.com/MyTestPage') {
    const code = fs.readFileSync(path.join(__dirname, 'fb_page_exporter.js'), 'utf8');
    const win = {
        __FB_EXPORTER_TEST_MODE__: true,
        scrollY: 0,
        innerHeight: 800,
        scrollTo: (x, y) => {
            win.scrollY = y;
            if (typeof win._onScroll === 'function') win._onScroll(y);
        },
        location: new URL(customLocation),
        document: doc,
        Node: NodeConsts,
        MouseEvent: class MockMouseEvent {
            constructor(type, init = {}) { this.type = type; Object.assign(this, init); }
        },
        PointerEvent: class MockPointerEvent {
            constructor(type, init = {}) { this.type = type; Object.assign(this, init); }
        },
        history: {
            back: () => { win._historyBackCalls = (win._historyBackCalls || 0) + 1; },
        },
        KeyboardEvent: class MockKeyboardEvent {
            constructor(type, init = {}) { this.type = type; Object.assign(this, init); }
        },
        Event: class MockEvent {
            constructor(type) { this.type = type; }
        },
        getComputedStyle: (node) => node.style || {},
        Blob: class MockBlob {
            constructor(parts, opts) { this.parts = parts; this.type = opts?.type; }
        },
        URLSearchParams,
        URL: Object.assign(URL, {
            createObjectURL: () => 'blob:mock-url',
            revokeObjectURL: () => { },
        }),
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        console,
        Date,
        Math,
        Map,
        Set,
        WeakSet,
        Array,
        Object,
        String,
        Number,
        Boolean,
        Promise,
    };
    win.window = win;
    win.globalThis = win;

    vm.createContext(win);
    vm.runInContext(code, win);
    return { win, api: win.__fbExporter };
}

// =============================================================================
// TESTS
// =============================================================================
async function runTests() {
    let passed = 0;

    function test(name, fn) {
        return Promise.resolve()
            .then(fn)
            .then(() => {
                passed++;
                console.log(`PASS: ${name}`);
            });
    }

    // 1. Static Trusted Types safety check
    await test('Trusted-Types compliance: zero innerHTML/outerHTML/insertAdjacentHTML/eval usage', () => {
        const src = fs.readFileSync(path.join(__dirname, 'fb_page_exporter.js'), 'utf8');
        assert.equal(/\.innerHTML\s*=/.test(src), false, 'Should never assign innerHTML');
        assert.equal(/\.outerHTML\s*=/.test(src), false, 'Should never assign outerHTML');
        assert.equal(/insertAdjacentHTML/.test(src), false, 'Should never use insertAdjacentHTML');
        assert.equal(/\beval\s*\(/.test(src), false, 'Should never use eval');
    });

    // 2. URL normalization & permalink detection
    await test('normalizeFacebookUrl strips tracking params and keeps post identifiers', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        const { normalizeFacebookUrl, isPostPermalink } = api._internals;

        const cleaned = normalizeFacebookUrl(
            '/MyPage/posts/pfbid02xyz123/?__cft__[0]=ABC&__tn__=%2CO*F&mibextid=wwXIfr&ref=page_internal'
        );
        assert.equal(cleaned, 'https://www.facebook.com/MyPage/posts/pfbid02xyz123');
        assert.equal(isPostPermalink(cleaned), true);

        const storyUrl = normalizeFacebookUrl('https://www.facebook.com/permalink.php?story_fbid=111&id=222&__tn__=R');
        assert.equal(storyUrl, 'https://www.facebook.com/permalink.php?story_fbid=111&id=222');
        assert.equal(isPostPermalink(storyUrl), true);

        assert.equal(normalizeFacebookUrl('#'), '');
        assert.equal(normalizeFacebookUrl('javascript:void(0)'), '');
    });

    // 3. Anti-obfuscation visible text extraction & emoji preservation
    await test('getCleanVisibleText filters CSS decoy spans and preserves emoji imgs only', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        const { getCleanVisibleText } = api._internals;

        const ts = el(doc, 'span', {}, [
            el(doc, 'span', {}, ['Dec ']),
            el(doc, 'span', { style: { display: 'none' } }, ['DECOY1']),
            el(doc, 'span', { style: { opacity: '0' } }, ['DECOY2']),
            el(doc, 'span', { style: { fontSize: '0px' } }, ['DECOY3']),
            el(doc, 'span', { style: { position: 'absolute', left: '-9999px' } }, ['DECOY4']),
            el(doc, 'span', {}, ['17']),
            el(doc, 'img', { src: 'https://static.xx.fbcdn.net/images/emoji.php/v9/t1/1/16/1f525.png', alt: '🔥' }),
            el(doc, 'img', { src: 'https://scontent.xx.fbcdn.net/avatar.jpg', alt: 'Avatar' }),
        ]);

        assert.equal(getCleanVisibleText(ts), 'Dec 17🔥');
    });

    // 4. Read-only safety guards prevent clicking Like/Share/Delete/Comment actions
    await test('isActionButtonToAvoid blocks action buttons and permits safe read-only expanders', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        const { isActionButtonToAvoid, isSafeNavigationlessButton } = api._internals;

        for (const badLabel of ['Like', 'Remove Like', 'Love', 'Share', 'Comment', 'Leave a comment', 'Boost post', 'Delete', 'Follow']) {
            const btn = el(doc, 'div', { role: 'button', 'aria-label': badLabel }, [badLabel]);
            assert.equal(isActionButtonToAvoid(btn), true, `Must block "${badLabel}"`);
            assert.equal(isSafeNavigationlessButton(btn), false);
        }

        for (const safeLabel of ['See more', 'View more comments', '15 comments', '3 replies', 'See who reacted to this']) {
            const btn = el(doc, 'div', { role: 'button', 'aria-label': safeLabel }, [safeLabel]);
            assert.equal(isActionButtonToAvoid(btn), false, `Should allow "${safeLabel}"`);
            assert.equal(isSafeNavigationlessButton(btn), true);
        }
    });

    // 5. Top-level post discovery excludes comments, sidebars, dialogs, and composers
    await test('findVisibleFeedPosts matches only top-level feed posts in document order', () => {
        const doc = new MockDocument();
        const main = el(doc, 'div', { role: 'main' });
        const sidebar = el(doc, 'div', { role: 'complementary' }, [
            el(doc, 'div', { role: 'article' }, ['Sidebar Card']),
        ]);
        const dialog = el(doc, 'div', { role: 'dialog' }, [
            el(doc, 'div', { role: 'article' }, ['Modal Comment']),
        ]);
        const composer = el(doc, 'div', { role: 'article' }, [
            el(doc, 'div', { contenteditable: 'true' }, ["What's on your mind?"]),
        ]);
        const post1 = el(doc, 'div', { role: 'article', id: 'p1' }, [
            'First post',
            el(doc, 'div', { role: 'article', 'aria-label': 'Comment by Bob' }, ['Nested comment']),
        ]);
        const post2 = el(doc, 'div', { role: 'article', id: 'p2' }, ['Second post']);

        main.appendChild(sidebar);
        main.appendChild(composer);
        main.appendChild(post1);
        main.appendChild(post2);
        doc.body.appendChild(main);
        doc.body.appendChild(dialog);

        const { api } = loadExporterInSandbox(doc);
        const found = api._internals.findVisibleFeedPosts(main);
        assert.deepEqual(
            Array.from(found, (n) => n.getAttribute('id')),
            ['p1', 'p2']
        );
    });

    // 6. Full single-post extraction: hover permalink, See more, shared post, media, comments+replies, reactions modal
    await test('extractSinglePost captures text, shared post, media, nested comments/replies, and reactors modal', async () => {
        const doc = new MockDocument();
        const { win, api } = loadExporterInSandbox(doc);
        api.config.actionDelayMs = 10;
        api.config.modalWaitTimeoutMs = 1000;
        api.config.networkIdleTimeoutMs = 1000;

        const main = el(doc, 'div', { role: 'main' });
        main.appendChild(el(doc, 'h1', {}, ['Acme Tech Page']));

        const msgDiv = el(doc, 'div', { 'data-ad-comet-preview': 'message' }, ['Hello world truncated...']);
        const seeMoreBtn = el(doc, 'div', {
            role: 'button',
            onClick: () => {
                msgDiv.textContent = 'Hello world full expanded text with details!';
                seeMoreBtn.remove();
            },
        }, ['See more']);

        const tsLink = el(doc, 'a', {
            role: 'link',
            href: '#',
            'aria-label': 'December 17, 2026 at 10:00 AM',
            onMouseOver: () => {
                tsLink.setAttribute('href', '/AcmeTech/posts/pfbid0999/?__cft__[0]=track');
            },
        }, ['2h']);

        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'h2', {}, [
                el(doc, 'a', { href: '/AcmeTech' }, ['Acme Tech Page']),
                el(doc, 'img', { src: 'https://scontent.xx.fbcdn.net/avatar.jpg', width: 40, height: 40 }),
            ]),
            tsLink,
            msgDiv,
            seeMoreBtn,
            el(doc, 'blockquote', {}, [
                el(doc, 'h3', {}, [el(doc, 'a', { href: '/PartnerOrg' }, ['Partner Org'])]),
                el(doc, 'div', { 'data-ad-comet-preview': 'message' }, ['Shared partner announcement']),
            ]),
            el(doc, 'a', { href: '/photo/?fbid=777&set=a.1' }, [
                el(doc, 'img', { src: 'https://scontent.xx.fbcdn.net/photo777.jpg', alt: 'Product launch', naturalWidth: 1200, naturalHeight: 800 }),
            ]),
            el(doc, 'video', { src: 'https://video.xx.fbcdn.net/clip.mp4', poster: 'https://scontent.xx.fbcdn.net/poster.jpg' }),
            el(doc, 'a', { href: 'https://example.com/blog?ref=fb' }, ['Read blog']),
        ]);

        // Reactions summary trigger + modal builder
        const reactorTrigger = el(doc, 'div', {
            role: 'button',
            'aria-label': 'See who reacted to this',
            onClick: () => {
                const dialog = el(doc, 'div', { role: 'dialog' });
                const scroller = el(doc, 'div', { style: { overflowY: 'auto' }, scrollHeight: 900, clientHeight: 300 });
                scroller.appendChild(
                    el(doc, 'div', {}, [
                        el(doc, 'a', { href: '/alice' }, ['Alice Smith']),
                        el(doc, 'img', { alt: 'Love', src: 'https://static.xx.fbcdn.net/rsrc.php/love.png' }),
                    ])
                );
                scroller.appendChild(
                    el(doc, 'div', {}, [
                        el(doc, 'a', { href: '/bob' }, ['Bob Jones']),
                        el(doc, 'img', { alt: 'Like', src: 'https://static.xx.fbcdn.net/rsrc.php/like.png' }),
                    ])
                );
                const closeBtn = el(doc, 'div', {
                    role: 'button',
                    'aria-label': 'Close',
                    onClick: () => dialog.remove(),
                }, ['X']);
                dialog.appendChild(closeBtn);
                dialog.appendChild(scroller);
                doc.body.appendChild(dialog);
            },
        }, ['2']);
        postEl.appendChild(reactorTrigger);

        // Comment filter ("Most relevant" -> "All comments") + comments + replies
        const commentsBox = el(doc, 'div', {});
        const filterBtn = el(doc, 'div', {
            role: 'button',
            onClick: () => {
                const menu = el(doc, 'div', { role: 'menu' }, [
                    el(doc, 'div', {
                        role: 'menuitem',
                        onClick: () => {
                            filterBtn.textContent = 'All comments';
                            menu.remove();
                        },
                    }, ['All comments']),
                ]);
                doc.body.appendChild(menu);
            },
        }, ['Most relevant']);
        commentsBox.appendChild(filterBtn);

        const parentComment = el(doc, 'div', { role: 'article', 'aria-label': 'Comment by Carol' }, [
            el(doc, 'a', { href: '/carol' }, ['Carol']),
            el(doc, 'a', { href: '/AcmeTech/posts/pfbid0999?comment_id=c1' }, ['1h']),
            el(doc, 'div', { dir: 'auto' }, ['Looks awesome!']),
            el(doc, 'div', { role: 'button' }, ['Reply']),
        ]);
        const loadRepliesBtn = el(doc, 'div', {
            role: 'button',
            onClick: () => {
                loadRepliesBtn.remove();
                parentComment.appendChild(
                    el(doc, 'div', { role: 'article', 'aria-label': 'Reply by Acme Tech Page' }, [
                        el(doc, 'a', { href: '/AcmeTech' }, ['Acme Tech Page']),
                        el(doc, 'a', { href: '/AcmeTech/posts/pfbid0999?reply_comment_id=r1' }, ['30m']),
                        el(doc, 'div', { dir: 'auto' }, ['Thank you Carol!']),
                    ])
                );
            },
        }, ['1 reply']);
        parentComment.appendChild(loadRepliesBtn);
        commentsBox.appendChild(parentComment);
        postEl.appendChild(commentsBox);

        main.appendChild(postEl);
        doc.body.appendChild(main);

        const data = await api._internals.extractSinglePost(postEl, 1);

        assert.equal(data.author.name, 'Acme Tech Page');
        assert.equal(data.permalink, 'https://www.facebook.com/AcmeTech/posts/pfbid0999');
        assert.equal(data.timestamp, '2h');
        assert.equal(data.text, 'Hello world full expanded text with details!');
        assert.equal(data.sharedPost.author, 'Partner Org');
        assert.ok(data.sharedPost.text.includes('Shared partner announcement'));
        assert.equal(data.media.images.length, 1);
        assert.equal(data.media.images[0].url, 'https://scontent.xx.fbcdn.net/photo777.jpg');
        assert.equal(data.media.videos.length, 1);
        assert.equal(data.media.videos[0].url, 'https://video.xx.fbcdn.net/clip.mp4');
        assert.equal(data.comments.length, 1);
        assert.equal(data.comments[0].authorName, 'Carol');
        assert.equal(data.comments[0].text, 'Looks awesome!');
        assert.equal(data.comments[0].replies.length, 1);
        assert.equal(data.comments[0].replies[0].authorName, 'Acme Tech Page');
        assert.equal(data.comments[0].replies[0].text, 'Thank you Carol!');
        assert.equal(data.reactors.length, 2);
        assert.deepEqual(
            Array.from(data.reactors, (r) => [r.name, r.reactionType]),
            [['Alice Smith', 'Love'], ['Bob Jones', 'Like']]
        );
        assert.equal(doc.querySelectorAll('[role="dialog"]').length, 0, 'Reactions modal must close cleanly');
        assert.ok(win);
    });

    // 7. End-to-end scrolling + DOM virtualization + slow internet spinner simulation + CSV export
    await test('start() captures all posts across scrolling, DOM virtualization, and network spinner delays', async () => {
        const doc = new MockDocument();
        doc.documentElement.scrollHeight = 2200;
        const { win, api } = loadExporterInSandbox(doc);

        api.config.fetchReactors = false;
        api.config.fetchComments = false;
        api.config.autoDownloadOnFinish = false;
        api.config.saveBackupToIndexedDB = false;
        api.config.scrollStepDelayMs = 20;
        api.config.actionDelayMs = 10;
        api.config.networkIdleTimeoutMs = 1000;
        api.config.maxEndOfFeedRetries = 2;

        const main = el(doc, 'div', { role: 'main' });
        main.appendChild(el(doc, 'h1', {}, ['Scroll Test Page']));

        function makePost(num, bodyText) {
            return el(doc, 'div', { role: 'article', id: `post-${num}` }, [
                el(doc, 'h2', {}, [el(doc, 'a', { href: '/ScrollTestPage' }, ['Scroll Test Page'])]),
                el(doc, 'a', { href: `/ScrollTestPage/posts/pfbid${num}` }, [`${num}d`]),
                el(doc, 'div', { 'data-ad-comet-preview': 'message' }, [bodyText]),
            ]);
        }

        const p1 = makePost(1, 'Post #1, "quoted", and\nmultiline');
        const p2 = makePost(2, 'Post #2');
        main.appendChild(p1);
        main.appendChild(p2);
        doc.body.appendChild(main);

        let phase = 0;
        win._onScroll = (y) => {
            if (phase === 0 && y >= 400) {
                phase = 1;
                // Simulate Facebook DOM virtualization (removes p1 from DOM!) and slow spinner
                p1.remove();
                const spinner = el(doc, 'div', { role: 'progressbar' });
                main.appendChild(spinner);
                setTimeout(() => {
                    spinner.remove();
                    doc.documentElement.scrollHeight = 3200;
                    main.appendChild(makePost(3, 'Post #3 after spinner'));
                    main.appendChild(makePost(4, 'Post #4 final'));
                }, 120);
            }
        };

        const result = await api.start();
        assert.equal(result.posts.length, 4, 'Must remember Post #1 even after DOM virtualization removed it');
        assert.deepEqual(
            Array.from(result.posts, (p) => p.permalink),
            [
                'https://www.facebook.com/ScrollTestPage/posts/pfbid1',
                'https://www.facebook.com/ScrollTestPage/posts/pfbid2',
                'https://www.facebook.com/ScrollTestPage/posts/pfbid3',
                'https://www.facebook.com/ScrollTestPage/posts/pfbid4',
            ]
        );

        const csv = api._internals.buildCsvFromExport(result);
        assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
        assert.ok(csv.includes('"Post #1, ""quoted"", and\nmultiline"'), 'CSV must RFC-4180 escape quotes and newlines');
    });

    // 8. Re-mounted DOM node for an already-captured post skips duplicate comments/reactors work
    await test('extractSinglePost detects already-captured postId and skips redundant modal/comment work', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        api.config.actionDelayMs = 10;
        api.config.modalWaitTimeoutMs = 100;

        let reactorModalClicks = 0;
        function buildPostNode() {
            const p = el(doc, 'div', { role: 'article' }, [
                el(doc, 'h2', {}, [el(doc, 'a', { href: '/MyPage' }, ['MyPage'])]),
                el(doc, 'a', { href: '/MyPage/posts/pfbidDUPLICATE' }, ['5h']),
                el(doc, 'div', { 'data-ad-comet-preview': 'message' }, ['Same post content']),
                el(doc, 'div', {
                    role: 'button',
                    'aria-label': 'See who reacted to this',
                    onClick: () => { reactorModalClicks++; },
                }, ['4']),
            ]);
            return p;
        }

        const main = el(doc, 'div', { role: 'main' });
        const firstNode = buildPostNode();
        main.appendChild(firstNode);
        doc.body.appendChild(main);

        const first = await api._internals.extractSinglePost(firstNode, 1);
        api._internals.recordExtractedPost(first, firstNode);
        assert.equal(reactorModalClicks, 1);

        // Simulate React unmounting and mounting a fresh node for the exact same post
        const remountedNode = buildPostNode();
        main.appendChild(remountedNode);
        const second = await api._internals.extractSinglePost(remountedNode, 2);
        assert.equal(second._alreadyCaptured, true);
        assert.equal(reactorModalClicks, 1, 'Must NOT click reactions modal again for an already-captured post');
    });

    // 9. Post comments opening inside a modal dialog div[role="dialog"]
    await test('fetchPostComments handles comments opening inside a modal dialog and closes it cleanly', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        api.config.actionDelayMs = 10;
        api.config.networkIdleTimeoutMs = 500;

        const main = el(doc, 'div', { role: 'main' });
        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'h2', {}, [el(doc, 'a', { href: '/Page' }, ['Page'])]),
            el(doc, 'a', { href: '/Page/posts/pfbidMODAL1' }, ['1d']),
            el(doc, 'div', { 'data-ad-comet-preview': 'message' }, ['Post whose comments open in dialog']),
            el(doc, 'div', {
                role: 'button',
                onClick: () => {
                    const dialog = el(doc, 'div', { role: 'dialog' }, [
                        el(doc, 'div', { role: 'button', 'aria-label': 'Close', onClick: () => dialog.remove() }, ['Close']),
                        el(doc, 'div', { role: 'article', 'aria-label': 'Comment by Dana' }, [
                            el(doc, 'a', { href: '/dana' }, ['Dana']),
                            el(doc, 'a', { href: '/Page/posts/pfbidMODAL1?comment_id=m1' }, ['2h']),
                            el(doc, 'div', { dir: 'auto' }, ['Comment from modal!']),
                        ]),
                    ]);
                    doc.body.appendChild(dialog);
                },
            }, ['5 comments']),
        ]);

        main.appendChild(postEl);
        doc.body.appendChild(main);

        const data = await api._internals.extractSinglePost(postEl, 1);
        assert.equal(data.comments.length, 1);
        assert.equal(data.comments[0].authorName, 'Dana');
        assert.equal(data.comments[0].text, 'Comment from modal!');
        assert.equal(doc.querySelectorAll('[role="dialog"]').length, 0, 'Comments modal must close cleanly');
    });

    // 10. Regression test from live JSON: aria-posinset post wrapping post + sibling comment role="article"
    await test('findVisibleFeedPosts + extractSinglePost handles aria-posinset wrapping post & comment articles without misclassifying comments as posts', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        api.config.fetchReactors = false;
        api.config.actionDelayMs = 10;

        const main = el(doc, 'div', { role: 'main' });
        // Case A: aria-posinset wraps an inner post article + a comment article
        const pos1 = el(doc, 'div', { 'aria-posinset': '1', id: 'unit-1' }, [
            el(doc, 'div', { role: 'article' }, [
                el(doc, 'h2', {}, [el(doc, 'a', { href: '/profile.php?id=100084221133920' }, ['Nile Echo'])]),
                el(doc, 'a', { href: '/permalink.php?story_fbid=pfbidPOST1&id=100084221133920' }, ['3h']),
                el(doc, 'div', { 'data-ad-comet-preview': 'message' }, ['Actual post #1 text']),
                el(doc, 'div', { role: 'article', 'aria-label': 'Comment by Makuei Ayach' }, [
                    el(doc, 'a', { href: '/makuei.ayach?comment_id=c1' }, ['Makuei Ayach']),
                    el(doc, 'a', { href: '/permalink.php?story_fbid=pfbidPOST1&id=100084221133920&comment_id=c1' }, ['2h']),
                    el(doc, 'div', { dir: 'auto' }, ['Respect plesse']),
                    el(doc, 'div', { role: 'button' }, ['Reply']),
                ]),
            ]),
        ]);

        // Case B: standalone comment article NOT inside posinset (must be rejected)
        const strayComment = el(doc, 'div', { role: 'article', id: 'stray-comment', 'aria-label': 'Comment by Stray' }, [
            el(doc, 'a', { href: '/stray?comment_id=99' }, ['Stray']),
            el(doc, 'div', { dir: 'auto' }, ['Stray comment']),
            el(doc, 'div', { role: 'button' }, ['Reply']),
        ]);

        main.appendChild(pos1);
        main.appendChild(strayComment);
        doc.body.appendChild(main);

        const posts = api._internals.findVisibleFeedPosts(main);
        assert.deepEqual(Array.from(posts, (p) => p.getAttribute('id')), ['unit-1']);

        const extracted = await api._internals.extractSinglePost(posts[0], 1);
        assert.equal(extracted.author.name, 'Nile Echo');
        assert.equal(extracted.text, 'Actual post #1 text');
        assert.equal(extracted.comments.length, 1);
        assert.equal(extracted.comments[0].authorName, 'Makuei Ayach');
        assert.equal(extracted.comments[0].text, 'Respect plesse');
    });

    // 11. Page name ignores "(5) Facebook" and picks real page h1
    await test('extractPageName ignores "(5) Facebook" notification badge and navbar h1', () => {
        const doc = new MockDocument();
        doc.title = '(5) Facebook';
        doc.body.appendChild(el(doc, 'h1', {}, ['Facebook']));
        doc.body.appendChild(el(doc, 'div', { role: 'main' }, [el(doc, 'h1', {}, ['Nile Echo'])]));

        const { api } = loadExporterInSandbox(doc);
        assert.equal(api._internals.extractPageName(), 'Nile Echo');

        // Fallback when no non-Facebook h1 exists
        const doc2 = new MockDocument();
        doc2.title = '(12) Nile Echo | Facebook';
        const { api: api2 } = loadExporterInSandbox(doc2);
        assert.equal(api2._internals.extractPageName(), 'Nile Echo');
    });

    // 12. Video scrub progressbar does NOT trigger 45s spinner wait
    await test('isSpinnerVisible ignores video scrub bars and detects genuine indeterminate spinners', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        const main = el(doc, 'div', { role: 'main' });

        const videoProgress = el(doc, 'div', {
            role: 'progressbar',
            'aria-valuemin': '0',
            'aria-valuemax': '120',
            'aria-valuenow': '15',
        });
        main.appendChild(videoProgress);
        doc.body.appendChild(main);

        assert.equal(api._internals.isSpinnerVisible(main), false, 'Video scrub bar must NOT block scrolling');

        const realSpinner = el(doc, 'div', { role: 'progressbar', 'aria-valuetext': 'Loading...' });
        main.appendChild(realSpinner);
        assert.equal(api._internals.isSpinnerVisible(main), true, 'Indeterminate spinner must be detected');
    });

    // 13. Avatar filtering skips s40x40 <svg><image width="100%"> while keeping real photos
    await test('extractPostMediaAndLinks skips 40x40 SVG avatars and keeps real content photos', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);

        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'svg', { rect: { width: 40, height: 40 } }, [
                el(doc, 'image', {
                    width: '100%',
                    height: '100%',
                    href: 'https://scontent.fadd2-1.fna.fbcdn.net/avatar.jpg?ctp=s40x40',
                }),
            ]),
            el(doc, 'a', { href: '/photo/?fbid=1164095609741133' }, [
                el(doc, 'img', {
                    src: 'https://scontent.fadd2-1.fna.fbcdn.net/real_photo.jpg',
                    naturalWidth: 1080,
                    naturalHeight: 720,
                }),
            ]),
        ]);

        const { media } = api._internals.extractPostMediaAndLinks(postEl, '', '');
        assert.equal(media.images.length, 1);
        assert.equal(media.images[0].url, 'https://scontent.fadd2-1.fna.fbcdn.net/real_photo.jpg');
    });

    // 14. Page Transparency & Name History extraction from SSR JSON and modal lines
    await test('extractSsrJsonTransparency and parseTransparencyLines capture creation date and name changes', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);

        const mockHtml = `
      <html><body>
      <script type="application/json" data-sjs>
        {"require":[["Relay",{"page_id":"100084221133920","creation_time":1660000000,"history":["Page created - August 8, 2022","Page changed its name from Old News Desk to Nile Echo on May 14, 2024"]}]]}
      </script>
      </body></html>
    `;
        const ssr = api._internals.extractSsrJsonTransparency(mockHtml);
        assert.equal(ssr.pageId, '100084221133920');
        assert.ok(ssr.creationDate.includes('2022'));
        assert.equal(ssr.nameChanges.length, 1);
        assert.ok(ssr.nameChanges[0].includes('Old News Desk'));

        const parsed = api._internals.parseTransparencyLines(
            'Page transparency\nPage created - August 8, 2022\nHistory\nPage changed its name from Old News Desk to Nile Echo'
        );
        assert.ok(parsed.creationDate.includes('August 8, 2022'));
        assert.equal(parsed.nameChanges.length, 1);
    });

    // 15. Flex order and SVG <use> symbol resolution in getCleanVisibleText
    await test('getCleanVisibleText resolves CSS flex order and SVG <use> timestamp symbols', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);

        doc.body.appendChild(el(doc, 'text', { id: 'sym-ts' }, ['December 16 at 5:30 PM']));
        const flexTime = el(doc, 'span', { style: { display: 'flex' } }, [
            el(doc, 'span', { style: { order: '2' } }, ['h']),
            el(doc, 'span', { style: { order: '1' } }, ['4']),
            el(doc, 'svg', {}, [el(doc, 'use', { href: '#sym-ts' })]),
        ]);
        doc.body.appendChild(flexTime);

        const out = api._internals.getCleanVisibleText(flexTime);
        assert.equal(out, '4hDecember 16 at 5:30 PM');
    });

    // 16. display: contents visibility handling for modern Facebook wrappers
    await test('isElementVisible keeps display: contents feed wrappers with visible children', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);

        const wrapper = el(doc, 'div', { 'aria-posinset': '1', style: { display: 'contents' } }, [
            el(doc, 'div', {}, ['Visible post content']),
        ]);
        wrapper.offsetParent = null;
        wrapper.getClientRects = () => [];
        doc.body.appendChild(wrapper);

        assert.equal(api._internals.isElementVisible(wrapper), true);
    });

    // 17. Multi-word comment/reply expansion labels and aria-label comment counts
    await test('findCommentExpansionTrigger & label patterns match multi-word counts and aria-labels', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);

        assert.equal(api.config.labels.moreComments.test('View 10 more comments'), true);
        assert.equal(api.config.labels.moreComments.test('View 2 previous comments'), true);
        assert.equal(api.config.labels.moreReplies.test('View 5 more replies'), true);
        assert.equal(api.config.labels.moreReplies.test('View 1 reply'), true);

        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'div', { role: 'button', 'aria-label': '12 comments' }, ['12']),
        ]);
        doc.body.appendChild(postEl);

        const trigger = api._internals.findCommentExpansionTrigger(postEl);
        assert.ok(trigger, 'Must find comment trigger from aria-label="12 comments" when text is only "12"');
    });

    // 18. GraphQL / NDJSON ingestion enriches posts and recovers unrendered Page stories without duplicating
    await test('ingestSsrAndGraphqlText enriches multi-photo albums, breakdown, and merges unrendered Page stories', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);

        const ndjson = [
            'for (;;);',
            JSON.stringify({
                data: {
                    node: {
                        post_id: 'p100',
                        wwwURL: 'https://web.facebook.com/permalink.php?story_fbid=p100&id=100084221133920',
                        creation_time: 1700000000,
                        actors: [{ name: 'Nile Echo', url: 'https://web.facebook.com/profile.php?id=100084221133920' }],
                        message: { text: 'Full GraphQL post text' },
                        attachments: [{
                            all_subattachments: {
                                nodes: [
                                    { media: { image: { uri: 'https://scontent.xx.fbcdn.net/album1.jpg' } } },
                                    { media: { image: { uri: 'https://scontent.xx.fbcdn.net/album2.jpg' } } },
                                    { media: { playable_url_quality_hd: 'https://video.xx.fbcdn.net/hd.mp4' } },
                                ],
                            },
                        }],
                        feedback: {
                            reaction_count: { count: 42 },
                            comment_rendering_instance: { comments: { total_count: 7 } },
                            share_count: { count: 3 },
                            top_reactions: {
                                edges: [
                                    { node: { localized_name: 'Like' }, reaction_count: 30 },
                                    { node: { localized_name: 'Love' }, reaction_count: 12 },
                                ],
                            },
                        },
                    },
                },
            }),
        ].join('\n');

        api._internals.ingestSsrAndGraphqlText(ndjson);

        const enriched = api._internals.mergeGraphqlEnrichment(null, 'https://web.facebook.com/permalink.php?story_fbid=p100&id=100084221133920');
        assert.equal(enriched.mediaUrls.length, 2);
        assert.deepEqual(Array.from(enriched.videoUrls), ['https://video.xx.fbcdn.net/hd.mp4']);
        assert.equal(enriched.breakdown.Like, 30);
        assert.equal(enriched.breakdown.Love, 12);

        api._internals.mergeRemainingPageGraphqlStories({ pageId: '100084221133920', name: 'Nile Echo', url: 'https://web.facebook.com/profile.php?id=100084221133920' });
        const exported = api._internals.buildExportObject({ name: 'Nile Echo', pageId: '100084221133920' });
        assert.equal(exported.posts.length, 1);
        assert.equal(exported.posts[0].media.images.length, 2);
        assert.equal(exported.posts[0].reactionsSummary.breakdown.Love, 12);
    });

    // 19. Reactions modal tab headers breakdown extraction
    await test('extractModalReactionTabBreakdown captures reaction counts per tab', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);

        const dialog = el(doc, 'div', { role: 'dialog' }, [
            el(doc, 'div', { role: 'tab', 'aria-label': 'All 50' }, ['All 50']),
            el(doc, 'div', { role: 'tab', 'aria-label': 'Show 30 people who reacted with Like' }, ['30']),
            el(doc, 'div', { role: 'tab', 'aria-label': 'Show 15 people who reacted with Love' }, ['15']),
            el(doc, 'div', { role: 'tab', 'aria-label': 'Show 5 people who reacted with Haha' }, ['5']),
        ]);
        doc.body.appendChild(dialog);

        const breakdown = api._internals.extractModalReactionTabBreakdown(dialog);
        assert.deepEqual(
            Object.assign({}, breakdown),
            { All: '50', Like: '30', Love: '15', Haha: '5' }
        );
    });

    // 20. Year-by-Year Filters sweep reaches earliest account creation year even if infinite scroll stopped early
    await test('sweepHistoryByYearFilters iterates through all available years back to creation year', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        api.config.fetchComments = false;
        api.config.fetchReactors = false;
        api.config.fetchPageTransparency = false;
        api.config.fetchMediaTabs = false;
        api.config.sweepByYearFilters = true;
        api.config.autoDownloadOnFinish = false;
        api.config.saveBackupToIndexedDB = false;
        api.config.scrollStepDelayMs = 15;
        api.config.actionDelayMs = 15;
        api.config.networkIdleTimeoutMs = 300;
        api.config.maxEndOfFeedRetries = 1;

        const main = el(doc, 'div', { role: 'main' });
        main.appendChild(el(doc, 'h1', {}, ['Nile Echo']));

        const feedContainer = el(doc, 'div', { role: 'feed' });
        function addYearPost(yr, idSuffix, text) {
            feedContainer.appendChild(
                el(doc, 'div', { role: 'article', id: `yr-${yr}-${idSuffix}` }, [
                    el(doc, 'h2', {}, [el(doc, 'a', { href: '/NileEcho' }, ['Nile Echo'])]),
                    el(doc, 'a', { href: `/NileEcho/posts/pfbid_${yr}_${idSuffix}` }, [`Jan 1, ${yr}`]),
                    el(doc, 'div', { 'data-ad-comet-preview': 'message' }, [text]),
                ])
            );
        }

        // Initial feed only shows 2026 post (simulating infinite scroll stopping early)
        addYearPost('2026', '1', 'Latest 2026 post');

        let selectedYear = 'Year';
        const filtersBtn = el(doc, 'div', {
            role: 'button',
            onClick: () => {
                const dialog = el(doc, 'div', { role: 'dialog' });
                const combo = el(doc, 'div', {
                    role: 'combobox',
                    'aria-label': 'Year',
                    onClick: () => {
                        const lb = el(doc, 'div', { role: 'listbox' }, [
                            ...['2026', '2024', '2022'].map((yr) =>
                                el(doc, 'div', {
                                    role: 'option',
                                    onClick: () => {
                                        selectedYear = yr;
                                        combo.textContent = yr;
                                        lb.remove();
                                    },
                                }, [yr])
                            ),
                        ]);
                        doc.body.appendChild(lb);
                    },
                }, [selectedYear]);
                const doneBtn = el(doc, 'div', {
                    role: 'button',
                    onClick: () => {
                        dialog.remove();
                        feedContainer.childNodes = [];
                        if (selectedYear === '2026') addYearPost('2026', '1', 'Latest 2026 post');
                        if (selectedYear === '2024') addYearPost('2024', '1', 'Mid-history 2024 post');
                        if (selectedYear === '2022') addYearPost('2022', '1', 'First day created 2022 post');
                    },
                }, ['Done']);
                const closeBtn = el(doc, 'div', {
                    role: 'button',
                    'aria-label': 'Close',
                    onClick: () => dialog.remove(),
                }, ['Close']);
                dialog.appendChild(closeBtn);
                dialog.appendChild(combo);
                dialog.appendChild(doneBtn);
                doc.body.appendChild(dialog);
            },
        }, ['Filters']);

        main.appendChild(filtersBtn);
        main.appendChild(feedContainer);
        doc.body.appendChild(main);

        const exported = await api.start();
        assert.deepEqual(Array.from(exported.diagnostics.activeYears), ['2026', '2024', '2022']);
        assert.deepEqual(Array.from(exported.diagnostics.yearsSwept), ['2026', '2024', '2022']);
        assert.deepEqual(
            Array.from(exported.posts, (p) => p.text),
            ['Latest 2026 post', 'Mid-history 2024 post', 'First day created 2022 post']
        );
    });

    // 21. Profile transparency & Creation date + multi-name-change phrasing
    await test('parseTransparencyLines and extractSsrJsonTransparency detect Profile transparency and Creation date', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);

        const parsed = api._internals.parseTransparencyLines(
            'Profile transparency\nCreation date\nAugust 10, 2022\nHistory\nThis Page has had 2 name changes\nChanged name from Old Brand to Nile Echo on June 1, 2024'
        );
        assert.equal(parsed.creationDate, 'Creation date — August 10, 2022');
        assert.equal(parsed.nameChanges.length, 2);

        const ssrHtml = `<script type="application/json">{"data":{"msg":"Creation date: August 10, 2022","hist":"This Page has had 2 name changes"}}</script>`;
        const ssr = api._internals.extractSsrJsonTransparency(ssrHtml);
        assert.equal(ssr.creationDate, 'Creation date: August 10, 2022');
        assert.equal(ssr.nameChanges.length, 1);
    });

    // 22. Reactions summary & modal multi-trigger fallback (exact web.facebook.com DOM structure from Nile Echo export)
    await test('extractReactionsSummary + fetchPostReactors extract counts from sibling feedback row and fallback from non-button aria container to count button', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc, 'https://web.facebook.com/profile.php?id=100084221133920');
        api.config.actionDelayMs = 10;
        api.config.modalWaitTimeoutMs = 400;
        api.config.networkIdleTimeoutMs = 400;

        let nonButtonClicked = 0;
        const summaryRow = el(doc, 'div', {}, [
            el(doc, 'div', {}, [
                // Non-button container with empty text (common on web.facebook.com!)
                el(doc, 'span', {
                    'aria-label': 'See who reacted to this',
                    onClick: () => { nonButtonClicked++; },
                }, [
                    el(doc, 'span', { 'aria-label': 'Like: 900' }, []),
                    el(doc, 'span', { 'aria-label': 'Love: 200' }, []),
                ]),
                // Actual clickable count pill next to it
                el(doc, 'span', {
                    role: 'button',
                    onClick: () => {
                        const dialog = el(doc, 'div', { role: 'dialog' });
                        const tabs = el(doc, 'div', { role: 'tablist' }, [
                            el(doc, 'div', { role: 'tab', 'aria-selected': 'true', 'aria-label': 'All 1.1K' }, ['All 1.1K']),
                            el(doc, 'div', { role: 'tab', 'aria-label': 'Like 900' }, ['900']),
                            el(doc, 'div', { role: 'tab', 'aria-label': 'Love 200' }, ['200']),
                        ]);
                        // Nested avatar-only link (empty text) + separate name link inside deep listitem (6+ levels)
                        const row1 = el(doc, 'div', { role: 'listitem' }, [
                            el(doc, 'div', {}, [
                                el(doc, 'div', {}, [el(doc, 'a', { href: '/user.one' }, [el(doc, 'svg', {}, [])])]),
                                el(doc, 'div', {}, [el(doc, 'a', { href: '/user.one?ref=rx' }, ['User One'])]),
                                el(doc, 'img', { alt: 'Love', src: 'https://static.xx.fbcdn.net/love.png' }),
                            ]),
                        ]);
                        const row2 = el(doc, 'div', { role: 'listitem' }, [
                            el(doc, 'a', { href: '/profile.php?id=555' }, ['']),
                            el(doc, 'div', { dir: 'auto' }, ['User Two']),
                            el(doc, 'div', { 'aria-label': 'Haha' }, []),
                        ]);
                        const closeBtn = el(doc, 'div', { role: 'button', 'aria-label': 'Close', onClick: () => dialog.remove() }, ['Close']);
                        dialog.appendChild(closeBtn);
                        dialog.appendChild(tabs);
                        dialog.appendChild(row1);
                        dialog.appendChild(row2);
                        doc.body.appendChild(dialog);
                    },
                }, ['1.1K']),
            ]),
            el(doc, 'div', {}, [
                el(doc, 'div', { role: 'button' }, ['209']),
                el(doc, 'div', { role: 'button' }, ['90']),
            ]),
        ]);

        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'h2', {}, [el(doc, 'a', { href: '/profile.php?id=100084221133920' }, ['Nile Echo'])]),
            el(doc, 'div', { 'data-ad-comet-preview': 'message' }, ['Post with sibling metric bar']),
            summaryRow,
            el(doc, 'div', { role: 'toolbar' }, [
                el(doc, 'div', { role: 'button' }, ['Like']),
                el(doc, 'div', { role: 'button' }, ['Comment']),
                el(doc, 'div', { role: 'button' }, ['Share']),
            ]),
        ]);
        doc.body.appendChild(el(doc, 'div', { role: 'main' }, [postEl]));

        const summary = api._internals.extractReactionsSummary(postEl, null);
        assert.equal(summary.totalText, '1.1K');
        assert.equal(summary.commentsCountText, '209 comments');
        assert.equal(summary.sharesCountText, '90 shares');
        assert.equal(summary.breakdown.Like, '900');
        assert.equal(summary.breakdown.Love, '200');

        const reactors = await api._internals.fetchPostReactors(postEl, '#1', summary, null);
        assert.equal(nonButtonClicked, 0, 'Must prefer clickable role="button" over bare aria container');
        assert.equal(reactors.length, 2);
        assert.deepEqual(
            reactors.map((r) => [r.name, r.profileUrl, r.reactionType]),
            [
                ['User One', 'https://web.facebook.com/user.one', 'Love'],
                ['User Two', 'https://web.facebook.com/profile.php?id=555', 'Haha'],
            ]
        );
        assert.equal(doc.querySelectorAll('[role="dialog"]').length, 0);
    });

    // 23. GraphQL reactor capture + per-tab modal fallback
    await test('GraphQL reactor edges & per-tab fallback extract reactors when All tab DOM is empty', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        api.config.actionDelayMs = 10;
        api.config.modalWaitTimeoutMs = 400;
        api.config.networkIdleTimeoutMs = 400;

        api._internals.ingestSsrAndGraphqlText(
            JSON.stringify({
                data: {
                    node: {
                        post_id: 'rxpost1',
                        wwwURL: 'https://www.facebook.com/Page/posts/rxpost1',
                        feedback: {
                            reactors: {
                                edges: [
                                    { feedback_reaction_type: 'CARE', node: { __typename: 'User', id: '901', name: 'GraphQL Reactor', url: 'https://www.facebook.com/gql.user' } },
                                ],
                            },
                        },
                    },
                },
            })
        );

        const enriched = api._internals.mergeGraphqlEnrichment(null, 'https://www.facebook.com/Page/posts/rxpost1');
        assert.equal(enriched.reactors.length, 1);
        assert.equal(enriched.reactors[0].name, 'GraphQL Reactor');
        assert.equal(enriched.reactors[0].reactionType, 'Care');

        // Also verify per-tab fallback when All tab DOM has 0 items but Love tab renders rows
        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'div', {
                role: 'button',
                'aria-label': 'See who reacted to this',
                onClick: () => {
                    const dialog = el(doc, 'div', { role: 'dialog' });
                    const listArea = el(doc, 'div', {});
                    const allTab = el(doc, 'div', { role: 'tab', 'aria-selected': 'true', 'aria-label': 'All 1' }, ['All 1']);
                    const loveTab = el(doc, 'div', {
                        role: 'tab',
                        'aria-label': 'Love 1',
                        onClick: () => {
                            loveTab.setAttribute('aria-selected', 'true');
                            allTab.setAttribute('aria-selected', 'false');
                            listArea.appendChild(
                                el(doc, 'div', { role: 'listitem' }, [
                                    el(doc, 'a', { href: '/tab.lover' }, ['Tab Lover']),
                                ])
                            );
                        },
                    }, ['1']);
                    dialog.appendChild(el(doc, 'div', { role: 'button', 'aria-label': 'Close', onClick: () => dialog.remove() }, ['Close']));
                    dialog.appendChild(el(doc, 'div', { role: 'tablist' }, [allTab, loveTab]));
                    dialog.appendChild(listArea);
                    doc.body.appendChild(dialog);
                },
            }, ['1']),
        ]);
        doc.body.appendChild(postEl);

        api.config.visitReactionTabs = true;
        const tabReactors = await api._internals.fetchPostReactors(postEl, '#2', {}, null);
        assert.equal(tabReactors.length, 1);
        assert.equal(tabReactors[0].name, 'Tab Lover');
        assert.equal(tabReactors[0].reactionType, 'Love');
    });

    // 24. Anti-obfuscation Combining Grapheme Joiner (\u034f), clip rect, and top: 3em decoy stripping
    await test('getCleanVisibleText strips U+034F CGJ obfuscation and clip/top:3em decoy timestamp spans', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        const { getCleanVisibleText } = api._internals;

        const ts = el(doc, 'span', {}, [
            '3\u034Fh\u034F',
            el(doc, 'span', { style: { position: 'absolute', top: '3em' } }, ['990iht8lS']),
            el(doc, 'span', { style: { clip: 'rect(0px, 0px, 0px, 0px)' } }, ['HIDDENCLIP']),
        ]);
        assert.equal(getCleanVisibleText(ts), '3h');
    });

    // 25. Canonical Page URL recovery from permalink.php & navigation guard on nested <a href> buttons
    await test('resolveCanonicalPageUrl & buildPageSubUrls recover profile.php?id=... from permalink.php and block nested navigating anchors', () => {
        const doc = new MockDocument();
        const permalinkUrl = 'https://web.facebook.com/permalink.php?story_fbid=pfbid123&id=100084221133920';
        const { api } = loadExporterInSandbox(doc, permalinkUrl);
        const { isSinglePostViewUrl, resolveCanonicalPageUrl, buildPageSubUrls, isSafeNavigationlessButton } = api._internals;

        assert.equal(isSinglePostViewUrl(permalinkUrl), true);
        const canonical = resolveCanonicalPageUrl({ url: permalinkUrl, pageId: '100084221133920' });
        assert.equal(canonical, 'https://web.facebook.com/profile.php?id=100084221133920');

        const subUrls = buildPageSubUrls({ url: permalinkUrl, pageId: '100084221133920' });
        assert.ok(subUrls.includes('https://web.facebook.com/profile.php?id=100084221133920&sk=about_profile_transparency'));
        assert.equal(subUrls.some((u) => u.includes('permalink.php/')), false);

        // Button wrapped inside navigating <a> must be blocked by isSafeNavigationlessButton
        const nestedBtn = el(doc, 'span', { role: 'button' }, ['12 comments']);
        el(doc, 'a', { href: '/permalink.php?story_fbid=pfbid123&id=100084221133920' }, [nestedBtn]);
        assert.equal(isSafeNavigationlessButton(nestedBtn), false);
    });

    // 26. Value-before-label Transparency, adminLocations, and analyzeAdminIndicators suggestions
    await test('parseTransparencyLines & analyzeAdminIndicators extract admin clues and investigation suggestions accurately', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        const { parseTransparencyLines, analyzeAdminIndicators } = api._internals;

        const t = parseTransparencyLines(
            'Page transparency\nAugust 10, 2022\nCreation date\nPrimary country/region location of people who manage this Page\nSouth Sudan (2)\nPage is managed by\nExample Media Group'
        );
        assert.equal(t.creationDate, 'Creation date — August 10, 2022');
        assert.ok(t.adminLocations.includes('South Sudan (2)'));
        assert.ok(t.managedBy.includes('Example Media Group'));

        const report = analyzeAdminIndicators({
            pageInfo: {
                name: 'Nile Echo',
                pageId: '100084221133920',
                url: 'https://web.facebook.com/profile.php?id=100084221133920',
                stats: ['11K followers'],
                introText: 'Contact: news@nileecho.example',
                transparency: {
                    creationDate: t.creationDate,
                    nameChanges: ['Changed name from Old Echo to Nile Echo'],
                    adminLocations: t.adminLocations,
                    managedBy: t.managedBy,
                },
                aboutSections: [],
            },
            summary: { totalPosts: 3, totalComments: 2, totalReactors: 2 },
            diagnostics: { startedOnSinglePost: true },
            posts: [
                {
                    index: 1,
                    permalink: 'https://web.facebook.com/p1',
                    author: { name: 'Nile Echo' },
                    utime: '1700000010',
                    text: 'WARNING: official public notice https://example.org/alert',
                    allDisplayedText: 'Nile Echo\nAI content\nWARNING',
                    links: [{ url: 'https://example.org/alert' }],
                    comments: [
                        { authorName: 'Moses', authorUrl: 'https://web.facebook.com/moses', timestamp: '1d', commentUrl: 'https://web.facebook.com/c1', text: 'I think Simon Dee might be the Admin of this page.', replies: [] },
                        { authorName: 'Moses', authorUrl: 'https://web.facebook.com/moses', timestamp: '1d', commentUrl: 'https://web.facebook.com/c2', text: 'Checking again', replies: [] },
                    ],
                    reactors: [{ name: 'Alice', profileUrl: 'https://web.facebook.com/alice', reactionType: 'Like' }],
                },
                {
                    index: 2,
                    permalink: 'https://web.facebook.com/p2',
                    author: { name: 'Nile Echo' },
                    utime: '1700000020',
                    text: 'Part 2 follow-up',
                    links: [],
                    comments: [],
                    reactors: [{ name: 'Alice', profileUrl: 'https://web.facebook.com/alice', reactionType: 'Love' }],
                },
                {
                    index: 3,
                    permalink: 'https://web.facebook.com/p3',
                    author: { name: 'Nile Echo' },
                    utime: '1700000030',
                    text: 'Part 3 follow-up',
                    links: [],
                    comments: [],
                    reactors: [],
                },
            ],
        });

        assert.deepEqual(report.contactAndInfrastructureClues.emails, ['news@nileecho.example']);
        assert.deepEqual(report.contactAndInfrastructureClues.externalDomains, ['example.org']);
        assert.equal(report.thirdPartyAdminMentions.length, 1);
        assert.equal(report.editorialAndOperationalSignals.officialAnnouncementsCount, 1);
        assert.equal(report.editorialAndOperationalSignals.aiLabeledPostsCount, 1);
        assert.equal(report.editorialAndOperationalSignals.synchronizedPublishingBursts.length, 1);
        assert.equal(report.behavioralEngagementLeaders.repeatCommenters[0].name, 'Moses');
        assert.equal(report.behavioralEngagementLeaders.repeatReactors[0].name, 'Alice');
        assert.ok(report.suggestions.some((s) => s.includes('main Page feed')));
        assert.ok(report.suggestions.some((s) => s.includes('South Sudan (2)')));
    });

    // 27. GraphQL reactor isolation: actors/viewer/top_reactions do not pollute reactors; recentReactors requires opened modal
    await test('GraphQL reactor ingestion isolates reactors from actors/viewer/top_reactions and gates recentReactors on opened modal', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        api.config.actionDelayMs = 10;
        api.config.modalWaitTimeoutMs = 120;
        api.config.networkIdleTimeoutMs = 120;

        api._internals.ingestSsrAndGraphqlText(
            JSON.stringify({
                data: {
                    viewer_actor: { __typename: 'User', id: '999', name: 'Teddy Hule', url: 'https://web.facebook.com/teddy.hule' },
                    node: {
                        __typename: 'Story',
                        post_id: '777001',
                        wwwURL: 'https://web.facebook.com/permalink.php?story_fbid=777001&id=100084221133920',
                        creation_time: 1734000000,
                        message: { text: 'Story without reactor list yet' },
                        actors: [{ __typename: 'Page', id: '100084221133920', name: 'Nile Echo', url: 'https://web.facebook.com/profile.php?id=100084221133920' }],
                        feedback: {
                            reaction_count: { count: 13 },
                            top_reactions: {
                                edges: [
                                    { reaction_count: 11, node: { id: '1635855486666999', localized_name: 'Like', reaction_type: 'LIKE' } },
                                ],
                            },
                        },
                    },
                    unrelated_reactors: {
                        reactors: {
                            edges: [
                                { feedback_reaction_type: 'LIKE', node: { __typename: 'User', id: '888', name: 'Modal Leak Candidate', url: 'https://web.facebook.com/leak' } },
                            ],
                        },
                    },
                },
            })
        );

        const enriched = api._internals.mergeGraphqlEnrichment(
            null,
            'https://web.facebook.com/permalink.php?story_fbid=777001&id=100084221133920'
        );
        assert.equal(enriched.reactors.length, 0, 'actors, viewer_actor, and top_reactions must NOT pollute story reactors');

        // Trigger fails to open dialog -> recentReactors must NOT leak onto post
        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'span', { role: 'button', 'aria-label': 'See who reacted to this' }, ['13']),
        ]);
        doc.body.appendChild(el(doc, 'div', { role: 'main' }, [postEl]));
        const reactors = await api._internals.fetchPostReactors(postEl, '#1', { reactionCountNumeric: 13 }, null);
        assert.equal(reactors.length, 0, 'recentReactors must not be attached when no dialog opened');
    });

    // 28. Modal scroller selection + scroll event / scrollIntoView pagination + per-tab reactionType stamping
    await test('fetchPostReactors skips overflow:hidden parent, dispatches scroll+scrollIntoView, and stamps reactionType from per-reaction tabs', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc, 'https://web.facebook.com/profile.php?id=100084221133920');
        api.config.actionDelayMs = 15;
        api.config.modalWaitTimeoutMs = 300;
        api.config.networkIdleTimeoutMs = 300;

        let activeTab = 'All';
        let scrollEventSeen = false;
        let lastRowScrolledIntoView = false;

        const outerClippedWrapper = el(doc, 'div', {
            style: { overflowY: 'hidden' },
            scrollHeight: 900,
            clientHeight: 300,
        });
        const listScroller = el(doc, 'div', {
            style: { overflowY: 'auto' },
            scrollHeight: 700,
            clientHeight: 300,
        });

        const renderTabRows = (tabName) => {
            activeTab = tabName;
            listScroller.childNodes = [];
            if (tabName === 'All') {
                // Notice: All-tab renders 2 rows WITHOUT reactionType labels, and appends row3 after scroll event
                const r1 = el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/user.a' }, ['Alice A'])]);
                const r2 = el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/user.b' }, ['Bob B'])]);
                r2.scrollIntoView = () => { lastRowScrolledIntoView = true; };
                listScroller.appendChild(r1);
                listScroller.appendChild(r2);
            } else if (tabName === 'Like') {
                listScroller.appendChild(el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/user.a' }, ['Alice A'])]));
            } else if (tabName === 'Sad') {
                listScroller.appendChild(el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/user.b' }, ['Bob B'])]));
                listScroller.appendChild(el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/user.c' }, ['Charlie C'])]));
            }
        };

        listScroller.addEventListener('scroll', () => {
            scrollEventSeen = true;
            if (activeTab === 'All' && listScroller.childNodes.length === 2) {
                const r3 = el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/user.d' }, ['Diana D'])]);
                r3.scrollIntoView = () => { lastRowScrolledIntoView = true; };
                listScroller.appendChild(r3);
                listScroller.scrollHeight = 900;
            }
        });

        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'span', {
                role: 'button',
                'aria-label': 'All reactions: 4',
                onClick: () => {
                    const allTab = el(doc, 'div', { role: 'tab', 'aria-selected': 'true', 'aria-label': 'All 4' }, ['All 4']);
                    const likeTab = el(doc, 'div', {
                        role: 'tab',
                        'aria-label': 'Show 2 people who reacted with Like',
                        onClick: () => {
                            likeTab.setAttribute('aria-selected', 'true');
                            renderTabRows('Like');
                        },
                    }, ['2']);
                    const sadTab = el(doc, 'div', {
                        role: 'tab',
                        'aria-label': 'Show 2 people who reacted with Sad',
                        onClick: () => {
                            sadTab.setAttribute('aria-selected', 'true');
                            renderTabRows('Sad');
                        },
                    }, ['2']);
                    renderTabRows('All');
                    outerClippedWrapper.appendChild(listScroller);
                    const dialog = el(doc, 'div', { role: 'dialog' }, [
                        el(doc, 'div', { role: 'button', 'aria-label': 'Close', onClick: () => dialog.remove() }, ['Close']),
                        el(doc, 'div', { role: 'tablist' }, [allTab, likeTab, sadTab]),
                        outerClippedWrapper,
                    ]);
                    doc.body.appendChild(dialog);
                },
            }, ['4']),
        ]);
        doc.body.appendChild(el(doc, 'div', { role: 'main' }, [postEl]));

        api.config.visitReactionTabs = true;
        const reactors = await api._internals.fetchPostReactors(postEl, '#1', { reactionCountNumeric: 4 }, null);
        assert.equal(scrollEventSeen, true, 'Modal scroller must receive scroll event');
        assert.equal(lastRowScrolledIntoView, true, 'Modal pagination must call lastRow.scrollIntoView');

        const byName = new Map(reactors.map((r) => [r.name, r.reactionType]));
        assert.equal(byName.get('Alice A'), 'Like');
        assert.equal(byName.get('Bob B'), 'Sad');
        assert.equal(byName.get('Charlie C'), 'Sad');
        assert.equal(byName.get('Diana D'), '', 'Paginated 4th row from All tab must be collected even past initial view');
    });

    // 29. Page name rejects stat links ("11K followers"), buildExportObject overrides bad name, findPageNavTab finds About link without role="tab"
    await test('extractPageName skips "11K followers", buildExportObject falls back cleanly, and findPageNavTab discovers About links', () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc, 'https://web.facebook.com/profile.php?id=100084221133920');

        const followersLink = el(doc, 'a', { href: '/profile.php?id=100084221133920&sk=followers' }, ['11K followers']);
        const aboutLink = el(doc, 'a', { href: '/profile.php?id=100084221133920&sk=directory_contact_info' }, ['About']);
        const main = el(doc, 'div', { role: 'main' }, [followersLink, aboutLink]);
        doc.body.appendChild(main);

        const extractedName = api._internals.extractPageName();
        assert.notEqual(extractedName, '11K followers', 'Must never accept follower count string as Page name');

        assert.equal(api._internals.isInvalidPageNameText('11K followers'), true);
        assert.equal(api._internals.findPageNavTab(/^about$/i), aboutLink, 'Must discover About link without role="tab"');

        api._internals.ingestSsrAndGraphqlText(
            JSON.stringify({
                data: {
                    page_id: '100084221133920',
                    actors: [{ __typename: 'Page', id: '100084221133920', name: 'Nile Echo', url: 'https://web.facebook.com/profile.php?id=100084221133920' }],
                    wwwURL: 'https://web.facebook.com/permalink.php?story_fbid=101&id=100084221133920',
                    creation_time: 1734000000,
                    message: { text: 'Page name fallback post' },
                },
            })
        );
        const exported = api._internals.buildExportObject({ name: '11K followers', pageId: '100084221133920', stats: [] });
        assert.equal(exported.pageInfo.name, 'Nile Echo');
    });

    // 30. Cross-key GraphQL story matching (byMediaId + normalized byTextSnippet) deduplicates DOM /photo vs /permalink.php, plus top:3em decoy stripping
    await test('Cross-key GraphQL indexing prevents DOM /photo vs /permalink.php duplicates and strips top:3em relative decoys', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc, 'https://web.facebook.com/profile.php?id=100084221133920');
        api.config.fetchComments = false;
        api.config.fetchReactors = false;

        const storyMsg = 'Line one headline\n\nLine two body text for matching';
        api._internals.ingestSsrAndGraphqlText(
            JSON.stringify({
                data: {
                    node: {
                        __typename: 'Story',
                        post_id: '1164097176407643',
                        wwwURL: 'https://web.facebook.com/permalink.php?story_fbid=pfbid02SameStory&id=100084221133920',
                        creation_time: 1765900000,
                        message: { text: storyMsg },
                        actors: [{ __typename: 'Page', id: '100084221133920', name: 'Nile Echo', url: 'https://web.facebook.com/profile.php?id=100084221133920' }],
                        attachments: [
                            { media: { __typename: 'Photo', id: '1164095609741133', image: { uri: 'https://scontent.xx.fbcdn.net/photo-full.jpg' } } },
                        ],
                    },
                },
            })
        );

        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'h2', {}, [el(doc, 'a', { href: '/profile.php?id=100084221133920' }, ['Nile Echo'])]),
            el(doc, 'span', {}, [
                el(doc, 'span', {}, ['2d']),
                el(doc, 'span', { style: { position: 'relative', top: '3em' } }, ['5m5l0uut4768S2cpions']),
            ]),
            el(doc, 'div', { 'data-ad-comet-preview': 'message' }, ['Line one headline\nLine two body text for matching']),
            el(doc, 'a', { href: '/photo/?fbid=1164095609741133&set=a.167028199447884' }, [
                el(doc, 'img', { src: 'https://scontent.xx.fbcdn.net/photo-full.jpg', naturalWidth: 960, naturalHeight: 720 }),
            ]),
        ]);
        doc.body.appendChild(el(doc, 'div', { role: 'main' }, [postEl]));

        const postData = await api._internals.extractSinglePost(postEl, 1);
        api._internals.recordExtractedPost(postData, postEl);
        api._internals.mergeRemainingPageGraphqlStories({
            pageId: '100084221133920',
            name: 'Nile Echo',
            url: 'https://web.facebook.com/profile.php?id=100084221133920',
        });

        const exported = api._internals.buildExportObject({ pageId: '100084221133920', name: 'Nile Echo' });
        assert.equal(exported.posts.length, 1, 'Must deduplicate GraphQL permalink.php story matched to DOM /photo card');
        assert.ok(exported.posts[0].timestampIso.startsWith('2025-12-'), 'Must inherit timestampIso via byMediaId match');
        assert.equal(exported.posts[0].allDisplayedText.includes('5m5l0uut'), false, 'Must strip relative top:3em decoy text');
    });

    // 31. role="link" and sibling summary triggers + parseCompactNumber numeric counts
    await test('findReactorModalTriggers discovers role="link" and multi-div sibling summary pills and parseCompactNumber parses counts', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc, 'https://web.facebook.com/profile.php?id=100084221133920');
        api.config.actionDelayMs = 10;
        api.config.modalWaitTimeoutMs = 200;
        api.config.networkIdleTimeoutMs = 200;

        assert.equal(api._internals.parseCompactNumber('13'), 13);
        assert.equal(api._internals.parseCompactNumber('1.1K'), 1100);
        assert.equal(api._internals.parseCompactNumber('Teddy Hule and 12 others'), 13);

        const summaryBar = el(doc, 'div', {}, [
            el(doc, 'div', {}, [
                el(doc, 'span', {}, [el(doc, 'img', { alt: 'Like', src: 'https://static.xx.fbcdn.net/like.png' })]),
                el(doc, 'div', {}, [
                    el(doc, 'span', {
                        role: 'link',
                        onClick: () => {
                            const dlg = el(doc, 'div', { role: 'dialog' }, [
                                el(doc, 'div', { role: 'button', 'aria-label': 'Close', onClick: () => dlg.remove() }, ['Close']),
                                el(doc, 'div', { role: 'listitem' }, [
                                    el(doc, 'a', { href: '/teddy' }, ['Teddy Hule']),
                                    el(doc, 'img', { alt: 'Like', src: 'https://static.xx.fbcdn.net/like.png' }),
                                ]),
                            ]);
                            doc.body.appendChild(dlg);
                        },
                    }, ['Teddy Hule and 12 others']),
                ]),
            ]),
            el(doc, 'div', {}, [
                el(doc, 'span', { role: 'button' }, ['4 comments']),
            ]),
        ]);
        const postEl = el(doc, 'div', { role: 'article' }, [
            summaryBar,
            el(doc, 'div', { role: 'toolbar' }, [
                el(doc, 'div', { role: 'button' }, ['Like']),
                el(doc, 'div', { role: 'button' }, ['Comment']),
            ]),
        ]);
        doc.body.appendChild(el(doc, 'div', { role: 'main' }, [postEl]));

        const summary = api._internals.extractReactionsSummary(postEl, null);
        assert.equal(summary.reactionCountNumeric, 13);
        assert.equal(summary.commentCountNumeric, 4);

        const reactors = await api._internals.fetchPostReactors(postEl, '#1', summary, null);
        assert.equal(reactors.length, 1);
        assert.equal(reactors[0].name, 'Teddy Hule');
        assert.equal(reactors[0].reactionType, 'Like');
    });

    // 32. Icon-only per-reaction tabs + visible tabpanel scoping + modal "See more" button pagination + scroll reset
    await test('Icon-only reaction tabs, visible tabpanel scoping, and modal See more button capture complete typed reactors', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc, 'https://web.facebook.com/profile.php?id=100084221133920');
        api.config.actionDelayMs = 10;
        api.config.modalWaitTimeoutMs = 250;
        api.config.networkIdleTimeoutMs = 250;

        const sadTabEl = el(doc, 'div', { role: 'tab' }, [
            el(doc, 'img', { alt: 'Sad', src: 'https://static.xx.fbcdn.net/sad.png' }),
            el(doc, 'span', {}, ['1']),
        ]);
        const tabInfo = api._internals.getReactionTabInfo(sadTabEl);
        assert.equal(tabInfo.isAll, false);
        assert.equal(tabInfo.reactionType, 'Sad');
        assert.equal(tabInfo.countText, '1');

        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'span', {
                role: 'button',
                'aria-label': 'See who reacted to this',
                onClick: () => {
                    const allPanel = el(doc, 'div', { role: 'tabpanel' });
                    const scrollerAll = el(doc, 'div', { style: { overflowY: 'auto' }, scrollHeight: 500, clientHeight: 200 });
                    scrollerAll.scrollTop = 120;
                    scrollerAll.appendChild(el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/u1' }, ['User One'])]));
                    const seeMore = el(doc, 'div', {
                        role: 'button',
                        onClick: () => {
                            seeMore.remove();
                            scrollerAll.appendChild(el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/u2' }, ['User Two'])]));
                        },
                    }, ['See more']);
                    scrollerAll.appendChild(seeMore);
                    allPanel.appendChild(scrollerAll);

                    const sadPanel = el(doc, 'div', { role: 'tabpanel', style: { display: 'none' } }, [
                        el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/u2' }, ['User Two'])]),
                    ]);
                    const likePanel = el(doc, 'div', { role: 'tabpanel', style: { display: 'none' } }, [
                        el(doc, 'div', { role: 'listitem' }, [el(doc, 'a', { href: '/u1' }, ['User One'])]),
                    ]);

                    const allTab = el(doc, 'div', { role: 'tab', 'aria-selected': 'true' }, ['All 2']);
                    const likeTabBtn = el(doc, 'div', {
                        role: 'tab',
                        onClick: () => {
                            allTab.setAttribute('aria-selected', 'false');
                            likeTabBtn.setAttribute('aria-selected', 'true');
                            sadTabBtn.setAttribute('aria-selected', 'false');
                            allPanel.style.display = 'none';
                            sadPanel.style.display = 'none';
                            likePanel.style.display = 'block';
                        },
                    }, [el(doc, 'img', { alt: 'Like', src: 'https://static.xx.fbcdn.net/like.png' }), el(doc, 'span', {}, ['1'])]);
                    const sadTabBtn = el(doc, 'div', {
                        role: 'tab',
                        onClick: () => {
                            allTab.setAttribute('aria-selected', 'false');
                            likeTabBtn.setAttribute('aria-selected', 'false');
                            sadTabBtn.setAttribute('aria-selected', 'true');
                            allPanel.style.display = 'none';
                            likePanel.style.display = 'none';
                            sadPanel.style.display = 'block';
                        },
                    }, [el(doc, 'img', { alt: 'Sad', src: 'https://static.xx.fbcdn.net/sad.png' }), el(doc, 'span', {}, ['1'])]);

                    const dlg = el(doc, 'div', { role: 'dialog' }, [
                        el(doc, 'div', { role: 'button', 'aria-label': 'Close', onClick: () => dlg.remove() }, ['Close']),
                        el(doc, 'div', { role: 'tablist' }, [allTab, likeTabBtn, sadTabBtn]),
                        allPanel,
                        likePanel,
                        sadPanel,
                    ]);
                    doc.body.appendChild(dlg);
                },
            }, ['2']),
        ]);
        doc.body.appendChild(el(doc, 'div', { role: 'main' }, [postEl]));

        const summary = api._internals.extractReactionsSummary(postEl, null);
        api.config.visitReactionTabs = true;
        const reactors = await api._internals.fetchPostReactors(postEl, '#1', summary, null);
        const byName = new Map(reactors.map((r) => [r.name, r.reactionType]));
        assert.equal(byName.size, 2);
        assert.equal(byName.get('User One'), 'Like', 'Visible panel scoping must prevent Sad tab from mistagging hidden User One');
        assert.equal(byName.get('User Two'), 'Sad', 'Modal See more + icon-only Sad tab must capture User Two cleanly');
    });

    // 33. Reactions collected before comment expansion mutates/detaches card + verbose comment reaction counts
    await test('extractSinglePost extracts reactors before comment expansion and captures comment reaction counts', async () => {
        const doc = new MockDocument();
        const { api } = loadExporterInSandbox(doc);
        api.config.actionDelayMs = 10;
        api.config.modalWaitTimeoutMs = 200;
        api.config.networkIdleTimeoutMs = 200;

        let rxTriggerBtn;
        const commentTrigger = el(doc, 'div', {
            role: 'button',
            onClick: () => {
                // Simulate real Facebook re-render detaching the inline reaction trigger when comment modal/drawer opens
                rxTriggerBtn.remove();
                postEl.appendChild(
                    el(doc, 'div', { role: 'article', 'aria-label': 'Comment by Sam' }, [
                        el(doc, 'a', { href: '/sam' }, ['Sam']),
                        el(doc, 'a', { href: '/Page/posts/p1?comment_id=c99' }, ['5m']),
                        el(doc, 'div', { dir: 'auto' }, ['Important update']),
                        el(doc, 'span', { role: 'button', 'aria-label': '4 reactions; see who reacted to this' }, ['4']),
                    ])
                );
            },
        }, ['1 comment']);

        rxTriggerBtn = el(doc, 'div', {
            role: 'button',
            'aria-label': 'See who reacted to this',
            onClick: () => {
                const dlg = el(doc, 'div', { role: 'dialog' }, [
                    el(doc, 'div', { role: 'button', 'aria-label': 'Close', onClick: () => dlg.remove() }, ['Close']),
                    el(doc, 'div', { role: 'listitem' }, [
                        el(doc, 'a', { href: '/first.reactor' }, ['First Reactor']),
                        el(doc, 'img', { alt: 'Love', src: 'https://static.xx.fbcdn.net/love.png' }),
                    ]),
                ]);
                doc.body.appendChild(dlg);
            },
        }, ['1']);

        const postEl = el(doc, 'div', { role: 'article' }, [
            el(doc, 'h2', {}, [el(doc, 'a', { href: '/Page' }, ['Test Page'])]),
            el(doc, 'a', { href: '/Page/posts/p1' }, ['1h']),
            el(doc, 'div', { 'data-ad-comet-preview': 'message' }, ['Post with comment mutation']),
            rxTriggerBtn,
            commentTrigger,
        ]);
        doc.body.appendChild(el(doc, 'div', { role: 'main' }, [postEl]));

        const postData = await api._internals.extractSinglePost(postEl, 1);
        assert.equal(postData.reactors.length, 1, 'Reactors must be collected before comment expansion mutates/detaches post DOM');
        assert.equal(postData.reactors[0].name, 'First Reactor');
        assert.equal(postData.reactors[0].reactionType, 'Love');
        assert.equal(postData.comments.length, 1);
        assert.equal(postData.comments[0].reactionsCountText, '4');
    });

    // 34. DOM-first buildPageSubUrls eliminates speculative 404 probes, respects Group paths, and parses multi-line adminLocations
    await test('buildPageSubUrls skips speculative directory_contact_and_basic_info 404s and parses split adminLocations', () => {
        const pageUrl = 'https://web.facebook.com/profile.php?id=100084221133920';
        const doc = new MockDocument();
        doc.body.appendChild(
            el(doc, 'div', { role: 'navigation' }, [
                el(doc, 'a', { href: '/profile.php?id=100084221133920&sk=directory_contact_info' }, ['About']),
                el(doc, 'a', { href: '/profile.php?id=999999999&sk=about_profile_transparency' }, ['Other Page']),
            ])
        );
        const { api } = loadExporterInSandbox(doc, pageUrl);
        const { buildPageSubUrls, parseTransparencyLines } = api._internals;

        const subUrls = buildPageSubUrls({ url: pageUrl, pageId: '100084221133920' });
        assert.equal(subUrls.some((u) => u.includes('directory_contact_and_basic_info')), false, 'Must not probe bogus 404 sk=directory_contact_and_basic_info');
        assert.equal(subUrls.some((u) => u.includes('id=999999999')), false, 'Must ignore other-page transparency links');
        assert.ok(subUrls.includes('https://web.facebook.com/profile.php?id=100084221133920&sk=directory_contact_info'), 'Must keep real DOM-discovered directory_contact_info URL');
        assert.ok(subUrls.includes('https://web.facebook.com/profile.php?id=100084221133920&sk=about_profile_transparency'));

        const groupDoc = new MockDocument();
        const { api: groupApi } = loadExporterInSandbox(groupDoc, 'https://web.facebook.com/groups/1242600677718007');
        const groupSubUrls = groupApi._internals.buildPageSubUrls({ url: 'https://web.facebook.com/groups/1242600677718007', pageId: '' });
        assert.ok(groupSubUrls.includes('https://web.facebook.com/groups/1242600677718007/about'));
        assert.equal(groupSubUrls.some((u) => u.includes('about_profile_transparency')), false, 'Groups must not probe Page-only about_profile_transparency route');

        const t = parseTransparencyLines(
            'People who manage this Page\nPrimary country/region location of people who manage this Page includes:\nCountry/region\nNumber of accounts\nSouth Sudan\n2\nUganda\n1\nPage is not currently running ads'
        );
        assert.ok(t.adminLocations.includes('South Sudan (2)'), `Expected paired South Sudan (2), got ${JSON.stringify(t.adminLocations)}`);
        assert.ok(t.adminLocations.includes('Uganda (1)'), `Expected paired Uganda (1), got ${JSON.stringify(t.adminLocations)}`);
    });

    console.log(`\nAll ${passed} tests passed!`);
}

runTests().catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});