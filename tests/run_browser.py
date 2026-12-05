"""Run the regression fixture in a separate headless Chrome profile."""

import argparse
import fnmatch
import json
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check_metadata():
    source = (ROOT / 'bilibili-portrait-player.user.js').read_text(encoding='utf-8')
    patterns = re.findall(r'^//\s*@match\s+(\S+)', source, re.MULTILINE)
    cases = {
        'https://www.bilibili.com/video/BV1UV1kzYEMU/': True,
        'https://www.bilibili.com/video/BV1UV1kzYEMU/?p=2': True,
        'https://www.bilibili.com/list/watchlater/?bvid=BV1vh1izoEPT&oid=117711480882132': True,
        'https://www.bilibili.com/list/watchlater?bvid=BV1vh1izoEPT': True,
        'https://www.bilibili.com/list/watchlater/': True,
        'https://t.bilibili.com/?tab=video': True,
        'https://t.bilibili.com/': True,
        'https://www.bilibili.com/watchlater/': False,
        'https://www.bilibili.com/': False,
    }
    for url, expected in cases.items():
        actual = any(fnmatch.fnmatchcase(url, pattern) for pattern in patterns)
        assert actual == expected, f'Userscript entry mismatch: {url}'
    print(f'Metadata: {len(cases)}/{len(cases)} URL entry checks passed', flush=True)


