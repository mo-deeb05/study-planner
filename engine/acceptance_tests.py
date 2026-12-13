from datetime import date, timedelta
from engine import (build_plan, slack, cumulative_warnings, slots_of, day_slots,
                    spaced_reviews, city_times, prayer_times, windows_of, window_slots,
                    place_in_windows)

T = date(2026, 12, 15)          # الثلاثاء
FAILS = 0


def check(name, cond, extra=None):
    global FAILS
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else "  :: " + str(extra)))
    if not cond:
        FAILS += 1


def cap_of(p, sess=45, normal_min=180, light_min=45):
    if p['kind'] == 'exam':
        return 1
    if p['kind'] == 'buffer':
        return 0
    if p['kind'] == 'light':
        return slots_of(light_min, sess)
    return slots_of(normal_min, sess)


def show(title, subs, **kw):
    plan, rem, warn = build_plan(subs, T, **kw)
    print("\n==", title)
    for d, p in list(plan.items())[:6]:
        body = " · ".join(f"{sid}:{t}" for sid, t in p['sessions']) or "—"
        print(f"  {d.strftime('%d/%m')} {p['kind']:7s} | {body}")
    print("   ناقص:", {k: v for k, v in rem.items() if v > 0} or "مفيش")
    print("   تحذير تراكمي:", warn or "مفيش")
    return plan, rem, warn


# ---------- ١) ليلة امتحان ----------
subs = [dict(id=1, name='س', exam=T + timedelta(days=1), total=6, done=0, conf=3, weak=2),
        dict(id=2, name='ص', exam=T + timedelta(days=3), total=6, done=0, conf=2, weak=1)]
plan, rem, warn = show("١) ليلة امتحان", subs)
day_before = [p for d, p in plan.items() if d == T]
check('١: تثبيت للمادة اللي امتحانها بكرة في يوم قبل الامتحان',
      any(t == 'consolidate' and sid == 1 for sid, t in day_before[0]['sessions']), day_before[0]['sessions'])
check('١: مفيش جلسة للمادة بعد امتحانها',
      all(not (sid == 1 and d >= subs[0]['exam']) for d, p in plan.items() for sid, t in p['sessions']))
check('١: مفيش يوم بيتعدى سعته', all(len(p['sessions']) <= cap_of(p) for p in plan.values()))

# ---------- ٢) امتحانين نفس اليوم ----------
subs = [dict(id=1, name='ع', exam=T + timedelta(days=3), total=5, done=0, conf=2, weak=3),
        dict(id=2, name='ف', exam=T + timedelta(days=3), total=5, done=0, conf=4, weak=1)]
plan, rem, warn = show("٢) امتحانين نفس اليوم", subs)
check('٢: مفيش جلسة لأي مادة يوم الامتحان ولا بعده',
      all(not (d >= subs[0]['exam']) for d, p in plan.items() for sid, t in p['sessions']))
check('٢: تثبيت للمادتين قبل الامتحان المشترك',
      sum(1 for d, p in plan.items() if d < subs[0]['exam'] for sid, t in p['sessions'] if t == 'consolidate') >= 1)
check('٢: التحذير بيظهر لما المطلوب يعدّي السعة', bool(warn) == (sum(rem.values()) > 0), (warn, rem))

# ---------- ٣) الخلوص ----------
subs = [dict(id=1, name='أ', exam=T + timedelta(days=1), total=1, done=0),
        dict(id=2, name='ب', exam=T + timedelta(days=3), total=9, done=0)]
plan, rem, warn = show("٣) الخلوص", subs, normal_min=180)
first_day = plan[T]['sessions']
check('٣: الخلوص بيتحسب صح (المادة ب خلوصها ≤ ٠)', slack(subs[1], T, 3) <= 0 and slack(subs[0], T, 3) > 0,
      (slack(subs[0], T, 3), slack(subs[1], T, 3)))
check('٣: المادة الحرجة بتاخد جلسة في أول يوم',
      any(sid == 2 and t == 'study' for sid, t in first_day), first_day)
check('٣: التثبيت بيسبق المذاكرة في نفس اليوم',
      first_day and first_day[0][1] == 'consolidate', first_day)

