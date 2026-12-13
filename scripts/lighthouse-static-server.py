"""Local Lighthouse server with normal HTTP gzip negotiation, no external access."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit
import gzip, io, os, subprocess
from functools import lru_cache

@lru_cache(maxsize=32)
def compressed(path, mtime):
    return gzip.compress(Path(path).read_bytes(), compresslevel=6, mtime=0)

class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def do_GET(self):
        if urlsplit(self.path).path == '/api/home-feed':
            feed = os.environ.get('KOMI_LH_FEED_PATH')
            if not feed:
                self.send_error(404)
                return
            is_gzip = 'gzip' in self.headers.get('Accept-Encoding', '').lower()
            data = compressed(feed, Path(feed).stat().st_mtime_ns) if is_gzip else Path(feed).read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            if is_gzip:
                self.send_header('Content-Encoding', 'gzip')
                self.send_header('Vary', 'Accept-Encoding')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if urlsplit(self.path).path == '/catalog':
            catalog = os.environ.get('KOMI_LH_CATALOG_PATH')
            if not catalog or not Path(catalog).is_file():
                self.send_error(503)
                return
            is_gzip = 'gzip' in self.headers.get('Accept-Encoding', '').lower()
            data = compressed(catalog, Path(catalog).stat().st_mtime_ns) if is_gzip else Path(catalog).read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            if is_gzip:
                self.send_header('Content-Encoding', 'gzip')
                self.send_header('Vary', 'Accept-Encoding')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if urlsplit(self.path).path == '/' and HOME_HTML:
            is_gzip = 'gzip' in self.headers.get('Accept-Encoding', '').lower()
            data = HOME_GZIP if is_gzip else HOME_HTML
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            if is_gzip:
                self.send_header('Content-Encoding', 'gzip')
                self.send_header('Vary', 'Accept-Encoding')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()

    def send_head(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            path = os.path.join(path, 'index.html')
        if (os.path.isfile(path) and Path(path).suffix in {'.css','.js','.html','.svg','.json','.txt'}
            and 'gzip' in self.headers.get('Accept-Encoding','').lower()):
            stat = os.stat(path)
            data = compressed(path,stat.st_mtime_ns)
            self.send_response(200)
            self.send_header('Content-Type', self.guess_type(path))
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Content-Encoding','gzip')
            self.send_header('Vary','Accept-Encoding')
            self.end_headers()
            return io.BytesIO(data)
        return super().send_head()

HOME_HTML = b''
HOME_GZIP = b''
if __name__ == '__main__':
    HOME_HTML = subprocess.check_output(['node', 'api/home.js'])
    HOME_GZIP = gzip.compress(HOME_HTML, compresslevel=6, mtime=0)
    ThreadingHTTPServer(('127.0.0.1',8765),Handler).serve_forever()
