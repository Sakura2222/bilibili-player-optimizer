"""Serve the local browser regression fixture, bound only to loopback."""

import argparse
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path.startswith('/video/') or path.rstrip('/') == '/list/watchlater':
            self.path = '/tests/fixture.html'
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
