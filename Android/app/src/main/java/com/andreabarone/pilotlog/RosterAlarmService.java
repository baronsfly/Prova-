package com.andreabarone.pilotlog;

import android.app.*;
import android.content.*;
import android.media.*;
import android.os.IBinder;

public class RosterAlarmService extends Service {
    private MediaPlayer sound;
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(intent!=null&&"STOP".equals(intent.getAction())){stopSelf();return START_NOT_STICKY;}
        Intent stop=new Intent(this,RosterAlarmService.class).setAction("STOP");
        PendingIntent action=PendingIntent.getService(this,0,stop,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification notification=RosterAlarmScheduler.notification(this,RosterAlarmScheduler.WAKE,"Wake Up")
            .setOngoing(true).addAction(new Notification.Action.Builder(android.R.drawable.ic_media_pause,"Stop",action).build()).build();
        startForeground(2,notification);
        try{
            if(sound!=null){sound.release();sound=null;}
            sound=new MediaPlayer();
            sound.setWakeMode(this,android.os.PowerManager.PARTIAL_WAKE_LOCK);
            sound.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            sound.setDataSource(this,RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM));
            sound.setLooping(true);sound.prepare();sound.start();
        }catch(Exception e){android.util.Log.e("NexAAlarm","Alarm sound unavailable",e);stopSelf();}
        return START_NOT_STICKY;
    }
    @Override public void onDestroy(){if(sound!=null){sound.release();sound=null;}stopForeground(true);super.onDestroy();}
}
