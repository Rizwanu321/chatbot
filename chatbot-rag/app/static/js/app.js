// Simple single-workspace UI. No login, tokens, or user accounts.
// Security note: All dynamic content uses textContent / safe DOM nodes (never untrusted innerHTML).

const $ = id => document.getElementById(id);

const RECENT_KEY = 'rizai_recent_conversations';
let conversationId = sessionStorage.getItem('rizai_conversation_id') || crypto.randomUUID();
sessionStorage.setItem('rizai_conversation_id', conversationId);
let isSending = false;
let toastTimer = null;

// ============================================================================
// Toast & API Helpers
// ============================================================================

function toast(msg, variant = 'info') {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (variant !== 'info' ? ' ' + variant : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        el.classList.remove('show');
    }, 3800);
}

async function api(path, options = {}) {
    const res = await fetch(path, {
        ...options,
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    let data = {};
    try {
        data = await res.json();
    } catch (_) {
        data = {};
    }
    if (!res.ok) throw Error(data.detail || `Request failed (${res.status})`);
    return data;
}

// ============================================================================
// Mobile Sidebar Drawer
// ============================================================================

function setSidebarOpen(open) {
    $('sidebar').classList.toggle('open', open);
    $('sidebarBackdrop').classList.toggle('open', open);
}

$('openSidebar').onclick = () => setSidebarOpen(true);
$('closeSidebar').onclick = () => setSidebarOpen(false);
$('sidebarBackdrop').onclick = () => setSidebarOpen(false);

// ============================================================================
// Navigation & Views
// ============================================================================

const VIEW_META = {
    chat: {
        crumb: 'WORKSPACE / KNOWLEDGE',
        heading: "Ask your organization's knowledge"
    },
    docs: {
        crumb: 'WORKSPACE / LIBRARY',
        heading: 'Document management'
    },
    approval: {
        crumb: 'WORKSPACE / GOVERNANCE',
        heading: 'Approval requests'
    },
    admin: {
        crumb: 'WORKSPACE / TELEMETRY',
        heading: 'Operational overview'
    }
};

function view(name) {
    ['chat', 'docs', 'approval', 'admin'].forEach(x => {
        $(x + 'View').classList.toggle('hidden', x !== name);
        $(x + 'Tab').classList.toggle('active', x === name);
    });
    $('crumb').textContent = VIEW_META[name].crumb;
    $('heading').textContent = VIEW_META[name].heading;
    setSidebarOpen(false);

    if (name === 'docs') loadDocs();
    if (name === 'admin') loadMetrics();
    if (name === 'approval') loadApprovals();
    if (name === 'chat') $('question').focus();
}

$('chatTab').onclick = () => view('chat');
$('docsTab').onclick = () => view('docs');
$('approvalTab').onclick = () => view('approval');
$('adminTab').onclick = () => view('admin');
$('refreshApprovals').onclick = loadApprovals;
$('refreshDocs').onclick = loadDocs;
$('refreshMetrics').onclick = loadMetrics;

// ============================================================================
// Recent Conversations (Sidebar History)
// ============================================================================

function getRecentConversations() {
    try {
        const raw = localStorage.getItem(RECENT_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

function saveRecentConversation(id, title) {
    const list = getRecentConversations().filter(item => item.id !== id);
    list.unshift({
        id,
        title: title.slice(0, 60),
        updatedAt: Date.now()
    });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 15)));
    renderConversationList();
}

function renderConversationList() {
    const root = $('conversationList');
    const items = getRecentConversations();
    root.replaceChildren();

    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'history-empty';
        empty.textContent = 'No recent conversations yet';
        root.append(empty);
        return;
    }

    for (const item of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'history-item' + (item.id === conversationId ? ' active' : '');

        const label = document.createElement('span');
        label.className = 'history-item-title';
        label.textContent = item.title;

        btn.append(label);
        btn.onclick = () => loadConversation(item.id);
        root.append(btn);
    }
}

async function loadConversation(id) {
    conversationId = id;
    sessionStorage.setItem('rizai_conversation_id', conversationId);
    view('chat');
    renderConversationList();

    const messagesRoot = $('messages');
    messagesRoot.replaceChildren();
    syncHeroVisibility();

    try {
        const data = await api(`/api/conversations/${encodeURIComponent(id)}/messages`);
        const msgs = Array.isArray(data.messages) ? data.messages : [];
        if (msgs.length) {
            for (const m of msgs) {
                addMessage(m.content, m.role === 'user' ? 'user' : 'assistant', [], {
                    timestamp: m.created_at
                });
            }
        }
        syncHeroVisibility();
    } catch (e) {
        toast(`Could not load conversation: ${e.message}`, 'error');
    }
}

function startNewConversation() {
    conversationId = crypto.randomUUID();
    sessionStorage.setItem('rizai_conversation_id', conversationId);
    $('messages').replaceChildren();
    syncHeroVisibility();
    renderConversationList();
    view('chat');
    toast('Started a new conversation');
}

$('newChat').onclick = startNewConversation;

// ============================================================================
// Chat UI: Hero, Messages, Citations, Composer
// ============================================================================

function syncHeroVisibility() {
    const hasMessages = $('messages').children.length > 0;
    $('chatHero').classList.toggle('hidden', hasMessages);
}

function scrollChatToBottom(smooth = true) {
    const scroller = $('chatScroll');
    scroller.scrollTo({
        top: scroller.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto'
    });
}

function createAssistantAvatar() {
    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar assistant';
    avatar.setAttribute('aria-hidden', 'true');

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');

    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z');
    path.setAttribute('fill', 'currentColor');

    svg.append(path);
    avatar.append(svg);
    return avatar;
}

function formatTime(value) {
    const date = value ? new Date(value) : new Date();
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function addThinkingMessage() {
    const row = document.createElement('div');
    row.className = 'message-row assistant';

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';

    const thinking = document.createElement('div');
    thinking.className = 'thinking';

    const dots = document.createElement('span');
    dots.className = 'thinking-dots';
    dots.append(document.createElement('span'), document.createElement('span'), document.createElement('span'));

    const text = document.createElement('span');
    text.textContent = 'Searching approved documents...';

    thinking.append(dots, text);
    bubble.append(thinking);
    row.append(createAssistantAvatar(), bubble);
    $('messages').append(row);
    syncHeroVisibility();
    scrollChatToBottom();
    return row;
}

function addMessage(content, kind, sources = [], opts = {}) {
    const row = document.createElement('div');
    row.className = 'message-row ' + kind;

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble' + (opts.error ? ' error' : '');

    if (kind === 'user') {
        bubble.textContent = content;
        row.append(bubble);
    } else {
        const meta = document.createElement('div');
        meta.className = 'message-meta';

        const author = document.createElement('span');
        author.className = 'message-author';
        author.textContent = 'Riz AI';

        const time = document.createElement('span');
        time.textContent = formatTime(opts.timestamp);

        meta.append(author, time);

        const body = document.createElement('div');
        body.className = 'message-body';
        body.textContent = content;

        bubble.append(meta, body);

        if (opts.status === 'pending_approval') {
            const callout = document.createElement('div');
            callout.className = 'callout callout-warn';

            const label = document.createElement('span');
            label.textContent = 'Administrator approval is required before any action can proceed.';

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn-secondary';
            btn.textContent = 'Review in Approvals →';
            btn.onclick = () => view('approval');

            callout.append(label, btn);
            bubble.append(callout);
        } else if (opts.status === 'guardrail_blocked') {
            const callout = document.createElement('div');
            callout.className = 'callout callout-danger';
            callout.textContent = 'Blocked by sensitive-data output guardrail.';
            bubble.append(callout);
        }

        if (Array.isArray(sources) && sources.length) {
            const wrap = document.createElement('div');
            wrap.className = 'sources';

            const label = document.createElement('div');
            label.className = 'sources-label';
            label.textContent = `Evidence (${sources.length})`;
            wrap.append(label);

            sources.forEach(s => {
                const details = document.createElement('details');
                details.className = 'source-item';

                const summary = document.createElement('summary');

                const idx = document.createElement('span');
                idx.className = 'source-index';
                idx.textContent = `[${s.index}]`;

                const title = document.createElement('span');
                title.className = 'source-title';
                title.textContent = s.title || 'Untitled document';

                const page = document.createElement('span');
                page.className = 'source-page';
                page.textContent = `p. ${s.page}`;

                summary.append(idx, title, page);

                const excerpt = document.createElement('p');
                excerpt.className = 'source-excerpt';
                excerpt.textContent = s.excerpt || '';

                details.append(summary, excerpt);
                wrap.append(details);
            });

            bubble.append(wrap);
        }

        if (!opts.error) {
            const actions = document.createElement('div');
            actions.className = 'msg-actions';

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'msg-action-btn';
            copyBtn.textContent = 'Copy';
            copyBtn.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(content);
                    copyBtn.textContent = 'Copied';
                    copyBtn.classList.add('active');
                    setTimeout(() => {
                        copyBtn.textContent = 'Copy';
                        copyBtn.classList.remove('active');
                    }, 1800);
                } catch (_) {
                    toast('Clipboard unavailable', 'error');
                }
            };
            actions.append(copyBtn);

            if (Array.isArray(sources) && sources.length) {
                const upBtn = document.createElement('button');
                upBtn.type = 'button';
                upBtn.className = 'msg-action-btn';
                upBtn.textContent = '👍 Helpful';

                const downBtn = document.createElement('button');
                downBtn.type = 'button';
                downBtn.className = 'msg-action-btn';
                downBtn.textContent = '👎 Not helpful';

                const sendFeedback = async (rating, activeBtn, otherBtn) => {
                    try {
                        await api('/api/feedback', {
                            method: 'POST',
                            body: JSON.stringify({ rating })
                        });
                        activeBtn.classList.add('active');
                        otherBtn.classList.remove('active');
                        toast('Feedback saved', 'success');
                    } catch (e) {
                        toast(e.message, 'error');
                    }
                };

                upBtn.onclick = () => sendFeedback(1, upBtn, downBtn);
                downBtn.onclick = () => sendFeedback(-1, downBtn, upBtn);
                actions.append(upBtn, downBtn);
            }

            bubble.append(actions);
        }

        row.append(createAssistantAvatar(), bubble);
    }

    $('messages').append(row);
    syncHeroVisibility();
    scrollChatToBottom();
    return row;
}

