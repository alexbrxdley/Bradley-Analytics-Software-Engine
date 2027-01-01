"""The advanced stats of every player and team season, worked out from the site's own saved NBA box-score totals
(the "database" branch). Nothing here is copied from another site: these are the published formulas, run on the NBA's numbers.

  players  PER        John Hollinger's player efficiency rating (league average 15)
           ORTG/DRTG  Dean Oliver's individual offensive and defensive ratings (points per 100 possessions)
           OWS DWS WS WS/48   win shares
           OBPM DBPM BPM VORP box plus/minus 2.0 (Daniel Myers) and value over replacement
           ORB% DRB%  share of the available rebounds while on the floor
  teams    MOV SOS SRS  margin, strength of schedule, and the two together
           PW PL        the record the points say they should have had
           the four factors, theirs and their opponents'

They need turnovers counted, so they start in 1977-78. Our numbers can differ a little from other sites' (possessions are
estimated, and a player's listed position is only Guard / Forward / Center here).  Standard library only."""

# a player's season row / a team's season sums, as make_database_pages.py has them
SEASON, TID, ABBR, AGE, GP, GS, MIN, FGM, FGA, FG3M, FG3A, FTM, FTA, OREB, DREB, REB, AST, STL, BLK, TOV, PF, PTS = range(22)
T_MIN, T_FGM, T_FGA, T_FG3M, T_FG3A, T_FTM, T_FTA, T_OREB, T_DREB, T_REB, T_AST, T_STL, T_BLK, T_TOV, T_PF, T_PTS = range(7, 23)
KEYS = ["PER", "ORTG", "DRTG", "OWS", "DWS", "WS", "WS/48", "OBPM", "DBPM", "BPM", "VORP", "ORB%", "DRB%"]
FIRST = "1977-78"
LISTED = {"G": 1.5, "G-F": 2.5, "F-G": 2.5, "F": 3.5, "F-C": 4.4, "C-F": 4.6, "C": 5.0}


def _d(a, b, z=0.0):
    return a / b if b else z


def possessions(a, b):
    """One side's possessions over a season, from both sides' totals."""
    def one(x, y):
        return x[T_FGA] + 0.4 * x[T_FTA] - 1.07 * _d(x[T_OREB], x[T_OREB] + y[T_DREB]) * (x[T_FGA] - x[T_FGM]) + x[T_TOV]
    return 0.5 * (one(a, b) + one(b, a))


def listed_position(pos):
    p = "-".join(w[:1] for w in str(pos or "").upper().replace(" ", "").split("-"))
    return LISTED.get(p, 3.0)


