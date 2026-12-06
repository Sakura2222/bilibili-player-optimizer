const ACTIVE = 'data-bpv-active';
const HEIGHT = '--bpv-player-height';
let root = document.getElementById('playerWrap');
let currentVideo = null;
let currentCanvas = null;
let currentStream = null;
let paintTimer = null;
const results = [];
const status = document.getElementById('status');
const resultList = document.getElementById('results');
const entryKind = location.pathname.startsWith('/list/watchlater') ? 'watchlater' : 'video';
if (entryKind === 'watchlater') {
    document.querySelector('.left-container').className = 'playlist-container--left';
    document.querySelector('.right-container').className = 'playlist-container--right';
    document.querySelector('.video-info-container').removeAttribute('id');
}

function playerMarkup() {
    return `<div id="bilibili-player"><div class="bpx-docker bpx-docker-major"><div class="bpx-player-container" data-screen="normal"><div class="bpx-player-primary-area"><div class="bpx-player-video-area"><div class="bpx-player-video-perch"><div class="bpx-player-video-wrap"><video muted autoplay playsinline></video></div></div><div class="bpx-player-render-dm-wrap"></div><div class="bpx-player-control-wrap"><span>▶　00:00 / 本地视频</span><span><button class="wide">宽屏</button> <button class="web">网页全屏</button> <button class="full">全屏</button></span></div></div><div class="bpx-player-sending-area"><span>弹幕</span><input aria-label="弹幕测试输入框" placeholder="在此验证快捷键不会打断输入"><span>发送</span></div></div></div></div></div>`;
}

function installPlayer() {
    root.innerHTML = playerMarkup();
    currentVideo = root.querySelector('video');
    const container = root.querySelector('.bpx-player-container');
    root.querySelector('.wide').onclick = () => container.setAttribute('data-screen', container.getAttribute('data-screen') === 'wide' ? 'normal' : 'wide');
    root.querySelector('.web').onclick = () => container.setAttribute('data-screen', container.getAttribute('data-screen') === 'web' ? 'normal' : 'web');
    root.querySelector('.full').onclick = async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await container.requestFullscreen();
        } catch (error) {
            status.textContent = `当前测试浏览器不支持原生全屏：${error.message}`;
        }
    };
}

function renderMenus() {
    const parent = document.getElementById('menus');
    parent.replaceChildren(...[...fixtureMenus.values()].map(({ label, callback }) => {
        const button = document.createElement('button');
        button.textContent = label;
        button.onclick = callback;
        return button;
    }));
}
window.renderFixtureMenus = renderMenus;
renderMenus();
installPlayer();

function draw(canvas) {
    const c = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#113952');
    g.addColorStop(1, '#26a6b0');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#fbd26b';
    c.lineWidth = 8;
    c.strokeRect(8, 8, w - 16, h - 16);
    c.textAlign = 'center';
    c.fillStyle = '#fff';
    c.font = `600 ${Math.round(w / 10)}px system-ui`;
    c.fillText(w < h ? '竖屏视频' : w > h ? '横屏视频' : '正方形视频', w / 2, h / 2 - 20);
    c.font = `${Math.round(w / 17)}px system-ui`;
    c.fillText(`${w} × ${h}`, w / 2, h / 2 + 28);
    c.fillText('顶部完整显示', w / 2, 46);
    c.fillText('底部完整显示', w / 2, h - 30);
}

async function waitFor(condition, description, timeout = 3500) {
    const start = performance.now();
    while (!condition()) {
        if (performance.now() - start > timeout) throw new Error(`等待超时：${description}`);
        await new Promise(resolve => setTimeout(resolve, 25));
    }
    // 等待通知播放器的下一帧及 ResizeObserver 稳定。
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function stopStream() {
    clearInterval(paintTimer);
    currentStream?.getTracks().forEach(track => track.stop());
    currentStream = null;
}

async function setVideo(width, height, video = currentVideo) {
    stopStream();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    draw(canvas);
    const stream = canvas.captureStream(12);
    currentCanvas = canvas;
    currentStream = stream;
    paintTimer = setInterval(() => draw(canvas), 80);
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    await waitFor(() => video.videoWidth === width && video.videoHeight === height, '真实视频元数据');
    await waitFor(() => root.hasAttribute(ACTIVE) === (width !== height && fixtureSettings.get('bpv.enabled') !== false
        && fixtureSettings.get(width < height ? 'bpv.portraitEnabled' : 'bpv.landscapeEnabled') !== false
        && root.querySelector('.bpx-player-container').getAttribute('data-screen') === 'normal'), '优化状态');
    return video;
}

function measure() {
    const rect = element => {
        const r = element.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom };
    };
    return {
        viewport: { width: innerWidth, height: innerHeight },
        player: rect(root),
        videoArea: rect(root.querySelector('.bpx-player-video-area')),
        video: rect(currentVideo),
        footer: rect(root.querySelector('.bpx-player-sending-area')),
        controls: rect(root.querySelector('.bpx-player-control-wrap')),
        sidebar: rect(document.querySelector('.right-container, .playlist-container--right')),
        info: rect(document.querySelector('.video-info-container')),
        title: rect(document.querySelector('.video-info-container h1')),
        upPanel: document.querySelector('.up-panel-container') ? rect(document.querySelector('.up-panel-container')) : null,
        toolbar: rect(document.querySelector('.video-toolbar-container')),
        layout: document.getElementById('mirror-vdcon').getAttribute('data-bpv-layout'),
        media: { width: currentVideo.videoWidth, height: currentVideo.videoHeight },
        active: root.hasAttribute(ACTIVE),
        objectFit: getComputedStyle(currentVideo).objectFit,
        inlineStyle: root.getAttribute('style'),
    };
}

