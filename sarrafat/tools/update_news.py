#!/usr/bin/env python3
"""تحديث sarrafat/news.json تلقائياً من مصادر أخبار حقيقية متعددة (بصور الخبر الأصلية):

1) سكاي نيوز عربية — اقتصاد (RSS + صفحة الخبر).
2) الشرق بلومبرغ — آخر الأخبار الاقتصادية.
3) وكالة الأنباء العراقية (واع) — قسم الاقتصاد.
4) CNBC عربية — آخر الأخبار المالية والاقتصادية (مع أخبار أميركا والعالم).

كل الأخبار تُقرأ صفحتها عبر r.jina.ai، وتُنزّل صورتها عبر wsrv.nl إلى news-img/،
ويُستخرج نص الخبر (body) ليُقرأ داخل التطبيق بدون فتح المتصفح.
لا تُجلب أخبار سوق العراق (إعلاناتها تتكرر) — الأخبار هنا إخبارية اقتصادية فقط.

يحتفظ بالقديم ولا يكرر، ويُشغَّل من مهمة «تحديث أخبار البورصة تلقائياً» أو يدوياً.
"""
import datetime
import hashlib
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

CNBC_SRC = "CNBC عربية"
CNBC_IMG = re.compile(
    r"\[!\[Image \d+: [^\]]*\]\((https://www\.cnbcarabia\.com/_next/image\?url=[^)]+)\)[^\]]*\]"
    r"\((https://www\.cnbcarabia\.com/(\d+)/(\d{4})/(\d{2})/(\d{2})/[^)]+)\)"
    r"\s*\n+\s*####\s*\[(.+?)\]\(", re.S)


def cnbc_new(have, seen_titles, limit=5):
    """CNBC عربية — آخر الأخبار المالية والاقتصادية (عالمية وأميركية وعربية) مع صورها."""
    page = fetch("https://r.jina.ai/https://www.cnbcarabia.com/news", timeout=70)
    out = []
    seen_url = set()
    for img, url, aid, yy, dd, mm, title in CNBC_IMG.findall(page):
        if url in seen_url:
            continue
        seen_url.add(url)
        sid = "cnbc-" + aid
        pic_url = urllib.parse.unquote(urllib.parse.parse_qs(
            urllib.parse.urlparse(img).query).get("url", [""])[0])
        ttl = strip_tags(title)
        if sid in have or norm_title(ttl) in seen_titles or not pic_url:
            continue
        have.add(sid)
        seen_titles.add(norm_title(ttl))
        pic = ""
        fn = sid + ".jpg"
        if wsrv(pic_url, os.path.join(IMG_DIR, fn)):
            pic = "news-img/" + fn
        out.append({
            "id": sid, "tag": "eco",
            "date": f"{yy}-{mm}-{dd}", "time": "",
            "title": ttl, "url": url, "src": CNBC_SRC,
            "summary": ttl, "image": pic, "imageMode": "photo" if pic else "",
        })
        if len(out) >= limit:
            break
    return out


AJ_SRC = "الجزيرة نت"
AJ_URL = re.compile(r"^https?://www\.aljazeera\.net/ebusiness/(\d{4})/(\d{1,2})/(\d{1,2})/")
AJ_IMG = re.compile(r"!\[Image \d+[^\]]*\]\((https://www\.aljazeera\.net/wp-content/uploads/[^)]+)\)")


def aljazeera_new(have, seen_titles, limit=4):
    """الجزيرة نت — اقتصاد (تحليلات وتقارير اقتصادية مهمة) مع صورها."""
    page = fetch("https://r.jina.ai/https://www.aljazeera.net/ebusiness", timeout=70)
    heads = list(re.finditer(r"###\s+\[(.+?)\]\((https?://[^)]+)\)", page))
    out = []
    for n, h in enumerate(heads):
        title, url = strip_tags(h.group(1)), h.group(2)
        m = AJ_URL.match(url)
        if not m or "فيديو" in title:
            continue
        end = heads[n + 1].start() if n + 1 < len(heads) else len(page)
        chunk = page[h.end():end]
        im = AJ_IMG.search(chunk)
        if not im:
            prev = page[max(0, h.start() - 700):h.start()]
            im = AJ_IMG.search(prev)
        if not im:
            continue
        sid = "aj-" + hashlib.md5(url.encode("utf-8")).hexdigest()[:10]
        if sid in have or norm_title(title) in seen_titles:
            continue
        have.add(sid)
        seen_titles.add(norm_title(title))
        pic = ""
        fn = sid + ".jpg"
        if wsrv(im.group(1).split("?")[0], os.path.join(IMG_DIR, fn)):
            pic = "news-img/" + fn
        out.append({
            "id": sid, "tag": "eco",
            "date": f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}", "time": "",
            "title": title, "url": url, "src": AJ_SRC,
            "summary": title, "image": pic, "imageMode": "photo" if pic else "",
        })
        if len(out) >= limit:
            break
    return out


