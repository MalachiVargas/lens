"""Lens graph engine (networkx). Applies the user's confirmed mapping to any domain.

POST /api/py/build    {workspace_id}                         -> apply rules, store inferred edges, stats
POST /api/py/context  {workspace_id, keys, chunk_ids}        -> neighbourhood, paths, rule flags for one question
"""
import os, json, time
from itertools import combinations
from typing import List, Optional, Dict, Any

import requests
import networkx as nx
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(docs_url="/api/py/docs", openapi_url="/api/py/openapi.json")


def _env():
    url, key = os.environ.get("NEXT_PUBLIC_SUPABASE_URL"), os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url:  # local dev: read the Next.js env file
        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        env = dict(l.strip().split("=", 1) for l in open(os.path.join(here, ".env.local")) if "=" in l and not l.startswith("#"))
        url, key = env["NEXT_PUBLIC_SUPABASE_URL"], env["SUPABASE_SERVICE_ROLE_KEY"]
    return url.strip('"'), key.strip('"')


def sb(method, path, **kw):
    url, key = _env()
    h = {"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json"}
    h.update(kw.pop("headers", {}))
    return requests.request(method, "%s/rest/v1/%s" % (url, path), headers=h, timeout=60, **kw)


def fetch_all(path):
    rows, start = [], 0
    while True:
        r = sb("GET", path, headers={"Range": "%d-%d" % (start, start + 999)})
        batch = r.json()
        rows += batch
        if len(batch) < 1000:
            return rows
        start += 1000


_cache: Dict[str, Any] = {}


def load(ws: str, fresh=False):
    c = _cache.get(ws)
    if c and not fresh and time.time() - c["t"] < 60:
        return c
    w = sb("GET", "workspaces?id=eq.%s&select=mapping" % ws).json()[0]
    nodes = fetch_all("g_nodes?workspace_id=eq.%s&select=key,name,type,aliases" % ws)
    edges = fetch_all("g_edges?workspace_id=eq.%s&select=src,dst,type,qualifier,evidence,chunk_id,inferred,rule_id" % ws)
    G = nx.MultiDiGraph()
    for n in nodes:
        G.add_node(n["key"], **n)
    seen = set()
    for e in edges:
        sig = (e["src"], e["dst"], e["type"], e.get("qualifier"))
        if sig in seen:
            continue  # collapse duplicate extractions of the same fact
        seen.add(sig)
        for k in (e["src"], e["dst"]):
            if k not in G:
                G.add_node(k, key=k, name=k.title(), type="Unknown", aliases=[])
        G.add_edge(e["src"], e["dst"], **e)
    c = {"t": time.time(), "G": G, "mapping": w.get("mapping") or {}}
    _cache[ws] = c
    return c


def rel_edges(G, rel):
    """Edges of one relation type, including the reverse direction for symmetric relations."""
    return [(u, v, d) for u, v, d in G.edges(data=True) if d["type"] == rel]


def symmetric_set(mapping):
    return {r["name"] for r in mapping.get("relation_types", []) if r.get("symmetric")}


def label(G, k):
    return G.nodes[k].get("name", k) if k in G else k


class BuildReq(BaseModel):
    workspace_id: str