class League:
    """One season: every team's sums (totals[(tid, season)] from make_database_pages.team_season_totals) and games."""
    def __init__(self, season, totals, games):
        self.season = season
        self.t = {tid: t for (tid, s), t in totals.items() if s == season and t["g"]}
        self.ok = season >= FIRST and bool(self.t) and all(all(t["has"][i] for i in range(7, 23)) for t in self.t.values())
        if season >= "1946-47":
            self._srs(games)
        if not self.ok:
            return
        L = [0.0] * 24
        for t in self.t.values():
            for i in range(7, 23):
                L[i] += t["tm"][i]
            t["poss"] = possessions(t["tm"], t["op"])
            t["pace"] = 48 * t["poss"] / (t["tm"][T_MIN] / 5)
        self.L = L
        mp = L[T_MIN]
        self.pace = sum(t["pace"] * t["tm"][T_MIN] for t in self.t.values()) / mp
        poss = sum(t["poss"] for t in self.t.values())
        self.ppp = L[T_PTS] / poss
        self.ppg = L[T_PTS] / sum(t["g"] for t in self.t.values())
        self.factor = 2 / 3 - (0.5 * (L[T_AST] / L[T_FGM])) / (2 * (L[T_FGM] / L[T_FTM]))
        self.vop = L[T_PTS] / (L[T_FGA] - L[T_OREB] + L[T_TOV] + 0.44 * L[T_FTA])
        self.drbp = (L[T_REB] - L[T_OREB]) / L[T_REB]

    # ---- margin, schedule, and the two together: each team's rating is its margin plus its opponents' average rating
    def _srs(self, games):
        opp, mov = {}, {}
        by = {}
        for r in games:
            by.setdefault(r[3], []).append(r)
        for g in by.values():
            if len(g) == 2 and g[0][T_PTS] is not None and g[1][T_PTS] is not None:
                for a, b in ((g[0], g[1]), (g[1], g[0])):
                    opp.setdefault(int(a[0]), []).append(int(b[0]))
                    mov.setdefault(int(a[0]), []).append(a[T_PTS] - b[T_PTS])
        m = {k: sum(v) / len(v) for k, v in mov.items()}
        r = dict(m)
        for _ in range(400):
            new = {k: m[k] + sum(r[o] for o in opp[k]) / len(opp[k]) for k in m}
            mean = sum(new.values()) / max(1, len(new))
            new = {k: 0.5 * (v - mean) + 0.5 * r[k] for k, v in new.items()}
            if max((abs(new[k] - r[k]) for k in new), default=0) < 1e-6:
                r = new
                break
            r = new
        self.srs = {k: (m[k], r[k] - m[k], r[k]) for k in m}

    def team(self, tid):
        """What the team page adds: margin, schedule, expected record, four factors."""
        t = self.t.get(tid)
        out = {}
        if tid in getattr(self, "srs", {}):
            mov, sos, srs = self.srs[tid]
            out.update({"MOV": round(mov, 2), "SOS": round(sos, 2), "SRS": round(srs, 2)})
        if t and t["has"][T_PTS] and t["op"][T_PTS]:
            a, b = t["tm"][T_PTS] ** 14, t["op"][T_PTS] ** 14
            pw = round(t["g"] * a / (a + b))
            out.update({"PW": pw, "PL": t["g"] - pw})
        if self.ok and t:
            a, b = t["tm"], t["op"]
            for x, y, pre in ((a, b, ""), (b, a, "O_")):
                out[pre + "eFG%"] = round(100 * (x[T_FGM] + 0.5 * x[T_FG3M]) / x[T_FGA], 1)
                out[pre + "TOV%"] = round(100 * x[T_TOV] / (x[T_FGA] + 0.44 * x[T_FTA] + x[T_TOV]), 1)
                out[pre + "FT/FGA"] = round(x[T_FTM] / x[T_FGA], 3)
            out["ORB%"] = round(100 * a[T_OREB] / (a[T_OREB] + b[T_DREB]), 1)
            out["DRB%"] = round(100 * a[T_DREB] / (a[T_DREB] + b[T_OREB]), 1)
        return out

    # ---- the players
    def players(self, rows):
        """rows: [(pid, his row with one team, listed position)] -> {pid: {stat: value}}, a traded player's teams together, and
        {(pid, team id): {...}} for each of his teams."""
        if not self.ok:
            return {}
        use = [(pid, r, pos) for pid, r, pos in rows if int(r[TID] or 0) in self.t and r[MIN]
               and all(isinstance(r[i], (int, float)) for i in range(MIN, PTS + 1))]
        st = [dict(pid=pid, r=r, t=self.t[int(r[TID])], pos0=listed_position(pos)) for pid, r, pos in use]
        for s in st:
            self._rate(s)
        # PER: scaled so that the league's average, by minutes, is 15
        mp = sum(s["r"][MIN] for s in st)
        avg = _d(sum(s["aper"] * s["r"][MIN] for s in st), mp, 1)
        self._bpm(st)
        by = {}
        for s in st:
            by.setdefault(s["pid"], []).append(s)
        out = {}
        groups = [(pid, L) for pid, L in by.items()] + [((s["pid"], int(s["r"][TID])), [s]) for s in st]
        for pid, L in groups:
            m = sum(s["r"][MIN] for s in L)
            w = lambda k, by=None: _d(sum(s[k] * (s[by] if by else s["r"][MIN]) for s in L), sum((s[by] if by else s["r"][MIN]) for s in L))  # noqa: E731
            ows, dws = sum(s["ows"] for s in L), sum(s["dws"] for s in L)
            out[pid] = {"PER": round(15 * w("aper") / avg, 1),
                        "ORTG": round(100 * _d(sum(s["pprod"] for s in L), sum(s["tposs"] for s in L))) or None, "DRTG": round(w("drtg")),
                        "OWS": round(ows, 1), "DWS": round(dws, 1), "WS": round(ows + dws, 1), "WS/48": round(48 * (ows + dws) / m, 3),
                        "OBPM": round(w("obpm"), 1), "DBPM": round(w("bpm") - w("obpm"), 1), "BPM": round(w("bpm"), 1),
                        "VORP": round(sum(s["vorp"] for s in L), 1), "ORB%": round(w("orbp"), 1), "DRB%": round(w("drbp"), 1)}
        return out

    def _rate(self, s):
        r, tm, op, L = s["r"], s["t"]["tm"], s["t"]["op"], self.L
        mp, fg, fga, ft, fta, p3, ast, orb, pts = (r[i] for i in (MIN, FGM, FGA, FTM, FTA, FG3M, AST, OREB, PTS))
        drb, stl, blk, tov, pf = r[DREB], r[STL], r[BLK], r[TOV], r[PF]
        tmp, poss, pace = tm[T_MIN], s["t"]["poss"], s["t"]["pace"]
        q5 = mp / (tmp / 5)
        s["share"] = q5
        s["orbp"] = 100 * _d(orb, q5 * (tm[T_OREB] + op[T_DREB]))
        s["drbp"] = 100 * _d(drb, q5 * (tm[T_DREB] + op[T_OREB]))
        # PER
        v, d, ta = self.vop, self.drbp, tm[T_AST] / tm[T_FGM]
        u = (p3 + 2 / 3 * ast + (2 - self.factor * ta) * fg + ft * 0.5 * (1 + (1 - ta) + 2 / 3 * ta) - v * tov - v * d * (fga - fg)
             - v * 0.44 * (0.44 + 0.56 * d) * (fta - ft) + v * (1 - d) * drb + v * d * orb + v * stl + v * d * blk
             - pf * (L[T_FTM] / L[T_PF] - 0.44 * L[T_FTA] / L[T_PF] * v)) / mp
        s["aper"] = u * self.pace / pace
        # points produced and possessions used
        q_ast = q5 * (1.14 * (tm[T_AST] - ast) / tm[T_FGM]) + _d(tm[T_AST] / tmp * mp * 5 - ast, tm[T_FGM] / tmp * mp * 5 - fg) * (1 - q5)
        a_pts = _d(pts - ft, 2 * fga)
        fg_part = fg * (1 - 0.5 * a_pts * q_ast)
        others = _d((tm[T_PTS] - tm[T_FTM]) - (pts - ft), 2 * (tm[T_FGA] - fga))
        ast_part = 0.5 * others * ast
        miss = 1 - _d(ft, fta, 1)
        ft_part = (1 - miss ** 2) * 0.4 * fta
        t_sc = tm[T_FGM] + (1 - (1 - tm[T_FTM] / tm[T_FTA]) ** 2) * tm[T_FTA] * 0.4
        t_orb = tm[T_OREB] / (tm[T_OREB] + op[T_DREB])
        t_play = t_sc / (tm[T_FGA] + tm[T_FTA] * 0.4 + tm[T_TOV])
        w = (1 - t_orb) * t_play / ((1 - t_orb) * t_play + t_orb * (1 - t_play))
        keep = 1 - tm[T_OREB] / t_sc * w * t_play
        orb_part = orb * w * t_play
        s["tposs"] = (fg_part + ast_part + ft_part) * keep + orb_part + (fga - fg) * (1 - 1.07 * t_orb) + miss ** 2 * 0.4 * fta + tov
        pp_fg = 2 * (fg + 0.5 * p3) * (1 - 0.5 * a_pts * q_ast)
        pp_ast = 2 * _d(tm[T_FGM] - fg + 0.5 * (tm[T_FG3M] - p3), tm[T_FGM] - fg) * 0.5 * others * ast
        s["pprod"] = (pp_fg + pp_ast + ft) * keep + orb * w * t_play * (tm[T_PTS] / t_sc)
        # stops
        dor = op[T_OREB] / (op[T_OREB] + tm[T_DREB])
        dfg = op[T_FGM] / op[T_FGA]
        fm = dfg * (1 - dor) / (dfg * (1 - dor) + (1 - dfg) * dor)
        st = stl + blk * fm * (1 - 1.07 * dor) + drb * (1 - fm) \
            + ((op[T_FGA] - op[T_FGM] - tm[T_BLK]) / tmp * fm * (1 - 1.07 * dor) + (op[T_TOV] - tm[T_STL]) / tmp) * mp \
            + pf / tm[T_PF] * 0.4 * op[T_FTA] * (1 - op[T_FTM] / op[T_FTA]) ** 2
        stop = st * op[T_MIN] / (poss * mp)
        t_dr = 100 * op[T_PTS] / poss
        dpsp = op[T_PTS] / (op[T_FGM] + (1 - (1 - op[T_FTM] / op[T_FTA]) ** 2) * op[T_FTA] * 0.4)
        s["drtg"] = t_dr + 0.2 * (100 * dpsp * (1 - stop) - t_dr)
        # win shares
        ppw = 0.32 * self.ppg * pace / self.pace
        s["ows"] = (s["pprod"] - 0.92 * self.ppp * s["tposs"]) / ppw
        s["dws"] = mp / tmp * poss * (1.08 * self.ppp - s["drtg"] / 100) / ppw

    def _bpm(self, st):
        """Box plus/minus 2.0: a weight for each box-score stat per 100 possessions, by how big a player's position and how
        much of a creator he is; then moved so the team's players add up to how good the team was."""
        teams = {}
        for s in st:
            teams.setdefault(id(s["t"]), []).append(s)
        clamp = lambda v: max(1.0, min(5.0, v))  # noqa: E731

        def centre(P, key, want=3.0):
            # the five on the floor average a three
            sh = 0.0
            for _ in range(6):
                v = [clamp(s[key] + sh) for s in P]
                sh += want - _d(sum(a * s["r"][MIN] for a, s in zip(v, P)), sum(s["r"][MIN] for s in P), want)
            for s in P:
                s[key] = clamp(s[key] + sh)
        for P in teams.values():
            t = P[0]["t"]
            tm, op = t["tm"], t["op"]
            tid = int(P[0]["r"][TID])
            tsa = tm[T_FGA] + 0.44 * tm[T_FTA]
            tpt = tm[T_PTS] / tsa
            thr = tsa * 0.33
            for s in P:
                r, q = s["r"], s["share"]
                f = lambda i, j: _d(r[i], tm[j] * q)  # noqa: E731
                s["pos"] = 2.130 + 8.668 * f(REB, T_REB) - 2.486 * f(STL, T_STL) + 0.992 * f(PF, T_PF) - 3.536 * f(AST, T_AST) + 1.667 * f(BLK, T_BLK)
                s["pos"] = (s["pos"] * r[MIN] + s["pos0"] * 50) / (r[MIN] + 50)
                s["ptsa"] = r[FGA] + 0.44 * r[FTA]
                over = r[PTS] - s["ptsa"] * (tpt - 0.33)
                s["role"] = 6.0 - 6.642 * f(AST, T_AST) - 8.544 * _d(over, thr * q)
                s["role"] = (s["role"] * r[MIN] + 4.0 * 50) / (r[MIN] + 50)
            centre(P, "pos")
            centre(P, "role")
            for s in P:
                r = s["r"]
                k = 100 / (t["poss"] * s["share"])
                p, c = (s["pos"] - 1) / 4, (s["role"] - 1) / 4
                mix = lambda a, b, z: a + (b - a) * z  # noqa: E731
                pt = (r[PTS] - s["ptsa"] * (tpt - 1.0)) * k
                x = lambda i: r[i] * k  # noqa: E731
                s["raw"] = 0.860 * pt + 0.389 * x(FG3M) + mix(0.580, 1.034, p) * x(AST) - 0.964 * x(TOV) + mix(0.613, 0.181, p) * x(OREB) \
                    + mix(0.116, 0.181, p) * x(DREB) + mix(1.369, 1.008, p) * x(STL) + mix(1.327, 0.703, p) * x(BLK) - 0.367 * x(PF) \
                    + mix(-0.560, -0.780, c) * x(FGA) + mix(-0.246, -0.343, c) * x(FTA) \
                    + (-0.818 * (3 - s["pos"]) / 2 if s["pos"] < 3 else 0) + mix(-2.774, 2.774, c)
                s["rawo"] = 0.605 * pt + 0.477 * x(FG3M) + 0.476 * x(AST) + mix(-0.579, -0.882, p) * x(TOV) + mix(0.606, 0.422, p) * x(OREB) \
                    + mix(-0.112, 0.103, p) * x(DREB) + mix(0.177, 0.294, p) * x(STL) + mix(0.725, 0.097, p) * x(BLK) - 0.439 * x(PF) \
                    + mix(-0.330, -0.472, c) * x(FGA) + mix(-0.145, -0.208, c) * x(FTA) \
                    + (-1.698 * (3 - s["pos"]) / 2 if s["pos"] < 3 else 0) + mix(-0.860, 0.860, c)
            # how good the team was per 100 possessions, its schedule counted, and a leading team's letting up given back
            mov, sos, srs = self.srs.get(tid, (0, 0, 0))
            net = 100 * (tm[T_PTS] - op[T_PTS]) / t["poss"] + sos * 100 / t["pace"]
            off = 100 * (tm[T_PTS] / t["poss"] - self.ppp) + sos * 50 / t["pace"]
            lead = 0.35 / 2 * (net * t["pace"] / 100 / 2)
            tot = sum(s["share"] for s in P) or 5
            a = (net + lead - sum(s["raw"] * s["share"] for s in P)) / tot
            ao = (off + lead / 2 - sum(s["rawo"] * s["share"] for s in P)) / tot
            for s in P:
                s["bpm"], s["obpm"] = s["raw"] + a, s["rawo"] + ao
                s["vorp"] = (s["bpm"] + 2.0) * s["share"] * t["g"] / 82
