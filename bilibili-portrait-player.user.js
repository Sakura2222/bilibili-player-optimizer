// ==UserScript==
// @name         B站播放器显示优化
// @namespace    bili-portrait-player.local
// @version      0.5.0
// @description  优化横竖屏播放器布局，支持稍后再看、弹幕时间线索跳转、动态页悬浮后台打开与时间线快速跳转。
// @author       Anon Tokyo (Sakura2222)
// @homepageURL  https://github.com/Sakura2222/bilibili-player-optimizer
// @supportURL   https://github.com/Sakura2222/bilibili-player-optimizer/issues
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/list/watchlater*
// @match        https://t.bilibili.com/*
// @run-at       document-idle
// @grant        unsafeWindow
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
        dynTimelineEnabled: readSetting('dynTimelineEnabled', true) !== false,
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
    const dynamicTimeline = createDynamicTimelineController();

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
        #bpv-dyn-timeline {
            position: fixed;
            right: 20px;
            bottom: 88px;
            z-index: 95;
            font: 13px/1.5 system-ui, sans-serif;
            color: var(--text1, #24282d);
            box-sizing: border-box;
        }
        #bpv-dyn-timeline[data-bpv-tl-docked="sidebar"] {
            position: sticky;
            top: 76px;
            right: auto;
            bottom: auto;
            width: 100%;
            margin-top: 8px;
            z-index: 9;
        }
        #bpv-dyn-timeline[hidden] { display: none !important; }
        #bpv-dyn-timeline .bpv-tl-dock {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 6px;
        }
        #bpv-dyn-timeline[data-bpv-tl-docked="sidebar"] .bpv-tl-dock {
            justify-content: flex-start;
            flex-wrap: wrap;
            padding: 8px 10px;
            border-radius: 6px;
            background: var(--bg1, #fff);
            border: 1px solid var(--line_regular, #e3e5e7);
        }
        #bpv-dyn-timeline .bpv-tl-toggle {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            padding: 7px 12px;
            border-radius: 999px;
            border: 1px solid var(--line_regular, #e3e5e7);
            background: var(--bg1, #fff);
            color: inherit;
            font: 600 13px/1.2 system-ui, sans-serif;
            cursor: pointer;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.1);
            white-space: nowrap;
        }
        #bpv-dyn-timeline[data-bpv-tl-docked="sidebar"] .bpv-tl-toggle {
            flex: 1 1 auto;
            padding: 6px 8px;
            font-size: 12px;
            box-shadow: none;
        }
        #bpv-dyn-timeline .bpv-tl-toggle:hover { border-color: #00a1d6; color: #00a1d6; }
        #bpv-dyn-timeline .bpv-tl-resume-pill {
            border-color: #00a1d6;
            color: #008ab8;
        }
        #bpv-dyn-timeline .bpv-tl-saved-box {
            padding: 6px 8px;
            margin-bottom: 6px;
            border-radius: 6px;
            background: var(--bg2, #f6f7f8);
            border: 1px solid var(--line_regular, #e3e5e7);
        }
        #bpv-dyn-timeline .bpv-tl-saved-info {
            margin: 0 0 5px;
            font-size: 12px;
            line-height: 1.35;
            color: var(--text2, #4e545c);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        #bpv-dyn-timeline .bpv-tl-saved-actions {
            display: flex;
            gap: 5px;
            flex-wrap: wrap;
        }
        #bpv-dyn-timeline button[disabled] {
            opacity: 0.5;
            cursor: not-allowed;
        }
        #bpv-dyn-timeline .bpv-tl-panel {
            width: 320px;
            max-height: calc(100vh - 88px);
            overflow-y: auto;
            box-sizing: border-box;
            padding: 10px 12px;
            border-radius: 10px;
            border: 1px solid var(--line_regular, #e3e5e7);
            background: var(--bg1, #fff);
            box-shadow: 0 6px 22px rgba(0, 0, 0, 0.14);
        }
        #bpv-dyn-timeline[data-bpv-tl-docked="sidebar"] .bpv-tl-panel {
            width: 100%;
            padding: 9px 10px;
            border-radius: 6px;
            box-shadow: none;
        }
        #bpv-dyn-timeline[data-bpv-tl-clamped="true"] .bpv-tl-panel {
            position: fixed;
            z-index: 120;
            box-shadow: 0 8px 26px rgba(0, 0, 0, 0.16);
        }
        #bpv-dyn-timeline .bpv-tl-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 6px;
        }
        #bpv-dyn-timeline .bpv-tl-header strong { font-size: 13px; }
        #bpv-dyn-timeline button {
            font: inherit;
            font-size: 12px;
            cursor: pointer;
            border: 1px solid var(--line_regular, #d0d7de);
            border-radius: 6px;
            padding: 3px 7px;
            background: var(--bg1, #fff);
            color: inherit;
        }
        #bpv-dyn-timeline button:hover { border-color: #00a1d6; color: #00a1d6; }
        #bpv-dyn-timeline .bpv-tl-primary {
            background: #008ab8;
            border-color: #008ab8;
            color: #fff !important;
            font-weight: 600;
        }
        #bpv-dyn-timeline .bpv-tl-danger {
            background: #d9383a;
            border-color: #d9383a;
            color: #fff !important;
        }
        #bpv-dyn-timeline .bpv-tl-presets {
            display: grid;
            grid-template-columns: repeat(5, minmax(0, 1fr));
            gap: 4px;
            margin-bottom: 5px;
        }
        #bpv-dyn-timeline .bpv-tl-presets button {
            padding: 3px 2px;
            font-size: 12px;
            text-align: center;
            white-space: nowrap;
        }
        #bpv-dyn-timeline .bpv-tl-row {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 5px;
            margin-top: 5px;
        }
        #bpv-dyn-timeline input {
            font: inherit;
            font-size: 12px;
            color: inherit;
            background: var(--bg2, #f6f7f8);
            border: 1px solid var(--line_regular, #d0d7de);
            border-radius: 6px;
            padding: 2px 5px;
            min-width: 0;
        }
        #bpv-dyn-timeline input[type="number"] { width: 58px; }
        #bpv-dyn-timeline input[type="date"] { flex: 1 1 112px; }
        #bpv-dyn-timeline input[type="time"] { flex: 1 1 78px; }
        #bpv-dyn-timeline .bpv-tl-go-date { flex: 1 0 auto; white-space: nowrap; }
        #bpv-dyn-timeline .bpv-tl-status {
            margin: 6px 0 0;
            font-size: 12px;
            line-height: 1.35;
            color: var(--text3, #6d757d);
            overflow-wrap: anywhere;
        }
        [data-bpv-dyn-hit="true"] {
            outline: 2px solid #00a1d6 !important;
            outline-offset: 3px !important;
            border-radius: 8px !important;
            transition: outline-color 0.3s ease !important;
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
                    dynamicTimeline?.recordFromElement?.(cover);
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

    // BEGIN TIMELINE HELPERS — pure helpers, also exercised by local Node tests.
    const WBI_MIXIN_TAB = [
        46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
        27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
        37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
        22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
    ];
    const MD5_SHIFTS = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
        5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
        4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
        6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const MD5_K = Array.from({ length: 64 }, (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000) >>> 0);

    function md5Hex(input) {
        const bytes = new TextEncoder().encode(String(input));
        const bitLen = bytes.length * 8;
        const totalLen = (((bytes.length + 8) >> 6) + 1) << 6;
        const buffer = new Uint8Array(totalLen);
        buffer.set(bytes);
        buffer[bytes.length] = 0x80;
        const view = new DataView(buffer.buffer);
        view.setUint32(totalLen - 8, bitLen >>> 0, true);
        view.setUint32(totalLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

        let a0 = 0x67452301;
        let b0 = 0xefcdab89;
        let c0 = 0x98badcfe;
        let d0 = 0x10325476;
        const words = new Uint32Array(16);

        for (let offset = 0; offset < totalLen; offset += 64) {
            for (let i = 0; i < 16; i += 1) words[i] = view.getUint32(offset + i * 4, true);
            let a = a0;
            let b = b0;
            let c = c0;
            let d = d0;
            for (let i = 0; i < 64; i += 1) {
                let f = 0;
                let g = 0;
                if (i < 16) {
                    f = (b & c) | (~b & d);
                    g = i;
                } else if (i < 32) {
                    f = (d & b) | (~d & c);
                    g = (5 * i + 1) % 16;
                } else if (i < 48) {
                    f = b ^ c ^ d;
                    g = (3 * i + 5) % 16;
                } else {
                    f = c ^ (b | ~d);
                    g = (7 * i) % 16;
                }
                const sum = (a + f + MD5_K[i] + words[g]) >>> 0;
                const shift = MD5_SHIFTS[i];
                const rotated = ((sum << shift) | (sum >>> (32 - shift))) >>> 0;
                a = d;
                d = c;
                c = b;
                b = (b + rotated) >>> 0;
            }
            a0 = (a0 + a) >>> 0;
            b0 = (b0 + b) >>> 0;
            c0 = (c0 + c) >>> 0;
            d0 = (d0 + d) >>> 0;
        }
        const out = new Uint8Array(16);
        const outView = new DataView(out.buffer);
        outView.setUint32(0, a0, true);
        outView.setUint32(4, b0, true);
        outView.setUint32(8, c0, true);
        outView.setUint32(12, d0, true);
        return [...out].map(byte => byte.toString(16).padStart(2, '0')).join('');
    }

    function extractWbiKeyStem(urlText) {
        return String(urlText || '').match(/\/([0-9A-Za-z]+)\.[A-Za-z0-9]+(?:\?|$)/)?.[1] || '';
    }

    function computeWbiMixinKey(imgUrl, subUrl) {
        const raw = `${extractWbiKeyStem(imgUrl)}${extractWbiKeyStem(subUrl)}`;
        if (raw.length < 64) return '';
        return WBI_MIXIN_TAB.map(index => raw[index]).join('').slice(0, 32);
    }

    function signWbiUrl(urlInput, imgUrl, subUrl, wtsSec = Math.floor(Date.now() / 1000)) {
        const mixinKey = computeWbiMixinKey(imgUrl, subUrl);
        if (!mixinKey) return '';
        const url = new URL(String(urlInput), 'https://api.bilibili.com');
        url.searchParams.delete('w_rid');
        url.searchParams.delete('wts');
        const wts = String(Math.floor(wtsSec));
        url.searchParams.set('wts', wts);
        const sorted = [...url.searchParams.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        const query = sorted.map(([key, val]) => {
            const clean = String(val).replace(/[!'()*]/g, '');
            return `${encodeURIComponent(key)}=${encodeURIComponent(clean)}`;
        }).join('&');
        url.searchParams.set('w_rid', md5Hex(query + mixinKey));
        return url.toString();
    }

    function parseDynamicTimeText(rawText, nowMs = Date.now()) {
        const head = String(rawText || '').normalize('NFKC').split(/[·•]/)[0].replace(/^编辑于\s*/, '').trim();
        if (!head) return null;
        const nowSec = Math.floor(nowMs / 1000);
        if (/^刚刚$/.test(head)) return nowSec;
        const secMatch = head.match(/^(\d+)\s*秒前$/);
        if (secMatch) return nowSec - Number(secMatch[1]);
        const minMatch = head.match(/^(\d+)\s*分钟前$/);
        if (minMatch) return nowSec - Number(minMatch[1]) * 60;
        const hourMatch = head.match(/^(\d+)\s*小时前$/);
        if (hourMatch) return nowSec - Number(hourMatch[1]) * 3600;
        const dayMatch = head.match(/^(\d+)\s*天前$/);
        if (dayMatch) return nowSec - Number(dayMatch[1]) * 86400;
        const relDay = head.match(/^(昨天|前天)(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
        if (relDay) {
            const base = new Date(nowMs);
            base.setHours(0, 0, 0, 0);
            base.setDate(base.getDate() - (relDay[1] === '昨天' ? 1 : 2));
            base.setHours(relDay[2] ? Number(relDay[2]) : 12, relDay[3] ? Number(relDay[3]) : 0, relDay[4] ? Number(relDay[4]) : 0, 0);
            return Math.floor(base.getTime() / 1000);
        }
        const fullDate = head.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
        if (fullDate) {
            const dt = new Date(
                Number(fullDate[1]),
                Number(fullDate[2]) - 1,
                Number(fullDate[3]),
                fullDate[4] ? Number(fullDate[4]) : 12,
                fullDate[5] ? Number(fullDate[5]) : 0,
                fullDate[6] ? Number(fullDate[6]) : 0,
            );
            return Number.isFinite(dt.getTime()) ? Math.floor(dt.getTime() / 1000) : null;
        }
        const shortDate = head.match(/^(\d{1,2})[-/月](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
        if (shortDate) {
            const nowDate = new Date(nowMs);
            let year = nowDate.getFullYear();
            let dt = new Date(
                year,
                Number(shortDate[1]) - 1,
                Number(shortDate[2]),
                shortDate[3] ? Number(shortDate[3]) : 12,
                shortDate[4] ? Number(shortDate[4]) : 0,
                shortDate[5] ? Number(shortDate[5]) : 0,
            );
            if (dt.getTime() > nowMs + 86400 * 1000) {
                year -= 1;
                dt = new Date(year, Number(shortDate[1]) - 1, Number(shortDate[2]), dt.getHours(), dt.getMinutes(), dt.getSeconds());
            }
            return Number.isFinite(dt.getTime()) ? Math.floor(dt.getTime() / 1000) : null;
        }
        return null;
    }

    function estimateSnowflakeOffset(anchorId, anchorTs, targetTs) {
        const idStr = String(anchorId || '').trim();
        if (!/^\d{17,20}$/.test(idStr) || !Number.isFinite(anchorTs) || !Number.isFinite(targetTs) || anchorTs <= targetTs + 1800) {
            return null;
        }
        const idBig = BigInt(idStr);
        const approxMs = idBig >> 22n;
        if (approxMs < 50_000_000_000n || approxMs > 900_000_000_000n) return null;
        // 预留少量余量落在目标时间略上方，保证下一页恰好跨过分界点而不跳过头。
        const bufferSec = Math.min(3600, Math.floor((anchorTs - targetTs) * 0.05));
        const deltaMs = BigInt(Math.max(0, Math.round((anchorTs - (targetTs + bufferSec)) * 1000)));
        const estimated = idBig - (deltaMs << 22n);
        return estimated > 0n ? estimated.toString() : null;
    }

    function selectTimelineBookmark(bookmarks, targetTs, oldestLoadedTs) {
        if (!Array.isArray(bookmarks) || !Number.isFinite(targetTs)) return null;
        const ceiling = Number.isFinite(oldestLoadedTs) ? oldestLoadedTs - 1800 : Infinity;
        const valid = bookmarks.filter(item => item && /^\d{15,22}$/.test(String(item.id)) && Number.isFinite(item.ts) && item.ts < ceiling);
        const above = valid.filter(item => item.ts >= targetTs).sort((a, b) => a.ts - b.ts);
        if (above.length) return above[0];
        const nearBelow = valid.filter(item => item.ts >= targetTs - 12 * 3600).sort((a, b) => b.ts - a.ts);
        return nearBelow[0] || null;
    }
    // END TIMELINE HELPERS

    function createDynamicTimelineController() {
        const CACHE_KEY = 'dynTimelineCache';
        const LAST_SEEN_KEY = 'dynLastSeen';
        const BUCKET_SEC = 3600; // 1 小时一档稀疏书签，兼顾具体时刻跳转精度与小体积存储。
        const MAX_BOOKMARKS = 720;
        const pageWin = typeof unsafeWindow !== 'undefined' && unsafeWindow ? unsafeWindow : window;
        const knownById = new Map();
        const knownByBvid = new Map();
        let bookmarks = loadBookmarks();
        let entryBookmark = loadLastSeen();
        let latestSavedBookmark = entryBookmark;
        let entryConsumed = !entryBookmark;
        let userBrowsingActive = false;
        let autoRecordTimer = 0;
        let trackingInstalled = false;
        let saveTimer = 0;
        let wbiImgUrl = '';
        let wbiSubUrl = '';
        let lastFeedUrl = '';
        let pendingJumpOffset = '';
        let hookInstalled = false;
        let snowflakeUnsupported = false;
        let rootNode = null;
        let statusNode = null;
        let savedInfoNode = null;
        let resumeBtnNode = null;
        let pinFeedbackText = '';
        let pinFeedbackTimer = 0;
        let stopBtn = null;
        let daysInput = null;
        let dateInput = null;
        let timeInput = null;
        let expanded = false;
        let runningToken = 0;
        let highlightedCard = null;

        function active() {
            return settings.enabled && settings.dynTimelineEnabled && isDynamicFeedPage();
        }

        function loadLastSeen() {
            try {
                const raw = readSetting(LAST_SEEN_KEY, '');
                if (!raw) return null;
                const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                if (!parsed || typeof parsed !== 'object') return null;
                const id = String(parsed.id || '').trim();
                const bvid = String(parsed.bvid || '').trim();
                const ts = Math.floor(Number(parsed.ts) || 0);
                if (!id && !bvid && ts <= 0) return null;
                return {
                    id,
                    cursorAboveId: String(parsed.cursorAboveId || '').trim(),
                    bvid,
                    title: String(parsed.title || '').slice(0, 60),
                    upName: String(parsed.upName || '').slice(0, 30),
                    ts,
                    savedAt: Number(parsed.savedAt) || 0,
                };
            } catch {
                return null;
            }
        }

        function displayedBookmark() {
            return !entryConsumed && entryBookmark ? entryBookmark : latestSavedBookmark;
        }

        function formatBookmarkSummary(bm) {
            if (!bm) return '';
            const parts = [];
            if (bm.ts > 0) parts.push(formatDateLabel(bm.ts));
            if (bm.upName) parts.push(bm.upName);
            if (bm.title) parts.push(`《${bm.title}》`);
            else if (bm.bvid) parts.push(bm.bvid);
            return parts.join(' · ') || '已保存位置';
        }

        function loadBookmarks() {
            try {
                const raw = readSetting(CACHE_KEY, '[]');
                const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                if (!Array.isArray(parsed)) return [];
                return parsed.filter(item => item && /^\d{15,22}$/.test(String(item.id)) && Number.isFinite(Number(item.ts)))
                    .map(item => ({ id: String(item.id), ts: Math.floor(Number(item.ts)) }))
                    .sort((a, b) => b.ts - a.ts)
                    .slice(0, MAX_BOOKMARKS);
            } catch {
                return [];
            }
        }

        function scheduleSaveBookmarks() {
            if (saveTimer) return;
            saveTimer = window.setTimeout(() => {
                saveTimer = 0;
                try {
                    if (typeof GM_setValue === 'function') GM_setValue(`bpv.${CACHE_KEY}`, JSON.stringify(bookmarks));
                } catch {}
            }, 500);
        }

        function rememberCheckpoint(idStr, pubTs, bvid = '') {
            const cleanId = String(idStr || '').trim();
            const ts = Math.floor(Number(pubTs));
            if (!Number.isFinite(ts) || ts <= 1_400_000_000) return;
            if (cleanId) knownById.set(cleanId, ts);
            if (bvid) knownByBvid.set(bvid, { id: cleanId, ts });
            if (!/^\d{15,22}$/.test(cleanId)) return;
            const bucket = Math.floor(ts / BUCKET_SEC);
            const existingIndex = bookmarks.findIndex(item => Math.floor(item.ts / BUCKET_SEC) === bucket);
            if (existingIndex >= 0) {
                // 同一时间桶保留时间较新的一条，方便游标向旧方向翻页时覆盖桶内动态。
                if (ts <= bookmarks[existingIndex].ts) return;
                bookmarks[existingIndex] = { id: cleanId, ts };
            } else {
                bookmarks.push({ id: cleanId, ts });
            }
            bookmarks.sort((a, b) => b.ts - a.ts);
            if (bookmarks.length > MAX_BOOKMARKS) bookmarks.length = MAX_BOOKMARKS;
            scheduleSaveBookmarks();
        }

        function readWbiUrls() {
            if (wbiImgUrl && wbiSubUrl) return { imgUrl: wbiImgUrl, subUrl: wbiSubUrl };
            try {
                const storage = pageWin.localStorage || localStorage;
                const combined = storage.getItem('wbi_img_urls') || '';
                if (combined.includes('-')) {
                    const [img, sub] = combined.split('-');
                    if (extractWbiKeyStem(img) && extractWbiKeyStem(sub)) return { imgUrl: img, subUrl: sub };
                }
                const img = storage.getItem('wbi_img_url') || '';
                const sub = storage.getItem('wbi_sub_url') || '';
                if (extractWbiKeyStem(img) && extractWbiKeyStem(sub)) return { imgUrl: img, subUrl: sub };
            } catch {}
            return { imgUrl: '', subUrl: '' };
        }

        function ingestFeedPayload(payload) {
            const items = payload?.data?.items;
            if (payload?.code !== 0 || !Array.isArray(items)) return;
            for (const item of items) {
                const id = item?.id_str || item?.basic?.id_str || '';
                const pubTs = Number(item?.modules?.module_author?.pub_ts);
                const bvid = item?.modules?.module_dynamic?.major?.archive?.bvid || '';
                if (Number.isFinite(pubTs) && pubTs > 0) rememberCheckpoint(id, pubTs, bvid);
            }
            updateIdleStatus();
        }

        function maybeRewriteFeedUrl(rawUrl) {
            try {
                const url = new URL(String(rawUrl), location.href);
                if (!/\/x\/polymer\/web-dynamic\/v1\/feed\/all\b/.test(url.pathname)) return null;
                lastFeedUrl = url.toString();
                if (!pendingJumpOffset || !url.searchParams.get('offset')) return null;
                const nextOffset = pendingJumpOffset;
                url.searchParams.set('offset', nextOffset);
                if (url.searchParams.has('w_rid')) {
                    const { imgUrl, subUrl } = readWbiUrls();
                    const signed = signWbiUrl(url.toString(), imgUrl, subUrl);
                    if (!signed) return null;
                    pendingJumpOffset = '';
                    return signed;
                }
                pendingJumpOffset = '';
                return url.toString();
            } catch {
                return null;
            }
        }

        function installNetworkHook() {
            if (hookInstalled || !isDynamicFeedPage()) return;
            hookInstalled = true;
            try {
                const origFetch = pageWin.fetch;
                if (typeof origFetch === 'function') {
                    pageWin.fetch = function bpvFetch(input, init) {
                        const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input?.url || '';
                        const rewritten = active() ? maybeRewriteFeedUrl(rawUrl) : null;
                        const nextInput = rewritten ? (typeof input === 'string' || input instanceof URL ? rewritten : new Request(rewritten, input)) : input;
                        const promise = origFetch.call(this, nextInput, init);
                        if (/\/x\/(?:polymer\/web-dynamic\/v1\/feed\/all|web-interface\/nav)\b/.test(rawUrl)) {
                            promise.then(res => res.clone().json()).then(json => {
                                if (json?.data?.wbi_img) {
                                    wbiImgUrl = json.data.wbi_img.img_url || wbiImgUrl;
                                    wbiSubUrl = json.data.wbi_img.sub_url || wbiSubUrl;
                                } else {
                                    ingestFeedPayload(json);
                                }
                            }).catch(() => {});
                        }
                        return promise;
                    };
                }
            } catch {}
            try {
                const XHR = pageWin.XMLHttpRequest;
                if (XHR?.prototype) {
                    const origOpen = XHR.prototype.open;
                    const origSend = XHR.prototype.send;
                    XHR.prototype.open = function bpvXhrOpen(method, url, ...rest) {
                        const rawUrl = String(url || '');
                        const rewritten = active() ? maybeRewriteFeedUrl(rawUrl) : null;
                        this.__bpvUrl = rewritten || rawUrl;
                        return origOpen.call(this, method, rewritten || url, ...rest);
                    };
                    XHR.prototype.send = function bpvXhrSend(...args) {
                        if (/\/x\/(?:polymer\/web-dynamic\/v1\/feed\/all|web-interface\/nav)\b/.test(this.__bpvUrl || '')) {
                            this.addEventListener('load', () => {
                                try {
                                    const json = typeof this.response === 'object' && this.response ? this.response : JSON.parse(this.responseText);
                                    if (json?.data?.wbi_img) {
                                        wbiImgUrl = json.data.wbi_img.img_url || wbiImgUrl;
                                        wbiSubUrl = json.data.wbi_img.sub_url || wbiSubUrl;
                                    } else {
                                        ingestFeedPayload(json);
                                    }
                                } catch {}
                            }, { once: true });
                        }
                        return origSend.apply(this, args);
                    };
                }
            } catch {}
        }

        function extractVueItem(card) {
            let comp = card.__vueParentComponent;
            for (let depth = 0; comp && depth < 5; depth += 1, comp = comp.parent) {
                const data = comp.props?.data || comp.props?.item || comp.ctx?.item;
                if (data && (data.id_str || data.modules?.module_author?.pub_ts)) return data;
            }
            return null;
        }

        function inspectCard(card, nowMs = Date.now()) {
            const vueItem = extractVueItem(card);
            let id = String(
                vueItem?.id_str || vueItem?.basic?.id_str
                || card.getAttribute('dyn-id') || card.getAttribute('data-did')
                || card.querySelector('[dyn-id]')?.getAttribute('dyn-id') || ''
            ).trim();
            let ts = Number(vueItem?.modules?.module_author?.pub_ts);
            if (!Number.isFinite(ts) || ts <= 0) {
                if (id && knownById.has(id)) ts = knownById.get(id);
            }
            if ((!Number.isFinite(ts) || ts <= 0 || !id)) {
                const href = card.querySelector('a[href*="/video/BV"]')?.getAttribute('href') || '';
                const bvid = href.match(/\/video\/(BV[0-9A-Za-z]+)/)?.[1] || '';
                const known = bvid ? knownByBvid.get(bvid) : null;
                if (known) {
                    if (!id && known.id) id = known.id;
                    if (!Number.isFinite(ts) || ts <= 0) ts = known.ts;
                }
            }
            if (!Number.isFinite(ts) || ts <= 0) {
                const attrTs = Number(card.getAttribute('data-pub-ts'));
                if (Number.isFinite(attrTs) && attrTs > 0) ts = attrTs;
            }
            if (!Number.isFinite(ts) || ts <= 0) {
                const timeText = card.querySelector('.bili-dyn-time, .bili-dyn-item__desc, [class*="dyn-time"]')?.textContent || '';
                const parsed = parseDynamicTimeText(timeText, nowMs);
                if (parsed !== null) ts = parsed;
            }
            if (Number.isFinite(ts) && ts > 0 && id) rememberCheckpoint(id, ts);
            return { card, id, ts: Number.isFinite(ts) && ts > 0 ? ts : null };
        }

        function collectCards() {
            const nowMs = Date.now();
            const rawCards = [...document.querySelectorAll('.bili-dyn-list__items .bili-dyn-item, .bili-dyn-item')];
            return rawCards.map(card => inspectCard(card, nowMs)).filter(entry => entry.ts !== null).sort((a, b) => b.ts - a.ts);
        }

        function buildBookmarkFromCard(card) {
            if (!card) return null;
            const nowMs = Date.now();
            const info = inspectCard(card, nowMs);
            const vueItem = extractVueItem(card);
            const href = card.querySelector('a[href*="/video/BV"]')?.getAttribute('href') || '';
            const bvid = vueItem?.modules?.module_dynamic?.major?.archive?.bvid
                || href.match(/\/video\/(BV[0-9A-Za-z]+)/)?.[1] || '';
            const upName = (
                vueItem?.modules?.module_author?.name
                || card.querySelector('.bili-dyn-title__text, .bili-video-card__info--author')?.textContent
                || ''
            ).trim().slice(0, 30);
            const title = (
                vueItem?.modules?.module_dynamic?.major?.archive?.title
                || card.querySelector('.bili-dyn-card-video__title, .bili-video-card__info--tit')?.textContent
                || ''
            ).trim().slice(0, 60);
            if (!info.id && !bvid && !info.ts) return null;

            // 记录大于目标卡片的最小真实动态 id_str（紧邻上方一条），使下次请求 offset=cursorAboveId 时首条即可命中目标卡片。
            let cursorAboveId = '';
            if (/^\d{15,22}$/.test(info.id)) {
                const targetBig = BigInt(info.id);
                let bestBig = null;
                const consider = rawId => {
                    const clean = String(rawId || '').trim();
                    if (!/^\d{15,22}$/.test(clean)) return;
                    const val = BigInt(clean);
                    if (val > targetBig && (bestBig === null || val < bestBig)) bestBig = val;
                };
                for (const item of document.querySelectorAll('.bili-dyn-list__items .bili-dyn-item, .bili-dyn-item')) {
                    consider(inspectCard(item, nowMs).id);
                }
                for (const knownId of knownById.keys()) consider(knownId);
                for (const bm of bookmarks) consider(bm.id);
                if (bestBig !== null) cursorAboveId = bestBig.toString();
            }
            return {
                id: info.id || '',
                cursorAboveId,
                bvid,
                title,
                upName,
                ts: info.ts || 0,
                savedAt: nowMs,
            };
        }

        function persistBookmark(bm, manual = false) {
            if (!bm) return false;
            latestSavedBookmark = bm;
            if (manual) {
                entryBookmark = bm;
                entryConsumed = true;
            }
            if (bm.cursorAboveId && bm.ts > 0) rememberCheckpoint(bm.cursorAboveId, bm.ts + 1);
            if (bm.id && bm.ts > 0) rememberCheckpoint(bm.id, bm.ts, bm.bvid);
            try {
                if (typeof GM_setValue === 'function') GM_setValue(`bpv.${LAST_SEEN_KEY}`, JSON.stringify(bm));
            } catch {}
            refreshBookmarkUi();
            return true;
        }

        function findCurrentViewportCard() {
            const threshold = headerHeight() + 36;
            const rawCards = [...document.querySelectorAll('.bili-dyn-list__items .bili-dyn-item, .bili-dyn-item')];
            for (const card of rawCards) {
                const rect = card.getBoundingClientRect();
                if (rect.height > 0 && rect.bottom > threshold) return card;
            }
            return rawCards[rawCards.length - 1] || null;
        }

        function recordCurrentPosition(manual = false) {
            if (!active()) return false;
            const card = findCurrentViewportCard();
            const bm = buildBookmarkFromCard(card);
            if (!bm) return false;
            persistBookmark(bm, manual);
            if (manual && card) {
                if (highlightedCard && highlightedCard !== card) highlightedCard.removeAttribute('data-bpv-dyn-hit');
                highlightedCard = card;
                card.setAttribute('data-bpv-dyn-hit', 'true');
                pinFeedbackText = '✓ 已记位置';
                clearTimeout(pinFeedbackTimer);
                pinFeedbackTimer = window.setTimeout(() => {
                    pinFeedbackText = '';
                    if (!expanded && rootNode?.isConnected) renderPanel();
                }, 1400);
                if (expanded) setStatus(`已记录当前浏览位置：${formatBookmarkSummary(bm)}`, false);
                else renderPanel();
            }
            return true;
        }

        function recordFromElement(element) {
            if (!active() || !(element instanceof Element)) return;
            const card = element.closest('.bili-dyn-item');
            const bm = buildBookmarkFromCard(card);
            if (bm) persistBookmark(bm, false);
        }

        function installProgressTracking() {
            if (trackingInstalled || !isDynamicFeedPage()) return;
            trackingInstalled = true;
            const markActive = () => { userBrowsingActive = true; };
            window.addEventListener('wheel', markActive, { passive: true });
            window.addEventListener('touchmove', markActive, { passive: true });
            document.addEventListener('keydown', event => {
                if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' '].includes(event.key)) userBrowsingActive = true;
            }, { passive: true });
            window.addEventListener('scroll', () => {
                if (expanded) syncViewportClamp();
                if (!active() || runningToken || !userBrowsingActive || window.scrollY < 600) return;
                clearTimeout(autoRecordTimer);
                autoRecordTimer = window.setTimeout(() => {
                    if (active() && !runningToken && window.scrollY >= 600) recordCurrentPosition(false);
                }, 650);
            }, { passive: true });
            document.addEventListener('click', event => {
                if (!active() || !(event.target instanceof Element)) return;
                const videoLink = event.target.closest('.bili-dyn-item a[href*="/video/"], .bili-dyn-item a[href*="/bangumi/play/"]');
                if (videoLink) recordFromElement(videoLink);
            }, true);
        }

        function refreshBookmarkUi() {
            const shown = displayedBookmark();
            if (savedInfoNode) {
                const text = shown
                    ? `上次看到：${formatBookmarkSummary(shown)}`
                    : '暂未记录位置；浏览时自动保存，也可手动记录';
                savedInfoNode.textContent = text;
                savedInfoNode.title = text;
            }
            if (resumeBtnNode) {
                resumeBtnNode.disabled = !shown;
                resumeBtnNode.title = shown ? `跳转到：${formatBookmarkSummary(shown)}` : '暂无已保存的位置';
            }
            if (!expanded && rootNode?.isConnected) {
                const pill = rootNode.querySelector('.bpv-tl-resume-pill');
                if (Boolean(shown) !== Boolean(pill)) renderPanel();
                else if (shown && pill) pill.title = `跳到上次看到：${formatBookmarkSummary(shown)}`;
            }
        }

        function findSavedCardInDom(target) {
            const rawCards = [...document.querySelectorAll('.bili-dyn-list__items .bili-dyn-item, .bili-dyn-item')];
            for (const card of rawCards) {
                const info = inspectCard(card);
                if (target.id && info.id === target.id) return card;
                if (target.bvid) {
                    const href = card.querySelector('a[href*="/video/BV"]')?.getAttribute('href') || '';
                    if (href.includes(`/video/${target.bvid}`)) return card;
                }
            }
            return null;
        }

        async function jumpToSavedBookmark() {
            const target = displayedBookmark();
            if (!active() || !target) return;
            entryConsumed = true;
            const summary = formatBookmarkSummary(target);
            const existing = findSavedCardInDom(target);
            if (existing) {
                runningToken = 0;
                highlightAndScroll(existing);
                setStatus(`已回到上次位置：${summary}`, false);
                refreshBookmarkUi();
                return;
            }

            if (!expanded) {
                expanded = true;
                renderPanel();
            }
            const token = Date.now() + Math.random();
            runningToken = token;
            pendingJumpOffset = '';
            refreshBookmarkUi();

            let pages = 0;
            let cursorApplied = false;
            while (runningToken === token && pages < 80) {
                const exact = findSavedCardInDom(target);
                if (exact) {
                    runningToken = 0;
                    highlightAndScroll(exact);
                    setStatus(`已回到上次位置：${summary}`, false);
                    return;
                }
                const cards = collectCards();
                if (target.ts > 0) {
                    // 若原动态已被作者删除且翻页时间已越过该时刻，落在紧邻时间点上。
                    const fallbackMatch = findMatchingCard(cards, target.ts);
                    if (fallbackMatch.hit && fallbackMatch.hit.ts < target.ts - 300) {
                        runningToken = 0;
                        highlightAndScroll(fallbackMatch.hit.card);
                        setStatus(`原动态可能已移除，已定位到邻近时间：${formatDateLabel(fallbackMatch.hit.ts)}`, false);
                        return;
                    }
                }
                if (hasReachedEnd()) {
                    const last = cards[cards.length - 1];
                    runningToken = 0;
                    if (last) highlightAndScroll(last.card);
                    setStatus('已到达动态列表末尾。', false);
                    return;
                }

                if (!cursorApplied) {
                    const oldest = cards[cards.length - 1];
                    if (/^\d{15,22}$/.test(target.cursorAboveId) && (!oldest?.id || BigInt(target.cursorAboveId) < BigInt(oldest.id))) {
                        pendingJumpOffset = target.cursorAboveId;
                        cursorApplied = true;
                        setStatus(`正在直达上次位置：${summary}…`, true);
                    } else if (target.ts > 0 && oldest) {
                        const cached = selectTimelineBookmark(bookmarks, target.ts + 60, oldest.ts);
                        if (cached) {
                            pendingJumpOffset = cached.id;
                            cursorApplied = true;
                            setStatus(`命中本地游标，正在直达上次位置…`, true);
                        } else if (!snowflakeUnsupported && /^\d{17,20}$/.test(target.id)) {
                            const aboveEstimate = (BigInt(target.id) + 1n).toString();
                            const verified = await preflightSnowflakeCursor(aboveEstimate);
                            if (runningToken !== token) return;
                            if (verified) {
                                pendingJumpOffset = verified;
                                cursorApplied = true;
                            }
                        }
                    }
                }

                pages += 1;
                if (!pendingJumpOffset) {
                    const oldest = cards[cards.length - 1];
                    setStatus(`正在查找上次位置… 当前：${oldest ? formatDateLabel(oldest.ts) : '加载中'}（第 ${pages} 页）`, true);
                }

                const beforeCount = document.querySelectorAll('.bili-dyn-item').length;
                const maxScroll = document.documentElement.scrollHeight;
                if (window.scrollY + window.innerHeight >= maxScroll - 24) {
                    window.scrollTo({ top: Math.max(0, maxScroll - window.innerHeight - 160), behavior: 'instant' });
                }
                window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
                window.dispatchEvent(new Event('scroll'));

                let added = false;
                for (let wait = 0; wait < 28 && runningToken === token; wait += 1) {
                    await new Promise(resolve => window.setTimeout(resolve, 150));
                    if (document.querySelectorAll('.bili-dyn-item').length > beforeCount || hasReachedEnd()) {
                        added = true;
                        break;
                    }
                }
                if (runningToken !== token) return;
                if (!added) {
                    pendingJumpOffset = '';
                    runningToken = 0;
                    setStatus('未检测到更多动态加载，可稍后重试。', false);
                    return;
                }
                await new Promise(resolve => window.setTimeout(resolve, 380));
            }
            if (runningToken === token) stopJump('已达到单次查找翻页上限，可再次点击继续。');
        }

        function formatDateLabel(ts) {
            const dt = new Date(ts * 1000);
            const pad = num => String(num).padStart(2, '0');
            return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
        }

        function highlightAndScroll(card) {
            if (highlightedCard && highlightedCard !== card) highlightedCard.removeAttribute('data-bpv-dyn-hit');
            highlightedCard = card;
            card.setAttribute('data-bpv-dyn-hit', 'true');
            const top = card.getBoundingClientRect().top + window.scrollY - headerHeight() - 16;
            window.scrollTo({ top: Math.max(0, Math.round(top)), behavior: 'smooth' });
        }

        function hasReachedEnd() {
            const endNode = document.querySelector('.bili-dyn-list-no-more, .bili-dyn-up-list__nomore');
            return !!endNode && endNode.getClientRects().length > 0;
        }

        async function preflightSnowflakeCursor(estimatedId) {
            if (!estimatedId || snowflakeUnsupported) return '';
            const fetchFn = pageWin.fetch || window.fetch;
            if (typeof fetchFn !== 'function') return '';
            try {
                const tab = new URL(location.href).searchParams.get('tab') || 'video';
                const typeParam = tab === 'video' ? 'video' : tab === 'pgc' ? 'pgc' : tab === 'article' ? 'article' : 'all';
                const base = lastFeedUrl || `https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/all?timezone_offset=-480&type=${typeParam}&platform=web&offset=`;
                const url = new URL(base, location.href);
                url.searchParams.set('offset', estimatedId);
                let finalUrl = url.toString();
                if (url.searchParams.has('w_rid')) {
                    const { imgUrl, subUrl } = readWbiUrls();
                    finalUrl = signWbiUrl(finalUrl, imgUrl, subUrl) || '';
                    if (!finalUrl) return '';
                }
                const response = await fetchFn.call(pageWin, finalUrl, { credentials: 'include' });
                const json = await response.json();
                if (json?.code === 0 && Array.isArray(json.data?.items) && json.data.items.length > 0) {
                    ingestFeedPayload(json);
                    return estimatedId;
                }
                snowflakeUnsupported = true;
            } catch {
                snowflakeUnsupported = true;
            }
            return '';
        }

        function setStatus(text, busy = false) {
            if (statusNode) statusNode.textContent = text;
            if (stopBtn) stopBtn.hidden = !busy;
            if (expanded) syncViewportClamp();
        }

        function updateIdleStatus() {
            if (runningToken || !statusNode) return;
            statusNode.textContent = bookmarks.length
                ? `已记住 ${bookmarks.length} 个时间锚点，下次跳转可直接复用游标。`
                : '支持一键跳到几天前或指定日期；浏览过的日期会自动记住游标。';
        }

        function stopJump(reason = '已停止跳转。') {
            runningToken = 0;
            pendingJumpOffset = '';
            setStatus(reason, false);
        }

        function findMatchingCard(cards, targetTs) {
            for (let index = 0; index < cards.length; index += 1) {
                const item = cards[index];
                if (item.ts > targetTs) continue;
                const prev = index > 0 ? cards[index - 1] : null;
                if (prev && prev.ts - item.ts > 18 * 3600 && targetTs - item.ts > 12 * 3600) {
                    const gapBookmark = selectTimelineBookmark(bookmarks, targetTs, prev.ts);
                    if (gapBookmark && gapBookmark.ts < prev.ts - 1800 && gapBookmark.ts > item.ts + 1800) {
                        return { hit: null, ceilingTs: prev.ts };
                    }
                }
                return { hit: item, ceilingTs: null };
            }
            return { hit: null, ceilingTs: cards.length ? cards[cards.length - 1].ts : null };
        }

        async function jumpToTimestamp(targetTs, label) {
            if (!active() || !Number.isFinite(targetTs)) return;
            const token = Date.now() + Math.random();
            runningToken = token;
            pendingJumpOffset = '';

            let cards = collectCards();
            const initialMatch = findMatchingCard(cards, targetTs);
            if (initialMatch.hit) {
                runningToken = 0;
                highlightAndScroll(initialMatch.hit.card);
                setStatus(`已定位到 ${label}（${formatDateLabel(initialMatch.hit.ts)}）`, false);
                return;
            }

            let pages = 0;
            let cursorApplied = false;
            while (runningToken === token && pages < 80) {
                cards = collectCards();
                const match = findMatchingCard(cards, targetTs);
                if (match.hit) {
                    runningToken = 0;
                    highlightAndScroll(match.hit.card);
                    setStatus(`已定位到 ${label}（${formatDateLabel(match.hit.ts)}）`, false);
                    return;
                }
                if (hasReachedEnd()) {
                    const last = cards[cards.length - 1];
                    runningToken = 0;
                    if (last) highlightAndScroll(last.card);
                    setStatus('已到达动态列表末尾。', false);
                    return;
                }

                const ceilingTs = match.ceilingTs;
                if (!cursorApplied && Number.isFinite(ceilingTs)) {
                    const cached = selectTimelineBookmark(bookmarks, targetTs, ceilingTs);
                    if (cached) {
                        pendingJumpOffset = cached.id;
                        cursorApplied = true;
                        setStatus(`命中本地游标缓存，正在直达 ${label}…`, true);
                    } else if (!snowflakeUnsupported) {
                        const anchor = cards.find(item => /^\d{17,20}$/.test(item.id))
                            || [...knownById.entries()].map(([id, ts]) => ({ id, ts })).find(item => /^\d{17,20}$/.test(item.id));
                        const estimated = anchor ? estimateSnowflakeOffset(anchor.id, anchor.ts, targetTs) : null;
                        if (estimated) {
                            setStatus(`正在推算时间游标直达 ${label}…`, true);
                            const verified = await preflightSnowflakeCursor(estimated);
                            if (runningToken !== token) return;
                            if (verified) {
                                pendingJumpOffset = verified;
                                cursorApplied = true;
                            }
                        }
                    }
                }

                pages += 1;
                if (!pendingJumpOffset) {
                    const oldest = cards[cards.length - 1];
                    const currentLabel = oldest ? formatDateLabel(oldest.ts) : '加载中';
                    setStatus(`正在翻页定位 ${label}… 当前：${currentLabel}（第 ${pages} 页）`, true);
                }

                const beforeCount = document.querySelectorAll('.bili-dyn-item').length;
                const maxScroll = document.documentElement.scrollHeight;
                if (window.scrollY + window.innerHeight >= maxScroll - 24) {
                    window.scrollTo({ top: Math.max(0, maxScroll - window.innerHeight - 160), behavior: 'instant' });
                }
                window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
                window.dispatchEvent(new Event('scroll'));

                let added = false;
                for (let wait = 0; wait < 28 && runningToken === token; wait += 1) {
                    await new Promise(resolve => window.setTimeout(resolve, 150));
                    if (document.querySelectorAll('.bili-dyn-item').length > beforeCount || hasReachedEnd()) {
                        added = true;
                        break;
                    }
                }
                if (runningToken !== token) return;
                if (!added) {
                    pendingJumpOffset = '';
                    runningToken = 0;
                    setStatus('未检测到更多动态加载，可稍后重试或继续下滑。', false);
                    return;
                }
                // 保持温和翻页间隔，避免高频请求触发 B 站 -352 风控。
                await new Promise(resolve => window.setTimeout(resolve, 380));
            }
            if (runningToken === token) stopJump('已达到单次自动翻页上限，可再次点击继续往前查找。');
        }

        function jumpDaysAgo(days) {
            const num = Number(days);
            if (!Number.isFinite(num) || num <= 0) return;
            const targetTs = Math.floor(Date.now() / 1000 - num * 86400);
            jumpToTimestamp(targetTs, `${num} 天前`);
        }

        function jumpDateTime(dateValue, timeValue) {
            const dateMatch = String(dateValue || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
            if (!dateMatch) return;
            const timeMatch = String(timeValue || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
            const hour = timeMatch ? Math.min(23, Number(timeMatch[1])) : 23;
            const minute = timeMatch ? Math.min(59, Number(timeMatch[2])) : 59;
            const second = timeMatch && timeMatch[3] ? Math.min(59, Number(timeMatch[3])) : 59;
            const target = new Date(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]), hour, minute, second);
            if (!Number.isFinite(target.getTime())) return;
            const pad = num => String(num).padStart(2, '0');
            const label = timeMatch ? `${dateValue} ${pad(hour)}:${pad(minute)}` : dateValue;
            jumpToTimestamp(Math.floor(target.getTime() / 1000), label);
        }

        function el(tag, text, className) {
            const node = document.createElement(tag);
            if (text) node.textContent = text;
            if (className) node.className = className;
            return node;
        }

        function findTrendingAnchor() {
            const direct = document.querySelector(
                'aside.right .bili-dyn-search-trendings, .bili-dyn-home--member .bili-dyn-search-trendings, .bili-dyn-search-trendings, aside.right [class*="search-trending"]'
            );
            if (direct && direct.parentElement && direct.parentElement.getClientRects().length > 0) return direct;

            const scopes = document.querySelectorAll('aside.right, .bili-dyn-home--member aside, [class*="dyn-home"] [class*="right"], .right');
            const roots = scopes.length ? scopes : [document.body].filter(Boolean);
            for (const scope of roots) {
                for (const node of scope.querySelectorAll('div, section, header, h2, h3, h4, span, p')) {
                    if (rootNode && (node === rootNode || rootNode.contains(node))) continue;
                    if (node.childElementCount > 2) continue;
                    const text = (node.textContent || '').replace(/\s+/g, '');
                    if (!/^bilibili热搜$/i.test(text)) continue;
                    let card = node;
                    while (card.parentElement && card.parentElement !== scope
                        && !card.parentElement.matches('section.sticky, .sticky, aside, main, body, #app')) {
                        card = card.parentElement;
                    }
                    if (card.parentElement && card.parentElement.getClientRects().length > 0) return card;
                }
            }
            return null;
        }

        function isClippedByAncestor(node, naturalBottom) {
            for (let cur = node?.parentElement; cur && cur !== document.body && cur !== document.documentElement; cur = cur.parentElement) {
                const style = getComputedStyle(cur);
                if (/(hidden|clip|scroll|auto)/.test(`${style.overflow}${style.overflowY}`)) {
                    if (cur.getBoundingClientRect().bottom < naturalBottom - 1) return true;
                }
            }
            return false;
        }

        function syncViewportClamp() {
            if (!rootNode?.isConnected) return;
            const panel = rootNode.querySelector('.bpv-tl-panel');
            if (!expanded || !panel || rootNode.getAttribute('data-bpv-tl-docked') !== 'sidebar') {
                rootNode.removeAttribute('data-bpv-tl-clamped');
                if (panel) {
                    panel.style.left = '';
                    panel.style.width = '';
                    panel.style.bottom = '';
                    panel.style.maxHeight = '';
                }
                return;
            }
            const anchor = findTrendingAnchor();
            const refRect = (anchor || rootNode).getBoundingClientRect();
            const naturalTop = anchor ? refRect.bottom + 8 : refRect.top;
            const viewportH = window.visualViewport?.height || window.innerHeight;
            const maxAllowedH = Math.max(180, Math.round(viewportH - headerHeight() - 24));
            panel.style.maxHeight = `${maxAllowedH}px`;
            const panelH = Math.min(Math.max(panel.offsetHeight, panel.scrollHeight + 2), maxAllowedH);
            const naturalBottom = naturalTop + panelH;
            const overflowsViewport = naturalBottom > viewportH - 16;
            const clippedByParent = isClippedByAncestor(rootNode, naturalBottom);
            if (!overflowsViewport && !clippedByParent) {
                rootNode.removeAttribute('data-bpv-tl-clamped');
                panel.style.left = '';
                panel.style.width = '';
                panel.style.bottom = '';
                return;
            }
            const targetBottomEdge = Math.min(viewportH - 16, Math.max(panelH + headerHeight() + 8, naturalBottom));
            let bottomOffset = Math.max(16, Math.round(viewportH - targetBottomEdge));
            rootNode.setAttribute('data-bpv-tl-clamped', 'true');
            panel.style.left = `${Math.round(refRect.left)}px`;
            panel.style.width = `${Math.round(refRect.width)}px`;
            panel.style.bottom = `${bottomOffset}px`;
            const actualBottom = panel.getBoundingClientRect().bottom;
            if (actualBottom > viewportH - 12) {
                bottomOffset += Math.ceil(actualBottom - (viewportH - 16));
                panel.style.bottom = `${bottomOffset}px`;
            }
        }

        function mountRootNode() {
            if (!rootNode || !document.body) return;
            const anchor = canInsertIntoPageContainer() ? findTrendingAnchor() : null;
            if (anchor && anchor.parentElement) {
                if (anchor.nextElementSibling !== rootNode) anchor.insertAdjacentElement('afterend', rootNode);
                if (rootNode.getAttribute('data-bpv-tl-docked') !== 'sidebar') rootNode.setAttribute('data-bpv-tl-docked', 'sidebar');
                syncViewportClamp();
                return;
            }
            if (rootNode.parentElement !== document.body) document.body.appendChild(rootNode);
            if (rootNode.getAttribute('data-bpv-tl-docked') !== 'floating') rootNode.setAttribute('data-bpv-tl-docked', 'floating');
            syncViewportClamp();
        }

        function renderPanel() {
            if (!rootNode) {
                rootNode = el('div');
                rootNode.id = 'bpv-dyn-timeline';
                rootNode.setAttribute('role', 'region');
                rootNode.setAttribute('aria-label', '动态时间线跳转');
            }
            mountRootNode();
            rootNode.replaceChildren();

            if (!expanded) {
                savedInfoNode = null;
                resumeBtnNode = null;
                statusNode = null;
                stopBtn = null;
                const dock = el('div', '', 'bpv-tl-dock');
                const shown = displayedBookmark();
                if (shown) {
                    const resumePill = el('button', '📍 上次位置', 'bpv-tl-toggle bpv-tl-resume-pill');
                    resumePill.type = 'button';
                    resumePill.title = `跳到上次看到：${formatBookmarkSummary(shown)}`;
                    resumePill.onclick = () => jumpToSavedBookmark();
                    dock.appendChild(resumePill);
                }
                const pinPill = el('button', pinFeedbackText || '📌 记位置', 'bpv-tl-toggle bpv-tl-pin-pill');
                pinPill.type = 'button';
                pinPill.title = '记录当前视窗正在看的视频位置，供下次直接跳转';
                pinPill.onclick = () => recordCurrentPosition(true);
                const toggle = el('button', '🕒 跳时间', 'bpv-tl-toggle bpv-tl-open-pill');
                toggle.type = 'button';
                toggle.title = '打开动态时间线跳转面板';
                toggle.onclick = () => { expanded = true; renderPanel(); };
                dock.append(pinPill, toggle);
                rootNode.appendChild(dock);
                return;
            }

            const panel = el('div', '', 'bpv-tl-panel');
            const header = el('div', '', 'bpv-tl-header');
            const closeBtn = el('button', '收起');
            closeBtn.type = 'button';
            closeBtn.onclick = () => { expanded = false; renderPanel(); };
            header.append(el('strong', '动态时间线与浏览位置'), closeBtn);

            const savedBox = el('div', '', 'bpv-tl-saved-box');
            savedInfoNode = el('p', '', 'bpv-tl-saved-info');
            const savedActions = el('div', '', 'bpv-tl-saved-actions');
            resumeBtnNode = el('button', '📍 跳到上次位置', 'bpv-tl-primary');
            resumeBtnNode.type = 'button';
            resumeBtnNode.onclick = () => jumpToSavedBookmark();
            const recordBtn = el('button', '📌 记录当前位置');
            recordBtn.type = 'button';
            recordBtn.onclick = () => recordCurrentPosition(true);
            savedActions.append(resumeBtnNode, recordBtn);
            savedBox.append(savedInfoNode, savedActions);
            refreshBookmarkUi();

            const presets = el('div', '', 'bpv-tl-presets');
            for (const day of [1, 2, 3, 4, 5]) {
                const btn = el('button', `${day}天前`);
                btn.type = 'button';
                btn.onclick = () => {
                    if (daysInput) daysInput.value = String(day);
                    jumpDaysAgo(day);
                };
                presets.appendChild(btn);
            }

            const daysRow = el('div', '', 'bpv-tl-row');
            daysInput = el('input');
            daysInput.type = 'number';
            daysInput.min = '0.5';
            daysInput.step = 'any';
            daysInput.value = '5';
            daysInput.setAttribute('aria-label', '跳转到几天前');
            const goDays = el('button', '跳转', 'bpv-tl-primary');
            goDays.type = 'button';
            goDays.onclick = () => jumpDaysAgo(daysInput.value);
            daysInput.addEventListener('keydown', event => { if (event.key === 'Enter') jumpDaysAgo(daysInput.value); });
            stopBtn = el('button', '停止', 'bpv-tl-danger');
            stopBtn.type = 'button';
            stopBtn.hidden = !runningToken;
            stopBtn.onclick = () => stopJump();
            daysRow.append(daysInput, el('span', '天前'), goDays, stopBtn);

            const dateRow = el('div', '', 'bpv-tl-row');
            dateInput = el('input');
            dateInput.type = 'date';
            dateInput.setAttribute('aria-label', '跳转到指定日期');
            timeInput = el('input');
            timeInput.type = 'time';
            timeInput.step = '60';
            timeInput.setAttribute('aria-label', '跳转到具体时间');
            const defaultDate = new Date(Date.now() - 5 * 86400 * 1000);
            const pad = num => String(num).padStart(2, '0');
            dateInput.value = `${defaultDate.getFullYear()}-${pad(defaultDate.getMonth() + 1)}-${pad(defaultDate.getDate())}`;
            timeInput.value = `${pad(defaultDate.getHours())}:${pad(defaultDate.getMinutes())}`;
            const triggerDateJump = () => jumpDateTime(dateInput.value, timeInput.value);
            dateInput.addEventListener('keydown', event => { if (event.key === 'Enter') triggerDateJump(); });
            timeInput.addEventListener('keydown', event => { if (event.key === 'Enter') triggerDateJump(); });
            const goDate = el('button', '按日期跳', 'bpv-tl-go-date');
            goDate.type = 'button';
            goDate.onclick = triggerDateJump;
            dateRow.append(dateInput, timeInput, goDate);

            statusNode = el('p', '', 'bpv-tl-status');
            statusNode.setAttribute('role', 'status');
            panel.append(header, savedBox, presets, daysRow, dateRow, statusNode);
            rootNode.appendChild(panel);
            updateIdleStatus();
            syncViewportClamp();
        }

        function sync() {
            if (!active()) {
                if (runningToken) stopJump();
                rootNode?.remove();
                rootNode = null;
                statusNode = null;
                savedInfoNode = null;
                resumeBtnNode = null;
                stopBtn = null;
                if (highlightedCard) {
                    highlightedCard.removeAttribute('data-bpv-dyn-hit');
                    highlightedCard = null;
                }
                return;
            }
            installNetworkHook();
            installProgressTracking();
            if (isHydrationPending() || !document.body) return;
            collectCards();
            if (!rootNode || !rootNode.isConnected) renderPanel();
            else mountRootNode();
        }

        return {
            sync,
            installHook: installNetworkHook,
            recordFromElement,
            openPanel() {
                if (!active()) return;
                expanded = true;
                sync();
                renderPanel();
            },
        };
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
        dynamicTimeline.sync();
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
        dynamicTimeline.sync();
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
        menuIds.push(GM_registerMenuCommand(`动态时间线跳转：${settings.dynTimelineEnabled ? '开' : '关'}`, () => updateSetting('dynTimelineEnabled', !settings.dynTimelineEnabled)));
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
        if (settings.enabled && settings.dynTimelineEnabled) dynamicTimeline.installHook();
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
