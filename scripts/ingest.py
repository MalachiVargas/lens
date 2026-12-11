"""Build the Lens graph with networkx and load it into Supabase.

Sources:
  - jeffreylancaster/game-of-thrones (structured show data: family, kills, deaths per episode)
  - Game of Thrones Fandom wiki (CC BY-SA): infobox parent qualifiers + passages (show + "In the books")
"""
import json, os, re, sys, html
import requests
import networkx as nx

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env = dict(l.strip().split("=", 1) for l in open(os.path.join(ROOT, ".env.local")) if "=" in l)
URL, KEY = env["NEXT_PUBLIC_SUPABASE_URL"], env["SUPABASE_SERVICE_ROLE_KEY"]
H = {"apikey": KEY, "Authorization": "Bearer " + KEY, "Content-Type": "application/json", "Prefer": "return=minimal"}
UA = {"User-Agent": "lens-hackathon-demo/0.1"}
LAN = "https://raw.githubusercontent.com/jeffreylancaster/game-of-thrones/master/data/"
FANDOM = "https://gameofthrones.fandom.com/api.php"

KEY_CHARS = [
    "Jon Snow", "Eddard Stark", "Catelyn Stark", "Robb Stark", "Sansa Stark", "Arya Stark", "Bran Stark",
    "Rickon Stark", "Lyanna Stark", "Rhaegar Targaryen", "Daenerys Targaryen", "Viserys Targaryen",
    "Aerys II Targaryen", "Robert Baratheon", "Cersei Lannister", "Jaime Lannister", "Tyrion Lannister",
    "Tywin Lannister", "Joffrey Baratheon", "Tommen Baratheon", "Myrcella Baratheon", "Stannis Baratheon",
    "Theon Greyjoy", "Ramsay Bolton", "Roose Bolton", "Petyr Baelish", "Olenna Tyrell", "Margaery Tyrell",
    "Oberyn Martell", "Night King", "Hodor", "Sandor Clegane", "Gregor Clegane", "Brienne of Tarth",
    "Samwell Tarly", "Melisandre", "Khal Drogo", "Jorah Mormont", "Walder Frey", "Ygritte", "Shireen Baratheon",
    "Varys", "Bronn", "Davos Seaworth", "Missandei", "Lady Stoneheart",
]

def slug(name): return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")

