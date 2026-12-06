const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../bilibili-portrait-player.user.js'), 'utf8');
const helpers = source.split('// BEGIN TIMELINE HELPERS')[1].split('// END TIMELINE HELPERS')[0];
const api = vm.runInNewContext(
    `${helpers.slice(helpers.indexOf('\n'))}\n({md5Hex, computeWbiMixinKey, signWbiUrl, parseDynamicTimeText, estimateSnowflakeOffset, selectTimelineBookmark})`,
    { TextEncoder, URL },
);

let passed = 0;
const test = (name, run) => {
    run();
    passed += 1;
    console.log(`PASS ${name}`);
};

test('纯 JS MD5 与 Node crypto 在空串、长文本和中文上完全一致', () => {
    const samples = [
        '',
        'abc',
        'message digest',
        'a'.repeat(128),
        'offset=1062941234567890123&platform=web&type=video&wts=1700000000ea1db124af3c7062474693fa704f4ff8',
        '动态时间线跳转测试 · 5天前 · 投稿了视频 🚀',
    ];
    for (const sample of samples) {
        const expected = crypto.createHash('md5').update(sample, 'utf8').digest('hex');
        assert.equal(api.md5Hex(sample), expected, sample);
    }
});

test('WBI MixinKey 与请求参数重签结果符合官方排序和字符过滤规则', () => {
    const img = 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png';
    const sub = 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png';
    assert.equal(api.computeWbiMixinKey(img, sub), 'ea1db124af3c7062474693fa704f4ff8');
    const signed = api.signWbiUrl(
        'https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/all?type=video&offset=999888777666555444&note=a!b(c)*&w_rid=old&wts=1',
        img,
        sub,
        1700000123,
    );
    const parsed = new URL(signed);
    assert.equal(parsed.searchParams.get('wts'), '1700000123');
    const manualQuery = 'note=abc&offset=999888777666555444&type=video&wts=1700000123';
    const expectedRid = crypto.createHash('md5').update(manualQuery + 'ea1db124af3c7062474693fa704f4ff8').digest('hex');
    assert.equal(parsed.searchParams.get('w_rid'), expectedRid);
});

test('解析 B 站动态各种相对时间、绝对日期与“投稿了视频”后缀', () => {
    const now = new Date(2026, 11, 6, 15, 0, 0).getTime(); // 2026-12-06 15:00:00
    const nowSec = Math.floor(now / 1000);
    assert.equal(api.parseDynamicTimeText('刚刚 · 投稿了视频', now), nowSec);
    assert.equal(api.parseDynamicTimeText('15分钟前 · 投稿了视频', now), nowSec - 900);
    assert.equal(api.parseDynamicTimeText('3小时前 · 投稿了视频', now), nowSec - 10800);
    assert.equal(api.parseDynamicTimeText('5天前 · 投稿了视频', now), nowSec - 5 * 86400);
    assert.equal(api.parseDynamicTimeText('编辑于 昨天 18:30', now), Math.floor(new Date(2026, 11, 5, 18, 30, 0).getTime() / 1000));
    assert.equal(api.parseDynamicTimeText('12-01 · 投稿了视频', now), Math.floor(new Date(2026, 11, 1, 12, 0, 0).getTime() / 1000));
    assert.equal(api.parseDynamicTimeText('2025年11月20日 09:05', now), Math.floor(new Date(2025, 10, 20, 9, 5, 0).getTime() / 1000));
    // 跨年回推：1月2日看到 12-30 应算作上一年
    const janNow = new Date(2027, 0, 2, 10, 0, 0).getTime();
    assert.equal(api.parseDynamicTimeText('12-30', janNow), Math.floor(new Date(2026, 11, 30, 12, 0, 0).getTime() / 1000));
});

test('雪花动态 ID 估算与书签游标选择优先落点在目标时间略上方', () => {
    const anchorTs = 1796540000;
    const anchorId = (300_000_000_000n << 22n).toString();
    const targetTs = anchorTs - 5 * 86400;
    const estimated = api.estimateSnowflakeOffset(anchorId, anchorTs, targetTs);
    assert.ok(estimated && BigInt(estimated) < BigInt(anchorId));

    const bookmarks = [
        { id: '1090000000000000000', ts: anchorTs - 1 * 86400 },
        { id: '1080000000000000000', ts: anchorTs - 4.8 * 86400 },
        { id: '1070000000000000000', ts: anchorTs - 6.2 * 86400 },
    ];
    const picked = api.selectTimelineBookmark(bookmarks, targetTs, anchorTs - 3600);
    assert.equal(picked?.id, '1080000000000000000');
});

console.log(`${passed}/${passed} timeline helper checks passed`);
