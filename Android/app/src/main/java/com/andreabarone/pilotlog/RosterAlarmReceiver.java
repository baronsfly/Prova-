package com.andreabarone.pilotlog;

import android.content.*;
import android.os.Build;
import org.json.*;

public class RosterAlarmReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c,Intent intent){
        synchronized(RosterAlarmScheduler.class) {
        try {
            if(!"com.andreabarone.pilotlog.ALARM".equals(intent.getAction())){RosterAlarmScheduler.restore(c);return;}
            String kind=intent.getStringExtra("kind"),id=intent.getStringExtra("id");
            if(kind==null||id==null)return;
            JSONObject data=RosterAlarmScheduler.stored(c,kind),item=data.optJSONObject(id);
            if(item==null)return;
            if(RosterAlarmScheduler.WAKE.equals(kind)){
                Intent sound=new Intent(c,RosterAlarmService.class).putExtra("id",id);
                if(Build.VERSION.SDK_INT>=26)c.startForegroundService(sound);else c.startService(sound);
            }else RosterAlarmScheduler.notificationManager(c).notify(id,1,RosterAlarmScheduler.notification(c,kind,item.optString("body")).setAutoCancel(true).build());
            data.remove(id);RosterAlarmScheduler.save(c,kind,data);
        }catch(Exception error){android.util.Log.e("NexAAlarm","System alarm delivery failed",error);}
        }
    }
}
