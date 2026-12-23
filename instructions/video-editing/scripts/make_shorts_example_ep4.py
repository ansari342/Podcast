"""Writes edit/shorts.json for Episode 4 (Ahsan + Omar). Episode-clock times; context opener first, then the
question, then the clip (SKILL.md section 5). Each game Short gets its visual in the band above the face.
Run from the episode folder: tools/venv/bin/python edit/make_shorts.py"""
import json, os
from PIL import ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
Y, HEAD_G = 515, 1075
HEAD_C, CY = 810, 705      # callout Shorts: the band holds title, captions and the callout (centre y=705); video below
CY_MENU = 665              # a 5-option menu (2-3 rows) sits a little higher: it fills the band under the captions
FONT = ImageFont.truetype("/Library/Fonts/SF-Compact-Rounded-Black.otf", 52)

# ---- context openers (Ahsan's own lines, exact mic edges) ----
THERMO = [[910.15, 911.35, "exact", "opener"],      # "We're going to start with Thermostat."
          [928.05, 931.8, "exact", "opener"]]       # "One of us has a secret number ... has to guess what that number is."
#   (it goes on "by asking a set of questions", but his gate swallows the soft "questions", so end on the full sentence)
THERMO_MUTE = [{"who": "omar", "from": 909.9, "to": 911.6, "why": "context opener", "opener": True},
               {"who": "omar", "from": 927.9, "to": 933.0, "why": "context opener ('hmm hmm')", "opener": True}]
ZOMBIE = [[1742.95, 1745.2, "exact", "opener"],     # "You have to survive a zombie apocalypse."
          [1747.7, 1748.8, "exact", "opener"]]      # "You have fifteen."
FM = [[1610.55, 1613.1, "exact", "opener"],         # "We're going to do one round of this. If you can get more than..."
      [1614.0, 1616.05, "exact", "opener"],         # "...100 points, you get the point." (his 1.15 s hesitation cut to ~0.3 s)
      [1624.05, 1626.25, "exact", "opener"],        # "I'm gonna ask you questions, you have to give me the most common answer"
      [1633.8, 1636.8, "exact", "opener"]]          # "I'm gonna start the clock and you have 20 seconds to answer all five of these questions"


def plan(rows, left, cur, a, b):
    """Omar's $15 plan card (rows: [category, pick, price])."""
    return {"type": "fm_board", "from": a, "to": b, "title": "OMAR'S $15 PLAN", "rows": rows,
            "current": cur, "total": left, "total_label": "LEFT", "y": Y}


CATS = ["Weapon", "Hideout", "Partner", "Ride", "Supplies"]
PICKS = [("Katana", "$4"), ("Walmart", "$2"), ("Mechanic", "$4"), ("Minivan", "$2"), ("Canned food", "$3")]


def plan_rows(n_done):
    return [[c, *(PICKS[i] if i < n_done else ("", ""))] for i, c in enumerate(CATS)]


LEFT = ["$15", "$11", "$9", "$5", "$3", "$0"]

# ---- Fast Money (Omar's round) board states, from the episode's own timing ----
FMQ = ["Has wheels", "Breakfast food", "In a wallet", "Birthday party", "Road trip"]
FM_STEPS = [(1638.65, 0, "title", "FAST MONEY · NEED 100+"),
            (1639.6, 0, 0, None), (1642.2, 0, 1, "Cars"), (1645.7, 1, 0, None), (1647.35, 1, 1, "Eggs"),
            (1650.1, 2, 0, None), (1651.55, 2, 1, "Money"), (1653.0, 3, 0, None), (1656.3, 3, 1, "Cake"),
            (1657.5, 4, 0, None), (1660.4, 4, 1, "Car"),
            (1675.1, 0, "cur", None), (1680.3, 0, 2, "87"), (1682.8, 1, "cur", None), (1687.1, 1, 2, "65"),
            (1689.3, 0, "title", "FAST MONEY · NEW RULE: 250+"), (1693.5, 2, "cur", None), (1697.2, 2, 2, "53"),
            (1698.8, 3, "cur", None), (1703.3, 3, 2, "93"), (1704.9, 4, "cur", None), (1709.0, 4, 2, "17"),
            (1709.75, 0, "total", "315")]


def fm_states(end):
    rows = [[None, "", ""] for _ in FMQ]
    title, cur, total, out = "FAST MONEY", 0, None, []
    for i, (t, r, f, v) in enumerate(FM_STEPS):
        if f == "title":
            title = v
        elif f == "cur":
            cur = r
        elif f == "total":
            total, cur = v, None
        elif f == 0:
            rows[r][0] = FMQ[r]
            cur = r
        else:
            rows[r][f] = v
            cur = r if f == 1 else cur
        nxt = FM_STEPS[i + 1][0] if i + 1 < len(FM_STEPS) else end
        if nxt > t:
            st = {"type": "fm_board", "from": t, "to": nxt, "title": title, "rows": [list(x) for x in rows],
                  "current": cur, "y": Y}
            if total:
                st["total"] = total
            out.append(st)
    return out


