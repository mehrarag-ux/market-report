"""The dashboard on your own computer, chat included: python serve.py, then open http://localhost:8060"""
import os, sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from dotenv import load_dotenv

HERE = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(HERE, ".env"))
sys.path.insert(0, os.path.join(HERE, "..", "api"))
import ask


class Handler(SimpleHTTPRequestHandler):
    reply = ask.handler.reply

    def do_POST(self):
        ask.handler.do_POST(self) if self.path == "/api/ask" else self.reply(404, {"error": "not found"})

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


class Server(ThreadingHTTPServer):
    request_queue_size = 64


if __name__ == "__main__":
    Server(("127.0.0.1", 8060), partial(Handler, directory=os.path.join(HERE, "..", "frontend"))).serve_forever()
