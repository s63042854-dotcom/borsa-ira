#!/usr/bin/env python3
"""تحديث sarrafat/news.json تلقائياً:

1) سوق العراق للأوراق المالية (isx-iq.net): قائمتا الإعلانات والأخبار الرسميتان، مع تنزيل
   PDF كل إعلان واستخراج نصه (pypdf) وتجاهل الملفات المشوّهة. غلافها شعار السوق.
2) سكاي نيوز عربية — اقتصاد (RSS): آخر الأخبار الاقتصادية مع صورها الحقيقية
   (تُقرأ الصفحة عبر r.jina.ai وتُنزّل الصورة عبر wsrv.nl إلى news-img/).

يحتفظ بالقديم ولا يكرر، ويُشغَّل من مهمة «تحديث أخبار البورصة تلقائياً» أو يدوياً.
"""
import datetime
import html
import io
import json
import os
import re
import subprocess
import sys
import urllib.parse

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG_DIR = os.path.join(BASE, "news-img")
JSON_PATH = os.path.join(BASE, "news.json")
PORTAL = "http://www.isx-iq.net/isxportal/portal/"
SRC = "سوق العراق للأوراق المالية"
SKY_RSS = "https://www.skynewsarabia.com/rss/business.xml"
SKY_SRC = "سكاي نيوز عربية"
MAX_ITEMS = 60
UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/125 Mobile Safari/537.36"
DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
SKY_IMG_RE = re.compile(
    r"https://images\.skynewsarabia\.com/images/[^\s\)\"']+?\.(?:jpg|jpeg|png|webp)", re.I)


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


def wsrv(src, out, width=800):
    q = urllib.parse.quote(src, safe="")
    url = f"https://wsrv.nl/?url={q}&w={width}&output=jpg&q=80"
    r = subprocess.run(["curl", "-s", "-L", "-m", "60", "-o", out, "-w", "%{http_code}", url],
                       capture_output=True, text=True)
    return r.stdout.strip() == "200"


def sky_new(have, seen_titles, limit=6):
    """أخبار اقتصاد سكاي نيوز عربية مع صورها الحقيقية."""
    page = fetch("https://r.jina.ai/" + SKY_RSS, timeout=70)
    rows = re.findall(
        r"###\s+\[(.+?)\]\((https?://www\.skynewsarabia\.com/business/[^)]+)\)\s*\n+\s*([^\n\[]+)",
        page)
    out = []
    for title, url, summ in rows:
        m = re.search(r"/business/(\d+)-", url)
        if not m:
            continue
        sid = "sky-" + m.group(1)
        if sid in have or norm_title(title) in seen_titles:
            continue
        have.add(sid)
        seen_titles.add(norm_title(title))
        art = fetch("https://r.jina.ai/" + url, timeout=70)
        pm = re.search(r"Published Time:\s*([0-9٠-٩]{4})-([0-9٠-٩]{2})-([0-9٠-٩]{2})T([0-9٠-٩]{2}):([0-9٠-٩]{2})", art)
        if pm:
            g = [x.translate(DIGITS) for x in pm.groups()]
            date, time_ = f"{g[0]}-{g[1]}-{g[2]}", f"{g[3]}:{g[4]}"
        else:
            date, time_ = datetime.date.today().isoformat(), ""
        img = ""
        im = SKY_IMG_RE.search(art)
        if im:
            fn = sid + ".jpg"
            if wsrv(im.group(0), os.path.join(IMG_DIR, fn)):
                img = "news-img/" + fn
        out.append({
            "id": sid,
            "tag": "eco",
            "date": date,
            "time": time_,
            "title": strip_tags(title),
            "url": url,
            "src": SKY_SRC,
            "summary": strip_tags(summ)[:400],
            "image": img,
            "imageMode": "photo" if img else "",
        })
        if len(out) >= limit:
            break
    return out


def norm_title(t):
    t = re.sub(r"[\u064B-\u0652]", "", str(t or ""))
    t = t.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    return re.sub(r"\s+", " ", t).strip()


AR_MONTHS = {"يناير": 1, "فبراير": 2, "مارس": 3, "أبريل": 4, "ابريل": 4, "مايو": 5, "يونيو": 6,
             "يونية": 6, "يوليو": 7, "أغسطس": 8, "اغسطس": 8, "سبتمبر": 9, "أكتوبر": 10,
             "اكتوبر": 10, "نوفمبر": 11, "ديسمبر": 12}