def thermo_card(title, rows, a, b, cur=None):
    return {"type": "fm_board", "from": a, "to": b, "title": title, "rows": rows, "current": cur, "y": Y}


def callouts(seq, end):
    """Big-text callouts for games with one or two items on screen (the user's thefrdishow example): one per step,
    each lasting until the next. seq = [(ep_time, small_line, big_line[, {"card": "yellow"}]), ...].
    Labels, not sentences: the small line is one word or none ("PARTNER", "GUESS"), the big line the thing itself."""
    out = []
    for i, st in enumerate(seq):
        t, small, big = st[:3]
        g = {"type": "callout", "from": t, "to": seq[i + 1][0] if i + 1 < len(seq) else end,
             "lines": ([[small, "small"]] if small else []) + [[big, "big"]], "y": CY}
        g.update(st[3] if len(st) > 3 else {})
        out.append(g)
    return out


# No "ZOMBIES" / "THERMOSTAT" label: the yellow title and the caption already say it (the user: "remove any
# unnecessary text"). A label earns its place when it adds something: a premise number, the options, the pick.
ZOMBIE_CO = [(1748.1, None, "$15 BUDGET")]


def menu(header, t, items, pick_at, focus=(), y=CY_MENU):
    """All the options of one pick on screen before he picks (the user: 'show all 5 options before he picks, using
    as little text as possible'): the header, then each "$price NAME" pops in as it's read, the one being talked
    about lights up (the rest dim), and at the pick it hands over to a callout: header / PICK.
    items = [(price, name, ep_time_read), ...]; focus = [(ep_time, item_index), ...]."""
    return [{"type": "menu", "from": t, "to": pick_at, "header": header, "y": y,
             "items": [{"price": p, "name": n, "at": a} for p, n, a in items],
             "focus": [[a, k] for a, k in focus]}]


def thermo_co(holder):
    return [(928.68, None, "SECRET NUMBER")]


R1 = [["Tree", "California redwood", ""], ["Wallet", "Traditional", ""], ["Meat", "Beef", ""]]