// Auto-resize composer textarea & handle Enter / Shift+Enter
const questionEl = $('question');

function resizeComposer() {
    questionEl.style.height = 'auto';
    questionEl.style.height = Math.min(questionEl.scrollHeight, 180) + 'px';
}

questionEl.addEventListener('input', resizeComposer);
questionEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        $('chatForm').requestSubmit();
    }
});

$('chatForm').onsubmit = async e => {
    e.preventDefault();
    if (isSending) return;

    const q = questionEl.value.trim();
    if (!q) return;

    isSending = true;
    $('sendBtn').disabled = true;

    addMessage(q, 'user');
    questionEl.value = '';
    resizeComposer();

    const loadingRow = addThinkingMessage();

    try {
        const r = await api('/api/chat', {
            method: 'POST',
            body: JSON.stringify({ question: q, conversation_id: conversationId })
        });
        loadingRow.remove();

        if (r.conversation_id) {
            conversationId = r.conversation_id;
            sessionStorage.setItem('rizai_conversation_id', conversationId);
        }
        saveRecentConversation(conversationId, q);

        addMessage(r.answer, 'assistant', r.sources || [], {
            status: r.status
        });
    } catch (err) {
        loadingRow.remove();
        addMessage(err.message || 'Unable to complete request.', 'assistant', [], { error: true });
    } finally {
        isSending = false;
        $('sendBtn').disabled = false;
        questionEl.focus();
    }
};

