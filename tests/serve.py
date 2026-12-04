"""Serve the local browser regression fixture, bound only to loopback."""

import argparse
import json
import io
import re
import wave
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

ROOT = Path(__file__).resolve().parents[1]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == '/tests/seekable.wav':
            # 可精确跳转的 12 分钟静音媒体，用原生 video.currentTime 验证点击行为。
            output = io.BytesIO()
            with wave.open(output, 'wb') as audio:
                audio.setnchannels(1)
                audio.setsampwidth(1)
                audio.setframerate(8000)
                audio.writeframes(b'\x80' * (8000 * 720))
            data = output.getvalue()
            start, end = 0, len(data) - 1
            requested = re.fullmatch(r'bytes=(\d+)-(\d*)', self.headers.get('Range', ''))
            if requested:
                start = int(requested.group(1))
                end = min(end, int(requested.group(2))) if requested.group(2) else end
                if start > end:
                    self.send_error(416)
                    return
            self.send_response(206 if requested else 200)
            self.send_header('Content-Type', 'audio/wav')
            self.send_header('Accept-Ranges', 'bytes')
            if requested:
                self.send_header('Content-Range', f'bytes {start}-{end}/{len(data)}')
            self.send_header('Content-Length', str(end - start + 1))
            self.end_headers()
            try:
                self.wfile.write(data[start:end + 1])
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass  # 浏览器可能在定位后主动取消上一段媒体请求。
            return
        if path.startswith('/video/') or path.rstrip('/') == '/list/watchlater':
            self.path = '/tests/danmaku-fixture.html' if 'danmaku-test' in parse_qs(urlsplit(self.path).query) else '/tests/fixture.html'
        return super().do_GET()

    def do_POST(self):
        if self.path != '/test-results':
            self.send_error(404)
            return
        length = int(self.headers.get('Content-Length', '0'))
        if not 0 < length < 100_000:
            self.send_error(400)
            return
        report = json.loads(self.rfile.read(length))
        width = int(report['dimensions']['viewport']['width'])
        height = int(report['dimensions']['viewport']['height'])
        entry_suffix = '-watchlater' if report.get('entry') == 'watchlater' else ''
        output = ROOT / 'tests' / f'results-{width}x{height}{entry_suffix}.json'
        output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
        self.send_response(204)
        self.end_headers()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8123)
    args = parser.parse_args()
    print(f'Fixture: http://127.0.0.1:{args.port}/video/fixture?test=1', flush=True)
    ThreadingHTTPServer(('127.0.0.1', args.port), Handler).serve_forever()
