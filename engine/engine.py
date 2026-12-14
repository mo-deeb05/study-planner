from datetime import date, timedelta
from math import floor, sin, cos, tan, asin, acos, atan, atan2, degrees, radians

# ---------- مواعيد الصلاة (حساب فلكي محلي، من غير إنترنت ولا صلاحية موقع) ----------
# طريقة الهيئة المصرية العامة للمساحة: الفجر ١٩.٥° والعشاء ١٧.٥°، والعصر على مذهب الشافعي (ظل ١).
CITIES = {
    'cairo': ('القاهرة', 30.0444, 31.2357),
    'giza': ('الجيزة', 30.0131, 31.2089),
    'alexandria': ('الإسكندرية', 31.2001, 29.9187),
    'portsaid': ('بورسعيد', 31.2653, 32.3019),
    'suez': ('السويس', 29.9668, 32.5498),
    'ismailia': ('الإسماعيلية', 30.5965, 32.2715),
    'damietta': ('دمياط', 31.4165, 31.8133),
    'mansoura': ('المنصورة', 31.0409, 31.3785),
    'tanta': ('طنطا', 30.7865, 31.0004),
    'zagazig': ('الزقازيق', 30.5877, 31.5020),
    'banha': ('بنها', 30.4660, 31.1848),
    'shibin': ('شبين الكوم', 30.5540, 31.0090),
    'kafrelsheikh': ('كفر الشيخ', 31.1107, 30.9388),
    'damanhur': ('دمنهور', 31.0341, 30.4682),
    'fayoum': ('الفيوم', 29.3084, 30.8428),
    'benisuef': ('بني سويف', 29.0661, 31.0994),
    'minya': ('المنيا', 28.1099, 30.7503),
    'asyut': ('أسيوط', 27.1809, 31.1837),
    'sohag': ('سوهاج', 26.5591, 31.6957),
    'qena': ('قنا', 26.1551, 32.7160),
    'luxor': ('الأقصر', 25.6872, 32.6396),
    'aswan': ('أسوان', 24.0889, 32.8998),
    'hurghada': ('الغردقة', 27.2579, 33.8116),
    'sharm': ('شرم الشيخ', 27.9158, 34.3300),
    'arish': ('العريش', 31.1316, 33.7984),
    'matrouh': ('مرسى مطروح', 31.3543, 27.2373),
    'kharga': ('الخارجة', 25.4390, 30.5586),
}
PRAYER_ORDER = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha']
FAJR_ANGLE, ISHA_ANGLE, SUNRISE_ANGLE = 19.5, 17.5, -0.833


def _fix(a, n):
    return a - n * floor(a / n)


def _julian(y, m, d):
    if m <= 2:
        y -= 1
        m += 12
    a = floor(y / 100)
    b = 2 - a + floor(a / 4)
    return floor(365.25 * (y + 4716)) + floor(30.6001 * (m + 1)) + d + b - 1524.5


def _sun(jd):
    D = jd - 2451545.0
    g = _fix(357.529 + 0.98560028 * D, 360)
    q = _fix(280.459 + 0.98564736 * D, 360)
    L = _fix(q + 1.915 * sin(radians(g)) + 0.020 * sin(radians(2 * g)), 360)
    e = 23.439 - 0.00000036 * D
    ra = _fix(degrees(atan2(cos(radians(e)) * sin(radians(L)), cos(radians(L)))), 360) / 15.0
    eqt = q / 15.0 - _fix(ra, 24)
    decl = degrees(asin(sin(radians(e)) * sin(radians(L))))
    return decl, eqt


def _hour_angle(alt, lat, decl):
    den = cos(radians(lat)) * cos(radians(decl))
    if abs(den) < 1e-9:
        return None
    c = (sin(radians(alt)) - sin(radians(lat)) * sin(radians(decl))) / den
    if c < -1 or c > 1:
        return None
    return degrees(acos(c)) / 15.0