document.querySelectorAll('[data-q]').forEach(btn => {
    btn.onclick = () => {
        questionEl.value = btn.dataset.q;
        resizeComposer();
        questionEl.focus();
    };
});

// ============================================================================
// Documents Management & Drag-and-Drop Upload
// ============================================================================

const fileInput = $('file');
const dropzone = $('dropzone');

function updateSelectedFileLabel() {
    const f = fileInput.files[0];
    if (f) {
        const kb = (f.size / 1024).toFixed(1);
        $('fileLabel').textContent = `${f.name} (${kb} KB)`;
    } else {
        $('fileLabel').textContent = 'Click to choose a document or drag and drop';
    }
}

fileInput.addEventListener('change', updateSelectedFileLabel);

['dragenter', 'dragover'].forEach(ev => {
    dropzone.addEventListener(ev, e => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });
});

['dragleave', 'drop'].forEach(ev => {
    dropzone.addEventListener(ev, e => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
    });
});

dropzone.addEventListener('drop', e => {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        fileInput.files = e.dataTransfer.files;
        updateSelectedFileLabel();
    }
});

async function loadDocs() {
    const root = $('docs');
    $('docsCount').textContent = 'Loading...';
    try {
        const r = await api('/api/documents');
        const docs = Array.isArray(r.documents) ? r.documents : [];
        $('docsCount').textContent = `${docs.length} document${docs.length === 1 ? '' : 's'}`;

        const badge = $('docsBadge');
        badge.textContent = String(docs.length);
        badge.classList.toggle('hidden', docs.length === 0);

        root.replaceChildren();
        if (!docs.length) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = 'No documents uploaded yet. Upload a PDF, DOCX, TXT, or Markdown file above to get started.';
            root.append(empty);
            return;
        }

        for (const d of docs) {
            const row = document.createElement('div');
            row.className = 'doc-row';

            const main = document.createElement('div');
            main.className = 'doc-main';

            const ext = document.createElement('span');
            ext.className = 'doc-ext';
            const parts = String(d.title || '').split('.');
            ext.textContent = parts.length > 1 ? parts.pop().slice(0, 4) : 'DOC';

            const info = document.createElement('div');
            info.className = 'doc-info';

            const title = document.createElement('div');
            title.className = 'doc-title';
            title.textContent = d.title;

            const sub = document.createElement('div');
            sub.className = 'doc-sub';
            const created = d.created_at ? new Date(d.created_at).toLocaleString() : '';
            sub.textContent = `Version ${d.current_version}` + (created ? ` · ${created}` : '');

            info.append(title, sub);
            main.append(ext, info);

            const status = document.createElement('span');
            status.className = 'status-badge ' + String(d.status || '').toLowerCase();
            status.textContent = d.status || 'unknown';

            row.append(main, status);
            root.append(row);
        }
    } catch (e) {
        $('docsCount').textContent = 'Error';
        root.replaceChildren();
        const err = document.createElement('div');
        err.className = 'empty-state';
        err.textContent = e.message;
        root.append(err);
    }
}

