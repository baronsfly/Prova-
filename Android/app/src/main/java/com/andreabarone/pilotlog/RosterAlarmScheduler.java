package com.andreabarone.pilotlog;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import org.json.*;
import java.util.*;

// OS adapter for the existing Common Alarm plan; receives final epochMs values.
final class RosterAlarmScheduler {
    static final String PREFS = "nexa.rosterAlarms";
    static final String WAKE = "wake", LEAVE = "leave";
    static AlarmManager manager(Context c) { return (AlarmManager)c.getSystemService(Context.ALARM_SERVICE); }
    static boolean exactAllowed(Context c) { return Build.VERSION.SDK_INT < 31 || manager(c).canScheduleExactAlarms(); }
    static JSONObject stored(Context c, String kind) throws JSONException {
        return new JSONObject(c.getSharedPreferences(PREFS,0).getString(kind,"{}"));
    }
    static void save(Context c,String kind,JSONObject value) {
        c.getSharedPreferences(PREFS,0).edit().putString(kind,value.toString()).commit();
    }
    static PendingIntent intent(Context c,String kind,String id) {
        Intent i=new Intent(c,RosterAlarmReceiver.class).setAction("com.andreabarone.pilotlog.ALARM")
            .setData(new Uri.Builder().scheme("nexa").authority(kind).appendPath(id).build())
            .putExtra("kind",kind).putExtra("id",id);
        return PendingIntent.getBroadcast(c,0,i,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    static PendingIntent open(Context c) {
        return PendingIntent.getActivity(c,0,new Intent(c,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    static void schedule(Context c,String kind,JSONObject item) throws JSONException {
        long epoch=item.getLong("epochMs");if(epoch<=System.currentTimeMillis())return;
        PendingIntent operation=intent(c,kind,item.getString("id"));
        if(WAKE.equals(kind)) manager(c).setAlarmClock(new AlarmManager.AlarmClockInfo(epoch,open(c)),operation);
        else if(exactAllowed(c))manager(c).setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,epoch,operation);
        else manager(c).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,epoch,operation);
    }
    static synchronized int update(Context c,String kind,JSONArray items,boolean partial,JSONArray cancel) throws JSONException {
        // Validate before cancelling a working plan.
        for(int n=0;n<items.length();n++){
            JSONObject a=items.getJSONObject(n);
            if(a.getString("id").isEmpty()||a.getLong("epochMs")<=System.currentTimeMillis())throw new JSONException("Choose a future alarm time.");
        }
        if(WAKE.equals(kind)&&items.length()>0&&!exactAllowed(c))throw new SecurityException("Allow NexA alarms and reminders in system Settings, then enable Wake Up again.");
        JSONObject previous=stored(c,kind),next=partial?new JSONObject(previous.toString()):new JSONObject();
        Set<String> remove=new HashSet<>();
        if(!partial){Iterator<String> it=previous.keys();while(it.hasNext())remove.add(it.next());}
        for(int n=0;n<cancel.length();n++)remove.add(cancel.getString(n));
        for(String id:remove){manager(c).cancel(intent(c,kind,id));next.remove(id);notificationManager(c).cancel(id,1);}
        for(int n=0;n<items.length();n++){
            JSONObject item=items.getJSONObject(n);schedule(c,kind,item);next.put(item.getString("id"),item);
        }
        save(c,kind,next);return next.length();
    }
    static synchronized JSONArray status(Context c) throws JSONException {
        JSONArray out=new JSONArray();JSONObject data=stored(c,WAKE);
        Iterator<String> it=data.keys();while(it.hasNext()){
            JSONObject a=data.getJSONObject(it.next());if(a.getLong("epochMs")>System.currentTimeMillis())out.put(a);
        }
        return out;
    }
    static synchronized void restore(Context c) throws JSONException {
        for(String kind:new String[]{WAKE,LEAVE}){
            JSONObject data=stored(c,kind);Iterator<String> it=data.keys();
            while(it.hasNext()){
                JSONObject item=data.getJSONObject(it.next());
                if(!WAKE.equals(kind)||exactAllowed(c))schedule(c,kind,item);
            }
        }
    }
    static NotificationManager notificationManager(Context c){return (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);}
    static Notification.Builder notification(Context c,String kind,String text){
        String channel="nexa."+kind;
        if(Build.VERSION.SDK_INT>=26){
            NotificationChannel nc=new NotificationChannel(channel,WAKE.equals(kind)?"Wake Up alarms":"Leave Home reminders",NotificationManager.IMPORTANCE_HIGH);
            if(WAKE.equals(kind))nc.setSound(null,null);
            notificationManager(c).createNotificationChannel(nc);
        }
        Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(c,channel):new Notification.Builder(c);
        return b.setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle("NexA").setContentText(text).setContentIntent(open(c)).setCategory(WAKE.equals(kind)?Notification.CATEGORY_ALARM:Notification.CATEGORY_REMINDER);
    }
}
