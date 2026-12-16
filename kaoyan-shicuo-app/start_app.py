import http.server
import socketserver
import webbrowser
from pathlib import Path

PORT = 8766
WWW_DIR = Path(__file__).resolve().parent / "www"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WWW_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("0.0.0.0", PORT), QuietHandler) as httpd:
        url = f"http://localhost:{PORT}"
        print(f"考研拾错本地预览已启动：{url}")
        try:
            webbrowser.open(url)
        except Exception:
            pass
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n已停止预览。")
