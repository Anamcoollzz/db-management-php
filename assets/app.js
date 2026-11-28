(() => {
    const cfg = window.TMA_CONFIG;

    const state = {
        server: null,
        databases: [],
        tablesCache: {},
        expandedDbs: new Set(),
        currentDb: cfg.initialDb || null,
        currentTable: null,
        currentTab: cfg.initialDb ? 'overview' : 'overview',
        browse: {
            page: 1,
            perPage: 25,
            sort: null,
            dir: 'ASC',
            search: '',
            selectedRows: new Set(),
            lastData: null,
        },
        dbList: {
            sortCol: 'name',
            sortDir: 'ASC',
            selected: new Set(),
        },
        sqlHistory: JSON.parse(localStorage.getItem('tma_sql_history') || '[]'),
    };

    // DOM refs
    const sidebar = document.getElementById('sidebar');
    const sidebarTree = document.getElementById('sidebarTree');
    const sidebarSearch = document.getElementById('sidebarSearch');
    const breadcrumb = document.getElementById('breadcrumb');
    const tabsBar = document.getElementById('tabsBar');
    const mainContent = document.getElementById('mainContent');
    const modalBackdrop = document.getElementById('modalBackdrop');
    const modalTitle = document.getElementById('modalTitle');
    const modalBody = document.getElementById('modalBody');
    const modalFooter = document.getElementById('modalFooter');
    const toastContainer = document.getElementById('toastContainer');

    // Helpers
    const esc = (str) => {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    };

    const formatBytes = (bytes) => {
        const b = Number(bytes) || 0;
        if (b < 1024) return `${b} B`;
        if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
        if (b < 1073741824) return `${(b / 1048576).toFixed(2)} MB`;
        return `${(b / 1073741824).toFixed(2)} GB`;
    };

    const formatUptime = (sec) => {
        const d = Math.floor(sec / 86400);
        const h = Math.floor((sec % 86400) / 3600);
        const m = Math.floor((sec % 3600) / 60);
        if (d > 0) return `${d}d ${h}h ${m}m`;
        if (h > 0) return `${h}h ${m}m`;
        return `${m}m ${sec % 60}s`;
    };

    const toast = (message, type = 'success') => {
        const colors = {
            success: 'bg-emerald-600 text-white',
            error: 'bg-rose-600 text-white',
            info: 'bg-slate-800 dark:bg-slate-700 text-white',
        };
        const el = document.createElement('div');
        el.className = `px-4 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2 transition-all transform translate-y-2 opacity-0 ${colors[type] || colors.info}`;
        el.textContent = message;
        toastContainer.appendChild(el);
        requestAnimationFrame(() => {
            el.classList.remove('translate-y-2', 'opacity-0');
        });
        setTimeout(() => {
            el.classList.add('opacity-0', 'translate-y-2');
            setTimeout(() => el.remove(), 200);
        }, 3500);
    };

    async function apiGet(action, params = {}) {
        const qs = new URLSearchParams({ action, ...params }).toString();
        const res = await fetch(`api.php?${qs}`);
        const json = await res.json();
        if (!json.ok) throw new Error(json.error || 'Request failed');
        return json;
    }

    async function apiPost(action, body = {}) {
        const res = await fetch(`api.php?action=${encodeURIComponent(action)}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRF-Token': cfg.csrfToken,
            },
            body: JSON.stringify(body),
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error || 'Request failed');
        return json;
    }

    // Modal helpers
    function openModal(title, bodyHtml, footerHtml = '', maxWidth = 'max-w-2xl') {
        const container = document.getElementById('modalContainer');
        container.className = `bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full ${maxWidth} max-h-[90vh] flex flex-col overflow-hidden`;
        modalTitle.textContent = title;
        modalBody.innerHTML = bodyHtml;
        modalFooter.innerHTML = footerHtml;
        modalBackdrop.classList.remove('hidden');
        modalBackdrop.classList.add('flex');
    }

    function closeModal() {
        modalBackdrop.classList.add('hidden');
        modalBackdrop.classList.remove('flex');
    }

    document.getElementById('modalClose').addEventListener('click', closeModal);
    modalBackdrop.addEventListener('click', (e) => {
        if (e.target === modalBackdrop) closeModal();
    });

    function confirmAction(title, message, onConfirm, danger = true) {
        openModal(
            title,
            `<p class="text-sm text-slate-600 dark:text-slate-300">${esc(message)}</p>`,
            `
            <button type="button" id="modalCancelBtn" class="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition">Cancel</button>
            <button type="button" id="modalConfirmBtn" class="px-4 py-2 rounded-xl text-sm font-semibold text-white ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'} transition">Confirm</button>
            `,
            'max-w-md'
        );
        document.getElementById('modalCancelBtn').addEventListener('click', closeModal);
        document.getElementById('modalConfirmBtn').addEventListener('click', async () => {
            closeModal();
            await onConfirm();
        });
    }

    // Theme & Sidebar toggles
    document.getElementById('themeToggle').addEventListener('click', () => {
        const isDark = document.documentElement.classList.toggle('dark');
        localStorage.setItem('tma_theme', isDark ? 'dark' : 'light');
    });

    document.getElementById('sidebarToggle').addEventListener('click', () => {
        sidebar.classList.toggle('hidden');
    });

    document.getElementById('brandHome').addEventListener('click', (e) => {
        e.preventDefault();
        selectServerHome();
    });

    document.getElementById('quickSqlBtn').addEventListener('click', () => {
        state.currentTab = 'sql';
        renderTabs();
        renderMain();
    });

    document.getElementById('newDbBtn').addEventListener('click', showCreateDbModal);
    sidebarSearch.addEventListener('input', renderSidebar);

    // Navigation
    function selectServerHome() {
        state.currentDb = null;
        state.currentTable = null;
        state.currentTab = 'overview';
        renderBreadcrumb();
        renderTabs();
        renderSidebar();
        renderMain();
    }

    async function selectDatabase(dbName, tab = 'overview') {
        state.currentDb = dbName;
        state.currentTable = null;
        state.currentTab = tab;
        state.expandedDbs.add(dbName);
        if (!state.tablesCache[dbName]) {
            await loadTables(dbName);
        }
        renderBreadcrumb();
        renderTabs();
        renderSidebar();
        renderMain();
    }

    async function selectTable(dbName, tableName, tab = 'browse') {
        state.currentDb = dbName;
        state.currentTable = tableName;
        state.currentTab = tab;
        state.expandedDbs.add(dbName);
        state.browse.page = 1;
        state.browse.sort = null;
        state.browse.dir = 'ASC';
        state.browse.search = '';
        state.browse.selectedRows.clear();
        if (!state.tablesCache[dbName]) {
            await loadTables(dbName);
        }
        renderBreadcrumb();
        renderTabs();
        renderSidebar();
        renderMain();
    }

    async function loadServerInfo() {
        const res = await apiGet('server_info');
        state.server = res.server;
        state.databases = res.databases;
        if (state.currentDb && !state.tablesCache[state.currentDb]) {
            state.expandedDbs.add(state.currentDb);
            await loadTables(state.currentDb);
        }
        renderSidebar();
        renderBreadcrumb();
        renderTabs();
        renderMain();
    }

    async function loadTables(dbName) {
        const res = await apiGet('tables', { db: dbName });
        state.tablesCache[dbName] = res.tables;
    }

    // Render Breadcrumb
    function renderBreadcrumb() {
        let html = `
            <button type="button" data-nav="home" class="hover:text-indigo-600 dark:hover:text-indigo-400 font-medium transition flex items-center gap-1">
                <span>${esc(cfg.serverHost)}</span>
            </button>
        `;
        if (state.currentDb) {
            html += `<span class="text-slate-300 dark:text-slate-600">/</span>
                <button type="button" data-nav="db" class="hover:text-indigo-600 dark:hover:text-indigo-400 font-medium transition truncate max-w-[160px] ${!state.currentTable ? 'text-slate-800 dark:text-slate-100 font-semibold' : ''}">${esc(state.currentDb)}</button>`;
        }
        if (state.currentTable) {
            html += `<span class="text-slate-300 dark:text-slate-600">/</span>
                <span class="text-slate-800 dark:text-slate-100 font-semibold truncate max-w-[180px]">${esc(state.currentTable)}</span>`;
        }
        breadcrumb.innerHTML = html;
        breadcrumb.querySelector('[data-nav="home"]')?.addEventListener('click', selectServerHome);
        breadcrumb.querySelector('[data-nav="db"]')?.addEventListener('click', () => selectDatabase(state.currentDb));
    }

    // Render Tabs
    function renderTabs() {
        const tabs = [];
        if (!state.currentDb && !state.currentTable) {
            tabs.push({ id: 'overview', label: 'Databases' });
            tabs.push({ id: 'sql', label: 'SQL' });
            tabs.push({ id: 'import', label: 'Import' });
        } else if (state.currentDb && !state.currentTable) {
            tabs.push({ id: 'overview', label: 'Structure' });
            tabs.push({ id: 'sql', label: 'SQL' });
            tabs.push({ id: 'export', label: 'Export' });
            tabs.push({ id: 'import', label: 'Import' });
            tabs.push({ id: 'operations', label: 'Operations' });
        } else {
            tabs.push({ id: 'browse', label: 'Browse' });
            tabs.push({ id: 'structure', label: 'Structure' });
            tabs.push({ id: 'sql', label: 'SQL' });
            tabs.push({ id: 'insert', label: 'Insert' });
            tabs.push({ id: 'export', label: 'Export' });
            tabs.push({ id: 'import', label: 'Import' });
            tabs.push({ id: 'operations', label: 'Operations' });
        }

        if (!tabs.some(t => t.id === state.currentTab)) {
            state.currentTab = tabs[0].id;
        }

        tabsBar.innerHTML = tabs.map(t => {
            const active = t.id === state.currentTab;
            return `<button type="button" data-tab="${t.id}"
                class="px-3.5 py-3 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition ${
                    active
                        ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }">${esc(t.label)}</button>`;
        }).join('');

        tabsBar.querySelectorAll('[data-tab]').forEach(btn => {
            btn.addEventListener('click', () => {
                state.currentTab = btn.dataset.tab;
                renderTabs();
                renderMain();
            });
        });
    }

    // Render Sidebar
    function renderSidebar() {
        const q = sidebarSearch.value.trim().toLowerCase();
        if (!state.databases.length) {
            sidebarTree.innerHTML = `<div class="p-4 text-center text-xs text-slate-400">No databases found.</div>`;
            return;
        }

        let html = '';
        for (const db of state.databases) {
            const dbName = db.name;
            const tables = state.tablesCache[dbName] || [];
            const dbMatch = dbName.toLowerCase().includes(q);
            const matchedTables = q ? tables.filter(t => t.name.toLowerCase().includes(q)) : tables;

            if (q && !dbMatch && matchedTables.length === 0) continue;

            const isExpanded = state.expandedDbs.has(dbName) || (q && matchedTables.length > 0);
            const isSelectedDb = state.currentDb === dbName && !state.currentTable;

            html += `
                <div class="select-none">
                    <div class="group flex items-center gap-1.5 px-2 py-1.5 rounded-lg cursor-pointer transition ${
                        isSelectedDb
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                    }">
                        <button type="button" data-toggle-db="${esc(dbName)}" class="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400">
                            <svg class="w-3.5 h-3.5 transition-transform ${isExpanded ? 'rotate-90' : ''}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                            </svg>
                        </button>
                        <div data-select-db="${esc(dbName)}" class="flex-1 flex items-center justify-between min-w-0">
                            <span class="flex items-center gap-1.5 truncate">
                                <svg class="w-4 h-4 shrink-0 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4"/>
                                </svg>
                                <span class="truncate text-xs font-medium">${esc(dbName)}</span>
                            </span>
                            <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">${db.table_count}</span>
                        </div>
                    </div>
            `;

            if (isExpanded) {
                html += `<div class="ml-5 pl-2 border-l border-slate-200 dark:border-slate-800 mt-0.5 space-y-0.5">`;
                if (!state.tablesCache[dbName]) {
                    html += `<div class="px-2 py-1 text-xs text-slate-400">Loading...</div>`;
                } else if (matchedTables.length === 0) {
                    html += `<div class="px-2 py-1 text-xs text-slate-400 italic">No tables</div>`;
                } else {
                    for (const t of matchedTables) {
                        const isSelectedTable = state.currentDb === dbName && state.currentTable === t.name;
                        const isView = t.type === 'VIEW';
                        html += `
                            <button type="button" data-select-table="${esc(t.name)}" data-table-db="${esc(dbName)}"
                                class="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition ${
                                    isSelectedTable
                                        ? 'bg-indigo-600 text-white font-medium shadow-xs'
                                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-200'
                                }">
                                <span class="flex items-center gap-1.5 truncate">
                                    <svg class="w-3.5 h-3.5 shrink-0 ${isSelectedTable ? 'text-indigo-200' : (isView ? 'text-purple-500' : 'text-slate-400')}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/>
                                    </svg>
                                    <span class="truncate">${esc(t.name)}</span>
                                </span>
                                <span class="text-[10px] opacity-75 shrink-0">${t.row_count ?? 0}</span>
                            </button>
                        `;
                    }
                }
                html += `</div>`;
            }

            html += `</div>`;
        }

        sidebarTree.innerHTML = html;

        sidebarTree.querySelectorAll('[data-toggle-db]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const dbName = btn.dataset.toggleDb;
                if (state.expandedDbs.has(dbName)) {
                    state.expandedDbs.delete(dbName);
                    renderSidebar();
                } else {
                    state.expandedDbs.add(dbName);
                    renderSidebar();
                    if (!state.tablesCache[dbName]) {
                        await loadTables(dbName);
                        renderSidebar();
                    }
                }
            });
        });

        sidebarTree.querySelectorAll('[data-select-db]').forEach(el => {
            el.addEventListener('click', () => selectDatabase(el.dataset.selectDb));
        });

        sidebarTree.querySelectorAll('[data-select-table]').forEach(btn => {
            btn.addEventListener('click', () => selectTable(btn.dataset.tableDb, btn.dataset.selectTable));
        });
    }

    // Main Router
    async function renderMain() {
        mainContent.innerHTML = `<div class="flex items-center justify-center h-40 text-sm text-slate-400">Loading...</div>`;
        try {
            if (state.currentTab === 'sql') {
                renderSqlTab();
            } else if (state.currentTab === 'import') {
                renderImportTab();
            } else if (state.currentTab === 'export') {
                renderExportTab();
            } else if (state.currentTab === 'operations') {
                renderOperationsTab();
            } else if (!state.currentDb) {
                renderServerOverview();
            } else if (!state.currentTable) {
                await renderDatabaseOverview();
            } else if (state.currentTab === 'browse') {
                await renderBrowseTab();
            } else if (state.currentTab === 'structure') {
                await renderStructureTab();
            } else if (state.currentTab === 'insert') {
                await renderInsertTab();
            }
        } catch (err) {
            mainContent.innerHTML = `
                <div class="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm">
                    <strong>Error:</strong> ${esc(err.message)}
                </div>
            `;
        }
    }

    // 1. Server Overview
    function renderServerOverview() {
        const s = state.server || {};
        const dl = state.dbList;
        const systemDbs = new Set(['information_schema', 'mysql', 'performance_schema', 'sys']);

        const sortedDbs = [...state.databases].sort((a, b) => {
            const dir = dl.sortDir === 'DESC' ? -1 : 1;
            if (dl.sortCol === 'size_bytes' || dl.sortCol === 'table_count') {
                return ((Number(a[dl.sortCol]) || 0) - (Number(b[dl.sortCol]) || 0)) * dir;
            }
            return String(a[dl.sortCol] || '').localeCompare(String(b[dl.sortCol] || '')) * dir;
        });

        const selectableNames = sortedDbs
            .map(d => d.name)
            .filter(name => !systemDbs.has(name.toLowerCase()));
        dl.selected.forEach(name => {
            if (!selectableNames.includes(name)) dl.selected.delete(name);
        });

        const sortIcon = (col) => {
            if (dl.sortCol !== col) return '<span class="opacity-30 ml-1">&#8693;</span>';
            return dl.sortDir === 'ASC' ? '<span class="ml-1 text-indigo-600 dark:text-indigo-400">&#9650;</span>' : '<span class="ml-1 text-indigo-600 dark:text-indigo-400">&#9660;</span>';
        };

        mainContent.innerHTML = `
            <div class="max-w-6xl mx-auto space-y-6">
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                        <p class="text-xs font-medium text-slate-400 uppercase">Server Version</p>
                        <p class="text-lg font-bold mt-1 truncate">${esc(s.version || '-')}</p>
                    </div>
                    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                        <p class="text-xs font-medium text-slate-400 uppercase">Databases</p>
                        <p class="text-lg font-bold mt-1">${state.databases.length}</p>
                    </div>
                    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                        <p class="text-xs font-medium text-slate-400 uppercase">Uptime</p>
                        <p class="text-lg font-bold mt-1">${formatUptime(s.uptime || 0)}</p>
                    </div>
                    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                        <p class="text-xs font-medium text-slate-400 uppercase">Charset / Connections</p>
                        <p class="text-lg font-bold mt-1">${esc(s.charset || 'utf8mb4')} &middot; ${s.threads_connected || 1}</p>
                    </div>
                </div>

                <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                    <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                        <div class="flex items-center gap-3">
                            <h2 class="font-semibold text-base">Databases</h2>
                            <button type="button" id="dropSelectedDbsBtn" class="${dl.selected.size > 0 ? '' : 'hidden'} px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition">
                                Drop Selected (${dl.selected.size})
                            </button>
                        </div>
                        <button type="button" id="overviewNewDbBtn" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition">
                            + Create Database
                        </button>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-sm text-left">
                            <thead class="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500 dark:text-slate-400">
                                <tr>
                                    <th class="px-4 py-3 w-8">
                                        <input type="checkbox" id="selectAllDbs" class="rounded" ${selectableNames.length > 0 && dl.selected.size === selectableNames.length ? 'checked' : ''} ${selectableNames.length === 0 ? 'disabled' : ''}>
                                    </th>
                                    <th class="px-5 py-3 cursor-pointer select-none hover:text-indigo-600 dark:hover:text-indigo-400" data-db-sort="name">Database ${sortIcon('name')}</th>
                                    <th class="px-5 py-3">Collation</th>
                                    <th class="px-5 py-3 text-right cursor-pointer select-none hover:text-indigo-600 dark:hover:text-indigo-400" data-db-sort="table_count">Tables ${sortIcon('table_count')}</th>
                                    <th class="px-5 py-3 text-right cursor-pointer select-none hover:text-indigo-600 dark:hover:text-indigo-400" data-db-sort="size_bytes">Size ${sortIcon('size_bytes')}</th>
                                    <th class="px-5 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
                                ${sortedDbs.map(db => {
                                    const isSys = systemDbs.has(db.name.toLowerCase());
                                    const isChecked = dl.selected.has(db.name);
                                    return `
                                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                        <td class="px-4 py-3">
                                            <input type="checkbox" class="db-checkbox rounded disabled:opacity-30" data-db-check="${esc(db.name)}" ${isChecked ? 'checked' : ''} ${isSys ? 'disabled title="System database cannot be bulk dropped"' : ''}>
                                        </td>
                                        <td class="px-5 py-3 font-medium">
                                            <button type="button" data-open-db="${esc(db.name)}" class="text-indigo-600 dark:text-indigo-400 hover:underline">${esc(db.name)}</button>
                                            ${isSys ? '<span class="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">SYSTEM</span>' : ''}
                                        </td>
                                        <td class="px-5 py-3 text-slate-500 dark:text-slate-400 font-mono text-xs">${esc(db.collation)}</td>
                                        <td class="px-5 py-3 text-right">${db.table_count}</td>
                                        <td class="px-5 py-3 text-right text-slate-500 dark:text-slate-400 font-mono text-xs">${formatBytes(db.size_bytes)}</td>
                                        <td class="px-5 py-3 text-right space-x-2">
                                            <a href="api.php?action=export&db=${encodeURIComponent(db.name)}" class="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600">Export</a>
                                            <button type="button" data-drop-db="${esc(db.name)}" class="text-xs font-medium text-rose-600 hover:underline">Drop</button>
                                        </td>
                                    </tr>
                                `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;

        const updateBulkDropBtn = () => {
            const btn = document.getElementById('dropSelectedDbsBtn');
            if (dl.selected.size > 0) {
                btn.classList.remove('hidden');
                btn.textContent = `Drop Selected (${dl.selected.size})`;
            } else {
                btn.classList.add('hidden');
            }
            const selectAll = document.getElementById('selectAllDbs');
            if (selectAll) {
                selectAll.checked = selectableNames.length > 0 && dl.selected.size === selectableNames.length;
            }
        };

        mainContent.querySelectorAll('[data-db-sort]').forEach(th => {
            th.addEventListener('click', () => {
                const col = th.dataset.dbSort;
                if (dl.sortCol === col) {
                    dl.sortDir = dl.sortDir === 'ASC' ? 'DESC' : 'ASC';
                } else {
                    dl.sortCol = col;
                    dl.sortDir = col === 'size_bytes' || col === 'table_count' ? 'DESC' : 'ASC';
                }
                renderServerOverview();
            });
        });

        document.getElementById('selectAllDbs')?.addEventListener('change', (e) => {
            mainContent.querySelectorAll('.db-checkbox:not(:disabled)').forEach(cb => {
                cb.checked = e.target.checked;
                if (e.target.checked) dl.selected.add(cb.dataset.dbCheck);
                else dl.selected.delete(cb.dataset.dbCheck);
            });
            updateBulkDropBtn();
        });

        mainContent.querySelectorAll('.db-checkbox').forEach(cb => {
            cb.addEventListener('change', (e) => {
                if (e.target.checked) dl.selected.add(cb.dataset.dbCheck);
                else dl.selected.delete(cb.dataset.dbCheck);
                updateBulkDropBtn();
            });
        });

        document.getElementById('dropSelectedDbsBtn')?.addEventListener('click', () => {
            const targets = Array.from(dl.selected);
            if (targets.length === 0) return;
            confirmAction(
                'Drop Selected Databases',
                `Permanently drop ${targets.length} database(s): ${targets.join(', ')}?`,
                async () => {
                    const res = await apiPost('drop_dbs', { names: targets });
                    toast(res.message || `Dropped ${res.dropped} database(s)`);
                    targets.forEach(name => delete state.tablesCache[name]);
                    dl.selected.clear();
                    await loadServerInfo();
                }
            );
        });

        document.getElementById('overviewNewDbBtn').addEventListener('click', showCreateDbModal);
        mainContent.querySelectorAll('[data-open-db]').forEach(b => {
            b.addEventListener('click', () => selectDatabase(b.dataset.openDb));
        });
        mainContent.querySelectorAll('[data-drop-db]').forEach(b => {
            b.addEventListener('click', () => {
                const name = b.dataset.dropDb;
                confirmAction('Drop Database', `Are you sure you want to permanently drop database "${name}"?`, async () => {
                    await apiPost('drop_db', { name });
                    toast(`Database "${name}" dropped`);
                    delete state.tablesCache[name];
                    dl.selected.delete(name);
                    await loadServerInfo();
                });
            });
        });
    }

    // 2. Database Overview
    async function renderDatabaseOverview() {
        await loadTables(state.currentDb);
        const tables = state.tablesCache[state.currentDb] || [];
        const emptyTables = tables.filter(t => t.type === 'BASE TABLE' && (Number(t.row_count) || 0) === 0);
        renderSidebar();

        mainContent.innerHTML = `
            <div class="max-w-6xl mx-auto space-y-5">
                <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                    <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 class="font-semibold text-base">Tables in <span class="text-indigo-600 dark:text-indigo-400">${esc(state.currentDb)}</span></h2>
                            <p class="text-xs text-slate-400 mt-0.5">${tables.length} object(s)</p>
                        </div>
                        <div class="flex items-center gap-2 flex-wrap">
                            ${emptyTables.length > 0 ? `
                                <button type="button" id="dropEmptyTablesBtn" class="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition">
                                    Delete 0-Row Tables (${emptyTables.length})
                                </button>
                            ` : ''}
                            <button type="button" id="createTableBtn" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition">
                                + Create Table
                            </button>
                        </div>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-sm text-left">
                            <thead class="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500 dark:text-slate-400">
                                <tr>
                                    <th class="px-5 py-3">Table</th>
                                    <th class="px-5 py-3">Engine</th>
                                    <th class="px-5 py-3 text-right">Rows</th>
                                    <th class="px-5 py-3 text-right">Size</th>
                                    <th class="px-5 py-3">Collation</th>
                                    <th class="px-5 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
                                ${tables.length === 0 ? `
                                    <tr><td colspan="6" class="px-5 py-8 text-center text-slate-400">No tables in this database yet.</td></tr>
                                ` : tables.map(t => `
                                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                        <td class="px-5 py-3 font-medium">
                                            <button type="button" data-browse-tbl="${esc(t.name)}" class="text-indigo-600 dark:text-indigo-400 hover:underline">${esc(t.name)}</button>
                                            ${t.type === 'VIEW' ? '<span class="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">VIEW</span>' : ''}
                                        </td>
                                        <td class="px-5 py-3 text-slate-500 dark:text-slate-400 text-xs">${esc(t.engine || '-')}</td>
                                        <td class="px-5 py-3 text-right">${t.row_count ?? 0}</td>
                                        <td class="px-5 py-3 text-right text-slate-500 dark:text-slate-400">${formatBytes((t.data_length || 0) + (t.index_length || 0))}</td>
                                        <td class="px-5 py-3 text-slate-500 dark:text-slate-400 font-mono text-xs">${esc(t.collation || '-')}</td>
                                        <td class="px-5 py-3 text-right space-x-2.5 text-xs font-medium">
                                            <button type="button" data-browse-tbl="${esc(t.name)}" class="text-indigo-600 dark:text-indigo-400 hover:underline">Browse</button>
                                            <button type="button" data-struct-tbl="${esc(t.name)}" class="text-slate-600 dark:text-slate-300 hover:underline">Structure</button>
                                            <button type="button" data-trunc-tbl="${esc(t.name)}" class="text-amber-600 hover:underline">Empty</button>
                                            <button type="button" data-drop-tbl="${esc(t.name)}" class="text-rose-600 hover:underline">Drop</button>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;

        document.getElementById('createTableBtn').addEventListener('click', showCreateTableModal);
        document.getElementById('dropEmptyTablesBtn')?.addEventListener('click', () => {
            const previewNames = emptyTables.slice(0, 8).map(t => t.name).join(', ') + (emptyTables.length > 8 ? `, +${emptyTables.length - 8} more` : '');
            confirmAction(
                'Delete 0-Row Tables',
                `Permanently drop all empty tables in "${state.currentDb}"? Detected: ${previewNames}. (Each table is verified to have 0 rows before dropping.)`,
                async () => {
                    const res = await apiPost('drop_empty_tables', { db: state.currentDb });
                    toast(res.message || `Dropped ${res.count} empty table(s)`);
                    await loadDatabasesQuietly();
                    await renderDatabaseOverview();
                }
            );
        });
        mainContent.querySelectorAll('[data-browse-tbl]').forEach(b => b.addEventListener('click', () => selectTable(state.currentDb, b.dataset.browseTbl, 'browse')));
        mainContent.querySelectorAll('[data-struct-tbl]').forEach(b => b.addEventListener('click', () => selectTable(state.currentDb, b.dataset.structTbl, 'structure')));
        mainContent.querySelectorAll('[data-trunc-tbl]').forEach(b => {
            b.addEventListener('click', () => {
                const tbl = b.dataset.truncTbl;
                confirmAction('Truncate Table', `Delete all rows from "${tbl}"?`, async () => {
                    await apiPost('truncate_table', { db: state.currentDb, table: tbl });
                    toast(`Table "${tbl}" emptied`);
                    renderDatabaseOverview();
                });
            });
        });
        mainContent.querySelectorAll('[data-drop-tbl]').forEach(b => {
            b.addEventListener('click', () => {
                const tbl = b.dataset.dropTbl;
                confirmAction('Drop Table', `Permanently drop table "${tbl}"?`, async () => {
                    await apiPost('drop_table', { db: state.currentDb, table: tbl });
                    toast(`Table "${tbl}" dropped`);
                    renderDatabaseOverview();
                });
            });
        });
    }

    // 3. Browse Table Tab
    async function renderBrowseTab() {
        const b = state.browse;
        const res = await apiGet('browse', {
            db: state.currentDb,
            table: state.currentTable,
            page: b.page,
            per_page: b.perPage,
            sort: b.sort || '',
            dir: b.dir,
            search: b.search,
        });
        const data = res.data;
        b.lastData = data;
        b.selectedRows.clear();

        const cols = data.columns;
        const rows = data.rows;
        const pks = data.primary_keys;

        mainContent.innerHTML = `
            <div class="space-y-4">
                <!-- Toolbar -->
                <div class="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
                    <div class="flex items-center gap-2 flex-wrap">
                        <div class="relative">
                            <input type="text" id="browseSearch" value="${esc(b.search)}" placeholder="Search rows..."
                                class="pl-3 pr-8 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-56">
                        </div>
                        <button type="button" id="browseSearchBtn" class="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium transition">Search</button>
                        ${b.search ? `<button type="button" id="browseClearBtn" class="text-xs text-slate-400 hover:text-slate-600">Clear</button>` : ''}
                        <button type="button" id="deleteSelectedBtn" class="hidden px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition">Delete Selected</button>
                    </div>
                    <div class="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                        <span>Total: <strong class="text-slate-800 dark:text-slate-100">${data.total_rows}</strong></span>
                        <select id="perPageSelect" class="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                            ${[10, 25, 50, 100].map(n => `<option value="${n}" ${b.perPage === n ? 'selected' : ''}>${n} / page</option>`).join('')}
                        </select>
                        <button type="button" id="browseInsertBtn" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition">+ Insert</button>
                    </div>
                </div>

                <!-- Data Grid -->
                <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                    <div class="overflow-x-auto">
                        <table class="w-full text-xs text-left">
                            <thead class="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase border-b border-slate-200 dark:border-slate-800">
                                <tr>
                                    <th class="px-3 py-3 w-8"><input type="checkbox" id="selectAllRows" class="rounded"></th>
                                    <th class="px-3 py-3 w-24">Actions</th>
                                    ${cols.map(c => {
                                        const isSorted = b.sort === c.name;
                                        return `<th class="px-3 py-3 whitespace-nowrap cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 select-none" data-sort-col="${esc(c.name)}">
                                            <span class="inline-flex items-center gap-1">
                                                ${c.column_key === 'PRI' ? '<span class="text-amber-500" title="Primary Key">&#128273;</span>' : ''}
                                                ${esc(c.name)}
                                                ${isSorted ? (b.dir === 'ASC' ? '&#9650;' : '&#9660;') : ''}
                                            </span>
                                        </th>`;
                                    }).join('')}
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
                                ${rows.length === 0 ? `
                                    <tr><td colspan="${cols.length + 2}" class="px-5 py-10 text-center text-slate-400 text-sm">No rows found.</td></tr>
                                ` : rows.map((row, idx) => `
                                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                        <td class="px-3 py-2.5"><input type="checkbox" class="row-checkbox rounded" data-row-idx="${idx}"></td>
                                        <td class="px-3 py-2.5 whitespace-nowrap space-x-2">
                                            <button type="button" data-edit-row="${idx}" class="text-indigo-600 dark:text-indigo-400 hover:underline font-medium">Edit</button>
                                            <button type="button" data-del-row="${idx}" class="text-rose-600 hover:underline font-medium">Delete</button>
                                        </td>
                                        ${cols.map(c => {
                                            const val = row[c.name];
                                            if (val === null) {
                                                return `<td class="px-3 py-2.5 font-mono text-slate-400 italic">NULL</td>`;
                                            }
                                            const str = String(val);
                                            const truncated = str.length > 80 ? str.slice(0, 80) + '…' : str;
                                            return `<td class="px-3 py-2.5 font-mono max-w-xs truncate" title="${esc(str)}">${esc(truncated)}</td>`;
                                        }).join('')}
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>

                    <!-- Pagination -->
                    <div class="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                        <span>Page ${data.page} of ${data.total_pages}</span>
                        <div class="flex items-center gap-1.5">
                            <button type="button" id="prevPageBtn" ${data.page <= 1 ? 'disabled' : ''} class="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800">Prev</button>
                            <button type="button" id="nextPageBtn" ${data.page >= data.total_pages ? 'disabled' : ''} class="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800">Next</button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // Events
        const doSearch = () => {
            b.search = document.getElementById('browseSearch').value;
            b.page = 1;
            renderBrowseTab();
        };
        document.getElementById('browseSearchBtn').addEventListener('click', doSearch);
        document.getElementById('browseSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
        document.getElementById('browseClearBtn')?.addEventListener('click', () => { b.search = ''; b.page = 1; renderBrowseTab(); });
        document.getElementById('perPageSelect').addEventListener('change', (e) => { b.perPage = Number(e.target.value); b.page = 1; renderBrowseTab(); });
        document.getElementById('browseInsertBtn').addEventListener('click', () => { state.currentTab = 'insert'; renderTabs(); renderMain(); });
        document.getElementById('prevPageBtn').addEventListener('click', () => { if (b.page > 1) { b.page--; renderBrowseTab(); } });
        document.getElementById('nextPageBtn').addEventListener('click', () => { if (b.page < data.total_pages) { b.page++; renderBrowseTab(); } });

        mainContent.querySelectorAll('[data-sort-col]').forEach(th => {
            th.addEventListener('click', () => {
                const col = th.dataset.sortCol;
                if (b.sort === col) {
                    b.dir = b.dir === 'ASC' ? 'DESC' : 'ASC';
                } else {
                    b.sort = col;
                    b.dir = 'ASC';
                }
                renderBrowseTab();
            });
        });

        const getRowWhere = (row) => {
            if (pks.length > 0) {
                const w = {};
                pks.forEach(pk => { w[pk] = row[pk]; });
                return w;
            }
            return row;
        };

        const updateDelSelectedBtn = () => {
            const btn = document.getElementById('deleteSelectedBtn');
            if (b.selectedRows.size > 0) {
                btn.classList.remove('hidden');
                btn.textContent = `Delete Selected (${b.selectedRows.size})`;
            } else {
                btn.classList.add('hidden');
            }
        };

        document.getElementById('selectAllRows').addEventListener('change', (e) => {
            mainContent.querySelectorAll('.row-checkbox').forEach(cb => {
                cb.checked = e.target.checked;
                const idx = Number(cb.dataset.rowIdx);
                if (e.target.checked) b.selectedRows.add(idx);
                else b.selectedRows.delete(idx);
            });
            updateDelSelectedBtn();
        });

        mainContent.querySelectorAll('.row-checkbox').forEach(cb => {
            cb.addEventListener('change', (e) => {
                const idx = Number(cb.dataset.rowIdx);
                if (e.target.checked) b.selectedRows.add(idx);
                else b.selectedRows.delete(idx);
                updateDelSelectedBtn();
            });
        });

        document.getElementById('deleteSelectedBtn').addEventListener('click', () => {
            const targets = Array.from(b.selectedRows).map(idx => getRowWhere(rows[idx]));
            confirmAction('Delete Rows', `Delete ${targets.length} selected row(s)?`, async () => {
                const r = await apiPost('delete_rows', { db: state.currentDb, table: state.currentTable, rows: targets });
                toast(`Deleted ${r.deleted} row(s)`);
                renderBrowseTab();
            });
        });

        mainContent.querySelectorAll('[data-del-row]').forEach(btn => {
            btn.addEventListener('click', () => {
                const row = rows[Number(btn.dataset.delRow)];
                confirmAction('Delete Row', 'Are you sure you want to delete this row?', async () => {
                    await apiPost('delete_rows', { db: state.currentDb, table: state.currentTable, rows: [getRowWhere(row)] });
                    toast('Row deleted');
                    renderBrowseTab();
                });
            });
        });

        mainContent.querySelectorAll('[data-edit-row]').forEach(btn => {
            btn.addEventListener('click', () => {
                const row = rows[Number(btn.dataset.editRow)];
                showEditRowModal(cols, row, getRowWhere(row));
            });
        });
    }

    // 4. Structure Tab
    async function renderStructureTab() {
        const res = await apiGet('structure', { db: state.currentDb, table: state.currentTable });
        const cols = res.columns;
        const indexes = res.indexes;

        mainContent.innerHTML = `
            <div class="max-w-6xl mx-auto space-y-6">
                <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                    <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                        <h2 class="font-semibold text-base">Columns</h2>
                        <button type="button" id="addColBtn" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition">+ Add Column</button>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-xs text-left">
                            <thead class="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase">
                                <tr>
                                    <th class="px-4 py-3">Name</th>
                                    <th class="px-4 py-3">Type</th>
                                    <th class="px-4 py-3">Null</th>
                                    <th class="px-4 py-3">Key</th>
                                    <th class="px-4 py-3">Default</th>
                                    <th class="px-4 py-3">Extra</th>
                                    <th class="px-4 py-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
                                ${cols.map(c => `
                                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                        <td class="px-4 py-3 font-semibold">${esc(c.name)}</td>
                                        <td class="px-4 py-3 font-mono text-indigo-600 dark:text-indigo-400">${esc(c.column_type)}</td>
                                        <td class="px-4 py-3">${c.is_nullable === 'YES' ? 'Yes' : 'No'}</td>
                                        <td class="px-4 py-3">${c.column_key ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 font-semibold">${esc(c.column_key)}</span>` : '-'}</td>
                                        <td class="px-4 py-3 font-mono text-slate-500">${c.column_default === null ? '<em>NULL</em>' : esc(c.column_default)}</td>
                                        <td class="px-4 py-3 text-slate-500">${esc(c.extra || '-')}</td>
                                        <td class="px-4 py-3 text-right">
                                            <button type="button" data-drop-col="${esc(c.name)}" class="text-rose-600 hover:underline font-medium">Drop</button>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                    <div class="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                        <h3 class="font-semibold text-sm">Indexes</h3>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-xs text-left">
                            <thead class="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase">
                                <tr>
                                    <th class="px-4 py-2.5">Key Name</th>
                                    <th class="px-4 py-2.5">Column</th>
                                    <th class="px-4 py-2.5">Unique</th>
                                    <th class="px-4 py-2.5">Type</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
                                ${indexes.length === 0 ? `<tr><td colspan="4" class="px-4 py-4 text-center text-slate-400">No indexes</td></tr>` : indexes.map(ix => `
                                    <tr>
                                        <td class="px-4 py-2.5 font-medium">${esc(ix.Key_name)}</td>
                                        <td class="px-4 py-2.5 font-mono">${esc(ix.Column_name)}</td>
                                        <td class="px-4 py-2.5">${ix.Non_unique == 0 ? 'Yes' : 'No'}</td>
                                        <td class="px-4 py-2.5">${esc(ix.Index_type)}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                    <h3 class="font-semibold text-sm mb-2">CREATE TABLE Statement</h3>
                    <pre class="p-3.5 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto">${esc(res.create_sql)}</pre>
                </div>
            </div>
        `;

        document.getElementById('addColBtn').addEventListener('click', showAddColumnModal);
        mainContent.querySelectorAll('[data-drop-col]').forEach(btn => {
            btn.addEventListener('click', () => {
                const col = btn.dataset.dropCol;
                confirmAction('Drop Column', `Drop column "${col}" from "${state.currentTable}"?`, async () => {
                    await apiPost('drop_column', { db: state.currentDb, table: state.currentTable, column: col });
                    toast(`Column "${col}" dropped`);
                    renderStructureTab();
                });
            });
        });
    }

    // 5. SQL Tab
    function renderSqlTab() {
        const defaultSql = state.currentTable
            ? `SELECT * FROM \`${state.currentTable}\` LIMIT 50;`
            : (state.currentDb ? `SHOW TABLES;` : `SHOW DATABASES;`);

        mainContent.innerHTML = `
            <div class="max-w-6xl mx-auto space-y-5">
                <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <h2 class="font-semibold text-sm">SQL Query Console ${state.currentDb ? `<span class="text-indigo-600 dark:text-indigo-400">(${esc(state.currentDb)})</span>` : ''}</h2>
                        <div class="flex items-center gap-2 text-xs">
                            <button type="button" data-tpl="SELECT * FROM \`${esc(state.currentTable || 'table')}\` LIMIT 50;" class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700">SELECT *</button>
                            <button type="button" data-tpl="SHOW TABLES;" class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700">SHOW TABLES</button>
                        </div>
                    </div>
                    <textarea id="sqlInput" rows="7" class="w-full p-3.5 rounded-xl bg-slate-950 text-emerald-300 font-mono text-sm border border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500">${esc(defaultSql)}</textarea>
                    <div class="flex items-center justify-between">
                        <span class="text-xs text-slate-400">Tip: Press <kbd class="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">Ctrl/Cmd + Enter</kbd> to run</span>
                        <button type="button" id="runSqlBtn" class="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition">Run Query</button>
                    </div>
                </div>

                ${state.sqlHistory.length > 0 ? `
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-xs text-slate-400">Recent:</span>
                        ${state.sqlHistory.slice(0, 6).map((h, i) => `
                            <button type="button" data-hist="${i}" class="text-xs font-mono px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 truncate max-w-xs">${esc(h)}</button>
                        `).join('')}
                    </div>
                ` : ''}

                <div id="sqlResults" class="space-y-4"></div>
            </div>
        `;

        const sqlInput = document.getElementById('sqlInput');
        const resultsEl = document.getElementById('sqlResults');

        mainContent.querySelectorAll('[data-tpl]').forEach(b => b.addEventListener('click', () => { sqlInput.value = b.dataset.tpl; }));
        mainContent.querySelectorAll('[data-hist]').forEach(b => b.addEventListener('click', () => { sqlInput.value = state.sqlHistory[Number(b.dataset.hist)]; }));

        const run = async () => {
            const sql = sqlInput.value.trim();
            if (!sql) return;
            resultsEl.innerHTML = `<div class="text-sm text-slate-400">Executing...</div>`;
            try {
                const res = await apiPost('sql', { sql, db: state.currentDb });
                state.sqlHistory = [sql, ...state.sqlHistory.filter(x => x !== sql)].slice(0, 12);
                localStorage.setItem('tma_sql_history', JSON.stringify(state.sqlHistory));

                const blocks = res.data.results.map(r => {
                    if (r.type === 'affected') {
                        return `<div class="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs">
                            Query OK, <strong>${r.affected_rows}</strong> row(s) affected (${r.time_ms} ms)
                        </div>`;
                    }
                    return `
                        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                            <div class="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 flex justify-between">
                                <span>Returned <strong>${r.row_count}</strong> row(s)</span>
                                <span>${r.time_ms} ms</span>
                            </div>
                            <div class="overflow-x-auto">
                                <table class="w-full text-xs text-left">
                                    <thead class="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                                        <tr>${r.columns.map(c => `<th class="px-3 py-2.5 whitespace-nowrap">${esc(c)}</th>`).join('')}</tr>
                                    </thead>
                                    <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
                                        ${r.rows.map(row => `
                                            <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                                ${r.columns.map(c => `<td class="px-3 py-2 font-mono max-w-xs truncate">${row[c] === null ? '<em class="text-slate-400">NULL</em>' : esc(row[c])}</td>`).join('')}
                                            </tr>
                                        `).join('')}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    `;
                }).join('');

                resultsEl.innerHTML = blocks || `<div class="text-xs text-slate-400">Executed successfully.</div>`;
                // Refresh databases/tables in case DDL ran
                loadDatabasesQuietly();
            } catch (err) {
                resultsEl.innerHTML = `<div class="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-mono">${esc(err.message)}</div>`;
            }
        };

        document.getElementById('runSqlBtn').addEventListener('click', run);
        sqlInput.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                run();
            }
        });
    }

    async function loadDatabasesQuietly() {
        try {
            const res = await apiGet('databases');
            state.databases = res.databases;
            if (state.currentDb) await loadTables(state.currentDb);
            renderSidebar();
        } catch (_) {}
    }

    // 6. Insert Tab
    async function renderInsertTab() {
        const res = await apiGet('structure', { db: state.currentDb, table: state.currentTable });
        const cols = res.columns;

        mainContent.innerHTML = `
            <div class="max-w-3xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
                <h2 class="font-semibold text-base mb-4">Insert into <span class="text-indigo-600 dark:text-indigo-400">${esc(state.currentTable)}</span></h2>
                <form id="insertForm" class="space-y-4">
                    ${cols.map(c => {
                        const isAi = (c.extra || '').toLowerCase().includes('auto_increment');
                        const isNullable = c.is_nullable === 'YES';
                        return `
                            <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                <label class="sm:col-span-4 text-xs font-semibold">
                                    ${esc(c.name)}
                                    <span class="block font-mono font-normal text-slate-400">${esc(c.column_type)}</span>
                                </label>
                                <div class="sm:col-span-2 flex items-center gap-1.5 text-xs text-slate-500">
                                    ${isNullable ? `<label class="inline-flex items-center gap-1 cursor-pointer"><input type="checkbox" name="null_${esc(c.name)}" class="rounded"> NULL</label>` : ''}
                                </div>
                                <div class="sm:col-span-6">
                                    <input type="text" name="val_${esc(c.name)}" placeholder="${isAi ? 'AUTO_INCREMENT' : (c.column_default !== null ? 'Default: ' + esc(c.column_default) : '')}"
                                        class="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500">
                                </div>
                            </div>
                        `;
                    }).join('')}
                    <div class="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                        <button type="submit" class="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition">Insert Row</button>
                    </div>
                </form>
            </div>
        `;

        document.getElementById('insertForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const values = {};
            const nulls = {};
            cols.forEach(c => {
                const nullCb = e.target.querySelector(`[name="null_${CSS.escape(c.name)}"]`);
                const valInput = e.target.querySelector(`[name="val_${CSS.escape(c.name)}"]`);
                const isAi = (c.extra || '').toLowerCase().includes('auto_increment');
                if (isAi && valInput.value === '') return;
                if (nullCb && nullCb.checked) {
                    nulls[c.name] = true;
                    values[c.name] = null;
                } else {
                    values[c.name] = valInput.value;
                }
            });
            await apiPost('insert_row', { db: state.currentDb, table: state.currentTable, values, nulls });
            toast('Row inserted successfully');
            state.currentTab = 'browse';
            renderTabs();
            renderMain();
        });
    }

    // 7. Export Tab
    function renderExportTab() {
        mainContent.innerHTML = `
            <div class="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                <h2 class="font-semibold text-base">Export ${state.currentTable ? `Table <span class="text-indigo-600">${esc(state.currentTable)}</span>` : `Database <span class="text-indigo-600">${esc(state.currentDb)}</span>`}</h2>
                <div class="space-y-3 text-sm">
                    <div>
                        <label class="block text-xs font-semibold uppercase text-slate-400 mb-1.5">Format</label>
                        <select id="exportFormat" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
                            <option value="sql">SQL (.sql)</option>
                            ${state.currentTable ? '<option value="csv">CSV (.csv)</option>' : ''}
                        </select>
                    </div>
                    <div id="sqlExportOpts" class="flex items-center gap-4 pt-1">
                        <label class="inline-flex items-center gap-2 text-xs"><input type="checkbox" id="expStruct" checked class="rounded"> Include Structure</label>
                        <label class="inline-flex items-center gap-2 text-xs"><input type="checkbox" id="expData" checked class="rounded"> Include Data</label>
                    </div>
                </div>
                <button type="button" id="downloadExportBtn" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition">
                    Download Export
                </button>
            </div>
        `;

        document.getElementById('exportFormat').addEventListener('change', (e) => {
            document.getElementById('sqlExportOpts').classList.toggle('hidden', e.target.value !== 'sql');
        });

        document.getElementById('downloadExportBtn').addEventListener('click', () => {
            const fmt = document.getElementById('exportFormat').value;
            const params = new URLSearchParams({
                action: 'export',
                db: state.currentDb,
                table: state.currentTable || '',
                format: fmt,
                structure: document.getElementById('expStruct').checked ? '1' : '0',
                data: document.getElementById('expData').checked ? '1' : '0',
            });
            window.location.href = `api.php?${params.toString()}`;
        });
    }

    // 8. Import Tab
    function renderImportTab() {
        mainContent.innerHTML = `
            <div class="max-w-2xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <h2 class="font-semibold text-base">Import SQL ${state.currentDb ? `into <span class="text-indigo-600">${esc(state.currentDb)}</span>` : ''}</h2>
                <form id="importForm" class="space-y-4">
                    <div>
                        <label class="block text-xs font-semibold uppercase text-slate-400 mb-1.5">Upload .sql File</label>
                        <input type="file" name="sql_file" accept=".sql,.txt" class="w-full text-xs file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-indigo-50 file:text-indigo-700 dark:file:bg-indigo-950 dark:file:text-indigo-300 file:font-semibold">
                    </div>
                    <div>
                        <label class="block text-xs font-semibold uppercase text-slate-400 mb-1.5">Or Paste SQL</label>
                        <textarea name="sql" rows="6" placeholder="CREATE TABLE ...; INSERT INTO ...;" class="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs"></textarea>
                    </div>
                    <button type="submit" class="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition">Import &amp; Execute</button>
                </form>
            </div>
        `;

        document.getElementById('importForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            fd.append('csrf_token', cfg.csrfToken);
            if (state.currentDb) fd.append('db', state.currentDb);
            const res = await fetch('api.php?action=import', { method: 'POST', body: fd });
            const json = await res.json();
            if (!json.ok) {
                toast(json.error || 'Import failed', 'error');
                return;
            }
            toast(json.message);
            await loadDatabasesQuietly();
        });
    }

    // 9. Operations Tab
    function renderOperationsTab() {
        mainContent.innerHTML = `
            <div class="max-w-2xl mx-auto space-y-5">
                ${state.currentTable ? `
                    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                        <h3 class="font-semibold text-sm">Rename Table</h3>
                        <div class="flex gap-2">
                            <input type="text" id="renameTableInput" value="${esc(state.currentTable)}" class="flex-1 px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                            <button type="button" id="renameTableBtn" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">Rename</button>
                        </div>
                    </div>
                    <div class="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl p-5 space-y-3">
                        <h3 class="font-semibold text-sm text-rose-600">Danger Zone</h3>
                        <div class="flex flex-wrap gap-3">
                            <button type="button" id="opTruncateBtn" class="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold">Empty (Truncate) Table</button>
                            <button type="button" id="opDropTableBtn" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Drop Table</button>
                        </div>
                    </div>
                ` : `
                    <div class="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl p-5 space-y-3">
                        <h3 class="font-semibold text-sm text-rose-600">Database Danger Zone</h3>
                        <p class="text-xs text-slate-500">Dropping a database will permanently delete all its tables and data.</p>
                        <button type="button" id="opDropDbBtn" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Drop Database "${esc(state.currentDb)}"</button>
                    </div>
                `}
            </div>
        `;

        document.getElementById('renameTableBtn')?.addEventListener('click', async () => {
            const newName = document.getElementById('renameTableInput').value.trim();
            if (!newName || newName === state.currentTable) return;
            await apiPost('rename_table', { db: state.currentDb, table: state.currentTable, new_name: newName });
            toast(`Table renamed to "${newName}"`);
            delete state.tablesCache[state.currentDb];
            await selectTable(state.currentDb, newName, 'operations');
        });

        document.getElementById('opTruncateBtn')?.addEventListener('click', () => {
            confirmAction('Truncate Table', `Empty all rows in "${state.currentTable}"?`, async () => {
                await apiPost('truncate_table', { db: state.currentDb, table: state.currentTable });
                toast('Table emptied');
            });
        });

        document.getElementById('opDropTableBtn')?.addEventListener('click', () => {
            confirmAction('Drop Table', `Permanently drop "${state.currentTable}"?`, async () => {
                await apiPost('drop_table', { db: state.currentDb, table: state.currentTable });
                toast('Table dropped');
                delete state.tablesCache[state.currentDb];
                await selectDatabase(state.currentDb);
            });
        });

        document.getElementById('opDropDbBtn')?.addEventListener('click', () => {
            confirmAction('Drop Database', `Permanently drop database "${state.currentDb}"?`, async () => {
                await apiPost('drop_db', { name: state.currentDb });
                toast('Database dropped');
                delete state.tablesCache[state.currentDb];
                await loadServerInfo();
                selectServerHome();
            });
        });
    }

    // Modals
    function showCreateDbModal() {
        openModal(
            'Create New Database',
            `
            <div class="space-y-4">
                <div>
                    <label class="block text-xs font-semibold uppercase text-slate-400 mb-1.5">Database Name</label>
                    <input type="text" id="newDbName" placeholder="my_database" class="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
                </div>
                <div>
                    <label class="block text-xs font-semibold uppercase text-slate-400 mb-1.5">Collation</label>
                    <select id="newDbCollation" class="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
                        <option value="utf8mb4_unicode_ci">utf8mb4_unicode_ci</option>
                        <option value="utf8mb4_general_ci">utf8mb4_general_ci</option>
                        <option value="utf8_general_ci">utf8_general_ci</option>
                        <option value="latin1_swedish_ci">latin1_swedish_ci</option>
                    </select>
                </div>
            </div>
            `,
            `
            <button type="button" id="cancelCreateDb" class="px-4 py-2 rounded-xl text-sm bg-slate-100 dark:bg-slate-800">Cancel</button>
            <button type="button" id="confirmCreateDb" class="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">Create</button>
            `,
            'max-w-md'
        );
        document.getElementById('cancelCreateDb').addEventListener('click', closeModal);
        document.getElementById('confirmCreateDb').addEventListener('click', async () => {
            const name = document.getElementById('newDbName').value.trim();
            const collation = document.getElementById('newDbCollation').value;
            if (!name) return;
            try {
                await apiPost('create_db', { name, collation });
                closeModal();
                toast(`Database "${name}" created`);
                await loadServerInfo();
                selectDatabase(name);
            } catch (err) {
                toast(err.message, 'error');
            }
        });
    }

    function showEditRowModal(cols, row, where) {
        openModal(
            `Edit Row in ${state.currentTable}`,
            `
            <form id="editRowForm" class="space-y-3">
                ${cols.map(c => {
                    const val = row[c.name];
                    const isNull = val === null;
                    return `
                        <div class="grid grid-cols-12 gap-2 items-center">
                            <label class="col-span-4 text-xs font-semibold truncate" title="${esc(c.name)}">${esc(c.name)}</label>
                            <div class="col-span-2 text-xs">
                                ${c.is_nullable === 'YES' ? `<label class="inline-flex items-center gap-1"><input type="checkbox" name="null_${esc(c.name)}" ${isNull ? 'checked' : ''} class="rounded"> NULL</label>` : ''}
                            </div>
                            <div class="col-span-6">
                                <input type="text" name="val_${esc(c.name)}" value="${isNull ? '' : esc(val)}" class="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                            </div>
                        </div>
                    `;
                }).join('')}
            </form>
            `,
            `
            <button type="button" id="cancelEditRow" class="px-4 py-2 rounded-xl text-sm bg-slate-100 dark:bg-slate-800">Cancel</button>
            <button type="button" id="saveEditRow" class="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">Save Changes</button>
            `
        );
        document.getElementById('cancelEditRow').addEventListener('click', closeModal);
        document.getElementById('saveEditRow').addEventListener('click', async () => {
            const form = document.getElementById('editRowForm');
            const values = {};
            const nulls = {};
            cols.forEach(c => {
                const nullCb = form.querySelector(`[name="null_${CSS.escape(c.name)}"]`);
                const valInput = form.querySelector(`[name="val_${CSS.escape(c.name)}"]`);
                if (nullCb && nullCb.checked) {
                    nulls[c.name] = true;
                    values[c.name] = null;
                } else {
                    values[c.name] = valInput.value;
                }
            });
            try {
                await apiPost('update_row', { db: state.currentDb, table: state.currentTable, values, nulls, where });
                closeModal();
                toast('Row updated');
                renderBrowseTab();
            } catch (err) {
                toast(err.message, 'error');
            }
        });
    }

    function showAddColumnModal() {
        const types = ['VARCHAR', 'INT', 'BIGINT', 'TEXT', 'DATETIME', 'TIMESTAMP', 'BOOLEAN', 'DECIMAL', 'JSON', 'DATE'];
        openModal(
            `Add Column to ${state.currentTable}`,
            `
            <div class="space-y-3 text-sm">
                <div>
                    <label class="block text-xs font-semibold uppercase text-slate-400 mb-1">Column Name</label>
                    <input type="text" id="addColName" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                </div>
                <div class="grid grid-cols-2 gap-3">
                    <div>
                        <label class="block text-xs font-semibold uppercase text-slate-400 mb-1">Type</label>
                        <select id="addColType" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                            ${types.map(t => `<option value="${t}">${t}</option>`).join('')}
                        </select>
                    </div>
                    <div>
                        <label class="block text-xs font-semibold uppercase text-slate-400 mb-1">Length / Values</label>
                        <input type="text" id="addColLen" placeholder="e.g. 255" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    </div>
                </div>
                <div class="flex items-center gap-4">
                    <label class="inline-flex items-center gap-2 text-xs"><input type="checkbox" id="addColNull" class="rounded"> Nullable</label>
                    <input type="text" id="addColDefault" placeholder="Default value (optional)" class="flex-1 px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                </div>
            </div>
            `,
            `
            <button type="button" id="cancelAddCol" class="px-4 py-2 rounded-xl text-sm bg-slate-100 dark:bg-slate-800">Cancel</button>
            <button type="button" id="confirmAddCol" class="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">Add Column</button>
            `,
            'max-w-lg'
        );
        document.getElementById('cancelAddCol').addEventListener('click', closeModal);
        document.getElementById('confirmAddCol').addEventListener('click', async () => {
            try {
                await apiPost('add_column', {
                    db: state.currentDb,
                    table: state.currentTable,
                    name: document.getElementById('addColName').value.trim(),
                    type: document.getElementById('addColType').value,
                    length: document.getElementById('addColLen').value.trim(),
                    nullable: document.getElementById('addColNull').checked,
                    default: document.getElementById('addColDefault').value,
                });
                closeModal();
                toast('Column added');
                renderStructureTab();
            } catch (err) {
                toast(err.message, 'error');
            }
        });
    }

    function showCreateTableModal() {
        const types = ['INT', 'BIGINT', 'VARCHAR', 'TEXT', 'DATETIME', 'TIMESTAMP', 'BOOLEAN', 'DECIMAL', 'JSON', 'DATE'];
        const colRowHtml = (name = '', type = 'VARCHAR', length = '255', pk = false, ai = false, nullable = false) => `
            <div class="grid grid-cols-12 gap-2 items-center col-def-row">
                <input type="text" placeholder="name" value="${esc(name)}" class="col-span-3 px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 col-name">
                <select class="col-span-3 px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 col-type">
                    ${types.map(t => `<option value="${t}" ${t === type ? 'selected' : ''}>${t}</option>`).join('')}
                </select>
                <input type="text" placeholder="len" value="${esc(length)}" class="col-span-2 px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 col-len">
                <label class="col-span-1 text-center text-[11px]" title="Primary Key"><input type="checkbox" ${pk ? 'checked' : ''} class="col-pk rounded"> PK</label>
                <label class="col-span-1 text-center text-[11px]" title="Auto Increment"><input type="checkbox" ${ai ? 'checked' : ''} class="col-ai rounded"> AI</label>
                <label class="col-span-1 text-center text-[11px]" title="Nullable"><input type="checkbox" ${nullable ? 'checked' : ''} class="col-null rounded"> Null</label>
                <button type="button" class="col-span-1 text-rose-500 hover:text-rose-700 text-xs remove-col">&times;</button>
            </div>
        `;

        openModal(
            `Create Table in ${state.currentDb}`,
            `
            <div class="space-y-4">
                <div class="grid grid-cols-3 gap-3">
                    <div class="col-span-2">
                        <label class="block text-xs font-semibold uppercase text-slate-400 mb-1">Table Name</label>
                        <input type="text" id="newTableName" placeholder="users" class="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    </div>
                    <div>
                        <label class="block text-xs font-semibold uppercase text-slate-400 mb-1">Engine</label>
                        <select id="newTableEngine" class="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                            <option value="InnoDB">InnoDB</option>
                            <option value="MyISAM">MyISAM</option>
                        </select>
                    </div>
                </div>
                <div>
                    <div class="flex items-center justify-between mb-2">
                        <span class="text-xs font-semibold uppercase text-slate-400">Columns</span>
                        <button type="button" id="addBuilderCol" class="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">+ Add Column</button>
                    </div>
                    <div id="tableColsBuilder" class="space-y-2">
                        ${colRowHtml('id', 'INT', '11', true, true, false)}
                        ${colRowHtml('name', 'VARCHAR', '255', false, false, false)}
                        ${colRowHtml('created_at', 'TIMESTAMP', '', false, false, true)}
                    </div>
                </div>
            </div>
            `,
            `
            <button type="button" id="cancelCreateTbl" class="px-4 py-2 rounded-xl text-sm bg-slate-100 dark:bg-slate-800">Cancel</button>
            <button type="button" id="confirmCreateTbl" class="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">Create Table</button>
            `,
            'max-w-3xl'
        );

        const builder = document.getElementById('tableColsBuilder');
        const bindRemovers = () => {
            builder.querySelectorAll('.remove-col').forEach(btn => {
                btn.onclick = () => btn.closest('.col-def-row').remove();
            });
        };
        bindRemovers();

        document.getElementById('addBuilderCol').addEventListener('click', () => {
            builder.insertAdjacentHTML('beforeend', colRowHtml());
            bindRemovers();
        });
        document.getElementById('cancelCreateTbl').addEventListener('click', closeModal);
        document.getElementById('confirmCreateTbl').addEventListener('click', async () => {
            const table = document.getElementById('newTableName').value.trim();
            const engine = document.getElementById('newTableEngine').value;
            const columns = Array.from(builder.querySelectorAll('.col-def-row')).map(row => ({
                name: row.querySelector('.col-name').value.trim(),
                type: row.querySelector('.col-type').value,
                length: row.querySelector('.col-len').value.trim(),
                primary: row.querySelector('.col-pk').checked,
                auto_increment: row.querySelector('.col-ai').checked,
                nullable: row.querySelector('.col-null').checked,
            })).filter(c => c.name !== '');

            try {
                await apiPost('create_table', { db: state.currentDb, table, engine, columns });
                closeModal();
                toast(`Table "${table}" created`);
                await renderDatabaseOverview();
            } catch (err) {
                toast(err.message, 'error');
            }
        });
    }

    // Boot
    loadServerInfo().catch(err => {
        toast(err.message, 'error');
    });
})();
