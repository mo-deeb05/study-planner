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


# ===== اختبارات بند ١٠: المراجعات المتباعدة =====
# كل تأكيد هنا مكتوب على نص البند نفسه، مش على كود الصفحة.

def _check(name, cond, extra=None):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else "  :: " + str(extra)))
    return cond


def reviews_tests():
    from engine import spaced_reviews, slots_of
    fails = 0

    # (١) مادة خلصت جلساتها -> مراجعة تتولد تلقائي
    subs = [dict(id=1, name='خلصانة', exam=T + timedelta(days=15), total=2, done=2, conf=3, weak=0),
            dict(id=2, name='شغالين', exam=T + timedelta(days=5), total=6, done=0, conf=3, weak=0)]
    plan, rem, _ = build_plan(subs, T, normal_min=180, sess=45)
    plan, added = spaced_reviews(plan, subs, T, sess=45, last_done={1: T})
    fails += not _check('١٠: المراجعة بتتولد لمادة خلصت', len(added) > 0, added)

    # (٢) مش بعد الامتحان ولا يومه
    after = [d for d in plan if any(t == 'review' for _, t in plan[d]['sessions']) and (subs[0]['exam'] - d).days <= 0]
    fails += not _check('١٠: مفيش مراجعة بعد الامتحان', not after, after)

    # (٣) مش بتزيح جلسة لسه مخلصتش: العدد الكلي ما بيزيدش عن سعة اليوم
    def cap(d, p):
        return 1 if p['kind'] == 'exam' else (0 if p['kind'] == 'buffer' else slots_of(180, 45))
    over = [d for d in plan if len(plan[d]['sessions']) > cap(d, plan[d])]
    fails += not _check('١٠: مفيش تجاوز لسعة اليوم (مفيش إزاحة لجلسة شغالة)', not over, over)

    # (٤) الأولوية للجلسات اللي لسه مخلصتش: المراجعة مش بتشيل جلسة موجودة
    subs2 = [dict(id=1, name='خلصانة', exam=T + timedelta(days=15), total=1, done=1, conf=3, weak=0),
             dict(id=2, name='قريبة', exam=T + timedelta(days=3), total=30, done=0, conf=2, weak=0)]
    plan2, _, _ = build_plan(subs2, T, normal_min=180, sess=45)
    before = {d: [t for _, t in plan2[d]['sessions']] for d in plan2}
    plan2, added2 = spaced_reviews(plan2, subs2, T, sess=45, last_done={1: T})
    kept = all(before[d] == [t for _, t in plan2[d]['sessions'] if t != 'review'] for d in plan2)
    fails += not _check('١٠: المراجعة مش بتشيل ولا بتستبدل جلسة شغالة', kept)

    # (٥) التباعد والحد الأقصى
    days = sorted(d for sid, d in added)
    spaced = all((days[i] - days[i - 1]).days >= 2 for i in range(1, len(days)))
    fails += not _check('١٠: المراجعات متباعدة', spaced, days)
    fails += not _check('١٠: عدد المراجعات محدود', len(added) <= 2, added)
    return fails


if __name__ == '__main__':
    print('\n== اختبارات المراجعات المتباعدة ==')
    f = reviews_tests()
    print('\n' + ('كل اختبارات المراجعات نجحت' if not f else str(f) + ' فشل'))
