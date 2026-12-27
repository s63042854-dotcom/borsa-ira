#!/usr/bin/env python3
"""تحديث sarrafat/news.json تلقائياً من موقع سوق العراق للأوراق المالية (isx-iq.net).

- يقرأ قائمتي «الإعلانات» و«الأخبار» من نقطتي methodName=getAnnouncmentStoryList و getNewsStoryList.
- لكل خبر جديد: يجلب صفحة الخبر، ينزّل ملف PDF المرفق، يستخرج نصه (pypdf) ليُعرض داخل التطبيق.
- يحتفظ ببقية الأخبار الموجودة (المصادر الأخرى) ولا يكرر القديمة.
- الصور: شعار سوق العراق الرسمي (news-img/isx-logo.jpg) لأن صفحات السوق إعلانات نصية بلا صور.

يمكن تشغيله يدوياً أو من GitHub Actions (update-news.yml).
"""
import datetime
import html
import io
import json
import os
import re
import subprocess
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON_PATH = os.path.join(BASE, "news.json")
PORTAL = "http://www.isx-iq.net/isxportal/portal/"
SRC = "سوق العراق للأوراق المالية"
MAX_ITEMS = 60
UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/125 Mobile Safari/537.36"


def fetch(url, binary=False, timeout=40):
    r = subprocess.run(["curl", "-s", "-L", "-m", str(timeout), "-A", UA, url],
                       capture_output=True)
    if r.returncode != 0 or not r.stdout:
        return b"" if binary else ""
    return r.stdout if binary else r.stdout.decode("utf-8", "ignore")


def strip_tags(s):
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s))).strip()


ROW_RE = re.compile(
    r'<td class="table-newsdata">\s*(\d{2}/\d{2}/\d{4})\s+(\d{2}:\d{2}).*?'
    r'href="storyDetails\.html\?[^"]*storyId=(\d+)&(?:amp;)?type=(\d+)"[^>]*>(.*?)</a>',
    re.S)


def list_stories(method):
    page = fetch(PORTAL + "storyList.html?methodName=" + method)
    out = []
    for d, t, sid, typ, title in ROW_RE.findall(page):
        dd, mm, yy = d.split("/")
        out.append({
            "id": "isx-" + sid,
            "tag": "ann" if typ == "1" else "mkt",
            "date": f"{yy}-{mm}-{dd}",
            "time": t,
            "title": strip_tags(title),
            "url": f"{PORTAL}storyDetails.html?storyId={sid}&type={typ}",
            "src": SRC,
        })
    return out


def pdf_text(story_url):
    page = fetch(story_url)
    m = re.search(r'href="(/isxportal/files/[^"]+\.pdf)"', page, re.I)
    if not m:
        return "", ""
    link = "http://www.isx-iq.net" + html.unescape(m.group(1))
    raw = fetch(link, binary=True)
    if not raw or not raw.startswith(b"%PDF"):
        return "", link
    try:
        from pypdf import PdfReader
    except ImportError:
        return "", link
    try:
        reader = PdfReader(io.BytesIO(raw))
        txt = "\n".join((p.extract_text() or "") for p in reader.pages[:6])
    except Exception:
        return "", link
    # تنظيف: سطور فارغة متعددة → سطر واحد، وحذف الأسطر القصيرة جداً (ترويسات)
    lines = [re.sub(r"\s+", " ", x).strip() for x in txt.splitlines()]
    lines = [x for x in lines if len(x) > 2]
    out = "\n".join(lines)[:4000]
    # بعض ملفات PDF العربية تُستخرج مشوّهة (خطوط قديمة) — نتجاهلها بدل عرض رموز
    letters = re.sub(r"\s+", "", out)
    if letters:
        arabic = sum(1 for ch in letters if "\u0600" <= ch <= "\u06FF")
        if arabic / len(letters) < 0.35:
            return "", link
    return out, link


def main():
    data = json.load(open(JSON_PATH, encoding="utf-8"))
    items = data.get("items", [])
    have = {i["id"] for i in items}

    fresh = []
    for method in ("getNewsStoryList", "getAnnouncmentStoryList"):
        for s in list_stories(method)[:12]:
            if s["id"] in have:
                continue
            have.add(s["id"])
            body, pdf = pdf_text(s["url"])
            s["body"] = body
            s["summary"] = (body.split("\n")[0][:300] if body else s["title"])
            if pdf:
                s["pdf"] = pdf
            s["image"] = "news-img/isx-logo.jpg"
            s["imageMode"] = "logo"
            fresh.append(s)

    if fresh:
        items = fresh + items
        items.sort(key=lambda i: (i.get("date", ""), i.get("time", "")), reverse=True)
        data["items"] = items[:MAX_ITEMS]
        data["updated"] = datetime.date.today().isoformat()
        open(JSON_PATH, "w", encoding="utf-8").write(
            json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(f"added={len(fresh)} total={len(data.get('items', []))}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