@app.post("/api/py/build")
def build(req: BuildReq):
    ws = req.workspace_id
    sb("DELETE", "g_edges?workspace_id=eq.%s&inferred=eq.true" % ws)
    c = load(ws, fresh=True)
    G, mapping = c["G"], c["mapping"]
    sym = symmetric_set(mapping)

    # Symmetric relations: A-SIBLING_OF->B implies B-SIBLING_OF->A (in memory, so rules can chain through them).
    H = nx.MultiDiGraph(G)
    for u, v, d in list(G.edges(data=True)):
        if d["type"] in sym and not any(x["type"] == d["type"] for x in G.get_edge_data(v, u, default={}).values()):
            H.add_edge(v, u, **dict(d, src=v, dst=u))

    inferred, violations, applied = [], [], []
    for r in mapping.get("rules", []):
        if r.get("kind") == "infer" and r.get("infer"):
            f, s, p = r["infer"]["first"], r["infer"]["second"], r["infer"]["produces"]
            n = 0
            for a, b, d1 in rel_edges(H, f):
                for _, c2, d2 in H.out_edges(b, data=True):
                    if d2["type"] != s or c2 == a:
                        continue
                    if any(x["type"] == p for x in H.get_edge_data(a, c2, default={}).values()):
                        continue
                    ev = "%s -%s-> %s -%s-> %s" % (label(H, a), f, label(H, b), s, label(H, c2))
                    H.add_edge(a, c2, type=p, inferred=True, rule_id=r["id"], evidence=ev)
                    inferred.append({"workspace_id": ws, "src": a, "dst": c2, "type": p, "evidence": ev, "inferred": True, "rule_id": r["id"]})
                    n += 1
            applied.append({"rule": r["id"], "kind": "infer", "result": "%d new connections" % n})
        elif r.get("kind") == "limit" and r.get("limit"):
            L = r["limit"]
            n = 0
            for node in H.nodes:
                es = H.in_edges(node, data=True) if L["direction"] == "incoming" else H.out_edges(node, data=True)
                hits = [d for *_, d in es if d["type"] == L["relation"] and (not L.get("qualifier") or (d.get("qualifier") or "").lower() == L["qualifier"].lower())]
                if len(hits) > L["max"]:
                    n += 1
                    violations.append({"rule": r["id"], "node": node, "name": label(H, node), "count": len(hits), "max": L["max"],
                                       "detail": "; ".join(sorted({"%s %s %s" % (label(H, d["src"]), d["type"], label(H, d["dst"])) for d in hits}))})
            applied.append({"rule": r["id"], "kind": "limit", "result": "%d flagged" % n})
        else:
            applied.append({"rule": r.get("id"), "kind": "check", "result": "used when answering"})

    for i in range(0, len(inferred), 500):
        sb("POST", "g_edges", data=json.dumps(inferred[i:i + 500]), headers={"Prefer": "return=minimal"})

    U = nx.Graph(H)
    top = sorted(H.degree, key=lambda x: -x[1])[:8]
    stats = {
        "nodes": H.number_of_nodes(), "edges": G.number_of_edges(), "inferred": len(inferred),
        "components": nx.number_connected_components(U) if U.number_of_nodes() else 0,
        "largest_component": max((len(x) for x in nx.connected_components(U)), default=0),
        "most_connected": [{"name": label(H, k), "degree": d} for k, d in top],
        "rules": applied, "violations": violations[:50],
    }
    sb("PATCH", "workspaces?id=eq.%s" % ws, data=json.dumps({"graph_stats": stats}))
    _cache.pop(ws, None)
    return stats


class ContextReq(BaseModel):
    workspace_id: str
    keys: List[str] = []
    chunk_ids: List[int] = []


def fact(G, u, v, d):
    return {"src": label(G, u), "dst": label(G, v), "type": d["type"], "qualifier": d.get("qualifier"),
            "evidence": d.get("evidence"), "inferred": bool(d.get("inferred")), "rule": d.get("rule_id")}


@app.post("/api/py/context")
def context(req: ContextReq):
    c = load(req.workspace_id)
    G = c["G"]
    seeds = [k for k in req.keys if k in G]
    if len(seeds) < 4 and req.chunk_ids:
        ids = set(req.chunk_ids)
        for u, v, d in G.edges(data=True):
            if d.get("chunk_id") in ids:
                for k in (u, v):
                    if k not in seeds:
                        seeds.append(k)
            if len(seeds) >= 6:
                break
    facts, seen = [], set()
    for s in seeds[:6]:
        for u, v, d in list(G.out_edges(s, data=True)) + list(G.in_edges(s, data=True)):
            sig = (u, v, d["type"])
            if sig not in seen:
                seen.add(sig)
                facts.append(fact(G, u, v, d))
    U = nx.Graph()
    for u, v, d in G.edges(data=True):
        if not U.has_edge(u, v):
            U.add_edge(u, v, **d)
    paths = []
    for a, b in combinations(seeds[:4], 2):
        try:
            p = nx.shortest_path(U, a, b)
        except (nx.NetworkXNoPath, nx.NodeNotFound):
            continue
        if 1 < len(p) <= 5:
            steps = []
            for x, y in zip(p, p[1:]):
                d = U.edges[x, y]
                steps.append(fact(G, d["src"], d["dst"], d))
            paths.append({"from": label(G, a), "to": label(G, b), "steps": steps})
    stats = {}
    try:
        w = sb("GET", "workspaces?id=eq.%s&select=graph_stats" % req.workspace_id).json()[0]
        stats = w.get("graph_stats") or {}
    except Exception:
        pass
    seed_names = {label(G, s) for s in seeds}
    flags = [v for v in stats.get("violations", []) if v["name"] in seed_names]
    sub_nodes = set(seeds[:6])
    for f in facts[:40]:
        pass
    links = []
    for s in seeds[:6]:
        for u, v, d in list(G.out_edges(s, data=True))[:12] + list(G.in_edges(s, data=True))[:12]:
            sub_nodes |= {u, v}
            links.append({"source": u, "target": v, "type": d["type"], "inferred": bool(d.get("inferred"))})
    nodes = [{"id": k, "name": label(G, k), "type": G.nodes[k].get("type", ""), "seed": k in seeds} for k in sub_nodes if k in G]
    return {"seeds": [label(G, s) for s in seeds[:6]], "facts": facts[:60], "paths": paths, "flags": flags,
            "graph": {"nodes": nodes, "links": links}}


@app.get("/api/py/health")
def health():
    return {"ok": True, "networkx": nx.__version__}
