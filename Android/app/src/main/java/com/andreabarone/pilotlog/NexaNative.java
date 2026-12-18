package com.andreabarone.pilotlog;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;
import android.Manifest;
import android.os.Build;
import android.provider.Settings;
import android.content.Intent;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "NexaNative", permissions = {@Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})})
public class NexaNative extends Plugin {
    private static final int LIMIT = 8 * 1024 * 1024;
    private PluginCall activeCall;
    private AlertDialog dialog;
    private boolean finished;

    @PluginMethod
    public void openRosterPortal(PluginCall call) {
        String url = call.getString("url");
        String month = call.getString("month");
        if (url == null || month == null || !month.matches("^\\d{4}-(0[1-9]|1[0-2])$")) {
            call.reject("Select a roster month.");
            return;
        }
        Uri uri = Uri.parse(url);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getUserInfo() != null) {
            call.reject("Enter an HTTPS portal address without embedded credentials.");
            return;
        }
        if (activeCall != null) {
            call.reject("A roster portal is already open.");
            return;
        }
        getActivity().runOnUiThread(() -> openPortal(call, url, month));
    }

    @PluginMethod
    public void rosterAlarmStatus(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("alarmKit", false);
            result.put("authorized", RosterAlarmScheduler.exactAllowed(getContext()) ? "authorized" : "denied");
            result.put("alarms", RosterAlarmScheduler.exactAllowed(getContext()) ? RosterAlarmScheduler.status(getContext()) : new JSONArray());
            call.resolve(result);
        } catch(Exception e) { call.reject(e.getMessage()); }
    }

    @PluginMethod
    public void scheduleRosterAlarms(PluginCall call) {
        JSONArray alarms=call.getArray("alarms",new com.getcapacitor.JSArray());
        if(alarms.length()>0&&!RosterAlarmScheduler.exactAllowed(getContext())){
            if(Build.VERSION.SDK_INT>=31)getActivity().startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,Uri.parse("package:"+getContext().getPackageName())));
            call.reject("Allow NexA alarms and reminders in system Settings, then enable Wake Up again.");return;
        }
        if(alarms.length()>0&&Build.VERSION.SDK_INT>=33&&getPermissionState("notifications")!=PermissionState.GRANTED){
            requestPermissionForAlias("notifications",call,"alarmNotificationPermission");return;
        }
        applyAlarmPlan(call);
    }
    @PermissionCallback
    private void alarmNotificationPermission(PluginCall call){
        if(getPermissionState("notifications")!=PermissionState.GRANTED){call.reject("Allow notifications to display and stop the Wake Up alarm.");return;}
        applyAlarmPlan(call);
    }
    private void applyAlarmPlan(PluginCall call){
        try{
            int count=RosterAlarmScheduler.update(getContext(),RosterAlarmScheduler.WAKE,call.getArray("alarms",new com.getcapacitor.JSArray()),call.getBoolean("partial",false),call.getArray("cancelIds",new com.getcapacitor.JSArray()));
            JSObject result=new JSObject();result.put("count",count);call.resolve(result);
        }catch(Exception e){call.reject(e.getMessage());}
    }
    @PluginMethod
    public void syncLeaveNotifications(PluginCall call){
        if(call.getArray("notifications",new com.getcapacitor.JSArray()).length()>0&&Build.VERSION.SDK_INT>=33&&getPermissionState("notifications")!=PermissionState.GRANTED){
            requestPermissionForAlias("notifications",call,"leaveNotificationPermission");return;
        }
        applyLeavePlan(call);
    }
    @PermissionCallback
    private void leaveNotificationPermission(PluginCall call){
        if(getPermissionState("notifications")!=PermissionState.GRANTED){call.reject("Allow NexA notifications in system Settings for Leave Home reminders.");return;}
        applyLeavePlan(call);
    }
    private void applyLeavePlan(PluginCall call){
        try{
            int count=RosterAlarmScheduler.update(getContext(),RosterAlarmScheduler.LEAVE,call.getArray("notifications",new com.getcapacitor.JSArray()),false,new JSONArray());
            JSObject result=new JSObject();result.put("count",count);call.resolve(result);
        }catch(Exception e){call.reject(e.getMessage());}
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void openPortal(PluginCall call, String url, String month) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("The portal window could not be opened.");
            return;
        }
        activeCall = call;
        finished = false;
        LinearLayout root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);
        LinearLayout bar = new LinearLayout(activity);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setPadding(24, 24, 24, 24);
        TextView close = new TextView(activity);
        close.setText("Close");
        close.setTextSize(16f);
        close.setPadding(16, 8, 24, 8);
        TextView title = new TextView(activity);
        title.setText("AeroLINE roster");
        title.setTextSize(16f);
        title.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView capture = new TextView(activity);
        capture.setText("Capture");
        capture.setTextSize(16f);
        capture.setPadding(24, 8, 16, 8);
        bar.addView(close);
        bar.addView(title);
        bar.addView(capture);
        WebView web = new WebView(activity);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSaveFormData(false);
        web.clearCache(true);
        web.clearHistory();
        web.clearFormData();
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(month), "NexaRoster");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String startedUrl, android.graphics.Bitmap favicon) {
                view.evaluateJavascript(injection(), null);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri next = request.getUrl();
                return next == null || (!"https".equalsIgnoreCase(next.getScheme()) && !"about".equalsIgnoreCase(next.getScheme()));
            }
            @Override public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (errorCode != -1) completeFail("Portal page failed to load: " + description);
            }
        });
        FrameLayout frame = new FrameLayout(activity);
        frame.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(frame, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        dialog = new AlertDialog.Builder(activity).setView(root).setCancelable(true)
            .setOnCancelListener(dialogInterface -> completeCancel())
            .create();
        close.setOnClickListener(v -> {
            dialog.dismiss();
            completeCancel();
        });
        capture.setOnClickListener(v -> web.evaluateJavascript("window.__nexaRosterFlush && window.__nexaRosterFlush()", null));
        dialog.show();
        web.loadUrl(url);
    }

    private void completeCancel() {
        if (finished) return;
        finished = true;
        PluginCall call = activeCall;
        activeCall = null;
        dialog = null;
        if (call != null) {
            JSObject result = new JSObject();
            result.put("cancelled", true);
            call.resolve(result);
        }
    }

    private void completeFail(String message) {
        if (finished) return;
        finished = true;
        PluginCall call = activeCall;
        activeCall = null;
        if (dialog != null) dialog.dismiss();
        dialog = null;
        if (call != null) call.reject(message);
    }

    private void completeCapture(String json, JSObject summary) {
        if (finished) return;
        finished = true;
        PluginCall call = activeCall;
        activeCall = null;
        if (dialog != null) dialog.dismiss();
        dialog = null;
        if (call == null) return;
        JSObject result = new JSObject();
        result.put("json", json);
        result.put("summary", summary);
        call.resolve(result);
    }

    private class Bridge {
        private final String month;
        Bridge(String month) { this.month = month; }
        @JavascriptInterface public void capture(String json) {
            if (json == null || json.length() > LIMIT) return;
            JSObject summary = rosterSummary(json);
            if (summary == null) return;
            String start = summary.getString("start", "");
            if (start.length() < 7 || !start.substring(0, 7).equals(month)) return;
            new Handler(Looper.getMainLooper()).post(() -> completeCapture(json, summary));
        }
    }

    private static JSObject rosterSummary(String json) {
        try {
            JSONObject object = new JSONObject(json);
            JSONObject root = findRoot(object);
            if (root == null) return null;
            JSONArray list = root.optJSONArray("mainCrewScheduleInfoList");
            if (list == null || list.length() == 0) return null;
            String startRaw = root.optString("schStartDate", "");
            String endRaw = root.optString("schEndDate", "");
            if (startRaw.length() < 7) return null;
            JSObject summary = new JSObject();
            summary.put("start", startRaw.substring(0, Math.min(10, startRaw.length())));
            summary.put("end", endRaw.substring(0, Math.min(10, endRaw.length())));
            summary.put("crew", root.optString("crewName", ""));
            summary.put("rows", list.length());
            return summary;
        } catch (Exception error) {
            return null;
        }
    }

    private static JSONObject findRoot(JSONObject object) {
        if (object.optJSONArray("mainCrewScheduleInfoList") != null) return object;
        String[] keys = {"data", "result", "response", "body"};
        for (String key : keys) {
            JSONObject nested = object.optJSONObject(key);
            if (nested != null && nested.optJSONArray("mainCrewScheduleInfoList") != null) return nested;
        }
        return null;
    }

    private static String injection() {
        return "(function(){if(window.__nexaRosterHooked)return;window.__nexaRosterHooked=true;"
            + "var LIMIT=8*1024*1024,last='';"
            + "function send(text){try{if(!text||text.length>LIMIT||text===last)return;last=text;"
            + "if(window.NexaRoster&&NexaRoster.capture)NexaRoster.capture(String(text));}catch(e){}}"
            + "window.__nexaRosterFlush=function(){if(last)send(last)};"
            + "var fetchRef=window.fetch;if(typeof fetchRef==='function'){window.fetch=function(){"
            + "return fetchRef.apply(this,arguments).then(function(res){try{var ct=res.headers&&res.headers.get&&res.headers.get('content-type')||'';"
            + "if(/json/i.test(ct))res.clone().text().then(send).catch(function(){});}catch(e){}return res;});};}"
            + "var XO=XMLHttpRequest.prototype.open,XS=XMLHttpRequest.prototype.send;"
            + "XMLHttpRequest.prototype.open=function(){this.__nexaUrl=arguments[1];return XO.apply(this,arguments)};"
            + "XMLHttpRequest.prototype.send=function(){this.addEventListener('load',function(){try{"
            + "var ct=this.getResponseHeader&&this.getResponseHeader('content-type')||'';"
            + "if(/json/i.test(ct)&&typeof this.responseText==='string')send(this.responseText);}catch(e){}});"
            + "return XS.apply(this,arguments)};})();";
    }
}