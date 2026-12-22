"""Checks candidate Wikipedia titles before they go into a catalogue.

Prints redirects, missing pages and Wikidata items without coordinates (P625),
which is where the importer reads coordinates from.

    python3 scripts/check-titles.py titles.txt
"""

import json
import sys
import urllib.parse
import urllib.request

contact = next(
    (l.split("=", 1)[1].strip() for l in open(".env.local") if l.startswith("WIKIMEDIA_CONTACT=")),
    "",
)
headers = {"User-Agent": f"ATLAS/0.1 (title check; {contact})"}
titles = [t.strip() for t in open(sys.argv[1]) if t.strip() and not t.startswith("#")]


def get(url, params):
    req = urllib.request.Request(url + "?" + urllib.parse.urlencode(params), headers=headers)
    return json.load(urllib.request.urlopen(req))


for i in range(0, len(titles), 50):
    data = get(
        "https://en.wikipedia.org/w/api.php",
        {
            "action": "query",
            "format": "json",
            "redirects": 1,
            "prop": "pageprops",
            "ppprop": "wikibase_item",
            "titles": "|".join(titles[i : i + 50]),
        },
    )["query"]
    for r in data.get("normalized", []):
        print(f"NORMALIZED {r['from']!r} -> {r['to']!r}")
    for r in data.get("redirects", []):
        print(f"REDIRECT   {r['from']!r} -> {r['to']!r}")
    qids = {}
    for p in data["pages"].values():
        if "missing" in p:
            print(f"MISSING    {p['title']!r}")
        elif "wikibase_item" not in p.get("pageprops", {}):
            print(f"NO ITEM    {p['title']!r}")
        else:
            qids[p["pageprops"]["wikibase_item"]] = p["title"]
    if not qids:
        continue
    entities = get(
        "https://www.wikidata.org/w/api.php",
        {"action": "wbgetentities", "format": "json", "props": "claims", "ids": "|".join(qids)},
    )["entities"]
    for qid, title in qids.items():
        claims = entities.get(qid, {}).get("claims", {}).get("P625")
        if not claims:
            print(f"NO COORDS  {title!r} {qid}")
            continue
        v = claims[0]["mainsnak"].get("datavalue", {}).get("value", {})
        print(f"ok         {title!r} {qid} {v.get('latitude', 0):.4f},{v.get('longitude', 0):.4f}")