function assert(condition, message) {
    if (!condition) throw new Error(message);
}
const close = (a, b) => Math.abs(a - b) < 1.5;

function menu(prefix) {
    const entry = [...fixtureMenus.values()].find(item => item.label.startsWith(prefix));
    assert(entry, `找不到菜单：${prefix}`);
    entry.callback();
}

async function activateAlignment(name) {
    if (fixtureSettings.get('bpv.autoFocus') !== false) menu('首次自动对齐：');
    await setVideo(640, 360);
    history.pushState(null, '', `/video/fixture-${name}`);
    window.scrollTo({ top: 0, behavior: 'instant' });
    menu('首次自动对齐：');
    await setVideo(360, 640);
}

function fixedHeader(host, height = 64) {
    host.style.height = '64px';
    const wrapper = document.createElement('div');
    wrapper.className = 'bili-header';
    Object.assign(wrapper.style, { height: '0px', position: 'static', padding: '0px', border: '0px' });
    const bar = document.createElement('div');
    bar.className = 'bili-header__bar mini-header';
    bar.textContent = '延迟加载的顶部导航栏';
    Object.assign(bar.style, {
        position: 'fixed', top: '0px', left: '0px', width: '100%', height: `${height}px`,
        background: '#fff', borderBottom: '1px solid #eee', zIndex: '25', padding: '16px 32px',
    });
    wrapper.appendChild(bar);
    host.appendChild(wrapper);
    return bar;
}

