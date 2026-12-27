#!/usr/bin/env python3
"""جلب صور الأخبار لصفحة أخبار البورصة.

المصادر الرسمية ترفض الطلبات المباشرة (403)، فنستخدم:
  - r.jina.ai لقراءة صفحة الخبر واستخراج رابط الصورة
  - wsrv.nl لتنزيل الصورة (يتجاوز حماية hotlink) وتصغيرها

النتيجة تُحفظ داخل sarrafat/news-img/ وتضاف حقول image و imageMode إلى news.json
(imageMode: photo = صورة الخبر، logo = شعار الجهة).
"""
import json
import os
import re
import subprocess
import urllib.parse

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG_DIR = os.path.join(BASE, "news-img")
JSON_PATH = os.path.join(BASE, "news.json")
SKIP_WORDS = ("logo", "icon", "avatar", "sprite", "placeholder")


def wsrv(src, out, width=800, fit=""):
    q = urllib.parse.quote(src, safe="")
    url = f"https://wsrv.nl/?url={q}&w={width}&output=jpg&q=80{fit}"
    r = subprocess.run(["curl", "-s", "-m", "40", "-o", out, "-w", "%{http_code}", url],
                       capture_output=True, text=True)
    return r.stdout.strip() == "200"


def page_images(page_url):
    r = subprocess.run(["curl", "-s", "-m", "40", "https://r.jina.ai/" + page_url],
                       capture_output=True, text=True)
    return re.findall(r"https?://[^\s)\"']+\.(?:jpg|jpeg|png|webp)", r.stdout, re.I)


if __name__ == "__main__":
    os.makedirs(IMG_DIR, exist_ok=True)
    data = json.load(open(JSON_PATH, encoding="utf-8"))
    for it in data["items"]:
        url = it.get("url")
        if not url or it["id"].startswith("isx-"):
            continue
        cands = [u for u in page_images(url) if not any(w in u.lower() for w in SKIP_WORDS)]
        if not cands:
            continue
        out = os.path.join(IMG_DIR, it["id"] + ".jpg")
        if wsrv(cands[0], out):
            it["image"] = "news-img/" + it["id"] + ".jpg"
            it["imageMode"] = "photo"
            print("ok", it["id"], cands[0][:90])
        else:
            print("fail", it["id"])
    open(JSON_PATH, "w", encoding="utf-8").write(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
