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

        page.get_by_role('button', name='动态时间线跳转：开', exact=True).click()
        page.reload(wait_until='load')
        page.get_by_role('button', name='动态时间线跳转：关', exact=True).wait_for()
        checks.append({'name': 'Dynamic timeline jump switch survives reload', 'passed': True})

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
    report = {'version': '0.5.0', 'storage': 'GM API stub backed by fixture localStorage', 'checks': checks}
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


def check_dynamic_timeline_jump(browser):
    """Verify timeline jump auto-scrolls once to build bookmarks, then jumps in 1 WBI-signed request after reload."""
    import hashlib
    import time
    from urllib.parse import parse_qsl, quote, urlsplit

    source = (ROOT / 'bilibili-portrait-player.user.js').read_text(encoding='utf-8')
    now_sec = int(time.time())
    # Dataset: 7 pages (2 items each), spanning Day 0 down to Day 6.2
    all_items = []
    for idx in range(14):
        hours_ago = idx * 11  # 0h, 11h, 22h, ..., 143h (~6 days)
        ts = now_sec - hours_ago * 3600
        dyn_id = str(1090000000000000000 - idx * 10000000000000)
        bvid = f'BV1test{idx:04d}'
        all_items.append({
            'id_str': dyn_id,
            'bvid': bvid,
            'pub_ts': ts,
            'label': f'{hours_ago}小时前' if hours_ago < 24 else f'{hours_ago // 24}天前',
        })

    mixin_key = 'ea1db124af3c7062474693fa704f4ff8'
    known_ids = {item['id_str'] for item in all_items}
    pagination_calls = []

    html = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
        body { margin: 0; font: 14px/1.5 system-ui; background: #f4f5f7; }
        .bili-header { height: 64px; position: sticky; top: 0; background: #fff; border-bottom: 1px solid #eee; z-index: 10; }
        .bili-dyn-home--member { display: flex; justify-content: center; gap: 16px; max-width: 1120px; margin: 0 auto; padding: 16px; align-items: stretch; }
        .bili-dyn-list { flex: 1 1 680px; max-width: 680px; }
        .bili-dyn-list__items { width: 100%; }
        aside.right { width: 268px; flex: 0 0 268px; }
        aside.right > section.sticky { position: sticky; top: 72px; }
        .bili-dyn-search-trendings { height: 460px; box-sizing: border-box; background: #fff; border-radius: 6px; padding: 12px; border: 1px solid #e3e5e7; }
        .bili-dyn-search-trendings__title { font-weight: 600; margin-bottom: 8px; }
        .bili-dyn-item { height: 640px; background: #fff; border: 1px solid #e3e5e7; border-radius: 8px; margin-bottom: 18px; padding: 16px; box-sizing: border-box; }
        #menus { position: fixed; left: 12px; bottom: 12px; display: grid; gap: 4px; z-index: 50; }
    </style><script>
        localStorage.setItem('wbi_img_urls', 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png-https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png');
        let saved = {};
        try { saved = JSON.parse(localStorage.getItem('bpv.tl.saved') || '{}'); } catch {}
        window.fixtureSettings = new Map(Object.entries(saved));
        window.fixtureMenus = new Map();
        let nextMenu = 0;
        window.GM_getValue = (k, f) => fixtureSettings.has(k) ? fixtureSettings.get(k) : f;
        window.GM_setValue = (k, v) => {
            fixtureSettings.set(k, v);
            localStorage.setItem('bpv.tl.saved', JSON.stringify(Object.fromEntries(fixtureSettings)));
        };
        window.GM_registerMenuCommand = (label, callback) => {
            const id = ++nextMenu; fixtureMenus.set(id, { label, callback }); window.renderMenus?.(); return id;
        };
        window.GM_unregisterMenuCommand = id => { fixtureMenus.delete(id); window.renderMenus?.(); };
    </script></head><body>
      <header class="bili-header">动态页时间线测试</header>
      <div id="app">
        <div class="bili-dyn-home--member">
          <main class="bili-dyn-list"><div class="bili-dyn-list__items" id="list"></div></main>
          <aside class="right">
            <section class="sticky">
              <div class="bili-dyn-search-trendings" id="hot-box">
                <div class="bili-dyn-search-trendings__title">bilibili热搜</div>
                <div>1. 动态时间线热搜词条</div>
              </div>
            </section>
          </aside>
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
        let currentOffset = '';
        let loading = false;
        let hasMore = true;
        function appendItems(items) {
            const list = document.getElementById('list');
            for (const item of items) {
                const div = document.createElement('div');
                div.className = 'bili-dyn-item';
                div.setAttribute('dyn-id', item.id_str);
                const author = item.modules.module_author;
                const archive = item.modules.module_dynamic.major.archive;
                div.innerHTML = `<div class="bili-dyn-title__text">${author.name}</div><div class="bili-dyn-time">${author.pub_time} · 投稿了视频</div><a class="bili-dyn-card-video" href="//www.bilibili.com/video/${archive.bvid}/"><div class="bili-dyn-card-video__title">${archive.title}</div></a>`;
                div.querySelector('a').addEventListener('click', e => e.preventDefault());
                list.appendChild(div);
            }
        }
        function loadPage(initial = false) {
            if (loading || !hasMore) return;
            loading = true;
            const xhr = new XMLHttpRequest();
            const url = `https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/all?type=video&offset=${currentOffset}&wts=1700000000&w_rid=initial`;
            xhr.open('GET', url);
            xhr.onload = () => {
                loading = false;
                const payload = JSON.parse(xhr.responseText);
                if (payload.code === 0 && payload.data) {
                    appendItems(payload.data.items);
                    currentOffset = payload.data.offset || '';
                    hasMore = !!payload.data.has_more;
                }
            };
            xhr.send();
        }
        window.addEventListener('scroll', () => {
            if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 80) loadPage(false);
        });
        window.addEventListener('DOMContentLoaded', () => loadPage(true));
      </script>
    </body></html>"""

    def handle_route(route):
        req_url = route.request.url
        if req_url.startswith('https://t.bilibili.com/'):
            route.fulfill(content_type='text/html; charset=utf-8', body=html)
            return
        if '/x/polymer/web-dynamic/v1/feed/all' in req_url:
            params = dict(parse_qsl(urlsplit(req_url).query, keep_blank_values=True))
            offset = params.get('offset', '')
            if offset:
                # If synthetic unknown offset is preflighted, reject so fallback + real bookmark caching is exercised!
                if offset not in known_ids:
                    route.fulfill(content_type='application/json', body=json.dumps({'code': -352, 'message': 'synthetic rejected'}))
                    return
                if params.get('w_rid') != 'initial':
                    filtered = sorted((k, v) for k, v in params.items() if k != 'w_rid')
                    query = '&'.join(f"{quote(k, safe='')}={quote(v, safe='')}" for k, v in filtered)
                    expected_rid = hashlib.md5((query + mixin_key).encode('utf-8')).hexdigest()
                    assert params.get('w_rid') == expected_rid, f"Invalid WBI signature on rewritten offset: {params}"
                pagination_calls.append(offset)
                start_idx = next(i for i, item in enumerate(all_items) if item['id_str'] == offset) + 1
            else:
                start_idx = 0
            page_slice = all_items[start_idx:start_idx + 2]
            payload_items = [{
                'id_str': entry['id_str'],
                'modules': {
                    'module_author': {'name': f"UP主_{entry['bvid'][-2:]}", 'pub_ts': entry['pub_ts'], 'pub_time': entry['label']},
                    'module_dynamic': {'major': {'archive': {'bvid': entry['bvid'], 'title': f"测试投稿_{entry['bvid']}"}}},
                },
            } for entry in page_slice]
            next_offset = page_slice[-1]['id_str'] if page_slice else ''
            has_more = (start_idx + 2) < len(all_items)
            route.fulfill(content_type='application/json', body=json.dumps({
                'code': 0,
                'data': {'items': payload_items, 'offset': next_offset, 'has_more': has_more},
            }))
            return
        route.abort()

    context = browser.new_context(viewport={'width': 1440, 'height': 900})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        page.route('**/*', handle_route)
        page.goto('https://t.bilibili.com/?tab=video', wait_until='load')
        page.locator('.bili-dyn-item').first.wait_for()
        page.add_script_tag(content=source)
        page.locator('#bpv-dyn-timeline').wait_for(state='visible')

        # Visit 1: Verify widget docks right below bilibili热搜 div, 1-5 day preset buttons, and auto-scrolls to 5 days ago.
        assert page.locator('#bpv-dyn-timeline .bpv-tl-resume-pill').count() == 0
        dock_layout = page.evaluate("""() => {
            const tl = document.getElementById('bpv-dyn-timeline');
            const hot = document.getElementById('hot-box');
            const tr = tl.getBoundingClientRect();
            const hr = hot.getBoundingClientRect();
            return {
                docked: tl.getAttribute('data-bpv-tl-docked'),
                prevId: tl.previousElementSibling?.id || '',
                gap: tr.top - hr.bottom,
                sameLeft: Math.abs(tr.left - hr.left) <= 1,
                sameWidth: Math.abs(tr.width - hr.width) <= 1,
            };
        }""")
        assert dock_layout['docked'] == 'sidebar' and dock_layout['prevId'] == 'hot-box', dock_layout
        assert 4 <= dock_layout['gap'] <= 14 and dock_layout['sameLeft'] and dock_layout['sameWidth'], dock_layout

        # Narrow window hiding aside.right falls back to floating, then re-docks below bilibili热搜 when restored.
        page.evaluate("() => { document.querySelector('aside.right').style.display = 'none'; window.dispatchEvent(new Event('resize')); }")
        page.wait_for_function("() => document.getElementById('bpv-dyn-timeline')?.getAttribute('data-bpv-tl-docked') === 'floating'")
        page.evaluate("() => { document.querySelector('aside.right').style.display = ''; window.dispatchEvent(new Event('resize')); }")
        page.wait_for_function("() => document.getElementById('bpv-dyn-timeline')?.getAttribute('data-bpv-tl-docked') === 'sidebar'")

        page.locator('#bpv-dyn-timeline .bpv-tl-open-pill').click()
        # Simulate 1080p @ 125% DPI short viewport (750px high) + sticky parent overflow:hidden -> 按日期跳 & status log stay 100% visible!
        page.set_viewport_size({'width': 1440, 'height': 750})
        page.evaluate("() => { document.querySelector('section.sticky').style.overflow = 'hidden'; window.dispatchEvent(new Event('resize')); }")
        page.wait_for_function("() => document.getElementById('bpv-dyn-timeline')?.getAttribute('data-bpv-tl-clamped') === 'true'")
        panel_fit = page.evaluate("""() => {
            const panel = document.querySelector('#bpv-dyn-timeline .bpv-tl-panel');
            const goDate = document.querySelector('#bpv-dyn-timeline .bpv-tl-go-date').getBoundingClientRect();
            const status = document.querySelector('#bpv-dyn-timeline .bpv-tl-status').getBoundingClientRect();
            const hot = document.getElementById('hot-box').getBoundingClientRect();
            const pr = panel.getBoundingClientRect();
            return {
                noOverflow: panel.scrollWidth <= panel.clientWidth + 1,
                sameLeft: Math.abs(pr.left - hot.left) <= 1,
                sameWidth: Math.abs(pr.width - hot.width) <= 1,
                goDateVisible: goDate.top >= 72 && goDate.bottom <= window.innerHeight - 12,
                statusVisible: status.top >= 72 && status.bottom <= window.innerHeight - 12 && status.height >= 14,
            };
        }""")
        assert all(panel_fit.values()), panel_fit
        page.set_viewport_size({'width': 1440, 'height': 900})
        page.evaluate("() => { document.querySelector('section.sticky').style.overflow = ''; window.dispatchEvent(new Event('resize')); }")
        preset_labels = page.locator('#bpv-dyn-timeline .bpv-tl-presets button').all_text_contents()
        assert preset_labels == ['1天前', '2天前', '3天前', '4天前', '5天前'], preset_labels
        page.locator('#bpv-dyn-timeline').get_by_role('button', name='5天前', exact=True).click()
        hit = page.locator('.bili-dyn-item[data-bpv-dyn-hit="true"]')
        hit.wait_for(timeout=15000)
        assert hit.get_attribute('dyn-id') == all_items[11]['id_str'], hit.get_attribute('dyn-id')
        first_visit_pages = len(pagination_calls)
        assert first_visit_pages >= 4, first_visit_pages
        page.wait_for_timeout(650)  # Wait for 500ms debounced bookmark save.

        # Visit 2: Reload page -> clicking 5天前 reuses cached cursor + WBI re-sign, jumping in 1 single pagination call!
        pagination_calls.clear()
        page.reload(wait_until='load')
        page.locator('.bili-dyn-item').first.wait_for()
        page.add_script_tag(content=source)
        page.locator('#bpv-dyn-timeline .bpv-tl-open-pill').click()
        page.locator('#bpv-dyn-timeline').get_by_role('button', name='5天前', exact=True).click()
        hit2 = page.locator('.bili-dyn-item[data-bpv-dyn-hit="true"]')
        hit2.wait_for(timeout=6000)
        assert hit2.get_attribute('dyn-id') == all_items[11]['id_str'], hit2.get_attribute('dyn-id')
        assert len(pagination_calls) == 1, f'Expected 1 cached cursor jump call on reload, got {len(pagination_calls)}: {pagination_calls}'
        page.wait_for_timeout(450)  # Let smooth scroll settle.

        # Gap-aware jump: clicking 3天前 (72h ago, inside the skipped gap) uses cached bookmark to load idx=7 (77h ago)!
        pagination_calls.clear()
        page.locator('#bpv-dyn-timeline').get_by_role('button', name='3天前', exact=True).click()
        page.wait_for_function("expected => document.querySelector('[data-bpv-dyn-hit=\"true\"]')?.getAttribute('dyn-id') === expected", arg=all_items[7]['id_str'], timeout=6000)
        assert len(pagination_calls) == 1, f'Expected 1 cached gap jump for 3天前, got {pagination_calls}'
        page.wait_for_timeout(450)

        # Already-loaded item (3天前 again) jumps in 0 pagination calls!
        pagination_calls.clear()
        page.locator('#bpv-dyn-timeline').get_by_role('button', name='3天前', exact=True).click()
        page.wait_for_timeout(200)
        assert len(pagination_calls) == 0, f'Expected 0 calls for already-loaded item, got {pagination_calls}'

        # Date + specific time (HH:mm) jump: target idx=4 (44h ago) with exact local date & minute!
        import datetime
        dt_target = datetime.datetime.fromtimestamp(all_items[4]['pub_ts'] + 120)
        page.locator('#bpv-dyn-timeline input[type="date"]').fill(dt_target.strftime('%Y-%m-%d'))
        page.locator('#bpv-dyn-timeline input[type="time"]').fill(dt_target.strftime('%H:%M'))
        page.locator('#bpv-dyn-timeline').get_by_role('button', name='按日期跳', exact=True).click()
        page.wait_for_function("expected => document.querySelector('[data-bpv-dyn-hit=\"true\"]')?.getAttribute('dyn-id') === expected", arg=all_items[4]['id_str'], timeout=6000)
        page.wait_for_timeout(450)

        # Record reading position on idx=4 via 📌 记录当前位置, then also verify video-click auto-save on idx=7!
        page.locator('#bpv-dyn-timeline').get_by_role('button', name='📌 记录当前位置', exact=True).click()
        saved_info = page.locator('#bpv-dyn-timeline .bpv-tl-saved-info').inner_text()
        assert f"测试投稿_{all_items[4]['bvid']}" in saved_info, saved_info
        page.locator(f'.bili-dyn-item[dyn-id="{all_items[7]["id_str"]}"] a.bili-dyn-card-video').click()
        saved_after_click = page.locator('#bpv-dyn-timeline .bpv-tl-saved-info').inner_text()
        assert f"测试投稿_{all_items[7]['bvid']}" in saved_after_click, saved_after_click

        # Visit 3: Reload page -> collapsed 📍 上次位置 pill appears, preserves previous session bookmark even on top scroll,
        # and 1-click jumps straight to exact card idx=7 in 1 WBI-signed cursor request (offset = idx=6)!
        pagination_calls.clear()
        page.reload(wait_until='load')
        page.locator('.bili-dyn-item').first.wait_for()
        page.add_script_tag(content=source)
        resume_pill = page.locator('#bpv-dyn-timeline .bpv-tl-resume-pill')
        resume_pill.wait_for(state='visible')
        assert f"测试投稿_{all_items[7]['bvid']}" in (resume_pill.get_attribute('title') or '')
        # Simulate casual scroll near top on newly opened page -> must NOT overwrite previous session's 📍 上次位置 target!
        page.mouse.wheel(0, 300)
        page.wait_for_timeout(750)
        assert f"测试投稿_{all_items[7]['bvid']}" in (resume_pill.get_attribute('title') or '')
        resume_pill.click()
        page.wait_for_function("expected => document.querySelector('[data-bpv-dyn-hit=\"true\"]')?.getAttribute('dyn-id') === expected", arg=all_items[7]['id_str'], timeout=6000)
        assert pagination_calls == [all_items[6]['id_str']], f'Expected exact cursorAboveId jump [idx=6], got {pagination_calls}'
        page.wait_for_timeout(300)

        # Menu switch disables and cleans up panel and highlight.
        page.evaluate('() => window.renderMenus()')
        page.get_by_role('button', name='动态时间线跳转：开', exact=True).click()
        assert page.locator('#bpv-dyn-timeline').count() == 0, 'Timeline panel not removed'
        assert page.locator('[data-bpv-dyn-hit]').count() == 0, 'Highlight attribute not cleared'
        assert not errors, errors
        print(json.dumps({'dynamicTimelineJump': 'passed', 'firstVisitPages': first_visit_pages, 'reloadJumpPages': 1, 'gapJumpPages': 1, 'resumeLastSeenPages': 1}, ensure_ascii=True), flush=True)
        return True
    except Exception as error:
        import traceback
        print(json.dumps({'dynamicTimelineJump': 'failed', 'error': repr(error), 'trace': traceback.format_exc(), 'pageErrors': errors}, ensure_ascii=True), flush=True)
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
            failed |= not check_dynamic_timeline_jump(browser)
        finally:
            browser.close()
    return 1 if failed else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--origin', default='http://127.0.0.1:8123')
    arguments = parser.parse_args()
    raise SystemExit(run(arguments.origin))
