<!DOCTYPE html>
<html lang="en" class="h-full">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title><?= e(APP_NAME) ?> — Connect</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <script>
        tailwind.config = {
            darkMode: 'class',
            theme: {
                extend: {
                    fontFamily: {
                        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
                        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
                    }
                }
            }
        };
        if (localStorage.getItem('tma_theme') === 'dark' || (!localStorage.getItem('tma_theme') && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
            document.documentElement.classList.add('dark');
        }
    </script>
</head>
<body class="h-full bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 antialiased flex items-center justify-center p-4">

<button id="themeToggle" type="button" title="Toggle Dark Mode"
    class="fixed top-4 right-4 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm hover:bg-slate-100 dark:hover:bg-slate-800 transition">
    <svg class="w-5 h-5 hidden dark:block text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/>
    </svg>
    <svg class="w-5 h-5 block dark:hidden text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/>
    </svg>
</button>

<div class="w-full max-w-md">
    <div class="text-center mb-6">
        <div class="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-500/30 mb-3">
            <svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4"/>
            </svg>
        </div>
        <h1 class="text-2xl font-bold tracking-tight"><?= e(APP_NAME) ?></h1>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">Modern MySQL &amp; MariaDB Management</p>
    </div>

    <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-xl shadow-slate-200/60 dark:shadow-none border border-slate-200 dark:border-slate-800 p-6 sm:p-8">
        <?php if ($loginError !== null): ?>
            <div class="mb-5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-sm flex items-start gap-2.5">
                <svg class="w-5 h-5 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
                </svg>
                <span><?= e($loginError) ?></span>
            </div>
        <?php endif; ?>

        <form method="POST" action="index.php" class="space-y-4" id="loginForm">
            <input type="hidden" name="action" value="login">
            <input type="hidden" name="csrf_token" value="<?= e($csrfToken) ?>">

            <div class="grid grid-cols-3 gap-3">
                <div class="col-span-2">
                    <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">Host</label>
                    <input type="text" name="host" id="hostInput" value="<?= e($_POST['host'] ?? '127.0.0.1') ?>" required
                        class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                </div>
                <div>
                    <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">Port</label>
                    <input type="number" name="port" id="portInput" value="<?= e($_POST['port'] ?? '3306') ?>" required
                        class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                </div>
            </div>

            <div>
                <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">Username</label>
                <input type="text" name="user" id="userInput" value="<?= e($_POST['user'] ?? 'root') ?>" required
                    class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
            </div>

            <div>
                <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">Password</label>
                <input type="password" name="password" id="passwordInput" placeholder="Leave blank if none"
                    class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
            </div>

            <div>
                <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">Database <span class="font-normal lowercase text-slate-400">(optional)</span></label>
                <input type="text" name="database" id="dbInput" value="<?= e($_POST['database'] ?? '') ?>" placeholder="All databases"
                    class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
            </div>

            <button type="submit"
                class="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-semibold text-sm shadow-md shadow-indigo-500/20 transition cursor-pointer">
                Connect to Server
            </button>
        </form>

        <div id="recentConnections" class="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 hidden">
            <p class="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">Recent Connections</p>
            <div id="recentList" class="flex flex-wrap gap-2"></div>
        </div>
    </div>

    <p class="text-center text-xs text-slate-400 mt-5">
        <?= e(APP_NAME) ?> v<?= e(APP_VERSION) ?> &middot; PHP <?= e(PHP_VERSION) ?>
    </p>
</div>

<script>
    document.getElementById('themeToggle').addEventListener('click', () => {
        const isDark = document.documentElement.classList.toggle('dark');
        localStorage.setItem('tma_theme', isDark ? 'dark' : 'light');
    });

    // Save recent connection (excluding password)
    document.getElementById('loginForm').addEventListener('submit', () => {
        const conn = {
            host: document.getElementById('hostInput').value.trim(),
            port: document.getElementById('portInput').value.trim(),
            user: document.getElementById('userInput').value.trim(),
            database: document.getElementById('dbInput').value.trim(),
        };
        let list = JSON.parse(localStorage.getItem('tma_recent') || '[]');
        list = list.filter(c => !(c.host === conn.host && c.port === conn.port && c.user === conn.user && c.database === conn.database));
        list.unshift(conn);
        localStorage.setItem('tma_recent', JSON.stringify(list.slice(0, 5)));
    });

    // Render recent connections
    const recent = JSON.parse(localStorage.getItem('tma_recent') || '[]');
    if (recent.length > 0) {
        const container = document.getElementById('recentConnections');
        const listEl = document.getElementById('recentList');
        container.classList.remove('hidden');
        recent.forEach(c => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'text-xs px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-600 dark:hover:text-indigo-400 border border-slate-200 dark:border-slate-700 transition';
            btn.textContent = `${c.user}@${c.host}:${c.port}${c.database ? '/' + c.database : ''}`;
            btn.addEventListener('click', () => {
                document.getElementById('hostInput').value = c.host;
                document.getElementById('portInput').value = c.port;
                document.getElementById('userInput').value = c.user;
                document.getElementById('dbInput').value = c.database || '';
                document.getElementById('passwordInput').focus();
            });
            listEl.appendChild(btn);
        });
    }
</script>
</body>
</html>