def prayer_times(d, lat, lon, tz_hours=2.0):
    """الخمس صلوات + الشروق بدقايق من نص الليل. بترجع None لو الحساب مش متاح."""
    try:
        jd = _julian(d.year, d.month, d.day) - lon / (15.0 * 24.0)
        decl, eqt = _sun(jd)
        noon = 12.0 - eqt + tz_hours - lon / 15.0
        ha_fajr = _hour_angle(-FAJR_ANGLE, lat, decl)
        ha_sun = _hour_angle(SUNRISE_ANGLE, lat, decl)
        ha_isha = _hour_angle(-ISHA_ANGLE, lat, decl)
        alt_asr = degrees(atan(1.0 / (1.0 + tan(radians(abs(lat - decl))))))
        ha_asr = _hour_angle(alt_asr, lat, decl)
        if None in (ha_fajr, ha_sun, ha_isha, ha_asr):
            return None
        raw = {'fajr': noon - ha_fajr, 'sunrise': noon - ha_sun, 'dhuhr': noon,
               'asr': noon + ha_asr, 'maghrib': noon + ha_sun, 'isha': noon + ha_isha}
        out = {}
        for k, v in raw.items():
            m = int(round(v * 60))
            if m < 0 or m >= 24 * 60:
                return None
            out[k] = m
        for i in range(1, len(PRAYER_ORDER)):
            if out[PRAYER_ORDER[i]] <= out[PRAYER_ORDER[i - 1]]:
                return None
        return out
    except Exception:
        return None


def city_times(city_key, d, tz_hours=2.0):
    c = CITIES.get(city_key) or CITIES['cairo']
    return prayer_times(d, c[1], c[2], tz_hours)


def windows_of(times):
    """النهار متقسّم بين الفجر والشروق والظهر والعصر والمغرب والعشاء: [(بداية, نهاية)] بالدقايق."""
    if not times:
        return []
    out = []
    for i in range(len(PRAYER_ORDER) - 1):
        a = times.get(PRAYER_ORDER[i])
        b = times.get(PRAYER_ORDER[i + 1])
        if a is None or b is None or b <= a:
            continue
        out.append((a, b))
    return out