async function withTemporaryHeader(action) {
    const original = document.querySelector('.bili-header');
    const host = document.createElement('div');
    const previousAnchor = document.body.style.overflowAnchor;
    original.replaceWith(host);
    document.body.style.overflowAnchor = 'none';
    try {
        await action(host);
    } finally {
        if (fixtureSettings.get('bpv.autoFocus') !== false) menu('首次自动对齐：');
        host.replaceWith(original);
        if (previousAnchor) document.body.style.overflowAnchor = previousAnchor;
        else document.body.style.removeProperty('overflow-anchor');
        window.scrollTo({ top: 0, behavior: 'instant' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
}

async function test(name, action) {
    const item = document.createElement('li');
    resultList.appendChild(item);
    try {
        await action();
        results.push({ name, passed: true });
        item.textContent = `通过 · ${name}`;
        item.className = 'pass';
    } catch (error) {
        results.push({ name, passed: false, error: error.message });
        item.textContent = `失败 · ${name}：${error.message}`;
        item.className = 'fail';
    }
    status.textContent = `已完成 ${results.length} 项；失败 ${results.filter(r => !r.passed).length} 项`;
}

async function runSuite() {
    results.length = 0;
    resultList.replaceChildren();
    delete document.body.dataset.tests;
    status.textContent = '正在运行';
    if (fixtureSettings.get('bpv.enabled') === false) menu('播放器优化：');
    if (fixtureSettings.get('bpv.portraitEnabled') === false) menu('竖屏放大：');
    if (fixtureSettings.get('bpv.landscapeEnabled') === false) menu('横屏放大：');
    if (fixtureSettings.get('bpv.autoFocus') !== false) menu('首次自动对齐：');
    root.querySelector('.bpx-player-container').setAttribute('data-screen', 'normal');
    window.scrollTo(0, 0);
    let base;

    await test('关闭优化时记录网站原尺寸，恢复开关后开始放大', async () => {
        menu('播放器优化：');
        await setVideo(640, 360);
        base = measure();
        assert(!base.active && !base.layout && !root.style.getPropertyValue(HEIGHT), '关闭优化后残留设置');
        assert(base.inlineStyle === null, '关闭优化时新增了内联样式');
        menu('播放器优化：');
        await waitFor(() => root.hasAttribute(ACTIVE), '重新启用');
    });
    await test('竖屏画面放大，大窗口使用居中三栏，较窄窗口保留原宽度', async () => {
        await setVideo(360, 640);
        const m = measure();
        assert(m.active && m.videoArea.height > base.videoArea.height + 20, '竖屏播放区域没有增高');
        if (document.documentElement.clientWidth >= 1440) {
            assert(m.layout === 'portrait' && close(m.player.x + m.player.width / 2, document.documentElement.clientWidth / 2), '竖屏播放器未居中');
            assert(m.info.x >= 16 && m.info.x + m.info.width <= m.player.x - 20 && m.sidebar.x >= m.player.x + m.player.width + 20, '三栏之间发生重叠');
            assert(close(m.info.y, m.player.y), '标题没有放到左侧顶部');
        } else {
            assert(!m.layout && close(m.player.width, base.player.width), '窄窗口强行应用了三栏');
        }
        assert(m.objectFit === 'contain' && close(m.video.height, m.videoArea.height), '视频未完整填充竖屏播放区域');
        assert(close(m.footer.height, base.footer.height) && m.controls.bottom <= m.videoArea.bottom + 1, '原生控制栏或弹幕区位置错误');
    });
    await test('默认画面占满导航栏以下空间，弹幕发送栏排在视窗下方', async () => {
        menu('对齐播放器');
        const m = measure();
        assert(close(m.videoArea.bottom, innerHeight), '画面没有填满剩余窗口高度');
        assert(m.footer.y >= innerHeight - 1 && close(m.footer.y, m.videoArea.bottom), '弹幕发送栏仍挤占画面或发生重叠');
        assert(m.controls.y >= 64 && m.controls.bottom <= innerHeight + 1, '播放控制超出视窗');
        assert(document.getElementById('arc_toolbar_report').getBoundingClientRect().top >= m.footer.bottom - 1, '弹幕栏覆盖了视频下方内容');
        const previousPictureHeight = innerHeight - 64 - 16 - base.footer.height;
        assert(m.videoArea.height >= previousPictureHeight + base.footer.height, '画面没有获得弹幕栏腾出的空间');
    });
    await test('UP 主信息随播放器下移，姓名与关注按钮保持可见，后续列表不重叠', async () => {
        menu('对齐播放器');
        const panel = document.querySelector('.up-panel-container');
        const m = measure();
        assert(close(m.upPanel.y, m.player.y) && m.upPanel.y >= 64, 'UP 主信息没有对齐到播放器顶部');
        const button = panel.querySelector('button').getBoundingClientRect();
        assert(button.top >= 64 && button.bottom <= innerHeight, '关注按钮被顶部导航遮挡');
        assert(panel.nextElementSibling.getBoundingClientRect().top >= m.upPanel.bottom - 1, 'UP 主信息与后续列表重叠');
        const before = m.upPanel.y;
        for (let i = 0; i < 3; i += 1) {
            window.dispatchEvent(new Event('resize'));
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
        assert(close(measure().upPanel.y, before), '重复测量使右侧偏移持续累加');
    });
    await test('右侧 UP 主信息延迟替换后恢复对齐，不残留多个占位', async () => {
        const original = document.querySelector('.up-panel-container');
        const replacement = original.cloneNode(true);
        original.remove();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const side = document.querySelector('.right-container, .playlist-container--right');
        side.prepend(replacement);
        await waitFor(() => close(measure().upPanel.y, measure().player.y), '替换 UP 主信息');
        assert(document.querySelectorAll('[data-bpv-up-spacer]').length <= 1, 'UP 主占位重复');
    });
    await test('播放器内部保留旧固定宽度时，画面和控制区域仍与新列宽一致', async () => {
        const layers = [...root.querySelectorAll('#bilibili-player, .bpx-docker-major, .bpx-player-container, .bpx-player-primary-area, .bpx-player-video-area')];
        layers.forEach(node => { node.style.width = '1354px'; });
        try {
            window.dispatchEvent(new Event('resize'));
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const m = measure();
            assert(close(m.videoArea.width, m.player.width) && close(m.controls.width, m.player.width), '内部播放器越过列宽遮挡右栏');
        } finally {
            layers.forEach(node => node.style.removeProperty('width'));
        }
    });
    await test('滚动后仍可使用弹幕输入栏，输入期间不自动拉回画面', async () => {
        const input = root.querySelector('input');
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true }));
        input.scrollIntoView({ block: 'center', behavior: 'instant' });
        input.focus({ preventScroll: true });
        const before = scrollY;
        window.dispatchEvent(new Event('resize'));
        await new Promise(resolve => setTimeout(resolve, 180));
        const r = input.getBoundingClientRect();
        assert(document.activeElement === input && r.top >= 64 && r.bottom <= innerHeight, '弹幕输入栏无法正常使用');
        assert(close(scrollY, before), '输入时被强制滚回画面');
        input.blur();
        window.scrollTo({ top: 0, behavior: 'instant' });
    });
    await test('开关关闭后恢复原高度，重新开启后恢复优化', async () => {
        menu('播放器优化：');
        await waitFor(() => !root.hasAttribute(ACTIVE), '关闭优化');
        assert(close(measure().player.height, base.player.height), '关闭后没有恢复原高度');
        assert(!document.getElementById('mirror-vdcon').hasAttribute('data-bpv-layout')
            && !document.querySelector('[data-bpv-up-spacer]'), '关闭后残留三栏或右侧位移');
        assert(getComputedStyle(document.querySelector('.video-info-container')).position !== 'absolute', '关闭后标题没有回到原位置');
        menu('播放器优化：');
        await waitFor(() => root.hasAttribute(ACTIVE), '重新启用');
    });
    await test('高度菜单按比例调整画面，弹幕栏保持原高，六档切换后回到默认', async () => {
        const original = measure();
        for (const percent of [90, 80, 70, 60, 50, 100]) {
            menu('画面高度：');
            await waitFor(() => close(measure().videoArea.height, Math.floor(original.videoArea.height * percent / 100)), `高度 ${percent}%`);
            assert(fixtureSettings.get('bpv.heightPercent') === percent && close(measure().player.width, original.player.width), '高度设置未保存或影响了宽度');
            assert(close(measure().footer.height, original.footer.height), '画面缩放改变了弹幕栏高度');
        }
    });
    await test('同一个视频元素切换横屏后按比例适配，页面边距对称且底部留出空间', async () => {
        const oldVideo = currentVideo;
        await setVideo(640, 360);
        const m = measure();
        assert(currentVideo === oldVideo && m.active, '横屏没有继续优化');
        if (document.documentElement.clientWidth >= 1100) {
            assert(m.layout === 'landscape' && m.player.x >= 15, '横屏布局或页边距不正确');
            assert(close(m.player.x, document.documentElement.clientWidth - m.sidebar.x - m.sidebar.width), '横屏左右页面留白不对称');
            assert(m.player.width > base.player.width, '横屏宽度没有增加');
            assert(m.info.y < m.player.y, '横屏标题位置不正确');
        }
        menu('对齐播放器');
        await waitFor(() => measure().videoArea.bottom <= innerHeight - 9, '横屏底部留白');
        assert(measure().toolbar.y >= measure().footer.bottom - 1 && measure().controls.bottom <= innerHeight - 9, '点赞栏或播放控制的位置不正确');
        const aligned = measure();
        assert(aligned.title.y >= 68 && aligned.info.bottom <= aligned.player.y, '横屏标题或发布时间被滚出视窗');
        assert(aligned.videoArea.height < innerHeight - 64 - 8, '横屏没有为标题腾出高度');
        assert(close(aligned.videoArea.width, aligned.videoArea.height * aligned.media.width / aligned.media.height), '横屏容器与视频比例不匹配');
    });
    await test('4:3 横屏用增大的页面边距替代两侧黑边，并上移 10px 留出底部间隙', async () => {
        await setVideo(480, 360);
        menu('对齐播放器');
        await waitFor(() => close(measure().videoArea.bottom, innerHeight - 10), '横屏 10px 底部间隙');
        const m = measure();
        assert(close(m.videoArea.width, m.videoArea.height * 4 / 3), '4:3 横屏仍有容器黑边');
        assert(m.player.x > 16 && close(m.player.x, document.documentElement.clientWidth - m.sidebar.x - m.sidebar.width), '剩余宽度没有转成对称页面边距');
        assert(close(m.info.y, 62) && m.title.y >= 68, '横屏没有安全地多上滚 10px');
        assert(m.objectFit === 'contain', '视频被裁剪或拉伸');
    });
    await test('超宽横屏按宽度限制缩小高度，画面、控制栏、标题均完整可见', async () => {
        await setVideo(840, 360);
        menu('对齐播放器');
        const m = measure();
        assert(close(m.videoArea.width, m.videoArea.height * 7 / 3), '超宽视频上下留出多余黑边');
        assert(m.videoArea.bottom <= innerHeight - 9 && m.title.y >= 68, '超宽画面或标题超出可视范围');
        assert(m.controls.width <= m.player.width + 1 && m.toolbar.y >= m.footer.bottom - 1, '控制栏或点赞栏与画面重叠');
    });
    await test('横屏高度菜单同时等比改变宽高，连续刷新不产生尺寸漂移', async () => {
        await setVideo(480, 360);
        const original = measure();
        menu('画面高度：');
        await waitFor(() => measure().videoArea.height < original.videoArea.height - 10, '横屏高度 90%');
        const reduced = measure();
        assert(close(reduced.videoArea.width, reduced.videoArea.height * 4 / 3), '降低高度后又出现黑边');
        for (let i = 0; i < 5; i += 1) {
            window.dispatchEvent(new Event('resize'));
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
        assert(close(measure().videoArea.width, reduced.videoArea.width), '尺寸不断缩小或放大');
        for (let i = 0; i < 5; i += 1) menu('画面高度：');
        await waitFor(() => close(measure().videoArea.height, original.videoArea.height), '恢复横屏高度 100%');
    });
    await test('横屏标题信息延迟出现或增高时，完整标题与播放控制同时保留在视窗', async () => {
        const info = document.querySelector('.video-info-container');
        const originalStyle = info.getAttribute('style');
        const originalAnchor = document.body.style.overflowAnchor;
        document.body.style.overflowAnchor = 'none';
        try {
            info.style.display = 'none';
            await setVideo(480, 360);
            await waitFor(() => close(measure().videoArea.height, innerHeight - 64 - 8 - 10), '标题尚未显示');
            menu('对齐播放器');
            info.style.display = 'block';
            info.style.height = '152px';
            await waitFor(() => close(measure().info.y, 62) && close(measure().videoArea.bottom, innerHeight - 10), '标题延迟出现后重新分配高度');
            const m = measure();
            assert(m.info.bottom <= m.player.y && m.controls.bottom <= innerHeight + 1, '标题或播放控制不能同时看见');
            assert(close(m.footer.y, m.videoArea.bottom), '发送弹幕栏覆盖画面');
        } finally {
            if (originalStyle === null) info.removeAttribute('style');
            else info.setAttribute('style', originalStyle);
            if (originalAnchor) document.body.style.overflowAnchor = originalAnchor;
            else document.body.style.removeProperty('overflow-anchor');
        }
        await waitFor(() => close(measure().info.y, 62) && close(measure().videoArea.bottom, innerHeight - 10), '标题恢复原高度');
    });
    await test('正方形视频不触发竖屏优化', async () => {
        await setVideo(480, 480);
        assert(!root.hasAttribute(ACTIVE) && close(measure().player.height, base.player.height), '误判正方形视频');
        assert(!measure().layout && !document.querySelector('[data-bpv-up-spacer]'), '正方形视频残留布局');
    });
    await test('同一媒体流改变真实视频宽高，resize 事件切换为横屏布局', async () => {
        await setVideo(360, 640);
        currentCanvas.width = 640;
        currentCanvas.height = 360;
        draw(currentCanvas);
        await waitFor(() => currentVideo.videoWidth === 640 && root.hasAttribute(ACTIVE)
            && (document.documentElement.clientWidth < 1100 || measure().layout === 'landscape'), '视频内在尺寸变化');
    });
    await test('宽屏与网页全屏交由原生布局，退出后重新优化', async () => {
        await setVideo(360, 640);
        const container = root.querySelector('.bpx-player-container');
        for (const mode of ['wide', 'web', 'full', 'mini']) {
            container.setAttribute('data-screen', mode);
            await waitFor(() => !root.hasAttribute(ACTIVE), `进入 ${mode}`);
            assert(!root.style.getPropertyValue(HEIGHT), `${mode} 残留高度设置`);
            assert(!measure().layout && !document.querySelector('[data-bpv-up-spacer]'), `${mode} 残留侧栏布局`);
            container.setAttribute('data-screen', 'normal');
            await waitFor(() => root.hasAttribute(ACTIVE), `退出 ${mode}`);
        }
    });
    await test('进入固定定位的迷你窗口时恢复原生布局', async () => {
        const container = root.querySelector('.bpx-player-container');
        container.style.position = 'fixed';
        window.dispatchEvent(new Event('resize'));
        await waitFor(() => !root.hasAttribute(ACTIVE), '固定定位迷你播放器');
        container.style.removeProperty('position');
        window.dispatchEvent(new Event('resize'));
        await waitFor(() => root.hasAttribute(ACTIVE), '退出迷你播放器');
    });
    await test('加载新源期间的 emptied 事件清理过期的竖屏设置', async () => {
        currentVideo.srcObject = null;
        currentVideo.load();
        await waitFor(() => !root.hasAttribute(ACTIVE), '源清空');
        assert(!root.style.getPropertyValue(HEIGHT), '清空后保留了旧视频设置');
        await setVideo(360, 640);
    });
    await test('页面替换视频元素后继续识别竖屏和横屏', async () => {
        const old = currentVideo;
        const next = document.createElement('video');
        next.muted = true;
        old.replaceWith(next);
        currentVideo = next;
        await waitFor(() => !root.hasAttribute(ACTIVE), '新视频尚无元数据');
        await setVideo(360, 640);
        await setVideo(640, 360);
    });
    await test('整个播放器被替换后清理旧节点并绑定新播放器', async () => {
        await setVideo(360, 640);
        const oldRoot = root;
        const replacement = document.createElement('div');
        replacement.id = 'playerWrap';
        replacement.className = 'player-wrap';
        oldRoot.replaceWith(replacement);
        root = replacement;
        installPlayer();
        await waitFor(() => !oldRoot.hasAttribute(ACTIVE) && !oldRoot.style.getPropertyValue(HEIGHT), '旧播放器清理');
        await setVideo(360, 640);
    });
    await test('恢复布局时保留网站随后写入的其他样式', async () => {
        root.style.setProperty('--site-setting', 'keep');
        root.style.backgroundColor = 'rgb(10, 20, 30)';
        await setVideo(480, 480);
        assert(root.style.getPropertyValue('--site-setting') === 'keep' && root.style.backgroundColor === 'rgb(10, 20, 30)', '覆盖了其他内联样式');
        root.style.removeProperty('--site-setting');
        root.style.removeProperty('background-color');
        if (root.getAttribute('style') === '') root.removeAttribute('style');
    });
    await test('输入框内 Alt+V 不切换设置，播放器内快捷键正常切换', async () => {
        await setVideo(360, 640);
        const input = root.querySelector('input');
        input.focus();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', altKey: true, bubbles: true, cancelable: true }));
        assert(fixtureSettings.get('bpv.enabled') !== false && root.hasAttribute(ACTIVE), '输入快捷键改变了优化状态');
        input.blur();
        currentVideo.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', altKey: true, bubbles: true, cancelable: true }));
        await waitFor(() => !root.hasAttribute(ACTIVE), '快捷键关闭');
        currentVideo.dispatchEvent(new KeyboardEvent('keydown', { key: 'V', altKey: true, bubbles: true, cancelable: true }));
        await waitFor(() => root.hasAttribute(ACTIVE), '快捷键开启');
    });
    await test('初次自动对齐后完整画面位于视窗内，后续保留评论滚动位置', async () => {
        menu('首次自动对齐：');
        history.pushState(null, '', '/video/fixture-second');
        window.scrollTo(0, 0);
        await setVideo(640, 360);
        await setVideo(360, 640);
        // 横竖屏切换还会触发布局/滚动锚定，等待最终对齐后再断言可视范围。
        await waitFor(() => close(measure().player.y, 72) && measure().videoArea.bottom <= innerHeight + 1, '横屏切回竖屏后的自动对齐');
        const m = measure();
        assert(close(m.player.y, 72) && m.videoArea.bottom <= innerHeight + 1,
            `对齐后画面超出视窗（顶部 ${m.player.y}，底部 ${m.videoArea.bottom}，窗口 ${innerHeight}）`);
        window.scrollTo(0, 550);
        const before = scrollY;
        window.dispatchEvent(new Event('resize'));
        await new Promise(resolve => setTimeout(resolve, 1700));
        assert(close(scrollY, before), '后续检测改变了用户阅读位置');
        menu('首次自动对齐：');
    });
    await test('导航栏晚于视频加载时重新对齐，并预留顶部空间', async () => {
        await withTemporaryHeader(async host => {
            await activateAlignment('late-header');
            assert(close(measure().player.y, 72), '导航尚未挂载时没有预留空间');
            await new Promise(resolve => setTimeout(resolve, 1800));
            fixedHeader(host);
            await waitFor(() => close(measure().player.y, 72), '延迟挂载后重新对齐');
            assert(measure().videoArea.bottom <= innerHeight + 1, '导航加载后画面超出视窗');
        });
    });
    await test('导航外层高度为零时，按实际 fixed 子元素避让', async () => {
        await withTemporaryHeader(async host => {
            const bar = fixedHeader(host);
            await activateAlignment('zero-header-wrapper');
            assert(host.firstElementChild.getBoundingClientRect().height === 0, '未复现零高度外层');
            assert(close(measure().player.y, bar.getBoundingClientRect().bottom + 8), '播放器被固定导航子元素遮挡');
            assert(measure().videoArea.bottom <= innerHeight + 1, '画面没有按实际导航高度缩放');
        });
    });
    await test('顶部栏后续变高时同步调整播放器高度和滚动位置', async () => {
        await withTemporaryHeader(async host => {
            const bar = fixedHeader(host);
            await activateAlignment('growing-header');
            const initial = measure().player.height;
            bar.style.height = '96px';
            await waitFor(() => close(measure().player.y, 104) && close(measure().player.height, initial - 32), '导航高度变化');
            assert(measure().videoArea.bottom <= innerHeight + 1, '导航增高后画面底部超出视窗');
        });
    });
    await test('视频上方的信息栏延迟增高时保持播放器对齐', async () => {
        const info = document.querySelector('.video-info-container');
        const previousHeight = info.style.height;
        const previousAnchor = document.body.style.overflowAnchor;
        document.body.style.overflowAnchor = 'none';
        try {
            await activateAlignment('late-video-info');
            info.style.height = '152px';
            await waitFor(() => close(measure().player.y, 72), '上方信息栏布局变化');
        } finally {
            if (fixtureSettings.get('bpv.autoFocus') !== false) menu('首次自动对齐：');
            if (previousHeight) info.style.height = previousHeight;
            else info.style.removeProperty('height');
            if (previousAnchor) document.body.style.overflowAnchor = previousAnchor;
            else document.body.style.removeProperty('overflow-anchor');
            window.scrollTo({ top: 0, behavior: 'instant' });
        }
    });
    await test('用户主动滚动后，顶部栏变化只调整高度并保留阅读位置', async () => {
        await withTemporaryHeader(async host => {
            const bar = fixedHeader(host);
            await activateAlignment('manual-scroll-header');
            window.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, bubbles: true }));
            window.scrollTo({ top: 550, behavior: 'instant' });
            const before = scrollY;
            bar.style.height = '96px';
            await waitFor(() => close(measure().videoArea.height, innerHeight - 96 - 8), '滚动后的顶部栏尺寸变化');
            assert(close(scrollY, before), '顶部栏变化把用户拉回了播放器');
        });
    });
    await test('横屏播放期间顶部栏延迟出现会调整高度，并保留主动滚动位置', async () => {
        await withTemporaryHeader(async host => {
            await setVideo(640, 360);
            window.scrollTo({ top: 50, behavior: 'instant' });
            const before = scrollY;
            fixedHeader(host, 96);
            await waitFor(() => {
                const m = measure();
                return m.videoArea.height <= innerHeight - 96 - 8 - (m.player.y - m.info.y) + 1
                    && close(m.videoArea.width, m.videoArea.height * m.media.width / m.media.height);
            }, '横屏顶部栏变化');
            assert(root.hasAttribute(ACTIVE) && close(scrollY, before), '横屏优化失效或被强制滚动');
        });
        await setVideo(360, 640);
    });
    const leftColumn = root.parentElement;
    const info = leftColumn.querySelector('.video-info-container');
    const originalInfoId = info.getAttribute('id');
    const originalLeftClass = leftColumn.className;
    const originalAnchor = document.body.style.overflowAnchor;
    leftColumn.classList.add('playlist-container--left');
    info.removeAttribute('id');
    document.body.style.overflowAnchor = 'none';
    try {
        await test('稍后再看播放页识别竖屏，右侧作者与列表仍可用', async () => {
            if (fixtureSettings.get('bpv.autoFocus') !== false) menu('首次自动对齐：');
            menu('播放器优化：');
            await setVideo(640, 360);
            const native = measure();
            menu('播放器优化：');
            history.pushState(null, '', '/list/watchlater/?bvid=fixture-first&oid=1&watchlater_cfg=%7B%7D');
            window.scrollTo({ top: 0, behavior: 'instant' });
            menu('首次自动对齐：');
            await setVideo(360, 640);
            await waitFor(() => close(measure().player.y, 72), '稍后再看首次对齐');
            const m = measure();
            assert(m.videoArea.height > native.videoArea.height && m.sidebar.x > m.player.x + m.player.width, '竖屏未增高或列表位置错误');
            assert(close(m.upPanel.y, m.player.y), '稍后再看中作者没有与视频对齐');
            assert(m.videoArea.bottom <= innerHeight + 1 && close(m.footer.height, native.footer.height), '画面超出视窗或弹幕区高度改变');
            assert(m.footer.y >= innerHeight - 1, '稍后再看中弹幕栏仍占据视窗空间');
        });
        await test('稍后再看无 ID 的标题栏延迟增高后继续对齐', async () => {
            const oldHeight = info.style.height;
            try {
                assert(!info.id, '标题栏仍带有普通视频页 ID');
                info.style.height = '152px';
                await waitFor(() => close(measure().player.y, 72), '稍后再看标题栏增高');
            } finally {
                if (oldHeight) info.style.height = oldHeight;
                else info.style.removeProperty('height');
            }
            await waitFor(() => close(measure().player.y, 72), '标题栏恢复');
        });
        await test('稍后再看复用播放器且 bvid 延迟更新时识别下一条视频', async () => {
            const sameVideo = currentVideo;
            await setVideo(360, 640);
            window.scrollTo({ top: 0, behavior: 'instant' });
            await new Promise(resolve => setTimeout(resolve, 80));
            history.pushState(null, '', '/list/watchlater/?bvid=fixture-second&oid=2');
            await waitFor(() => close(measure().player.y, 72), 'URL 延迟更新后的新视频');
            assert(currentVideo === sameVideo, '没有覆盖复用播放器的情况');
        });
        await test('同一条稍后再看视频仅更新分享或排序参数时不重复滚动', async () => {
            window.dispatchEvent(new WheelEvent('wheel', { deltaY: -50, bubbles: true }));
            window.scrollTo({ top: 40, behavior: 'instant' });
            const before = scrollY;
            history.replaceState(null, '', '/list/watchlater/?bvid=fixture-second&oid=222&spm_id_from=test&vd_source=test&watchlater_cfg=%7B%22asc%22%3Atrue%7D');
            window.dispatchEvent(new Event('resize'));
            await new Promise(resolve => setTimeout(resolve, 1700));
            assert(close(scrollY, before), '仅修改辅助参数就再次自动对齐');
        });
        await test('稍后再看切换横屏和竖屏时应用对应布局，关闭后恢复原高度', async () => {
            history.pushState(null, '', '/list/watchlater/?bvid=fixture-landscape&oid=3');
            await setVideo(640, 360);
            assert(root.hasAttribute(ACTIVE), '稍后再看中的横屏没有放大');
            const enlargedHeight = root.getBoundingClientRect().height;
            menu('播放器优化：');
            await waitFor(() => !root.hasAttribute(ACTIVE), '关闭横屏优化');
            const nativeHeight = root.getBoundingClientRect().height;
            assert(nativeHeight < enlargedHeight && !measure().layout, '关闭后没有恢复原尺寸和布局');
            menu('播放器优化：');
            history.pushState(null, '', '/list/watchlater/?bvid=fixture-third&oid=4');
            await setVideo(360, 640);
            assert(root.getBoundingClientRect().height > nativeHeight, '切回竖屏后没有放大');
        });
        await test('稍后再看切换分 P 时重新对齐同一个视频元素', async () => {
            window.scrollTo({ top: 0, behavior: 'instant' });
            history.pushState(null, '', '/list/watchlater/?bvid=fixture-third&oid=4&p=2');
            await setVideo(360, 640);
            await waitFor(() => close(measure().player.y, 72), '稍后再看分 P 切换');
        });
        await test('稍后再看播放地址无尾斜杠或仅含 oid 时仍然生效', async () => {
            window.scrollTo({ top: 0, behavior: 'instant' });
            history.pushState(null, '', '/list/watchlater?oid=5');
            await setVideo(360, 640);
            await waitFor(() => close(measure().player.y, 72), '无尾斜杠播放地址');
            window.scrollTo({ top: 0, behavior: 'instant' });
            history.pushState(null, '', '/list/watchlater?oid=6');
            window.dispatchEvent(new Event('resize'));
            await waitFor(() => close(measure().player.y, 72), '仅含 oid 的视频切换');
        });
        await test('离开稍后再看播放页后清理优化，列表管理页不触发', async () => {
            history.pushState(null, '', '/watchlater/');
            await waitFor(() => !root.hasAttribute(ACTIVE), '列表管理页退出优化');
            assert(!root.style.getPropertyValue(HEIGHT), '列表管理页残留高度');
        });
    } finally {
        if (fixtureSettings.get('bpv.autoFocus') !== false) menu('首次自动对齐：');
        leftColumn.className = originalLeftClass;
        if (originalInfoId === null) info.removeAttribute('id');
        else info.setAttribute('id', originalInfoId);
        if (originalAnchor) document.body.style.overflowAnchor = originalAnchor;
        else document.body.style.removeProperty('overflow-anchor');
        history.pushState(null, '', '/video/fixture');
        await setVideo(360, 640);
    }

    await test('离开视频路由后撤销优化，返回视频路由后继续工作', async () => {
        history.pushState(null, '', '/fixture-other-page');
        await waitFor(() => !root.hasAttribute(ACTIVE), '离开视频路由');
        history.pushState(null, '', '/video/fixture');
        await waitFor(() => root.hasAttribute(ACTIVE), '返回视频路由');
    });
    const assertNativeLayout = () => {
        assert(!root.hasAttribute(ACTIVE) && !root.hasAttribute('data-bpv-format'), '关闭后仍有优化标记');
        assert(!root.style.getPropertyValue(HEIGHT) && !root.style.getPropertyValue('--bpv-player-width'), '关闭后残留宽高');
        assert(!measure().layout && !document.querySelector('[data-bpv-up-spacer]'), '关闭后残留三栏或作者位移');
        assert(close(measure().player.height, base.player.height) && close(measure().player.width, base.player.width), '没有恢复网站原尺寸');
    };
    const resetSwitches = () => {
        if (fixtureSettings.get('bpv.enabled') === false) menu('播放器优化：');
        if (fixtureSettings.get('bpv.portraitEnabled') === false) menu('竖屏放大：');
        if (fixtureSettings.get('bpv.landscapeEnabled') === false) menu('横屏放大：');
    };
    history.pushState(null, '', entryKind === 'watchlater' ? '/list/watchlater/?bvid=fixture-switches' : '/video/fixture-switches');

    await test('关闭竖屏放大立即恢复原布局，横屏放大继续工作', async () => {
        try {
            await setVideo(360, 640);
            menu('竖屏放大：');
            await waitFor(() => !root.hasAttribute(ACTIVE), '关闭竖屏放大');
            assertNativeLayout();
            await setVideo(640, 360);
            assert(root.hasAttribute(ACTIVE) && root.getAttribute('data-bpv-format') === 'landscape', '关闭竖屏影响了横屏');
            await setVideo(360, 640);
            assertNativeLayout();
            menu('竖屏放大：');
            await waitFor(() => root.hasAttribute(ACTIVE), '重新开启竖屏放大');
        } finally { resetSwitches(); }
    });
    await test('关闭横屏放大立即恢复原布局，竖屏放大继续工作', async () => {
        try {
            await setVideo(640, 360);
            menu('横屏放大：');
            await waitFor(() => !root.hasAttribute(ACTIVE), '关闭横屏放大');
            assertNativeLayout();
            await setVideo(360, 640);
            assert(root.hasAttribute(ACTIVE) && root.getAttribute('data-bpv-format') === 'portrait', '关闭横屏影响了竖屏');
            await setVideo(640, 360);
            assertNativeLayout();
            menu('横屏放大：');
            await waitFor(() => root.hasAttribute(ACTIVE), '重新开启横屏放大');
        } finally { resetSwitches(); }
    });
    await test('调整另一方向开关不会改变当前视频的尺寸、播放节点和阅读位置', async () => {
        try {
            for (const [width, height, otherMenu] of [[360, 640, '横屏放大：'], [640, 360, '竖屏放大：']]) {
                await setVideo(width, height);
                window.scrollTo({ top: 40, behavior: 'instant' });
                const before = measure();
                const oldVideo = currentVideo;
                const scrollBefore = scrollY;
                for (let i = 0; i < 2; i += 1) {
                    menu(otherMenu);
                    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                    const after = measure();
                    assert(after.active && close(after.player.height, before.player.height) && close(after.player.width, before.player.width), '改变了另一方向视频的布局');
                    assert(currentVideo === oldVideo && close(scrollY, scrollBefore), '切换另一方向时打断了播放或阅读');
                }
            }
        } finally { resetSwitches(); }
    });
    await test('横竖屏开关都关闭后，两类视频均保持原布局，手动对齐不再滚动', async () => {
        try {
            menu('竖屏放大：');
            menu('横屏放大：');
            for (const [width, height] of [[360, 640], [640, 360]]) {
                await setVideo(width, height);
                assertNativeLayout();
                window.scrollTo({ top: 45, behavior: 'instant' });
                const before = scrollY;
                menu('对齐播放器');
                assert(close(scrollY, before), '已关闭的方向仍被对齐');
            }
        } finally { resetSwitches(); }
    });
    await test('总开关及 Alt+V 保留独立选择，不会重新开启已关闭的方向', async () => {
        try {
            menu('竖屏放大：');
            await setVideo(640, 360);
            menu('播放器优化：');
            await waitFor(() => !root.hasAttribute(ACTIVE), '总开关关闭');
            menu('横屏放大：');
            menu('横屏放大：');
            assertNativeLayout();
            assert(fixtureSettings.get('bpv.enabled') === false, '方向开关擅自打开了总开关');
            currentVideo.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', altKey: true, bubbles: true, cancelable: true }));
            await waitFor(() => root.hasAttribute(ACTIVE), '快捷键恢复总开关');
            await setVideo(360, 640);
            assertNativeLayout();
            currentVideo.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', altKey: true, bubbles: true, cancelable: true }));
            currentVideo.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', altKey: true, bubbles: true, cancelable: true }));
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            assertNativeLayout();
            assert(fixtureSettings.get('bpv.portraitEnabled') === false, '总开关覆盖了竖屏关闭设置');
        } finally { resetSwitches(); }
    });
    await test('播放器重建后仍按保存的横竖屏开关决定是否放大', async () => {
        try {
            menu('竖屏放大：');
            const replacement = document.createElement('video');
            replacement.muted = true;
            currentVideo.replaceWith(replacement);
            currentVideo = replacement;
            await setVideo(360, 640);
            assertNativeLayout();
            await setVideo(640, 360);
            assert(root.hasAttribute(ACTIVE), '播放器重建后丢失了横屏开启设置');
        } finally { resetSwitches(); }
        await setVideo(360, 640);
    });

    await test('重复执行脚本不会重复添加样式或菜单', async () => {
        await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = '/bilibili-portrait-player.user.js';
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
        assert(document.querySelectorAll('#bili-portrait-player-style').length === 1 && fixtureMenus.size === 10, '出现重复样式或菜单');
    });

    window.scrollTo(0, 0);
    const report = { date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date()), version: '0.5.0', entry: entryKind, results, dimensions: measure(), failures: results.filter(r => !r.passed).length };
    window.fixtureReport = report;
    document.body.dataset.tests = report.failures ? 'failed' : 'passed';
    status.textContent = `${results.length - report.failures}/${results.length} 项通过`;
    document.getElementById('dimensions').textContent = JSON.stringify(report.dimensions, null, 2);
    await fetch('/test-results', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) });
}

document.getElementById('run-tests').onclick = runSuite;
document.getElementById('portrait').onclick = () => setVideo(360, 640);
document.getElementById('landscape').onclick = () => setVideo(640, 360);
document.getElementById('square').onclick = () => setVideo(480, 480);
document.getElementById('replace').onclick = async () => {
    const next = document.createElement('div');
    next.id = 'playerWrap';
    next.className = 'player-wrap';
    root.replaceWith(next);
    root = next;
    installPlayer();
    await setVideo(360, 640);
};
document.addEventListener('fullscreenchange', () => {
    root.querySelector('.bpx-player-container').setAttribute('data-screen', document.fullscreenElement ? 'full' : 'normal');
});
window.addEventListener('resize', () => {
    const label = document.getElementById('viewport');
    if (label) label.textContent = `${innerWidth} × ${innerHeight}`;
});
document.getElementById('viewport').textContent = `${innerWidth} × ${innerHeight}`;
if (new URL(location.href).searchParams.has('test')) await runSuite();
else await setVideo(360, 640);
