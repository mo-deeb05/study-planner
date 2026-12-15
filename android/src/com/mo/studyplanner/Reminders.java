package com.mo.studyplanner;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/* جدولة تذكيرات الجلسات.
   القاعدة: الصفحة تبعت الجدول الكامل، والجافا بتحفظه على الجهاز وبتجدول منه.
   لو البصمة زي المحفوظة، مفيش أي حاجة بتحصل. لو مختلفة: كل المنبهات القديمة تتمسح والجديد يتسجّل.
   مفيش رفض لإصدار أقدم: آخر جدول هو اللي يمشي. */
public final class Reminders {

    static final String PREFS = "sp_reminders";
    static final String KEY_JSON = "schedule_json";
    static final String KEY_HASH = "schedule_hash";
    static final String KEY_IDS = "alarm_ids";
    static final String KEY_EXACT = "schedule_exact";

    static final String CHANNEL = "sp_sessions";
    static final String ACTION_FIRE = "com.mo.studyplanner.FIRE_REMINDER";

    private Reminders() {
    }

    /* ---------- استقبال الجدول ---------- */

    static synchronized boolean sync(Context ctx, String json) {
        if (json == null) json = "[]";
        String hash = sha256(json);
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (hash.equals(p.getString(KEY_HASH, ""))) {
            return false;                     /* نفس الجدول: لا مسح ولا إعادة تسجيل */
        }
        cancelAll(ctx);
        p.edit().putString(KEY_JSON, json).putString(KEY_HASH, hash).apply();
        schedule(ctx, json);
        return true;
    }

    /* هل فيه جدول محفوظ عند الجافا؟ الصفحة بتستخدم ده للترحيل مرة واحدة بس عند أول تركيب. */
    static boolean hasStore(Context ctx) {
        return !ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(KEY_JSON, "").isEmpty();
    }

    /* ---------- الجدولة ---------- */

    static void schedule(Context ctx, String json) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        List<String> ids = new ArrayList<String>();
        try {
            JSONArray arr = new JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("id", "");
                long at = o.optLong("at", 0L);
                if (id.isEmpty() || at <= 0) continue;
                setOne(ctx, am, id, at, o.optString("title", ""), o.optString("text", ""));
                ids.add(String.valueOf(requestCode(id)));
            }
        } catch (Exception ignored) {
            /* جدول مش مقروء: منمسحش المحفوظ، عشان الجدول القديم يفضل شغال */
            return;
        }
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(KEY_IDS, join(ids))
                .putString(KEY_EXACT, String.valueOf(canExact(am))).apply();
    }

    private static void setOne(Context ctx, AlarmManager am, String id, long at,
                               String title, String text) {
        Intent fire = new Intent(ctx, ReminderReceiver.class);
        fire.setAction(ACTION_FIRE);
        fire.putExtra("id", id);
        fire.putExtra("title", title);
        fire.putExtra("text", text);

        PendingIntent pi = PendingIntent.getBroadcast(ctx, requestCode(id), fire,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        if (canExact(am)) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        } else {
            /* بدون صلاحية المنبه الدقيق: تذكير غير دقيق، والمستخدم عارف من الإعدادات */
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        }
    }

    /* المقارنة عند الفتح أو الرجوع للتطبيق: المصدر هو الجدول المحفوظ عند الجافا، مش الصفحة.
       بيمسح اللي فات، وبيسجّل المنبهات الناقصة بس، ولو صلاحية المنبه الدقيق اتمنحت بعد آخر
       جدولة بيعيد الكل عشان المواعيد تبقى دقيقة. لو مفيش جدول محفوظ، مفيش أي حاجة بتحصل. */
    static void verifyAndRepair(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String json = p.getString(KEY_JSON, "");
        if (json.isEmpty()) return;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        boolean exact = canExact(am);
        if (exact && !"true".equals(p.getString(KEY_EXACT, ""))) {
            rescheduleFromStore(ctx);
            return;
        }

        List<String> ids = new ArrayList<String>();
        try {
            JSONArray arr = new JSONArray(prunePast(json));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("id", "");
                long at = o.optLong("at", 0L);
                if (id.isEmpty() || at <= 0) continue;
                Intent fire = new Intent(ctx, ReminderReceiver.class);
                fire.setAction(ACTION_FIRE);
                PendingIntent existing = PendingIntent.getBroadcast(ctx, requestCode(id), fire,
                        PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
                if (existing == null) {
                    setOne(ctx, am, id, at, o.optString("title", ""), o.optString("text", ""));
                }
                ids.add(String.valueOf(requestCode(id)));
            }
        } catch (Exception e) {
            return;
        }
        p.edit().putString(KEY_IDS, join(ids)).apply();
    }

    static void cancelAll(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String ids = p.getString(KEY_IDS, "");
        if (am != null && !ids.isEmpty()) {
            for (String s : ids.split(",")) {
                if (s.isEmpty()) continue;
                Intent fire = new Intent(ctx, ReminderReceiver.class);
                fire.setAction(ACTION_FIRE);
                PendingIntent pi = PendingIntent.getBroadcast(ctx, Integer.parseInt(s), fire,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                am.cancel(pi);
                pi.cancel();
            }
        }
        p.edit().putString(KEY_IDS, "").apply();
    }

    /* إعادة الجدولة من المحفوظ: بعد إعادة التشغيل، تغيير الوقت أو المنطقة، أو تحديث التطبيق.
       بتشيل المنبهات اللي فات وقتها ومبتسجّلش غير اللي لسه جاي. */
    static void rescheduleFromStore(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String json = p.getString(KEY_JSON, "");
        if (json.isEmpty()) return;
        cancelAll(ctx);
        schedule(ctx, prunePast(json));
    }

    private static String prunePast(String json) {
        try {
            JSONArray arr = new JSONArray(json);
            JSONArray out = new JSONArray();
            long now = System.currentTimeMillis();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null && o.optLong("at", 0L) > now) out.put(o);
            }
            return out.toString();
        } catch (Exception e) {
            return json;
        }
    }

    /* ---------- الإشعار ---------- */

    static void fire(Context ctx, String id, String title, String text) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "تذكير الجلسات",
                    NotificationManager.IMPORTANCE_DEFAULT);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(ctx, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(ctx, CHANNEL);
        } else {
            b = new Notification.Builder(ctx);
        }
        b.setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle(title == null || title.isEmpty() ? "جلسة قربت" : title)
                .setContentText(text == null ? "" : text)
                .setStyle(new Notification.BigTextStyle().bigText(text == null ? "" : text))
                .setContentIntent(content)
                .setAutoCancel(true);
        /* بدون أزرار «ابدأ/أجّل» في النسخة الأولى */
        nm.notify(requestCode(id == null ? "x" : id), b.build());
    }

    /* ---------- مساعدات ---------- */

    private static boolean canExact(AlarmManager am) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return am.canScheduleExactAlarms();
        }
        return true;
    }

    /* معرّف ثابت لكل جلسة: نفس الجلسة بتاخد نفس رقم الطلب في كل مرة */
    private static int requestCode(String id) {
        int h = 7;
        for (int i = 0; i < id.length(); i++) h = h * 31 + id.charAt(i);
        return Math.abs(h % 100000);
    }

    private static String join(List<String> xs) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < xs.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(xs.get(i));
        }
        return sb.toString();
    }

    static String sha256(String s) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(s.getBytes("UTF-8"));
            StringBuilder sb = new StringBuilder();
            for (byte x : d) sb.append(String.format("%02x", x));
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(s.hashCode());
        }
    }
}
