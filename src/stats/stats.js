'use strict';

/**
 * DeepYt — Tam Sayfa İzleme Analizi Paneli (Sıfır Harici Kütüphane, Inline SVG + CSS Grid)
 */
document.addEventListener('DOMContentLoaded', async () => {
  const DeepYt = globalThis.DeepYt || {};
  const extApi = DeepYt.extApi || globalThis.browser || globalThis.chrome;
  const storage = DeepYt.storage;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const $ = (id) => document.getElementById(id);

  let state = await storage.getAll();
  if (typeof storage.syncLegacyWatchTimeToStats === 'function') {
    const { stats: syncedStats, migrated } = storage.syncLegacyWatchTimeToStats(state);
    if (migrated) {
      state.watch_stats_v1 = syncedStats;
      await storage.set({ watch_stats_v1: syncedStats });
    }
  }
  let heatmapMonths = 6; // 3 | 6 | 12
  let rhythmRange = '7d'; // 'today' | '7d' | '30d' | 'all'
  let selectedDateKey = null;

  function lang() {
    return state.language === 'en' ? 'en' : 'tr';
  }

  function formatDuration(totalSec) {
    const sec = Math.max(0, Math.round(Number(totalSec) || 0));
    const l = lang();
    if (sec < 60) return `${sec} ${l === 'tr' ? 'sn' : 's'}`;
    const totalMins = Math.floor(sec / 60);
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (hrs <= 0) return `${mins} ${l === 'tr' ? 'dk' : 'm'}`;
    return `${hrs} ${l === 'tr' ? 'sa' : 'h'} ${mins} ${l === 'tr' ? 'dk' : 'm'}`;
  }

  function toDateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getOffsetDateKey(daysAgo) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - daysAgo);
    return toDateKey(d);
  }

  function getDaysMap() {
    const stats = state.watch_stats_v1;
    return stats && stats.days && typeof stats.days === 'object' ? stats.days : {};
  }

  function sumRangeSeconds(daysMap, startOffset, endOffset) {
    let total = 0;
    let sleep = 0;
    for (let i = startOffset; i <= endOffset; i++) {
      const day = daysMap[getOffsetDateKey(i)];
      if (!day) continue;
      total += Number(day.totalSec) || 0;
      if (state.watch_sleep_enabled && typeof storage.computeSleepSeconds === 'function') {
        sleep += storage.computeSleepSeconds(
          day.hours,
          state.watch_sleep_start || '00:30',
          state.watch_sleep_end || '07:00'
        );
      }
    }
    return { total, sleep };
  }

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function applyThemeAndHeader() {
    const l = lang();
    const theme = state.theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute(
      'data-oled',
      theme === 'dark' && state.theme_oled_black ? 'true' : 'false'
    );
    document.documentElement.lang = l;

    $('dyt-stats-title').textContent = l === 'tr' ? 'DeepYt İzleme Analizi' : 'DeepYt Watch Analytics';
    $('dyt-stats-subtitle').textContent =
      l === 'tr'
        ? 'Sıfır izleme, %100 yerel ve gizlilik odaklı istatistikler'
        : 'Zero tracking, 100% local privacy-first analytics';
    $('dyt-stats-lang-btn').textContent = l.toUpperCase();
    $('dyt-stats-theme-btn').textContent = theme === 'dark' ? '🌙' : '☀️';
    $('dyt-stats-refresh-btn').textContent = l === 'tr' ? '↻ Yenile' : '↻ Refresh';
  }

  function renderSummaryCards() {
    const l = lang();
    const grid = $('dyt-summary-grid');
    grid.replaceChildren();
    const daysMap = getDaysMap();

    const todayKey = getOffsetDateKey(0);
    const todayDay = daysMap[todayKey];
    const todaySec = todayDay ? Number(todayDay.totalSec) || 0 : 0;
    const todayVideos = todayDay ? Number(todayDay.videoCount) || 0 : 0;

    const thisWeek = sumRangeSeconds(daysMap, 0, 6);
    const prevWeek = sumRangeSeconds(daysMap, 7, 13);

    const allDays = Object.values(daysMap);
    const activeDayCount = allDays.filter((d) => (Number(d && d.totalSec) || 0) > 0).length;
    const totalAllSec = allDays.reduce((acc, d) => acc + (Number(d && d.totalSec) || 0), 0);
    const avgSec = activeDayCount > 0 ? Math.round(totalAllSec / activeDayCount) : 0;

    let trendText = '0%';
    let trendClass = '';
    if (prevWeek.total > 0) {
      const pct = Math.round(((thisWeek.total - prevWeek.total) / prevWeek.total) * 100);
      trendText = `${pct >= 0 ? '+' : ''}${pct}%`;
      trendClass = pct > 0 ? 'dyt-trend-up' : pct < 0 ? 'dyt-trend-down' : '';
    } else if (thisWeek.total > 0) {
      trendText = '+100%';
      trendClass = 'dyt-trend-up';
    }

    const cards = [
      {
        label: l === 'tr' ? 'Bugün' : 'Today',
        value: formatDuration(todaySec),
        sub: l === 'tr' ? `${todayVideos} video` : `${todayVideos} videos`,
      },
      {
        label: l === 'tr' ? 'Bu Hafta (7 Gün)' : 'This Week (7d)',
        value: formatDuration(thisWeek.total),
        sub: l === 'tr' ? `Önceki 7 gün: ${formatDuration(prevWeek.total)}` : `Prev 7d: ${formatDuration(prevWeek.total)}`,
      },
      {
        label: l === 'tr' ? 'Günlük Ortalama' : 'Daily Average',
        value: formatDuration(avgSec),
        sub: l === 'tr' ? `${activeDayCount} aktif gün` : `${activeDayCount} active days`,
      },
      {
        label: l === 'tr' ? 'Haftalık Trend' : 'Weekly Trend',
        value: trendText,
        valueClass: trendClass,
        sub: l === 'tr' ? 'Geçen haftaya göre' : 'vs previous 7 days',
      },
    ];

    if (state.watch_sleep_enabled) {
      const todaySleep =
        todayDay && typeof storage.computeSleepSeconds === 'function'
          ? storage.computeSleepSeconds(
              todayDay.hours,
              state.watch_sleep_start || '00:30',
              state.watch_sleep_end || '07:00'
            )
          : 0;
      cards.push({
        label: l === 'tr' ? 'Gece Hırsızı (Uyku Saatleri)' : 'Night Thief (Sleep Hours)',
        value: formatDuration(thisWeek.sleep),
        sub:
          l === 'tr'
            ? `Bugün: ${formatDuration(todaySleep)} (${state.watch_sleep_start || '00:30'}–${state.watch_sleep_end || '07:00'})`
            : `Today: ${formatDuration(todaySleep)} (${state.watch_sleep_start || '00:30'}–${state.watch_sleep_end || '07:00'})`,
        isSleep: true,
      });
    }

    for (const c of cards) {
      const card = document.createElement('div');
      card.className = 'dyt-stat-card' + (c.isSleep ? ' is-sleep' : '');
      const lbl = document.createElement('div');
      lbl.className = 'dyt-stat-label';
      lbl.textContent = c.label;
      const val = document.createElement('div');
      val.className = 'dyt-stat-value' + (c.valueClass ? ' ' + c.valueClass : '');
      val.textContent = c.value;
      const sub = document.createElement('div');
      sub.className = 'dyt-stat-sub';
      sub.textContent = c.sub;
      card.appendChild(lbl);
      card.appendChild(val);
      card.appendChild(sub);
      grid.appendChild(card);
    }
  }

  function getHeatColorVar(sec, maxSec) {
    if (!sec || sec <= 0) return 'var(--heat-0)';
    const ratio = maxSec > 0 ? sec / maxSec : 0;
    if (ratio < 0.25) return 'var(--heat-1)';
    if (ratio < 0.5) return 'var(--heat-2)';
    if (ratio < 0.75) return 'var(--heat-3)';
    return 'var(--heat-4)';
  }

  function renderDayDetail(dateKey) {
    const l = lang();
    const box = $('dyt-day-detail');
    if (!dateKey) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }

    const daysMap = getDaysMap();
    const day = daysMap[dateKey] || storage.createEmptyWatchDay();
    box.hidden = false;
    box.replaceChildren();

    const head = document.createElement('div');
    head.className = 'dyt-day-detail-head';
    const title = document.createElement('strong');
    title.textContent = l === 'tr' ? `Seçili Gün: ${dateKey}` : `Selected Day: ${dateKey}`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'dyt-btn-ghost';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => {
      selectedDateKey = null;
      renderHeatmap();
      renderDayDetail(null);
    });
    head.appendChild(title);
    head.appendChild(closeBtn);
    box.appendChild(head);

    const kpiGrid = document.createElement('div');
    kpiGrid.className = 'dyt-day-detail-grid';
    const kpis = [
      { k: l === 'tr' ? 'Toplam Süre' : 'Total Time', v: formatDuration(day.totalSec) },
      { k: l === 'tr' ? 'Shorts Süresi' : 'Shorts Time', v: formatDuration(day.shortsSec) },
      { k: l === 'tr' ? 'Video Sayısı' : 'Videos', v: String(day.videoCount || 0) },
      { k: l === 'tr' ? 'Klasörsüz' : 'Uncategorized', v: formatDuration(day.uncategorizedSec) },
    ];
    for (const item of kpis) {
      const el = document.createElement('div');
      el.className = 'dyt-mini-kpi';
      const span = document.createElement('div');
      span.className = 'dyt-muted';
      span.textContent = item.k;
      const strong = document.createElement('strong');
      strong.textContent = item.v;
      el.appendChild(span);
      el.appendChild(strong);
      kpiGrid.appendChild(el);
    }
    box.appendChild(kpiGrid);

    // Seçili günün 24 saatlik mini SVG grafiği
    const hours = Array.isArray(day.hours) && day.hours.length === 24 ? day.hours : new Array(24).fill(0);
    const maxH = Math.max(1, ...hours);
    const svg = svgEl('svg', { viewBox: '0 0 480 68', class: 'dyt-rhythm-svg' });
    for (let h = 0; h < 24; h++) {
      const sec = Number(hours[h]) || 0;
      const barH = sec > 0 ? Math.max(3, Math.round((sec / maxH) * 44)) : 2;
      const rect = svgEl('rect', {
        x: h * 20 + 2,
        y: 48 - barH,
        width: 15,
        height: barH,
        rx: 2,
        fill: sec > 0 ? 'var(--accent)' : 'var(--heat-0)',
      });
      const ttl = svgEl('title');
      ttl.textContent = `${String(h).padStart(2, '0')}:00 — ${formatDuration(sec)}`;
      rect.appendChild(ttl);
      svg.appendChild(rect);

      if (h % 3 === 0) {
        const txt = svgEl('text', {
          x: h * 20 + 2,
          y: 63,
          fill: 'var(--text-muted)',
          'font-size': '9',
        });
        txt.textContent = `${String(h).padStart(2, '0')}`;
        svg.appendChild(txt);
      }
    }
    box.appendChild(svg);
  }

  function renderHeatmap() {
    const l = lang();
    $('dyt-heatmap-title').textContent = l === 'tr' ? 'İzleme Takvimi' : 'Watch Activity Heatmap';
    $('dyt-heatmap-desc').textContent =
      l === 'tr'
        ? 'Detaylı döküm için herhangi bir güne tıklayın.'
        : 'Click any day square to inspect its hourly & folder breakdown.';

    const rangesEl = $('dyt-heatmap-ranges');
    rangesEl.replaceChildren();
    for (const m of [3, 6, 12]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dyt-pill' + (heatmapMonths === m ? ' is-active' : '');
      btn.textContent = l === 'tr' ? `${m} Ay` : `${m}M`;
      btn.addEventListener('click', () => {
        heatmapMonths = m;
        renderHeatmap();
      });
      rangesEl.appendChild(btn);
    }

    const wrap = $('dyt-heatmap-wrap');
    wrap.replaceChildren();
    const daysMap = getDaysMap();

    const totalDays = heatmapMonths * 30;
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    const start = new Date(end);
    start.setDate(start.getDate() - totalDays);
    // Pazar gününe hizala (hafta başı)
    start.setDate(start.getDate() - start.getDay());

    const cells = [];
    let maxSec = 0;
    const cursor = new Date(start);
    while (cursor <= end) {
      const key = toDateKey(cursor);
      const sec = daysMap[key] ? Number(daysMap[key].totalSec) || 0 : 0;
      if (sec > maxSec) maxSec = sec;
      cells.push({ key, sec, dow: cursor.getDay() });
      cursor.setDate(cursor.getDate() + 1);
    }

    const weeks = Math.ceil(cells.length / 7);
    const cellSize = 13;
    const gap = 3;
    const padLeft = 24;
    const padTop = 18;
    const width = padLeft + weeks * (cellSize + gap) + 8;
    const height = padTop + 7 * (cellSize + gap) + 6;

    const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, class: 'dyt-heatmap-svg' });
    const dayLabels = l === 'tr' ? ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    for (const rowIdx of [1, 3, 5]) {
      const lbl = svgEl('text', {
        x: 0,
        y: padTop + rowIdx * (cellSize + gap) + 10,
        fill: 'var(--text-muted)',
        'font-size': '9',
      });
      lbl.textContent = dayLabels[rowIdx];
      svg.appendChild(lbl);
    }

    let lastMonth = '';
    cells.forEach((cell, idx) => {
      const col = Math.floor(idx / 7);
      const row = idx % 7;
      const monthStr = cell.key.slice(0, 7);
      if (row === 0 && monthStr !== lastMonth) {
        lastMonth = monthStr;
        const mTxt = svgEl('text', {
          x: padLeft + col * (cellSize + gap),
          y: 11,
          fill: 'var(--text-muted)',
          'font-size': '9',
        });
        mTxt.textContent = cell.key.slice(5, 7) + '/' + cell.key.slice(2, 4);
        svg.appendChild(mTxt);
      }

      const rect = svgEl('rect', {
        x: padLeft + col * (cellSize + gap),
        y: padTop + row * (cellSize + gap),
        width: cellSize,
        height: cellSize,
        rx: 2,
        fill: getHeatColorVar(cell.sec, maxSec),
        class: 'dyt-heat-cell' + (selectedDateKey === cell.key ? ' is-selected' : ''),
      });
      const ttl = svgEl('title');
      ttl.textContent = `${cell.key}: ${formatDuration(cell.sec)}`;
      rect.appendChild(ttl);
      rect.addEventListener('click', () => {
        selectedDateKey = cell.key;
        renderHeatmap();
        renderDayDetail(cell.key);
      });
      svg.appendChild(rect);
    });

    wrap.appendChild(svg);

    const legend = document.createElement('div');
    legend.className = 'dyt-heatmap-legend';
    const less = document.createElement('span');
    less.textContent = l === 'tr' ? 'Az' : 'Less';
    legend.appendChild(less);
    for (let i = 0; i <= 4; i++) {
      const box = document.createElement('span');
      box.className = 'dyt-legend-box';
      box.style.background = `var(--heat-${i})`;
      legend.appendChild(box);
    }
    const more = document.createElement('span');
    more.textContent = l === 'tr' ? 'Çok' : 'More';
    legend.appendChild(more);
    wrap.appendChild(legend);

    renderDayDetail(selectedDateKey);
  }

  function getFilteredDays(daysMap, range) {
    if (range === 'today') {
      const d = daysMap[getOffsetDateKey(0)];
      return d ? [d] : [];
    }
    if (range === '7d' || range === '30d') {
      const count = range === '7d' ? 7 : 30;
      const out = [];
      for (let i = 0; i < count; i++) {
        const d = daysMap[getOffsetDateKey(i)];
        if (d) out.push(d);
      }
      return out;
    }
    return Object.values(daysMap);
  }

  function renderRhythmChart() {
    const l = lang();
    $('dyt-rhythm-title').textContent =
      l === 'tr' ? '24 Saatlik İzleme Ritmi' : '24-Hour Watch Rhythm';

    const filtersEl = $('dyt-rhythm-filters');
    filtersEl.replaceChildren();
    const filterOpts = [
      { id: 'today', tr: 'Bugün', en: 'Today' },
      { id: '7d', tr: 'Son 7 Gün', en: 'Last 7d' },
      { id: '30d', tr: 'Son 30 Gün', en: 'Last 30d' },
      { id: 'all', tr: 'Tümü', en: 'All Time' },
    ];
    for (const opt of filterOpts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dyt-pill' + (rhythmRange === opt.id ? ' is-active' : '');
      btn.textContent = opt[l];
      btn.addEventListener('click', () => {
        rhythmRange = opt.id;
        renderRhythmChart();
        renderBreakdown();
      });
      filtersEl.appendChild(btn);
    }

    const daysMap = getDaysMap();
    const filtered = getFilteredDays(daysMap, rhythmRange);
    const hours = new Array(24).fill(0);
    for (const day of filtered) {
      if (!day || !Array.isArray(day.hours)) continue;
      for (let h = 0; h < 24; h++) {
        hours[h] += Number(day.hours[h]) || 0;
      }
    }

    const chartWrap = $('dyt-rhythm-chart');
    chartWrap.replaceChildren();
    const tooltip = document.createElement('div');
    tooltip.className = 'dyt-chart-tooltip';
    tooltip.hidden = true;
    chartWrap.appendChild(tooltip);

    const maxSec = Math.max(1, ...hours);
    const svg = svgEl('svg', { viewBox: '0 0 600 180', class: 'dyt-rhythm-svg' });

    for (let h = 0; h < 24; h++) {
      const sec = hours[h];
      const barH = sec > 0 ? Math.max(4, Math.round((sec / maxSec) * 135)) : 2;
      const x = h * 24 + 14;
      const y = 152 - barH;
      const rect = svgEl('rect', {
        x,
        y,
        width: 17,
        height: barH,
        rx: 3,
        fill: sec > 0 ? 'var(--accent)' : 'var(--heat-0)',
        class: 'dyt-rhythm-bar',
      });
      rect.addEventListener('mouseenter', (ev) => {
        const hh = String(h).padStart(2, '0');
        const nextHh = String((h + 1) % 24).padStart(2, '0');
        tooltip.textContent = `${hh}:00 – ${nextHh}:00 · ${formatDuration(sec)}`;
        tooltip.hidden = false;
        const box = chartWrap.getBoundingClientRect();
        tooltip.style.left = Math.max(4, Math.min(box.width - 140, ev.clientX - box.left - 45)) + 'px';
        tooltip.style.top = Math.max(0, ev.clientY - box.top - 34) + 'px';
      });
      rect.addEventListener('mouseleave', () => {
        tooltip.hidden = true;
      });
      svg.appendChild(rect);

      if (h % 3 === 0) {
        const txt = svgEl('text', {
          x,
          y: 170,
          fill: 'var(--text-muted)',
          'font-size': '10',
        });
        txt.textContent = `${String(h).padStart(2, '0')}:00`;
        svg.appendChild(txt);
      }
    }
    chartWrap.appendChild(svg);

    // En yoğun 2 saatlik pencere içgörüsü
    let bestStart = 0;
    let bestSum = -1;
    for (let h = 0; h < 24; h++) {
      const sum = hours[h] + hours[(h + 1) % 24];
      if (sum > bestSum) {
        bestSum = sum;
        bestStart = h;
      }
    }
    const insightEl = $('dyt-rhythm-insight');
    if (bestSum <= 0) {
      insightEl.textContent =
        l === 'tr' ? 'Henüz yeterli izleme verisi birikmedi.' : 'Not enough watch data yet.';
    } else {
      const s = String(bestStart).padStart(2, '0') + ':00';
      const e = String((bestStart + 2) % 24).padStart(2, '0') + ':00';
      insightEl.textContent =
        l === 'tr'
          ? `En yoğun saat dilimin: ${s} – ${e} (${formatDuration(bestSum)})`
          : `Peak watch window: ${s} – ${e} (${formatDuration(bestSum)})`;
    }
  }

  function renderBreakdown() {
    const l = lang();
    $('dyt-breakdown-title').textContent =
      l === 'tr' ? 'Klasör & Shorts Dağılımı' : 'Folders & Shorts Breakdown';

    const daysMap = getDaysMap();
    const filtered = getFilteredDays(daysMap, rhythmRange);

    let totalSec = 0;
    let shortsSec = 0;
    let uncatSec = 0;
    const folderTotals = {};

    for (const day of filtered) {
      if (!day) continue;
      totalSec += Number(day.totalSec) || 0;
      shortsSec += Number(day.shortsSec) || 0;
      uncatSec += Number(day.uncategorizedSec) || 0;
      if (day.folders && typeof day.folders === 'object') {
        for (const [fid, sec] of Object.entries(day.folders)) {
          folderTotals[fid] = (folderTotals[fid] || 0) + (Number(sec) || 0);
        }
      }
    }

    $('dyt-breakdown-total').textContent = formatDuration(totalSec);
    const listEl = $('dyt-breakdown-list');
    listEl.replaceChildren();

    const folderMap = new Map(
      (Array.isArray(state.folders) ? state.folders : []).map((f) => [f.id, f])
    );

    const rows = [];
    for (const [fid, sec] of Object.entries(folderTotals)) {
      if (sec <= 0) continue;
      const f = folderMap.get(fid);
      rows.push({
        icon: f ? f.icon || '📁' : '📁',
        name: f ? f.name : l === 'tr' ? 'Silinmiş Klasör' : 'Removed Folder',
        color: f ? f.color || '#e11d48' : '#64748b',
        sec,
      });
    }
    rows.sort((a, b) => b.sec - a.sec);

    if (shortsSec > 0) {
      rows.push({
        icon: '⚡',
        name: 'Shorts',
        color: '#f97316',
        sec: shortsSec,
      });
    }
    if (uncatSec > 0) {
      rows.push({
        icon: '📺',
        name: l === 'tr' ? 'Klasörsüz' : 'Uncategorized',
        color: '#64748b',
        sec: uncatSec,
      });
    }

    if (rows.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'dyt-muted';
      empty.textContent = l === 'tr' ? 'Bu aralıkta kayıtlı izleme yok.' : 'No watch activity in this range.';
      listEl.appendChild(empty);
      return;
    }

    const denom = Math.max(1, totalSec);
    for (const r of rows) {
      const pct = Math.min(100, Math.round((r.sec / denom) * 100));
      const row = document.createElement('div');
      row.className = 'dyt-breakdown-row';

      const meta = document.createElement('div');
      meta.className = 'dyt-breakdown-meta';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'dyt-breakdown-name';
      nameSpan.textContent = `${r.icon} ${r.name}`;
      const valSpan = document.createElement('span');
      valSpan.className = 'dyt-muted';
      valSpan.textContent = `${formatDuration(r.sec)} (${pct}%)`;
      meta.appendChild(nameSpan);
      meta.appendChild(valSpan);

      const track = document.createElement('div');
      track.className = 'dyt-breakdown-track';
      const fill = document.createElement('div');
      fill.className = 'dyt-breakdown-fill';
      fill.style.width = `${Math.max(2, pct)}%`;
      fill.style.background = r.color;
      track.appendChild(fill);

      row.appendChild(meta);
      row.appendChild(track);
      listEl.appendChild(row);
    }
  }

  function showStatus(msg) {
    const el = $('dyt-stats-status');
    el.textContent = msg;
    setTimeout(() => {
      if (el.textContent === msg) el.textContent = '';
    }, 3000);
  }

  function renderManageBar() {
    const l = lang();
    $('dyt-export-stats-btn').textContent =
      l === 'tr' ? 'İstatistikleri Dışa Aktar' : 'Export Stats (JSON)';
    $('dyt-import-stats-btn').textContent =
      l === 'tr' ? 'İstatistikleri İçe Aktar' : 'Import Stats';

    const modeSel = $('dyt-import-mode-select');
    const prevVal = modeSel.value || 'merge';
    modeSel.replaceChildren();
    for (const opt of [
      { value: 'merge', tr: 'Birleştir (Merge)', en: 'Merge' },
      { value: 'replace', tr: 'Üzerine Yaz (Replace)', en: 'Replace' },
    ]) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt[l];
      modeSel.appendChild(o);
    }
    modeSel.value = prevVal;

    const paused = state.watch_tracking_enabled === false;
    $('dyt-pause-track-btn').textContent = paused
      ? l === 'tr'
        ? '▶ Takibi Devam Ettir'
        : '▶ Resume Tracking'
      : l === 'tr'
        ? '⏸ Takibi Duraklat'
        : '⏸ Pause Tracking';

    $('dyt-reset-stats-btn').textContent =
      l === 'tr' ? 'İstatistikleri Sıfırla' : 'Reset Stats';
  }

  function renderAll() {
    applyThemeAndHeader();
    renderSummaryCards();
    renderHeatmap();
    renderRhythmChart();
    renderBreakdown();
    renderManageBar();
  }

  $('dyt-stats-lang-btn').addEventListener('click', async () => {
    const next = lang() === 'tr' ? 'en' : 'tr';
    state.language = next;
    await storage.set({ language: next });
    renderAll();
  });

  $('dyt-stats-theme-btn').addEventListener('click', async () => {
    const next = state.theme === 'light' ? 'dark' : 'light';
    state.theme = next;
    await storage.set({ theme: next });
    renderAll();
  });

  $('dyt-stats-refresh-btn').addEventListener('click', async () => {
    state = await storage.getAll();
    renderAll();
  });

  $('dyt-export-stats-btn').addEventListener('click', async () => {
    const payload = await storage.exportStats();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'deepyt-stats.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $('dyt-import-stats-btn').addEventListener('click', () => {
    $('dyt-stats-file-input').click();
  });

  $('dyt-stats-file-input').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    try {
      const txt = await file.text();
      const mode = $('dyt-import-mode-select').value || 'merge';
      const res = await storage.importStats(txt, mode);
      state = await storage.getAll();
      renderAll();
      showStatus(
        lang() === 'tr'
          ? `${res.dayCount} günlük veri içe aktarıldı.`
          : `Imported ${res.dayCount} days.`
      );
    } catch (err) {
      globalThis.alert(err && err.message ? err.message : 'Import failed');
    }
  });

  $('dyt-pause-track-btn').addEventListener('click', async () => {
    const next = state.watch_tracking_enabled === false;
    state.watch_tracking_enabled = next;
    await storage.set({ watch_tracking_enabled: next });
    renderManageBar();
  });

  $('dyt-reset-stats-btn').addEventListener('click', async () => {
    const msg =
      lang() === 'tr'
        ? 'Tüm izleme istatistikleri kalıcı olarak sıfırlansın mı?'
        : 'Permanently reset all watch statistics?';
    if (!globalThis.confirm(msg)) return;
    state.watch_stats_v1 = await storage.resetWatchStats();
    state.watch_time_today_seconds = 0;
    selectedDateKey = null;
    renderAll();
    showStatus(lang() === 'tr' ? 'İstatistikler sıfırlandı' : 'Stats reset');
  });

  if (extApi && extApi.storage && extApi.storage.onChanged) {
    extApi.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes) return;
      let changed = false;
      for (const [k, { newValue }] of Object.entries(changes)) {
        if (newValue !== undefined) {
          state[k] = newValue;
          changed = true;
        }
      }
      if (changed) renderAll();
    });
  }

  renderAll();
});
