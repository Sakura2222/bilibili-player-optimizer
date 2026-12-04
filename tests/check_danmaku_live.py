"""Validate visible danmaku hints and click-to-seek on the user's public example."""

import json
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / 'bilibili-portrait-player.user.js').read_text(encoding='utf-8')


def run():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        page = browser.new_page(viewport={'width': 1920, 'height': 1080})
        try:
            page.goto('https://www.bilibili.com/video/BV1XPkyziEZN/', wait_until='domcontentloaded', timeout=30000)
            heading = page.locator('.bui-collapse-header').filter(has=page.locator('.bui-dropdown-name').filter(has_text='弹幕列表'))
            heading.wait_for(timeout=25000)
            page.wait_for_function("() => document.querySelector('#playerWrap video')?.readyState >= 2", timeout=25000)
            page.evaluate("() => document.querySelector('#playerWrap video').pause()")
            page.add_script_tag(content=SOURCE)
            heading.locator('.bui-collapse-arrow').click()
            page.locator('.dm-info-row').first.wait_for(state='attached', timeout=10000)
            # 列表按发送日期虚拟化，另验证播放经过广告开头时画面弹幕补充识别。
            page.evaluate("() => { const v=document.querySelector('#playerWrap video'); v.currentTime=219; return v.play(); }")
            page.wait_for_function("() => document.querySelector('#playerWrap video').currentTime >= 228", timeout=20000)
            page.evaluate("() => { const v=document.querySelector('#playerWrap video'); v.pause(); v.currentTime=228; }")
            jump = page.locator('#bpv-danmaku-jump')
            jump.wait_for(state='visible', timeout=8000)
            jump.get_by_role('button', name='跳到 05:28', exact=True).wait_for(state='visible', timeout=10000)
            text = jump.inner_text()
            assert '05:28' in text and ('528厂' in text or '528工程' in text), text
            assert page.evaluate("() => Math.abs(document.querySelector('#playerWrap video').currentTime - 228) < 1"), 'Automatically skipped without click'
            placement = jump.get_attribute('data-placement')
            page.screenshot(path=str(ROOT / 'tests' / 'live-danmaku.png'))
            jump.get_by_role('button', name='跳到 05:28', exact=True).click()
            page.wait_for_function("() => Math.abs(document.querySelector('#playerWrap video').currentTime - 328) < 2", timeout=5000)
            assert page.evaluate("() => document.querySelector('#playerWrap video').paused"), 'Seek changed paused state'
            jump.get_by_role('button', name='返回 03:48', exact=True).click(timeout=5000)
            page.wait_for_function("() => Math.abs(document.querySelector('#playerWrap video').currentTime - 228) < 2", timeout=5000)
            report = {'video': 'BV1XPkyziEZN', 'passed': True, 'cueTime': '03:48', 'target': '05:28', 'placement': placement, 'evidence': text, 'clickSeek': True, 'undoSeek': True, 'pausedPreserved': True}
            (ROOT / 'tests' / 'danmaku-live-results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
            print(json.dumps(report, ensure_ascii=True), flush=True)
        except Exception:
            page.screenshot(path=str(ROOT / 'tests' / 'live-danmaku-failure.png'))
            print(page.locator('#bpv-danmaku-jump').all_text_contents(), flush=True)
            raise
        finally:
            browser.close()


if __name__ == '__main__':
    run()