SHORTS = [
    {"id": "walmart", "title": "Zombie apocalypse: why Walmart?",
     "_story": "Ahsan lists the hideouts ($5 bunker ... $2 Walmart); Omar picks Walmart, 'The heck? Why?', his "
               "Walmart-is-a-fortress pitch, jinns in the empty prison; later callback: 'a working farm would have been "
               "beautiful' / 'how are you gonna slaughter animals without a katana?' / 'I live in a Walmart.'",
     "ranges": ZOMBIE + [[1875.95, 1887.3, "exact"], [1887.8, 1926.5], [1928.0, 1932.85],
                         [2056.6, 2059.3, "exact"], [2064.68, 2073.8, "exact"]],
     "mute": [{"who": "omar", "from": 1874.0, "to": 1887.7, "why": "'repeat the transfer / oh' under the options"},
              {"who": "ahsan", "from": 1892.0, "to": 1928.0, "why": "Omar's monologue (backchannel okays)"},
              {"who": "ahsan", "from": 2056.5, "to": 2059.4, "why": "'chips' under 'a working farm'"},
              {"who": "omar", "from": 2072.6, "to": 2074.2, "why": "'I have to go to the...' under 'I forgot about that'"}],
     "graphics": callouts(ZOMBIE_CO, 1876.1)
                 + menu("HIDEOUT", 1876.1, [("$5", "BUNKER", 1878.4), ("$4", "PRISON", 1880.78), ("$3", "BASEMENT", 1882.72),
                                            ("$2", "WALMART", 1884.66), ("$1", "CAR", 1886.24)], 1887.76)
                 + callouts([(1887.76, None, "WALMART"),                 # Omar: "Walmart."
                             (2057.6, None, "WORKING FARM"),                  # "a working farm would have been beautiful"
                             (2070.06, None, "WALMART")], 2073.8),       # "I live in a Walmart."
     "head": HEAD_C},
    {"id": "rigged", "title": "Thermostat: is this cheating?",
     "_story": "Ahsan has a secret number; Omar: 'What number do you have?' then 'if you had this many children...' "
               "(basketball team / minivan / plane tickets on a McDonald's wage) -> foul, yellow card -> 'this game is "
               "rigged.'",
     "ranges": THERMO + [[1291.3, 1358.1, "exact"]],     # ends on Omar's "Fine, fine, this game's rigged."
     "mute": THERMO_MUTE,
     # no labels for Omar's questions: each one just repeated the caption on screen at the same moment
     "graphics": callouts(thermo_co("Ahsan") + [
         (1354.6, None, "FOUL", {"card": "yellow"})], 1358.1),     # "yellow card"
     "head": HEAD_C},
    {"id": "fm-250", "title": "Fast Money: 100 points to win",
     "_story": "Need 100+ in five answers; Omar rattles them off; after two answers he's already past 100, so Ahsan "
               "moves it to 250 - Omar still lands 315.",
     "ranges": FM + [[1638.65, 1661.2], [1667.6, 1674.9], [1675.1, 1691.75, "exact"], [1693.5, 1709.75, "exact"],
                     [1716.6, 1721.35, "exact"]],   # ends on "I guess you get the point for that one."
     "mute": [{"who": "omar", "from": 1616.0, "to": 1636.9, "why": "opener (Omar's 'okay your turn' / 'hmm')", "opener": True},
              {"who": "ahsan", "from": 1667.5, "to": 1670.0, "why": "'this is too easy' over 'I'll be cooking'"}],
     "force_face": [[1642.15, 1642.9, "omar"], [1647.3, 1648.0, "omar"], [1651.5, 1652.2, "omar"],
                    [1656.25, 1656.95, "omar"], [1660.35, 1661.2, "omar"]],
     "graphics": fm_states(1721.35),
     "head": HEAD_G},
    {"id": "not-even-close", "title": "Thermostat: the buzzer-beater guess",
     "_story": "Omar calls Ahsan a fluke ('your existence is a fluke'); Ahsan: buzzer beater, locks in 9; 'Wrong. Not "
               "even close.' The answer was 8. 'I had it and then you said California redwood.'",
     "ranges": THERMO + [[1184.0, 1193.45], [1201.75, 1206.3], [1207.72, 1209.12, "exact"],
                        [1209.74, 1222.25, "exact"], [1222.4, 1236.1], [1239.0, 1262.0]],
     "mute": THERMO_MUTE + [{"who": "ahsan", "from": 1184.0, "to": 1206.3, "why": "Omar's fluke speech"},
                            {"who": "omar", "from": 1206.3, "to": 1222.3, "why": "Ahsan's buzzer-beater line"}],
     "graphics": callouts(thermo_co("Omar") + [
         (1220.28, None, "GUESS: 9"),                                  # "I throw in a nine. I lock in a nine."
         (1249.6, None, "ANSWER: 8"),                                  # "The answer was eight." ("Not even close.")
         (1258.36, None, "CALIFORNIA REDWOOD")], 1262.0),          # "...and then you said California redwood"
     "head": HEAD_C},
    {"id": "partner", "title": "Zombie apocalypse: pick a partner",
     "_story": "Navy SEAL ($5) would kill him first; 'Don't you hate nurses?' / 'We need everyone in healthcare... I hate everyone'; "
               "cousin and ex are liabilities; 'sounds like you're taking no one' -> the mechanic.",
     "ranges": ZOMBIE + [[1934.14, 1945.45, "exact"], [1945.5, 1968.0, "exact"], [1970.45, 1972.05, "exact"],
                         [1973.1, 1990.8, "exact"]],         # ends on his pick: "Mechanic."
     "mute": [{"who": "omar", "from": 1934.0, "to": 1945.4, "why": "the options"},
              {"who": "ahsan", "from": 1970.2, "to": 1972.8, "why": "'something you were forced down your throat' over 'I hate everyone'"}],
     "graphics": callouts(ZOMBIE_CO, 1934.62)
                 + menu("PARTNER", 1934.62, [("$5", "NAVY SEAL", 1936.1), ("$4", "MECHANIC", 1937.44), ("$3", "NURSE", 1939.2),
                                             ("$2", "EX", 1940.88), ("$1", "COUSIN", 1943.0)], 1984.68,
                        focus=[(1945.8, 0), (1952.08, 1), (1954.3, 2), (1973.9, 4), (1975.7, 3), (1977.18, 2)])
                 # nurse is $3: the transcript says "$2", but every round here runs 5-4-3-2-1 and the word's vowel
                 # measures like his other "three"s (F2 up to ~2.4 kHz; his "two"s stay under ~1.8 kHz)
                 + callouts([(1984.68, None, "MECHANIC")], 1990.8),    # "I'll take a mechanic"
     "head": HEAD_C},
    {"id": "weapon", "title": "Zombie apocalypse: pick a weapon",
     "_story": "Flamethrower runs out, katana but he's no ninja, a crossbow with no arrows, sock-on-a-bat, and the "
               "rolling pin - 'the choice of weapon for aunties for 45 generations'. He takes the katana.",
     "ranges": ZOMBIE + [[1759.7, 1769.9], [1771.2, 1826.95, "exact"]],   # ends on "...just sounds appealing."
     "mute": [{"who": "ahsan", "from": 1770.9, "to": 1772.2, "why": "'for a zombie apocalypse' over Omar's first words"}],
     "mute_offscreen": ["ahsan"],
     "force_face": [[1812.15, 1813.0, "ahsan"]],       # his "Okay, so what are you picking?" (else muted off screen)
     "graphics": callouts(ZOMBIE_CO, 1760.36)
                 + menu("WEAPON", 1760.36, [("$5", "FLAMETHROWER", 1762.9), ("$4", "KATANA", 1764.45), ("$3", "CROSSBOW", 1765.95),
                                            ("$2", "BAT", 1767.15), ("$1", "ROLLING PIN", 1768.5)], 1818.8,
                        focus=[(1772.1, 0), (1779.5, 1), (1782.7, 2), (1793.8, 3), (1803.6, 4), (1816.2, 3)])
                 + callouts([(1818.8, None, "KATANA")], 1826.95),       # "baseball bat, no, a katana"
     "head": HEAD_C},
]