def asharq_new(have, seen_titles, limit=4):
    """الشرق بلومبرغ — آخر الأخبار الاقتصادية مع صورها."""
    page = fetch("https://r.jina.ai/https://www.asharqbusiness.com/latest-news/", timeout=70)
    rows = re.findall(
        r"(\d{1,2})\s+(\S+)\s+(\d{4})\s+(\d{2}):(\d{2})\s*\n+\s*\[(.+?)\]\((https://asharqbusiness\.com/[^)]+)\)"
        r"\s*\n+\s*\[!\[Image \d+: (.+?)\]\((https://assets\.asharqbusiness\.com/[^)]+)\)",
        page, re.S)
    out = []
    for dd, mon, yy, hh, mm, txt, url, alt, img in rows:
        m = re.search(r"/(\d+)/", url)
        if not m or mon not in AR_MONTHS:
            continue
        sid = "ash-" + m.group(1)
        title = strip_tags(alt)
        if sid in have or norm_title(title) in seen_titles:
            continue
        have.add(sid)
        seen_titles.add(norm_title(title))
        summ = strip_tags(txt).replace("المزيد", "").strip()
        pic = ""
        fn = sid + ".jpg"
        if wsrv(img, os.path.join(IMG_DIR, fn)):
            pic = "news-img/" + fn
        out.append({
            "id": sid, "tag": "eco",
            "date": f"{yy}-{AR_MONTHS[mon]:02d}-{int(dd):02d}", "time": f"{hh}:{mm}",
            "title": title, "url": url, "src": "الشرق بلومبرغ",
            "summary": summ[:400],
            "image": pic, "imageMode": "photo" if pic else "",
        })
        if len(out) >= limit:
            break
    return out


def ina_new(have, seen_titles, limit=4):
    """وكالة الأنباء العراقية (واع) — قسم الاقتصاد مع صور الأخبار."""
    page = fetch("https://r.jina.ai/https://ina.iq/ar/economie/", timeout=70)
    out = []
    today = datetime.date.today()
    for b in re.split(r"(?=!\[Image \d+:)", page):
        im = re.match(r"!\[Image \d+: (.+?)\]\((https://ina\.iq/uploads/[^)]+)\)", b)
        lk = re.search(r"\]\((https://ina\.iq/ar/economie/[^)\s]+)", b)
        tm = re.search(r"(\d{2}):(\d{2})\]\(", b)
        if not (im and lk and tm):
            continue
        m = re.search(r"/(\d+)-", lk.group(1))
        if not m:
            continue
        sid = "ina-" + m.group(1)
        title = strip_tags(im.group(1))
        if sid in have or norm_title(title) in seen_titles:
            continue
        head = b[:tm.start()]
        dm = re.search(r"(\d{2})-(\d{2})-(\d{4})", head)
        if dm and 2025 <= int(dm.group(3)) <= 2027:
            date = f"{dm.group(3)}-{dm.group(2)}-{dm.group(1)}"
        elif dm:
            date = today.isoformat()
        elif "أمس" in head:
            date = (today - datetime.timedelta(days=1)).isoformat()
        else:
            date = today.isoformat()
        have.add(sid)
        seen_titles.add(norm_title(title))
        pic = ""
        fn = sid + ".jpg"
        if wsrv(im.group(2), os.path.join(IMG_DIR, fn)):
            pic = "news-img/" + fn
        out.append({
            "id": sid, "tag": "eco",
            "date": date, "time": f"{tm.group(1)}:{tm.group(2)}",
            "title": title, "url": lk.group(1), "src": "وكالة الأنباء العراقية (واع)",
            "summary": title, "image": pic, "imageMode": "photo" if pic else "",
        })
        if len(out) >= limit:
            break
    return out

def main():
    os.makedirs(IMG_DIR, exist_ok=True)
    data = json.load(open(JSON_PATH, encoding="utf-8"))
    items = data.get("items", [])
    # إزالة الشعار المكرر من أخبار السوق (كلها نفس الصورة) — الغلاف يصير مصمماً لكل خبر
    for i in items:
        if str(i.get("id", "")).startswith("isx-") and i.get("imageMode") == "logo":
            i.pop("image", None)
            i.pop("imageMode", None)
    have = {i["id"] for i in items}
    seen_titles = {norm_title(i.get("title")) for i in items}

    fresh = []
    for method in ("getNewsStoryList", "getAnnouncmentStoryList"):
        for s in list_stories(method)[:12]:
            if s["id"] in have:
                continue
            if norm_title(s["title"]) in seen_titles:
                continue
            have.add(s["id"])
            seen_titles.add(norm_title(s["title"]))
            body, pdf = pdf_text(s["url"])
            s["body"] = body
            s["summary"] = (body.split("\n")[0][:300] if body else s["title"])
            if pdf:
                s["pdf"] = pdf
            fresh.append(s)

    fresh += sky_new(have, seen_titles, limit=6)
    fresh += asharq_new(have, seen_titles, limit=4)
    fresh += ina_new(have, seen_titles, limit=4)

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