def window_slots(windows, sess=45):
    """كام جلسة كاملة تدخل في النوافذ دي."""
    if not windows:
        return 0
    return sum(max(0, (b - a) // sess) for a, b in windows)


def place_in_windows(n, windows, sess=45):
    """يحط n جلسة جوه النوافذ بالترتيب، ويرجّع دقيقة البداية لكل جلسة (None لو مفيش مكان)."""
    out = []
    if not windows:
        return [None] * n
    i, cur = 0, windows[0][0]
    for _ in range(n):
        placed = False
        while i < len(windows):
            a, b = windows[i]
            if cur < a:
                cur = a
            if cur + sess <= b:
                out.append(cur)
                cur += sess
                placed = True
                break
            i += 1
            if i < len(windows):
                cur = windows[i][0]
        if not placed:
            out.append(None)
    return out


def night_slots(windows, sess=45):
    """سعة الليلة: آخر نافذة في النهار (المغرب → العشاء) بالسعات."""
    if not windows:
        return 0
    a, b = windows[-1]
    return max(0, (b - a) // sess)


def eve_subjects(d, subs):
    """المواد اللي امتحانها بكرة: ليلة الامتحان."""
    nxt = d + timedelta(days=1)
    return [s for s in subs if s['exam'] == nxt]


def eve_first(ordered, eve_ids):
    """ليلة الامتحان: مادة الامتحان الأول في الترتيب، وباقي الترتيب زي ما هو."""
    head = [s for s in ordered if s['id'] in eve_ids]
    tail = [s for s in ordered if s['id'] not in eve_ids]
    return head + tail


def place_with_night(flags, windows, sess=45):
    """توزيع بيحترم الليلة: جلسات ليلة الامتحان تاخد آخر نافذة الأول، والباقي من أول النهار.
    لو الليلة مش شايلة كل جلساتها، الفايض يقع في آخر النهار أقرب ما يكون لليلة."""
    out = [None] * len(flags)
    if not windows:
        return out
    slots = []
    for wi, (a, b) in enumerate(windows):
        t = a
        while t + sess <= b:
            slots.append((wi, t))
            t += sess
    if not slots:
        return out
    last = len(windows) - 1
    night = [t for wi, t in slots if wi == last]
    day = [t for wi, t in slots if wi != last]
    night_items = [i for i, f in enumerate(flags) if f]
    day_items = [i for i, f in enumerate(flags) if not f]
    k = 0
    for i in night_items:
        if k < len(night):
            out[i] = night[k]
            k += 1
    spare_night = night[k:]
    end = len(day)
    for i in night_items[k:]:
        if end > 0:
            end -= 1
            out[i] = day[end]
    pool = day[:end] + spare_night
    j = 0
    for i in day_items:
        if j < len(pool):
            out[i] = pool[j]
            j += 1
    return out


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
        return 1 if eve_subjects(d, subs) else 0
    if d.weekday() in light_weekdays:
        return slots_of(light_min, sess)
    return slots_of(normal_min, sess)


def cumulative_warnings(subs, today, cap_slots, subcap, horizon_days=60,
                        sess=45, light_min=45, normal_min=180,
                        buffer_weekday=4, light_weekdays=(2, 6), windows=None):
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
                slots = min(day_slots(d, subs, sess, light_min, normal_min, buffer_weekday, light_weekdays),
                            subcap * len(active))
                win = windows.get(d) if windows else None
                if win:
                    slots = min(slots, window_slots(win, sess))
                cap += slots
            d += timedelta(days=1)
        if req > cap:
            out.append({'exam': H, 'required': req, 'capacity': cap, 'deficit': req - cap})
    return out

def build_plan(subs, today, days=30, normal_min=180, light_min=45,
               buffer_weekday=4, light_weekdays=(2, 6), sess=45, subcap=3, windows=None):
    subs = [dict(s) for s in subs]
    rem = {s['id']: remaining(s) for s in subs}
    plan = {}
    warn = cumulative_warnings(subs, today, slots_of(normal_min, sess), subcap,
                               sess=sess, light_min=light_min, normal_min=normal_min,
                               buffer_weekday=buffer_weekday, light_weekdays=light_weekdays,
                               windows=windows)
    for i in range(days):
        d = today + timedelta(days=i)
        exams_today = [s for s in subs if s['exam'] == d]
        eve = eve_subjects(d, subs)
        eve_ids = [s['id'] for s in eve]
        if exams_today:
            cap_sl, kind = 1, 'exam'
        elif d.weekday() == buffer_weekday:
            cap_sl, kind = (1, 'eve') if eve_ids else (0, 'buffer')
        elif d.weekday() in light_weekdays:
            cap_sl, kind = slots_of(light_min, sess), 'light'
        else:
            cap_sl, kind = slots_of(normal_min, sess), 'normal'
        win = windows.get(d) if windows else None
        if win:
            cap_sl = min(cap_sl, window_slots(win, sess))
            # ليلة الامتحان: لو اليوم نفسه سعته صفر، الليلة لوحدها بتاخد جلسة
            if eve_ids and cap_sl == 0:
                cap_sl = min(1, night_slots(win, sess))
        active = [s for s in subs if s['exam'] > d and rem[s['id']] > 0]
        used = {}
        day_plan = []
        left = cap_sl
        if active:
            ordr = order(active, d, subcap)
            if eve_ids:
                ordr = eve_first(ordr, set(eve_ids))
            for s in ordr:
                if (s['exam'] - d).days == 1 and left > 0 and used.get(s['id'], 0) == 0:
                    day_plan.append((s['id'], 'consolidate'))
                    rem[s['id']] -= 1; used[s['id']] = 1; left -= 1
            # ليلة الامتحان: مادة خلصت جلساتها تاخد مراجعة في الليلة قبل ما أي مادة تانية تاخد مكانها
            if eve_ids:
                for sid in eve_ids:
                    if left <= 0 or rem[sid] != 0 or used.get(sid, 0) >= subcap:
                        continue
                    if any(x == sid and t == 'review' for x, t in day_plan):
                        continue
                    day_plan.append((sid, 'review'))
                    used[sid] = used.get(sid, 0) + 1; left -= 1
            for s in ordr:
                while left > 0 and rem[s['id']] > 0 and used.get(s['id'], 0) < subcap:
                    day_plan.append((s['id'], 'study'))
                    rem[s['id']] -= 1; used[s['id']] = used.get(s['id'], 0) + 1; left -= 1
        if not win:
            slots_out = [None] * len(day_plan)
        elif eve_ids:
            slots_out = place_with_night([x in eve_ids for x, t in day_plan], win, sess)
        else:
            slots_out = place_in_windows(len(day_plan), win, sess)
        plan[d] = {'kind': kind, 'sessions': day_plan, 'unused_min': (normal_min % sess) if kind == 'normal' else 0,
                   'windows': win or [], 'eve': eve_ids, 'slots': slots_out}
        if all(rem[s['id']] == 0 for s in subs):
            break
    return plan, rem, warn


def spaced_reviews(plan, subs, today, sess=45, subcap=3, last_done=None,
                   max_reviews=2, review_gap=2, light_min=45, normal_min=180, windows=None):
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
        if day_plan['kind'] == 'eve':
            return 1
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
            cap = capacity(plan[d])
            if windows and windows.get(d):
                cap = min(cap, window_slots(windows[d], sess))
            if len(plan[d]['sessions']) >= cap:
                continue
            if any(x == s['id'] and t == 'review' for x, t in plan[d]['sessions']):
                continue
            plan[d]['sessions'].append((s['id'], 'review'))
            plan[d]['slots'] = place_in_windows(len(plan[d]['sessions']), (windows or {}).get(d), sess)
            placed += 1
            last = d
            added.append((s['id'], d))
    return plan, added