# ---------------------------------------------------------------------------------------------------------------
# Ten more Shorts (the user: "I want more diversity"): conversation bits from the pre-show chat (not in the episode),
# a blooper reel, Krillion x2 (the site's real scores, read off Ahsan's shared screen) and a Thermostat ending.


def co(a, b, *lines, **kw):
    """One callout on screen from a to b (episode clock); lines = (text, kind), kind small | big | red | gold."""
    g = {"type": "callout", "from": a, "to": b, "lines": [list(x) for x in lines], "y": CY}
    g.update(kw)
    return g


# Krillion context: Omar reads the site's rule, Ahsan sets the stakes. Scores after each prompt on Ahsan's screen:
# tuna 0, Quran app 85, croquet 145, London 205, suture 290, Albanian 350, Flow Music 435 ("better than 88%").
KR_OPEN = [[2150.34, 2152.74, "exact", "opener"],   # "rare answers sink you deeper, obvious ones barely count"
           [2185.7, 2190.2, "opener"]]              # "if we get above 300, you get the point"
KR_NEED = [co(2186.96, 2190.2, ("NEED", "small"), ("300", "big"))]


def answer(t_ans, t_pts, t_end, cat, ans, pts):
    """Krillion: the category and his answer, then the answer over the points the site gave it, as a giant number
    (red when it scored nothing). A third small line for the points came out unreadably small over Omar's beanie."""
    return [co(t_ans, t_pts, (cat, "small"), (ans, "big")),
            co(t_pts, t_end, (ans, "small"), (pts, "bigred" if pts == "+0" else "gold"))]


# Blooper reel: every "welcome to (the) broken clocks" Ahsan tries before the real one is a take (15 in all)
TAKES = [(758.28, 759.6, 1), (759.62, 761.96, 2), (779.0, 780.28, 3), (780.3, 782.46, 4), (782.48, 784.2, 5),
         (784.22, 785.52, 6), (817.06, 818.62, 12), (818.64, 820.3, 13), (854.58, 857.0, 14), (860.88, 865.16, 15)]

