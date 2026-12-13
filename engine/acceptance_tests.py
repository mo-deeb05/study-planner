from datetime import date, timedelta
from engine import build_plan, slack, cumulative_warnings, slots_of
T = date(2026, 12, 15)
def show(title, subs, **kw):
    plan, rem, warn = build_plan(subs, T, **kw)
    print("==", title)
    for d, p in list(plan.items())[:6]:
        body = " · ".join(f"{sid}:{t}" for sid, t in p['sessions']) or "—"
        print(f"  {d.strftime('%d/%m')} {p['kind']:7s} | {body}")
    print("   ناقص:", {k: v for k, v in rem.items() if v > 0} or "مفيش")
    print("   تحذير تراكمي:", warn or "مفيش")
    print()

show("١) ليلة امتحان", [dict(id=1, name='س', exam=T+timedelta(days=1), total=6, done=0, conf=3, weak=2),
                       dict(id=2, name='ص', exam=T+timedelta(days=3), total=6, done=0, conf=2, weak=1)])
show("٢) امتحانين نفس اليوم", [dict(id=1, name='ع', exam=T+timedelta(days=3), total=5, done=0, conf=2, weak=3),
                             dict(id=2, name='ف', exam=T+timedelta(days=3), total=5, done=0, conf=4, weak=1)])
show("٣) الخلوص", [dict(id=1, name='أ', exam=T+timedelta(days=1), total=1, done=0),
                  dict(id=2, name='ب', exam=T+timedelta(days=3), total=9, done=0)], normal_min=180)
show("٤) استحالة جماعية", [dict(id=1, name='م', exam=T+timedelta(days=1), total=3, done=0),
                          dict(id=2, name='ن', exam=T+timedelta(days=1), total=3, done=0)], normal_min=180)