$('uploadForm').onsubmit = async e => {
    e.preventDefault();
    const f = fileInput.files[0];
    if (!f) {
        toast('Please choose a file first', 'error');
        return;
    }
    if (f.size > 10485760) {
        toast('Maximum file size is 10 MB', 'error');
        return;
    }

    const uploadBtn = $('uploadBtn');
    uploadBtn.disabled = true;
    uploadBtn.textContent = 'Uploading...';

    try {
        const r = await api('/api/documents/uploads', {
            method: 'POST',
            body: JSON.stringify({ filename: f.name })
        });
        const up = await fetch(r.upload_url, {
            method: 'PUT',
            headers: r.headers,
            body: f
        });
        if (!up.ok) throw Error('S3 upload failed');

        uploadBtn.textContent = 'Indexing...';
        toast('Uploaded to S3. Processing document now...');

        await api('/api/documents/complete', {
            method: 'POST',
            body: JSON.stringify({ document_id: r.document_id })
        });
        toast('Document indexed in Pinecone!', 'success');
        fileInput.value = '';
        updateSelectedFileLabel();
        await loadDocs();
    } catch (err) {
        toast(err.message, 'error');
    } finally {
        uploadBtn.disabled = false;
        uploadBtn.textContent = 'Upload & Index';
    }
};

// ============================================================================
// Admin Approvals Workflow
// ============================================================================