SHORTS += [
    {"id": "brunch", "title": "Is brunch a scam?",
     "_story": "Pre-show. Omar was getting brunch again; Ahsan: overpriced breakfast at 1 pm for double; Omar: 'something "
               "satisfying about being ripped off'; Ahsan: take away his Pakistani nationality; Omar fumbles 'line hook' "
               "-> 'hook, line and sinker'; 'You're just not an American like I am' / 'Pakistan!' / 'still unclaimed'.",
     "ranges": [[37.4, 40.04], [40.56, 47.26], [47.88, 55.88], [58.02, 74.32], [74.7, 82.2], [91.34, 92.78],
                [93.58, 98.96], [100.14, 117.86]],
     "mute": [{"who": "ahsan", "from": 39.0, "to": 39.9, "why": "'of course' over 'I love'"},
              {"who": "omar", "from": 55.5, "to": 56.0, "why": "'yeah' under 'that's what brunch is'"},
              {"who": "omar", "from": 68.6, "to": 69.0, "why": "'yeah' under 'sounds like a scam'"},
              {"who": "omar", "from": 72.4, "to": 73.4, "why": "'I'm hook' under 'Pakistani nationality'"},
              {"who": "omar", "from": 91.5, "to": 92.2, "why": "'yep' under 'never heard that'"},
              {"who": "ahsan", "from": 99.9, "to": 100.7, "why": "'huh' under 'You're just not an American'"},
              {"who": "ahsan", "from": 114.3, "to": 114.9, "why": "'okay' under 'born and raised'"}],
     "graphics": [], "head": HEAD_C},
    {"id": "three", "title": "How do you hold up 3?",
     "_story": "Pre-show. Omar shows how he holds up three; Ahsan: that's basketball; Omar: it looks like cussing them "
               "out, so the store gets scared - 'give me 3' / 'oh no, take 5'; 'that sounds like a robbery' / 'you're "
               "going to get arrested' / 'Damn. Arrested Development.'",
     "ranges": [[300.08, 301.8, "exact"], [304.3, 309.04], [309.48, 320.16], [320.48, 326.1], [326.48, 330.8],
                [335.24, 339.44], [340.22, 352.7], [353.46, 361.2]],
     "mute": [{"who": "ahsan", "from": 299.9, "to": 301.5, "why": "'I'm hoping we'll have' under 'you do this'"},
              {"who": "omar", "from": 306.0, "to": 306.7, "why": "'yeah' in Ahsan's line"},
              {"who": "ahsan", "from": 335.0, "to": 337.0, "why": "'my fingers actually' under 'I think this'"},
              {"who": "omar", "from": 340.5, "to": 341.0, "why": "'3' under 'yeah but'"},
              {"who": "ahsan", "from": 343.6, "to": 344.7, "why": "'be like' under 'because I want them to know'"},
              {"who": "ahsan", "from": 349.9, "to": 350.7, "why": "'no they'll get' under 'they'll be like'"}],
     "graphics": [], "head": HEAD_C,
     "hold": [[314.7, 315.9], [316.55, 318.15]],   # Omar holds up his 3 in silence: keep those beats
     # zoomed-out shots while the hand is up (both hold it at the left of their camera, outside the face crop)
     "wide": [[300.08, 301.8, "omar", 0.44, 0.68], [311.6, 313.4, "ahsan", 0.34, 0.68],
              [315.0, 319.7, "omar", 0.44, 0.68], [320.5, 324.2, "ahsan", 0.34, 0.68],
              [336.4, 339.44, "omar", 0.44, 0.68], [341.4, 343.7, "ahsan", 0.34, 0.68],
              [348.6, 352.2, "omar", 0.44, 0.68]]},
    {"id": "fingers", "title": "Which body part are you proudest of?",
     "_story": "Pre-show. Ahsan: his fingers; Omar: the thumb is what matters - try picking up your phone with four "
               "fingers... does it by accident; 'look at the length of this' / 'you got some Slender Man fingers, bro' / "
               "an extra inch to reach into a heart in surgery / 'and permanently destroy it instead'.",
     "ranges": [[504.78, 511.16], [517.86, 527.24], [527.96, 548.64], [569.1, 601.4]],
     "mute": [{"who": "omar", "from": 519.4, "to": 523.2, "why": "'you go first' / 'you bad, please' under Ahsan"},
              {"who": "ahsan", "from": 528.2, "to": 530.4, "why": "'like how, look at this' under the thumb line"},
              {"who": "ahsan", "from": 534.0, "to": 537.2, "why": "'no but that's what I'm saying'"},
              {"who": "ahsan", "from": 542.7, "to": 543.6, "why": "'done okay' under 'doesn't make sense'"},
              {"who": "omar", "from": 597.7, "to": 598.3, "why": "'hmm' under 'stick my fingers in'"}],
     "graphics": [], "head": HEAD_C},
    {"id": "pyramids", "title": "How the pyramids were really built",
     "_story": "Pre-show. Omar's finger triangle = Illuminati; black magic; Arrested Development is really about how "
               "they arrested the development of the pyramids; 'English is my fifth language'; Ahsan: Pharaoh only "
               "wanted three... then another three... 'give me six'; 'per Wikipedia, 130 pyramids' / 'it's 138 though'.",
     "ranges": [[640.32, 642.04], [643.8, 651.92], [652.49, 674.34], [675.84, 682.96], [683.2, 693.42],
                [697.84, 702.38], [703.68, 712.22], [717.48, 719.7], [721.06, 722.7], [723.44, 724.72]],
     "mute": [{"who": "ahsan", "from": 655.9, "to": 659.7, "why": "'maybe it was the pharaoh' under 'black magic'"},
              {"who": "ahsan", "from": 681.8, "to": 682.7, "why": "'I thought' under 'fifth language'"},
              {"who": "omar", "from": 687.8, "to": 691.1, "why": "'how many are there?' under the pharaoh"},
              {"who": "omar", "from": 695.5, "to": 701.9, "why": "his 'mmm's"},
              {"who": "ahsan", "from": 702.4, "to": 705.7, "why": "'and then the pyramids were made' under 'six seems low'"},
              {"who": "omar", "from": 717.0, "to": 718.9, "why": "'I think we're a little off' under '135 times'"}],
     "graphics": [], "head": HEAD_C},
    {"id": "subscribers", "title": "To all 7 of our subscribers",
     "_story": "Pre-show. Omar: residency has taken over everything he has, doesn't have, will have; Ahsan: how do I "
               "sign up; Omar: move on from this man's depression - the audience is depressed watching this instead "
               "of going out; Ahsan: or it's the one light in their week - all seven subscribers; 'I haven't even "
               "subscribed' / 'please go subscribe' / 'we'll have eight'.",
     "ranges": [[222.08, 237.6], [240.44, 241.94], [244.84, 249.98], [261.5, 271.68], [272.36, 278.8],
                [283.72, 298.6]],
     "mute": [{"who": "ahsan", "from": 222.0, "to": 225.0, "why": "'your pocket' under 'residency'"},
              {"who": "ahsan", "from": 246.25, "to": 249.1, "why": "'sounds like a life well lived' under 'it is'"},
              {"who": "ahsan", "from": 263.7, "to": 264.4, "why": "'yeah'"},
              {"who": "ahsan", "from": 267.8, "to": 269.2, "why": "'no, they won't' under 'jokes on you'"},
              {"who": "ahsan", "from": 290.2, "to": 291.8, "why": "'I don't know if that's good' under 'I haven't even subscribed'"}],
     "graphics": [co(284.34, 296.74, ("SUBSCRIBERS", "small"), ("7", "big")),
                  co(296.74, 298.6, ("SUBSCRIBERS", "small"), ("8", "big"))],
     "head": HEAD_C},
    {"id": "tiktok", "title": "Movies on TikTok in 85 parts",
     "_story": "Pre-show. 'What's Arrested Development about?' / 'I watched the whole thing and I still don't know' / "
               "8.6 on IMDb, a ramen summer, 'like The Office but better and also worse', six Emmys and a cult "
               "following per Wikipedia - 'What does that even mean?' - Kung Fu Panda 3 on TikTok in 85 parts; "
               "'that's illegal' / 'allegedly'.",
     "ranges": [[361.86, 363.56], [365.22, 368.0], [368.76, 371.96], [372.92, 378.78], [380.4, 398.98],
                [399.34, 416.12], [416.52, 418.0], [421.72, 422.84]],
     "mute": [{"who": "ahsan", "from": 361.5, "to": 363.0, "why": "'this is professional'"},
              {"who": "omar", "from": 364.7, "to": 365.7, "why": "'Arrested Development' under 'I'll be honest'"},
              {"who": "ahsan", "from": 372.3, "to": 373.3, "why": "'I think family'"},
              {"who": "ahsan", "from": 377.6, "to": 378.9, "why": "'yeah, I mean it was good' under 'someone's doing a good job'"},
              {"who": "ahsan", "from": 402.5, "to": 403.1, "why": "'yeah'"},
              {"who": "ahsan", "from": 413.8, "to": 414.4, "why": "'yeah' under '85 parts'"}],
     "graphics": [], "head": HEAD_C},
    {"id": "bloopers", "title": "15 takes to say our own name",
     "caption_phrase_fixes": {"broken clocks 3": "broken clocks wow"},   # Omar's "wow" after the last take
     "_story": "Pre-show. 'Every episode we're deciding what to call ourselves' / Omar: 'Trash' / Broken Clocks or "
               "Corner Shop; Ahsan practises the intro while Omar reads pyramid facts off Wikipedia; 'give me a "
               "reaction' -> 'the Great Pyramid is about 4,600 years old'; 'welcome to broken- ah shoot'; take 15 "
               "(the one in the episode): 'welcome to the broken clocks' / 'wow, no way'.",
     "ranges": [[131.76, 134.66], [137.4, 142.76], [744.06, 746.94], [755.94, 761.96], [766.08, 773.08],
                [779.0, 785.52], [788.6, 797.06], [817.06, 824.06], [825.56, 831.62], [854.58, 858.6],
                [860.88, 862.8]],            # end on the 15th take (after it: 2.9 s of quiet, then a "wow")
     "mute": [{"who": "ahsan", "from": 788.2, "to": 789.7, "why": "'I like broken clocks' under 'do you know it's'"}],
     "graphics": [co(a, b, ("TAKE", "small"), (str(n), "gold" if n == 15 else "big")) for a, b, n in TAKES],
     "head": HEAD_C},
    {"id": "krillion-tuna", "title": "Krillion: tuna doesn't count?",
     "_story": "Krillion: rare answers sink you deeper, 300 to win. Seafood dish: tuna - nothing landed, +0, 'what do "
               "you mean tuna doesn't count?'; app with green in its icon: Quran app +85 ('yeah boy, we in there'); "
               "sport with a ball smaller than a soccer ball: 'that thing rich British white people play' - croquet "
               "+60; a city in Canada / Australia / NZ: 'London is not that random' +60.",
     "ranges": KR_OPEN + [[2199.44, 2200.5, "exact"], [2213.48, 2218.58], [2225.86, 2229.6], [2234.1, 2236.74],
                          [2242.92, 2246.48], [2248.72, 2255.24], [2258.74, 2261.48], [2263.8, 2274.86],
                          [2280.5, 2283.48], [2295.84, 2302.02], [2304.42, 2304.96]],
     "mute": [{"who": "omar", "from": 2225.7, "to": 2226.6, "why": "'god' under 'it didn't even count'"},
              {"who": "ahsan", "from": 2298.7, "to": 2299.4, "why": "'oh' under 'I guess London'"}],
     "graphics": KR_NEED + answer(2216.38, 2225.86, 2229.6, "SEAFOOD", "TUNA", "+0")
                 + answer(2242.92, 2248.72, 2255.24, "GREEN APP", "QURAN APP", "+85")
                 + answer(2268.12, 2273.74, 2280.9, "SPORT", "CROQUET", "+60")
                 + answer(2299.56, 2302.02, 2304.96, "CITY", "LONDON", "+60"),
     "head": HEAD_C},
    {"id": "krillion-suture", "title": "Krillion: the 1-in-a-trillion answer",
     "_story": "Krillion, second half: used once and thrown away - toilet paper too common, 'something medical, like a "
               "scalpel' - suture +85; 'is Albanian a language?' +60; a Google app - Flow Music, 'they're gonna "
               "destroy it' +85; 435, 300 needed; 'you're the one that said medical stuff' / 'go into your specific "
               "forte'; 'I don't know why I keep making it so you get the point' / 'I'll take it though'.",
     "ranges": KR_OPEN + [[2309.64, 2312.34], [2315.98, 2324.48], [2330.76, 2331.64], [2335.74, 2336.92],
                          [2338.56, 2340.3], [2345.62, 2347.74], [2363.86, 2366.88], [2369.98, 2371.64],
                          [2377.04, 2379.66], [2384.68, 2386.6], [2387.78, 2393.52], [2396.24, 2398.28],
                          [2402.48, 2406.04], [2413.46, 2421.6], [2425.44, 2427.62], [2430.46, 2436.02],
                          [2439.4, 2442.26]],
     "mute": [{"who": "ahsan", "from": 2331.0, "to": 2331.8, "why": "'nope' under 'stitch'"},
              {"who": "omar", "from": 2370.9, "to": 2372.3, "why": "'this is language' under 'yes it is a language'"},
              {"who": "omar", "from": 2384.6, "to": 2387.2, "why": "under 'I'll handle this one'"},
              {"who": "ahsan", "from": 2392.7, "to": 2393.2, "why": "'yeah' under 'Flow Music'"},
              {"who": "ahsan", "from": 2417.0, "to": 2419.2, "why": "'one suture was deep' under 'suture is deep'"},
              {"who": "ahsan", "from": 2425.2, "to": 2426.2, "why": "'think about' under 'you gotta go into'"}],
     "graphics": KR_NEED + answer(2331.2, 2335.74, 2340.3, "USED ONCE", "SUTURE", "+85")
                 + answer(2363.86, 2369.98, 2371.64, "LANGUAGE", "ALBANIAN", "+60")
                 + answer(2392.22, 2396.24, 2398.28, "GOOGLE APP", "FLOW MUSIC", "+85")
                 + [co(2402.8, 2413.9, ("SCORE", "small"), ("435", "gold"))],
     "head": HEAD_C},
    {"id": "michigan", "title": "Thermostat: is Grand Rapids a 7?",
     "_story": "Round 2, Ahsan's number; Omar's last question: a city - in Michigan. 'Grand Rapids.' He guesses 6, it's "
               "7 - 'Grand Rapids is a 7?' Ahsan's scale: Ann Arbor or Detroit a 9 or 10, Petoskey 'this white man is "
               "probably like a 2', so one under the top is Grand Rapids. 'I was gonna cheat.' Tie game.",
     "ranges": THERMO + [[1505.98, 1508.5], [1509.42, 1513.58], [1524.38, 1526.74], [1530.28, 1532.28],
                         [1539.66, 1541.02], [1543.54, 1545.38], [1547.98, 1550.38], [1551.2, 1560.86],
                         [1562.7, 1564.34], [1566.3, 1568.44], [1573.86, 1583.0], [1583.62, 1589.64],
                         [1593.48, 1598.56], [1599.3, 1600.02]],
     "mute": THERMO_MUTE + [{"who": "omar", "from": 1560.0, "to": 1560.8, "why": "'yeah' under 'number was seven'"},
                            {"who": "ahsan", "from": 1563.5, "to": 1564.3, "why": "'okay, so' under 'is a 7?'"},
                            {"who": "omar", "from": 1573.8, "to": 1575.2, "why": "'yeah, that's a troll' under 'Ann Arbor'"},
                            {"who": "omar", "from": 1578.2, "to": 1579.0, "why": "'hmm'"},
                            {"who": "omar", "from": 1582.1, "to": 1584.0, "why": "'hmm's"},
                            {"who": "ahsan", "from": 1593.4, "to": 1594.3, "why": "'okay well tie game' under 'I'm locking in'"}],
     "graphics": callouts(thermo_co("Ahsan") + [(1540.36, "CITY", "GRAND RAPIDS"), (1544.98, None, "GUESS: 6"),
                                                 (1560.68, None, "ANSWER: 7")], 1573.96)
                 + menu("MICHIGAN", 1573.96, [("10", "ANN ARBOR", 1574.08), ("10", "DETROIT", 1576.58),
                                              ("2", "PETOSKEY", 1583.62), ("7", "GRAND RAPIDS", 1589.1)], 1600.02,
                        focus=[(1574.08, 0), (1576.58, 1), (1583.62, 2), (1589.1, 3)]),
     "head": HEAD_C},
]

