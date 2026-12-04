"""Optional public-page smoke check in a separate, unsigned-in Chrome profile."""

import json
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / 'bilibili-portrait-player.user.js').read_text(encoding='utf-8')
MEASURE = """() => {
    const box = e => { if (!e) return null; const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom }; };
    const root = document.getElementById('playerWrap');
    const video = root?.querySelector('video');
    const info = document.querySelector('.left-container > .video-info-container');
    return { viewport: { width: document.documentElement.clientWidth, height: innerHeight },
        active: root?.getAttribute('data-bpv-active'),
        layout: document.getElementById('mirror-vdcon')?.getAttribute('data-bpv-layout'),
        player: box(root), videoArea: box(root?.querySelector('.bpx-player-video-area')),
        controls: box(root?.querySelector('.bpx-player-control-wrap')),
        footer: box(root?.querySelector('.bpx-player-sending-area')),
        toolbar: box(document.querySelector('.video-toolbar-container')),
        info: box(info), title: box(info?.querySelector('h1')),
        sidebar: box(document.querySelector('.right-container')),
        author: box(document.querySelector('.right-container .up-panel-container')),
        media: video && { width: video.videoWidth, height: video.videoHeight, fit: getComputedStyle(video).objectFit } };
}"""


def run():
    reports = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        try:
            for bvid, orientation in [('BV1UV1kzYEMU', 'portrait'), ('BV1cg1uz4EsE', 'landscape')]:
                context = browser.new_context(viewport={'width': 1920, 'height': 1080})
                page = context.new_page()
                try:
                    page.goto(f'https://www.bilibili.com/video/{bvid}/', wait_until='domcontentloaded', timeout=30000)
                    page.wait_for_function("() => { const v = document.querySelector('#playerWrap video'); const c = document.querySelector('.bpx-player-control-wrap'); return v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && c && c.getBoundingClientRect().height > 20; }", timeout=25000)
                    page.evaluate("() => document.querySelector('#playerWrap video').pause()")
                    before = page.evaluate(MEASURE)
                    page.add_script_tag(content=SOURCE)
                    page.wait_for_function("() => document.getElementById('playerWrap')?.getAttribute('data-bpv-active') === 'true'", timeout=5000)
                    anchor = '#playerWrap' if orientation == 'portrait' else '.left-container > .video-info-container'
                    target_y = 72 if orientation == 'portrait' else 62
                    page.wait_for_function("({selector, y}) => Math.abs(document.querySelector(selector).getBoundingClientRect().top - y) < 2", arg={'selector': anchor, 'y': target_y}, timeout=5000)
                    after = page.evaluate(MEASURE)
                    assert bvid in page.url, 'Video changed during test'
                    assert after['layout'] == orientation
                    assert after['media']['fit'] == 'contain'
                    assert abs(after['videoArea']['width'] - after['player']['width']) < 2, 'Inner player kept its old width'
                    assert abs(after['footer']['y'] - after['videoArea']['bottom']) < 2
                    assert after['toolbar']['y'] >= after['footer']['bottom'] - 1
                    assert abs(after['author']['y'] - after['player']['y']) < 2
                    if orientation == 'portrait':
                        assert abs(after['videoArea']['bottom'] - 1080) < 2
                        assert abs(after['player']['x'] + after['player']['width'] / 2 - after['viewport']['width'] / 2) < 2
                        assert after['info']['x'] >= 0 and after['info']['x'] + after['info']['width'] < after['player']['x']
                    else:
                        assert after['player']['x'] >= 15
                        assert abs(after['player']['x'] - (after['viewport']['width'] - after['sidebar']['x'] - after['sidebar']['width'])) < 2, 'Unequal page margins'
                        assert after['title']['y'] >= 68 and after['info']['bottom'] <= after['player']['y'], 'Landscape title was scrolled out of view'
                        aspect = after['media']['width'] / after['media']['height']
                        assert abs(after['videoArea']['width'] - after['videoArea']['height'] * aspect) < 2, 'Container adds black bars'
                        assert after['videoArea']['bottom'] <= 1071, 'Missing bottom clearance'
                    page.screenshot(path=str(ROOT / 'tests' / f'live-{orientation}.png'))
                    reports.append({'bvid': bvid, 'orientation': orientation, 'passed': True, 'before': before, 'after': after})
                    print(f'{orientation}: passed', flush=True)
                except Exception as error:
                    reports.append({'bvid': bvid, 'orientation': orientation, 'passed': False, 'error': str(error)})
                    page.screenshot(path=str(ROOT / 'tests' / f'live-{orientation}-failure.png'))
                    print(json.dumps(reports[-1], ensure_ascii=True), flush=True)
                finally:
                    context.close()
        finally:
            browser.close()
    (ROOT / 'tests' / 'live-results.json').write_text(json.dumps(reports, ensure_ascii=False, indent=2), encoding='utf-8')
    return 0 if all(item['passed'] for item in reports) else 1


if __name__ == '__main__':
    raise SystemExit(run())
