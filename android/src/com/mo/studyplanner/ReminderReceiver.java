package com.mo.studyplanner;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/* مستقبل واحد لثلاث حالات:
   ١) المنبه نفسه ضرب → يطلّع الإشعار.
   ٢) الموبايل قام من جديد / الوقت أو المنطقة الزمنية اتغيّرت / التطبيق اتحدّث → يعيد الجدولة من المحفوظ. */
public class ReminderReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Reminders.ACTION_FIRE.equals(action)) {
            Reminders.fire(ctx, intent.getStringExtra("id"),
                    intent.getStringExtra("title"), intent.getStringExtra("text"));
            return;
        }
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            Reminders.rescheduleFromStore(ctx);
        }
    }
}