for s in SHORTS:
    w = FONT.getlength(s["title"])
    assert w <= 930, (s["title"], w)
    print(f'{s["id"]:15s} {w:4.0f}px  {s["title"]}')

ep3 = json.load(open(os.path.join(HERE, "..", "..", "ep 3", "edit", "shorts.json")))
fixes = dict(ep3.get("caption_fixes", {}))
fixes.update({"Krillian": "Krillion", "kermisu": "tiramisu", "gins": "jinns", "Gins": "Jinns", "Walmart,": "Walmart,"})
# multi-word mishearings, matched on bare lowercase words (Whisper on the finished Short's audio)
phrase_fixes = {"start with 39": "start with Thermostat",          # "We're going to start with Thermostat."
                "start with 30": "start with Thermostat",          # same line, heard as "30" on the cleaned audio
                "balls in your hand": "ball's in your hand",
                "almost Adam": "I almost had him",                 # "I almost had him, I saw you flinch"
                "this dialogue question": "this style of question",
                "wheels bars": "wheels Cars",                      # Omar's Fast Money answer
                "a wallet oh my god": "a wallet. Money. Oh my god",  # his "Money." overlaps "wallet" and gets dropped
                "aren't these": "aunties",                         # "the choice of weapon for aunties"
                "axe would": "ex would",                           # "Ex would be a liability"
                "mad choice": "bad choice",                        # Omar: "...alert more zombies, so bad choice"
                "those guys are going to hold me back kill them": "this guy's going to hold me back. Kill him.",
                "worse than you're like": "worse. Then you're like",   # "...progressively worse. Then you're like, God"
                "eight even close": "eight. Not even close.",      # Omar's "not" sits under Ahsan's "I"
                "give me a yes or no question": "give me yes or no questions",   # Ahsan: "you can't give me yes or no questions"
                # Ep 4 v4 audio (DeepFilterNet on Omar's mic)
                "arties for 45": "aunties for 45",
                "a ninja judge's silence opinion": "a ninja just sounds appealing",   # "...being a ninja just sounds appealing"
                "and just probably not destroyed instead": "and just permanently destroy it instead",
                "about rested development": "about Arrested Development",
                "obvious ones are barely counting": "obvious ones that barely count",
                "obvious ones are barely counted": "obvious ones that barely count",
                "coilet paper": "toilet paper",
                "i've got an app": "Quran app",                    # Omar: "Quran app, it's called Prayers, I think"
                "i'm walking in seven": "I'm locking in seven"}
json.dump({"_comment": "Episode 4 Shorts - generated by edit/make_shorts.py", "caption_fixes": fixes,
           "caption_phrase_fixes": phrase_fixes, "shorts": SHORTS},
          open(os.path.join(HERE, "shorts.json"), "w"), indent=1)
print("shorts.json:", len(SHORTS), "Shorts")
