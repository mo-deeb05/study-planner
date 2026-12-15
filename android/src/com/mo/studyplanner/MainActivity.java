package com.mo.studyplanner;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentValues;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {

    private static final String PAGE_ASSET = "index.html";
    /* أصل عادي (مش file://) عشان localStorage يشتغل بثبات */
    private static final String BASE_URL = "https://appassets.local/";
    private static final int REQ_IMPORT_FILE = 1001;
    private static final int REQ_NOTIF_PERM = 1002;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        Window w = getWindow();
        w.setStatusBarColor(Color.parseColor("#0f1720"));
        w.setNavigationBarColor(Color.parseColor("#0f1720"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0f1720"));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);        // localStorage: الحفظ والاسترجاع
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);

        web.addJavascriptInterface(new DownloadBridge(this), "AndroidDownload");
        web.addJavascriptInterface(new RemindersBridge(this), "AndroidReminders");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView v, String url) {
                v.evaluateJavascript(
                    "(function(){try{localStorage.setItem('__sp_probe','1');localStorage.removeItem('__sp_probe');return '1'}catch(e){return '0'}})()",
                    new ValueCallback<String>() {
                        public void onReceiveValue(String val) {
                            if (val != null && val.indexOf('0') >= 0) {
                                Toast.makeText(MainActivity.this,
                                    "\u0627\u0644\u062d\u0641\u0638 \u0627\u0644\u062a\u0644\u0642\u0627\u0626\u064a \u0645\u0634 \u0634\u063a\u0627\u0644 \u0639\u0644\u0649 \u0627\u0644\u062c\u0647\u0627\u0632 \u062f\u0647.",
                                    Toast.LENGTH_LONG).show();
                            }
                        }
                    });
            }
        });
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener(new Downloads());

        setContentView(web);
        web.loadDataWithBaseURL(BASE_URL, pageHtml(), "text/html", "utf-8", null);

        /* مقارنة وتصليح منبهات التذكير من الجدول المحفوظ عند الجافا، مش من الصفحة */
        Reminders.verifyAndRepair(getApplicationContext());
    }

    private String pageHtml() {
        try {
            InputStream in = getAssets().open(PAGE_ASSET);
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            in.close();
            return bo.toString("UTF-8");
        } catch (Exception e) {
            return "<html><body style='background:#0f1720;color:#eaf1f8;font-family:sans-serif;padding:24px'>"
                 + "\u0645\u0634 \u0642\u0627\u062f\u0631 \u064a\u0641\u062a\u062d \u0627\u0644\u0635\u0641\u062d\u0629.</body></html>";
        }
    }

    /* ---------- التصدير: الصفحة بتبعت الملف كـ data URL ---------- */
    public static class DownloadBridge {
        private final Activity act;

        DownloadBridge(Activity a) {
            act = a;
        }

        @JavascriptInterface
        public void save(String name, String dataUrl) {
            final String fileName = (name == null || name.trim().isEmpty())
                    ? "study-planner-export.json" : name.trim();
            String mime = "application/json";
            try {
                int comma = dataUrl.indexOf(',');
                if (comma < 0) throw new IllegalArgumentException("bad data url");
                String meta = dataUrl.substring(0, comma);
                String payload = dataUrl.substring(comma + 1);
                int semi = meta.indexOf(';');
                if (meta.startsWith("data:") && semi > 5) mime = meta.substring(5, semi);
                byte[] bytes = meta.contains(";base64")
                        ? Base64.decode(payload, Base64.DEFAULT)
                        : Uri.decode(payload).getBytes("UTF-8");
                write(fileName, mime, bytes);
            } catch (Exception e) {
                toast("\u0627\u0644\u062a\u0635\u062f\u064a\u0631 \u0641\u0634\u0644: " + e.getClass().getSimpleName());
            }
        }

        @JavascriptInterface
        public void fail(String why) {
            toast("\u0627\u0644\u062a\u0635\u062f\u064a\u0631 \u0641\u0634\u0644.");
        }

        private void write(String name, String mime, byte[] bytes) throws Exception {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                cv.put(MediaStore.Downloads.MIME_TYPE, mime);
                cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = act.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) throw new IllegalStateException("no uri");
                OutputStream os = act.getContentResolver().openOutputStream(uri);
                os.write(bytes);
                os.close();
                toast("\u0627\u062a\u062d\u0641\u0638 \u0641\u064a Downloads/" + name);
            } else {
                File dir = act.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) dir = act.getFilesDir();
                if (!dir.exists()) dir.mkdirs();
                File f = new File(dir, name);
                FileOutputStream fo = new FileOutputStream(f);
                fo.write(bytes);
                fo.close();
                toast("\u0627\u062a\u062d\u0641\u0638: " + f.getAbsolutePath());
            }
        }

        private void toast(final String msg) {
            act.runOnUiThread(new Runnable() {
                public void run() {
                    Toast.makeText(act, msg, Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    /* ---------- تصدير/تنزيل من الصفحة ---------- */
    private class Downloads implements DownloadListener {
        public void onDownloadStart(String url, String ua, String disposition, String mime, long len) {
            if (url != null && (url.startsWith("blob:") || url.startsWith("data:"))) {
                fetchAndSave(url);
                return;
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception e) {
                Toast.makeText(MainActivity.this, "\u0645\u0634 \u0642\u0627\u062f\u0631 \u064a\u0641\u062a\u062d \u0627\u0644\u0644\u064a\u0646\u0643.", Toast.LENGTH_LONG).show();
            }
        }
    }

    private void fetchAndSave(final String url) {
        String js = "(function(){var u=" + JSONObject.quote(url) + ";"
                + "var a=document.querySelector('a[download]');var n=a?(a.getAttribute('download')||''):'';"
                + "try{var x=new XMLHttpRequest();x.open('GET',u);x.responseType='blob';"
                + "x.onload=function(){var r=new FileReader();"
                + "r.onload=function(){AndroidDownload.save(n,String(r.result));};"
                + "r.onerror=function(){AndroidDownload.fail('read');};"
                + "r.readAsDataURL(x.response);};"
                + "x.onerror=function(){AndroidDownload.fail('fetch');};x.send();}"
                + "catch(e){AndroidDownload.fail('xhr');}})()";
        web.evaluateJavascript(js, null);
    }

    /* ---------- التذكيرات: جسر بين الصفحة والجدولة ---------- */
    public static class RemindersBridge {
        private final MainActivity act;

        RemindersBridge(MainActivity a) {
            act = a;
        }

        /* الصفحة بتبعت الجدول الكامل. ترجع true لو الجدول اتغيّر واتجدول من جديد. */
        @JavascriptInterface
        public boolean sync(String json) {
            try {
                return Reminders.sync(act.getApplicationContext(), json);
            } catch (Exception e) {
                return false;
            }
        }

        /* حالة الإشعارات والمنبه الدقيق، عشان الصفحة تقول للمستخدم بدل ما تخبّي */
        @JavascriptInterface
        public String status() {
            boolean granted = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                granted = act.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        == PackageManager.PERMISSION_GRANTED;
            }
            boolean exact = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                android.app.AlarmManager am =
                        (android.app.AlarmManager) act.getSystemService(android.content.Context.ALARM_SERVICE);
                exact = am != null && am.canScheduleExactAlarms();
            }
            boolean hasStore = Reminders.hasStore(act.getApplicationContext());
            return "{\"granted\":" + granted + ",\"exact\":" + exact
                    + ",\"hasStore\":" + hasStore + "}";
        }

        @JavascriptInterface
        public void requestPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                act.runOnUiThread(new Runnable() {
                    public void run() {
                        act.requestPermissions(
                                new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF_PERM);
                    }
                });
            }
        }
    }

    /* ---------- alert / confirm / اختيار ملف الاستيراد ---------- */
    private class Chrome extends WebChromeClient {
        @Override
        public boolean onJsAlert(WebView v, String url, String msg, final JsResult r) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(msg)
                    .setCancelable(false)
                    .setPositiveButton("\u062a\u0645\u0627\u0645", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int i) { r.confirm(); }
                    })
                    .show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView v, String url, String msg, final JsResult r) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(msg)
                    .setCancelable(false)
                    .setPositiveButton("\u062a\u0645\u0627\u0645", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int i) { r.confirm(); }
                    })
                    .setNegativeButton("\u0625\u0644\u063a\u0627\u0621", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int i) { r.cancel(); }
                    })
                    .show();
            return true;
        }

        @Override
        public boolean onJsPrompt(WebView v, String url, String msg, String def, final JsPromptResult r) {
            final EditText input = new EditText(MainActivity.this);
            input.setText(def == null ? "" : def);
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(msg)
                    .setView(input)
                    .setCancelable(false)
                    .setPositiveButton("\u062a\u0645\u0627\u0645", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int i) { r.confirm(input.getText().toString()); }
                    })
                    .setNegativeButton("\u0625\u0644\u063a\u0627\u0621", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int i) { r.cancel(); }
                    })
                    .show();
            return true;
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(null);
            }
            fileCallback = cb;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            try {
                startActivityForResult(Intent.createChooser(i, "\u0627\u062e\u062a\u0627\u0631 \u0645\u0644\u0641 \u0627\u0644\u0646\u0633\u062e\u0629"), REQ_IMPORT_FILE);
                return true;
            } catch (Exception e) {
                fileCallback = null;
                return false;
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        if (req == REQ_NOTIF_PERM) {
            /* الصفحة بتقرأ الحالة بنفسها بعد كده، فمفيش حاجة تتعمل هنا */
            return;
        }
        super.onRequestPermissionsResult(req, perms, res);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_IMPORT_FILE) {
            Uri[] out = null;
            if (res == RESULT_OK && data != null && data.getData() != null) {
                out = new Uri[]{data.getData()};
            }
            if (fileCallback != null) {
                fileCallback.onReceiveValue(out);
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        /* الصلاحية ممكن تكون اتمنحت والتطبيق مقفول، أو النظام مسح منبهات: نصلّح الفرق هنا */
        Reminders.verifyAndRepair(getApplicationContext());
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
