// ==UserScript==
// @name         B站播放器显示优化
// @namespace    bili-portrait-player.local
// @version      0.2.5
// @description  放大普通视频页和稍后再看的横竖屏画面，调整标题与UP主布局，将弹幕发送栏和点赞投币栏排到画面下方。
// @author       Anon Tokyo (Sakura2222)
// @homepageURL  https://github.com/Sakura2222/bilibili-player-optimizer
// @supportURL   https://github.com/Sakura2222/bilibili-player-optimizer/issues
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/list/watchlater*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @noframes
// @license      MIT
// ==/UserScript==

(() => {
    'use strict';

    const STYLE_ID = 'bili-portrait-player-style';
    const ACTIVE_ATTR = 'data-bpv-active';
    const HEIGHT_VAR = '--bpv-player-height';
    const WIDTH_VAR = '--bpv-player-width';
    const FORMAT_ATTR = 'data-bpv-format';
    const LANDSCAPE_BOTTOM_GAP = 10;
    const PAGE_LAYOUT_ATTR = 'data-bpv-layout';
    const UP_SPACER_ATTR = 'data-bpv-up-spacer';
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
        autoFocus: readSetting('autoFocus', true) !== false,
        heightPercent: normalizePercent(readSetting('heightPercent', 100)),
    };

    let root = null;
    let container = null;
    let media = null;
    let mediaReady = false;
    let hadInlineStyle = false;
    let playerObserver = null;
    let sizeObserver = null;
    let refreshFrame = 0;
    let resizeFrame = 0;
    let focusedRoute = '';
    let userScrolledRoute = '';
    let alignment = null;
    let layoutNodes = [];
    let layoutObserver = null;
    let layoutSizeObserver = null;
    let layoutRoot = null;
    let layoutHadStyle = false;
    let upPanel = null;
    let upSpacer = null;
    const menuIds = [];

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
        [${UP_SPACER_ATTR}] {
            display: block !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            min-height: 0 !important;
            flex-shrink: 0 !important;
            pointer-events: none !important;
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
            grid-template-columns: minmax(0, var(--bpv-landscape-width)) 320px !important;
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
            grid-template-columns: minmax(0, 1fr) var(--bpv-middle-width) minmax(0, 1fr) !important;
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
    `;

    function schedule() {
        if (!refreshFrame) refreshFrame = requestAnimationFrame(refresh);
    }

    // 通知播放器重新测量弹幕、字幕和控制栏。只有尺寸实际改变时才发一次。
    function notifyPlayerResize() {
        if (resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => {
            resizeFrame = 0;
            window.dispatchEvent(new Event('resize'));
        });
    }

    function restore() {
        restorePageLayout();
        restoreUpPanel();
        if (!root) return;
        const changed = root.hasAttribute(ACTIVE_ATTR) || root.style.getPropertyValue(HEIGHT_VAR) !== ''
            || root.hasAttribute(FORMAT_ATTR) || root.style.getPropertyValue(WIDTH_VAR) !== '';
        root.removeAttribute(ACTIVE_ATTR);
        root.removeAttribute(FORMAT_ATTR);
        root.style.removeProperty(HEIGHT_VAR);
        root.style.removeProperty(WIDTH_VAR);
        // 只清理本脚本的属性，不覆盖 B 站随后写入的其他内联样式。
        if (!hadInlineStyle && root.getAttribute('style') === '') root.removeAttribute('style');
        if (changed) notifyPlayerResize();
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
        hadInlineStyle = !!root?.hasAttribute('style');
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

    function restorePageLayout() {
        if (!layoutRoot) return;
        layoutRoot.removeAttribute(PAGE_LAYOUT_ATTR);
        PAGE_VARS.forEach(name => layoutRoot.style.removeProperty(name));
        if (!layoutHadStyle && layoutRoot.getAttribute('style') === '') layoutRoot.removeAttribute('style');
        layoutRoot = null;
        notifyPlayerResize();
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
            restorePageLayout();
            return;
        }
        if (layoutRoot !== page) {
            restorePageLayout();
            layoutRoot = page;
            layoutHadStyle = page.hasAttribute('style');
        }
        let changed = page.getAttribute(PAGE_LAYOUT_ATTR) !== mode;
        if (mode === 'landscape' && (changed || !page.style.getPropertyValue('--bpv-landscape-width'))) {
            page.style.setProperty('--bpv-landscape-width', `${Math.max(0, width - 32 - 24 - 320)}px`);
        }
        if (changed) page.setAttribute(PAGE_LAYOUT_ATTR, mode);
        const middle = Math.min(960, Math.max(640, Math.floor(width * 0.48)));
        const infoWidth = Math.min(360, Math.max(0, (width - 32 - 48 - middle) / 2));
        const documentTop = page.getBoundingClientRect().top + window.scrollY;
        const values = [`${middle}px`, `${infoWidth}px`, `${Math.max(8, inset + 8 - documentTop)}px`];
        PAGE_VARS.slice(0, 3).forEach((name, index) => {
            if (page.style.getPropertyValue(name) !== values[index]) {
                page.style.setProperty(name, values[index]);
                changed = true;
            }
        });
        if (mode === 'landscape') {
            const aspect = Number(media.videoWidth) / Number(media.videoHeight);
            const maxWidth = Math.max(0, width - 32 - 24 - 320);
            const viewportHeight = window.visualViewport?.height || window.innerHeight;
            const wantedWidth = Math.min(maxWidth, landscapeHeightBudget(viewportHeight, inset) * aspect);
            const value = `${Math.max(0, wantedWidth).toFixed(3)}px`;
            if (page.style.getPropertyValue('--bpv-landscape-width') !== value) {
                page.style.setProperty('--bpv-landscape-width', value);
                changed = true;
            }
        }
        if (changed) notifyPlayerResize();
    }

    function restoreUpPanel() {
        upSpacer?.remove();
        upSpacer = null;
        upPanel = null;
    }

    function syncUpPanel() {
        const page = root.closest('#mirror-vdcon');
        const right = page?.querySelector(':scope > .right-container, :scope > .playlist-container--right');
        const panel = right?.querySelector('.up-panel-container');
        const left = root.closest('.left-container, .playlist-container--left');
        if (!panel || !left) {
            restoreUpPanel();
            return;
        }
        if (panel !== upPanel || (upSpacer && upSpacer.nextElementSibling !== panel)) restoreUpPanel();
        upPanel = panel;
        const currentHeight = upSpacer?.getBoundingClientRect().height || 0;
        const playerInset = root.getBoundingClientRect().top - left.getBoundingClientRect().top;
        const panelInset = panel.getBoundingClientRect().top - right.getBoundingClientRect().top - currentHeight;
        const offset = Math.max(0, Math.round(playerInset - panelInset));
        if (!offset) {
            upSpacer?.remove();
            upSpacer = null;
            return;
        }
        if (!upSpacer) {
            upSpacer = document.createElement('div');
            upSpacer.setAttribute(UP_SPACER_ATTR, '');
            upSpacer.setAttribute('aria-hidden', 'true');
            panel.before(upSpacer);
        }
        if (upSpacer.style.height !== `${offset}px`) upSpacer.style.setProperty('height', `${offset}px`, 'important');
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
            // 加载早期外层高度可能是 0，而实际导航条是 absolute/fixed 子元素。
            height = Math.max(height, rect.height, rect.top >= 0 && rect.top < 120 ? rect.bottom : 0);
        }
        // 顶部栏尚未挂载时先预留常见的 64px，加载完成后按真实尺寸重算。
        return height || (!headers.length || visiblePlaceholder ? 64 : 0);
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

    function isSupportedPage() {
        return location.pathname.startsWith('/video/') || isWatchLaterPage();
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
        observeLayout();
        bindRoot(isSupportedPage() ? document.getElementById('playerWrap') : null);
        if (!root) {
            alignment = null;
            return;
        }
        container = root.querySelector('.bpx-player-container');
        bindMedia(root.querySelector(MEDIA_SELECTOR));

        if (!settings.enabled || !isCurrentFormatEnabled() || !isNormalMode()) {
            if (!settings.enabled || mediaReady || !isNormalMode()) alignment = null;
            restore();
            return;
        }

        const viewportHeight = window.visualViewport?.height || window.innerHeight;
        const inset = headerHeight();
        syncPageLayout(inset);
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
            restore();
            return;
        }

        const value = `${height}px`;
        const widthValue = landscape ? `${(videoHeight * aspect).toFixed(3)}px` : '';
        const format = landscape ? 'landscape' : 'portrait';
        const changed = root.getAttribute(ACTIVE_ATTR) !== 'true' || root.style.getPropertyValue(HEIGHT_VAR) !== value
            || root.style.getPropertyValue(WIDTH_VAR) !== widthValue || root.getAttribute(FORMAT_ATTR) !== format;
        if (changed) {
            if (widthValue) root.style.setProperty(WIDTH_VAR, widthValue);
            else root.style.removeProperty(WIDTH_VAR);
            root.setAttribute(FORMAT_ATTR, format);
            root.style.setProperty(HEIGHT_VAR, value);
            root.setAttribute(ACTIVE_ATTR, 'true');
            notifyPlayerResize();
        }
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
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = css;
        (document.head || document.documentElement).appendChild(style);

        // 处理播放器延迟插入以及页面内导航时整个播放器被替换。
        const discoveryObserver = new MutationObserver(records => {
            if (!root?.isConnected || records.some(record =>
                [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1
                    && (node.matches(LAYOUT_SELECTOR) || node.querySelector(LAYOUT_SELECTOR))))) schedule();
        });
        discoveryObserver.observe(document.documentElement, { childList: true, subtree: true });
        window.addEventListener('resize', schedule, { passive: true });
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
