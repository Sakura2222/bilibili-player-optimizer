// ==UserScript==
// @name         B站播放器显示优化
// @namespace    bili-portrait-player.local
// @version      0.4.0
// @description  优化横竖屏播放器布局，支持稍后再看、弹幕时间线索手动跳转，并在动态页视频悬浮时提供后台新标签页打开按钮。
// @author       Anon Tokyo (Sakura2222)
// @homepageURL  https://github.com/Sakura2222/bilibili-player-optimizer
// @supportURL   https://github.com/Sakura2222/bilibili-player-optimizer/issues
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/list/watchlater*
// @match        https://t.bilibili.com/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_openInTab
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @noframes
// @license      MIT
// ==/UserScript==

(() => {
    'use strict';

    const STYLE_ID = 'bili-portrait-player-style';
    if (window.__bpvInitialized || document.getElementById(STYLE_ID)) return;
    window.__bpvInitialized = true;
    const ACTIVE_ATTR = 'data-bpv-active';
    const HEIGHT_VAR = '--bpv-player-height';
    const WIDTH_VAR = '--bpv-player-width';
    const FORMAT_ATTR = 'data-bpv-format';
    const LANDSCAPE_BOTTOM_GAP = 10;
    const PAGE_LAYOUT_ATTR = 'data-bpv-layout';
    const UP_ALIGNED_ATTR = 'data-bpv-up-aligned';
    const UP_OFFSET_VAR = '--bpv-up-offset';
    const PAGE_VARS = ['--bpv-middle-width', '--bpv-info-width', '--bpv-page-top', '--bpv-landscape-width'];
    const MEDIA_SELECTOR = '.bpx-player-video-wrap video, .bpx-player-video-wrap bwp-video';
    const MEDIA_EVENTS = ['loadedmetadata', 'loadeddata', 'resize', 'playing', 'loadstart', 'emptied'];
    const HEADER_SELECTOR = '.bili-header, .bili-header__bar, .mini-header';
    const UP_PANEL_SELECTOR = '#mirror-vdcon .right-container .up-panel-container, #mirror-vdcon .playlist-container--right .up-panel-container';
    const LAYOUT_SELECTOR = `${HEADER_SELECTOR}, #viewbox_report, .playlist-container--left > .video-info-container, ${UP_PANEL_SELECTOR}`;

    function readSetting(name, fallback) {
        try {
            return typeof GM_getValue === 'function' ? GM_getValue(`bpv.${name}`, fallback) : fallback;
        } catch {
            return fallback;
        }
    }

    function normalizePercent(value) {
        const number = Number(value);
        return Number.isFinite(number) ? Math.min(100, Math.max(50, Math.round(number))) : 100;
    }

    const settings = {
        enabled: readSetting('enabled', true) !== false,
        portraitEnabled: readSetting('portraitEnabled', true) !== false,
        landscapeEnabled: readSetting('landscapeEnabled', true) !== false,
        danmakuJumpEnabled: readSetting('danmakuJumpEnabled', true) !== false,
        dynBgTabEnabled: readSetting('dynBgTabEnabled', true) !== false,
        autoFocus: readSetting('autoFocus', true) !== false,
        heightPercent: normalizePercent(readSetting('heightPercent', 100)),
    };

    let root = null;
    let container = null;
    let media = null;
    let mediaReady = false;
    let playerObserver = null;
    let sizeObserver = null;
    let refreshFrame = 0;
    let resizeFrame = 0;
    let ownResizeEvent = null;
    let focusedRoute = '';
    let userScrolledRoute = '';
    let alignment = null;
    let layoutNodes = [];
    let layoutObserver = null;
    let layoutSizeObserver = null;
    let layoutRoot = null;
    let upAlignedPage = null;
    let upOffsetValue = 0;
    let hydrationObserver = null;
    let hydrationObservedApp = null;
    let hydrationTimer = 0;
    let containerInsertTimer = 0;
    const hydrationDeadline = performance.now() + 5000;
    const containerInsertDeadline = performance.now() + 2500;
    const dynamicVars = new Map();
    const menuIds = [];
    const danmakuJump = createDanmakuJumpController();
    const dynamicBgOpen = createDynamicBgOpenController();

    const css = `
        #playerWrap[${ACTIVE_ATTR}="true"] {
            height: var(${HEIGHT_VAR}) !important;
            min-height: 0 !important;
            max-height: none !important;
            aspect-ratio: auto !important;
            padding-top: 0 !important;
            padding-bottom: 0 !important;
        }
        #playerWrap[${ACTIVE_ATTR}="true"][${FORMAT_ATTR}="landscape"] {
            width: var(${WIDTH_VAR}) !important;
            margin-left: auto !important;
            margin-right: auto !important;
        }
        #playerWrap[${ACTIVE_ATTR}="true"] #bilibili-player,
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-docker-major,
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-player-container,
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-player-primary-area {
            box-sizing: border-box !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: none !important;
            height: 100% !important;
            min-height: 0 !important;
            max-height: none !important;
        }
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-player-primary-area {
            display: flex !important;
            flex-direction: column !important;
        }
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-player-video-area {
            width: 100% !important;
            min-width: 0 !important;
            max-width: none !important;
            flex: 1 1 0% !important;
            height: 0 !important;
            min-height: 0 !important;
            max-height: none !important;
        }
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-player-video-perch,
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-player-video-wrap {
            width: 100% !important;
            height: 100% !important;
            max-height: none !important;
        }
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-player-video-wrap video,
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-player-video-wrap bwp-video {
            width: 100% !important;
            height: 100% !important;
            object-fit: contain !important;
        }
        #playerWrap[${ACTIVE_ATTR}="true"] .bpx-player-sending-area {
            box-sizing: border-box !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: none !important;
            flex: 0 0 auto !important;
        }
        #mirror-vdcon[${UP_ALIGNED_ATTR}="true"] :is(.right-container, .playlist-container--right) .up-panel-container {
            margin-top: var(${UP_OFFSET_VAR}, 0px) !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}] {
            display: grid !important;
            grid-template-columns: minmax(0, 1fr) 320px !important;
            column-gap: 24px !important;
            align-items: start !important;
            box-sizing: border-box !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: none !important;
            margin: 0 !important;
            padding: var(--bpv-page-top, 8px) 16px 0 !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}] > :is(.left-container, .playlist-container--left) {
            grid-column: 1 !important;
            grid-row: 1 !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: none !important;
            margin: 0 !important;
            position: relative !important;
            top: auto !important;
            bottom: auto !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}] > :is(.right-container, .playlist-container--right) {
            grid-column: 2 !important;
            grid-row: 1 !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: 350px !important;
            margin: 0 !important;
            padding-top: 0 !important;
            align-self: start !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}] .right-container-inner {
            position: static !important;
            top: auto !important;
            bottom: auto !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="landscape"] {
            grid-template-columns: minmax(0, var(--bpv-landscape-width, 1fr)) 320px !important;
            justify-content: center !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="landscape"] > :is(.left-container, .playlist-container--left) > .video-info-container {
            box-sizing: border-box !important;
            height: auto !important;
            min-height: 0 !important;
            padding: 6px 0 10px !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="landscape"] :is(.video-info-title, .video-info-title-inner) {
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="landscape"] .video-info-container h1 {
            height: auto !important;
            margin: 0 !important;
            font-size: 16px !important;
            font-weight: 500 !important;
            line-height: 22px !important;
            white-space: normal !important;
            overflow: visible !important;
            overflow-wrap: anywhere !important;
            text-indent: 0 !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="landscape"] .video-info-container h1 a {
            font-size: inherit !important;
            line-height: inherit !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="landscape"] .video-info-meta {
            height: auto !important;
            margin-top: 4px !important;
            line-height: 18px !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="portrait"] {
            grid-template-columns: minmax(0, 1fr) var(--bpv-middle-width, 720px) minmax(0, 1fr) !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="portrait"] > :is(.left-container, .playlist-container--left) {
            grid-column: 2 !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="portrait"] > :is(.right-container, .playlist-container--right) {
            grid-column: 3 !important;
        }
        /* 用定位保留标题节点及其原生事件，退出优化时只需撤销样式。 */
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="portrait"] > :is(.left-container, .playlist-container--left) > .video-info-container {
            position: absolute !important;
            top: 0 !important;
            right: calc(100% + 24px) !important;
            left: auto !important;
            box-sizing: border-box !important;
            width: var(--bpv-info-width) !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="portrait"] .video-info-title,
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="portrait"] .video-info-title-inner,
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="portrait"] .video-info-container h1 {
            display: block !important;
            width: 100% !important;
            height: auto !important;
            max-height: none !important;
            white-space: normal !important;
            overflow: visible !important;
            text-overflow: clip !important;
            text-indent: 0 !important;
            overflow-wrap: anywhere !important;
            -webkit-line-clamp: unset !important;
            line-height: 1.5 !important;
        }
        #mirror-vdcon[${PAGE_LAYOUT_ATTR}="portrait"] .video-info-detail-list {
            display: flex !important;
            flex-wrap: wrap !important;
            gap: 6px 12px !important;
            height: auto !important;
            white-space: normal !important;
        }
        #bpv-danmaku-jump {
            box-sizing: border-box;
            color: var(--text1, #24282d);
            background: var(--bg1, #fff);
            border: 1px solid var(--line_regular, #e3e6eb);
            border-radius: 10px;
            padding: 12px;
            margin: 0 0 12px;
            font: 13px/1.5 system-ui, sans-serif;
            box-shadow: 0 4px 18px #00000012;
            z-index: 90;
            pointer-events: auto !important;
            overflow: auto;
            overflow-wrap: anywhere;
        }
        #bpv-danmaku-jump[hidden] { display: none !important; }
        #bpv-danmaku-jump .bpv-jump-heading { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
        #bpv-danmaku-jump .bpv-jump-heading strong { font-size: 14px; }
        #bpv-danmaku-jump button {
            font: inherit;
            cursor: pointer;
            border: 1px solid #cfd7e2;
            border-radius: 6px;
            padding: 4px 8px;
            color: inherit;
            background: var(--bg1, #fff);
        }
        #bpv-danmaku-jump button:focus-visible { outline: 2px solid #00a1d6; outline-offset: 2px; }
        #bpv-danmaku-jump .bpv-jump-primary { background: #008ab8; color: #fff; border-color: #008ab8; font-weight: 600; }
        #bpv-danmaku-jump .bpv-jump-card { border-top: 1px solid var(--line_regular, #e3e6eb); margin-top: 9px; padding-top: 9px; }
        #bpv-danmaku-jump .bpv-jump-actions { display: flex; gap: 6px; flex-wrap: wrap; margin: 6px 0; }
        #bpv-danmaku-jump .bpv-jump-muted { color: var(--text3, #6d757d); font-size: 12px; margin: 5px 0; }
        #bpv-danmaku-jump ul { margin: 6px 0 0; padding-left: 16px; font-size: 12px; }
        .bpv-dyn-open-relative { position: relative !important; }
        .bpv-dyn-open-btn {
            position: absolute !important;
            top: var(--bpv-dyn-top, 6px) !important;
            right: var(--bpv-dyn-right, 40px) !important;
            width: var(--bpv-dyn-size, 28px) !important;
            height: var(--bpv-dyn-size, 28px) !important;
            box-sizing: border-box !important;
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            padding: 0 !important;
            margin: 0 !important;
            border: 0 !important;
            border-radius: 6px !important;
            background: rgba(33, 33, 33, 0.8) !important;
            color: #fff !important;
            cursor: pointer !important;
            z-index: 12 !important;
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.18s ease, background-color 0.18s ease, transform 0.12s ease !important;
        }
        :is(.bili-dyn-card-video, .bili-dyn-card-pgc, .bili-dyn-card-ugc, .bili-dyn-card-archive, .bili-video-card):hover .bpv-dyn-open-btn,
        .bpv-dyn-open-host:hover > .bpv-dyn-open-btn,
        .bpv-dyn-open-btn:focus-visible {
            opacity: 1 !important;
            pointer-events: auto !important;
        }
        .bpv-dyn-open-btn:hover { background: rgba(20, 20, 20, 0.94) !important; }
        .bpv-dyn-open-btn:active { transform: scale(0.94) !important; }
        .bpv-dyn-open-btn[data-opened="true"] { background: rgba(0, 161, 214, 0.92) !important; }
        .bpv-dyn-open-btn svg {
            width: 16px !important;
            height: 16px !important;
            display: block !important;
            flex-shrink: 0 !important;
            pointer-events: none !important;
        }
        .bpv-dyn-open-btn .bpv-dyn-icon-ok { display: none !important; }
        .bpv-dyn-open-btn[data-opened="true"] .bpv-dyn-icon-open { display: none !important; }
        .bpv-dyn-open-btn[data-opened="true"] .bpv-dyn-icon-ok { display: block !important; }
        .bpv-dyn-open-btn::after {
            content: attr(data-tip);
            position: absolute;
            top: calc(100% + 4px);
            right: 0;
            padding: 2px 6px;
            border-radius: 4px;
            background: rgba(24, 25, 28, 0.9);
            color: #fff;
            font: 11px/16px system-ui, sans-serif;
            white-space: nowrap;
            pointer-events: none;
            opacity: 0;
            transition: opacity 0.15s ease;
        }
        .bpv-dyn-open-btn:hover::after,
        .bpv-dyn-open-btn[data-opened="true"]::after {
            opacity: 1;
        }
    `;

    // BEGIN DANMAKU TIME HELPERS — pure helpers, also exercised by the local tests.
    function normalizeDanmakuText(value) {
        return String(value || '').normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g, '').trim();
    }

    function parseDanmakuClock(value) {
        const text = normalizeDanmakuText(value);
        if (!/^\d{1,3}:\d{2}(?::\d{2})?$/.test(text)) return null;
        const parts = text.split(':').map(Number);
        if (parts.slice(1).some(number => number > 59)) return null;
        return parts.reduce((total, number) => total * 60 + number, 0);
    }

    function formatDanmakuTime(seconds) {
        const whole = Math.max(0, Math.floor(seconds));
        const sec = String(whole % 60).padStart(2, '0');
        const min = Math.floor(whole / 60);
        return min < 60 ? `${String(min).padStart(2, '0')}:${sec}`
            : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}:${sec}`;
    }

    function parseDanmakuHint(value, at, duration) {
        const text = normalizeDanmakuText(value);
        if (!text || text.length > 180 || !Number.isFinite(at) || at < 0) return null;
        const clue = /广告|恰饭|赞助|金主|空降|指挥|传送|坐标|跳(?:到|至|过)|工程|工厂|厂|正片|正文|进度|结束|恢复/.test(text);
        // 价格、画质、年份等普通数字，以及否定/争议指令不作为跳转建议。
        if (/别跳|不要跳|别信|骗|不是|不准|不对|错误|别空降/.test(text)) return null;
        const found = [];
        const clockPattern = /(^|[^\d:])((?:\d{1,2}:)?\d{1,3}:[0-5]\d)(?![\d:])/g;
        for (const match of text.matchAll(clockPattern)) {
            const target = parseDanmakuClock(match[2]);
            if (target !== null && (clue || text === match[2])) found.push({ target, weight: clue ? 3 : 1 });
        }
        const chinese = /(^|[^\d])(\d{1,3})\s*分(?:钟)?\s*([0-5]?\d)\s*秒/g;
        for (const match of text.matchAll(chinese)) {
            if (clue || text === match[0].trim()) found.push({ target: Number(match[2]) * 60 + Number(match[3]), weight: clue ? 3 : 1 });
        }
        if (!found.length && !/[\d][:：.][\d]|\d\s*分/.test(text)) {
            for (const match of text.matchAll(/(^|[^\dA-Za-z])(\d{3,4})(?![\dA-Za-z])/g)) {
                const digits = match[2];
                const minutes = Number(digits.slice(0, -2));
                const seconds = Number(digits.slice(-2));
                const after = text.slice(match.index + match[0].length);
                const before = text.slice(0, match.index + match[1].length);
                if (!minutes || seconds > 59 || /^(?:\s*[.元块年月日岁帧级]|\s*(?:分钟|公里|毫升|厘米|型号|编号))/.test(after)
                    || /[￥$¥]\s*$/.test(before)) continue;
                const bare = /^[\s!！。,.，:：()（）]*\d{3,4}[\s!！。,.，()（）]*$/.test(text);
                if (!clue && !bare) continue;
                if (!clue && /^(?:111|222|233|333|444|555|666|777|888|999|520|521|1314)$/.test(digits)) continue;
                found.push({ target: minutes * 60 + seconds, weight: clue ? 2 : 1 });
            }
        }
        const targets = [...new Set(found.map(item => item.target))];
        // 一条弹幕出现多个相距较远的时间时，不猜测用户到底推荐哪个。
        if (!targets.length || Math.max(...targets) - Math.min(...targets) > 5) return null;
        const target = Math.max(...targets);
        if (target < at + 8 || target > at + 600 || !Number.isFinite(duration) || target >= duration - 1) return null;
        return { text, at, target, weight: Math.max(...found.map(item => item.weight)) };
    }

    function groupDanmakuHints(records, currentTime, duration) {
        if (!Number.isFinite(currentTime) || !Number.isFinite(duration)) return [];
        const eligible = records.filter(item => item.at <= currentTime + 5 && item.target > currentTime + 2
            && currentTime - item.at <= 600 && item.target < duration - 1).sort((a, b) => a.target - b.target || a.at - b.at);
        const groups = [];
        for (const record of eligible) {
            let group = groups.find(item => record.target - item.minTarget <= 5 && Math.abs(record.at - item.firstAt) <= 120);
            if (!group) {
                group = { minTarget: record.target, target: record.target, firstAt: record.at, records: [], score: 0 };
                groups.push(group);
            }
            group.target = Math.max(group.target, record.target);
            group.firstAt = Math.min(group.firstAt, record.at);
            group.records.push(record);
            group.score += record.weight;
        }
        return groups.sort((a, b) => b.score - a.score || a.target - b.target).slice(0, 3);
    }
    // END DANMAKU TIME HELPERS

    function createDanmakuJumpController() {
        const rowSelector = '.bpx-player-dm-container .dm-info-row';
        const overlaySelector = '.bpx-player-row-dm-wrap .bili-danmaku-x-dm';
        let watchedMedia = null;
        let identity = '';
        let source = '';
        let observed = [];
        let observer = null;
        let records = [];
        let staleRows = new WeakMap();
        let seenOverlay = new WeakMap();
        let panel = null;
        let scanTimer = 0;
        let renderFrame = 0;
        let lastView = '';
        let inspectRequested = false;
        let dismiss = new Set();
        let lastSeek = null;
        let message = '';
        let activeGroups = [];
        let generation = 0;

        function mediaDuration() {
            const duration = Number(watchedMedia?.duration);
            if (Number.isFinite(duration) && duration > 0) return duration;
            return parseDanmakuClock(root?.querySelector('.bpx-player-ctrl-time-duration')?.textContent) || NaN;
        }

        function rowSignature(row) {
            return `${row.querySelector('.dm-info-time')?.textContent || ''}|${row.querySelector('.dm-info-dm')?.getAttribute('title') || row.querySelector('.dm-info-dm')?.textContent || ''}`;
        }

        function reset(blockExisting) {
            generation += 1;
            records = [];
            activeGroups = [];
            lastSeek = null;
            dismiss = new Set();
            inspectRequested = false;
            message = '';
            lastView = '';
            staleRows = new WeakMap();
            if (blockExisting) document.querySelectorAll(rowSelector).forEach(row => staleRows.set(row, rowSignature(row)));
            // 视频切换时画面上可能还留有旧弹幕，直到节点内容更新才重新采集。
            seenOverlay = new WeakMap();
            document.querySelectorAll(overlaySelector).forEach(node => seenOverlay.set(node, normalizeDanmakuText(node.textContent)));
            panel?.remove();
            panel = null;
        }

        function remember(text, at, origin) {
            const hint = parseDanmakuHint(text, at, mediaDuration());
            if (!hint) return;
            const duplicate = records.find(record => record.text === hint.text && Math.abs(record.at - at) <= 8);
            if (duplicate) {
                if (origin === 'list' && duplicate.origin !== 'list') Object.assign(duplicate, hint, { origin });
                return;
            }
            records.push({ ...hint, origin });
            if (records.length > 400) records.shift();
        }

        function queueScan() {
            if (!scanTimer) scanTimer = window.setTimeout(() => { scanTimer = 0; scan(); }, 180);
        }

        function scan() {
            if (!stillCurrent() || !settings.enabled || !settings.danmakuJumpEnabled
                || !Number.isFinite(mediaDuration()) || Number(watchedMedia.readyState) < 1) return;
            for (const row of [...document.querySelectorAll(rowSelector)].slice(0, 5000)) {
                const signature = rowSignature(row);
                if (staleRows.get(row) === signature) continue;
                staleRows.set(row, signature);
                const at = parseDanmakuClock(row.querySelector('.dm-info-time')?.textContent);
                const content = row.querySelector('.dm-info-dm');
                if (at !== null) remember(content?.getAttribute('title') || content?.textContent, at, 'list');
            }
            const now = Number(watchedMedia.currentTime);
            for (const node of [...document.querySelectorAll(overlaySelector)].slice(0, 500)) {
                const text = normalizeDanmakuText(node.textContent);
                if (seenOverlay.get(node) === text) continue;
                seenOverlay.set(node, text);
                if (!watchedMedia.seeking && node.getClientRects().length) remember(text, now, 'overlay');
            }
            queueRender();
        }

        function queueRender() {
            if (!renderFrame) renderFrame = requestAnimationFrame(() => { renderFrame = 0; render(); });
        }

        function onMediaEvent(event) {
            if (event.type === 'emptied' || event.type === 'loadstart') reset(true);
            else if (event.type === 'loadedmetadata') sync();
            else queueRender();
        }

        function sync() {
            const next = root?.querySelector(MEDIA_SELECTOR) || null;
            const nextKey = isSupportedPage() ? routeKey() : '';
            const nextSource = next?.currentSrc || next?.getAttribute('src') || '';
            if (next !== watchedMedia || nextKey !== identity || nextSource !== source) {
                const hadVideo = !!watchedMedia;
                if (watchedMedia) ['timeupdate', 'seeked', 'loadedmetadata', 'loadstart', 'emptied', 'durationchange'].forEach(type => watchedMedia.removeEventListener(type, onMediaEvent));
                reset(hadVideo);
                watchedMedia = next;
                identity = nextKey;
                source = nextSource;
                if (watchedMedia) ['timeupdate', 'seeked', 'loadedmetadata', 'loadstart', 'emptied', 'durationchange'].forEach(type => watchedMedia.addEventListener(type, onMediaEvent));
            }
            if (!next || !nextKey || !settings.enabled || !settings.danmakuJumpEnabled) {
                panel?.remove();
                panel = null;
                lastView = '';
                observer?.disconnect();
                observed = [];
                return;
            }
            const nodes = [...document.querySelectorAll('.bpx-player-dm-container, .bpx-player-row-dm-wrap')];
            if (nodes.length !== observed.length || nodes.some((node, index) => node !== observed[index])) {
                observer?.disconnect();
                observer ||= new MutationObserver(queueScan);
                observed = nodes;
                nodes.forEach(node => observer.observe(node, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title'] }));
            }
            queueScan();
            queueRender();
        }

        function make(tag, text, className) {
            const node = document.createElement(tag);
            if (text) node.textContent = text;
            if (className) node.className = className;
            return node;
        }

        function button(text, callback, primary = false) {
            const node = make('button', text, primary ? 'bpv-jump-primary' : '');
            node.type = 'button';
            node.addEventListener('click', callback);
            return node;
        }

        function groupKey(group) {
            return `${group.target}:${Math.floor(group.firstAt / 15)}`;
        }

        function stillCurrent() {
            return watchedMedia?.isConnected && root?.contains(watchedMedia) && routeKey() === identity
                && (watchedMedia.currentSrc || watchedMedia.getAttribute('src') || '') === source;
        }

        function seek(target, isUndo = false) {
            if (!stillCurrent() || !settings.enabled || !settings.danmakuJumpEnabled) return;
            const now = Number(watchedMedia.currentTime);
            const duration = mediaDuration();
            if (!Number.isFinite(now) || !Number.isFinite(target) || target < 0 || target >= duration - 1
                || (!isUndo && (target <= now + 2 || !groupDanmakuHints(records, now, duration).some(group => group.target === target)))) return;
            const token = generation;
            const element = watchedMedia;
            message = '';
            try {
                element.currentTime = target;
                if (Math.abs(Number(element.currentTime) - target) > 1) throw new Error('Seek not applied');
            } catch {
                // 自定义媒体元素不可直接定位时，走已验证存在的原生时间输入框。
                const input = root.querySelector('.bpx-player-ctrl-time-seek');
                if (!input) {
                    message = `未能跳转，可在原生时间栏输入 ${formatDanmakuTime(target)}`;
                    queueRender();
                    return;
                }
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, formatDanmakuTime(target));
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            }
            window.setTimeout(() => {
                if (token !== generation || element !== watchedMedia || !stillCurrent()) return;
                if (Math.abs(Number(element.currentTime) - target) <= 3) {
                    lastSeek = isUndo ? null : { at: now, expires: Date.now() + 15000 };
                    message = isUndo ? '' : `已跳转到 ${formatDanmakuTime(target)}`;
                } else message = `未能确认跳转，可在原生时间栏输入 ${formatDanmakuTime(target)}`;
                queueRender();
            }, 350);
            // 不调用 play()；保留用户原来的播放/暂停状态。
        }

        function openList() {
            const heading = [...document.querySelectorAll('.bui-collapse-header')].find(node => node.querySelector('.bui-dropdown-name')?.textContent.trim() === '弹幕列表');
            const folded = heading?.closest('.bui-collapse-wrap')?.classList.contains('bui-collapse-wrap-folded');
            if (folded) heading.querySelector('.bui-collapse-arrow')?.click();
            message = heading ? '读取已加载的列表；滚动列表可补充更多弹幕。' : '可手动展开右侧的弹幕列表后重试。';
            inspectRequested = true;
            queueScan();
            queueRender();
        }

        function place() {
            if (!panel || !root) return;
            const rect = root.getBoundingClientRect();
            if (!isNormalMode() || isHydrationPending() || rect.bottom < headerHeight() + 80 || rect.top > innerHeight - 60) {
                panel.hidden = true;
                return;
            }
            const gap = rect.left - 24;
            if (gap >= 172) {
                panel.hidden = false;
                if (panel.parentElement !== document.body) document.body.appendChild(panel);
                const info = root.closest('.left-container, .playlist-container--left')?.querySelector('.video-info-container');
                let top = Math.max(headerHeight() + 12, rect.top + 12);
                if (info && info.getBoundingClientRect().right <= rect.left) top = Math.max(top, info.getBoundingClientRect().bottom + 12);
                const width = Math.min(248, gap);
                Object.assign(panel.style, { position: 'fixed', left: `${rect.left - width - 12}px`, top: `${top}px`, width: `${width}px`, maxHeight: `${Math.max(100, innerHeight - top - 16)}px` });
                panel.dataset.placement = 'left';
            } else {
                // 等待首屏 SSR 水合稳定后再插入页面容器，避免打断推荐流图片和评论区挂载。
                if (!inspectRequested && !canInsertIntoPageContainer()) {
                    panel.hidden = true;
                    return;
                }
                panel.hidden = false;
                // 左边无空白时使用右栏作者下方，避免覆盖画面或播放控制。
                const page = root.closest('#mirror-vdcon');
                const author = page?.querySelector('.right-container .up-panel-container, .playlist-container--right .up-panel-container');
                if (author) {
                    if (author.nextElementSibling !== panel) author.after(panel);
                } else if (panel.previousElementSibling !== root) root.after(panel);
                Object.assign(panel.style, { position: 'relative', left: 'auto', top: 'auto', width: '100%', maxHeight: '300px' });
                panel.dataset.placement = author ? 'right' : 'below';
            }
        }

        function render() {
            if (!stillCurrent() || !settings.enabled || !settings.danmakuJumpEnabled) {
                panel?.remove(); panel = null; lastView = ''; return;
            }
            const now = Number(watchedMedia.currentTime);
            activeGroups = groupDanmakuHints(records, now, mediaDuration()).filter(group => !dismiss.has(groupKey(group)));
            if (lastSeek && Date.now() > lastSeek.expires) { lastSeek = null; message = ''; }
            if (!activeGroups.length && !inspectRequested && !lastSeek && !message) {
                panel?.remove(); panel = null; lastView = ''; return;
            }
            const signature = JSON.stringify({ groups: activeGroups, undo: lastSeek?.at, inspectRequested, message });
            if (!panel) { panel = make('aside'); panel.id = 'bpv-danmaku-jump'; panel.setAttribute('aria-label', '弹幕时间跳转'); lastView = ''; }
            if (lastView !== signature) {
                lastView = signature;
                panel.replaceChildren();
                const heading = make('div', '', 'bpv-jump-heading');
                heading.append(make('strong', '疑似广告结束'), button('×', () => {
                    activeGroups.forEach(group => dismiss.add(groupKey(group)));
                    inspectRequested = false; lastSeek = null; message = ''; queueRender();
                }));
                panel.append(heading, make('p', '来自弹幕的时间线索，点击后才跳转。', 'bpv-jump-muted'));
                for (const group of activeGroups) {
                    const card = make('div', '', 'bpv-jump-card');
                    const actions = make('div', '', 'bpv-jump-actions');
                    actions.append(button(`跳到 ${formatDanmakuTime(group.target)}`, () => seek(group.target), true), button('忽略', () => { dismiss.add(groupKey(group)); queueRender(); }));
                    card.append(actions, make('p', `${group.records.length} 条线索${group.records.length === 1 ? '，请核对' : ''}${group.minTarget !== group.target ? ` · ${formatDanmakuTime(group.minTarget)}–${formatDanmakuTime(group.target)}，取较晚时间` : ''}`, 'bpv-jump-muted'));
                    const evidence = make('ul');
                    group.records.slice(0, 3).forEach(record => evidence.append(make('li', `${record.origin === 'overlay' ? '约 ' : ''}${formatDanmakuTime(record.at)} · ${record.text}`)));
                    card.append(evidence);
                    panel.append(card);
                }
                if (!activeGroups.length && !message) panel.append(make('p', '当前进度附近暂无线索；展开弹幕列表可补充识别。', 'bpv-jump-muted'));
                if (message) { const status = make('p', message, 'bpv-jump-muted'); status.setAttribute('role', 'status'); panel.append(status); }
                const tools = make('div', '', 'bpv-jump-actions');
                if (lastSeek) tools.append(button(`返回 ${formatDanmakuTime(lastSeek.at)}`, () => seek(lastSeek.at, true)));
                tools.append(button('读取弹幕列表', openList));
                panel.append(tools);
            }
            place();
        }

        window.addEventListener('scroll', queueRender, { passive: true });
        return {
            sync,
            inspect() { inspectRequested = true; sync(); queueRender(); },
        };
    }

    function createDynamicBgOpenController() {
        const COVER_SELECTOR = [
            '.bili-dyn-card-video__cover',
            '.bili-dyn-card-pgc__cover',
            '.bili-dyn-card-ugc__cover',
            '.bili-dyn-card-archive__cover',
            '.bili-video-card__image--wrap',
        ].join(', ');
        const CARD_SELECTOR = [
            '.bili-dyn-card-video',
            '.bili-dyn-card-pgc',
            '.bili-dyn-card-ugc',
            '.bili-dyn-card-archive',
            '.bili-video-card',
            '.bili-dyn-content',
            '.bili-dyn-item',
        ].join(', ');
        const WATCH_LATER_SELECTOR = [
            '.bili-dyn-card-video__mark',
            '.bili-dyn-card-ugc__mark',
            '.bili-dyn-card-archive__mark',
            '.bili-watch-later',
            '.bili-watch-later--pip',
            '.watch-later-video',
            '[class*="watch-later"]',
        ].join(', ');
        const VIDEO_HREF_PATTERN = /\/(?:video\/(?:BV[0-9A-Za-z]+|av\d+)|bangumi\/play\/(?:ep|ss)\d+)/i;
        const SVG_NS = 'http://www.w3.org/2000/svg';
        const feedbackTimers = new WeakMap();
        let listening = false;

        function active() {
            return settings.enabled && settings.dynBgTabEnabled && isDynamicFeedPage();
        }

        function normalizeVideoUrl(rawHref) {
            if (!rawHref) return '';
            try {
                const url = new URL(rawHref, location.href);
                if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
                const host = url.hostname.toLowerCase();
                const allowed = host === 'bilibili.com' || host.endsWith('.bilibili.com')
                    || (host === '127.0.0.1' && location.hostname === '127.0.0.1');
                if (!allowed || !VIDEO_HREF_PATTERN.test(url.pathname)) return '';
                return url.href;
            } catch {
                return '';
            }
        }

        function resolveVideoUrl(cover) {
            const direct = normalizeVideoUrl(cover.closest('a[href]')?.getAttribute('href'));
            if (direct) return direct;
            const card = cover.closest(CARD_SELECTOR) || cover.parentElement;
            if (card) {
                for (const anchor of card.querySelectorAll('a[href]')) {
                    const candidate = normalizeVideoUrl(anchor.getAttribute('href'));
                    if (candidate) return candidate;
                }
            }
            for (const node of [cover, cover.querySelector(WATCH_LATER_SELECTOR), card]) {
                const bvid = node?.getAttribute?.('data-bvid') || node?.getAttribute?.('bvid') || '';
                if (/^BV[0-9A-Za-z]{10}$/.test(bvid)) {
                    return `${location.protocol === 'http:' ? 'http:' : 'https:'}//www.bilibili.com/video/${bvid}/`;
                }
            }
            return '';
        }

        function findHoveredCover(target) {
            if (!(target instanceof Element)) return null;
            const known = target.closest(COVER_SELECTOR);
            if (known) return known;
            const card = target.closest('.bili-dyn-card-video, .bili-dyn-card-pgc, .bili-dyn-card-ugc, .bili-dyn-card-archive, .bili-video-card');
            const cardCover = card?.querySelector(COVER_SELECTOR);
            if (cardCover) return cardCover;
            const wl = target.closest(WATCH_LATER_SELECTOR);
            if (wl?.parentElement) return wl.parentElement;
            const link = target.closest('a[href]');
            if (link && VIDEO_HREF_PATTERN.test(link.getAttribute('href') || '')) {
                const mediaBox = target.closest('[class*="cover"], [class*="image"], [class*="pic"]')
                    || link.querySelector('[class*="cover"], [class*="image"], [class*="pic"]');
                if (mediaBox && link.contains(mediaBox)) return mediaBox;
            }
            return null;
        }

        function createSvgIcon(className, paths) {
            const svg = document.createElementNS(SVG_NS, 'svg');
            svg.setAttribute('viewBox', '0 0 16 16');
            svg.setAttribute('aria-hidden', 'true');
            svg.setAttribute('class', className);
            for (const d of paths) {
                const path = document.createElementNS(SVG_NS, 'path');
                path.setAttribute('d', d);
                path.setAttribute('fill', 'none');
                path.setAttribute('stroke', 'currentColor');
                path.setAttribute('stroke-width', '1.7');
                path.setAttribute('stroke-linecap', 'round');
                path.setAttribute('stroke-linejoin', 'round');
                svg.appendChild(path);
            }
            return svg;
        }

        function openInBackground(url) {
            if (!url) return;
            if (typeof GM_openInTab === 'function') {
                GM_openInTab(url, { active: false, insert: true, setParent: true });
                return;
            }
            const opened = window.open(url, '_blank', 'noopener,noreferrer');
            try { window.focus(); } catch {}
            return opened;
        }

        function alignButton(cover, btn) {
            if (getComputedStyle(cover).position === 'static') cover.classList.add('bpv-dyn-open-relative');
            cover.classList.add('bpv-dyn-open-host');
            const wl = [...cover.querySelectorAll(WATCH_LATER_SELECTOR)].find(node => node !== btn && !btn.contains(node))
                || cover.parentElement?.querySelector?.(WATCH_LATER_SELECTOR);
            let top = 6;
            let right = 6;
            let size = 28;
            if (wl) {
                const coverRect = cover.getBoundingClientRect();
                const wlRect = wl.getBoundingClientRect();
                const wlStyle = getComputedStyle(wl);
                if (coverRect.width > 0 && wlRect.width > 0 && wlRect.height > 0 && wlStyle.display !== 'none') {
                    const relTop = wlRect.top - coverRect.top;
                    const relRight = coverRect.right - wlRect.right;
                    if (relTop <= 28 && relRight <= 28) {
                        top = Math.max(2, Math.round(relTop));
                        size = Math.min(32, Math.max(22, Math.round(wlRect.height)));
                        const baseRight = parseFloat(wlStyle.right);
                        const effectiveWidth = wlRect.width <= 36 ? wlRect.width : size;
                        const wlRightEdge = Number.isFinite(baseRight) && wlRect.width > 36
                            ? baseRight + effectiveWidth
                            : Math.max(0, relRight) + effectiveWidth;
                        right = Math.max(34, Math.round(wlRightEdge + 6));
                    }
                } else {
                    const cssTop = parseFloat(wlStyle.top);
                    const cssRight = parseFloat(wlStyle.right);
                    const cssHeight = parseFloat(wlStyle.height);
                    if ((!Number.isFinite(cssTop) || cssTop <= 28) && (!Number.isFinite(cssRight) || cssRight <= 28)) {
                        if (Number.isFinite(cssTop) && cssTop >= 0) top = Math.round(cssTop);
                        if (Number.isFinite(cssHeight) && cssHeight >= 20) size = Math.min(32, Math.round(cssHeight));
                        right = Math.round((Number.isFinite(cssRight) && cssRight >= 0 ? cssRight : 6) + size + 6);
                    }
                }
            }
            btn.style.setProperty('--bpv-dyn-top', `${top}px`);
            btn.style.setProperty('--bpv-dyn-right', `${right}px`);
            btn.style.setProperty('--bpv-dyn-size', `${size}px`);
        }

        function ensureButton(cover) {
            const url = resolveVideoUrl(cover);
            if (!url) return;
            let btn = cover.querySelector(':scope > .bpv-dyn-open-btn');
            if (!btn) {
                btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'bpv-dyn-open-btn';
                btn.title = '后台新标签页打开';
                btn.setAttribute('aria-label', '后台新标签页打开');
                btn.dataset.tip = '后台打开';
                btn.append(
                    createSvgIcon('bpv-dyn-icon-open', ['M9.5 2.5h4v4', 'M13.5 2.5L7.2 8.8', 'M12.5 8.8v3.7a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3.7']),
                    createSvgIcon('bpv-dyn-icon-ok', ['M3 8.5l3.2 3.2L13 4.5']),
                );
                const stopBubble = event => { event.stopPropagation(); };
                ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick'].forEach(type => {
                    btn.addEventListener(type, stopBubble, true);
                });
                const handleOpen = event => {
                    if (event.type === 'auxclick' && event.button !== 1) return;
                    event.preventDefault();
                    event.stopPropagation();
                    event.stopImmediatePropagation();
                    const targetUrl = resolveVideoUrl(cover) || btn.dataset.url || '';
                    if (!targetUrl) return;
                    openInBackground(targetUrl);
                    btn.dataset.opened = 'true';
                    btn.dataset.tip = '已后台打开';
                    clearTimeout(feedbackTimers.get(btn));
                    feedbackTimers.set(btn, window.setTimeout(() => {
                        delete btn.dataset.opened;
                        btn.dataset.tip = '后台打开';
                    }, 1400));
                };
                btn.addEventListener('click', handleOpen, true);
                btn.addEventListener('auxclick', handleOpen, true);
                cover.appendChild(btn);
            }
            btn.dataset.url = url;
            alignButton(cover, btn);
            requestAnimationFrame(() => {
                if (btn.isConnected && active()) alignButton(cover, btn);
            });
        }

        function onHover(event) {
            if (!active() || isHydrationPending()) return;
            const cover = findHoveredCover(event.target);
            if (cover) ensureButton(cover);
        }

        function cleanup() {
            document.querySelectorAll('.bpv-dyn-open-btn').forEach(node => node.remove());
            document.querySelectorAll('.bpv-dyn-open-host, .bpv-dyn-open-relative').forEach(node => {
                node.classList.remove('bpv-dyn-open-host', 'bpv-dyn-open-relative');
            });
        }

        function sync() {
            if (!active()) {
                if (listening) {
                    document.removeEventListener('pointerover', onHover, true);
                    document.removeEventListener('mouseover', onHover, true);
                    listening = false;
                }
                cleanup();
                return;
            }
            if (!listening) {
                document.addEventListener('pointerover', onHover, true);
                document.addEventListener('mouseover', onHover, true);
                listening = true;
            }
        }

        return { sync };
    }

    function renderStylesheet() {
        if (!dynamicVars.size) return css;
        return `${css}\n:root { ${[...dynamicVars].map(([name, value]) => `${name}: ${value};`).join(' ')} }\n`;
    }

    function ensureStyleElement() {
        let style = document.getElementById(STYLE_ID);
        if (!style) {
            if (!document.head) return null;
            style = document.createElement('style');
            style.id = STYLE_ID;
            style.textContent = renderStylesheet();
            document.head.appendChild(style);
        } else if (document.head && style.parentElement !== document.head) {
            document.head.appendChild(style);
        }
        return style;
    }

    function flushDynamicVars() {
        const style = ensureStyleElement();
        if (style) style.textContent = renderStylesheet();
    }

    function setDynamicVar(name, value, flush = true) {
        const normalized = value || '';
        if ((dynamicVars.get(name) || '') === normalized) return false;
        if (normalized) dynamicVars.set(name, normalized);
        else dynamicVars.delete(name);
        if (flush) flushDynamicVars();
        return true;
    }

    function isHydrationPending() {
        if (document.readyState === 'loading') return true;
        const app = document.getElementById('app');
        if (!app?.hasAttribute('data-server-rendered')) {
            hydrationObserver?.disconnect();
            hydrationObservedApp = null;
            if (hydrationTimer) {
                clearTimeout(hydrationTimer);
                hydrationTimer = 0;
            }
            return false;
        }
        const remaining = hydrationDeadline - performance.now();
        if (remaining <= 0) return false;
        if (hydrationObservedApp !== app) {
            hydrationObserver?.disconnect();
            hydrationObserver ||= new MutationObserver(schedule);
            hydrationObserver.observe(app, { attributes: true, attributeFilter: ['data-server-rendered'] });
            hydrationObservedApp = app;
        }
        if (!hydrationTimer) {
            hydrationTimer = window.setTimeout(() => {
                hydrationTimer = 0;
                schedule();
            }, Math.ceil(remaining) + 16);
        }
        return true;
    }

    function canInsertIntoPageContainer() {
        if (isHydrationPending()) return false;
        if (!document.getElementById('app') || document.readyState === 'complete') return true;
        const remaining = containerInsertDeadline - performance.now();
        if (remaining <= 0) return true;
        if (!containerInsertTimer) {
            containerInsertTimer = window.setTimeout(() => {
                containerInsertTimer = 0;
                schedule();
            }, Math.ceil(remaining) + 16);
        }
        return false;
    }

    function schedule() {
        if (!refreshFrame) refreshFrame = requestAnimationFrame(refresh);
    }

    // 通知播放器重新测量弹幕、字幕和控制栏。只有尺寸实际改变时才发一次，且忽略自身派发的事件避免回环。
    function notifyPlayerResize() {
        if (resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => {
            resizeFrame = 0;
            const event = new Event('resize');
            ownResizeEvent = event;
            try {
                window.dispatchEvent(event);
            } finally {
                ownResizeEvent = null;
            }
        });
    }

    function restore(silent = false) {
        const layoutChanged = restorePageLayout(true);
        restoreUpPanel();
        let varsChanged = false;
        if (setDynamicVar(HEIGHT_VAR, '', false)) varsChanged = true;
        if (setDynamicVar(WIDTH_VAR, '', false)) varsChanged = true;
        if (varsChanged) flushDynamicVars();
        if (!root) {
            if ((layoutChanged || varsChanged) && !silent) notifyPlayerResize();
            return;
        }
        const attrChanged = root.hasAttribute(ACTIVE_ATTR) || root.hasAttribute(FORMAT_ATTR);
        root.removeAttribute(ACTIVE_ATTR);
        root.removeAttribute(FORMAT_ATTR);
        if ((layoutChanged || varsChanged || attrChanged) && !silent) notifyPlayerResize();
    }

    function onMediaEvent(event) {
        if (event.currentTarget !== media) return;
        if (event.type === 'emptied' || event.type === 'loadstart') {
            mediaReady = false;
            restore();
        } else {
            mediaReady = Number(media.videoWidth) > 0 && Number(media.videoHeight) > 0;
        }
        schedule();
    }

    function bindMedia(nextMedia) {
        if (media === nextMedia) return;
        if (media) MEDIA_EVENTS.forEach(type => media.removeEventListener(type, onMediaEvent));
        restore();
        media = nextMedia;
        mediaReady = !!media && Number(media.readyState) >= 1
            && Number(media.videoWidth) > 0 && Number(media.videoHeight) > 0;
        if (media) MEDIA_EVENTS.forEach(type => media.addEventListener(type, onMediaEvent));
    }

    function bindRoot(nextRoot) {
        if (root === nextRoot) return;
        bindMedia(null);
        restore();
        playerObserver?.disconnect();
        sizeObserver?.disconnect();
        root = nextRoot;
        container = null;
        if (!root) return;

        playerObserver = new MutationObserver(records => {
            const changed = records.some(record => {
                if (record.type === 'attributes') {
                    return record.target === root || record.target === container
                        || record.target === media;
                }
                // 弹幕每帧增删节点，不因此重新测量整个播放器。
                return [...record.addedNodes, ...record.removedNodes].some(node =>
                    node.nodeType === 1 && (node.matches('video, bwp-video, .bpx-player-container, .bpx-docker')
                        || node.querySelector('video, bwp-video, .bpx-player-container')));
            });
            if (changed) schedule();
        });
        playerObserver.observe(root, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-screen', 'class', 'src'],
        });
        if (typeof ResizeObserver === 'function') {
            sizeObserver = new ResizeObserver(schedule);
            sizeObserver.observe(root);
        }
    }

    function isPortrait() {
        return mediaReady && !!media?.isConnected
            && Number(media.videoWidth) > 0 && Number(media.videoHeight) > Number(media.videoWidth);
    }

    function isLandscape() {
        return mediaReady && !!media?.isConnected
            && Number(media.videoHeight) > 0 && Number(media.videoWidth) > Number(media.videoHeight);
    }

    function canOptimize() {
        return isPortrait() || isLandscape();
    }

    function isCurrentFormatEnabled() {
        return (isPortrait() && settings.portraitEnabled) || (isLandscape() && settings.landscapeEnabled);
    }

    function restorePageLayout(silent = false) {
        let changed = false;
        if (layoutRoot) {
            if (layoutRoot.hasAttribute(PAGE_LAYOUT_ATTR)) {
                layoutRoot.removeAttribute(PAGE_LAYOUT_ATTR);
                changed = true;
            }
            layoutRoot = null;
        }
        let varsChanged = false;
        for (const name of PAGE_VARS) {
            if (setDynamicVar(name, '', false)) varsChanged = true;
        }
        if (varsChanged) {
            flushDynamicVars();
            changed = true;
        }
        if (changed && !silent) notifyPlayerResize();
        return changed;
    }

    function syncPageLayout(inset) {
        const width = document.documentElement.clientWidth;
        const page = root.closest('#mirror-vdcon');
        const left = root.closest('.left-container, .playlist-container--left');
        const right = page?.querySelector(':scope > .right-container, :scope > .playlist-container--right');
        const mode = isPortrait() ? 'portrait' : 'landscape';
        const threshold = mode === 'portrait' ? 1440 : 1100;
        if (width < threshold || !left || left.parentElement !== page || !right
            || !left.querySelector(':scope > .video-info-container')) {
            return restorePageLayout(true);
        }
        if (layoutRoot && layoutRoot !== page) layoutRoot.removeAttribute(PAGE_LAYOUT_ATTR);
        layoutRoot = page;
        let changed = page.getAttribute(PAGE_LAYOUT_ATTR) !== mode;
        let varsChanged = false;
        const maxWidth = Math.max(0, width - 32 - 24 - 320);
        if (mode === 'landscape' && (changed || !dynamicVars.get('--bpv-landscape-width'))) {
            if (setDynamicVar('--bpv-landscape-width', `${maxWidth}px`, false)) varsChanged = true;
        }
        const middle = Math.min(960, Math.max(640, Math.floor(width * 0.48)));
        const infoWidth = Math.min(360, Math.max(0, (width - 32 - 48 - middle) / 2));
        const documentTop = page.getBoundingClientRect().top + window.scrollY;
        const values = [`${middle}px`, `${infoWidth}px`, `${Math.max(8, Math.round(inset + 8 - documentTop))}px`];
        PAGE_VARS.slice(0, 3).forEach((name, index) => {
            if (setDynamicVar(name, values[index], false)) varsChanged = true;
        });
        if (varsChanged) {
            flushDynamicVars();
            changed = true;
        }
        if (page.getAttribute(PAGE_LAYOUT_ATTR) !== mode) {
            page.setAttribute(PAGE_LAYOUT_ATTR, mode);
            changed = true;
        }
        if (mode === 'landscape') {
            const aspect = Number(media.videoWidth) / Number(media.videoHeight);
            const viewportHeight = window.visualViewport?.height || window.innerHeight;
            const wantedWidth = Math.min(maxWidth, landscapeHeightBudget(viewportHeight, inset) * aspect);
            let value = `${Math.max(0, wantedWidth).toFixed(3)}px`;
            if (setDynamicVar('--bpv-landscape-width', value, true)) {
                changed = true;
                // 列宽收窄使长标题换行增高时，同帧收敛到较窄宽度，避免跨帧反复缩放。
                const recheckedWidth = Math.min(wantedWidth, landscapeHeightBudget(viewportHeight, inset) * aspect);
                if (wantedWidth - recheckedWidth > 0.5) {
                    value = `${Math.max(0, recheckedWidth).toFixed(3)}px`;
                    setDynamicVar('--bpv-landscape-width', value, true);
                }
            }
        }
        return changed;
    }

    function restoreUpPanel() {
        if (upAlignedPage) {
            upAlignedPage.removeAttribute(UP_ALIGNED_ATTR);
            upAlignedPage = null;
        }
        upOffsetValue = 0;
        setDynamicVar(UP_OFFSET_VAR, '');
    }

    function syncUpPanel() {
        const page = root.closest('#mirror-vdcon');
        const right = page?.querySelector(':scope > .right-container, :scope > .playlist-container--right');
        const panel = right?.querySelector('.up-panel-container');
        const left = root.closest('.left-container, .playlist-container--left');
        if (!page || !panel || !left) {
            restoreUpPanel();
            return;
        }
        // 用 CSS margin-top 对齐右栏作者卡片，不向 Vue 容器内插入额外节点，避免破坏水合与列表更新。
        const appliedOffset = upAlignedPage === page && page.getAttribute(UP_ALIGNED_ATTR) === 'true' ? upOffsetValue : 0;
        const playerInset = root.getBoundingClientRect().top - left.getBoundingClientRect().top;
        const panelInset = panel.getBoundingClientRect().top - right.getBoundingClientRect().top - appliedOffset;
        const offset = Math.max(0, Math.round(playerInset - panelInset));
        if (!offset) {
            restoreUpPanel();
            return;
        }
        if (upAlignedPage && upAlignedPage !== page) upAlignedPage.removeAttribute(UP_ALIGNED_ATTR);
        upAlignedPage = page;
        upOffsetValue = offset;
        setDynamicVar(UP_OFFSET_VAR, `${offset}px`);
        if (page.getAttribute(UP_ALIGNED_ATTR) !== 'true') page.setAttribute(UP_ALIGNED_ATTR, 'true');
    }

    function isNormalMode() {
        if (!container || document.fullscreenElement || document.webkitFullscreenElement
            || document.pictureInPictureElement === media) return false;
        const screen = container.getAttribute('data-screen');
        return (!screen || screen === 'normal') && getComputedStyle(container).position !== 'fixed';
    }

    function headerHeight() {
        const headers = document.querySelectorAll(HEADER_SELECTOR);
        let height = 0;
        let visiblePlaceholder = false;
        for (const header of headers) {
            const style = getComputedStyle(header);
            if (style.display === 'none' || style.visibility === 'hidden' || !header.getClientRects().length) continue;
            visiblePlaceholder = true;
            const rect = header.getBoundingClientRect();
            const pinned = style.position === 'fixed' || style.position === 'sticky' || window.scrollY <= 2;
            // 加载早期外层高度可能是 0，而实际导航条是 absolute/fixed 子元素。
            height = Math.max(height, rect.height, pinned && rect.top >= 0 && rect.top < 120 ? rect.bottom : 0);
        }
        // 顶部栏尚未挂载时先预留常见的 64px，加载完成后按真实尺寸重算。
        return Math.round(height) || (!headers.length || visiblePlaceholder ? 64 : 0);
    }

    function observeLayout() {
        const next = [...document.querySelectorAll(LAYOUT_SELECTOR)];
        if (next.length === layoutNodes.length && next.every((node, index) => node === layoutNodes[index])) return;
        layoutObserver?.disconnect();
        layoutSizeObserver?.disconnect();
        layoutNodes = next;
        layoutObserver ??= new MutationObserver(schedule);
        if (typeof ResizeObserver === 'function') layoutSizeObserver ??= new ResizeObserver(schedule);
        for (const node of layoutNodes) {
            layoutObserver.observe(node, {
                childList: true, subtree: true, characterData: true, attributes: true,
                attributeFilter: ['class', 'style', 'hidden'],
            });
            layoutSizeObserver?.observe(node);
        }
    }

    function isWatchLaterPage(pathname = location.pathname) {
        return /^\/list\/watchlater\/?$/.test(pathname);
    }

    function isDynamicFeedPage() {
        return location.hostname === 't.bilibili.com' || location.pathname.startsWith('/dyn-fixture');
    }

    function isSupportedPage() {
        return location.hostname !== 't.bilibili.com' && (location.pathname.startsWith('/video/') || isWatchLaterPage());
    }

    function routeKey() {
        const url = new URL(location.href);
        if (isWatchLaterPage(url.pathname)) {
            // 列表切换视频时 pathname 不变；忽略分享参数和排序参数，避免重复滚动。
            const videoId = url.searchParams.get('bvid') || url.searchParams.get('oid') || '';
            return `/list/watchlater?video=${videoId}&p=${url.searchParams.get('p') || '1'}`;
        }
        return `${url.pathname}?p=${url.searchParams.get('p') || '1'}`;
    }

    function isEditing(target) {
        return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
    }

    function landscapeTitleSpace() {
        if (!isLandscape()) return 0;
        const left = root?.closest('.left-container, .playlist-container--left');
        const info = left?.querySelector(':scope > .video-info-container');
        if (!info || !info.getClientRects().length) return 0;
        const infoRect = info.getBoundingClientRect();
        if (infoRect.height <= 0) return 0;
        // 包括标题、播放量、发布时间以及它们到播放器之间的间距。
        return Math.max(0, root.getBoundingClientRect().top - infoRect.top);
    }

    function landscapeScrollOffset() {
        if (!isLandscape() || landscapeTitleSpace() <= 0) return 0;
        const left = root.closest('.left-container, .playlist-container--left');
        const info = left?.querySelector(':scope > .video-info-container');
        const title = info?.querySelector('h1');
        if (!title || !title.getClientRects().length) return 0;
        // 最多额外上移 10px，并为标题文字保留至少 4px 的导航栏间隙。
        const safeOffset = title.getBoundingClientRect().top - info.getBoundingClientRect().top + 4;
        return Math.min(LANDSCAPE_BOTTOM_GAP, Math.max(0, safeOffset));
    }

    function landscapeHeightBudget(viewportHeight, inset) {
        const available = viewportHeight - inset - 8 - landscapeTitleSpace()
            + landscapeScrollOffset() - LANDSCAPE_BOTTOM_GAP;
        return Math.max(0, available) * settings.heightPercent / 100;
    }

    function focusPlayer() {
        if (!root?.hasAttribute(ACTIVE_ATTR) || !isNormalMode()) return;
        userScrolledRoute = '';
        const inset = headerHeight();
        const titleSpace = landscapeTitleSpace();
        const scrollOffset = landscapeScrollOffset();
        const documentTop = root.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: Math.max(0, documentTop - titleSpace - inset - 8 + scrollOffset), behavior: 'instant' });
        alignment = {
            route: routeKey(), documentTop, inset, titleSpace, scrollOffset, scrollTop: window.scrollY,
            height: root.getBoundingClientRect().height,
        };
    }

    function maintainAlignment(key, inset) {
        if (!alignment || document.hidden) return;
        if (alignment.route !== key) {
            alignment = null;
            return;
        }
        const rect = root.getBoundingClientRect();
        const documentTop = rect.top + window.scrollY;
        const documentShift = documentTop - alignment.documentTop;
        const scrollShift = window.scrollY - alignment.scrollTop;
        const changed = Math.abs(documentShift) > 1 || Math.abs(inset - alignment.inset) > 1
            || Math.abs(rect.height - alignment.height) > 1
            || Math.abs(landscapeTitleSpace() - alignment.titleSpace) > 1
            || Math.abs(landscapeScrollOffset() - alignment.scrollOffset) > 1;
        if (changed && (Math.abs(scrollShift) <= 2 || Math.abs(scrollShift - documentShift) <= 2)) {
            // 兼容浏览器的滚动锚定：布局变化引起的自动滚动不当作用户主动滚动。
            focusPlayer();
        } else if (Math.abs(scrollShift) > 2) {
            alignment = null;
        }
    }

    function refresh() {
        refreshFrame = 0;
        if (isHydrationPending()) return;
        if (!ensureStyleElement()) return;
        dynamicBgOpen.sync();
        observeLayout();
        bindRoot(isSupportedPage() ? document.getElementById('playerWrap') : null);
        if (!root) {
            alignment = null;
            danmakuJump.sync();
            return;
        }
        container = root.querySelector('.bpx-player-container');
        bindMedia(root.querySelector(MEDIA_SELECTOR));
        danmakuJump.sync();

        if (!settings.enabled || !isCurrentFormatEnabled() || !isNormalMode()) {
            if (!settings.enabled || mediaReady || !isNormalMode()) alignment = null;
            restore();
            return;
        }

        const wasActive = root.getAttribute(ACTIVE_ATTR) === 'true' || !!layoutRoot;
        const viewportHeight = window.visualViewport?.height || window.innerHeight;
        const inset = headerHeight();
        const layoutChanged = syncPageLayout(inset);
        const landscape = isLandscape();
        const parent = root.parentElement;
        const parentStyle = getComputedStyle(parent);
        const width = landscape
            ? parent.clientWidth - parseFloat(parentStyle.paddingLeft) - parseFloat(parentStyle.paddingRight)
            : root.getBoundingClientRect().width;
        // 横屏先为标题和发布时间预留空间，其余高度留给画面；弹幕栏排在下方。
        // 8px 与 focusPlayer 的顶部间距一致，底部播放控制仍位于视窗内。
        const availableHeight = viewportHeight - inset - 8 - landscapeTitleSpace();
        const footer = root.querySelector('.bpx-player-sending-area')?.getBoundingClientRect().height || 0;
        const aspect = Number(media.videoWidth) / Number(media.videoHeight);
        const requestedHeight = landscape ? landscapeHeightBudget(viewportHeight, inset)
            : availableHeight * settings.heightPercent / 100;
        const videoHeight = landscape ? Math.min(requestedHeight, width / aspect)
            : Math.floor(Math.min(requestedHeight, width / aspect));
        const height = videoHeight + footer;
        if (width <= 0 || videoHeight < 160) {
            restore(!wasActive);
            return;
        }

        const value = `${Number(height.toFixed(3))}px`;
        const widthValue = landscape ? `${(videoHeight * aspect).toFixed(3)}px` : '';
        const format = landscape ? 'landscape' : 'portrait';
        let varsChanged = false;
        if (setDynamicVar(WIDTH_VAR, widthValue, false)) varsChanged = true;
        if (setDynamicVar(HEIGHT_VAR, value, false)) varsChanged = true;
        if (varsChanged) flushDynamicVars();
        const attrChanged = root.getAttribute(ACTIVE_ATTR) !== 'true' || root.getAttribute(FORMAT_ATTR) !== format;
        if (attrChanged) {
            root.setAttribute(FORMAT_ATTR, format);
            root.setAttribute(ACTIVE_ATTR, 'true');
        }
        if (layoutChanged || varsChanged || attrChanged) notifyPlayerResize();
        syncUpPanel();

        const key = routeKey();
        maintainAlignment(key, inset);
        if (!document.hidden && focusedRoute !== key) {
            focusedRoute = key;
            // 仅在页面顶部首次识别时对齐；用户已滚动到评论等位置时保留阅读位置。
            if (settings.autoFocus && userScrolledRoute !== key
                && window.scrollY <= headerHeight() + 80 && !isEditing(document.activeElement)) {
                focusPlayer();
            }
        }
    }

    function updateSetting(name, value) {
        settings[name] = value;
        const currentDisabled = !settings.enabled || !isCurrentFormatEnabled();
        if (currentDisabled || (name === 'autoFocus' && !value)) alignment = null;
        try {
            if (typeof GM_setValue === 'function') GM_setValue(`bpv.${name}`, value);
        } catch {
            // 存储不可用时，本次页面的设置仍然生效。
        }
        // 当前方向关闭时立即清理尺寸与布局；修改另一方向不打断正在观看的视频。
        if (currentDisabled) restore();
        danmakuJump.sync();
        dynamicBgOpen.sync();
        registerMenus();
        schedule();
    }

    function registerMenus() {
        if (typeof GM_registerMenuCommand !== 'function') return;
        if (typeof GM_unregisterMenuCommand === 'function') {
            menuIds.splice(0).forEach(id => GM_unregisterMenuCommand(id));
        } else if (menuIds.length) {
            return;
        }
        menuIds.push(GM_registerMenuCommand(`播放器优化：${settings.enabled ? '开' : '关'}（总开关，Alt+V）`, () => updateSetting('enabled', !settings.enabled)));
        menuIds.push(GM_registerMenuCommand(`竖屏放大：${settings.portraitEnabled ? '开' : '关'}`, () => updateSetting('portraitEnabled', !settings.portraitEnabled)));
        menuIds.push(GM_registerMenuCommand(`横屏放大：${settings.landscapeEnabled ? '开' : '关'}`, () => updateSetting('landscapeEnabled', !settings.landscapeEnabled)));
        menuIds.push(GM_registerMenuCommand(`弹幕跳转提示：${settings.danmakuJumpEnabled ? '开' : '关'}`, () => updateSetting('danmakuJumpEnabled', !settings.danmakuJumpEnabled)));
        menuIds.push(GM_registerMenuCommand('查看弹幕跳转线索', () => danmakuJump.inspect()));
        menuIds.push(GM_registerMenuCommand(`动态悬浮后台打开：${settings.dynBgTabEnabled ? '开' : '关'}`, () => updateSetting('dynBgTabEnabled', !settings.dynBgTabEnabled)));
        menuIds.push(GM_registerMenuCommand(`首次自动对齐：${settings.autoFocus ? '开' : '关'}`, () => updateSetting('autoFocus', !settings.autoFocus)));
        menuIds.push(GM_registerMenuCommand(`画面高度：${settings.heightPercent}%（点击切换）`, () => {
            const presets = [100, 90, 80, 70, 60, 50];
            const next = (presets.indexOf(settings.heightPercent) + 1) % presets.length;
            updateSetting('heightPercent', presets[next]);
        }));
        menuIds.push(GM_registerMenuCommand('对齐播放器（Alt+Shift+V）', focusPlayer));
    }

    function start() {
        if (document.getElementById(STYLE_ID)) return;
        ensureStyleElement();

        // 处理播放器延迟插入以及页面内导航时整个播放器被替换。
        const discoveryObserver = new MutationObserver(records => {
            if (!document.getElementById(STYLE_ID)) ensureStyleElement();
            if (!root?.isConnected || records.some(record =>
                [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1
                    && (node.matches(LAYOUT_SELECTOR) || node.querySelector(LAYOUT_SELECTOR))))) schedule();
        });
        discoveryObserver.observe(document.documentElement, { childList: true, subtree: true });
        document.addEventListener('DOMContentLoaded', schedule, { once: true });
        window.addEventListener('load', schedule, { once: true });
        window.addEventListener('resize', event => {
            if (event !== ownResizeEvent) schedule();
        }, { passive: true });
        window.visualViewport?.addEventListener('resize', schedule, { passive: true });
        window.addEventListener('popstate', schedule);
        document.addEventListener('visibilitychange', schedule);
        document.addEventListener('fullscreenchange', schedule);
        document.addEventListener('webkitfullscreenchange', schedule);
        document.addEventListener('enterpictureinpicture', schedule, true);
        document.addEventListener('leavepictureinpicture', schedule, true);
        const stopAlignment = () => {
            alignment = null;
            userScrolledRoute = routeKey();
        };
        window.addEventListener('wheel', stopAlignment, { passive: true });
        window.addEventListener('touchmove', stopAlignment, { passive: true });
        document.addEventListener('pointerdown', event => {
            if (event.button === 1 || event.clientX >= document.documentElement.clientWidth) stopAlignment();
        }, { passive: true });
        document.addEventListener('keydown', event => {
            if (!isEditing(event.target) && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) {
                queueMicrotask(() => { if (!event.defaultPrevented) stopAlignment(); });
            }
            if (!event.altKey || event.ctrlKey || event.metaKey || event.repeat || event.isComposing
                || event.key.toLowerCase() !== 'v' || isEditing(event.target) || !canOptimize() || !isNormalMode()) return;
            event.preventDefault();
            if (event.shiftKey) focusPlayer();
            else updateSetting('enabled', !settings.enabled);
        });

        // 补充检测 history.pushState 路由变化；不改写网站的 history 或播放器 API。
        window.setInterval(() => { if (!document.hidden) schedule(); }, 1500);
        registerMenus();
        schedule();
    }

    if (document.documentElement) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