async function loadApprovals() {
    const root = $('approvalList');
    root.replaceChildren();
    const loading = document.createElement('div');
    loading.className = 'empty-state';
    loading.textContent = 'Loading approvals...';
    root.append(loading);

    try {
        const response = await api('/api/approvals');
        if (!Array.isArray(response.approvals)) {
            throw Error('Unexpected API response: approvals list missing');
        }
        const approvals = response.approvals;
        const pending = approvals.filter(a => String(a.status).trim().toLowerCase() === 'pending').length;

        const badge = $('approvalsBadge');
        badge.textContent = String(pending);
        badge.classList.toggle('hidden', pending === 0);

        $('approvalSummary').textContent = `${pending} pending · ${approvals.length} total (most recent 100)`;
        root.replaceChildren();

        if (!approvals.length) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = 'No approval requests yet. Try asking the chatbot to delete or export a document.';
            root.append(empty);
            return;
        }

        for (const a of approvals) {
            const card = document.createElement('article');
            card.className = 'approval-card';

            const header = document.createElement('div');
            header.className = 'approval-header';

            const title = document.createElement('strong');
            title.textContent = a.question;

            const statusKey = String(a.status || '').trim().toLowerCase();
            const badgeEl = document.createElement('span');
            badgeEl.className = 'status-badge ' + statusKey;
            badgeEl.textContent = a.status;

            header.append(title, badgeEl);
            card.append(header);

            const meta = document.createElement('p');
            meta.className = 'approval-meta';
            meta.textContent = `Requested by ${a.requester} · ${new Date(a.created_at).toLocaleString()}`;
            card.append(meta);

            if (statusKey === 'pending') {
                const actions = document.createElement('div');
                actions.className = 'approval-actions';

                for (const [label, approve] of [['Approve', true], ['Reject', false]]) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.textContent = label;
                    button.className = approve ? 'approve-button' : 'reject-button';
                    button.onclick = async () => {
                        const decision = approve ? 'approve' : 'reject';
                        if (!confirm(`Are you sure you want to ${decision} this request? This records a decision only and does not execute the requested action.`)) {
                            return;
                        }
                        button.disabled = true;
                        try {
                            const r = await api(`/api/approvals/${encodeURIComponent(a.id)}/decision`, {
                                method: 'POST',
                                body: JSON.stringify({ approve })
                            });
                            toast(`Request ${r.status}. No action executed.`, 'success');
                            await loadApprovals();
                        } catch (e) {
                            toast(e.message, 'error');
                            button.disabled = false;
                        }
                    };
                    actions.append(button);
                }
                card.append(actions);
            } else {
                const info = document.createElement('p');
                info.className = 'approval-meta';
                const reviewedAt = a.reviewed_at ? new Date(a.reviewed_at).toLocaleString() : '';
                info.textContent = `Reviewed by ${a.reviewer || 'unknown'}${reviewedAt ? ' · ' + reviewedAt : ''} · No action executed`;
                card.append(info);
            }

            root.append(card);
        }
    } catch (e) {
        root.replaceChildren();
        const err = document.createElement('div');
        err.className = 'empty-state';
        err.textContent = `Unable to load approvals: ${e.message}. Check /api/approvals and your Uvicorn terminal.`;
        root.append(err);
        console.error('Approvals loading failed:', e);
    }
}

// ============================================================================
// Metrics & Guardrails Overview
// ============================================================================

function makeKpiCard(label, value, sub) {
    const card = document.createElement('div');
    card.className = 'kpi-card';

    const lbl = document.createElement('div');
    lbl.className = 'kpi-label';
    lbl.textContent = label;

    const val = document.createElement('div');
    val.className = 'kpi-value';
    val.textContent = String(value);

    const subEl = document.createElement('div');
    subEl.className = 'kpi-sub';
    subEl.textContent = sub;

    card.append(lbl, val, subEl);
    return card;
}

async function loadMetrics() {
    const cardsRoot = $('metricsCards');
    try {
        const [m, g] = await Promise.all([
            api('/api/admin/metrics'),
            api('/api/admin/guardrails')
        ]);

        $('metrics').textContent = JSON.stringify(m, null, 2);
        $('guardrailMetrics').textContent = JSON.stringify(g, null, 2);

        const docs = Array.isArray(m.documents) ? m.documents : [];
        const totalDocs = docs.reduce((sum, d) => sum + Number(d.total || 0), 0);
        const readyDocs = docs.filter(d => d.status === 'ready').reduce((sum, d) => sum + Number(d.total || 0), 0);

        const fb = Array.isArray(m.feedback) ? m.feedback : [];
        const posFb = fb.filter(f => Number(f.rating) > 0).reduce((sum, f) => sum + Number(f.total || 0), 0);
        const negFb = fb.filter(f => Number(f.rating) < 0).reduce((sum, f) => sum + Number(f.total || 0), 0);

        const events = Array.isArray(g.events) ? g.events : [];
        const totalBlocks = events.reduce((sum, ev) => sum + Number(ev.total || 0), 0);

        cardsRoot.replaceChildren(
            makeKpiCard('Indexed documents', readyDocs, `${totalDocs} total in workspace`),
            makeKpiCard('Helpful feedback', posFb, `${negFb} negative ratings`),
            makeKpiCard('Guardrail blocks', totalBlocks, `Mode: ${g.mode || 'deterministic'}`)
        );
    } catch (e) {
        $('metrics').textContent = e.message;
        cardsRoot.replaceChildren();
    }
}

// ============================================================================
// Initial Boot
// ============================================================================

renderConversationList();
syncHeroVisibility();
