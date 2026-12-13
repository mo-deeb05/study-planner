from datetime import date, timedelta
from math import floor

def slots_of(cap_min, sess):
    return cap_min // sess

def days_before(exam, today):
    """أيام المذاكرة: شاملة النهارده، مش شاملة يوم الامتحان"""
    return max((exam - today).days, 0)

def remaining(s):
    return max(s['total'] - s.get('done', 0), 0)

def urgency(days_left):
    if days_left <= 1: return 1.0
    return min(1.0, 7.0 / days_left)

def need_norm(s):
    return min(1.0, remaining(s) / 20.0)

def conf_pen(s):
    c = s.get('conf')
    if c is None: c = 3          # قيمة محايدة ثابتة
    return (5 - c) / 4.0

def weak_pen(s):
    w = s.get('weak') or 0
    return min(w, 5) / 5.0

def score(s, today):
    dl = max((s['exam'] - today).days, 1)
    return (0.50 * urgency(dl) + 0.25 * need_norm(s)
            + 0.15 * conf_pen(s) + 0.10 * weak_pen(s))

def slack(s, today, subcap):
    return days_before(s['exam'], today) * subcap - remaining(s)

def order(subs, today, subcap):
    def key(s):
        crit = 0 if slack(s, today, subcap) <= 0 else 1
        return (crit, -score(s, today), s['exam'], -remaining(s), s['id'])
    return sorted(subs, key=key)

def day_slots(d, subs, sess=45, light_min=45, normal_min=180,
              buffer_weekday=4, light_weekdays=(2, 6)):
    """سعة اليوم بالسعات حسب نوعه: امتحان ١، احتياطي ٠، خفيف = سقف خفيف ÷ مدة الجلسة، عادي = سقف اليوم ÷ مدة الجلسة."""
    if any(s['exam'] == d for s in subs):
        return 1
    if d.weekday() == buffer_weekday:
        return 0
    if d.weekday() in light_weekdays:
        return slots_of(light_min, sess)
    return slots_of(normal_min, sess)


def cumulative_warnings(subs, today, cap_slots, subcap, horizon_days=60,
                        sess=45, light_min=45, normal_min=180,
                        buffer_weekday=4, light_weekdays=(2, 6)):
    """تنبيه مبكر بالعجز. السعة بتتحسب لكل يوم بنوعه، مش بسقف اليوم العادي."""
    out = []
    exams = sorted({s['exam'] for s in subs if s['exam'] > today})
    for H in exams:
        req = sum(remaining(s) for s in subs if s['exam'] <= H and remaining(s) > 0)
        cap = 0
        d = today
        while d < H:
            active = [s for s in subs if s['exam'] > d and remaining(s) > 0]
            if active:
                cap += min(day_slots(d, subs, sess, light_min, normal_min, buffer_weekday, light_weekdays),
                           subcap * len(active))
            d += timedelta(days=1)
        if req > cap:
            out.append({'exam': H, 'required': req, 'capacity': cap, 'deficit': req - cap})
    return out

def build_plan(subs, today, days=30, normal_min=180, light_min=45,
               buffer_weekday=4, light_weekdays=(2, 6), sess=45, subcap=3):
    subs = [dict(s) for s in subs]
    rem = {s['id']: remaining(s) for s in subs}
    plan = {}
    warn = cumulative_warnings(subs, today, slots_of(normal_min, sess), subcap,
                               sess=sess, light_min=light_min, normal_min=normal_min,
                               buffer_weekday=buffer_weekday, light_weekdays=light_weekdays)
    for i in range(days):
        d = today + timedelta(days=i)
        exams_today = [s for s in subs if s['exam'] == d]
        if exams_today:
            cap_sl, kind = 1, 'exam'
        elif d.weekday() == buffer_weekday:
            cap_sl, kind = 0, 'buffer'
        elif d.weekday() in light_weekdays:
            cap_sl, kind = slots_of(light_min, sess), 'light'
        else:
            cap_sl, kind = slots_of(normal_min, sess), 'normal'
        active = [s for s in subs if s['exam'] > d and rem[s['id']] > 0]
        used = {}
        day_plan = []
        left = cap_sl
        if active:
            for s in order(active, d, subcap):
                if (s['exam'] - d).days == 1 and left > 0 and used.get(s['id'], 0) == 0:
                    day_plan.append((s['id'], 'consolidate'))
                    rem[s['id']] -= 1; used[s['id']] = 1; left -= 1
            for s in order(active, d, subcap):
                while left > 0 and rem[s['id']] > 0 and used.get(s['id'], 0) < subcap:
                    day_plan.append((s['id'], 'study'))
                    rem[s['id']] -= 1; used[s['id']] = used.get(s['id'], 0) + 1; left -= 1
        plan[d] = {'kind': kind, 'sessions': day_plan, 'unused_min': (normal_min % sess) if kind == 'normal' else 0}
        if all(rem[s['id']] == 0 for s in subs):
            break
    return plan, rem, warn


def spaced_reviews(plan, subs, today, sess=45, subcap=3, last_done=None,
                   max_reviews=2, review_gap=2, light_min=45, normal_min=180):
    """بند ١٠: مراجعات متباعدة لمادة خلصت جلساتها.
    - تتولد تلقائي في المساحة الفاضية بس (free > 0)، فمبتزيحش جلسة لسه مخلصتش.
    - قبل الامتحان بس، ولا يوم الامتحان.
    - الأولوية للجلسات اللي لسه مخلصتش والأقرب امتحانًا: التوزيع الأساسي بياخد المساحة الأول،
      والمراجعة بتاخد اللي فضل بعده.
    - بترجع (plan, added) والـadded فيها (subject_id, date).
    """
    last_done = last_done or {}
    added = []
    finished = [s for s in subs if remaining(s) == 0 and last_done.get(s['id'])]
    finished.sort(key=lambda s: ((s['exam'] - today).days, s['id']))

    def capacity(day_plan):
        if day_plan['kind'] == 'exam':
            return 1
        if day_plan['kind'] == 'buffer':
            return 0
        if day_plan['kind'] == 'light':
            return slots_of(light_min, sess)
        return slots_of(normal_min, sess)

    for s in finished:
        placed = 0
        last = last_done[s['id']]
        for d in sorted(plan):
            if placed >= max_reviews:
                break
            if (s['exam'] - d).days <= 0:
                break
            if (d - last).days < review_gap:
                continue
            if len(plan[d]['sessions']) >= capacity(plan[d]):
                continue
            plan[d]['sessions'].append((s['id'], 'review'))
            placed += 1
            last = d
            added.append((s['id'], d))
    return plan, added
