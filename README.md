# Lens

**RAG finds what sounds right. Lens checks what is right, against your knowledge graph, with receipts.**

A two-layer graph RAG demo:

- **Witness layer**: source passages (Game of Thrones Fandom wiki, CC BY-SA), full-text indexed in Supabase.
- **Lens layer**: a knowledge graph built with networkx (characters, parentage with biological/legal/adoptive qualifiers, kills, deaths per episode) plus *error patterns* with examples and near-misses.

Every question is answered twice by the same model: once plain, once grounded in the graph. The grounded answer flags false premises and cites each claim (`F#` graph facts, `P#` passages).

## Stack
Next.js on Vercel · Supabase (Postgres) · networkx ingest · Vercel AI Gateway (Claude Haiku)

## Run
```bash
npm install
python3 scripts/ingest.py   # builds the graph and loads Supabase (needs .env.local)
npm run dev
```

Data: [jeffreylancaster/game-of-thrones](https://github.com/jeffreylancaster/game-of-thrones), [Game of Thrones Wiki](https://gameofthrones.fandom.com) (CC BY-SA).
