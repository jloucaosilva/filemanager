console.log("version: 1.4.3");

const express = require('express');
const fs = require('fs');
const path = require('path');
const { marked } = require('marked');
const sanitizeHtml = require('sanitize-html');
const cors = require('cors');
const multer = require('multer');
const http = require('http');
const { WebSocketServer } = require('ws');
const chokidar = require('chokidar');

const app = express();
const server = http.createServer(app);
const PORT = process.env.UPLOAD_PORT;
const UPLOAD_DIR = process.env.UPLOAD_DIR;
const BASE_PATH = '';
const UPLOAD_LISTEN_ON = process.env.UPLOAD_LISTEN_ON;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve frontend and static files
app.get(`${BASE_PATH}/`, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.use(BASE_PATH, express.static(path.join(__dirname, 'public')));
app.use(BASE_PATH, express.static(UPLOAD_DIR));

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// Multer setup
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dest = req.body.destination || '';
        const safeDest = path.join(
            UPLOAD_DIR,
            path.normalize(dest).replace(/^(\.\.(\/|\\|$))+/, '')
        );
        fs.mkdirSync(safeDest, { recursive: true });
        cb(null, safeDest);
    },
    filename: (req, file, cb) => {
        const dest = req.body.destination || '';
        const safeDest = path.join(
            UPLOAD_DIR,
            path.normalize(dest).replace(/^(\.\.(\/|\\|$))+/, '')
        );

        const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
        let filename = original;
        let counter = 1;

        while (fs.existsSync(path.join(safeDest, filename))) {
            const ext = path.extname(original);
            const base = path.basename(original, ext);
            filename = `${base} (${counter})${ext}`;
            counter++;
        }

        cb(null, filename);
    }
});
const upload = multer({ storage });

// ---------------------------------------------------------------------------
// Resumable chunked uploads
//
// The client splits each file into fixed-size chunks and POSTs them (raw
// body) to /upload/chunk, in any order and possibly in parallel, from the page
// or from a Background Fetch run by the service worker. Each chunk is written
// at its offset into UPLOAD_DIR/.uploads/<id>.part; when every chunk is in, the
// server moves the file to its destination. GET /upload/status says which
// chunks are already in, so an interrupted upload resumes where it stopped.
// ---------------------------------------------------------------------------
const PARTIAL_DIR = path.join(UPLOAD_DIR, '.uploads');
const PARTIAL_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const MAX_CHUNK_SIZE = 64 * 1024 * 1024;
fs.mkdirSync(PARTIAL_DIR, { recursive: true });

const uploads = new Map();   // id -> meta (kept in memory, mirrored to <id>.json)
const completed = new Map(); // id -> { path, at }: late/duplicate chunks of finished uploads

function safeJoin(base, rel) {
    const target = path.resolve(base, '.' + path.sep + (rel || ''));
    const root = path.resolve(base);
    if (target !== root && !target.startsWith(root + path.sep)) return null;
    return target;
}

function cleanFileName(name) {
    const base = path.basename(String(name || '').replace(/\\/g, '/'));
    const cleaned = base.replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
    return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'file';
}

function uniqueTarget(dir, name) {
    const ext = path.extname(name);
    const base = path.basename(name, ext);
    let candidate = name;
    let counter = 1;
    while (fs.existsSync(path.join(dir, candidate))) {
        candidate = `${base} (${counter})${ext}`;
        counter++;
    }
    return path.join(dir, candidate);
}

const metaPath = id => path.join(PARTIAL_DIR, `${id}.json`);
const partPath = id => path.join(PARTIAL_DIR, `${id}.part`);

function loadMeta(id) {
    if (uploads.has(id)) return uploads.get(id);
    try {
        const meta = JSON.parse(fs.readFileSync(metaPath(id), 'utf8'));
        meta.received = new Set(meta.received);
        meta.writing = new Set();
        uploads.set(id, meta);
        return meta;
    } catch {
        return null;
    }
}

function saveMeta(meta) {
    const { writing, received, ...rest } = meta;
    fs.writeFileSync(metaPath(meta.id), JSON.stringify({ ...rest, received: [...received] }));
}

function finalizeUpload(meta) {
    const destDir = safeJoin(UPLOAD_DIR, meta.destination);
    fs.mkdirSync(destDir, { recursive: true });
    const target = uniqueTarget(destDir, meta.name);
    fs.renameSync(partPath(meta.id), target);
    fs.rmSync(metaPath(meta.id), { force: true });
    uploads.delete(meta.id);
    completed.set(meta.id, { path: path.relative(UPLOAD_DIR, target).replace(/\\/g, '/'), at: Date.now() });
    meta.done = path.relative(UPLOAD_DIR, target).replace(/\\/g, '/');
    console.log('[upload] Completed:', meta.done, `(${meta.size} bytes)`);
    return meta.done;
}

