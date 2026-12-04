"""DOM, timing, user-click, lifecycle, and placement tests for danmaku hints."""

import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def run(origin):
    reports = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        try:
            for entry, width, height in [('video', 1280, 720), ('watchlater', 1920, 1080)]:
                context = browser.new_context(viewport={'width': width, 'height': height})
                page = context.new_page()
                page.set_default_timeout(6000)
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                checks = []
                count = 0

                def navigate():
                    nonlocal count
                    count += 1
                    path = f'/video/danmaku-fixture-{count}?danmaku-test=1' if entry == 'video' else f'/list/watchlater/?bvid=fixture-{count}&danmaku-test=1'
                    page.goto(origin + path, wait_until='load')
                    page.wait_for_function("() => document.querySelector('video')?.readyState >= 2 && document.querySelector('video').duration === 720", timeout=12000)

                def rows(values):
                    page.evaluate('values => fixtureRows(values)', values)

                def seek(seconds):
                    page.evaluate('seconds => { const v=document.querySelector("video"); v.pause(); v.currentTime=seconds; }', seconds)
                    page.wait_for_function('seconds => Math.abs(document.querySelector("video").currentTime - seconds) < 0.1 && !document.querySelector("video").seeking', arg=seconds)

                def hint(target):
                    return page.locator('#bpv-danmaku-jump').get_by_role('button', name=f'跳到 {target}', exact=True)

                def absent():
                    page.locator('#bpv-danmaku-jump').wait_for(state='hidden', timeout=3500)

                def record(name, action):
                    try:
                        navigate()
                        action()
                        checks.append({'name': name, 'passed': True})
                    except Exception as error:
                        checks.append({'name': name, 'passed': False, 'error': str(error)})
                    print(json.dumps({'entry': entry, **checks[-1]}, ensure_ascii=True), flush=True)

                example = [{'time': '03:39', 'text': '528工程'}, {'time': '03:46', 'text': '527工程是很不错的计划'}]

                def grouped_and_clicked():
                    rows(example)
                    seek(20)
                    page.wait_for_timeout(350)
                    absent()
                    seek(228)
                    hint('05:28').wait_for(timeout=3500)
                    text = page.locator('#bpv-danmaku-jump').inner_text()
                    assert '03:39' in text and '03:46' in text and '2 条线索' in text
                    assert page.evaluate('() => document.querySelector("video").currentTime') == 228
                    hint('05:28').click()
                    page.wait_for_function('() => document.querySelector("video").currentTime === 328')
                    assert page.evaluate('() => document.querySelector("video").paused')
                    page.get_by_role('button', name='返回 03:48', exact=True).click()
                    page.wait_for_function('() => document.querySelector("video").currentTime === 228')

                record('用户两条例子只在相关进度提示，点击与返回均精确跳转并保持暂停', grouped_and_clicked)

                def playing_stays_playing():
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()
                    page.evaluate('() => document.querySelector("video").play()')
                    hint('05:28').click()
                    page.wait_for_function('() => document.querySelector("video").currentTime >= 328 && document.querySelector("video").currentTime < 331')
                    assert not page.evaluate('() => document.querySelector("video").paused')
                    page.evaluate('() => document.querySelector("video").pause()')

                record('播放中的视频点击跳转后继续播放', playing_stays_playing)

                def native_seek_fallback():
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()
                    page.evaluate('''() => {
                        const v=document.querySelector('video');
                        const original=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
                        Object.defineProperty(v,'currentTime',{get(){return original.get.call(this);},set(){throw new Error('Custom renderer');},configurable:true});
                        document.querySelector('.bpx-player-ctrl-time-seek').addEventListener('keydown', event=>{
                            if(event.key==='Enter'){event.stopImmediatePropagation(); original.set.call(v,event.target.value.split(':').reduce((n,p)=>n*60+Number(p),0));}
                        },true);
                    }''')
                    hint('05:28').click()
                    page.wait_for_function('() => document.querySelector("video").currentTime === 328')
                    assert page.locator('.bpx-player-ctrl-time-seek').input_value() == '05:28'

                record('媒体自定义定位受限时通过原生时间输入框回退跳转', native_seek_fallback)

                def expired_and_invalid():
                    seek(228)
                    rows([{'time':'03:39','text': text} for text in ['596工程','528元','2026年','233','别信527','527不是终点535才是']]
                         + [{'time':'12-04 03:39','text':'528工程'}, {'time':'05:29','text':'527工程'}, {'time':'03:39','text':'1300厂'}])
                    page.wait_for_timeout(400)
                    absent()
                    rows(example)
                    hint('05:28').wait_for()
                    seek(328)
                    absent()

                record('排除日期列、无效数字、过去/越界目标，目标已过后隐藏', expired_and_invalid)

                def overlay_and_dedupe():
                    seek(223)
                    page.evaluate('''() => {
                        const node=document.createElement('div'); node.className='bili-danmaku-x-dm'; node.textContent='528厂';
                        document.querySelector('.bpx-player-row-dm-wrap').appendChild(node);
                    }''')
                    hint('05:28').wait_for()
                    assert '约 03:43' in page.locator('#bpv-danmaku-jump').inner_text()
                    rows([{'time':'03:43','text':'528厂'}, {'time':'03:43','text':'528厂'}])
                    page.wait_for_function("() => document.querySelector('#bpv-danmaku-jump')?.innerText.includes('1 条线索') && !document.querySelector('#bpv-danmaku-jump')?.innerText.includes('约 03:43')")

                record('列表未展开时画面弹幕提供线索，列表精确时间覆盖近似时间且不重复计数', overlay_and_dedupe)

                def ignored():
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()
                    page.locator('#bpv-danmaku-jump').get_by_role('button', name='忽略', exact=True).click()
                    absent()
                    rows(example)
                    page.wait_for_timeout(350)
                    absent()
                    assert page.evaluate('() => document.querySelector("video").currentTime') == 228

                record('忽略线索不会跳转或被同一组弹幕反复唤起', ignored)

                def switches():
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()
                    page.get_by_role('button', name='横屏放大：开', exact=True).click()
                    hint('05:28').wait_for()
                    assert not page.locator('#playerWrap').get_attribute('data-bpv-active')
                    page.get_by_role('button', name='弹幕跳转提示：开', exact=True).click()
                    absent()
                    page.get_by_role('button', name='弹幕跳转提示：关', exact=True).click()
                    hint('05:28').wait_for()
                    page.get_by_role('button', name='播放器优化：开（总开关，Alt+V）', exact=True).click()
                    absent()

                record('独立提示开关正常，关闭横屏放大仍有提示，总开关可关闭全部', switches)

                def stale_route():
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()
                    page.evaluate("() => { window.oldHintButton=document.querySelector('#bpv-danmaku-jump .bpv-jump-primary'); history.pushState(null,'','/list/watchlater/?bvid=changed'); }")
                    absent()
                    page.evaluate('() => window.oldHintButton.click()')
                    assert page.evaluate('() => document.querySelector("video").currentTime') == 228
                    rows([{'time':'03:43','text':'540工程'}])
                    hint('05:40').wait_for()

                record('同页换视频后清理旧列表和旧按钮，新弹幕才产生新提示', stale_route)

                def replaced_media():
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()
                    page.evaluate('''() => {
                        const old=document.querySelector('video'); const next=old.cloneNode(); next.muted=true;
                        Object.defineProperty(next,'videoWidth',{get:()=>640}); Object.defineProperty(next,'videoHeight',{get:()=>360});
                        old.replaceWith(next);
                    }''')
                    page.wait_for_function('() => document.querySelector("video").readyState >= 2')
                    absent()
                    seek(228)
                    page.wait_for_timeout(300)
                    absent()
                    rows([{'time':'03:43','text':'550厂'}])
                    hint('05:50').wait_for()

                record('媒体元素替换后不把旧视频的弹幕用于新视频', replaced_media)

                def placements():
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()
                    assert page.locator('#bpv-danmaku-jump').get_attribute('data-placement') == 'right'
                    # 模拟 B 站右栏继承的 pointer-events:none，卡片按钮仍须可点。
                    page.evaluate("() => { const panel=document.querySelector('#bpv-danmaku-jump'); panel.parentElement.style.pointerEvents='none'; }")
                    hint('05:28').click()
                    page.wait_for_function('() => document.querySelector("video").currentTime === 328')
                    page.get_by_role('button', name='返回 03:48', exact=True).click()
                    page.wait_for_function('() => document.querySelector("video").currentTime === 228')
                    for percent in [100,90,80,70,60]:
                        page.get_by_role('button', name=f'画面高度：{percent}%（点击切换）', exact=True).click()
                    # 本地菜单在文档中，点击时浏览器会滚动；真实油猴菜单不占文档空间。
                    page.get_by_role('button', name='对齐播放器（Alt+Shift+V）', exact=True).click()
                    page.wait_for_function("() => document.querySelector('#bpv-danmaku-jump')?.dataset.placement === 'left'")
                    assert page.evaluate('''() => {
                        const p=document.querySelector('#bpv-danmaku-jump').getBoundingClientRect(); const r=document.getElementById('playerWrap').getBoundingClientRect();
                        return p.left>=0 && p.right<=r.left && p.top>=64;
                    }''')
                    page.screenshot(path=str(ROOT/'tests'/f'danmaku-{entry}.png'))

                record('无左侧留白时使用右栏且能点击，有留白时移到左侧而不遮挡画面', placements)

                def fullscreen():
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()
                    page.evaluate("() => document.querySelector('.bpx-player-container').dataset.screen='web'")
                    absent()
                    page.evaluate("() => document.querySelector('.bpx-player-container').dataset.screen='normal'")
                    hint('05:28').wait_for()

                record('网页全屏隐藏提示，退出后恢复', fullscreen)

                def safe_text():
                    seek(228)
                    rows([{'time':'03:39','text':'528工程<img src=x onerror="alert(1)">'}])
                    hint('05:28').wait_for()
                    assert page.locator('#bpv-danmaku-jump img').count() == 0
                    assert '<img' in page.locator('#bpv-danmaku-jump').inner_text()

                record('弹幕按纯文本展示，不把第三方内容解释为 HTML', safe_text)

                def source_cleared():
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()
                    page.evaluate("() => { const v=document.querySelector('video'); v.removeAttribute('src'); v.load(); }")
                    absent()

                record('视频源清空时立即移除过期提示', source_cleared)

                def list_button():
                    page.evaluate("() => document.querySelector('.bui-collapse-wrap').classList.add('bui-collapse-wrap-folded')")
                    page.get_by_role('button', name='查看弹幕跳转线索', exact=True).click()
                    page.get_by_role('button', name='读取弹幕列表', exact=True).click()
                    assert 'bui-collapse-wrap-folded' not in page.locator('.bui-collapse-wrap').get_attribute('class')
                    seek(228)
                    rows(example)
                    hint('05:28').wait_for()

                record('没有提示时可从菜单打开卡片，并展开原生弹幕列表补充识别', list_button)

                reports.append({'entry':entry,'checks':checks,'errors':errors,'passed':all(item['passed'] for item in checks) and not errors})
                context.close()
        finally:
            browser.close()
    (ROOT/'tests'/'danmaku-browser-results.json').write_text(json.dumps(reports,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps([{'entry':r['entry'],'passed':r['passed'],'checks':len(r['checks']),'errors':r['errors']} for r in reports],ensure_ascii=True))
    return 0 if all(r['passed'] for r in reports) else 1


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--origin',default='http://127.0.0.1:8131')
    raise SystemExit(run(parser.parse_args().origin))
