'use strict';

/**
 * DeepYt — Tamamen Yerel Abonelik Klasörleme Sistemi (API Anahtarsız)
 * - Performans: WeakSet önbelleği ile zaten işlenmiş kartları tekrar taramaz.
 * - Ortak (Collab) videolar + yt-lockup-view-model tam desteği.
 * - 5 Konum: 'meta' (Kart Altı / Kanal Yanı — Sıfır Çakışma) + 4 kapak köşesi.
 * - Sol menü sağ tık kesin kanal çıkarımı, anlık gizleme ve canlı yenileme.
 */
(function initFolders(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  const CARD_SELECTOR = [
    'ytd-rich-item-renderer',
    'ytd-grid-video-renderer',
    'ytd-video-renderer',
    'yt-lockup-view-model',
    'ytd-compact-video-renderer',
  ].join(', ');

  let activeFolderId = null;
  let lastSubsUrl = '';
  let autoLoadTurns = 0;
  let lastAutoLoadFolder = '';
  let lastSidebarSignature = '';
  let lastChipSignature = '';
  let lastFoldersFingerprint = '';
  let lastIconPos = '';
  let processedCardButtons = new WeakSet();
  const cardChannelsCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  let cachedIndexFoldersRef = null;
  let cachedIndexFp = '';
  let cachedFolderIndex = null;
  let popoverAbortController = null;
  let contextMenuAbortController = null;
  let localFolderWritePending = 0;
  let localFolderWriteResetTimer = null;
  let deferredCardRefreshTimer = null;
  let docContextDelegated = false;
  let syncRafId = null;
  const pendingSyncNodes = new Set();
  let deferredCardRefreshRaf = 0;

  function markLocalFolderWrite() {
    localFolderWritePending += 1;
    clearTimeout(localFolderWriteResetTimer);
    localFolderWriteResetTimer = setTimeout(() => {
      localFolderWritePending = 0;
    }, 2000);
  }

  DeepYt.consumeLocalFolderWrite = function consumeLocalFolderWrite() {
    if (localFolderWritePending > 0) {
      localFolderWritePending -= 1;
      return true;
    }
    return false;
  };

  function getUniqueChannelKey(ch) {
    if (!ch) return '';
    const h = normalizeHandle(ch.handle);
    if (h) return 'h:' + h;
    if (ch.channelId) return 'id:' + String(ch.channelId).trim();
    const n = normText(ch.name);
    if (n) return 'n:' + n;
    return '';
  }

  function countUniqueFolderedChannels(folders) {
    const unique = new Set();
    if (!Array.isArray(folders)) return 0;
    for (let i = 0; i < folders.length; i++) {
      const chs = folders[i] && Array.isArray(folders[i].channels) ? folders[i].channels : [];
      for (let j = 0; j < chs.length; j++) {
        const key = getUniqueChannelKey(chs[j]);
        if (key) unique.add(key);
      }
    }
    return unique.size;
  }

  function buildFoldersFingerprint(folders) {
    return JSON.stringify(
      (folders || []).map((f) => [f.id, f.name, f.icon, f.color, f.collapsed, (f.channels || []).length])
    );
  }

  function buildSidebarSignature(pos, orderPos, lang, folders, uniqueTotal) {
    return JSON.stringify({
      pos,
      orderPos,
      lang,
      activeFolderId,
      uniqueTotal,
      folders: folders.map((f) => [
        f.id,
        f.name,
        f.icon,
        Boolean(f.customIcon),
        f.color,
        f.collapsed,
        f.channels.length,
      ]),
    });
  }

  function normText(s) {
    return String(s || '').trim().toLocaleLowerCase('tr-TR');
  }

  function normalizeHandle(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const cleaned = s.replace(/^https?:\/\/[^/]+/i, '').split('?')[0].split('/')[1] || s;
    const h = cleaned.startsWith('@') ? cleaned : s.startsWith('/@') ? s.slice(1) : '';
    return h ? h.toLowerCase() : '';
  }

  function channelMatches(a, b) {
    if (!a || !b) return false;
    const ah = normalizeHandle(a.handle);
    const bh = normalizeHandle(b.handle);
    if (ah && bh) return ah === bh;
    if (a.channelId && b.channelId) return a.channelId === b.channelId;
    if (a.name && b.name) return normText(a.name) === normText(b.name);
    return false;
  }

  function getSortedFolders(state) {
    const list = Array.isArray(state.folders) ? state.folders.slice() : [];
    return list.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return (Number(a.order) || 0) - (Number(b.order) || 0);
    });
  }

  function isChannelInFolder(ch, folder) {
    if (!ch || !folder || !Array.isArray(folder.channels)) return false;
    return folder.channels.some((item) => channelMatches(ch, item));
  }

  function isAnyChannelInFolder(channels, folder) {
    if (!Array.isArray(channels) || channels.length === 0) return false;
    return channels.some((ch) => isChannelInFolder(ch, folder));
  }

  function channelLookupKeys(ch) {
    const keys = [];
    if (!ch) return keys;
    const h = normalizeHandle(ch.handle);
    if (h) keys.push('h:' + h);
    if (ch.channelId) keys.push('id:' + String(ch.channelId).trim());
    const n = normText(ch.name);
    if (n) keys.push('n:' + n);
    return keys;
  }

  function getFolderIndex(folders) {
    const list = Array.isArray(folders) ? folders : [];
    const fp = buildFoldersFingerprint(list);
    if (cachedFolderIndex && list === cachedIndexFoldersRef && fp === cachedIndexFp) {
      return cachedFolderIndex;
    }

    const byFolderId = new Map();
    const allKeys = new Set();
    const keyToFolders = new Map();

    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (!f || !f.id) continue;
      const fSet = new Set();
      const chs = Array.isArray(f.channels) ? f.channels : [];
      for (let j = 0; j < chs.length; j++) {
        const keys = channelLookupKeys(chs[j]);
        for (let k = 0; k < keys.length; k++) {
          const key = keys[k];
          fSet.add(key);
          allKeys.add(key);
          let arr = keyToFolders.get(key);
          if (!arr) {
            arr = [];
            keyToFolders.set(key, arr);
          }
          if (!arr.includes(f)) arr.push(f);
        }
      }
      byFolderId.set(f.id, fSet);
    }

    cachedIndexFoldersRef = list;
    cachedIndexFp = fp;
    cachedFolderIndex = { byFolderId, allKeys, keyToFolders };
    return cachedFolderIndex;
  }

  function getCachedCardChannels(card) {
    if (!card) return { channels: [], keys: [] };
    const firstLink = typeof card.querySelector === 'function' ? card.querySelector('a[href]') : null;
    const sigHref = firstLink ? firstLink.getAttribute('href') || '' : '';

    if (cardChannelsCache && cardChannelsCache.has(card)) {
      const cached = cardChannelsCache.get(card);
      if (cached.href === sigHref) return cached;
    }

    const channels = extractChannelsFromEl(card);
    const keySet = new Set();
    for (let i = 0; i < channels.length; i++) {
      const keys = channelLookupKeys(channels[i]);
      for (let j = 0; j < keys.length; j++) keySet.add(keys[j]);
    }
    const entry = { href: sigHref, channels, keys: Array.from(keySet) };
    if (cardChannelsCache) cardChannelsCache.set(card, entry);
    return entry;
  }

  function findFoldersForChannels(channels, folders) {
    if (!Array.isArray(channels) || channels.length === 0) return [];
    const index = getFolderIndex(folders);
    const matched = [];
    const seen = new Set();
    for (let i = 0; i < channels.length; i++) {
      const keys = channelLookupKeys(channels[i]);
      for (let j = 0; j < keys.length; j++) {
        const fList = index.keyToFolders.get(keys[j]);
        if (!fList) continue;
        for (let k = 0; k < fList.length; k++) {
          const f = fList[k];
          if (!seen.has(f.id)) {
            seen.add(f.id);
            matched.push(f);
          }
        }
      }
    }
    return matched;
  }

  function splitCollabNames(rawName) {
    const text = String(rawName || '').trim();
    if (!text) return [];
    const parts = text
      .split(/\s+(?:ve|and)\s+|,\s*|\s+&\s+/i)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    return parts.length > 1 ? [text, ...parts] : [text];
  }

  function extractChannelsFromEl(root) {
    if (!root) return [];
    const found = [];
    const seenKeys = new Set();

    function pushCandidate(ch) {
      if (!ch.handle && !ch.channelId && !ch.name) return;
      const key =
        (ch.handle ? 'h:' + ch.handle.toLowerCase() : '') +
        '|' +
        (ch.channelId ? 'id:' + ch.channelId : '') +
        '|' +
        (ch.name ? 'n:' + normText(ch.name) : '');
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      found.push(ch);
    }

    const avatarImg = root.querySelector('img#img, #avatar img, yt-avatar-shape img, yt-img-shadow img');
    const avatar = avatarImg && avatarImg.src ? avatarImg.src : '';

    const links = root.querySelectorAll('a[href]');
    for (let i = 0; i < links.length; i++) {
      const a = links[i];
      const href = a.getAttribute('href') || '';
      const txt = (a.textContent || a.getAttribute('title') || '').trim();

      if (href.startsWith('/@')) {
        const handle = '@' + href.slice(2).split(/[/?#]/)[0].toLowerCase();
        const names = splitCollabNames(txt);
        if (names.length > 0) {
          names.forEach((n, idx) =>
            pushCandidate({ handle: idx === 0 ? handle : '', channelId: '', name: n, avatar })
          );
        } else {
          pushCandidate({ handle, channelId: '', name: handle, avatar });
        }
      } else if (href.startsWith('/channel/')) {
        const channelId = href.slice(9).split(/[/?#]/)[0];
        const names = splitCollabNames(txt);
        if (names.length > 0) {
          names.forEach((n, idx) =>
            pushCandidate({ handle: '', channelId: idx === 0 ? channelId : '', name: n, avatar })
          );
        } else {
          pushCandidate({ handle: '', channelId, name: channelId, avatar });
        }
      }
    }

    const nameEls = root.querySelectorAll(
      '#channel-name yt-formatted-string, ytd-channel-name yt-formatted-string, #text.ytd-channel-name, yt-formatted-string.title, .ytContentMetadataViewModelMetadataRow, #channel-title'
    );
    for (let i = 0; i < nameEls.length; i++) {
      const raw = (nameEls[i].textContent || '').trim();
      if (!raw) continue;
      if (/^\d[\d.,\s]*[BKM]?\s*(views|görüntüleme|watching|izliyor)/i.test(raw)) continue;
      const names = splitCollabNames(raw);
      for (const n of names) {
        if (n.length <= 80) {
          pushCandidate({ handle: '', channelId: '', name: n, avatar });
        }
      }
    }

    return found;
  }

  function extractGuideEntryChannel(entry) {
    if (!entry) return null;
    const link = entry.querySelector('a#endpoint[href], a[href]');
    if (!link) return null;
    const href = link.getAttribute('href') || '';
    if (!href.startsWith('/@') && !href.startsWith('/channel/')) return null;

    let handle = '';
    let channelId = '';
    if (href.startsWith('/@')) {
      handle = '@' + href.slice(2).split(/[/?#]/)[0].toLowerCase();
    } else if (href.startsWith('/channel/')) {
      channelId = href.slice(9).split(/[/?#]/)[0];
    }

    const titleEl = entry.querySelector('yt-formatted-string.title, .title');
    const name = (
      (titleEl ? titleEl.textContent : '') ||
      link.getAttribute('title') ||
      handle ||
      channelId
    ).trim();
    const img = entry.querySelector('img#img, yt-img-shadow img');
    const avatar = img && img.src ? img.src : '';

    return { handle, channelId, name, avatar };
  }

  function extractChannelFromEl(root) {
    const list = extractChannelsFromEl(root);
    return list[0] || null;
  }

  function extractChannelFromWatchPage() {
    const owner = document.querySelector('ytd-watch-metadata #owner, ytd-video-owner-renderer');
    return extractChannelFromEl(owner);
  }

  function extractChannelFromChannelPage() {
    const loc = global.location;
    let handle = '';
    let channelId = '';
    if (loc.pathname.startsWith('/@')) {
      handle = '@' + loc.pathname.slice(2).split('/')[0].toLowerCase();
    } else if (loc.pathname.startsWith('/channel/')) {
      channelId = loc.pathname.slice(9).split('/')[0];
    }

    const nameEl = document.querySelector(
      'ytd-channel-name#channel-name yt-formatted-string, #channel-header #text, yt-dynamic-text-view-model h1'
    );
    const avatarEl = document.querySelector(
      '#channel-header #avatar img, yt-avatar-shape img, ytd-c4-tabbed-header-renderer #avatar img'
    );
    const name = nameEl ? nameEl.textContent.trim() : handle || channelId;
    const avatar = avatarEl && avatarEl.src ? avatarEl.src : '';
    if (!handle && !channelId && !name) return null;
    return { handle, channelId, name, avatar };
  }

  function createFolderIconEl(fld) {
    if (fld && fld.customIcon) {
      const img = document.createElement('img');
      img.className = 'dyt-folder-custom-icon';
      img.src = fld.customIcon;
      img.alt = '';
      return img;
    }
    const span = document.createElement('span');
    span.textContent = (fld && fld.icon) || '📁';
    return span;
  }

  function scheduleDeferredCardRefresh() {
    clearTimeout(deferredCardRefreshTimer);
    if (deferredCardRefreshRaf && typeof global.cancelAnimationFrame === 'function') {
      global.cancelAnimationFrame(deferredCardRefreshRaf);
      deferredCardRefreshRaf = 0;
    }
    deferredCardRefreshTimer = setTimeout(() => {
      deferredCardRefreshTimer = null;
      const runWork = () => {
        deferredCardRefreshRaf = 0;
        const cfg = DeepYt.state || {};
        if (cfg.global_enable !== true || cfg.folders_enabled !== true) return;
        processedCardButtons = new WeakSet();
        const ctx = DeepYt.currentContext || (DeepYt.pageContext ? DeepYt.pageContext.detect() : {});
        injectAssignButtons(cfg, ctx, true);
        if (ctx && ctx.page === 'subs') {
          handleSubscriptionsPage(cfg);
        }
      };
      if (typeof global.requestAnimationFrame === 'function') {
        deferredCardRefreshRaf = global.requestAnimationFrame(runWork);
      } else {
        runWork();
      }
    }, 60);
  }

  function createSidebarChannelLink(ch) {
    const link = document.createElement('a');
    link.className = 'dyt-folder-sidebar-channel';
    const key = getUniqueChannelKey(ch);
    if (key) link.dataset.dytChannelKey = key;
    link.href = ch.handle
      ? `/${ch.handle}`
      : ch.channelId
      ? `/channel/${ch.channelId}`
      : '#';

    if (ch.avatar) {
      const av = document.createElement('img');
      av.className = 'dyt-folder-sidebar-avatar';
      av.src = ch.avatar;
      av.alt = '';
      link.appendChild(av);
    }
    const chName = document.createElement('span');
    chName.textContent = ch.name || ch.handle || ch.channelId;
    link.appendChild(chName);
    return link;
  }

  function applyMicroFolderUpdate(channel, folderId, added, sidebarEntry) {
    const cfg = DeepYt.state || {};
    const folders = getSortedFolders(cfg);
    const uniqueTotal = countUniqueFolderedChannels(folders);
    const lang = cfg.language || 'tr';
    const pos = cfg.folders_sidebar_position || 'above';

    // 1. Sol menüdeki toplam benzersiz sayacı ve ilgili klasör satırını 0ms'de güncelle
    const sec = document.getElementById('dyt-folder-sidebar-section');
    if (sec) {
      const headerText = document.getElementById('dyt-folder-sidebar-header-text');
      if (headerText) {
        const baseTitle = DeepYt.t ? DeepYt.t('foldersTitle', lang) : 'Klasörlerim';
        headerText.textContent = `${baseTitle} (${uniqueTotal})`;
      }

      const targetFolder = folders.find((f) => f.id === folderId);
      const item = sec.querySelector(`.dyt-folder-sidebar-item[data-dyt-folder-id="${CSS.escape(folderId)}"]`);
      if (item && targetFolder) {
        const nameSpan = item.querySelector('.dyt-folder-sidebar-name');
        if (nameSpan) {
          nameSpan.textContent = `${targetFolder.name} (${targetFolder.channels.length})`;
        }

        if (!targetFolder.collapsed) {
          let chList = item.querySelector('.dyt-folder-sidebar-channels');
          const chKey = getUniqueChannelKey(channel);
          if (added) {
            if (!chList) {
              chList = document.createElement('div');
              chList.className = 'dyt-folder-sidebar-channels';
              item.appendChild(chList);
            }
            if (!chKey || !chList.querySelector(`[data-dyt-channel-key="${CSS.escape(chKey)}"]`)) {
              chList.appendChild(createSidebarChannelLink(channel));
            }
          } else if (chList) {
            if (chKey) {
              const existingLink = chList.querySelector(`[data-dyt-channel-key="${CSS.escape(chKey)}"]`);
              if (existingLink) existingLink.remove();
            }
            if (chList.children.length === 0) {
              chList.remove();
            }
          }
        }
      }

      lastSidebarSignature = buildSidebarSignature(pos, lang, folders, uniqueTotal);
    }

    // 2. Sol menü ana abonelik listesindeki yalnızca bu kanal satırını 0ms'de güncelle
    const subsSection = document.querySelector(
      'ytd-guide-section-renderer:has(a[href="/feed/subscriptions"]):not(:has(a[href="/"]))'
    );
    if (subsSection) {
      const hideAssigned = cfg.folders_hide_assigned_in_main_sidebar === true;
      const isNowAssigned = findFoldersForChannels([channel], folders).length > 0;
      const entriesToUpdate = [];

      if (sidebarEntry && subsSection.contains(sidebarEntry)) {
        entriesToUpdate.push(sidebarEntry);
      } else {
        const allEntries = subsSection.querySelectorAll('ytd-guide-entry-renderer');
        for (let i = 0; i < allEntries.length; i++) {
          const entryCh = extractGuideEntryChannel(allEntries[i]);
          if (entryCh && channelMatches(entryCh, channel)) {
            entriesToUpdate.push(allEntries[i]);
          }
        }
      }

      for (let i = 0; i < entriesToUpdate.length; i++) {
        const entry = entriesToUpdate[i];
        if (hideAssigned && isNowAssigned) {
          entry.setAttribute('data-dyt-sidebar-hidden', 'true');
          entry.setAttribute('data-dyt-sidebar-folder-hidden', 'true');
        } else {
          entry.removeAttribute('data-dyt-sidebar-hidden');
          entry.removeAttribute('data-dyt-sidebar-folder-hidden');
          entry.style.removeProperty('display');
        }
      }

      checkSidebarExpander(subsSection, cfg);
    }

    lastFoldersFingerprint = buildFoldersFingerprint(cfg.folders);

    // 3. Sayfadaki video kartlarının filtrelenmesi ve ikon güncellemelerini arka plana devret
    scheduleDeferredCardRefresh();
  }

  function saveFoldersOnly(nextFolders) {
    DeepYt.state.folders = nextFolders;
    markLocalFolderWrite();
    return DeepYt.storage.set({ folders: nextFolders });
  }

  async function saveFoldersAndRefresh(nextFolders) {
    await saveFoldersOnly(nextFolders);
    lastFoldersFingerprint = buildFoldersFingerprint(nextFolders);
    handleSidebarFolders(DeepYt.state);
    scheduleDeferredCardRefresh();
  }

  async function toggleChannelInFolder(channel, folderId, options = {}) {
    const folders = Array.isArray(DeepYt.state.folders)
      ? JSON.parse(JSON.stringify(DeepYt.state.folders))
      : [];
    const target = folders.find((f) => f.id === folderId);
    if (!target) return;

    const idx = target.channels.findIndex((c) => channelMatches(c, channel));
    let added = false;
    if (idx >= 0) {
      target.channels.splice(idx, 1);
    } else {
      added = true;
      target.channels.push({
        handle: channel.handle || '',
        channelId: channel.channelId || '',
        name: channel.name || channel.handle || '',
        avatar: channel.avatar || '',
      });
    }

    // Önce yerel state ve mikro UI'ı 0ms'de güncelle, ardından storage'a yaz
    DeepYt.state.folders = folders;
    applyMicroFolderUpdate(channel, folderId, added, options.sidebarEntry || null);
    markLocalFolderWrite();
    await DeepYt.storage.set({ folders });
  }

  async function createFolderAndAssign(name, channel, iconOverride = '') {
    const trimmed = String(name || '').trim();
    if (!trimmed) return { error: 'empty' };

    const folders = Array.isArray(DeepYt.state.folders)
      ? JSON.parse(JSON.stringify(DeepYt.state.folders))
      : [];

    const duplicate = folders.some((f) => normText(f.name) === normText(trimmed));
    if (duplicate) {
      return { error: 'duplicate' };
    }

    const colors = DeepYt.FOLDER_COLORS || ['#e11d48'];
    const suggestedIcon =
      iconOverride ||
      (typeof DeepYt.suggestFolderIcon === 'function' ? DeepYt.suggestFolderIcon(trimmed) : '📁');
    const next = DeepYt.createFolderTemplate({
      name: trimmed,
      icon: suggestedIcon || '📁',
      color: colors[folders.length % colors.length],
      order: folders.length,
      channels: channel ? [channel] : [],
    });
    folders.push(next);
    await saveFoldersAndRefresh(folders);
    return { folder: next };
  }

  async function deleteFolderById(folderId) {
    const folders = Array.isArray(DeepYt.state.folders)
      ? JSON.parse(JSON.stringify(DeepYt.state.folders))
      : [];
    const next = folders.filter((f) => f.id !== folderId);
    if (activeFolderId === folderId) {
      activeFolderId = '__all__';
    }
    await saveFoldersAndRefresh(next);
  }

  async function renameFolderById(folderId, newName) {
    const trimmed = String(newName || '').trim();
    if (!trimmed) return;
    const folders = Array.isArray(DeepYt.state.folders)
      ? JSON.parse(JSON.stringify(DeepYt.state.folders))
      : [];
    const target = folders.find((f) => f.id === folderId);
    if (!target) return;
    target.name = trimmed;
    await saveFoldersAndRefresh(folders);
  }

  // =========================================================================
  // 1. Tek Tık "Klasöre Ekle" Popover (Canlı Güncelleme + 2 Tık Silme)
  // =========================================================================
  function closePopover() {
    if (popoverAbortController) {
      popoverAbortController.abort();
      popoverAbortController = null;
    }
    const prev = document.getElementById('dyt-folder-popover');
    if (prev) prev.remove();
  }

  function closeContextMenu() {
    if (contextMenuAbortController) {
      contextMenuAbortController.abort();
      contextMenuAbortController = null;
    }
    const prev = document.getElementById('dyt-folder-context-menu');
    if (prev) prev.remove();
  }

  function openFolderPopover(anchorOrPoint, channel, state, options = {}) {
    closePopover();
    closeContextMenu();
    if (!channel) return;

    popoverAbortController = new AbortController();
    const { signal } = popoverAbortController;
    const sidebarEntry = options && options.sidebarEntry ? options.sidebarEntry : null;

    const lang = state.language || 'tr';
    const pop = document.createElement('div');
    pop.id = 'dyt-folder-popover';
    pop.className = 'dyt-folder-popover';

    const header = document.createElement('div');
    header.className = 'dyt-folder-popover-header';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = channel.name || channel.handle || 'Kanal';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'dyt-folder-popover-close';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', closePopover);
    header.appendChild(titleSpan);
    header.appendChild(closeBtn);

    const warnEl = document.createElement('div');
    warnEl.className = 'dyt-folder-popover-warn';
    warnEl.style.display = 'none';

    const listEl = document.createElement('div');
    listEl.className = 'dyt-folder-popover-list';

    function showWarn(msg) {
      warnEl.textContent = msg;
      warnEl.style.display = 'block';
      setTimeout(() => {
        warnEl.style.display = 'none';
      }, 2200);
    }

    function renderList(scrollToBottom = false) {
      listEl.textContent = '';
      const folders = getSortedFolders(DeepYt.state || {});
      if (folders.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'padding:8px;font-size:12px;opacity:0.7;';
        empty.textContent = DeepYt.t ? DeepYt.t('folderEmpty', lang) : 'Henüz klasör yok.';
        listEl.appendChild(empty);
        return;
      }

      for (const fld of folders) {
        const row = document.createElement('div');
        row.className = 'dyt-folder-popover-row';

        const label = document.createElement('label');
        label.style.cssText = 'display:flex;align-items:center;gap:8px;flex:1;min-width:0;cursor:pointer;';

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = isChannelInFolder(channel, fld);
        cb.addEventListener('change', () => {
          toggleChannelInFolder(channel, fld.id, { sidebarEntry });
        });

        const iconNode = createFolderIconEl(fld);
        const nameSpan = document.createElement('span');
        nameSpan.textContent = fld.name;
        nameSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

        label.appendChild(cb);
        label.appendChild(iconNode);
        label.appendChild(nameSpan);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'dyt-folder-popover-del';
        delBtn.textContent = '🗑';
        delBtn.title = DeepYt.t ? DeepYt.t('folderDelete', lang) : 'Sil';
        let confirmTimer = null;

        delBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!delBtn.classList.contains('is-confirming')) {
            delBtn.classList.add('is-confirming');
            delBtn.textContent = lang === 'tr' ? 'Sil?' : 'Sure?';
            confirmTimer = setTimeout(() => {
              delBtn.classList.remove('is-confirming');
              delBtn.textContent = '🗑';
            }, 3000);
          } else {
            clearTimeout(confirmTimer);
            await deleteFolderById(fld.id);
            renderList(false);
          }
        });

        row.appendChild(label);
        row.appendChild(delBtn);
        listEl.appendChild(row);
      }

      if (scrollToBottom) {
        listEl.scrollTop = listEl.scrollHeight;
      }
    }

    renderList(false);

    const newRow = document.createElement('div');
    newRow.className = 'dyt-folder-popover-new';

    const iconPreview = document.createElement('span');
    iconPreview.className = 'dyt-folder-popover-icon-preview';
    iconPreview.textContent = '📁';
    iconPreview.style.cssText = 'font-size:15px;line-height:1;flex-shrink:0;user-select:none;';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'dyt-folder-input';
    input.placeholder = DeepYt.t ? DeepYt.t('folderAdd', lang) : 'Yeni klasör...';

    let previewIcon = '📁';
    input.addEventListener('input', () => {
      previewIcon =
        typeof DeepYt.suggestFolderIcon === 'function'
          ? DeepYt.suggestFolderIcon(input.value)
          : '📁';
      iconPreview.textContent = previewIcon;
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'dyt-folder-btn-primary';
    addBtn.textContent = '+';

    let creating = false;
    async function handleCreate() {
      if (creating) return;
      const val = input.value.trim();
      if (!val) return;
      creating = true;
      try {
        const res = await createFolderAndAssign(val, channel, previewIcon);
        if (res && res.error === 'duplicate') {
          showWarn(lang === 'tr' ? 'Bu isimde klasör zaten var.' : 'Folder already exists.');
        } else {
          input.value = '';
          previewIcon = '📁';
          iconPreview.textContent = '📁';
          renderList(true);
        }
      } finally {
        creating = false;
      }
    }

    addBtn.addEventListener('click', handleCreate);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleCreate();
      }
    });

    newRow.appendChild(iconPreview);
    newRow.appendChild(input);
    newRow.appendChild(addBtn);

    pop.appendChild(header);
    pop.appendChild(warnEl);
    pop.appendChild(listEl);
    pop.appendChild(newRow);
    document.body.appendChild(pop);

    let refTop = 100;
    let refLeft = 100;
    if (anchorOrPoint && typeof anchorOrPoint.getBoundingClientRect === 'function') {
      const rect = anchorOrPoint.getBoundingClientRect();
      refTop = rect.bottom + 6;
      refLeft = rect.left;
    } else if (anchorOrPoint && Number.isFinite(anchorOrPoint.clientX)) {
      refTop = anchorOrPoint.clientY + 4;
      refLeft = anchorOrPoint.clientX + 4;
    }
    const top = Math.min(global.innerHeight - 370, Math.max(12, refTop));
    const left = Math.min(global.innerWidth - 272, Math.max(12, refLeft));
    pop.style.top = top + 'px';
    pop.style.left = left + 'px';

    const onOutsidePointer = (ev) => {
      if (!pop.contains(ev.target) && ev.target !== anchorOrPoint) {
        closePopover();
      }
    };
    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        closePopover();
      }
    };
    const onScroll = (ev) => {
      if (ev.target && pop.contains(ev.target)) return;
      closePopover();
    };

    document.addEventListener('pointerdown', onOutsidePointer, { capture: true, signal });
    global.addEventListener('keydown', onKeyDown, { capture: true, signal });
    global.addEventListener('scroll', onScroll, { capture: true, passive: true, signal });
  }

  function getCardPosition(state) {
    const pos = state.folders_card_icon_position || 'meta';
    if (
      pos === 'meta' ||
      pos === 'top-left' ||
      pos === 'top-right' ||
      pos === 'bottom-left' ||
      pos === 'bottom-right'
    ) {
      return pos;
    }
    return 'meta';
  }

  function findMetaSlot(card) {
    return card.querySelector(
      'yt-lockup-metadata-view-model .ytContentMetadataViewModelMetadataRow, #meta #channel-name, ytd-video-meta-block #channel-name, #metadata #byline-container'
    );
  }

  function processCardAssignButton(card, folders, pos, label, cardSig, force) {
    if (!card) return;
    if (!force && (processedCardButtons.has(card) || (card.dataset && card.dataset.dytFolderSig === cardSig))) {
      return;
    }
    if (card.parentElement && card.parentElement.closest(CARD_SELECTOR)) return;

    const channels = extractChannelsFromEl(card);
    const primary = channels[0];
    if (!primary) return;

    processedCardButtons.add(card);
    if (card.dataset) {
      card.dataset.dytFolderProcessed = '1';
      card.dataset.dytFolderSig = cardSig;
    }

    const matchedFolders = findFoldersForChannels(channels, folders);
    const isAssigned = matchedFolders.length > 0;
    const firstFolder = matchedFolders[0] || null;

    let btn = card.querySelector('.dyt-folder-card-btn');
    const metaSlot = pos === 'meta' ? findMetaSlot(card) : null;
    const effectivePos = pos === 'meta' && !metaSlot ? 'top-right' : pos;
    const targetParent = effectivePos === 'meta' && metaSlot ? metaSlot : card;

    if (btn && btn.parentElement !== targetParent) {
      btn.remove();
      btn = null;
    }

    if (!btn) {
      if (effectivePos !== 'meta') {
        card.classList.add('dyt-pos-rel');
      }
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dyt-folder-card-btn pos-' + effectivePos;

      card.addEventListener('mouseenter', () => {
        if (!btn.classList.contains('pos-meta')) {
          btn.style.display = 'flex';
        }
      });
      card.addEventListener('mouseleave', () => {
        if (!btn.classList.contains('pos-meta') && !btn.classList.contains('is-assigned')) {
          btn.style.display = 'none';
        }
      });
      const stopCardLink = (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      };
      btn.addEventListener('pointerdown', stopCardLink, { capture: true });
      btn.addEventListener('mousedown', stopCardLink, { capture: true });
      btn.addEventListener(
        'click',
        (e) => {
          stopCardLink(e);
          const currentChannels = extractChannelsFromEl(card);
          openFolderPopover(btn, currentChannels[0] || primary, DeepYt.state);
        },
        { capture: true }
      );
      targetParent.appendChild(btn);
    } else {
      btn.classList.remove(
        'pos-meta',
        'pos-top-left',
        'pos-top-right',
        'pos-bottom-left',
        'pos-bottom-right'
      );
      btn.classList.add('pos-' + effectivePos);
    }

    // Eski inline konum/display kalıntılarını temizle
    btn.style.removeProperty('top');
    btn.style.removeProperty('left');
    btn.style.removeProperty('right');
    btn.style.removeProperty('bottom');

    btn.textContent = '';
    if (isAssigned && firstFolder) {
      btn.classList.add('is-assigned');
      btn.style.display = effectivePos === 'meta' ? 'inline-flex' : 'flex';
      btn.style.setProperty('--dyt-card-color', firstFolder.color || '#e11d48');
      btn.appendChild(createFolderIconEl(firstFolder));
      btn.title = matchedFolders.map((f) => f.name).join(', ') + ' — ' + primary.name;
    } else {
      btn.classList.remove('is-assigned');
      btn.style.removeProperty('--dyt-card-color');
      if (effectivePos === 'meta') {
        btn.style.display = 'inline-flex';
      } else if (!card.matches(':hover')) {
        btn.style.display = 'none';
      }
      btn.textContent = '📁';
      btn.title = label + ': ' + primary.name;
    }
  }

  function injectAssignButtons(state, context, force) {
    const lang = state.language || 'tr';
    const label = DeepYt.t ? DeepYt.t('folderAddTo', lang) : 'Klasöre Ekle';
    const folders = getSortedFolders(state);
    const pos = getCardPosition(state);
    const posChanged = pos !== lastIconPos;
    lastIconPos = pos;

    // Watch sayfası
    if (context && context.page === 'watch') {
      const owner = document.querySelector('ytd-watch-metadata #owner');
      if (owner && !owner.querySelector('.dyt-folder-assign-btn')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dyt-folder-assign-btn';
        btn.textContent = '📁 ' + label;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          openFolderPopover(btn, extractChannelFromWatchPage(), DeepYt.state);
        });
        owner.appendChild(btn);
      }
    }

    // Kanal sayfası
    if (context && context.page === 'channel') {
      const browses = document.querySelectorAll('ytd-browse[page-subtype="channels"]');
      let activeBrowse = document;
      for (let i = 0; i < browses.length; i++) {
        if (!browses[i].hasAttribute('hidden') && browses[i].offsetParent !== null) {
          activeBrowse = browses[i];
          break;
        }
      }
      const headerBtns = activeBrowse.querySelector(
        'yt-page-header-view-model yt-flexible-actions-view-model, ytd-c4-tabbed-header-renderer #buttons, #channel-header #buttons, yt-flexible-actions-view-model'
      );
      if (headerBtns) {
        const chInfo = extractChannelFromChannelPage();
        const chMatched = chInfo ? findFoldersForChannels([chInfo], folders) : [];
        let btn = headerBtns.querySelector('.dyt-folder-assign-btn');
        if (!btn) {
          btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'dyt-folder-assign-btn';
          btn.addEventListener(
            'click',
            (e) => {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation();
              openFolderPopover(btn, extractChannelFromChannelPage(), DeepYt.state);
            },
            { capture: true }
          );
          headerBtns.appendChild(btn);
        }
        if (chMatched.length > 0) {
          btn.textContent = '📁 ' + chMatched.map((f) => f.name).join(', ');
          btn.style.borderColor = chMatched[0].color || 'var(--dyt-accent)';
        } else {
          btn.textContent = '📁 ' + label;
          btn.style.removeProperty('border-color');
        }
      }
    }

    const cards = document.querySelectorAll(CARD_SELECTOR);
    const cardSig = `${lastFoldersFingerprint}|${pos}`;
    for (let i = 0; i < cards.length; i++) {
      processCardAssignButton(cards[i], folders, pos, label, cardSig, Boolean(force || posChanged));
    }
  }

  // =========================================================================
  // 2. /feed/subscriptions Yatay Klasör Çip Barı & Filtreleme
  // =========================================================================
  function resolveActiveFolderId(state) {
    try {
      const urlParam = new URL(global.location.href).searchParams.get('dyt_folder');
      if (urlParam) return urlParam;
    } catch {
      // yoksay
    }
    if (activeFolderId) return activeFolderId;
    return state.folders_default_sub_folder || '__all__';
  }

  function setActiveFolder(folderId) {
    activeFolderId = folderId;
    autoLoadTurns = 0;
    lastAutoLoadFolder = folderId;
    try {
      const u = new URL(global.location.href);
      if (folderId === '__all__') {
        u.searchParams.delete('dyt_folder');
      } else {
        u.searchParams.set('dyt_folder', folderId);
      }
      global.history.replaceState(null, '', u.toString());
    } catch {
      // yoksay
    }
    if (DeepYt.observer) {
      DeepYt.observer.trigger('folder-select');
    }
  }

  function triggerLoadMoreVideos() {
    const subsPage = document.querySelector('ytd-browse[page-subtype="subscriptions"]');
    if (!subsPage) return false;
    const cont = subsPage.querySelector('ytd-continuation-item-renderer');
    if (cont) {
      cont.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return true;
    }
    return false;
  }

  function renderChipBar(subsPage, state, currentId, folders) {
    const lang = state.language || 'tr';
    const sig = JSON.stringify({
      currentId,
      lang,
      folders: folders.map((f) => [
        f.id,
        f.name,
        f.icon,
        Boolean(f.customIcon),
        f.color,
        f.channels.length,
      ]),
    });

    let bar = document.getElementById('dyt-folder-chip-bar');
    if (bar && sig === lastChipSignature) return;

    lastChipSignature = sig;
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'dyt-folder-chip-bar';
      bar.className = 'dyt-folder-chip-bar';
      const anchor = subsPage.querySelector('#header, ytd-rich-grid-renderer, #contents');
      if (anchor && anchor.parentElement) {
        anchor.parentElement.insertBefore(bar, anchor);
      } else {
        subsPage.prepend(bar);
      }
    }
    bar.textContent = '';

    const makeChip = (id, fldObj, fallbackText, count, color) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dyt-folder-chip' + (currentId === id ? ' is-active' : '');
      if (color) btn.style.setProperty('--dyt-chip-color', color);

      if (fldObj) {
        btn.appendChild(createFolderIconEl(fldObj));
      }

      const lbl = document.createElement('span');
      lbl.textContent = fldObj ? fldObj.name : fallbackText;
      btn.appendChild(lbl);

      if (typeof count === 'number') {
        const c = document.createElement('span');
        c.className = 'dyt-folder-chip-count';
        c.textContent = `(${count})`;
        btn.appendChild(c);
      }

      btn.addEventListener('click', () => setActiveFolder(id));
      return btn;
    };

    bar.appendChild(
      makeChip('__all__', null, DeepYt.t ? DeepYt.t('folderAll', lang) : 'Tümü', null, null)
    );
    bar.appendChild(
      makeChip(
        '__uncategorized__',
        null,
        DeepYt.t ? DeepYt.t('folderUncategorized', lang) : 'Klasörsüzler',
        null,
        null
      )
    );

    for (const fld of folders) {
      bar.appendChild(makeChip(fld.id, fld, fld.name, fld.channels.length, fld.color));
    }

    if (currentId !== '__all__') {
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'dyt-folder-load-more';
      loadBtn.textContent = DeepYt.t ? DeepYt.t('folderLoadMore', lang) : 'Daha fazla yükle';
      loadBtn.addEventListener('click', () => triggerLoadMoreVideos());
      bar.appendChild(loadBtn);
    }
  }

  function applyFolderFilter(subsPage, currentId, folders) {
    const activeFolder = folders.find((f) => f.id === currentId) || null;
    const index = getFolderIndex(folders);
    const activeKeySet = activeFolder ? index.byFolderId.get(activeFolder.id) : null;
    const cards = subsPage.querySelectorAll(
      'ytd-rich-item-renderer, ytd-grid-video-renderer, yt-lockup-view-model'
    );
    let visibleCount = 0;

    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      if (card.parentElement && card.parentElement.closest('ytd-rich-item-renderer, ytd-grid-video-renderer')) {
        continue;
      }

      if (currentId === '__all__') {
        if (card.hasAttribute('data-dyt-folder-hidden')) {
          card.removeAttribute('data-dyt-folder-hidden');
        }
        if ('inert' in card && card.inert) card.inert = false;
        visibleCount++;
        continue;
      }

      const { channels, keys } = getCachedCardChannels(card);
      let show = false;
      if (currentId === '__uncategorized__') {
        show = channels.length > 0 ? !keys.some((k) => index.allKeys.has(k)) : true;
      } else if (activeFolder && activeKeySet) {
        for (let k = 0; k < keys.length; k++) {
          if (activeKeySet.has(keys[k])) {
            show = true;
            break;
          }
        }
        if (show && activeFolder.hideShorts && card.getAttribute('data-dyt-is-short') === 'true') {
          show = false;
        }
      }

      if (show) {
        card.removeAttribute('data-dyt-folder-hidden');
        if ('inert' in card && card.inert) card.inert = false;
        visibleCount++;
      } else {
        card.setAttribute('data-dyt-folder-hidden', 'true');
        if ('inert' in card) card.inert = true;
        const videos = card.querySelectorAll('video');
        for (let vIdx = 0; vIdx < videos.length; vIdx++) {
          const v = videos[vIdx];
          try {
            if (!v.paused) v.pause();
            if (v.preload !== 'none') v.preload = 'none';
          } catch {
            // yoksay
          }
        }
      }
    }

    if (currentId !== '__all__' && visibleCount < 6 && cards.length > 0) {
      if (lastAutoLoadFolder !== currentId) {
        lastAutoLoadFolder = currentId;
        autoLoadTurns = 0;
      }
      if (autoLoadTurns < 5) {
        const cont = subsPage.querySelector('ytd-continuation-item-renderer');
        if (cont) {
          autoLoadTurns += 1;
          cont.scrollIntoView({ block: 'end' });
        }
      }
    }
  }

  function handleSubscriptionsPage(state) {
    const subsPage = document.querySelector('ytd-browse[page-subtype="subscriptions"]');
    if (!subsPage) return;

    if (global.location.href !== lastSubsUrl) {
      lastSubsUrl = global.location.href;
      try {
        const param = new URL(global.location.href).searchParams.get('dyt_folder');
        if (param) activeFolderId = param;
      } catch {
        // yoksay
      }
    }

    const currentId = resolveActiveFolderId(state);
    activeFolderId = currentId;
    const folders = getSortedFolders(state);

    renderChipBar(subsPage, state, currentId, folders);
    applyFolderFilter(subsPage, currentId, folders);
  }

  // =========================================================================
  // 3. Sol Menü "Klasörlerim" + Sağ Tık Bağlam Menüsü + Abonelikler Sağ Tık
  // =========================================================================
  function openSidebarFolderContextMenu(ev, fld, lang) {
    closeContextMenu();
    closePopover();

    contextMenuAbortController = new AbortController();
    const { signal } = contextMenuAbortController;

    const menu = document.createElement('div');
    menu.id = 'dyt-folder-context-menu';
    menu.className = 'dyt-folder-context-menu';

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'dyt-folder-context-item';
    renameBtn.textContent = '✎ ' + (lang === 'tr' ? 'Yeniden Adlandır' : 'Rename');
    renameBtn.addEventListener('click', async () => {
      closeContextMenu();
      const next = globalThis.prompt(
        lang === 'tr' ? 'Klasörün yeni adı:' : 'New folder name:',
        fld.name
      );
      if (next && next.trim()) {
        await renameFolderById(fld.id, next.trim());
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'dyt-folder-context-item is-danger';
    delBtn.textContent = '🗑 ' + (lang === 'tr' ? 'Klasörü Sil' : 'Delete Folder');
    let confirming = false;
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirming) {
        confirming = true;
        delBtn.textContent = '⚠ ' + (lang === 'tr' ? 'Emin misin? (Tekrar Tıkla)' : 'Confirm Delete');
        return;
      }
      closeContextMenu();
      await deleteFolderById(fld.id);
    });

    menu.appendChild(renameBtn);
    menu.appendChild(delBtn);
    document.body.appendChild(menu);

    const top = Math.min(global.innerHeight - 100, Math.max(8, ev.clientY + 2));
    const left = Math.min(global.innerWidth - 190, Math.max(8, ev.clientX + 2));
    menu.style.top = top + 'px';
    menu.style.left = left + 'px';

    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!menu.contains(e.target)) closeContextMenu();
      },
      { capture: true, signal }
    );
    global.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') closeContextMenu();
      },
      { capture: true, signal }
    );
    global.addEventListener(
      'scroll',
      () => closeContextMenu(),
      { capture: true, passive: true, signal }
    );
  }

  function placeSidebarSection(sec, subsSection, sectionsRoot, orderPos) {
    const container = sectionsRoot || (subsSection && subsSection.parentElement);
    if (!sec || !container) return;

    if (orderPos === 'top') {
      if (container.firstElementChild !== sec) {
        container.insertBefore(sec, container.firstElementChild);
      }
      return;
    }

    if (orderPos === 'bottom') {
      if (container.lastElementChild !== sec) {
        container.appendChild(sec);
      }
      return;
    }

    // Varsayılan: 'above_subscriptions' (Siz bölümünün altı, Aboneliklerin üstü)
    if (subsSection && subsSection.parentElement === container) {
      if (sec.nextElementSibling !== subsSection) {
        container.insertBefore(sec, subsSection);
      }
    }
  }

  function renderSidebarFolders(subsSection, state, folders, sectionsRoot) {
    const pos = state.folders_sidebar_position || 'above';
    const orderPos = state.sidebar_folders_position || 'above_subscriptions';
    const existing = document.getElementById('dyt-folder-sidebar-section');
    const lang = state.language || 'tr';
    const uniqueTotal = countUniqueFolderedChannels(folders);

    const sig = buildSidebarSignature(pos, orderPos, lang, folders, uniqueTotal);

    if (existing && sig === lastSidebarSignature) {
      placeSidebarSection(existing, subsSection, sectionsRoot, orderPos);
      return;
    }
    lastSidebarSignature = sig;

    const sec = existing || document.createElement('div');
    sec.id = 'dyt-folder-sidebar-section';
    sec.className = 'dyt-folder-sidebar-section';
    sec.textContent = '';

    const header = document.createElement('div');
    header.className = 'dyt-folder-sidebar-header';
    const headerText = document.createElement('span');
    headerText.id = 'dyt-folder-sidebar-header-text';
    const baseTitle = DeepYt.t ? DeepYt.t('foldersTitle', lang) : 'Klasörlerim';
    headerText.textContent = `${baseTitle} (${uniqueTotal})`;
    header.appendChild(headerText);
    sec.appendChild(header);

    for (const fld of folders) {
      const item = document.createElement('div');
      item.className = 'dyt-folder-sidebar-item';
      item.dataset.dytFolderId = fld.id;

      const row = document.createElement('div');
      row.className = 'dyt-folder-sidebar-row' + (activeFolderId === fld.id ? ' is-active' : '');

      const dot = document.createElement('span');
      dot.className = 'dyt-folder-sidebar-dot';
      dot.style.background = fld.color || '#e11d48';

      const iconNode = createFolderIconEl(fld);

      const nameSpan = document.createElement('span');
      nameSpan.className = 'dyt-folder-sidebar-name';
      nameSpan.textContent = `${fld.name} (${fld.channels.length})`;

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'dyt-folder-sidebar-toggle';
      toggleBtn.textContent = fld.collapsed ? '▸' : '▾';
      toggleBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const next = JSON.parse(JSON.stringify(DeepYt.state.folders || []));
        const target = next.find((x) => x.id === fld.id);
        if (target) {
          target.collapsed = !target.collapsed;
          await saveFoldersAndRefresh(next);
        }
      });

      row.addEventListener('click', () => {
        const targetUrl = `${global.location.origin}/feed/subscriptions?dyt_folder=${encodeURIComponent(fld.id)}`;
        if (global.location.pathname === '/feed/subscriptions') {
          setActiveFolder(fld.id);
        } else {
          global.location.href = targetUrl;
        }
      });

      row.addEventListener(
        'contextmenu',
        (e) => {
          if (e.shiftKey) return;
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          openSidebarFolderContextMenu(e, fld, lang);
        },
        { capture: true }
      );

      row.appendChild(dot);
      row.appendChild(iconNode);
      row.appendChild(nameSpan);
      row.appendChild(toggleBtn);
      item.appendChild(row);

      if (!fld.collapsed && fld.channels.length > 0) {
        const chList = document.createElement('div');
        chList.className = 'dyt-folder-sidebar-channels';
        for (const ch of fld.channels) {
          chList.appendChild(createSidebarChannelLink(ch));
        }
        item.appendChild(chList);
      }

      sec.appendChild(item);
    }

    placeSidebarSection(sec, subsSection, sectionsRoot, orderPos);
  }

  function findSubscriptionsSection() {
    const direct = document.querySelector(
      'ytd-guide-section-renderer:has(a[href="/feed/subscriptions"]):not(:has(a[href="/"]))'
    );
    if (direct) return direct;
    const byAllSubs = document.querySelector('ytd-guide-section-renderer:has(a[href="/feed/channels"])');
    if (byAllSubs) return byAllSubs;
    const sections = document.querySelectorAll('ytd-guide-section-renderer');
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].querySelector('ytd-guide-entry-renderer a[href^="/@"], ytd-guide-entry-renderer a[href^="/channel/"]')) {
        return sections[i];
      }
    }
    return null;
  }

  function bindDocumentContextDelegation() {
    if (docContextDelegated) return;
    const doc = global.document;
    if (!doc || typeof doc.addEventListener !== 'function') return;
    docContextDelegated = true;

    doc.addEventListener(
      'contextmenu',
      (e) => {
        if (!e || e.shiftKey) return;
        const cfg = DeepYt.state || {};
        if (cfg.global_enable !== true || cfg.folders_enabled !== true) return;

        const rawTarget = e.target;
        const el =
          rawTarget && rawTarget.nodeType === 1
            ? rawTarget
            : rawTarget && rawTarget.parentElement
              ? rawTarget.parentElement
              : null;
        if (!el || typeof el.closest !== 'function') return;

        // Klasörlerim bölümünün kendi sağ tık menüsüne dokunma
        if (el.closest('#dyt-folder-sidebar-section')) return;

        // 1. Sol menüdeki abonelik kanalları
        const guideEntry = el.closest('ytd-guide-entry-renderer');
        if (guideEntry) {
          const ch = extractGuideEntryChannel(guideEntry);
          if (!ch) return;
          e.preventDefault();
          e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') {
            e.stopImmediatePropagation();
          }
          openFolderPopover({ clientX: e.clientX, clientY: e.clientY }, ch, cfg, {
            sidebarEntry: guideEntry,
          });
          return;
        }

        // 2. Video kartındaki kanal linki
        const channelLink = el.closest(
          'a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"]'
        );
        if (channelLink) {
          const cardOrMeta = channelLink.closest(
            'ytd-channel-name, ytd-rich-item-renderer, ytd-grid-video-renderer, ytd-video-renderer, ytd-compact-video-renderer, yt-lockup-view-model'
          );
          if (!cardOrMeta) return;
          const ch = extractChannelFromEl(cardOrMeta);
          if (!ch) return;
          e.preventDefault();
          e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') {
            e.stopImmediatePropagation();
          }
          openFolderPopover({ clientX: e.clientX, clientY: e.clientY }, ch, cfg);
        }
      },
      { capture: true }
    );
  }

  function bindSidebarContextDelegation(_subsSection) {
    bindDocumentContextDelegation();
  }

  function checkSidebarExpander(subsSection, state) {
    if (!subsSection) return;
    const hideAssigned = state && state.folders_hide_assigned_in_main_sidebar === true;
    const collapsible = subsSection.querySelector('ytd-guide-collapsible-entry-renderer');
    if (!collapsible) return;

    const expanderItem = collapsible.querySelector('#expander-item');
    const collapserItem = collapsible.querySelector('#collapser-item');

    if (!hideAssigned) {
      if (expanderItem) {
        expanderItem.removeAttribute('data-dyt-sidebar-hidden');
        expanderItem.removeAttribute('data-dyt-sidebar-folder-hidden');
      }
      if (collapserItem) {
        collapserItem.removeAttribute('data-dyt-sidebar-hidden');
        collapserItem.removeAttribute('data-dyt-sidebar-folder-hidden');
      }
      return;
    }

    const entries = subsSection.querySelectorAll('ytd-guide-entry-renderer');
    let visibleUncategorized = 0;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!extractGuideEntryChannel(entry)) continue;
      if (entry.getAttribute('data-dyt-sidebar-hidden') !== 'true') {
        visibleUncategorized += 1;
      }
    }

    const isExpanded = collapsible.hasAttribute('expanded');
    if (
      visibleUncategorized < 7 &&
      !isExpanded &&
      expanderItem &&
      subsSection.dataset.dytAutoExpanded !== '1'
    ) {
      subsSection.dataset.dytAutoExpanded = '1';
      const clickTarget =
        expanderItem.querySelector('a#endpoint, tp-yt-paper-item, a') || expanderItem;
      clickTarget.click();
      return;
    }

    if ((isExpanded || subsSection.dataset.dytAutoExpanded === '1') && visibleUncategorized === 0) {
      if (expanderItem) {
        expanderItem.setAttribute('data-dyt-sidebar-hidden', 'true');
        expanderItem.setAttribute('data-dyt-sidebar-folder-hidden', 'true');
      }
      if (collapserItem) {
        collapserItem.setAttribute('data-dyt-sidebar-hidden', 'true');
        collapserItem.setAttribute('data-dyt-sidebar-folder-hidden', 'true');
      }
    } else {
      if (expanderItem) {
        expanderItem.removeAttribute('data-dyt-sidebar-hidden');
        expanderItem.removeAttribute('data-dyt-sidebar-folder-hidden');
      }
      if (collapserItem) {
        collapserItem.removeAttribute('data-dyt-sidebar-hidden');
        collapserItem.removeAttribute('data-dyt-sidebar-folder-hidden');
      }
    }
  }

  function hideCategorizedSidebarEntries(subsSection, state, folders) {
    bindSidebarContextDelegation(subsSection);

    const entries = subsSection.querySelectorAll('ytd-guide-entry-renderer');
    const hideAssigned = state.folders_hide_assigned_in_main_sidebar === true;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const ch = extractGuideEntryChannel(entry);

      if (!hideAssigned || !ch) {
        entry.removeAttribute('data-dyt-sidebar-hidden');
        entry.removeAttribute('data-dyt-sidebar-folder-hidden');
        entry.style.removeProperty('display');
        continue;
      }

      if (findFoldersForChannels([ch], folders).length > 0) {
        entry.setAttribute('data-dyt-sidebar-hidden', 'true');
        entry.setAttribute('data-dyt-sidebar-folder-hidden', 'true');
      } else {
        entry.removeAttribute('data-dyt-sidebar-hidden');
        entry.removeAttribute('data-dyt-sidebar-folder-hidden');
        entry.style.removeProperty('display');
      }
    }

    checkSidebarExpander(subsSection, state);
  }

  function handleSidebarFolders(state) {
    const pos = state.folders_sidebar_position || 'above';
    const orderPos = state.sidebar_folders_position || 'above_subscriptions';
    const existing = document.getElementById('dyt-folder-sidebar-section');
    const sectionsRoot = document.querySelector('ytd-guide-renderer #sections, #sections');
    const subsSection = findSubscriptionsSection();

    if (subsSection) {
      bindSidebarContextDelegation(subsSection);
    }

    if (pos === 'hidden') {
      if (existing) existing.remove();
      if (subsSection) subsSection.style.removeProperty('display');
      return;
    }

    if (orderPos === 'above_subscriptions' && !subsSection) {
      return;
    }

    if (!subsSection && !sectionsRoot) {
      return;
    }

    if (subsSection) {
      if (pos === 'replace') {
        subsSection.style.display = 'none';
      } else {
        subsSection.style.removeProperty('display');
      }
    }

    const folders = getSortedFolders(state);
    renderSidebarFolders(subsSection, state, folders, sectionsRoot);
    if (subsSection) {
      hideCategorizedSidebarEntries(subsSection, state, folders);
    }
  }

  // =========================================================================
  // 4. /feed/channels Toplu Klasörleme Modalı
  // =========================================================================
  function collectSubscribedChannelsFromDom() {
    const renderers = document.querySelectorAll('ytd-channel-renderer');
    const result = [];
    for (let i = 0; i < renderers.length; i++) {
      const ch = extractChannelFromEl(renderers[i]);
      if (ch) result.push(ch);
    }
    return result;
  }

  function openBulkAssignModal(state) {
    const prev = document.getElementById('dyt-folder-bulk-modal');
    if (prev) prev.remove();

    const lang = state.language || 'tr';
    const folders = getSortedFolders(state);
    const channels = collectSubscribedChannelsFromDom();

    const backdrop = document.createElement('div');
    backdrop.id = 'dyt-folder-bulk-modal';
    backdrop.className = 'dyt-folder-modal-backdrop';

    const modal = document.createElement('div');
    modal.className = 'dyt-folder-modal';

    const header = document.createElement('div');
    header.className = 'dyt-folder-popover-header';
    const title = document.createElement('span');
    title.textContent = DeepYt.t ? DeepYt.t('folderBulkAssign', lang) : 'Toplu Klasörle';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'dyt-folder-popover-close';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => backdrop.remove());
    header.appendChild(title);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'dyt-folder-modal-body';

    const folderSelect = document.createElement('select');
    folderSelect.className = 'dyt-folder-input';
    for (const fld of folders) {
      const opt = document.createElement('option');
      opt.value = fld.id;
      opt.textContent = `${fld.icon || '📁'} ${fld.name}`;
      folderSelect.appendChild(opt);
    }

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'dyt-folder-input';
    searchInput.placeholder = DeepYt.t ? DeepYt.t('searchPlaceholder', lang) : 'Kanal ara...';

    const listBox = document.createElement('div');
    listBox.className = 'dyt-folder-modal-channels';
    const selectedSet = new Set();

    function syncInitialSelection() {
      selectedSet.clear();
      const target = folders.find((f) => f.id === folderSelect.value);
      if (!target) return;
      channels.forEach((ch, idx) => {
        if (isChannelInFolder(ch, target)) selectedSet.add(idx);
      });
    }

    function renderChannels() {
      listBox.textContent = '';
      const q = normText(searchInput.value);
      channels.forEach((ch, idx) => {
        if (q && !normText(ch.name + ' ' + ch.handle).includes(q)) return;
        const row = document.createElement('label');
        row.className = 'dyt-folder-popover-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = selectedSet.has(idx);
        cb.addEventListener('change', () => {
          if (cb.checked) selectedSet.add(idx);
          else selectedSet.delete(idx);
        });
        const span = document.createElement('span');
        span.textContent = ch.name + (ch.handle ? ` (${ch.handle})` : '');
        row.appendChild(cb);
        row.appendChild(span);
        listBox.appendChild(row);
      });
    }

    folderSelect.addEventListener('change', () => {
      syncInitialSelection();
      renderChannels();
    });
    searchInput.addEventListener('input', renderChannels);

    syncInitialSelection();
    renderChannels();

    body.appendChild(folderSelect);
    body.appendChild(searchInput);
    body.appendChild(listBox);

    const footer = document.createElement('div');
    footer.className = 'dyt-folder-modal-footer';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'dyt-folder-btn-secondary';
    cancelBtn.textContent = DeepYt.t ? DeepYt.t('folderCancel', lang) : 'İptal';
    cancelBtn.addEventListener('click', () => backdrop.remove());

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'dyt-folder-btn-primary';
    saveBtn.textContent = DeepYt.t ? DeepYt.t('folderSave', lang) : 'Kaydet';
    saveBtn.addEventListener('click', async () => {
      const targetId = folderSelect.value;
      if (!targetId) return;
      const nextFolders = JSON.parse(JSON.stringify(DeepYt.state.folders || []));
      const target = nextFolders.find((f) => f.id === targetId);
      if (target) {
        target.channels = Array.from(selectedSet).map((idx) => channels[idx]);
        await saveFoldersAndRefresh(nextFolders);
      }
      backdrop.remove();
    });

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    modal.appendChild(header);
    modal.appendChild(body);
    modal.appendChild(footer);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
  }

  function handleChannelsPage(state) {
    const browse = document.querySelector('ytd-browse[page-subtype="channels"]');
    if (!browse) return;
    if (document.getElementById('dyt-folder-bulk-bar')) return;

    const lang = state.language || 'tr';
    const bar = document.createElement('div');
    bar.id = 'dyt-folder-bulk-bar';
    bar.className = 'dyt-folder-bulk-bar';

    const info = document.createElement('span');
    info.textContent = 'DeepYt — ' + (DeepYt.t ? DeepYt.t('foldersTitle', lang) : 'Klasörlerim');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dyt-folder-btn-primary';
    btn.textContent = DeepYt.t ? DeepYt.t('folderBulkAssign', lang) : 'Toplu Klasörle';
    btn.addEventListener('click', () => openBulkAssignModal(DeepYt.state));

    bar.appendChild(info);
    bar.appendChild(btn);
    browse.prepend(bar);
  }

  // =========================================================================
  // Ana Çalıştırıcı
  // =========================================================================
  function cleanupIfDisabled() {
    ['dyt-folder-chip-bar', 'dyt-folder-sidebar-section', 'dyt-folder-bulk-bar'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.remove();
    });
    const hiddenCards = document.querySelectorAll('[data-dyt-folder-hidden="true"]');
    for (let i = 0; i < hiddenCards.length; i++) {
      hiddenCards[i].removeAttribute('data-dyt-folder-hidden');
      if ('inert' in hiddenCards[i] && hiddenCards[i].inert) hiddenCards[i].inert = false;
    }
    closePopover();
    closeContextMenu();
  }

  function flushPendingSyncCards() {
    syncRafId = null;
    if (pendingSyncNodes.size === 0) return;

    const nodes = Array.from(pendingSyncNodes);
    pendingSyncNodes.clear();

    const cfg = DeepYt.state || {};
    if (cfg.global_enable !== true || cfg.folders_enabled !== true) return;

    const folders = getSortedFolders(cfg);
    const pos = getCardPosition(cfg);
    const lang = cfg.language || 'tr';
    const label = DeepYt.t ? DeepYt.t('folderAddTo', lang) : 'Klasöre Ekle';
    const cardSig = `${buildFoldersFingerprint(cfg.folders)}|${pos}`;
    const path = global.location ? String(global.location.pathname || '') : '';
    const isSubs = path.startsWith('/feed/subscriptions');
    const subsPage = isSubs ? document.querySelector('ytd-browse[page-subtype="subscriptions"]') : null;
    const currentId = isSubs ? resolveActiveFolderId(cfg) : '__all__';
    const activeFolder = isSubs ? folders.find((f) => f.id === currentId) || null : null;
    const index = isSubs && currentId !== '__all__' ? getFolderIndex(folders) : null;
    const activeKeySet = activeFolder && index ? index.byFolderId.get(activeFolder.id) : null;

    for (let n = 0; n < nodes.length; n++) {
      const root = nodes[n];
      if (!root || !root.isConnected) continue;

      const cardList = [];
      if (typeof root.matches === 'function' && root.matches(CARD_SELECTOR)) {
        cardList.push(root);
      } else if (typeof root.querySelectorAll === 'function') {
        const found = root.querySelectorAll(CARD_SELECTOR);
        for (let i = 0; i < found.length; i++) cardList.push(found[i]);
      }

      for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        if (card.parentElement && card.parentElement.closest(CARD_SELECTOR)) continue;

        processCardAssignButton(card, folders, pos, label, cardSig, false);

        if (subsPage && currentId !== '__all__' && index) {
          const { channels, keys } = getCachedCardChannels(card);
          let show = false;
          if (currentId === '__uncategorized__') {
            show = channels.length > 0 ? !keys.some((k) => index.allKeys.has(k)) : true;
          } else if (activeFolder && activeKeySet) {
            for (let k = 0; k < keys.length; k++) {
              if (activeKeySet.has(keys[k])) {
                show = true;
                break;
              }
            }
            if (show && activeFolder.hideShorts && card.getAttribute('data-dyt-is-short') === 'true') {
              show = false;
            }
          }
          if (show) {
            card.removeAttribute('data-dyt-folder-hidden');
            if ('inert' in card && card.inert) card.inert = false;
          } else {
            card.setAttribute('data-dyt-folder-hidden', 'true');
            if ('inert' in card) card.inert = true;
          }
        }
      }
    }
  }

  function scheduleSyncCardsRaf() {
    if (syncRafId !== null) return;
    if (typeof global.requestAnimationFrame === 'function') {
      syncRafId = global.requestAnimationFrame(flushPendingSyncCards);
    } else {
      syncRafId = global.setTimeout(flushPendingSyncCards, 0);
    }
  }

  function syncNode(node) {
    if (!node || node.nodeType !== 1) return;
    const tag = node.tagName;
    if (
      tag === 'YTD-RICH-GRID-SLIM-MEDIA' ||
      tag === 'YTD-GHOST-GRID-RENDERER' ||
      tag === 'TP-YT-PAPER-SPINNER'
    ) {
      return;
    }

    const cfg = DeepYt.state || {};
    if (cfg.global_enable !== true || cfg.folders_enabled !== true) return;

    const sidebarMissing = !document.getElementById('dyt-folder-sidebar-section');
    const isGuideNode =
      (typeof node.matches === 'function' &&
        node.matches('ytd-guide-renderer, ytd-guide-section-renderer, ytd-guide-entry-renderer, #sections')) ||
      (typeof node.closest === 'function' &&
        Boolean(node.closest('ytd-guide-renderer, #sections'))) ||
      (typeof node.querySelector === 'function' &&
        Boolean(node.querySelector('ytd-guide-section-renderer, ytd-guide-entry-renderer, #sections')));

    if (isGuideNode && (sidebarMissing || (cfg.sidebar_folders_position || 'above_subscriptions') === 'above_subscriptions')) {
      handleSidebarFolders(cfg);
    }

    const path = global.location ? String(global.location.pathname || '') : '';
    if (path.startsWith('/feed/subscriptions') && !document.getElementById('dyt-folder-chip-bar')) {
      const subsPage = document.querySelector('ytd-browse[page-subtype="subscriptions"]');
      if (subsPage) {
        const currentId = resolveActiveFolderId(cfg);
        activeFolderId = currentId;
        renderChipBar(subsPage, cfg, currentId, getSortedFolders(cfg));
      }
    }

    const hasCards =
      (typeof node.matches === 'function' &&
        node.matches('ytd-rich-item-renderer, ytd-grid-video-renderer, yt-lockup-view-model, ytd-video-renderer, ytd-compact-video-renderer')) ||
      (typeof node.querySelector === 'function' &&
        Boolean(node.querySelector('ytd-rich-item-renderer, ytd-grid-video-renderer')));
    if (hasCards) {
      pendingSyncNodes.add(node);
      scheduleSyncCardsRaf();
    }
  }

  function run({ state, context, force } = {}) {
    const cfg = state || DeepYt.state || {};
    if (cfg.global_enable !== true || cfg.folders_enabled !== true) {
      cleanupIfDisabled();
      return;
    }

    const fp = buildFoldersFingerprint(cfg.folders);
    const foldersChanged = fp !== lastFoldersFingerprint;
    if (foldersChanged || force) {
      lastFoldersFingerprint = fp;
      processedCardButtons = new WeakSet();
    }

    handleSidebarFolders(cfg);
    injectAssignButtons(cfg, context, Boolean(force || foldersChanged));

    if (context && context.page === 'subs') {
      handleSubscriptionsPage(cfg);
    } else if (context && context.page === 'channels') {
      handleChannelsPage(cfg);
    }
  }

  bindDocumentContextDelegation();

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.folders = {
    run,
    syncNode,
    splitCollabNames,
    countUniqueFolderedChannels,
    getUniqueChannelKey,
    normalizeHandle,
    channelMatches,
    getFolderIndex,
    applyFolderFilter,
  };
})(globalThis);