# ---------- ٤) استحالة جماعية ----------
subs = [dict(id=1, name='م', exam=T + timedelta(days=1), total=3, done=0),
        dict(id=2, name='ن', exam=T + timedelta(days=1), total=3, done=0)]
plan, rem, warn = show("٤) استحالة جماعية", subs, normal_min=180)
check('٤: تحذير عجز للمواد المستحيلة', bool(warn) and warn[0]['deficit'] > 0, warn)
check('٤: العجز = المطلوب - السعة',
      warn and warn[0]['deficit'] == warn[0]['required'] - warn[0]['capacity'], warn)
check('٤: الخطة مش بتتجاوز السقف رغم الاستحالة',
      all(len(p['sessions']) <= cap_of(p) for p in plan.values()))

# ---------- ٥) التحذير التراكمي بسعة كل نوع يوم ----------
check('٥: سعة اليوم الاحتياطي صفر', day_slots(date(2026, 12, 18), subs) == 0, day_slots(date(2026, 12, 18), subs))
check('٥: سعة اليوم الخفيف سقفه ÷ مدة الجلسة', day_slots(date(2026, 12, 16), subs) == 1, day_slots(date(2026, 12, 16), subs))
check('٥: سعة اليوم العادي سقفه ÷ مدة الجلسة', day_slots(date(2026, 12, 17), subs) == 4, day_slots(date(2026, 12, 17), subs))
one = [dict(id=1, name='س', exam=T + timedelta(days=5), total=14, done=0, conf=3, weak=0)]
real = cumulative_warnings(one, T, slots_of(180, 45), 5, sess=45, light_min=45, normal_min=180)
naive_cap = 5 * slots_of(180, 45)          # لو كل يوم اتاخد بسقف اليوم العادي
check('٥: التحذير مبني على سعة الأيام بنوعها', bool(real) and real[0]['capacity'] < naive_cap,
      {'capacity': real[0]['capacity'] if real else None, 'naive': naive_cap})
check('٥: العجز ظهر والطريقة القديمة كانت هتخفيه', bool(real) and real[0]['required'] <= naive_cap and real[0]['deficit'] > 0,
      real)
check('٥: السعة = مجموع سعات الأيام بنوعها (٤+١+٤+٠+٤)', real and real[0]['capacity'] == 13, real)

# ---------- ٦) المراجعات المتباعدة (بند ١٠) ----------
subs = [dict(id=1, name='خلصانة', exam=T + timedelta(days=15), total=2, done=2, conf=3, weak=0),
        dict(id=2, name='شغالين', exam=T + timedelta(days=5), total=6, done=0, conf=3, weak=0)]
plan, rem, _ = build_plan(subs, T, normal_min=180, sess=45)
plan, added = spaced_reviews(plan, subs, T, sess=45, last_done={1: T})
check('١٠: المراجعة بتتولد لمادة خلصت', len(added) > 0, added)
check('١٠: مفيش مراجعة بعد الامتحان',
      not [d for d in plan if any(t == 'review' for _, t in plan[d]['sessions']) and (subs[0]['exam'] - d).days <= 0])
check('١٠: مفيش تجاوز لسعة اليوم (مفيش إزاحة لجلسة شغالة)',
      all(len(plan[d]['sessions']) <= cap_of(plan[d]) for d in plan))
subs2 = [dict(id=1, name='خلصانة', exam=T + timedelta(days=15), total=1, done=1, conf=3, weak=0),
         dict(id=2, name='قريبة', exam=T + timedelta(days=3), total=30, done=0, conf=2, weak=0)]
plan2, _, _ = build_plan(subs2, T, normal_min=180, sess=45)
before = {d: [t for _, t in plan2[d]['sessions']] for d in plan2}
plan2, added2 = spaced_reviews(plan2, subs2, T, sess=45, last_done={1: T})
check('١٠: المراجعة مش بتشيل ولا بتستبدل جلسة شغالة',
      all(before[d] == [t for _, t in plan2[d]['sessions'] if t != 'review'] for d in plan2))
days = sorted(d for sid, d in added)
check('١٠: المراجعات متباعدة', all((days[i] - days[i - 1]).days >= 2 for i in range(1, len(days))), days)
check('١٠: عدد المراجعات محدود', len(added) <= 2, added)