def check_saved_switches(browser, origin):
    """Exercise page reloads and both entry points using the persistent GM stub."""
    checks = []
    context = browser.new_context(viewport={'width': 1280, 'height': 720})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def wait_media(width, height, active):
        page.wait_for_function('''({width, height, active}) => {
            const root = document.getElementById('playerWrap');
            const video = root?.querySelector('video');
            return video?.videoWidth === width && video.videoHeight === height
                && root.hasAttribute('data-bpv-active') === active;
        }''', arg={'width': width, 'height': height, 'active': active})

    try:
        page.goto(origin + '/video/fixture', wait_until='load')
        wait_media(360, 640, True)
        page.get_by_role('button', name='竖屏放大：开', exact=True).click()
        wait_media(360, 640, False)
        page.reload(wait_until='load')
        page.get_by_role('button', name='竖屏放大：关', exact=True).wait_for()
        wait_media(360, 640, False)
        checks.append({'name': 'Portrait opt-out survives reload', 'passed': True})

        page.goto(origin + '/list/watchlater/?bvid=fixture-persist', wait_until='load')
        page.get_by_role('button', name='竖屏放大：关', exact=True).wait_for()
        wait_media(360, 640, False)
        page.get_by_role('button', name='横屏 640×360', exact=True).click()
        wait_media(640, 360, True)
        checks.append({'name': 'Portrait opt-out and landscape opt-in carry to watch later', 'passed': True})

        page.get_by_role('button', name='横屏放大：开', exact=True).click()
        wait_media(640, 360, False)
        page.get_by_role('button', name='竖屏放大：关', exact=True).click()
        page.reload(wait_until='load')
        wait_media(360, 640, True)
        page.get_by_role('button', name='横屏放大：关', exact=True).wait_for()
        page.get_by_role('button', name='横屏 640×360', exact=True).click()
        wait_media(640, 360, False)
        checks.append({'name': 'Landscape opt-out survives reload while portrait remains enabled', 'passed': True})

        page.goto(origin + '/video/fixture', wait_until='load')
        wait_media(360, 640, True)
        page.get_by_role('button', name='横屏放大：关', exact=True).wait_for()
        page.get_by_role('button', name='横屏 640×360', exact=True).click()
        wait_media(640, 360, False)
        checks.append({'name': 'Independent choices carry back to the regular video page', 'passed': True})

        page.get_by_role('button', name='弹幕跳转提示：开', exact=True).click()
        page.reload(wait_until='load')
        page.get_by_role('button', name='弹幕跳转提示：关', exact=True).wait_for()
        checks.append({'name': 'Danmaku hint switch survives reload independently of enlargement', 'passed': True})

        page.get_by_role('button', name='动态悬浮后台打开：开', exact=True).click()
        page.reload(wait_until='load')
        page.get_by_role('button', name='动态悬浮后台打开：关', exact=True).wait_for()
        checks.append({'name': 'Dynamic feed background-open switch survives reload', 'passed': True})

        # Existing users have only the old global switch and height setting.
        page.evaluate("() => localStorage.setItem('bpv.fixture.settings', JSON.stringify({'bpv.enabled': false, 'bpv.heightPercent': 80, 'bpv.autoFocus': false}))")
        page.reload(wait_until='load')
        wait_media(360, 640, False)
        page.get_by_role('button', name='竖屏放大：开', exact=True).wait_for()
        page.get_by_role('button', name='横屏放大：开', exact=True).wait_for()
        page.get_by_role('button', name='画面高度：80%（点击切换）', exact=True).wait_for()
        page.get_by_role('button', name='播放器优化：关（总开关，Alt+V）', exact=True).wait_for()
        checks.append({'name': 'Upgrade preserves the global switch and height; new flags default on', 'passed': True})
        assert not errors, errors
    except Exception as error:
        checks.append({'name': 'Saved switch verification', 'passed': False, 'error': str(error), 'pageErrors': errors})
    finally:
        context.close()
    report = {'version': '0.4.0', 'storage': 'GM API stub backed by fixture localStorage', 'checks': checks}
    (ROOT / 'tests' / 'switch-persistence-results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=True), flush=True)
    return all(item['passed'] for item in checks)


def check_ssr_hydration(browser):
    """Verify early media metadata and site style rewrites do not break SSR hydration or trigger resize loops."""
    source = (ROOT / 'bilibili-portrait-player.user.js').read_text(encoding='utf-8')
    checks = []
    for mode in ['vue2-ssr', 'vue3-ssr']:
        ssr_attr = ' data-server-rendered="true"' if mode == 'vue2-ssr' else ''
        html = f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
            body {{ margin: 0; }} .bili-header {{ height: 64px; }}
            #mirror-vdcon {{ display: flex; gap: 30px; width: 1600px; margin: 0 auto; }}
            .left-container {{ flex: 1; }} .video-info-container {{ height: 104px; padding-top: 22px; }}
            #playerWrap {{ height: 600px; position: relative; }}
            .bpx-player-container, .bpx-player-primary-area, .bpx-player-video-area, .bpx-player-video-wrap {{ height: 100%; }}
            .bpx-player-sending-area {{ height: 46px; }} .right-container {{ width: 350px; }}
            .up-panel-container {{ height: 108px; }}
        </style></head><body>
          <div id="app"{ssr_attr}>
            <header class="bili-header"><div class="bili-header__bar">Header</div></header>
            <div id="mirror-vdcon" class="video-container-v1" style="max-width: 1980px;">
              <div class="left-container scroll-sticky">
                <div id="viewbox_report" class="video-info-container"><h1>测试视频标题</h1><div class="video-info-meta">2026-12-05</div></div>
                <div id="playerWrap" class="player-wrap"><div id="bilibili-player"><div class="bpx-docker bpx-docker-major"><div class="bpx-player-container" data-screen="normal"><div class="bpx-player-primary-area"><div class="bpx-player-video-area"><div class="bpx-player-video-perch"><div class="bpx-player-video-wrap"><video muted playsinline></video></div></div><div class="bpx-player-row-dm-wrap"><div class="bili-danmaku-x-dm">空降 01:30</div></div><div class="bpx-player-control-wrap"><span class="bpx-player-ctrl-time-duration">05:00</span></div></div><div class="bpx-player-sending-area">弹幕栏</div></div></div></div></div></div>
                <div id="arc_toolbar_report" class="video-toolbar-container">点赞 投币</div>
                <div id="commentapp"></div>
              </div>
              <div class="right-container"><div class="right-container-inner scroll-sticky">
                <div class="up-panel-container"><div class="up-info-container">UP主信息</div></div>
                <div id="danmukuBox" class="danmaku-box"><div class="bpx-player-dm-container"><div class="dm-info-row"><span class="dm-info-time">00:01</span><span class="dm-info-dm" title="空降 01:30">空降 01:30</span></div></div></div>
                <div id="reco_list" class="recommend-list-v1">
                  <div class="rec-card"><picture class="v-img"><img src="" data-src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></picture></div>
                </div>
              </div></div>
            </div>
          </div>
          <script>
            window.__resizeCount = 0;
            window.addEventListener('resize', () => {{
              window.__resizeCount += 1;
              document.getElementById('mirror-vdcon').setAttribute('style', 'max-width: 1980px;');
              document.getElementById('playerWrap').setAttribute('style', 'width: 100%;');
            }});
            const video = document.querySelector('#playerWrap video');
            Object.defineProperty(video, 'videoWidth', {{ get: () => 1920 }});
            Object.defineProperty(video, 'videoHeight', {{ get: () => 1080 }});
            Object.defineProperty(video, 'duration', {{ get: () => 300 }});
            Object.defineProperty(video, 'currentTime', {{ get: () => 1 }});
            Object.defineProperty(video, 'readyState', {{ get: () => 2 }});
            video.dispatchEvent(new Event('loadedmetadata'));
            setTimeout(() => {{
              const app = document.getElementById('app');
              app.removeAttribute('data-server-rendered');
              const rightInner = document.querySelector('.right-container-inner');
              const expected = ['up-panel-container', 'danmaku-box', 'recommend-list-v1'];
              const actual = [...rightInner.children].map(node => node.className);
              if (JSON.stringify(actual) !== JSON.stringify(expected)) {{
                throw new Error('SSR children corrupted before hydration: ' + JSON.stringify(actual));
              }}
              document.querySelectorAll('#reco_list img[data-src]').forEach(img => {{ img.src = img.dataset.src; }});
              document.getElementById('commentapp').innerHTML = '<div class="bili-comments-loaded">评论已加载</div>';
            }}, 120);
          </script>
        </body></html>"""
        context = browser.new_context(viewport={'width': 1920, 'height': 1080})
        context.add_init_script(source)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        try:
            page.route('**/*', lambda route: route.fulfill(content_type='text/html; charset=utf-8', body=html) if 'hydration-check' in route.request.url else route.abort())
            page.goto('https://www.bilibili.com/video/BV1hydration/?hydration-check=1', wait_until='load')
            page.wait_for_timeout(450)
            state = page.evaluate("""() => ({
                active: document.getElementById('playerWrap')?.getAttribute('data-bpv-active'),
                layout: document.getElementById('mirror-vdcon')?.getAttribute('data-bpv-layout'),
                playerHeight: document.getElementById('playerWrap')?.getBoundingClientRect().height,
                upAligned: Math.abs(document.querySelector('.up-panel-container').getBoundingClientRect().top - document.getElementById('playerWrap').getBoundingClientRect().top) < 2,
                recLoaded: [...document.querySelectorAll('#reco_list img')].every(img => img.getAttribute('src')?.startsWith('data:')),
                commentsLoaded: !!document.querySelector('.bili-comments-loaded'),
                resizeCount: window.__resizeCount,
            })""")
            assert not errors, errors
            assert state['active'] == 'true' and state['layout'] == 'landscape' and state['playerHeight'] > 800, state
            assert state['upAligned'] and state['recLoaded'] and state['commentsLoaded'], state
            assert state['resizeCount'] <= 4, f"Excessive resize events: {state['resizeCount']}"
            checks.append({'mode': mode, 'passed': True, 'resizeCount': state['resizeCount']})
        except Exception as error:
            checks.append({'mode': mode, 'passed': False, 'error': str(error), 'pageErrors': errors})
        finally:
            context.close()
    print(json.dumps({'hydrationChecks': checks}, ensure_ascii=True), flush=True)
    return all(item['passed'] for item in checks)


def check_dynamic_feed_bg_open(browser):
    """Verify hover button alignment next to Watch Later and background tab opening on t.bilibili.com."""
    source = (ROOT / 'bilibili-portrait-player.user.js').read_text(encoding='utf-8')
    html = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
        body { margin: 0; padding: 24px; font: 14px/1.5 system-ui; }
        .bili-dyn-card-video { display: flex; width: 520px; border: 1px solid #e3e5e7; border-radius: 6px; text-decoration: none; color: inherit; margin-bottom: 20px; }
        .bili-dyn-card-video__cover { position: relative; width: 203px; height: 127px; background: #223; border-radius: 6px; overflow: hidden; flex-shrink: 0; }
        .bili-dyn-card-video__mark { position: absolute; top: 6px; right: 6px; width: 28px; height: 28px; border-radius: 6px; background: rgba(33,33,33,.8); opacity: 0; }
        .bili-dyn-card-video:hover .bili-dyn-card-video__mark { opacity: 1; }
        .bili-dyn-card-video__body { padding: 10px 12px; flex: 1; }
        .bili-video-card { width: 260px; margin-bottom: 20px; }
        .bili-video-card__image--wrap { position: relative; width: 260px; height: 146px; background: #334; border-radius: 6px; overflow: hidden; }
        .bili-watch-later { position: absolute; top: 8px; right: 8px; width: 28px; height: 28px; border-radius: 6px; background: rgba(33,33,33,.8); }
        #menus { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
    </style><script>
        window.openedTabs = [];
        window.navigated = false;
        window.fixtureSettings = new Map();
        window.fixtureMenus = new Map();
        let nextMenu = 0;
        window.GM_getValue = (k, f) => fixtureSettings.has(k) ? fixtureSettings.get(k) : f;
        window.GM_setValue = (k, v) => fixtureSettings.set(k, v);
        window.GM_openInTab = (url, options) => { window.openedTabs.push({ url, options }); };
        window.GM_registerMenuCommand = (label, callback) => {
            const id = ++nextMenu; fixtureMenus.set(id, { label, callback }); window.renderMenus?.(); return id;
        };
        window.GM_unregisterMenuCommand = id => { fixtureMenus.delete(id); window.renderMenus?.(); };
    </script></head><body>
      <a id="card-std" class="bili-dyn-card-video" href="//www.bilibili.com/video/BV1rY6sBMEJA/" target="_blank">
        <div class="bili-dyn-card-video__cover"><div class="bili-dyn-card-video__mark"></div></div>
        <div class="bili-dyn-card-video__body"><div class="bili-dyn-card-video__title">标准动态视频卡片</div></div>
      </a>
      <a id="card-lazy" class="bili-dyn-card-video" href="//www.bilibili.com/video/BV1UV1kzYEMU/" target="_blank">
        <div class="bili-dyn-card-video__cover"></div>
        <div class="bili-dyn-card-video__body">延迟挂载稍后再看的动态卡片</div>
      </a>
      <div id="card-grid" class="bili-video-card">
        <div class="bili-video-card__image--wrap">
          <a href="https://www.bilibili.com/video/BV1cg1uz4EsE/" target="_blank" style="display:block;width:100%;height:100%"></a>
          <div class="bili-watch-later"></div>
        </div>
      </div>
      <div id="menus"></div>
      <script>
        window.renderMenus = () => {
            const host = document.getElementById('menus');
            host.replaceChildren(...[...fixtureMenus.values()].map(({ label, callback }) => {
                const b = document.createElement('button'); b.textContent = label; b.onclick = callback; return b;
            }));
        };
        document.querySelectorAll('a[target="_blank"]').forEach(a => {
            a.addEventListener('click', e => { if (!e.defaultPrevented) { e.preventDefault(); window.navigated = true; } });
        });
        document.getElementById('card-lazy').addEventListener('mouseenter', () => {
            const cover = document.querySelector('#card-lazy .bili-dyn-card-video__cover');
            if (!cover.querySelector('.bili-dyn-card-video__mark')) {
                const mark = document.createElement('div');
                mark.className = 'bili-dyn-card-video__mark';
                cover.appendChild(mark);
            }
        });
      </script>
    </body></html>"""

    context = browser.new_context(viewport={'width': 1440, 'height': 900})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        page.route('**/*', lambda route: route.fulfill(content_type='text/html; charset=utf-8', body=html) if 't.bilibili.com' in route.request.url else route.abort())
        page.goto('https://t.bilibili.com/?tab=video', wait_until='load')
        page.add_script_tag(content=source)
        page.evaluate('() => window.renderMenus()')

        # 1. Hovering standard dynamic card body reveals button right next to Watch Later.
        page.locator('#card-std .bili-dyn-card-video__body').hover()
        btn = page.locator('#card-std .bpv-dyn-open-btn')
        btn.wait_for(state='visible')
        geom = page.evaluate("""() => {
            const b = document.querySelector('#card-std .bpv-dyn-open-btn').getBoundingClientRect();
            const w = document.querySelector('#card-std .bili-dyn-card-video__mark').getBoundingClientRect();
            return { bTop: b.top, bRight: b.right, bWidth: b.width, bHeight: b.height, wTop: w.top, wLeft: w.left, wHeight: w.height };
        }""")
        assert abs(geom['bTop'] - geom['wTop']) <= 1 and abs(geom['bHeight'] - geom['wHeight']) <= 1, geom
        assert 4 <= geom['wLeft'] - geom['bRight'] <= 8, f'Button not adjacent to Watch Later: {geom}'

        # 2. Clicking opens in background tab without triggering foreground <a> navigation.
        btn.click()
        opened = page.evaluate('() => ({ tabs: window.openedTabs, navigated: window.navigated, state: document.querySelector("#card-std .bpv-dyn-open-btn").dataset.opened })')
        assert not opened['navigated'], 'Foreground link navigation was not prevented'
        assert len(opened['tabs']) == 1 and opened['tabs'][0]['url'] == 'https://www.bilibili.com/video/BV1rY6sBMEJA/', opened
        assert opened['tabs'][0]['options']['active'] is False and opened['state'] == 'true', opened

        # 3. Lazy-mounted Watch Later on mouseenter still aligns next frame without overlap.
        page.locator('#card-lazy .bili-dyn-card-video__cover').hover()
        page.wait_for_timeout(50)
        lazy_geom = page.evaluate("""() => {
            const b = document.querySelector('#card-lazy .bpv-dyn-open-btn').getBoundingClientRect();
            const w = document.querySelector('#card-lazy .bili-dyn-card-video__mark').getBoundingClientRect();
            return { gap: w.left - b.right, sameRow: Math.abs(b.top - w.top) <= 1 };
        }""")
        assert lazy_geom['sameRow'] and 4 <= lazy_geom['gap'] <= 8, lazy_geom

        # 4. Grid video card (.bili-video-card / .bili-watch-later at 8px) aligns cleanly and opens.
        page.locator('#card-grid .bili-video-card__image--wrap').hover()
        grid_btn = page.locator('#card-grid .bpv-dyn-open-btn')
        grid_btn.wait_for(state='visible')
        grid_btn.click()
        tabs = page.evaluate('() => window.openedTabs')
        assert len(tabs) == 2 and tabs[1]['url'] == 'https://www.bilibili.com/video/BV1cg1uz4EsE/', tabs

        # 5. Menu toggle removes buttons immediately and restores when re-enabled.
        page.get_by_role('button', name='动态悬浮后台打开：开', exact=True).click()
        assert page.locator('.bpv-dyn-open-btn').count() == 0
        page.locator('#card-std .bili-dyn-card-video__cover').hover()
        assert page.locator('.bpv-dyn-open-btn').count() == 0
        page.get_by_role('button', name='动态悬浮后台打开：关', exact=True).click()
        page.locator('#card-std .bili-dyn-card-video__cover').hover()
        page.locator('#card-std .bpv-dyn-open-btn').wait_for(state='visible')
        assert not errors, errors
        print(json.dumps({'dynamicFeedBgOpen': 'passed', 'checks': 5}, ensure_ascii=True), flush=True)
        return True
    except Exception as error:
        print(json.dumps({'dynamicFeedBgOpen': 'failed', 'error': str(error), 'pageErrors': errors}, ensure_ascii=True), flush=True)
        return False
    finally:
        context.close()


def run(origin):
    check_metadata()
    failed = False
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        try:
            for width, height, entry in [(1280, 720, 'video'), (1920, 1080, 'watchlater')]:
                context = browser.new_context(viewport={'width': width, 'height': height})
                page = context.new_page()
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                path = '/video/fixture?test=1' if entry == 'video' else '/list/watchlater/?bvid=fixture-entry&test=1'
                print(f'Running {entry} at {width}x{height}', flush=True)
                page.goto(origin + path, wait_until='load')
                page.locator('body[data-tests]').wait_for(state='attached', timeout=45000)
                outcome = page.locator('#status').inner_text()
                failures = page.locator('#results .fail').all_text_contents()
                print(json.dumps({'entry': entry, 'outcome': outcome, 'failures': failures, 'errors': errors}, ensure_ascii=True), flush=True)
                failed |= page.locator('body').get_attribute('data-tests') != 'passed' or bool(errors)
                page.get_by_role('button', name='对齐播放器（Alt+Shift+V）', exact=True).click()
                page.screenshot(path=str(ROOT / 'tests' / f'preview-{entry}.png'))
                context.close()
            failed |= not check_saved_switches(browser, origin)
            failed |= not check_ssr_hydration(browser)
            failed |= not check_dynamic_feed_bg_open(browser)
        finally:
            browser.close()
    return 1 if failed else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--origin', default='http://127.0.0.1:8123')
    arguments = parser.parse_args()
    raise SystemExit(run(arguments.origin))
