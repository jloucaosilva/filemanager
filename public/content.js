document.addEventListener('DOMContentLoaded', () => {
    const dropZone = document.getElementById('dropZone');
    const uploadForm = document.getElementById('uploadForm');
    const fileInput = document.getElementById('fileInput');
    const progressContainer = document.getElementById('progressContainer');
    const fileTree = document.getElementById('fileTree');
    const markdownModal = document.getElementById('markdownModal');
    const markdownContent = document.getElementById('markdownContent');
    const closeModal = document.getElementById('closeModal');
    const folderSelect = document.getElementById('folderSelect');
    const newFolderInput = document.getElementById('newFolderInput');
    const basePath = window.location.pathname.replace(/\/$/, '');
    let selectedFilesList = document.getElementById('selectedFilesList');
    if (!selectedFilesList) {
        selectedFilesList = document.createElement('div');
        selectedFilesList.id = 'selectedFilesList';
        selectedFilesList.className = 'selected-files';
        uploadForm.insertAdjacentElement('afterend', selectedFilesList);
    }

    let selectedFiles = [];

    function getIcon(filename) {
        if (filename.match(/\.(jpg|jpeg|png|gif)$/i)) return 'https://img.icons8.com/fluency/48/image.png';
        if (filename.match(/\.xml$/i)) return 'https://img.icons8.com/fluency/48/xml-file.png';
        if (filename.match(/\.pdf$/i)) return 'https://img.icons8.com/fluency/48/pdf.png';
        if (filename.match(/\.(doc|docx)$/i)) return 'https://img.icons8.com/fluency/48/word.png';
        if (filename.match(/\.(mp3|wav)$/i)) return 'https://img.icons8.com/fluency/48/music.png';
        if (filename.match(/\.(mp4|avi)$/i)) return 'https://img.icons8.com/fluency/48/video.png';
        if (filename.match(/\.(zip|rar)$/i)) return 'https://img.icons8.com/fluency/48/zip.png';
        if (filename.match(/\.md$/i)) return 'https://img.icons8.com/fluency/48/markdown.png';
        return 'https://img.icons8.com/fluency/48/file.png';
    }

    function formatSize(size) {
        return `${Math.round(size / 1024)} KB`;
    }

    function renderSelectedFiles() {
        selectedFilesList.innerHTML = '';

        if (selectedFiles.length === 0) {
            selectedFilesList.style.display = 'none';
            return;
        }

        selectedFilesList.style.display = 'block';

        selectedFiles.forEach((file, index) => {
            const row = document.createElement('div');
            row.className = 'selected-file';

            const left = document.createElement('div');
            left.style.display = 'flex';
            left.style.alignItems = 'center';
            left.style.gap = '10px';

            const icon = document.createElement('img');
            icon.src = getIcon(file.name);
            icon.style.width = '20px';
            icon.style.height = '20px';

            const label = document.createElement('span');
            label.textContent = `${file.name} (${formatSize(file.size)})`;

            left.appendChild(icon);

            if ((file.type || '').startsWith('image/')) {
                const preview = document.createElement('img');
                preview.src = URL.createObjectURL(file);
                preview.style.width = '40px';
                preview.style.height = '40px';
                preview.style.objectFit = 'cover';
                preview.style.borderRadius = '4px';
                left.appendChild(preview);
            }

            left.appendChild(label);

            const removeBtn = document.createElement('button');
            removeBtn.className = 'remove-button';
            removeBtn.textContent = 'Remove';
            removeBtn.onclick = () => {
                selectedFiles.splice(index, 1);
                renderSelectedFiles();
            };

            row.appendChild(left);
            row.appendChild(removeBtn);
            selectedFilesList.appendChild(row);
        });

        try {
            const dt = new DataTransfer();
            selectedFiles.forEach(f => dt.items.add(f));
            fileInput.files = dt.files;
        } catch (err) {
            // Some mobile browsers don't allow this; selectedFiles is what gets uploaded.
        }
    }

    fileInput.addEventListener('change', () => {
        if (resumeTarget) return;   // handled by the "Resume" flow
        selectedFiles = Array.from(fileInput.files);
        renderSelectedFiles();
    });

    function populateFolderSelect(tree, prefix = '') {
        if (tree.type === 'folder') {
            const fullPath = prefix ? `${prefix}/${tree.name}` : tree.name;
            if (fullPath !== 'root') {
                const opt = document.createElement('option');
                opt.value = fullPath.replace(/^root\/?/, '');
                opt.textContent = fullPath.replace(/^root\/?/, '');
                folderSelect.appendChild(opt);
            }
            tree.children?.forEach(child => {
                populateFolderSelect(child, fullPath);
            });
        }
    }

    function renderTree(node, container) {
        const div = document.createElement('div');

        if (node.type === 'folder') {
            const folderLine = document.createElement('div');
            folderLine.className = 'folder';

            const folderIcon = document.createElement('img');
            folderIcon.src = 'https://img.icons8.com/fluency/48/folder-invoices--v1.png';
            folderIcon.className = 'folder-icon';

            const folderName = document.createElement('span');
            folderName.textContent = node.name === '.' ? 'root' : node.name;

            folderLine.appendChild(folderIcon);
            folderLine.appendChild(folderName);

            const subContainer = document.createElement('div');
            subContainer.className = 'folder-children';
            subContainer.style.display = 'block';

            folderLine.addEventListener('click', () => {
                subContainer.style.display = subContainer.style.display === 'none' ? 'block' : 'none';
            });

            div.appendChild(folderLine);
            node.children?.forEach(child => renderTree(child, subContainer));
            div.appendChild(subContainer);
        } else {
            const fileLine = document.createElement('div');
            fileLine.className = 'file';

            const fileIcon = document.createElement('img');
            fileIcon.src = getIcon(node.name);
            fileLine.appendChild(fileIcon);

            const encodedPath = encodeURIComponent(node.path);
            const link = document.createElement('a');
            link.href = `${basePath}/download?path=${encodedPath}`;
            link.textContent = node.name;

            if (node.name.endsWith('.md')) {
                link.onclick = e => {
                    e.preventDefault();
                    fetch(`${basePath}/preview?path=${encodedPath}`)
                        .then(res => res.text())
                        .then(html => {
                            markdownContent.innerHTML = html;
                            markdownModal.style.display = 'flex';
                        });
                };
            }

            fileLine.appendChild(link);
            div.appendChild(fileLine);
        }

        container.appendChild(div);
    }

    function fetchTree() {
        fetch(`${basePath}/tree`)
            .then(res => res.json())
            .then(tree => {
                fileTree.innerHTML = '';
                folderSelect.innerHTML = '<option value="">Upload to root</option>';
                renderTree(tree, fileTree);
                populateFolderSelect(tree);
            })
            .catch(err => {
                console.error('Error fetching tree:', err);
            });
    }

    // ---- Uploads: resumable chunks, handed to Background Fetch when the browser has it ----
    //
    // The server is the source of truth: it keeps every chunk it got (UPLOAD_DIR/.uploads) and
    // says which ones are in. The page follows uploads by asking it, so the progress is right
    // after leaving and returning to the app, and unfinished uploads are listed (and resumed by
    // choosing the same file again) even after the app was closed.
    const CHUNK_SIZE = 8 * 1024 * 1024;
    const PARALLEL = 3;
    const POLL_MS = 2000;
    const STALL_MS = 60000;   // no progress for this long with the app open: upload from the page
    const statusLine = document.createElement('div');
    statusLine.id = 'uploadStatus';
    progressContainer.insertAdjacentElement('afterend', statusLine);
    const pendingBox = document.createElement('div');
    pendingBox.id = 'pendingUploads';
    statusLine.insertAdjacentElement('afterend', pendingBox);
    const uploadButton = document.getElementById('uploadButton');
    let uploading = false;      // this page is running an upload
    let activeIds = new Set();  // ids of the uploads this page is running
    let resumeTarget = null;    // pending upload chosen with "Resume"

    function setProgress(done, total, text) {
        const percent = total ? Math.min(100, (done / total) * 100) : 0;
        progressContainer.innerHTML = total ? `<div class="progress-bar" style="width: ${percent}%"></div>` : '';
        statusLine.textContent = text || '';
    }

    function fmtMB(bytes) {
        if (bytes >= 1024 * 1048576) return `${(bytes / 1073741824).toFixed(2)} GB`;
        return `${(bytes / 1048576).toFixed(1)} MB`;
    }

    // Same file + same destination -> same id, so an interrupted upload resumes.
    function hashString(str) {
        let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
        for (let i = 0; i < str.length; i++) {
            const ch = str.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
    }

    function makeJob(file, destination, id) {
        id = id || 'u' + hashString(`${destination}|${file.name}|${file.size}|${file.lastModified}`) + '-' + file.size.toString(36);
        const total = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
        return { file, destination, id, total };
    }

    function chunkBounds(job, index) {
        const start = index * CHUNK_SIZE;
        return [start, Math.min(job.file.size, start + CHUNK_SIZE)];
    }

    function chunkUrl(job, index) {
        const p = new URLSearchParams({
            id: job.id, index, chunkSize: CHUNK_SIZE, size: job.file.size,
            name: job.file.name, destination: job.destination
        });
        return `${basePath}/upload/chunk?${p}`;
    }

    async function jobStatus(job) {
        const res = await fetch(`${basePath}/upload/status?id=${job.id}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`status ${res.status}`);
        return res.json();
    }

    async function missingChunks(job) {
        const data = await jobStatus(job);
        if (data.done) return [];
        const have = new Set(data.received);
        const missing = [];
        for (let i = 0; i < job.total; i++) if (!have.has(i)) missing.push(i);
        return missing;
    }

    // Bytes the server has of each job (a finished job counts whole)
    async function confirmedBytes(jobs) {
        let bytes = 0, done = 0;
        for (const job of jobs) {
            const s = await jobStatus(job);
            if (s.done) { bytes += job.file.size; done++; } else bytes += s.bytes || 0;
        }
        return { bytes, allDone: done === jobs.length };
    }

    async function withRetry(fn, onWait) {
        let delay = 1000;
        for (;;) {
            try {
                return await fn();
            } catch (err) {
                onWait && onWait(err);
                await waitForRetry(delay);
                delay = Math.min(delay * 2, 15000);
            }
        }
    }

    // Wait, but wake up early when the page comes back or the network returns.
    function waitForRetry(ms) {
        return new Promise(resolve => {
            const done = () => {
                clearTimeout(t);
                document.removeEventListener('visibilitychange', onVisible);
                window.removeEventListener('online', done);
                resolve();
            };
            const onVisible = () => { if (document.visibilityState === 'visible') done(); };
            const t = setTimeout(done, ms);
            document.addEventListener('visibilitychange', onVisible);
            window.addEventListener('online', done);
        });
    }

    function sendChunk(job, index, onProgress) {
        return new Promise((resolve, reject) => {
            const [start, end] = chunkBounds(job, index);
            const xhr = new XMLHttpRequest();
            xhr.open('POST', chunkUrl(job, index));
            xhr.setRequestHeader('Content-Type', 'application/octet-stream');
            xhr.timeout = 10 * 60 * 1000;
            xhr.upload.onprogress = e => onProgress(e.loaded);
            xhr.onload = () => (xhr.status === 200 ? resolve() : reject(new Error(`HTTP ${xhr.status}`)));
            xhr.onerror = () => reject(new Error('network error'));
            xhr.ontimeout = () => reject(new Error('timeout'));
            xhr.send(job.file.slice(start, end));
        });
    }

    // In-page upload: parallel chunks, retried while the page lives, until the server has every chunk.
    async function uploadInPage(jobs) {
        let totalBytes = 0;
        for (const job of jobs) totalBytes += job.file.size;
        const started = Date.now();
        let startBytes = null;
        for (;;) {
            const queue = [];
            let doneBytes = 0;
            for (const job of jobs) {
                const missing = new Set(await withRetry(() => missingChunks(job),
                    () => statusLine.textContent = 'Waiting for connection…'));
                for (let i = 0; i < job.total; i++) {
                    const [s, e] = chunkBounds(job, i);
                    if (missing.has(i)) queue.push({ job, index: i, bytes: e - s });
                    else doneBytes += e - s;
                }
            }
            if (!queue.length) return;
            if (startBytes === null) startBytes = doneBytes;
            const inFlight = new Map();
            let waiting = false;
            const show = () => {
                let now = doneBytes;
                for (const v of inFlight.values()) now += v;
                const secs = (Date.now() - started) / 1000;
                const speed = secs > 1 ? Math.max(0, now - startBytes) / secs : 0;
                const text = waiting
                    ? `Connection lost — resuming automatically (${fmtMB(now)} of ${fmtMB(totalBytes)})`
                    : `${fmtMB(now)} of ${fmtMB(totalBytes)}${speed ? ` · ${fmtMB(speed)}/s` : ''} · keep the app open (the screen stays on)`;
                setProgress(now, totalBytes, text);
            };
            show();
            const worker = async () => {
                while (queue.length) {
                    const item = queue.shift();
                    const key = `${item.job.id}:${item.index}`;
                    await withRetry(async () => {
                        inFlight.set(key, 0);
                        try {
                            await sendChunk(item.job, item.index, loaded => { inFlight.set(key, loaded); waiting = false; show(); });
                        } finally {
                            inFlight.delete(key);
                        }
                    }, () => { waiting = true; show(); });
                    doneBytes += item.bytes;
                    show();
                }
            };
            await Promise.all(Array.from({ length: PARALLEL }, worker));
            // loop: confirm with the server that nothing is missing
        }
    }

    async function bgManager() {
        if (!('serviceWorker' in navigator) || !('BackgroundFetchManager' in window)) return null;
        const reg = await navigator.serviceWorker.ready;
        return reg.backgroundFetch || null;
    }

    // Background Fetches still running (the service worker may start new ones to retry failures)
    async function runningBackgroundFetches() {
        const bf = await bgManager().catch(() => null);
        if (!bf) return [];
        const list = [];
        for (const id of await bf.getIds()) {
            if (!id.startsWith('upload-')) continue;
            const bg = await bf.get(id);
            if (bg && !bg.result) list.push(bg);
        }
        return list;
    }

    // Background Fetch: the browser keeps uploading after leaving the app/tab.
    async function uploadInBackground(jobs) {
        const bf = await bgManager();
        if (!bf) return null;
        const requests = [];
        for (const job of jobs) {
            for (const index of await missingChunks(job)) {
                const [start, end] = chunkBounds(job, index);
                requests.push(new Request(chunkUrl(job, index), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/octet-stream' },
                    body: job.file.slice(start, end)
                }));
            }
        }
        if (!requests.length) return 'done';
        const names = jobs.length === 1 ? jobs[0].file.name : `${jobs.length} files`;
        return bf.fetch(`upload-${Date.now()}`, requests, {
            title: `Uploading ${names}`,
            icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }]
        });
    }

    // Follow uploads running in the background by asking the server. Returns true once the
    // server has them all, false when no Background Fetch is left to finish them.
    async function followBackground(jobs) {
        let totalBytes = 0;
        for (const job of jobs) totalBytes += job.file.size;
        let idleSince = null;
        let lastBytes = -1, lastMove = Date.now(), baseBytes = null;
        for (;;) {
            let state = null;
            try { state = await confirmedBytes(jobs); } catch { /* offline: keep waiting */ }
            if (state && state.allDone) return true;
            const running = await runningBackgroundFetches();
            if (state) {
                if (baseBytes === null) baseBytes = state.bytes;
                // the server counts whole chunks; the browser also knows the bytes of chunks still on their way
                let sent = 0;
                for (const bg of running) sent += bg.uploaded || 0;
                const shown = Math.min(totalBytes, Math.max(state.bytes, baseBytes + sent));
                setProgress(shown, totalBytes,
                    `${fmtMB(shown)} of ${fmtMB(totalBytes)} · on a phone keep the app open (the screen stays on)`);
                const moved = state.bytes + sent;
                if (moved !== lastBytes) { lastBytes = moved; lastMove = Date.now(); }
            }
            // The browser may hold a Background Fetch back (battery saver, metered network...).
            // While the app is open, a stalled one is replaced by the in-page upload.
            if (running.length && document.visibilityState === 'visible' && Date.now() - lastMove > STALL_MS) {
                console.warn('[upload] Background Fetch stalled, uploading in page');
                for (const bg of running) await bg.abort().catch(() => {});
                return false;
            }
            if (running.length) idleSince = null;
            else if (idleSince === null) idleSince = Date.now();
            // the service worker needs a moment to start a retry after a failure
            else if (Date.now() - idleSince > 15000) return false;
            await waitForRetry(POLL_MS);
        }
    }

    // Keep the phone screen on while uploading: Android freezes the page when the screen locks.
    // The browser drops the lock whenever the page is hidden, so take it again on return.
    let wakeLock = null;
    let wantWakeLock = false;

    async function acquireWakeLock() {
        if (!wantWakeLock || wakeLock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
        try {
            wakeLock = await navigator.wakeLock.request('screen');
            wakeLock.addEventListener('release', () => { wakeLock = null; });
            if (!wantWakeLock) releaseWakeLock();   // the upload ended while we were asking
        } catch (err) {
            console.warn('[upload] Could not keep the screen on:', err);
        }
    }

    function releaseWakeLock() {
        const lock = wakeLock;
        wakeLock = null;
        if (lock) lock.release().catch(() => {});
    }

    function keepScreenOn(on) {
        wantWakeLock = on;
        if (on) acquireWakeLock(); else releaseWakeLock();
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') acquireWakeLock();
    });

    function finishUpload(message) {
        keepScreenOn(false);
        uploading = false;
        activeIds = new Set();
        uploadButton.disabled = false;
        progressContainer.innerHTML = '';
        statusLine.textContent = message || '';
        fetchTree();
        refreshPending();
    }

    async function startUpload(jobs) {
        keepScreenOn(true);
        uploading = true;
        activeIds = new Set(jobs.map(j => j.id));
        uploadButton.disabled = true;
        setProgress(0, 1, 'Starting upload…');
        refreshPending();

        let ok = false;
        try {
            const bg = await uploadInBackground(jobs);
            if (bg === 'done') ok = true;
            else if (bg) ok = await followBackground(jobs);
        } catch (err) {
            console.warn('[upload] Background Fetch unavailable, uploading in page:', err);
        }
        if (!ok) await uploadInPage(jobs);   // also completes whatever the Background Fetch left

        fileInput.value = '';
        newFolderInput.value = '';
        selectedFiles = [];
        renderSelectedFiles();
        finishUpload('Upload complete');
    }

    // ---- Unfinished uploads (also those started before the app was closed) ----
    let pendingTimer = null;
    let lastPending = [];

    async function refreshPending() {
        clearTimeout(pendingTimer);
        let list = lastPending, offline = false;
        try {
            const res = await fetch(`${basePath}/upload/pending`, { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            list = lastPending = await res.json();
        } catch {
            offline = true;   // keep showing what we knew and ask again soon
        }
        const running = (await runningBackgroundFetches().catch(() => [])).length > 0;
        list = list.filter(p => !activeIds.has(p.id));
        renderPending(list, running);
        // keep it moving while something is still uploading in the background
        if ((running || offline) && !uploading) pendingTimer = setTimeout(refreshPending, offline ? 5000 : POLL_MS);
    }

    function renderPending(list, running) {
        pendingBox.innerHTML = '';
        if (!list.length && running && !uploading) {
            const title = document.createElement('div');
            title.className = 'pending-title';
            title.textContent = 'An upload is starting in the background…';
            pendingBox.appendChild(title);
            return;
        }
        if (!list.length) return;
        const title = document.createElement('div');
        title.className = 'pending-title';
        title.textContent = running ? 'Uploading in the background' : 'Unfinished uploads';
        pendingBox.appendChild(title);
        for (const p of list) {
            const row = document.createElement('div');
            row.className = 'pending-upload';
            const where = p.destination ? `${p.destination}/` : '';
            const pct = p.size ? Math.floor((p.received / p.size) * 100) : 0;
            const info = document.createElement('div');
            info.className = 'pending-info';
            const name = document.createElement('div');
            name.className = 'pending-name';
            name.textContent = `${where}${p.name}`;
            const bar = document.createElement('div');
            bar.className = 'pending-bar';
            bar.innerHTML = `<div style="width:${pct}%"></div>`;
            const text = document.createElement('div');
            text.className = 'pending-text';
            text.textContent = `${fmtMB(p.received)} of ${fmtMB(p.size)} (${pct}%)` +
                (running ? ' · uploading in the background (Resume here is faster)' : ' · stopped — tap Resume and choose the same file');
            info.append(name, bar, text);
            row.appendChild(info);
            if (!uploading) {
                const actions = document.createElement('div');
                actions.className = 'pending-actions';
                const resume = document.createElement('button');
                resume.textContent = 'Resume';
                resume.onclick = () => { resumeTarget = p; fileInput.click(); };
                if (running) { actions.append(resume); row.appendChild(actions); pendingBox.appendChild(row); continue; }
                const discard = document.createElement('button');
                discard.textContent = 'Discard';
                discard.className = 'remove-button';
                discard.onclick = async () => {
                    if (!confirm(`Discard the unfinished upload of ${p.name}?`)) return;
                    await fetch(`${basePath}/upload/pending?id=${encodeURIComponent(p.id)}`, { method: 'DELETE' }).catch(() => {});
                    refreshPending();
                };
                actions.append(resume, discard);
                row.appendChild(actions);
            }
            pendingBox.appendChild(row);
        }
    }

    // A file chosen with "Resume": continue that upload (same name and size)
    function resumeWith(file) {
        const p = resumeTarget;
        resumeTarget = null;
        if (file.name !== p.name || file.size !== p.size) {
            alert(`That is not the same file.\nExpected: ${p.name} (${fmtMB(p.size)})\nChosen: ${file.name} (${fmtMB(file.size)})`);
            return;
        }
        resumeInPage(makeJob(file, p.destination, p.id));
    }

    // Resume from this page (a Background Fetch of a closed page may still be crawling: stop it)
    async function resumeInPage(job) {
        keepScreenOn(true);
        for (const bg of await runningBackgroundFetches().catch(() => [])) await bg.abort().catch(() => {});
        uploading = true;
        activeIds = new Set([job.id]);
        uploadButton.disabled = true;
        refreshPending();
        await uploadInPage([job]);
        finishUpload('Upload complete');
    }

    fileInput.addEventListener('change', () => {
        if (!resumeTarget || !fileInput.files.length) return;
        const file = fileInput.files[0];
        fileInput.value = '';
        selectedFiles = [];
        renderSelectedFiles();
        resumeWith(file);
    });
    fileInput.addEventListener('cancel', () => { resumeTarget = null; });

    // Coming back to the app: show the real state right away
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && !uploading) { refreshPending(); fetchTree(); }
    });
    window.addEventListener('pageshow', e => { if (e.persisted && !uploading) refreshPending(); });

    uploadForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (uploading) return;
        if (!selectedFiles.length) return alert('Please select files first');

        const parent = folderSelect.value;
        const newFolder = newFolderInput.value.trim();
        const destination = newFolder ? (parent ? `${parent}/${newFolder}` : newFolder) : parent;
        startUpload(selectedFiles.map(f => makeJob(f, destination)));
    });

    refreshPending();

    dropZone.addEventListener('dragover', e => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });

    dropZone.addEventListener('drop', e => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        selectedFiles = Array.from(e.dataTransfer.files);
        renderSelectedFiles();
    });

    closeModal.addEventListener('click', () => {
        markdownModal.style.display = 'none';
    });

    fetchTree();

    // WebSocket auto-refresh
    try {
        const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
        const wsUrl = `${protocol}://${location.host}${basePath}/ws/`;
        const socket = new WebSocket(wsUrl);

        socket.addEventListener('message', (event) => {
            if (event.data === 'refresh') {
                console.log('[ws] Refresh message received');
                fetchTree();
                refreshPending();
            }
        });

        socket.addEventListener('open', () => {
            console.log('[ws] WebSocket connected');
        });

        socket.addEventListener('close', () => {
            console.log('[ws] WebSocket closed');
        });

        socket.addEventListener('error', (e) => {
            console.error('[ws] WebSocket error', e);
        });
    } catch (err) {
        console.warn('[ws] WebSocket not supported:', err);
    }
	
	// Register service worker
	if ('serviceWorker' in navigator) {
		navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'refresh') { fetchTree(); refreshPending(); } });
		navigator.serviceWorker.register('/sw.js')
			.then(reg => console.log('[sw] Registered', reg.scope))
			.catch(err => console.error('[sw] Registration failed', err));
	}
});
