package in.spx.gym;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/** SPX GYM OS app shell. One class, three builds (member, owner, admin). It opens the SPX server's web app for that role.
 *  The server address is typed once on first start (nothing is built in, nothing is hosted by the app). UNTESTED on a real phone. */
public class MainActivity extends Activity {
    private static final int REQ_FILE = 41, REQ_LOC = 42, REQ_CAM = 43;
    private PermissionRequest camReq;
    private SharedPreferences sp;
    private String role = "member";
    private WebView web;
    private ValueCallback<Uri[]> fileCb;
    private GeolocationPermissions.Callback geoCb; private String geoOrigin;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        getWindow().setStatusBarColor(Color.parseColor("#0A0B0D"));
        getWindow().setNavigationBarColor(Color.parseColor("#0A0B0D"));
        try {
            ApplicationInfo ai = getPackageManager().getApplicationInfo(getPackageName(), PackageManager.GET_META_DATA);
            role = ai.metaData.getString("spx_role", "member");
        } catch (Exception e) { role = "member"; }
        sp = getSharedPreferences("spx", 0);
        String server = sp.getString("server", "");
        if (server.isEmpty()) showSetup(""); else showWeb(server);
    }

    private String roleLabel() { return role.equals("owner") ? "Owner" : role.equals("admin") ? "Admin" : "Member"; }

    private void showSetup(String prefill) {
        web = null;
        LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setBackgroundColor(Color.parseColor("#0A0B0D"));
        int p = (int) (24 * getResources().getDisplayMetrics().density); l.setPadding(p, p * 2, p, p); l.setGravity(Gravity.TOP);
        TextView t = new TextView(this); t.setText("SPX GYM " + roleLabel()); t.setTextColor(Color.parseColor("#D8DCE2")); t.setTextSize(26); t.setTypeface(null, 1);
        TextView h = new TextView(this); h.setTextColor(Color.parseColor("#C8CCD4")); h.setTextSize(15); h.setPadding(0, p / 2, 0, p / 2);
        h.setText("Type the server address your gym owner gave you. Example: https://gym.example.com");
        final EditText e = new EditText(this); e.setHint("https://..."); e.setSingleLine(true); e.setText(prefill); e.setTextColor(Color.WHITE); e.setHintTextColor(Color.GRAY);
        e.setInputType(android.text.InputType.TYPE_TEXT_VARIATION_URI | android.text.InputType.TYPE_CLASS_TEXT); e.setImeOptions(EditorInfo.IME_ACTION_DONE);
        final TextView err = new TextView(this); err.setTextColor(Color.parseColor("#FF6B6B")); err.setTextSize(14);
        Button go = new Button(this); go.setText("Connect"); go.setBackgroundColor(Color.parseColor("#D8DCE2")); go.setTextColor(Color.parseColor("#0A0B0D"));
        go.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            String s = normalize(e.getText().toString());
            if (s == null) { err.setText("That address does not look right."); return; }
            sp.edit().putString("server", s).apply(); showWeb(s); } });
        l.addView(t); l.addView(h); l.addView(e); l.addView(err); l.addView(go, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        setContentView(l);
    }

    static String normalize(String in) {
        String s = in == null ? "" : in.trim();
        if (s.isEmpty() || s.contains(" ")) return null;
        if (!s.matches("(?i)^https?://.*")) s = (s.matches("^(localhost|10\\.|192\\.168\\.|172\\.|127\\.).*") ? "http://" : "https://") + s;
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        Uri u = Uri.parse(s);
        if (u.getHost() == null || u.getHost().length() < 3) return null;
        // keep only scheme://host[:port], drop any path the user typed
        return u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
    }

    private void showWeb(final String server) {
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0A0B0D"));
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true); ws.setDomStorageEnabled(true); ws.setGeolocationEnabled(true);
        ws.setAllowFileAccess(false); ws.setAllowContentAccess(false); ws.setMediaPlaybackRequiresUserGesture(true);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager cm = CookieManager.getInstance(); cm.setAcceptCookie(true); cm.setAcceptThirdPartyCookies(web, false);
        final String host = Uri.parse(server).getHost();
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl(); String s = u.toString();
                if (s.startsWith("spx://change")) { showSetup(sp.getString("server", "")); return true; }
                if (s.startsWith("spx://retry")) { v.loadUrl(sp.getString("server", "") + "/" + role + "/"); return true; }
                if (host != null && host.equalsIgnoreCase(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ex) { }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError er) {
                if (!r.isForMainFrame()) return;
                String html = "<html><body style='background:#0A0B0D;color:#fff;font-family:sans-serif;padding:24px'><h2 style='color:#D8DCE2'>Cannot reach the server</h2><p>Check your internet and the server address.</p><p style='color:#999'>" + server + "</p><p><a style='color:#D8DCE2' href='spx://retry'>Try again</a></p><p><a style='color:#D8DCE2' href='spx://change'>Change server address</a></p></body></html>";
                v.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) cb.invoke(origin, true, false);
                else { geoCb = cb; geoOrigin = origin; requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOC); }
            }
            @Override public void onPermissionRequest(final PermissionRequest r) {
                boolean video = false; for (String x : r.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x)) video = true;
                if (!video) { r.deny(); return; }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else { camReq = r; requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM); }
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCb != null) fileCb.onReceiveValue(null); fileCb = cb;
                try { startActivityForResult(p.createIntent(), REQ_FILE); } catch (Exception ex) { fileCb = null; return false; }
                return true;
            }
        });
        web.setDownloadListener(new android.webkit.DownloadListener() {
            public void onDownloadStart(String url, String ua, String cd, String mime, long len) {
                try {
                    DownloadManager.Request q = new DownloadManager.Request(Uri.parse(url));
                    q.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url)); q.addRequestHeader("User-Agent", ua);
                    String fn = URLUtil.guessFileName(url, cd, mime); q.setTitle(fn); q.setMimeType(mime);
                    q.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    q.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fn);
                    ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(q);
                    Toast.makeText(MainActivity.this, "Downloading " + fn, Toast.LENGTH_SHORT).show();
                } catch (Exception ex) { Toast.makeText(MainActivity.this, "Download failed", Toast.LENGTH_LONG).show(); }
            }
        });
        setContentView(web);
        web.loadUrl(server + "/" + role + "/");
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        if (code == REQ_CAM && camReq != null) { if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) camReq.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else camReq.deny(); camReq = null; }
        if (code == REQ_LOC && geoCb != null) { boolean ok = res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED; geoCb.invoke(geoOrigin, ok, false); geoCb = null; }
    }
    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_FILE && fileCb != null) { fileCb.onReceiveValue(res == RESULT_OK && data != null ? new Uri[]{data.getData()} : null); fileCb = null; }
    }
    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
    @Override public void onBackPressed() { if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override public boolean onKeyLongPress(int k, KeyEvent e) {
        if (k == KeyEvent.KEYCODE_VOLUME_DOWN) {
            new AlertDialog.Builder(this).setTitle("Change server address?").setMessage("You will be logged out of this app.")
                .setPositiveButton("Change", new android.content.DialogInterface.OnClickListener() { public void onClick(android.content.DialogInterface d, int w) { CookieManager.getInstance().removeAllCookies(null); showSetup(sp.getString("server", "")); } })
                .setNegativeButton("Cancel", null).show(); return true; }
        return super.onKeyLongPress(k, e);
    }
    @Override public boolean onKeyDown(int k, KeyEvent e) { if (k == KeyEvent.KEYCODE_VOLUME_DOWN) { e.startTracking(); return false; } return super.onKeyDown(k, e); }
}
