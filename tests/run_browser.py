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
    report = {'version': '0.3.0', 'storage': 'GM API stub backed by fixture localStorage', 'checks': checks}
    (ROOT / 'tests' / 'switch-persistence-results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=True), flush=True)
    return all(item['passed'] for item in checks)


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
        finally:
            browser.close()
    return 1 if failed else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--origin', default='http://127.0.0.1:8123')
    arguments = parser.parse_args()
    raise SystemExit(run(arguments.origin))
