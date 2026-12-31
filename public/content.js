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
    const CHUNK_SIZE = 8 * 1024 * 1024;
    const PARALLEL = 3;
    const statusLine = document.createElement('div');
    statusLine.id = 'uploadStatus';
    progressContainer.insertAdjacentElement('afterend', statusLine);
    let uploading = false;

    function setProgress(done, total, text) {
        const percent = total ? Math.min(100, (done / total) * 100) : 0;
        progressContainer.innerHTML = total ? `<div class="progress-bar" style="width: ${percent}%"></div>` : '';
        statusLine.textContent = text || '';
    }

    function fmtMB(bytes) {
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

    function makeJob(file, destination) {
        const id = 'u' + hashString(`${destination}|${file.name}|${file.size}|${file.lastModified}`) + '-' + file.size.toString(36);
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

    async function missingChunks(job) {
        const res = await fetch(`${basePath}/upload/status?id=${job.id}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const data = await res.json();
        if (data.done) return [];
        const have = new Set(data.received);
        const missing = [];
        for (let i = 0; i < job.total; i++) if (!have.has(i)) missing.push(i);
        return missing;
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
            xhr.upload.onprogress = e => onProgress(e.loaded);
            xhr.onload = () => (xhr.status === 200 ? resolve() : reject(new Error(`HTTP ${xhr.status}`)));
            xhr.onerror = () => reject(new Error('network error'));
            xhr.ontimeout = () => reject(new Error('timeout'));
            xhr.send(job.file.slice(start, end));
        });
    }

    // In-page upload: parallel chunks, retried forever while the page lives.
    async function uploadInPage(jobs) {
        const queue = [];
        let totalBytes = 0;
        let doneBytes = 0;
        for (const job of jobs) {
            const missing = await withRetry(() => missingChunks(job),
                () => setProgress(0, 1, 'Waiting for connection…'));
            totalBytes += job.file.size;
            for (let i = 0; i < job.total; i++) {
                const [s, e] = chunkBounds(job, i);
                if (missing.includes(i)) queue.push({ job, index: i, bytes: e - s });
                else doneBytes += e - s;
            }
        }
        const inFlight = new Map();
        const started = Date.now();
        const startBytes = doneBytes;
        let waiting = false;
        const show = () => {
            let now = doneBytes;
            for (const v of inFlight.values()) now += v;
            const secs = (Date.now() - started) / 1000;
            const speed = secs > 1 ? (now - startBytes) / secs : 0;
            const text = waiting
                ? `Connection lost — resuming automatically (${fmtMB(now)} of ${fmtMB(totalBytes)})`
                : `${fmtMB(now)} of ${fmtMB(totalBytes)}${speed ? ` · ${fmtMB(speed)}/s` : ''}`;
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
    }

    // Background Fetch: the browser keeps uploading after leaving the app/tab.
    async function uploadInBackground(jobs) {
        if (!('serviceWorker' in navigator) || !('BackgroundFetchManager' in window)) return null;
        const reg = await navigator.serviceWorker.ready;
        if (!reg.backgroundFetch) return null;
        const requests = [];
        let totalBytes = 0;
        for (const job of jobs) {
            for (const index of await missingChunks(job)) {
                const [start, end] = chunkBounds(job, index);
                totalBytes += end - start;
                requests.push(new Request(chunkUrl(job, index), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/octet-stream' },
                    body: job.file.slice(start, end)
                }));
            }
        }
        if (!requests.length) return 'done';
        const names = jobs.length === 1 ? jobs[0].file.name : `${jobs.length} files`;
        return reg.backgroundFetch.fetch(`upload-${Date.now()}`, requests, {
            title: `Uploading ${names}`,
            icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }]
        });
    }

    // Follow a Background Fetch; resolves true on success, false on failure.
    function watchBackground(bg) {
        return new Promise(resolve => {
            const update = () => {
                const total = bg.uploadTotal || 1;
                setProgress(bg.uploaded, total,
                    `${fmtMB(bg.uploaded)} of ${fmtMB(total)} · continues if you leave the app`);
                if (bg.result === 'success') { bg.removeEventListener('progress', update); resolve(true); }
                else if (bg.result === 'failure') { bg.removeEventListener('progress', update); resolve(false); }
            };
            bg.addEventListener('progress', update);
            update();
        });
    }

    function finishUpload(message) {
        uploading = false;
        uploadButton.disabled = false;
        progressContainer.innerHTML = '';
        statusLine.textContent = message || '';
        fetchTree();
    }

    // If the page was reopened while a Background Fetch is still running, show it.
    async function resumeBackgroundProgress() {
        if (!('serviceWorker' in navigator) || !('BackgroundFetchManager' in window)) return;
        const reg = await navigator.serviceWorker.ready;
        if (!reg.backgroundFetch) return;
        for (const id of await reg.backgroundFetch.getIds()) {
            if (!id.startsWith('upload-')) continue;
            const bg = await reg.backgroundFetch.get(id);
            if (!bg || bg.result) continue;
            uploading = true;
            uploadButton.disabled = true;
            const ok = await watchBackground(bg);
            finishUpload(ok ? 'Upload complete' : 'Upload interrupted — choose the same files again to resume');
        }
    }

    const uploadButton = document.getElementById('uploadButton');

    uploadForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (uploading) return;
        if (!selectedFiles.length) return alert('Please select files first');

        const parent = folderSelect.value;
        const newFolder = newFolderInput.value.trim();
        const destination = newFolder ? (parent ? `${parent}/${newFolder}` : newFolder) : parent;
        const jobs = selectedFiles.map(f => makeJob(f, destination));

        uploading = true;
        uploadButton.disabled = true;
        setProgress(0, 1, 'Starting upload…');

        let ok = false;
        try {
            const bg = await uploadInBackground(jobs);
            if (bg === 'done') ok = true;
            else if (bg) ok = await watchBackground(bg);
        } catch (err) {
            console.warn('[upload] Background Fetch unavailable, uploading in page:', err);
        }
        if (!ok) await uploadInPage(jobs);   // also completes whatever a failed Background Fetch left

        fileInput.value = '';
        newFolderInput.value = '';
        selectedFiles = [];
        renderSelectedFiles();
        finishUpload('Upload complete');
    });

    resumeBackgroundProgress().catch(err => console.warn('[upload] resume check failed:', err));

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
		navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'refresh') fetchTree(); });
		navigator.serviceWorker.register('/sw.js')
			.then(reg => console.log('[sw] Registered', reg.scope))
			.catch(err => console.error('[sw] Registration failed', err));
	}
});
