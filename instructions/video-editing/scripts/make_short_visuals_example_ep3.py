"""Give every game Short context + a visual (Ep 3 notes: "start with the name of the game or some context",
"for a tier list show the tier list, for Fast Money show the responses", the yellow title can add context).
Rewrites shorts.json: context opener ranges, opener mutes, game graphics, titles."""
import json
from PIL import ImageFont
S = json.load(open("shorts.json")); E = json.load(open("edl.json"))
Y, HEAD_G = 515, 1075                   # graphic top / band height when a title + captions sit above it
OPEN = {   # Ahsan naming the game (episode clock, exact edges from his mic)
    "auction": [[84.15, 87.3, "exact"]],
    "premise": [[94.22, 94.98, "exact"], [95.56, 96.32, "exact"], [97.66, 98.82, "exact"], [102.2, 103.32, "exact"]],
    "fm_ahmad": [[583.29, 584.9, "exact"], [586.2, 591.7, "exact"]],     # "...Fast Money. I'm gonna give you five questions..."
    "fm_ahsan": [[583.29, 584.9, "exact"], [592.42, 593.5, "exact"]],    # "...Fast Money." + Ahmad: "That was like Family Feud."
    "rank": [[1038.2, 1039.5, "exact"], [1045.17, 1046.75, "exact"], [1047.1, 1049.5, "exact"], [1049.98, 1050.6, "exact"], [1051.25, 1052.3, "exact"]],   # pauses cut               # "...blind ranking. You have to create a tier list..."
}
OPEN_MUTE = {"auction": [], "premise": [{"who": "ahmad", "from": 92.0, "to": 103.5}],
             "fm_ahmad": [], "fm_ahsan": [], "rank": [{"who": "ahmad", "from": 1037.5, "to": 1053.0}]}
PLAN = {   # Short id -> (opener keys, visual kind, title)
    "prison-escape":  (["auction"], "plan", "$15 auction: the prison escape plan"),
    "snake-hug":      (["rank"], "tier", "Blind ranking: why the snake wins"),
    "insurance-card": (["fm_ahsan"], "fm", "Fast Money: what's in your wallet?"),
    "ant-emotions":   (["rank"], "tier", "Blind ranking: no emotions?"),
    "flawless-broke": (["auction", "premise"], "plan", "$15 auction: one flaw in the plan"),
    "relax-vacation": (["fm_ahsan"], "fm", "Fast Money: what you do on vacation"),
    "rapid-fire":     (["fm_ahmad"], None, None),                         # has its own board, no on-video title
    "parrot-smell":   (["rank"], "tier", "Blind ranking: the parrot problem"),
    "jack-o-lantern": (["fm_ahmad"], "fm", "Fast Money: is it a lantern?"),
    "fish-deficient": (["rank"], "tier", "Blind ranking: where do fish rank?"),
    "party-hat":      (["fm_ahsan"], "fm", "Fast Money: at a birthday party…"),
    "rebrand":        ([], None, None),
}
FONT = ImageFont.truetype("/Library/Fonts/SF-Compact-Rounded-Black.otf", 52)
LBL = {"Something associated with Halloween": "Halloween", "Something people do when nervous": "When nervous",
       "Something you do at the gym": "At the gym", "A reason someone might not sleep": "Can't sleep",
       "Something that has wheels": "Has wheels", "An animal at the zoo": "At the zoo",
       "Something at a birthday party": "Birthday party", "Something people do on vacation": "On vacation",
       "Something you find in a wallet": "In a wallet"}
boards = [g for g in E["graphics"] if g.get("type") == "board"]
verd = sorted((g["from"], g["to"], g["text"].split(" · ")[0], g["text"].split(" · ")[1][0])
              for g in E["graphics"] if g.get("type") == "verdict" and "tier" in g["text"])
PETS = [v[2] for v in verd]

def content(sh):
    rs = [r for r in sh["ranges"] if not r[2:] or r[2] != "opener"]
    return rs[0][0], rs[-1][1]

def fm_states(a, b):
    out = []
    for g in boards:
        if g["to"] <= a or g["from"] >= b: continue
        t = g["title"].split(" · ")
        st = {"type": "fm_board", "from": max(g["from"], a), "to": min(g["to"], b), "title": " · ".join(t[:2]),
              "rows": [[LBL.get(r[0], r[0]) if r[0] else None, r[1], r[2]] for r in g["rows"]],
              "current": g.get("current"), "y": Y}
        if len(t) > 2: st["total"] = t[2]; st["current"] = None
        out.append(st)
    return out

def tier_states(a, b):
    cuts = sorted({a, b} | {x for v in verd for x in v[:2] if a < x < b})
    out = []
    for x0, x1 in zip(cuts, cuts[1:]):
        m = (x0 + x1) / 2
        placed = [v for v in verd if v[0] <= m]
        tiers = {}
        for v in placed: tiers.setdefault(v[3], []).append(v[2])
        nxt = [v[2] for v in verd if v[0] > m]
        just = [v[2] for v in verd if v[0] <= m < v[1]]
        out.append({"type": "tier_board", "from": x0, "to": x1, "title": "BLIND RANKING · PETS", "tiers": tiers,
                    "now": None if just else (nxt[0] if nxt else None), "just": just[0] if just else None, "y": Y})
    return out

def plan_card(a, b):
    rows = [["Tool", "Bedsheets", "$2"], ["Partner", "The quiet guy", "$2"], ["Disguise", "Laundry cart", "$2"],
            ["Getaway", "Cousin's car", "$3"], ["Hideout", "Another country", "$4"]]
    return [{"type": "fm_board", "from": a, "to": b, "title": "AHMAD'S $15 PLAN", "rows": rows, "current": None,
             "total": "$2", "total_label": "LEFT", "y": Y}]

for sh in S["shorts"]:
    keys, kind, title = PLAN[sh["id"]]
    sh["ranges"] = [r for r in sh["ranges"] if "opener" not in r[2:]]   # idempotent
    a, b = sh["ranges"][0][0], sh["ranges"][-1][1]
    op = [list(r[:2]) + ["exact" if "exact" in r[2:] else "opener"] + (["opener"] if "exact" in r[2:] else []) for k in keys for r in OPEN[k]]
    op = [[r[0], r[1]] + (["exact", "opener"] if len(r) > 3 else ["opener"]) for r in op]
    sh["ranges"] = op + sh["ranges"]
    sh["mute"] = [m for m in sh.get("mute", []) if not m.get("opener")] + [dict(m, why="context opener", opener=True) for k in keys for m in OPEN_MUTE[k]]
    if kind:
        sh["graphics"] = {"fm": fm_states, "tier": tier_states, "plan": plan_card}[kind](a, b)
        sh["head"] = HEAD_G
    if title:
        w = FONT.getlength(title)
        assert w <= 930, (title, w)
        sh["title"] = title
    print(f"{sh['id']:15} opener {[r[:2] for r in op]}  graphics {len(sh.get('graphics', []))}  '{sh['title']}'")
json.dump(S, open("shorts.json", "w"), indent=1, ensure_ascii=False)
