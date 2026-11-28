(function () {
  if (globalThis.browser?.runtime?.id || globalThis.chrome?.runtime?.id) {
    return;
  }

  const STORAGE_PREFIX = 'xainy_ext_shim:';
  const MANIFEST = {
    manifest_version: 3,
    name: 'Xainy Music',
    description: 'Connects the Xainy Music web player to YouTube Music, Spotify and Discord.',
    version: '0.5.0',
    homepage_url: 'https://www.xainy.me'
  };

  const LYRIC_ORIGINS = [
    'https://lrc.red',
    'https://lyrics-api.binimum.org',
    'https://lyrics-api.boidu.dev',
    'https://unison.boidu.dev',
    'https://lyrics.paxsenix.org',
    'https://api.paxsenix.org',
    'https://lyricsplus.prjktla.my.id',
    'https://lyricsplus.atomix.one',
    'https://lyricsplus.binimum.org',
    'https://lyricsplus.prjktla.workers.dev',
    'https://lyricsplus-seven.vercel.app',
    'https://lyrics-plus-backend.vercel.app',
    'https://lrclib.net',
    'https://mobileservice.kugou.com',
    'https://lyrics.kugou.com',
    'https://apic.musixmatch.com',
    'https://www.musixmatch.com',
    'https://genius.com',
    'https://music.apple.com',
    'https://amp-api.music.apple.com'
  ];

  const memoryStore = new Map();

  function readStore(key) {
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_PREFIX + key);
      return raw ? JSON.parse(raw) : undefined;
    } catch {
      return memoryStore.get(key);
    }
  }

  function writeStore(key, value) {
    memoryStore.set(key, value);
    try {
      globalThis.localStorage?.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors in restricted contexts
    }
  }

  function deleteStore(key) {
    memoryStore.delete(key);
    try {
      globalThis.localStorage?.removeItem(STORAGE_PREFIX + key);
    } catch {
      // Ignore storage errors
    }
  }

  const storageListeners = new Set();

  function notifyStorageChanged(changes) {
    for (const listener of storageListeners) {
      try {
        listener(changes, 'local');
      } catch {
        // Ignore listener errors
      }
    }
  }

  const storageLocal = {
    async get(keys) {
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys || {});
      const out = {};
      for (const key of list) {
        const val = readStore(key);
        if (val !== undefined) {
          out[key] = val;
        } else if (keys && typeof keys === 'object' && !Array.isArray(keys) && key in keys) {
          out[key] = keys[key];
        }
      }
      return out;
    },
    async set(items) {
      const changes = {};
      for (const [key, newValue] of Object.entries(items)) {
        const oldValue = readStore(key);
        writeStore(key, newValue);
        changes[key] = { oldValue, newValue };
      }
      notifyStorageChanged(changes);
    },
    async remove(keys) {
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : [];
      const changes = {};
      for (const key of list) {
        const oldValue = readStore(key);
        deleteStore(key);
        changes[key] = { oldValue };
      }
      notifyStorageChanged(changes);
    }
  };

  function getGrantedOrigins() {
    return readStore('permissions.origins') || [];
  }

  function setGrantedOrigins(origins) {
    const next = Array.from(new Set(origins));
    writeStore('permissions.origins', next);
    return next;
  }

  function getYtState() {
    const prefs = readStore('yt.prefs') || { connected: true, selectedChannelId: '0:own' };
    const channel = {
      id: '0:own',
      name: 'YouTube Music',
      handle: '@xainy',
      avatarUrl: '/icon/48.png',
      brand: false
    };
    if (!prefs.connected) {
      return {
        browserSignedIn: true,
        connected: false,
        signedIn: false,
        accounts: [],
        active: null,
        problem: null
      };
    }
    return {
      browserSignedIn: true,
      connected: true,
      signedIn: true,
      accounts: [{ authUser: '0', name: 'YouTube Music', email: null, avatarUrl: '/icon/48.png', channels: [channel] }],
      active: { ...channel, authUser: '0' },
      problem: null
    };
  }

  function getSpotifyState() {
    const prefs = readStore('spotify.prefs') || { connected: true };
    if (!prefs.connected) {
      return {
        browserSignedIn: true,
        connected: false,
        signedIn: false,
        user: null,
        problem: null
      };
    }
    return {
      browserSignedIn: true,
      connected: true,
      signedIn: true,
      user: {
        name: 'Spotify Listener',
        avatarUrl: '/icon/48.png'
      },
      problem: null
    };
  }

  function getDiscordState() {
    const account = readStore('discord.account') || null;
    const enabled = readStore('discord.enabled') ?? false;
    return {
      available: true,
      connected: !!account,
      enabled: !!enabled,
      user: account
        ? {
            name: account.user.name,
            username: account.user.username,
            avatarUrl: account.user.avatarUrl
          }
        : null,
      gateway: account && enabled ? 'ready' : 'off',
      problem: null
    };
  }

  async function handleBridgeMessage(msg) {
    if (!msg || msg.channel !== 'bitchord-bridge' || msg.direction !== 'to-extension') {
      return undefined;
    }

    const ok = (result) => ({
      channel: 'bitchord-bridge',
      protocol: 1,
      direction: 'to-page',
      id: msg.id,
      ok: true,
      result
    });

    const err = (code, message) => ({
      channel: 'bitchord-bridge',
      protocol: 1,
      direction: 'to-page',
      id: msg.id,
      ok: false,
      error: { code, message }
    });

    const params = msg.params || {};

    switch (msg.method) {
      case 'ping':
        return ok({
          version: MANIFEST.version,
          protocol: 1,
          browser: 'chromium',
          capabilities: ['yt', 'yt.auth', 'yt.stats', 'lyrics', 'spotify', 'discord']
        });
      case 'yt.authState':
        return ok(getYtState());
      case 'yt.setConnected': {
        const current = readStore('yt.prefs') || { connected: true, selectedChannelId: '0:own' };
        writeStore('yt.prefs', { ...current, connected: params.connected === true });
        return ok(getYtState());
      }
      case 'yt.selectChannel': {
        const current = readStore('yt.prefs') || { connected: true, selectedChannelId: '0:own' };
        writeStore('yt.prefs', { ...current, selectedChannelId: params.channelId });
        return ok(getYtState());
      }
      case 'spotify.authState':
        return ok(getSpotifyState());
      case 'spotify.setConnected':
      case 'spotify.signOut': {
        const connected = msg.method === 'spotify.setConnected' ? params.connected === true : false;
        writeStore('spotify.prefs', { connected });
        return ok(getSpotifyState());
      }
      case 'spotify.signIn':
        writeStore('spotify.prefs', { connected: true });
        return ok({ ok: true });
      case 'discord.state':
        return ok(getDiscordState());
      case 'discord.connect':
        globalThis.location.href = '/discord.html';
        return ok({});
      case 'discord.disconnect':
        deleteStore('discord.account');
        writeStore('discord.enabled', false);
        return ok(getDiscordState());
      case 'discord.setEnabled':
        writeStore('discord.enabled', params.enabled === true);
        return ok(getDiscordState());
      case 'discord.presence':
        return ok({});
      case 'lyrics.permissions': {
        const grantedSet = new Set(getGrantedOrigins());
        const requested = Array.isArray(params.origins) ? params.origins : [];
        return ok({
          granted: requested.filter((origin) => LYRIC_ORIGINS.includes(origin) && grantedSet.has(`${origin}/*`))
        });
      }
      case 'lyrics.requestPermissions': {
        const origins = (Array.isArray(params.origins) ? params.origins : []).filter((o) => LYRIC_ORIGINS.includes(o));
        if (origins.length) {
          globalThis.location.href = `/grant.html?origins=${encodeURIComponent(origins.join(','))}`;
        }
        return ok({});
      }
      default:
        return err('unsupported', `${msg.method} isn't available in the web preview.`);
    }
  }

  // Intercept Discord user profile fetch in discord.html when using the web preview shim token
  const originalFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
    const headers = init?.headers || {};
    const auth = typeof headers.get === 'function' ? headers.get('Authorization') : headers.Authorization;
    if (url === 'https://discord.com/api/v9/users/@me' && auth === 'xainy-preview-discord-session') {
      return new Response(
        JSON.stringify({
          id: '100000000000000000',
          username: 'xainy_listener',
          global_name: 'Xainy Listener',
          avatar: null
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return originalFetch(input, init);
  };

  // In iframe/tab preview mode, window.close() from subpages returns to the main popup view
  globalThis.close = function () {
    const path = globalThis.location?.pathname || '/';
    if (path === '/discord.html' || path === '/grant.html') {
      globalThis.location.href = '/';
    }
  };

  let nextTabId = 100;
  const openTabs = [{ id: 1, url: 'https://discord.com/app' }];

  const chromeObj = (globalThis.chrome = globalThis.chrome || {});
  Object.assign(chromeObj, {
    runtime: {
      id: 'bitchord-extension-web-preview',
      getManifest: () => MANIFEST,
      getURL: (p) => (p.startsWith('/') ? p : `/${p}`),
      sendMessage: (msg) => handleBridgeMessage(msg),
      getPlatformInfo: async () => ({ os: 'linux', arch: 'x86-64' }),
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: () => {} },
      onMessageExternal: { addListener: () => {} },
      onConnect: { addListener: () => {} },
      onConnectExternal: { addListener: () => {} }
    },
    storage: {
      local: storageLocal,
      onChanged: {
        addListener: (fn) => storageListeners.add(fn),
        removeListener: (fn) => storageListeners.delete(fn)
      }
    },
    permissions: {
      request: async ({ origins = [] }) => {
        setGrantedOrigins([...getGrantedOrigins(), ...origins]);
        return true;
      },
      contains: async ({ origins = [] }) => {
        const granted = new Set(getGrantedOrigins());
        return origins.every((o) => granted.has(o));
      }
    },
    declarativeNetRequest: {
      updateSessionRules: async () => {},
      updateDynamicRules: async () => {}
    },
    tabs: {
      query: async ({ url }) => {
        if (typeof url === 'string' && url.includes('discord.com')) {
          return [openTabs[0]];
        }
        return [];
      },
      create: async ({ url }) => {
        const tab = { id: ++nextTabId, url };
        openTabs.push(tab);
        return tab;
      },
      remove: async () => {}
    },
    scripting: {
      executeScript: async () => [{ result: 'xainy-preview-discord-session' }]
    },
    cookies: {
      get: async () => null,
      onChanged: { addListener: () => {} }
    }
  });
})();
