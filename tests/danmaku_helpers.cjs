const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../bilibili-portrait-player.user.js'), 'utf8');
const helpers = source.split('// BEGIN DANMAKU TIME HELPERS')[1].split('// END DANMAKU TIME HELPERS')[0];
const api = vm.runInNewContext(`${helpers.slice(helpers.indexOf('\n'))}\n({parseDanmakuClock, formatDanmakuTime, parseDanmakuHint, groupDanmakuHints})`);
let passed = 0;
const test = (name, run) => { run(); passed++; console.log(`PASS ${name}`); };

test('527 / 工程 / 厂 / 全角均解释成分秒', () => {
    for (const text of ['527', '527工程是很不错的计划', '527工程是辆好车', '你是谁？请支持525工程', '５２８厂']) {
        const hint = api.parseDanmakuHint(text, 226, 673);
        assert.ok(hint, text);
        assert.equal(hint.target, text.includes('525') ? 325 : text.includes('５２８') ? 328 : 327);
    }
});
test('标准时间和中文分秒', () => {
    for (const text of ['05:27', '空降5:27', '广告结束5分27秒']) assert.equal(api.parseDanmakuHint(text, 220, 673)?.target, 327);
    assert.equal(api.parseDanmakuClock('1:05:27'), 3927);
    assert.equal(api.formatDanmakuTime(3927), '1:05:27');
});
test('不同时间列不能混用：日期不是播放进度', () => {
    assert.equal(api.parseDanmakuClock('12-04 10:32'), null);
    assert.equal(api.parseDanmakuClock('03:39'), 219);
});
test('非法秒数、价格、年份、型号和常见刷屏数字被忽略', () => {
    for (const text of ['596工程', '666', '233', '520', '2026年', '528元', '广告528.5元', 'RTX4090', '售价527', 'BV1527', '114514', '0:67', '5:271']) {
        assert.equal(api.parseDanmakuHint(text, 1, 7200), null, text);
    }
});
test('不接受已经过去的、过远的、超过视频长度的目标', () => {
    assert.equal(api.parseDanmakuHint('527工程', 328, 673), null);
    assert.equal(api.parseDanmakuHint('1527工程', 219, 2000), null);
    assert.equal(api.parseDanmakuHint('1120厂', 219, 673), null);
    assert.equal(api.parseDanmakuHint('527', 219, Infinity), null);
});
test('否定信息和多个矛盾时间不作为跳转建议', () => {
    for (const text of ['别信527工程', '不要跳528', '527不对，应该535', '527工程或者628厂']) assert.equal(api.parseDanmakuHint(text, 220, 673), null);
});
test('用户例子在03:48聚合成05:28建议并保留两条证据', () => {
    const records = [api.parseDanmakuHint('528工程', 219, 673), api.parseDanmakuHint('527工程是很不错的计划', 226, 673)];
    const groups = api.groupDanmakuHints(records, 228, 673);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].target, 328);
    assert.equal(groups[0].records.length, 2);
});
test('真实视频525工程和528厂聚合，时间差超过5秒则分开', () => {
    const records = [api.parseDanmakuHint('528厂', 223, 673), api.parseDanmakuHint('你是谁？请支持525工程', 226, 673)];
    assert.equal(api.groupDanmakuHints(records, 228, 673)[0].target, 328);
    records.push(api.parseDanmakuHint('广告结束5:40', 227, 673));
    assert.equal(api.groupDanmakuHints(records, 228, 673).length, 2);
});
test('提示只在相关播放时间附近出现，过期后消失', () => {
    const records = [api.parseDanmakuHint('528厂', 223, 673)];
    assert.equal(api.groupDanmakuHints(records, 20, 673).length, 0);
    assert.equal(api.groupDanmakuHints(records, 228, 673).length, 1);
    assert.equal(api.groupDanmakuHints(records, 328, 673).length, 0);
});
console.log(`${passed}/${passed} helper checks passed`);