# ---------- ٠.٢.٨: نوافذ الصلاة ----------
D = date(2026, 12, 14)
times = city_times('cairo', D, 2.0)
wins = windows_of(times)
check('١١: الخمس صلوات بتطلّع ٥ نوافذ', times is not None and len(wins) == 5, wins)
check('١١: النوافذ مرتبة وكل واحدة ليها طول', all(a < b for a, b in wins), wins)
check('١١: النوافذ جوه اليوم', all(0 <= a and b <= 24 * 60 for a, b in wins), wins)
check('١١: المواعيد زي جداول الهيئة المصرية (±دقيقة)',
      times is not None and abs(times['fajr'] - (5 * 60 + 10)) <= 1 and abs(times['dhuhr'] - (11 * 60 + 50)) <= 1
      and abs(times['isha'] - (18 * 60 + 20)) <= 1, times)

# نافذة أقصر من الجلسة ملهاش جلسة
short = {'fajr': 300, 'sunrise': 320, 'dhuhr': 340, 'asr': 360, 'maghrib': 380, 'isha': 400}
short_wins = windows_of(short)
check('١١: نافذة ٢٠ دقيقة مش شايلة جلسة ٤٥', window_slots(short_wins, 45) == 0, short_wins)
subs_p = [dict(id=1, name='رياضة', exam=D + timedelta(days=10), total=8, done=0, conf=3, weak=0)]
plan_s, _, _ = build_plan(subs_p, D, days=3, normal_min=180, sess=45, windows={D: short_wins})
check('١١: يوم كله نوافذ قصيرة مبياخدش جلسات', len(plan_s[D]['sessions']) == 0, plan_s[D]['sessions'])

# جلسات النهارده بتقع جوه النوافذ وبكامل مدتها
plan_w, _, _ = build_plan(subs_p, D, days=3, normal_min=180, sess=45, windows={D: wins})
starts = plan_w[D]['slots']
check('١١: كل جلسة ليها بداية جوه نافذة',
      len(starts) > 0 and all(s is not None and any(a <= s and s + 45 <= b for a, b in wins) for s in starts), starts)
check('١١: الجلسات مش متداخلة', all(starts[i] + 45 <= starts[i + 1] for i in range(len(starts) - 1)), starts)
check('١١: عدد الجلسات مبيعديش اللي النوافذ شايلاه',
      len(plan_w[D]['sessions']) <= window_slots(wins, 45), (plan_w[D]['sessions'], window_slots(wins, 45)))

# تغيير المدينة بيغيّر المواعيد والنوافذ
aswan = city_times('aswan', D, 2.0)
check('١١: تغيير المدينة بيغيّر المواعيد',
      aswan is not None and aswan['fajr'] != times['fajr'] and aswan['maghrib'] != times['maghrib'],
      (times, aswan))
check('١١: تغيير المدينة بيغيّر النوافذ', windows_of(aswan) != wins, (wins, windows_of(aswan)))

# المواعيد مش متاحة: الخطة بتتولد عادي على اليوم كله
plan_fb, _, _ = build_plan(subs_p, D, days=3, normal_min=180, sess=45, windows=None)
plan_fb2, _, _ = build_plan(subs_p, D, days=3, normal_min=180, sess=45, windows={D: None})
check('١١: من غير مواعيد الخطة بتتولد عادي',
      len(plan_fb[D]['sessions']) > 0 and len(plan_fb2[D]['sessions']) == len(plan_fb[D]['sessions']),
      (len(plan_fb[D]['sessions']), len(plan_fb2[D]['sessions'])))
check('١١: من غير مواعيد مفيش بدايات مزيفة', plan_fb[D]['slots'] == [None] * len(plan_fb[D]['sessions']), plan_fb[D]['slots'])
check('١١: الحساب المستحيل بيرجع None', prayer_times(date(2026, 6, 21), 89.0, 31.0, 2.0) is None)

print("\n" + ("كل الاختبارات نجحت" if not FAILS else str(FAILS) + " اختبار فشل"))
raise SystemExit(1 if FAILS else 0)