# كلمات تجعل الخبر مهماً للعراقي (الدولار، النفط، الذهب، الاقتصاد العراقي، الفائدة الأميركية)
IMPORTANT = {
    3: ("الدينار", "سعر الدولار", "الدولار في", "العراق", "بغداد", "أربيل", "البصرة",
        "الكهرباء", "الموازنة", "النفط", "أوبك", "أوبك+", "خام البصرة", "الغاز"),
    2: ("الذهب", "الفدرالي", "الفائدة", "التضخم", "الأسهم", "البورصة", "الأسواق",
        "الصين", "أميركا", "واشنطن", "اليورو", "البيتكوين", "الطيران"),
    1: ("اقتصاد", "استثمار", "شركة", "الطاقة", "تجارة", "الأسعار"),
}


def score_item(it):
    t = str(it.get("title", ""))
    if it.get("tag") in ("fx", "irq"):
        return 6 if it.get("tag") == "fx" else 5
    sc = 0
    for k, words in IMPORTANT.items():
        if any(w in t for w in words):
            sc = max(sc, k)
    return sc


IRAQ_WORDS = ("العراق", "العراقي", "بغداد", "أربيل", "البصرة", "النجف", "كربلاء", "الموصل",
              "الكهرباء", "الموازنة", "الدينار", "الحشد", "الإقليم", "كردستان")


def retag(it):
    """وسم الخبر: الدولار أولاً، ثم أخبار العراق، وإلا اقتصاد عالمي."""
    t = str(it.get("title", ""))
    if any(w in t for w in ("الدينار", "سعر الدولار", "الدولار")):
        it["tag"] = "fx"
    elif any(w in t for w in IRAQ_WORDS):
        it["tag"] = "irq"
    elif it.get("tag") not in ("ann", "mkt", "reg"):
        it["tag"] = "eco"
    return it


STOP_LINES = ("تابعونا على منصات", "الأكثر قراءة", "الأكثر تداولاً", "أخبار ذات صلة",
              "اقرأ أيضاً", "اقرأ أيضا", "مواضيع ذات صلة", "العلامات")


def article_text(url, title=""):
    """نص الخبر الكامل من صفحة المصدر (عبر r.jina.ai) ليُقرأ داخل التطبيق."""
    page = fetch("https://r.jina.ai/" + url, timeout=70)
    if not page:
        return ""
    page = page.split("Markdown Content:", 1)[-1]
    paras, started = [], False
    for raw in page.splitlines():
        ln = raw.strip()
        if not ln:
            continue
        if any(k in ln for k in STOP_LINES):
            if started:
                break
            continue
        if ln.startswith(("*", "#", "!", "[", "|", "-", ">")) or "](" in ln:
            continue
        if "نشر" in ln and "2026" in ln and len(ln) < 80:
            continue
        txt = strip_tags(ln)
        if len(txt) < 45:
            continue
        ar = sum(1 for ch in txt if "\u0600" <= ch <= "\u06FF")
        if ar / max(1, len(txt)) < 0.5:
            continue
        if norm_title(txt)[:40] == norm_title(title)[:40]:
            started = True
            continue
        started = True
        paras.append(txt)
        if sum(len(x) for x in paras) > 1400:
            break
    return "\n".join(paras)[:1800]


def main():
    os.makedirs(IMG_DIR, exist_ok=True)
    data = json.load(open(JSON_PATH, encoding="utf-8"))
    items = [i for i in data.get("items", []) if not str(i.get("id", "")).startswith("isx-")]
    have = {i["id"] for i in items}
    seen_titles = {norm_title(i.get("title")) for i in items}

    fresh = []
    fresh += sky_new(have, seen_titles, limit=5)
    fresh += asharq_new(have, seen_titles, limit=4)
    fresh += ina_new(have, seen_titles, limit=6)
    fresh += cnbc_new(have, seen_titles, limit=5)
    fresh += aljazeera_new(have, seen_titles, limit=4)
    fresh = [retag(i) for i in fresh]

    # نص الخبر الكامل للجديد فقط (أول 8 أخبار) — يُقرأ داخل التطبيق
    for it in fresh[:8]:
        if not it.get("body"):
            it["body"] = article_text(it.get("url", ""), it.get("title", ""))

    items = [retag(i) for i in items]
    if fresh:
        items = fresh + items
        items.sort(key=lambda i: (i.get("date", ""), score_item(i), i.get("time", "")),
                   reverse=True)
        data["items"] = items[:MAX_ITEMS]
    else:
        data["items"] = items
    data["updated"] = datetime.date.today().isoformat()
    open(JSON_PATH, "w", encoding="utf-8").write(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(f"added={len(fresh)} total={len(data.get('items', []))}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