def clean_wiki(t):
    t = re.sub(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", t, flags=re.S)
    for _ in range(4): t = re.sub(r"\{\{[^{}]*\}\}", "", t)
    t = re.sub(r"\[\[(?:File|Image):[^\]]*\]\]", "", t)
    t = re.sub(r"\[\[[^\]|]*\|([^\]]*)\]\]", r"\1", t)
    t = re.sub(r"\[\[([^\]]*)\]\]", r"\1", t)
    t = re.sub(r"'{2,}", "", t)
    t = re.sub(r"<[^>]+>", "", t)
    t = html.unescape(t)
    return re.sub(r"\n{2,}", "\n\n", t).strip()

def fandom(page, **kw):
    r = requests.get(FANDOM, params=dict(action="parse", page=page, format="json", redirects=1, **kw), headers=UA, timeout=30)
    return r.json().get("parse", {})

def main():
    G = nx.MultiDiGraph()
    chars = requests.get(LAN + "characters.json", timeout=60).json()["characters"]
    eps = requests.get(LAN + "episodes.json", timeout=60).json()["episodes"]

    for c in chars:
        n = c["characterName"]
        house = c.get("houseName"); house = house[0] if isinstance(house, list) else house
        G.add_node(slug(n), name=n, house=house, aliases=[c["nickname"]] if c.get("nickname") else [], canon="show")
    def ensure(n):
        if slug(n) not in G: G.add_node(slug(n), name=n, house=None, aliases=[], canon="show")
        return slug(n)
    for c in chars:
        s = slug(c["characterName"])
        for p in c.get("parents", []): G.add_edge(ensure(p), s, type="PARENT_OF", qualifier=None, source="lancaster", evidence="characters.json: parents")
        for x in c.get("siblings", []): G.add_edge(s, ensure(x), type="SIBLING_OF", qualifier=None, source="lancaster", evidence="characters.json: siblings")
        for x in c.get("marriedEngaged", []): G.add_edge(s, ensure(x), type="MARRIED_OR_ENGAGED", qualifier=None, source="lancaster", evidence="characters.json: marriedEngaged")

    # Deaths come from the episode timeline (first alive:false event), not the character file.
    for ep in eps:
        for sc in ep["scenes"]:
            if sc.get("flashback") or sc.get("greensight"): continue
            for ch in sc.get("characters", []):
                if ch.get("alive") is False:
                    s = ensure(ch["name"]); nd = G.nodes[s]
                    if nd.get("died_season"): continue
                    nd.update(died_season=ep["seasonNum"], died_episode=ep["episodeNum"], death_manner=ch.get("mannerOfDeath"))
                    for k in ch.get("killedBy") or []:
                        G.add_edge(ensure(k), s, type="KILLED", qualifier=ch.get("mannerOfDeath"), source="lancaster",
                                   evidence="S%dE%d \"%s\": %s" % (ep["seasonNum"], ep["episodeNum"], ep["episodeTitle"], ch.get("mannerOfDeath") or "killed"))

    passages = []
    for n in KEY_CHARS:
        p0 = fandom(n.replace(" ", "_"), prop="wikitext", section=0)
        wt = p0.get("wikitext", {}).get("*", "")
        title = p0.get("title", n)
        url = "https://gameofthrones.fandom.com/wiki/" + title.replace(" ", "_")
        if not wt: print("skip", n); continue
        s = ensure(n if n != "Lady Stoneheart" else title)
        # Infobox parents with qualifiers (biological / legal / adoptive) override the noisy structured data.
        for role in ("Father", "Mother"):
            m = re.search(r"^\|\s*%s\s*=(.*)$" % role, wt, re.M)
            if not m: continue
            for part in m.group(1).split("<br>"):
                who = re.search(r"\[\[([^\]|]+)", part)
                if not who: continue
                q = re.search(r"\{\{C\|([a-z ]+)\}\}", part)
                q = q.group(1) if q else "biological"
                ref = re.search(r"\{\{Ref\|(GOT\d+)\}\}", part)
                par = ensure(clean_wiki(who.group(1)).split(" I ")[0] if "Robert" in who.group(1) else clean_wiki(who.group(1)))
                for k, e in list(G.get_edge_data(par, s, default={}).items()):
                    if e["type"] == "PARENT_OF": G.remove_edge(par, s, key=k)
                G.add_edge(par, s, type="PARENT_OF", qualifier=q, source="fandom",
                           evidence="Fandom infobox %s: %s (%s)%s" % (role, G.nodes[par]["name"], q, (" cited " + ref.group(1)) if ref else ""))
        aka = re.search(r"^\|\s*AKA\s*=(.*)$", wt, re.M)
        if aka:
            G.nodes[s]["aliases"] = sorted(set(G.nodes[s].get("aliases", []) + [a for a in (clean_wiki(x).strip() for x in aka.group(1).split("<br>")) if a]))
        intro = clean_wiki(re.sub(r"^\{\{(?:[^{}]|\{\{[^{}]*\}\})*\}\}", "", wt.split("}}\n'''", 1)[-1] if "}}\n'''" in wt else wt, flags=re.S))
        passages.append(dict(node_id=s, title=title, section="Overview", canon="show", url=url, body=intro[:3000]))
        secs = fandom(title.replace(" ", "_"), prop="sections").get("sections", [])
        for sec in secs:
            if sec["line"].lower().startswith("in the books"):
                bt = fandom(title.replace(" ", "_"), prop="wikitext", section=sec["index"]).get("wikitext", {}).get("*", "")
                body = clean_wiki(bt)
                if len(body) > 80:
                    passages.append(dict(node_id=s, title=title, section="In the books", canon="book", url=url + "#In_the_books", body=body[:4000]))
        print("ok", title, len(passages))

    # Lady Stoneheart: book-only node, so the Show lens can refuse her.
    G.add_node("lady_stoneheart", name="Lady Stoneheart", house="Stark", aliases=["Catelyn Stark (undead)"], canon="book")

    # Keep only the connected neighbourhood around key characters so the demo graph is readable.
    keep = set()
    for n in KEY_CHARS:
        if slug(n) in G: keep |= {slug(n)} | set(G.successors(slug(n))) | set(G.predecessors(slug(n)))
    keep.add("lady_stoneheart")
    H2 = G.subgraph(keep).copy()
    print("graph:", H2.number_of_nodes(), "nodes", H2.number_of_edges(), "edges")
    print("sanity path jon->daenerys:", nx.shortest_path(H2.to_undirected(), "jon_snow", "daenerys_targaryen"))

    def post(table, rows):
        for i in range(0, len(rows), 500):
            r = requests.post("%s/rest/v1/%s" % (URL, table), headers=H, data=json.dumps(rows[i:i+500]))
            if r.status_code >= 300: sys.exit("%s %s %s" % (table, r.status_code, r.text[:300]))
    for t in ("passages", "edges", "nodes", "patterns"):
        requests.delete("%s/rest/v1/%s?%s" % (URL, t, "id=neq.__none__" if t in ("nodes", "patterns") else "id=gt.0"), headers=H)
    post("nodes", [dict(id=n, name=d["name"], house=d.get("house"), aliases=d.get("aliases") or [], died_season=d.get("died_season"),
                        died_episode=d.get("died_episode"), death_manner=d.get("death_manner"), canon=d.get("canon", "show")) for n, d in H2.nodes(data=True)])
    post("edges", [dict(src=u, dst=v, type=d["type"], qualifier=d.get("qualifier"), evidence=d.get("evidence"), source=d["source"]) for u, v, d in H2.edges(data=True)])
    post("passages", [p for p in passages if p["node_id"] in H2])
    post("patterns", json.load(open(os.path.join(ROOT, "lens", "patterns.json"))))
    print("loaded passages:", len(passages))

if __name__ == "__main__":
    main()