function cleanupPartials() {
    const now = Date.now();
    for (const [id, c] of completed) if (now - c.at > 24 * 3600 * 1000) completed.delete(id);
    try {
        for (const f of fs.readdirSync(PARTIAL_DIR)) {
            const full = path.join(PARTIAL_DIR, f);
            if (now - fs.statSync(full).mtimeMs > PARTIAL_MAX_AGE_MS) {
                fs.rmSync(full, { force: true });
                uploads.delete(f.replace(/\.(part|json)$/, ''));
            }
        }
    } catch (err) {
        console.error('[upload] cleanup failed:', err.message);
    }
}
cleanupPartials();
setInterval(cleanupPartials, 6 * 3600 * 1000).unref();

// Read and discard a request body, then answer (answering early drops the connection).
function drainThen(req, fn) {
    req.on('end', fn);
    req.on('error', () => {});
    req.resume();
}

const ID_RE = /^[a-z0-9-]{8,80}$/;

// Which chunks of an upload the server already has
app.get(`${BASE_PATH}/upload/status`, (req, res) => {
    const id = String(req.query.id || '');
    if (!ID_RE.test(id)) return res.status(400).json({ error: 'bad id' });
    if (completed.has(id)) return res.json({ received: [], done: completed.get(id).path });
    const meta = loadMeta(id);
    res.set('Cache-Control', 'no-store');
    res.json({ received: meta ? [...meta.received] : [], bytes: meta ? bytesReceived(meta) : 0 });
});

function bytesReceived(meta) {
    let bytes = 0;
    for (const i of meta.received) bytes += i === meta.total - 1 ? meta.size - i * meta.chunkSize : meta.chunkSize;
    return bytes;
}

// Unfinished uploads, so the page can show them (and resume them) after being reopened
app.get(`${BASE_PATH}/upload/pending`, (req, res) => {
    const list = [];
    let files = [];
    try { files = fs.readdirSync(PARTIAL_DIR).filter(f => f.endsWith('.json')); } catch {}
    for (const f of files) {
        const id = f.slice(0, -5);
        if (!ID_RE.test(id) || completed.has(id)) continue;
        const meta = loadMeta(id);
        if (!meta) continue;
        let updated = meta.created;
        try { updated = fs.statSync(metaPath(id)).mtimeMs; } catch {}
        list.push({
            id, name: meta.name, destination: meta.destination, size: meta.size,
            received: bytesReceived(meta), chunks: meta.received.size, total: meta.total,
            writing: meta.writing.size, updated
        });
    }
    list.sort((a, b) => b.updated - a.updated);
    res.set('Cache-Control', 'no-store').json(list);
});

// Throw away an unfinished upload
app.delete(`${BASE_PATH}/upload/pending`, (req, res) => {
    const id = String(req.query.id || '');
    if (!ID_RE.test(id)) return res.status(400).json({ error: 'bad id' });
    uploads.delete(id);
    fs.rmSync(partPath(id), { force: true });
    fs.rmSync(metaPath(id), { force: true });
    console.log('[upload] Discarded:', id);
    res.json({ ok: true });
});

// One chunk: POST /upload/chunk?id=&index=&chunkSize=&size=&name=&destination=
app.post(`${BASE_PATH}/upload/chunk`, (req, res) => {
    const q = req.query;
    const id = String(q.id || '');
    const index = Number(q.index);
    const chunkSize = Number(q.chunkSize);
    const size = Number(q.size);
    if (!ID_RE.test(id) || !Number.isInteger(index) || index < 0 ||
        !Number.isInteger(chunkSize) || chunkSize <= 0 || chunkSize > MAX_CHUNK_SIZE ||
        !Number.isInteger(size) || size < 0) {
        return res.status(400).json({ error: 'bad parameters' });
    }
    const total = Math.max(1, Math.ceil(size / chunkSize));
    if (index >= total) return res.status(400).json({ error: 'bad index' });
    if (completed.has(id)) {
        return drainThen(req, () => res.json({ ok: true, duplicate: true, done: completed.get(id).path }));
    }

    let meta = loadMeta(id);
    if (!meta) {
        const destination = String(q.destination || '');
        if (!safeJoin(UPLOAD_DIR, destination)) return res.status(400).json({ error: 'bad destination' });
        meta = {
            id, size, chunkSize, total, destination,
            name: cleanFileName(q.name),
            received: new Set(), writing: new Set(), created: Date.now()
        };
        fs.closeSync(fs.openSync(partPath(id), 'a'));
        uploads.set(id, meta);
        saveMeta(meta);
    } else if (meta.size !== size || meta.chunkSize !== chunkSize) {
        return res.status(409).json({ error: 'upload parameters changed' });
    }

    if (meta.received.has(index)) {
        return drainThen(req, () => res.json({ ok: true, duplicate: true, received: meta.received.size, total: meta.total }));
    }
    if (meta.writing.has(index)) {
        // Another request is still writing this chunk (maybe a stalled one): let the client retry later
        return drainThen(req, () => res.status(503).json({ error: 'chunk in progress' }));
    }

    const expected = index === total - 1 ? size - index * chunkSize : chunkSize;
    meta.writing.add(index);
    let written = 0;
    let failed = false;
    const out = fs.createWriteStream(partPath(id), { flags: 'r+', start: index * chunkSize });

    const fail = (status, msg) => {
        if (failed) return;
        failed = true;
        meta.writing.delete(index);
        out.destroy();
        if (!res.headersSent) res.status(status).json({ error: msg });
    };

    req.on('data', buf => {
        written += buf.length;
        if (written > expected) {
            fail(400, 'chunk too large');
            req.destroy();
        }
    });
    req.on('aborted', () => fail(499, 'aborted'));
    req.on('error', () => fail(499, 'aborted'));
    out.on('error', err => fail(500, err.message));
    out.on('finish', () => {
        if (failed) return;
        meta.writing.delete(index);
        if (written !== expected) return res.status(400).json({ error: `incomplete chunk (${written}/${expected})` });
        meta.received.add(index);
        try {
            let done = null;
            if (meta.received.size === meta.total && !meta.done) done = finalizeUpload(meta);
            else saveMeta(meta);
            res.json({ ok: true, received: meta.received.size, total: meta.total, done });
        } catch (err) {
            console.error('[upload] finalize failed:', err);
            res.status(500).json({ error: err.message });
        }
    });
    req.pipe(out);
});

// Upload endpoint (single request, multipart; kept for older clients)
app.post(`${BASE_PATH}/upload`, upload.array('files'), (req, res) => {
    console.log('[upload] Received:', req.files.map(f => f.originalname));
    res.send('Files uploaded successfully');
});

// Markdown preview endpoint — renders and sanitizes server-side
app.get(`${BASE_PATH}/preview`, (req, res) => {
    const relPath = req.query.path;
    if (!relPath) return res.status(400).send('Missing path');
    if (!relPath.endsWith('.md')) return res.status(400).send('Not a markdown file');

    const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.join(UPLOAD_DIR, safePath);

    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
        return res.status(404).send('File not found');
    }

    const text = fs.readFileSync(fullPath, 'utf8');
    const html = marked.parse(text);
    res.send(sanitizeHtml(html, {
        allowedTags: sanitizeHtml.defaults.allowedTags.concat(['h1', 'h2', 'h3', 'img']),
        allowedAttributes: { ...sanitizeHtml.defaults.allowedAttributes, img: ['src', 'alt'] }
    }));
});

// Download endpoint
app.get(`${BASE_PATH}/download`, (req, res) => {
    const relPath = req.query.path;
    if (!relPath) return res.status(400).send('Missing path');

    const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.join(UPLOAD_DIR, safePath);

    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        res.download(fullPath);
    } else {
        res.status(404).send('File not found');
    }
});

// Tree view endpoint (files before folders)
app.get(`${BASE_PATH}/tree`, (_, res) => {
    function buildTree(dir, base = '') {
        const items = fs.readdirSync(dir).filter(f => !f.startsWith('.'));

        const files = [];
        const folders = [];

        for (const name of items) {
            const fullPath = path.join(dir, name);
            const relPath = path.join(base, name);
            const stats = fs.statSync(fullPath);

            if (stats.isDirectory()) {
                folders.push({
                    name,
                    type: 'folder',
                    children: buildTree(fullPath, relPath)
                });
            } else {
                files.push({
                    name,
                    path: relPath.replace(/\\/g, '/'),
                    type: 'file',
                    size: Math.round(stats.size / 1024),
                    modified: stats.mtime
                });
            }
        }

        return [...files, ...folders]; // Show files first
    }

    res.json({
        name: 'root',
        type: 'folder',
        children: buildTree(UPLOAD_DIR)
    });
});

// WebSocket server
const wss = new WebSocketServer({ server });
const sockets = new Set();

wss.on('connection', (ws) => {
    sockets.add(ws);
    ws.on('close', () => sockets.delete(ws));
});

function broadcastRefresh() {
    for (const ws of sockets) {
        if (ws.readyState === ws.OPEN) {
            ws.send('refresh');
        }
    }
}

// Watch for changes in UPLOAD_DIR
chokidar.watch(UPLOAD_DIR, { ignoreInitial: true, depth: 5, ignored: p => path.basename(p).startsWith('.') && p !== UPLOAD_DIR })
    .on('add', broadcastRefresh)
    .on('unlink', broadcastRefresh)
    .on('addDir', broadcastRefresh)
    .on('unlinkDir', broadcastRefresh)
    .on('change', broadcastRefresh);

// Start server with WS support
server.listen(PORT, UPLOAD_LISTEN_ON, () => {
    console.log(`Server running on http://localhost:${PORT}${BASE_PATH}/`);
});
